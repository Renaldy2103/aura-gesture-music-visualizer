import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal2,
  Loader2,
  Move,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { SegmentationStatus } from '../hooks/usePersonSegmentation';
import type { AudioEngine } from '../lib/audio/audioEngine';
import { clamp } from '../lib/gesture/math';
import type { GestureStabilizer } from '../lib/gesture/stabilizer';
import type { InteractionEngine } from '../lib/interaction/interactionEngine';
import {
  EMPTY_LYRIC_SNAPSHOT,
  resolveActiveLyric,
} from '../lib/lyrics/parser';
import { COLOR_PALETTES } from '../lib/visualizers/palettes';
import {
  createWebGLError,
  VisualizerEngine,
} from '../lib/visualizers/visualizerEngine';
import {
  LYRIC_POSITIONS,
  type ActiveLyricSnapshot,
  type AppError,
  type AudioStatus,
  type AuraSettings,
  type BackgroundVibeId,
  type CameraStatus,
  type CustomBackgroundMedia,
  type HandTrackingStatus,
  type LyricModeId,
  type LyricPositionId,
  type LyricsDocument,
  type PerformanceMetrics,
  type PointerFallbackState,
  type ResolvedLyricPosition,
} from '../types/aura';
import { ErrorBanner } from './ErrorBanner';
import type { LiveGestureSummary } from './GestureHUD';
import type { LiveAudioLevels } from './MusicPlayer';
import { PerformanceHUD } from './PerformanceHUD';
import { VisualizerSelector } from './VisualizerSelector';

export interface TelemetryTickPayload {
  renderFps: number;
  frameTimeMs: number;
  levels: LiveAudioLevels;
  gesture: LiveGestureSummary;
  lyric: ActiveLyricSnapshot;
}

interface VisualizerStageProps {
  activeMode: LyricModeId;
  resolvedPosition: ResolvedLyricPosition;
  lyricPeekFront: boolean;
  previewToken: number;
  settings: AuraSettings;
  cameraStatus: CameraStatus;
  cameraError: AppError | null;
  trackingError: AppError | null;
  segmentationStatus: SegmentationStatus;
  cameraVideoRef: React.RefObject<HTMLVideoElement | null>;
  foregroundCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  stageOverlayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  customBackground: CustomBackgroundMedia | null;
  audioEngineRef: React.RefObject<AudioEngine | null>;
  lyricsDoc: LyricsDocument | null;
  activeLyric: ActiveLyricSnapshot;
  gestureStabilizerRef: React.RefObject<GestureStabilizer>;
  interactionEngineRef: React.RefObject<InteractionEngine>;
  pointerFallbackRef: React.RefObject<PointerFallbackState>;
  performanceMetrics: PerformanceMetrics;
  trackingStatus: HandTrackingStatus;
  audioStatus: AudioStatus;
  audioEnergy: number;
  stageToast: string | null;
  onEnableCamera: () => void;
  onDisableCamera: () => void;
  onClearCameraError: () => void;
  onSelectMode: (mode: LyricModeId) => void;
  onSelectPosition: (pos: LyricPositionId) => void;
  onToggleAutoShuffle: () => void;
  onToggleSmartAvoid: () => void;
  onRandomizeNow: () => void;
  onSelectBackgroundVibe: (vibe: BackgroundVibeId) => void;
  onUploadBackgroundMedia: (file: File) => void;
  onClearBackgroundMedia: () => void;
  onToggleLandmarks: () => void;
  onToggleMirror: () => void;
  onNextModeFromGesture: () => void;
  onTelemetryTick: (payload: TelemetryTickPayload) => void;
}

const VIBE_OPTIONS: ReadonlyArray<{ id: BackgroundVibeId; label: string }> = [
  { id: 'live-room', label: 'Live Room' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'custom-media', label: 'Video / BG' },
];

export function VisualizerStage({
  activeMode,
  resolvedPosition,
  lyricPeekFront,
  previewToken,
  settings,
  cameraStatus,
  cameraError,
  trackingError,
  segmentationStatus,
  cameraVideoRef,
  foregroundCanvasRef,
  stageOverlayCanvasRef,
  customBackground,
  audioEngineRef,
  lyricsDoc,
  activeLyric,
  gestureStabilizerRef,
  interactionEngineRef,
  pointerFallbackRef,
  performanceMetrics,
  trackingStatus,
  audioStatus,
  audioEnergy,
  stageToast,
  onEnableCamera,
  onDisableCamera,
  onClearCameraError,
  onSelectMode,
  onSelectPosition,
  onToggleAutoShuffle,
  onToggleSmartAvoid,
  onRandomizeNow,
  onSelectBackgroundVibe,
  onUploadBackgroundMedia,
  onClearBackgroundMedia,
  onToggleLandmarks,
  onToggleMirror,
  onNextModeFromGesture,
  onTelemetryTick,
}: VisualizerStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const bgUploadInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);
  const [webglError, setWebglError] = useState<AppError | null>(null);

  const isCameraActive = cameraStatus === 'active';
  const isCameraRequesting = cameraStatus === 'requesting';
  const activeCameraError = cameraError ?? trackingError;
  const isDepthCutoutActive =
    isCameraActive &&
    settings.personDepthCutout &&
    segmentationStatus === 'active';

  const palette = COLOR_PALETTES[settings.colorTheme];

  const showOverlayLyrics =
    (settings.lyricsDisplayMode === 'both' ||
      settings.lyricsDisplayMode === 'overlay') &&
    activeLyric.hasLyrics &&
    Boolean(activeLyric.activeText || activeLyric.nextText);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const lyricsDocRef = useRef(lyricsDoc);
  lyricsDocRef.current = lyricsDoc;

  const onNextModeRef = useRef(onNextModeFromGesture);
  onNextModeRef.current = onNextModeFromGesture;

  const onTelemetryRef = useRef(onTelemetryTick);
  onTelemetryRef.current = onTelemetryTick;

  // Mount ultra-lightweight transparent Three.js WebGL engine once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let engine: VisualizerEngine;
    try {
      engine = new VisualizerEngine(
        container,
        activeMode,
        resolvedPosition,
        settingsRef.current,
        (fatalErr) => setWebglError(fatalErr),
      );
      engineRef.current = engine;
      setWebglError(null);
    } catch (err) {
      const appErr =
        err && typeof err === 'object' && 'source' in err
          ? (err as AppError)
          : createWebGLError(err instanceof Error ? err.message : undefined);
      setWebglError(appErr);
      return;
    }

    let rafId = 0;
    let lastTimeMs = performance.now();
    let elapsedSec = 0;
    let lastTelemetryPushMs = 0;

    const fallbackAudio = {
      bass: 0,
      mid: 0,
      treble: 0,
      volume: 0,
      energyPulse: 0,
      frequencyData: new Uint8Array(new ArrayBuffer(256)),
      waveformData: new Float32Array(new ArrayBuffer(512)),
      sampleRate: 48000,
      fftSize: 512,
      isPlaying: false,
    };

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);

      if (document.hidden) {
        lastTimeMs = nowMs;
        return;
      }

      const deltaSec = clamp((nowMs - lastTimeMs) / 1000, 0.001, 0.1);
      lastTimeMs = nowMs;
      elapsedSec += deltaSec;

      const audioEngine = audioEngineRef.current;
      const audioMetrics =
        audioEngine?.sampleMetrics(deltaSec, nowMs) ?? fallbackAudio;

      const lyricSnapshot = lyricsDocRef.current
        ? resolveActiveLyric(
            lyricsDocRef.current,
            audioEngine?.getCurrentTime() ?? 0,
            settingsRef.current.lyricsOffsetSec,
            audioEngine?.getDuration() ?? 0,
          )
        : EMPTY_LYRIC_SNAPSHOT;

      engine.setLyricSnapshot(
        lyricSnapshot,
        settingsRef.current.lyricsDisplayMode,
        nowMs,
      );

      const stabilizer = gestureStabilizerRef.current;
      const gestureState = stabilizer.stepRenderFrame(deltaSec, nowMs);

      if (stabilizer.consumeVictoryTrigger()) {
        onNextModeRef.current();
      }

      const frame = interactionEngineRef.current.compose(
        audioMetrics,
        gestureState,
        pointerFallbackRef.current,
        settingsRef.current,
        deltaSec,
        elapsedSec,
      );

      engine.render(frame, nowMs);

      // Throttled UI telemetry (~10 Hz to minimize React reconciliation overhead)
      if (nowMs - lastTelemetryPushMs >= 100) {
        lastTelemetryPushMs = nowMs;
        const perf = engine.getTelemetry();
        onTelemetryRef.current({
          renderFps: perf.renderFps,
          frameTimeMs: perf.frameTimeMs,
          levels: {
            bass: audioMetrics.bass,
            mid: audioMetrics.mid,
            treble: audioMetrics.treble,
            volume: audioMetrics.volume,
          },
          gesture: {
            handDetected: gestureState.handDetected,
            activeGesture: frame.activeGesture,
            confidence: gestureState.confidence,
            spreadFactor: frame.spreadFactor,
            gatherFactor: frame.gatherFactor,
            pinchIntensity: frame.pinchIntensity,
            controlSource: frame.controlSource,
            victoryCooldownRemainingMs: gestureState.victoryCooldownRemainingMs,
          },
          lyric: lyricSnapshot,
        });
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setLyricPresentation(
      activeMode,
      resolvedPosition,
      previewToken > 0,
    );
  }, [activeMode, resolvedPosition, previewToken]);

  useEffect(() => {
    engineRef.current?.applySettings(settings);
  }, [settings]);

  const updatePointerFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    pointerFallbackRef.current.active = true;
    pointerFallbackRef.current.x = clamp(nx, -1, 1);
    pointerFallbackRef.current.y = clamp(ny, -1, 1);
  };

  const handleBgFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadBackgroundMedia(file);
    }
    e.target.value = '';
  };

  const showRawCameraAsBackdrop =
    isCameraActive &&
    (settings.backgroundVibe === 'live-room' || !isDepthCutoutActive);

  const bgBrightness = clamp(1 - settings.backgroundDim * 0.68, 0.28, 0.95);

  const dynamicCssVars = {
    '--aura-energy': clamp(audioEnergy, 0, 1).toFixed(3),
    '--vibe-primary': palette.primary,
    '--vibe-secondary': palette.secondary,
    '--vibe-highlight': palette.highlight,
    '--vibe-bg': palette.background,
  } as React.CSSProperties;

  return (
    <section
      className="stage-card is-facecam-stage"
      style={dynamicCssVars}
      aria-label="Face Cam 3D Lyrics Stage"
    >
      <input
        ref={bgUploadInputRef}
        type="file"
        accept="video/*,image/*"
        onChange={handleBgFileChange}
        style={{ display: 'none' }}
        aria-label="Upload custom background video or image"
      />

      {/* LAYER 1: Lightweight Background Vibe / Video / Live Room */}
      <div className="stage-bg-layer" aria-hidden="true">
        {settings.backgroundVibe === 'aurora' ? (
          <div className="stage-vibe-aurora" />
        ) : settings.backgroundVibe === 'midnight' ? (
          <div className="stage-vibe-midnight" />
        ) : settings.backgroundVibe === 'custom-media' && customBackground ? (
          customBackground.kind === 'video' ? (
            <video
              key={customBackground.url}
              className="stage-bg-media"
              src={customBackground.url}
              style={{ opacity: bgBrightness }}
              autoPlay
              loop
              muted
              playsInline
            />
          ) : (
            <img
              className="stage-bg-media"
              src={customBackground.url}
              style={{ opacity: bgBrightness }}
              alt=""
            />
          )
        ) : (
          <div className="stage-vibe-midnight" />
        )}

        <video
          ref={cameraVideoRef}
          className={`stage-camera-backdrop ${settings.mirrorPreview ? 'is-mirrored' : ''} ${showRawCameraAsBackdrop ? 'is-visible' : ''} ${isDepthCutoutActive && settings.backgroundVibe === 'live-room' ? 'is-depth-dimmed' : ''}`}
          style={
            showRawCameraAsBackdrop
              ? {
                  opacity: isDepthCutoutActive
                    ? clamp(1 - settings.backgroundDim * 0.55, 0.3, 0.85)
                    : 0.92,
                }
              : undefined
          }
          muted
          playsInline
          autoPlay
        />
      </div>

      {/* LAYER 2: Lightweight Cinematic Vignette */}
      <div className="stage-hologram-vignette" aria-hidden="true" />

      {/* LAYER 3 (or 5 during Adaptive Peek): Ultra-Lightweight Transparent 3D Lyrics */}
      <div
        ref={hostRef}
        className={`stage-canvas-host ${lyricPeekFront && isDepthCutoutActive ? 'is-peek-front' : ''}`}
        onPointerMove={updatePointerFromEvent}
        onPointerDown={(e) => {
          updatePointerFromEvent(e);
          pointerFallbackRef.current.isDown = true;
        }}
        onPointerUp={() => {
          pointerFallbackRef.current.isDown = false;
        }}
        onPointerLeave={() => {
          pointerFallbackRef.current.active = false;
          pointerFallbackRef.current.isDown = false;
        }}
        onWheel={(e) => {
          const next = clamp(
            pointerFallbackRef.current.intensity - e.deltaY * 0.0008,
            0.05,
            1,
          );
          pointerFallbackRef.current.intensity = next;
          pointerFallbackRef.current.active = true;
        }}
      />

      {/* LAYER 4: Segmented Foreground User Face Cam Cutout */}
      <canvas
        ref={foregroundCanvasRef}
        className={`stage-person-foreground ${isDepthCutoutActive ? 'is-visible' : ''}`}
        aria-hidden="true"
      />

      {/* LAYER 5: Optional Hand Trace */}
      <canvas
        ref={stageOverlayCanvasRef}
        className="stage-hand-overlay"
        aria-hidden="true"
      />

      {webglError ? (
        <div className="stage-fallback" role="alert">
          <AlertTriangle size={32} style={{ color: 'var(--status-error)' }} />
          <h2>{webglError.title}</h2>
          <p>{webglError.message}</p>
          <p style={{ color: 'var(--text-muted)' }}>{webglError.recovery}</p>
        </div>
      ) : null}

      {/* Centered Face Cam Activation Card when Webcam is Off */}
      {!isCameraActive && !webglError ? (
        <div className="facecam-hero-prompt">
          <div className="facecam-hero-card">
            <div className="facecam-hero-icon">
              {isCameraRequesting ? (
                <Loader2 size={24} style={{ animation: 'spin 1s linear infinite' }} />
              ) : (
                <Camera size={24} />
              )}
            </div>
            <h1 className="facecam-hero-title">
              {isCameraRequesting ? 'Menyalakan Face Cam…' : 'AURA Face Cam 3D Lyrics'}
            </h1>
            <p className="facecam-hero-sub">
              {isCameraRequesting
                ? 'Izinkan akses webcam untuk menampilkan wajahmu di depan Lirik 3D & background pilihanmu.'
                : 'Ringan & fokus pada Face Cam kamu — Lirik 3D dinamis melayang di belakangmu (Atas, Bawah, Kiri, Kanan, atau Acak).'}
            </p>
            <div className="facecam-hero-actions">
              <button
                type="button"
                className="icon-btn is-primary"
                style={{ height: 40, padding: '0 20px', fontSize: '0.86rem' }}
                onClick={onEnableCamera}
                disabled={isCameraRequesting}
              >
                <Camera size={16} />
                <span>
                  {isCameraRequesting ? 'Starting Camera…' : 'Enable Face Cam'}
                </span>
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ height: 40, padding: '0 14px' }}
                onClick={() => bgUploadInputRef.current?.click()}
              >
                <Film size={15} />
                <span>Pilih Video BG</span>
              </button>
            </div>
            {activeCameraError ? (
              <div style={{ width: '100%', marginTop: 6, textAlign: 'left' }}>
                <ErrorBanner
                  error={activeCameraError}
                  onDismiss={onClearCameraError}
                  actionLabel="Retry Face Cam"
                  onAction={onEnableCamera}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* TOP OVERLAY: Background Switcher + Position Bar + Camera Controls + Perf HUD */}
      <div className="stage-overlay-top">
        <div className="stage-top-left-cluster">
          <div className="vibe-switcher" role="group" aria-label="Background ambience">
            <span className="vibe-switcher-label">
              <Sparkles size={12} />
              BG
            </span>
            {VIBE_OPTIONS.map((v) => {
              const selected = settings.backgroundVibe === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  className={`vibe-pill ${selected ? 'is-selected' : ''}`}
                  onClick={() => {
                    if (v.id === 'custom-media' && !customBackground) {
                      bgUploadInputRef.current?.click();
                    } else {
                      onSelectBackgroundVibe(v.id);
                    }
                  }}
                >
                  {v.label}
                </button>
              );
            })}
            <button
              type="button"
              className="vibe-pill vibe-upload-btn"
              onClick={() => bgUploadInputRef.current?.click()}
              title="Upload local background video (.mp4/.webm) or image"
            >
              <Film size={12} />
              <span>{customBackground ? 'Ganti BG' : 'Upload'}</span>
            </button>
            {customBackground ? (
              <button
                type="button"
                className="vibe-pill"
                onClick={onClearBackgroundMedia}
                title="Remove custom background media"
                aria-label="Remove custom background media"
              >
                <Trash2 size={12} />
              </button>
            ) : null}
          </div>

          <div className="vibe-switcher" role="group" aria-label="3D Lyric position">
            <span className="vibe-switcher-label">
              <Move size={12} />
              POSISI
            </span>
            {LYRIC_POSITIONS.map((pos) => {
              const selected = settings.lyricPosition === pos.id;
              return (
                <button
                  key={pos.id}
                  type="button"
                  className={`vibe-pill ${selected ? 'is-selected' : ''}`}
                  onClick={() => onSelectPosition(pos.id)}
                  title={`Posisi lirik 3D: ${pos.label} (Shortcut P untuk pindah)`}
                >
                  {pos.label}
                </button>
              );
            })}
          </div>

          {isCameraActive ? (
            <div className="facecam-quick-tools">
              <button
                type="button"
                className="vibe-pill is-danger-pill"
                onClick={onDisableCamera}
                title="Turn off Face Cam (C)"
              >
                <CameraOff size={12} />
                <span>Cam Off</span>
              </button>
              <button
                type="button"
                className={`vibe-pill ${settings.showLandmarks ? 'is-selected' : ''}`}
                onClick={onToggleLandmarks}
                title="Toggle 21-point hand trace"
              >
                {settings.showLandmarks ? <Eye size={12} /> : <EyeOff size={12} />}
                <span>Hand Trace</span>
              </button>
              <button
                type="button"
                className={`vibe-pill ${settings.mirrorPreview ? 'is-selected' : ''}`}
                onClick={onToggleMirror}
                title="Mirror Face Cam"
              >
                <FlipHorizontal2 size={12} />
              </button>
              <button
                type="button"
                className={`vibe-pill ${settings.smartAvoidUser ? 'is-selected' : ''}`}
                onClick={onToggleSmartAvoid}
                title="Auto-Dodge + Adaptive Peek: lirik otomatis menghindar dari wajah & naik ke depan bila semua sisi tertutup"
              >
                <Shield size={12} />
                <span>Anti-Tutup</span>
              </button>
              {settings.personDepthCutout ? (
                <span
                  className={`depth-status-chip ${lyricPeekFront ? 'is-peek' : ''}`}
                >
                  {segmentationStatus === 'active'
                    ? lyricPeekFront
                      ? 'Adaptive Peek (Front)'
                      : 'Depth: Behind You'
                    : segmentationStatus === 'loading'
                      ? 'Loading Depth…'
                      : 'Blend Mode'}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {settings.showPerformanceHud ? (
          <PerformanceHUD
            metrics={performanceMetrics}
            trackingStatus={trackingStatus}
            audioStatus={audioStatus}
          />
        ) : null}
      </div>

      {stageToast ? (
        <div className="stage-toast" role="status" aria-live="polite">
          {stageToast}
        </div>
      ) : null}

      {/* Optional HTML Caption Overlay (enabled when user picks `both` or `overlay`) */}
      {showOverlayLyrics ? (
        <div className="stage-lyrics-overlay is-live-ar" aria-live="polite">
          <div className="stage-lyrics-card">
            <div className="stage-lyrics-active" key={activeLyric.activeIndex}>
              {activeLyric.activeText ?? `♪  ${activeLyric.nextText}`}
            </div>
            {activeLyric.activeText && activeLyric.nextText ? (
              <div className="stage-lyrics-next">{activeLyric.nextText}</div>
            ) : null}
            <div className="stage-lyrics-progress-track" aria-hidden="true">
              <div
                className="stage-lyrics-progress-fill"
                style={{
                  width: `${Math.round(clamp(activeLyric.lineProgress, 0, 1) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* BOTTOM OVERLAY: 6 3D Lyric Modes + Auto-Shuffle + Instant Randomize */}
      <div className="stage-overlay-bottom">
        <VisualizerSelector
          activeMode={activeMode}
          autoShuffleMode={settings.autoShuffleMode}
          onSelectMode={onSelectMode}
          onToggleAutoShuffle={onToggleAutoShuffle}
          onRandomizeNow={onRandomizeNow}
        />

        <div className="stage-hint-chip">
          1-6: Mode • P: Posisi • R: Acak • Space: Play
        </div>
      </div>
    </section>
  );
}
