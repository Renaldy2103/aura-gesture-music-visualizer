import { useCallback, useEffect, useRef, useState } from 'react';
import { GestureHUD, type LiveGestureSummary } from './components/GestureHUD';
import { HeaderBar } from './components/HeaderBar';
import { LyricsModal } from './components/LyricsModal';
import { MusicPlayer, type LiveAudioLevels } from './components/MusicPlayer';
import { SettingsPanel } from './components/SettingsPanel';
import {
  VisualizerStage,
  type TelemetryTickPayload,
} from './components/VisualizerStage';
import { useAudioEngine } from './hooks/useAudioEngine';
import { useCamera } from './hooks/useCamera';
import { useHandTracking } from './hooks/useHandTracking';
import { usePerformance } from './hooks/usePerformance';
import { usePersonSegmentation } from './hooks/usePersonSegmentation';
import {
  EMPTY_ZONE_OCCUPANCY,
  type ZoneOccupancy,
} from './lib/camera/occupancyAnalyzer';
import { GestureStabilizer } from './lib/gesture/stabilizer';
import {
  createDefaultPointerFallback,
  InteractionEngine,
} from './lib/interaction/interactionEngine';
import {
  autoResolveSongLyrics,
  lrclibCandidateToDocument,
  parseTrackFilename,
  type LrclibCandidate,
} from './lib/lyrics/autoLyrics';
import {
  pickNextRandomMode,
  pickNextRandomPosition,
  resolveConcretePosition,
} from './lib/lyrics/lyricStagePlanner';
import {
  AutoDodgeController,
  pickSmartRandomPosition,
} from './lib/lyrics/occlusionController';
import {
  EMPTY_LYRIC_SNAPSHOT,
  parseLyricsText,
  retimeUnsyncedLyrics,
} from './lib/lyrics/parser';
import {
  DEFAULT_SETTINGS,
  LYRIC_MODES,
  LYRIC_POSITIONS,
  QUALITY_PRESET_CONFIG,
  type ActiveLyricSnapshot,
  type AuraSettings,
  type BackgroundVibeId,
  type CustomBackgroundMedia,
  type HandDetectionFrame,
  type LyricModeId,
  type LyricPositionId,
  type LyricsDisplayMode,
  type LyricsDocument,
  type ResolvedLyricPosition,
} from './types/aura';

const SETTINGS_STORAGE_KEY = 'aura.facecam.lyrics.v3';

function loadPersistedSettings(): AuraSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AuraSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function App() {
  const [settings, setSettings] = useState<AuraSettings>(loadPersistedSettings);
  const [activeMode, setActiveMode] = useState<LyricModeId>('cinema-arc');
  const [resolvedPosition, setResolvedPosition] =
    useState<ResolvedLyricPosition>(() =>
      resolveConcretePosition(settings.lyricPosition, 'top'),
    );
  const [lyricPeekFront, setLyricPeekFront] = useState(false);
  const [previewToken, setPreviewToken] = useState(0);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lyricsModalOpen, setLyricsModalOpen] = useState(false);
  const [lyricsDoc, setLyricsDoc] = useState<LyricsDocument | null>(null);
  const [lyricsStatusNote, setLyricsStatusNote] = useState<string | null>(null);
  const [isAnalyzingLyrics, setIsAnalyzingLyrics] = useState(false);
  const [suggestedSearchQuery, setSuggestedSearchQuery] = useState('');
  const [activeLyric, setActiveLyric] =
    useState<ActiveLyricSnapshot>(EMPTY_LYRIC_SNAPSHOT);
  const [customBackground, setCustomBackground] =
    useState<CustomBackgroundMedia | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [stageToast, setStageToast] = useState<string | null>(null);

  const [audioLevels, setAudioLevels] = useState<LiveAudioLevels>({
    bass: 0,
    mid: 0,
    treble: 0,
    volume: 0,
  });

  const [gestureSummary, setGestureSummary] = useState<LiveGestureSummary>({
    handDetected: false,
    activeGesture: 'none',
    confidence: 0,
    spreadFactor: 0,
    gatherFactor: 0,
    pinchIntensity: 0.5,
    controlSource: 'idle',
    victoryCooldownRemainingMs: 0,
  });

  // Mutable high-frequency engine refs (never trigger per-frame React renders)
  const gestureStabilizerRef = useRef<GestureStabilizer>(
    new GestureStabilizer({
      classifier: { mirror: settings.mirrorPreview },
    }),
  );
  const interactionEngineRef = useRef<InteractionEngine>(
    new InteractionEngine(),
  );
  const pointerFallbackRef = useRef(createDefaultPointerFallback());
  const foregroundCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const audioLoadSeqRef = useRef(0);
  const externalLyricsTrackRef = useRef<number | null>(null);
  const lyricsAbortRef = useRef<AbortController | null>(null);
  const customBgUrlRef = useRef<string | null>(null);
  const lastShuffleLineRef = useRef<number>(-1);
  const linesSinceModeShuffleRef = useRef<number>(0);
  const autoDodgeRef = useRef<AutoDodgeController>(new AutoDodgeController());
  const latestOccupancyRef = useRef<ZoneOccupancy>(EMPTY_ZONE_OCCUPANCY);
  const resolvedPositionRef = useRef<ResolvedLyricPosition>(resolvedPosition);
  resolvedPositionRef.current = resolvedPosition;
  const settingsRef = useRef<AuraSettings>(settings);
  settingsRef.current = settings;
  const peekFrontRef = useRef<boolean>(lyricPeekFront);
  peekFrontRef.current = lyricPeekFront;

  const camera = useCamera();
  const audio = useAudioEngine();
  const { metrics: performanceMetrics, setMetrics: setPerformanceMetrics } =
    usePerformance(settings.quality);

  const showToast = useCallback((message: string) => {
    setStageToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStageToast(null);
      toastTimerRef.current = null;
    }, 2100);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      lyricsAbortRef.current?.abort();
      if (customBgUrlRef.current) {
        URL.revokeObjectURL(customBgUrlRef.current);
        customBgUrlRef.current = null;
      }
    };
  }, []);

  // Persist settings locally & sync concrete lyric position when user switches fixed slot
  useEffect(() => {
    gestureStabilizerRef.current.setMirror(settings.mirrorPreview);
    if (settings.lyricPosition !== 'random') {
      setResolvedPosition(settings.lyricPosition);
    }
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }, [settings]);

  useEffect(() => {
    if (camera.status === 'off' || !settings.smartAvoidUser || !settings.personDepthCutout) {
      if (camera.status === 'off') {
        gestureStabilizerRef.current.reset();
      }
      autoDodgeRef.current.reset();
      latestOccupancyRef.current = EMPTY_ZONE_OCCUPANCY;
      if (peekFrontRef.current) {
        peekFrontRef.current = false;
        setLyricPeekFront(false);
      }
    }
  }, [camera.status, settings.personDepthCutout, settings.smartAvoidUser]);

  useEffect(() => {
    if (audio.track.duration > 4) {
      setLyricsDoc((prev) =>
        prev && !prev.isSynced
          ? retimeUnsyncedLyrics(prev, audio.track.duration)
          : prev,
      );
    }
  }, [audio.track.duration]);

  // Automatic position / mode shuffle as the song advances through lyric lines!
  useEffect(() => {
    const idx = activeLyric.activeIndex;
    if (idx < 0 || idx === lastShuffleLineRef.current) return;
    lastShuffleLineRef.current = idx;

    if (settings.lyricPosition === 'random') {
      setResolvedPosition((prev) =>
        settings.smartAvoidUser && camera.status === 'active'
          ? pickSmartRandomPosition(prev, latestOccupancyRef.current)
          : pickNextRandomPosition(prev),
      );
    }

    if (settings.autoShuffleMode) {
      linesSinceModeShuffleRef.current += 1;
      // Rotate 3D lyric style smoothly every 2 lyric lines so motion stays fresh without chaos
      if (linesSinceModeShuffleRef.current >= 2) {
        linesSinceModeShuffleRef.current = 0;
        setActiveMode((prev) => pickNextRandomMode(prev));
      }
    }
  }, [activeLyric.activeIndex, settings.autoShuffleMode, settings.lyricPosition]);

  const handleHandFrame = useCallback((frame: HandDetectionFrame) => {
    const stabilized = gestureStabilizerRef.current.ingestLandmarks(
      frame.landmarks,
      frame.timestampMs,
    );
    return stabilized.activeGesture;
  }, []);

  const qualityCfg = QUALITY_PRESET_CONFIG[settings.quality];

  const tracking = useHandTracking({
    cameraStatus: camera.status,
    videoRef: camera.videoRef,
    stageOverlayCanvasRef,
    drawStageOverlay: camera.status === 'active',
    targetFps: qualityCfg.targetTrackingFps,
    showLandmarks: settings.showLandmarks,
    mirrorPreview: settings.mirrorPreview,
    onFrame: handleHandFrame,
  });

  const handleOccupancyUpdate = useCallback(
    (occupancy: ZoneOccupancy, nowMs: number) => {
      latestOccupancyRef.current = occupancy;
      const curSettings = settingsRef.current;
      if (!curSettings.smartAvoidUser || !curSettings.personDepthCutout) return;

      const decision = autoDodgeRef.current.evaluate({
        occupancy,
        currentPosition: resolvedPositionRef.current,
        preferredSetting: curSettings.lyricPosition,
        nowMs,
      });

      if (decision.dodged && decision.position !== resolvedPositionRef.current) {
        resolvedPositionRef.current = decision.position;
        setResolvedPosition(decision.position);
      }

      if (decision.peekInFront !== peekFrontRef.current) {
        peekFrontRef.current = decision.peekInFront;
        setLyricPeekFront(decision.peekInFront);
      }
    },
    [],
  );

  const segmentation = usePersonSegmentation({
    cameraStatus: camera.status,
    enabled: settings.personDepthCutout,
    videoRef: camera.videoRef,
    foregroundCanvasRef,
    mirror: settings.mirrorPreview,
    targetFps: qualityCfg.targetSegmentationFps,
    maxCutoutWidth: qualityCfg.maxCutoutWidth,
    onOccupancy: handleOccupancyUpdate,
  });

  const handleToggleCamera = useCallback(() => {
    if (camera.status === 'active') {
      camera.disableCamera();
    } else if (camera.status !== 'requesting') {
      void camera.enableCamera();
    }
  }, [camera]);

  const handleSelectMode = useCallback((mode: LyricModeId) => {
    setActiveMode(mode);
    setPreviewToken((n) => n + 1);
  }, []);

  const handleSelectPosition = useCallback(
    (pos: LyricPositionId) => {
      setSettings((prev) => ({ ...prev, lyricPosition: pos }));
      if (pos === 'random') {
        setResolvedPosition((prev) => {
          const next = pickNextRandomPosition(prev);
          const label = LYRIC_POSITIONS.find((p) => p.id === next)?.label ?? next;
          showToast(`Posisi Acak aktif → ${label}`);
          return next;
        });
      } else {
        setResolvedPosition(pos);
        const label = LYRIC_POSITIONS.find((p) => p.id === pos)?.label ?? pos;
        showToast(`Posisi Lirik 3D: ${label}`);
      }
      setPreviewToken((n) => n + 1);
    },
    [showToast],
  );

  const handleToggleAutoShuffle = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.autoShuffleMode;
      showToast(
        next
          ? 'Auto Acak Mode Lirik 3D Aktif'
          : 'Auto Acak Mode Lirik Dimatikan',
      );
      return { ...prev, autoShuffleMode: next };
    });
  }, [showToast]);

  const handleRandomizeNow = useCallback(() => {
    let nextModeLabel = '';
    let nextPosLabel = '';

    setActiveMode((prev) => {
      const next = pickNextRandomMode(prev);
      nextModeLabel = LYRIC_MODES.find((m) => m.id === next)?.name ?? next;
      return next;
    });
    setResolvedPosition((prev) => {
      const next =
        settings.smartAvoidUser && camera.status === 'active'
          ? pickSmartRandomPosition(prev, latestOccupancyRef.current)
          : pickNextRandomPosition(prev);
      nextPosLabel = LYRIC_POSITIONS.find((p) => p.id === next)?.label ?? next;
      return next;
    });
    setSettings((prev) => ({ ...prev, lyricPosition: 'random' }));
    setPreviewToken((n) => n + 1);

    window.setTimeout(() => {
      if (nextModeLabel && nextPosLabel) {
        showToast(`Acak → ${nextModeLabel} (${nextPosLabel})`);
      }
    }, 0);
  }, [camera.status, settings.smartAvoidUser, showToast]);

  const handleToggleSmartAvoid = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.smartAvoidUser;
      showToast(
        next
          ? 'Anti-Tertutup aktif (Auto-Dodge + Adaptive Peek)'
          : 'Anti-Tertutup dimatikan',
      );
      return { ...prev, smartAvoidUser: next };
    });
  }, [showToast]);

  const cycleNextMode = useCallback(
    (viaGesture: boolean) => {
      setActiveMode((current) => {
        const next = settings.autoShuffleMode
          ? pickNextRandomMode(current)
          : LYRIC_MODES[
              (LYRIC_MODES.findIndex((m) => m.id === current) + 1) %
                LYRIC_MODES.length
            ]!.id;
        const meta = LYRIC_MODES.find((m) => m.id === next);
        showToast(
          viaGesture
            ? `Victory ✌️ → ${meta?.name ?? next}`
            : `Mode Lirik 3D: ${meta?.name ?? next}`,
        );
        return next;
      });
      setPreviewToken((n) => n + 1);
    },
    [settings.autoShuffleMode, showToast],
  );

  const handleUploadBackgroundMedia = useCallback(
    (file: File) => {
      const isVideo =
        file.type.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
      const isImage =
        file.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(file.name);

      if (!isVideo && !isImage) {
        showToast('Format background harus video (.mp4/.webm) atau gambar.');
        return;
      }

      if (customBgUrlRef.current) {
        URL.revokeObjectURL(customBgUrlRef.current);
      }

      const nextUrl = URL.createObjectURL(file);
      customBgUrlRef.current = nextUrl;

      setCustomBackground({
        kind: isVideo ? 'video' : 'image',
        url: nextUrl,
        fileName: file.name,
      });
      setSettings((prev) => ({ ...prev, backgroundVibe: 'custom-media' }));
      showToast(`Background ${isVideo ? 'video' : 'gambar'}: ${file.name}`);
    },
    [showToast],
  );

  const handleClearBackgroundMedia = useCallback(() => {
    if (customBgUrlRef.current) {
      URL.revokeObjectURL(customBgUrlRef.current);
      customBgUrlRef.current = null;
    }
    setCustomBackground(null);
    setSettings((prev) => ({
      ...prev,
      backgroundVibe:
        prev.backgroundVibe === 'custom-media' ? 'live-room' : prev.backgroundVibe,
    }));
    showToast('Background kustom dihapus');
  }, [showToast]);

  const handleSelectBackgroundVibe = useCallback(
    (vibe: BackgroundVibeId) => {
      setSettings((prev) => ({ ...prev, backgroundVibe: vibe }));
    },
    [],
  );

  const handleLoadAudioFile = useCallback(
    (file: File) => {
      const seq = ++audioLoadSeqRef.current;
      externalLyricsTrackRef.current = null;
      lastShuffleLineRef.current = -1;
      linesSinceModeShuffleRef.current = 0;
      lyricsAbortRef.current?.abort();

      const controller = new AbortController();
      lyricsAbortRef.current = controller;

      setLyricsDoc(null);
      setActiveLyric(EMPTY_LYRIC_SNAPSHOT);
      setLyricsStatusNote('Menganalisis metadata lagu & mencari lirik…');
      setIsAnalyzingLyrics(true);

      const parsedName = parseTrackFilename(file.name);
      setSuggestedSearchQuery(
        [parsedName.artist, parsedName.title].filter(Boolean).join(' '),
      );

      audio.loadFile(file);

      void autoResolveSongLyrics({
        file,
        allowOnlineLookup: settings.autoSearchLyrics,
        signal: controller.signal,
      })
        .then((res) => {
          if (
            seq !== audioLoadSeqRef.current ||
            externalLyricsTrackRef.current === seq
          ) {
            return;
          }

          const inferredQuery = [res.metadata.artist, res.metadata.title]
            .filter(Boolean)
            .join(' ');
          if (inferredQuery) {
            setSuggestedSearchQuery(inferredQuery);
          }

          setLyricsStatusNote(res.statusNote);

          if (res.lyrics) {
            const duration = audio.engineRef.current?.getDuration() ?? 0;
            const finalDoc =
              !res.lyrics.isSynced && duration > 4
                ? retimeUnsyncedLyrics(res.lyrics, duration)
                : res.lyrics;
            setLyricsDoc(finalDoc);
            showToast(
              `${finalDoc.isSynced ? 'Lirik sinkron otomatis' : 'Lirik otomatis'} (${finalDoc.lines.length} baris)`,
            );
          } else {
            showToast('Lirik tidak otomatis ditemukan — klik Lyrics untuk cari/paste manual');
          }
        })
        .catch(() => {
          // Aborted due to newer track selection
        })
        .finally(() => {
          if (seq === audioLoadSeqRef.current) {
            setIsAnalyzingLyrics(false);
          }
        });
    },
    [audio, settings.autoSearchLyrics, showToast],
  );

  const handleLoadLyricsFile = useCallback(
    (file: File) => {
      const seq = audioLoadSeqRef.current;
      lyricsAbortRef.current?.abort();
      setIsAnalyzingLyrics(false);
      void file.text().then((raw) => {
        const duration = audio.engineRef.current?.getDuration() ?? 180;
        const parsed = parseLyricsText(raw, {
          sourceLabel: file.name,
          durationSec: duration,
        });
        if (!parsed) {
          showToast(`Tidak ada baris lirik valid di ${file.name}`);
          return;
        }
        externalLyricsTrackRef.current = seq;
        lastShuffleLineRef.current = -1;
        setLyricsDoc(parsed);
        setLyricsStatusNote(`Dimuat dari file ${file.name}`);
        showToast(`Lirik dimuat: ${file.name} (${parsed.lines.length} baris)`);
      });
    },
    [audio.engineRef, showToast],
  );

  const handleSelectOnlineCandidate = useCallback(
    (candidate: LrclibCandidate) => {
      const duration = audio.engineRef.current?.getDuration() ?? 180;
      const doc = lrclibCandidateToDocument(candidate, duration);
      if (!doc) {
        showToast('Lirik kandidat kosong');
        return;
      }
      externalLyricsTrackRef.current = audioLoadSeqRef.current;
      lastShuffleLineRef.current = -1;
      setLyricsDoc(doc);
      setLyricsStatusNote(doc.sourceLabel);
      showToast(
        `Lirik 3D aktif: ${candidate.trackName} (${doc.lines.length} baris)`,
      );
    },
    [audio.engineRef, showToast],
  );

  const handleApplyLyricsText = useCallback(
    (rawText: string) => {
      const duration = audio.engineRef.current?.getDuration() ?? 180;
      const parsed = parseLyricsText(rawText, {
        sourceLabel: 'Manual Pasted Lyrics',
        durationSec: duration,
        manual: true,
      });
      if (!parsed) {
        showToast('Tidak dapat memproses lirik');
        return;
      }
      externalLyricsTrackRef.current = audioLoadSeqRef.current;
      lastShuffleLineRef.current = -1;
      setLyricsDoc(parsed);
      setLyricsStatusNote('Lirik manual diterapkan');
      showToast(`Lirik 3D manual aktif (${parsed.lines.length} baris)`);
    },
    [audio.engineRef, showToast],
  );

  const handleClearLyrics = useCallback(() => {
    lyricsAbortRef.current?.abort();
    setIsAnalyzingLyrics(false);
    setLyricsDoc(null);
    setLyricsStatusNote(null);
    setActiveLyric(EMPTY_LYRIC_SNAPSHOT);
    showToast('Lirik dihapus');
  }, [showToast]);

  const handleRemoveAudioFile = useCallback(() => {
    audioLoadSeqRef.current += 1;
    externalLyricsTrackRef.current = null;
    lyricsAbortRef.current?.abort();
    setIsAnalyzingLyrics(false);
    audio.removeFile();
    setLyricsDoc(null);
    setLyricsStatusNote(null);
    setSuggestedSearchQuery('');
    setActiveLyric(EMPTY_LYRIC_SNAPSHOT);
  }, [audio]);

  const handleTelemetryTick = useCallback(
    (payload: TelemetryTickPayload) => {
      setAudioLevels(payload.levels);
      setGestureSummary(payload.gesture);
      setActiveLyric(payload.lyric);
      setPerformanceMetrics((prev) => ({
        ...prev,
        renderFps: payload.renderFps,
        frameTimeMs: payload.frameTimeMs,
        trackingFps: tracking.trackingFpsRef.current,
      }));
    },
    [setPerformanceMetrics, tracking.trackingFpsRef],
  );

  // Keyboard shortcuts & fallback controls
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if (e.key === 'Escape') {
        if (lyricsModalOpen) {
          setLyricsModalOpen(false);
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
      }

      if (e.code === 'Space') {
        if (audio.track.fileName) {
          e.preventDefault();
          void audio.togglePlay();
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key >= '1' && key <= '6') {
        const target = LYRIC_MODES[Number(key) - 1];
        if (target) handleSelectMode(target.id);
      } else if (key === 'n') {
        cycleNextMode(false);
      } else if (key === 'r') {
        handleRandomizeNow();
      } else if (key === 'p') {
        const order = LYRIC_POSITIONS.map((p) => p.id);
        const nextPos =
          order[(order.indexOf(settings.lyricPosition) + 1) % order.length]!;
        handleSelectPosition(nextPos);
      } else if (key === 'o') {
        pointerFallbackRef.current.spreadKeyHeld = true;
      } else if (key === 'f') {
        pointerFallbackRef.current.gatherKeyHeld = true;
      } else if (key === 's') {
        setSettingsOpen((prev) => !prev);
      } else if (key === 'h') {
        setFocusMode((prev) => !prev);
      } else if (key === 'c') {
        handleToggleCamera();
      } else if (key === 'l') {
        const order: LyricsDisplayMode[] = ['3d', 'both', 'overlay', 'off'];
        const labels: Record<LyricsDisplayMode, string> = {
          '3d': 'Lirik: 3D Only',
          both: 'Lirik: 3D + Caption',
          overlay: 'Lirik: Caption Only',
          off: 'Lirik: Disembunyikan',
        };
        setSettings((prev) => {
          const nextMode =
            order[(order.indexOf(prev.lyricsDisplayMode) + 1) % order.length]!;
          showToast(labels[nextMode]);
          return { ...prev, lyricsDisplayMode: nextMode };
        });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'o') pointerFallbackRef.current.spreadKeyHeld = false;
      else if (key === 'f') pointerFallbackRef.current.gatherKeyHeld = false;
    };

    const onBlur = () => {
      pointerFallbackRef.current.spreadKeyHeld = false;
      pointerFallbackRef.current.gatherKeyHeld = false;
      pointerFallbackRef.current.active = false;
      pointerFallbackRef.current.isDown = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    audio,
    cycleNextMode,
    handleRandomizeNow,
    handleSelectMode,
    handleSelectPosition,
    handleToggleCamera,
    lyricsModalOpen,
    settings.lyricPosition,
    settingsOpen,
    showToast,
  ]);

  return (
    <div className="aura-shell">
      <HeaderBar
        cameraStatus={camera.status}
        trackingStatus={tracking.status}
        audioStatus={audio.track.status}
        audioFileName={audio.track.fileName}
        focusMode={focusMode}
        onToggleCamera={handleToggleCamera}
        onToggleFocusMode={() => setFocusMode((prev) => !prev)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className={`aura-workspace ${focusMode ? 'is-focus-mode' : ''}`}>
        <div className="aura-main-column">
          <VisualizerStage
            activeMode={activeMode}
            resolvedPosition={resolvedPosition}
            lyricPeekFront={lyricPeekFront}
            previewToken={previewToken}
            settings={settings}
            cameraStatus={camera.status}
            cameraError={camera.error}
            trackingError={tracking.error}
            segmentationStatus={segmentation.status}
            cameraVideoRef={camera.videoRef}
            foregroundCanvasRef={foregroundCanvasRef}
            stageOverlayCanvasRef={stageOverlayCanvasRef}
            customBackground={customBackground}
            audioEngineRef={audio.engineRef}
            lyricsDoc={lyricsDoc}
            activeLyric={activeLyric}
            gestureStabilizerRef={gestureStabilizerRef}
            interactionEngineRef={interactionEngineRef}
            pointerFallbackRef={pointerFallbackRef}
            performanceMetrics={performanceMetrics}
            trackingStatus={tracking.status}
            audioStatus={audio.track.status}
            audioEnergy={audioLevels.bass * 0.65 + audioLevels.volume * 0.35}
            stageToast={stageToast}
            onEnableCamera={() => void camera.enableCamera()}
            onDisableCamera={camera.disableCamera}
            onClearCameraError={() => {
              camera.clearError();
              tracking.clearError();
            }}
            onSelectMode={handleSelectMode}
            onSelectPosition={handleSelectPosition}
            onToggleAutoShuffle={handleToggleAutoShuffle}
            onToggleSmartAvoid={handleToggleSmartAvoid}
            onRandomizeNow={handleRandomizeNow}
            onSelectBackgroundVibe={handleSelectBackgroundVibe}
            onUploadBackgroundMedia={handleUploadBackgroundMedia}
            onClearBackgroundMedia={handleClearBackgroundMedia}
            onToggleLandmarks={() =>
              setSettings((prev) => ({
                ...prev,
                showLandmarks: !prev.showLandmarks,
              }))
            }
            onToggleMirror={() =>
              setSettings((prev) => ({
                ...prev,
                mirrorPreview: !prev.mirrorPreview,
              }))
            }
            onNextModeFromGesture={() => cycleNextMode(true)}
            onTelemetryTick={handleTelemetryTick}
          />

          <MusicPlayer
            track={audio.track}
            levels={audioLevels}
            lyricsDoc={lyricsDoc}
            isAnalyzingLyrics={isAnalyzingLyrics}
            onLoadFile={handleLoadAudioFile}
            onLoadLyricsFile={handleLoadLyricsFile}
            onOpenLyricsModal={() => setLyricsModalOpen(true)}
            onRemoveFile={handleRemoveAudioFile}
            onTogglePlay={() => void audio.togglePlay()}
            onSeek={audio.seek}
            onSetVolume={audio.setVolume}
            onToggleMute={audio.toggleMute}
            onClearError={audio.clearError}
          />
        </div>

        <aside className="aura-sidebar" aria-label="Gesture engine and guide">
          <GestureHUD summary={gestureSummary} />
        </aside>
      </main>

      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <LyricsModal
        open={lyricsModalOpen}
        lyricsDoc={lyricsDoc}
        lyricsStatusNote={lyricsStatusNote}
        isAnalyzing={isAnalyzingLyrics}
        initialSearchQuery={suggestedSearchQuery}
        offsetSec={settings.lyricsOffsetSec}
        onSelectOnlineCandidate={handleSelectOnlineCandidate}
        onLoadFile={handleLoadLyricsFile}
        onApplyText={handleApplyLyricsText}
        onClearLyrics={handleClearLyrics}
        onOffsetChange={(lyricsOffsetSec) =>
          setSettings((prev) => ({ ...prev, lyricsOffsetSec }))
        }
        onClose={() => setLyricsModalOpen(false)}
      />
    </div>
  );
}

export default App;
