import { Hand, Sparkles } from 'lucide-react';
import {
  GESTURE_LABELS,
  type ControlSource,
  type GestureType,
} from '../types/aura';

export interface LiveGestureSummary {
  handDetected: boolean;
  activeGesture: GestureType;
  confidence: number;
  spreadFactor: number;
  gatherFactor: number;
  pinchIntensity: number;
  controlSource: ControlSource;
  victoryCooldownRemainingMs: number;
}

interface GestureHUDProps {
  summary: LiveGestureSummary;
}

interface GuideEntry {
  gesture: GestureType;
  icon: string;
  label: string;
  effect: string;
  fallback: string;
}

const GESTURE_GUIDE: readonly GuideEntry[] = [
  {
    gesture: 'open_palm',
    icon: '✋',
    label: 'Open Palm',
    effect: 'Perbesar & lebarkan gema lirik 3D',
    fallback: 'Hold O',
  },
  {
    gesture: 'closed_fist',
    icon: '✊',
    label: 'Closed Fist',
    effect: 'Rapatkan & fokuskan lirik 3D',
    fallback: 'Hold F',
  },
  {
    gesture: 'pinch',
    icon: '🤏',
    label: 'Pinch',
    effect: 'Atur skala lirik 3D kontinu',
    fallback: 'Scroll',
  },
  {
    gesture: 'victory',
    icon: '✌️',
    label: 'Victory',
    effect: 'Ganti / acak mode lirik 3D',
    fallback: 'Key N / R',
  },
  {
    gesture: 'index_pointing',
    icon: '☝️',
    label: 'Index Pointing',
    effect: 'Miringkan & geser perspektif 3D',
    fallback: 'Pointer',
  },
];

export function GestureHUD({ summary }: GestureHUDProps) {
  const sourceLabel =
    summary.controlSource === 'hand'
      ? 'Hand Tracking'
      : summary.controlSource === 'pointer'
        ? 'Mouse / Key Fallback'
        : 'Idle — Audio Reactive';

  return (
    <section className="panel-card" aria-label="Gesture controls and guide">
      <div className="panel-header">
        <h2 className="panel-title">
          <Hand size={14} />
          Gesture Engine
        </h2>
        <span
          style={{
            fontSize: '0.69rem',
            color:
              summary.controlSource === 'hand'
                ? 'var(--accent-primary)'
                : 'var(--text-muted)',
            fontFamily: 'var(--font-mono)',
          }}
        >
          {sourceLabel}
        </span>
      </div>

      <div
        className={`gesture-active-box ${summary.activeGesture !== 'none' ? 'is-detected' : ''}`}
      >
        <div>
          <div className="gesture-name">
            {GESTURE_LABELS[summary.activeGesture]}
          </div>
          <div className="gesture-meta">
            {summary.handDetected
              ? summary.victoryCooldownRemainingMs > 0
                ? `Mode cooldown ${(summary.victoryCooldownRemainingMs / 1000).toFixed(1)}s`
                : 'Move hand to steer & tilt field'
              : 'Hover canvas or press keys for fallback'}
          </div>
        </div>
        <div className="gesture-confidence">
          {summary.handDetected && summary.confidence > 0
            ? `${Math.round(summary.confidence * 100)}%`
            : summary.controlSource === 'pointer'
              ? 'PTR'
              : '—'}
        </div>
      </div>

      <div className="gesture-metrics-grid">
        <div className="gesture-metric-tile">
          <div className="gesture-metric-top">
            <span>Spread</span>
            <span className="gesture-metric-val">
              {Math.round(Math.min(1, summary.spreadFactor) * 100)}%
            </span>
          </div>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-bass"
              style={{
                width: `${Math.min(100, Math.round(summary.spreadFactor * 100))}%`,
              }}
            />
          </div>
        </div>

        <div className="gesture-metric-tile">
          <div className="gesture-metric-top">
            <span>Gather</span>
            <span className="gesture-metric-val">
              {Math.round(Math.min(1, summary.gatherFactor) * 100)}%
            </span>
          </div>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-mid"
              style={{
                width: `${Math.min(100, Math.round(summary.gatherFactor * 100))}%`,
              }}
            />
          </div>
        </div>

        <div className="gesture-metric-tile">
          <div className="gesture-metric-top">
            <span>Pinch</span>
            <span className="gesture-metric-val">
              {Math.round(Math.min(1, summary.pinchIntensity) * 100)}%
            </span>
          </div>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-treble"
              style={{
                width: `${Math.min(100, Math.round(summary.pinchIntensity * 100))}%`,
              }}
            />
          </div>
        </div>
      </div>

      <div className="panel-header" style={{ marginTop: 2 }}>
        <span
          className="panel-title"
          style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}
        >
          <Sparkles size={12} />
          Gesture Guide
        </span>
        <span style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
          Fallback
        </span>
      </div>

      <div className="gesture-guide-list">
        {GESTURE_GUIDE.map((item) => {
          const isActive = summary.activeGesture === item.gesture;
          return (
            <div
              key={item.gesture}
              className={`gesture-guide-item ${isActive ? 'is-active' : ''}`}
            >
              <div className="gesture-guide-left">
                <span className="gesture-guide-badge" aria-hidden="true">
                  {item.icon}
                </span>
                <div>
                  <div className="gesture-guide-label">{item.label}</div>
                  <div className="gesture-guide-effect">{item.effect}</div>
                </div>
              </div>
              <span className="gesture-guide-key">{item.fallback}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
