import { RotateCcw, X } from 'lucide-react';
import { COLOR_PALETTE_LIST } from '../lib/visualizers/palettes';
import {
  DEFAULT_SETTINGS,
  LYRIC_POSITIONS,
  QUALITY_PRESET_CONFIG,
  type AuraSettings,
  type LyricsDisplayMode,
  type QualityPreset,
} from '../types/aura';

interface SettingsPanelProps {
  open: boolean;
  settings: AuraSettings;
  onChange: (next: AuraSettings) => void;
  onClose: () => void;
}

const QUALITY_OPTIONS: readonly QualityPreset[] = ['low', 'medium', 'high'];

const LYRICS_MODE_OPTIONS: ReadonlyArray<{
  id: LyricsDisplayMode;
  label: string;
}> = [
  { id: '3d', label: '3D Only' },
  { id: 'both', label: '3D + Cap' },
  { id: 'overlay', label: 'Cap Only' },
  { id: 'off', label: 'Off' },
];

export function SettingsPanel({
  open,
  settings,
  onChange,
  onClose,
}: SettingsPanelProps) {
  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AURA Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="settings-drawer">
        <div className="settings-header">
          <h2>Stage &amp; Performance Settings</h2>
          <button
            type="button"
            className="icon-btn icon-btn-square"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={16} />
          </button>
        </div>

        <div className="settings-body">
          {/* Performance / Quality Preset */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Performance Profile</span>
              <span className="setting-value">
                {QUALITY_PRESET_CONFIG[settings.quality].label} (DPR ≤{' '}
                {QUALITY_PRESET_CONFIG[settings.quality].maxDpr})
              </span>
            </div>
            <div className="segmented-control">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className={`segmented-btn ${settings.quality === q ? 'is-selected' : ''}`}
                  onClick={() => onChange({ ...settings, quality: q })}
                >
                  {QUALITY_PRESET_CONFIG[q].label}
                </button>
              ))}
            </div>
            <span className="setting-hint">
              Mengatur resolusi cutout kamera (≤{' '}
              {QUALITY_PRESET_CONFIG[settings.quality].maxCutoutWidth}px), tracking (
              {QUALITY_PRESET_CONFIG[settings.quality].targetTrackingFps} FPS), dan DPR.
              Pilih Eco / Fast untuk FPS maksimal di laptop ringan.
            </span>
          </div>

          {/* 3D Lyric Position */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Posisi Lirik 3D</span>
              <span className="setting-value">
                {
                  LYRIC_POSITIONS.find((p) => p.id === settings.lyricPosition)
                    ?.label
                }
              </span>
            </div>
            <div
              className="segmented-control"
              style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}
            >
              {LYRIC_POSITIONS.map((pos) => (
                <button
                  key={pos.id}
                  type="button"
                  className={`segmented-btn ${settings.lyricPosition === pos.id ? 'is-selected' : ''}`}
                  onClick={() =>
                    onChange({ ...settings, lyricPosition: pos.id })
                  }
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>

          {/* Audio Sensitivity */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Audio Reactivity</span>
              <span className="setting-value">
                {settings.audioSensitivity.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              className="aura-range"
              min={0.3}
              max={2.0}
              step={0.05}
              value={settings.audioSensitivity}
              onChange={(e) =>
                onChange({
                  ...settings,
                  audioSensitivity: Number(e.target.value),
                })
              }
              aria-label="Audio reactivity"
            />
          </div>

          {/* Gesture Sensitivity */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Gesture Sensitivity</span>
              <span className="setting-value">
                {settings.gestureSensitivity.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              className="aura-range"
              min={0.3}
              max={2.0}
              step={0.05}
              value={settings.gestureSensitivity}
              onChange={(e) =>
                onChange({
                  ...settings,
                  gestureSensitivity: Number(e.target.value),
                })
              }
              aria-label="Gesture sensitivity"
            />
          </div>

          {/* Color Theme */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Color Theme</span>
            </div>
            <div className="theme-grid">
              {COLOR_PALETTE_LIST.map((palette) => (
                <button
                  key={palette.id}
                  type="button"
                  className={`theme-swatch-btn ${settings.colorTheme === palette.id ? 'is-selected' : ''}`}
                  onClick={() =>
                    onChange({ ...settings, colorTheme: palette.id })
                  }
                >
                  <span className="theme-dots" aria-hidden="true">
                    {palette.swatches.map((hex) => (
                      <span
                        key={hex}
                        className="theme-dot"
                        style={{ background: hex }}
                      />
                    ))}
                  </span>
                  <span className="theme-name">{palette.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Lyrics Output & Offset */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Tampilan Lirik</span>
              <span className="setting-value">
                {
                  LYRICS_MODE_OPTIONS.find(
                    (o) => o.id === settings.lyricsDisplayMode,
                  )?.label
                }
              </span>
            </div>
            <div
              className="segmented-control"
              style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}
            >
              {LYRICS_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`segmented-btn ${settings.lyricsDisplayMode === opt.id ? 'is-selected' : ''}`}
                  onClick={() =>
                    onChange({ ...settings, lyricsDisplayMode: opt.id })
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="setting-label-row" style={{ marginTop: 4 }}>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                Lyric Timing Offset
              </span>
              <span className="setting-value">
                {settings.lyricsOffsetSec >= 0
                  ? `+${settings.lyricsOffsetSec.toFixed(1)}s`
                  : `${settings.lyricsOffsetSec.toFixed(1)}s`}
              </span>
            </div>
            <input
              type="range"
              className="aura-range"
              min={-3}
              max={3}
              step={0.1}
              value={settings.lyricsOffsetSec}
              onChange={(e) =>
                onChange({
                  ...settings,
                  lyricsOffsetSec: Number(e.target.value),
                })
              }
              aria-label="Lyric timing offset"
            />
          </div>

          {/* Toggles */}
          <div className="setting-group">
            <div className="setting-label-row">
              <span>Face Cam Depth &amp; Automation</span>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  Auto-Acak Mode Lirik 3D
                </div>
                <div className="setting-hint">
                  Otomatis mengganti gaya lirik 3D setiap beberapa baris lagu
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoShuffleMode}
                className={`toggle-switch ${settings.autoShuffleMode ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    autoShuffleMode: !settings.autoShuffleMode,
                  })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  Anti-Tertutup (Auto-Dodge + Peek)
                </div>
                <div className="setting-hint">
                  Lirik otomatis menghindar ke ruang kosong di sekitar wajah, atau naik ke depan saat kamu terlalu dekat ke kamera
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.smartAvoidUser}
                className={`toggle-switch ${settings.smartAvoidUser ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    smartAvoidUser: !settings.smartAvoidUser,
                  })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  3D Lyrics Behind You (Depth Cutout)
                </div>
                <div className="setting-hint">
                  Memisahkan wajahmu di depan Lirik 3D &amp; background (matikan untuk FPS ekstra tinggi)
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.personDepthCutout}
                className={`toggle-switch ${settings.personDepthCutout ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    personDepthCutout: !settings.personDepthCutout,
                  })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>

            <div className="setting-group" style={{ gap: 6 }}>
              <div className="setting-label-row">
                <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Background Dim / Contrast
                </span>
                <span className="setting-value">
                  {Math.round(settings.backgroundDim * 100)}%
                </span>
              </div>
              <input
                type="range"
                className="aura-range"
                min={0.1}
                max={0.95}
                step={0.05}
                value={settings.backgroundDim}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    backgroundDim: Number(e.target.value),
                  })
                }
                aria-label="Background dim intensity"
              />
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  Auto-Analyze Lyrics on Song Load
                </div>
                <div className="setting-hint">
                  Membaca tag tertanam &amp; mencari lirik sinkron dari judul/artis (audio tetap lokal)
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoSearchLyrics}
                className={`toggle-switch ${settings.autoSearchLyrics ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    autoSearchLyrics: !settings.autoSearchLyrics,
                  })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  Hand Landmark Trace
                </div>
                <div className="setting-hint">
                  Tampilkan garis 21 titik tangan di atas Face Cam
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showLandmarks}
                className={`toggle-switch ${settings.showLandmarks ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({ ...settings, showLandmarks: !settings.showLandmarks })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  Mirror Face Cam
                </div>
                <div className="setting-hint">
                  Gerakan horizontal konsisten seperti cermin
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.mirrorPreview}
                className={`toggle-switch ${settings.mirrorPreview ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({ ...settings, mirrorPreview: !settings.mirrorPreview })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                  Performance HUD
                </div>
                <div className="setting-hint">
                  Tampilkan FPS, tracking rate, dan profil performa
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showPerformanceHud}
                className={`toggle-switch ${settings.showPerformanceHud ? 'is-on' : ''}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    showPerformanceHud: !settings.showPerformanceHud,
                  })
                }
              >
                <span className="toggle-knob" />
              </button>
            </div>
          </div>
        </div>

        <div className="settings-footer">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onChange({ ...DEFAULT_SETTINGS })}
          >
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
          </button>
          <button type="button" className="icon-btn is-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </aside>
    </div>
  );
}
