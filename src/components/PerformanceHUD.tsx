import {
  QUALITY_PRESET_CONFIG,
  type AudioStatus,
  type HandTrackingStatus,
  type PerformanceMetrics,
} from '../types/aura';

interface PerformanceHUDProps {
  metrics: PerformanceMetrics;
  trackingStatus: HandTrackingStatus;
  audioStatus: AudioStatus;
}

export function PerformanceHUD({
  metrics,
  trackingStatus,
  audioStatus,
}: PerformanceHUDProps) {
  const fpsTone =
    metrics.renderFps >= 45
      ? 'is-good'
      : metrics.renderFps >= 25
        ? 'is-accent'
        : 'is-warn';

  const trackingLabel =
    trackingStatus === 'hand-detected'
      ? `${metrics.trackingFps} FPS`
      : trackingStatus === 'waiting-hand'
        ? `Scan ${metrics.trackingFps} FPS`
        : trackingStatus === 'loading-model'
          ? 'Loading'
          : trackingStatus === 'error'
            ? 'Error'
            : 'Off';

  const audioLabel =
    audioStatus === 'playing'
      ? 'Live'
      : audioStatus === 'paused'
        ? 'Paused'
        : audioStatus === 'ready'
          ? 'Ready'
          : audioStatus === 'error'
            ? 'Error'
            : 'Idle';

  return (
    <div className="perf-hud" aria-label="Performance telemetry">
      <div className="perf-hud-item">
        <span className="perf-hud-label">FPS</span>
        <span className={`perf-hud-value ${fpsTone}`}>
          {metrics.isDocumentHidden ? 'Paused' : metrics.renderFps}
        </span>
      </div>

      <div className="perf-hud-item">
        <span className="perf-hud-label">Track</span>
        <span className="perf-hud-value is-accent">{trackingLabel}</span>
      </div>

      <div className="perf-hud-item">
        <span className="perf-hud-label">Audio</span>
        <span className="perf-hud-value">{audioLabel}</span>
      </div>

      <div className="perf-hud-item">
        <span className="perf-hud-label">Qual</span>
        <span className="perf-hud-value">
          {QUALITY_PRESET_CONFIG[metrics.quality].label}
        </span>
      </div>
    </div>
  );
}
