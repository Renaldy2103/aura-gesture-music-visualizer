import {
  Camera,
  CameraOff,
  Maximize2,
  Minimize2,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type {
  AudioStatus,
  CameraStatus,
  HandTrackingStatus,
} from '../types/aura';

interface HeaderBarProps {
  cameraStatus: CameraStatus;
  trackingStatus: HandTrackingStatus;
  audioStatus: AudioStatus;
  audioFileName: string | null;
  focusMode: boolean;
  onToggleCamera: () => void;
  onToggleFocusMode: () => void;
  onOpenSettings: () => void;
}

function getCameraLabel(
  cameraStatus: CameraStatus,
  trackingStatus: HandTrackingStatus,
): { text: string; tone: string } {
  if (cameraStatus === 'error' || trackingStatus === 'error') {
    return { text: 'Camera Error', tone: 'is-error' };
  }
  if (cameraStatus === 'requesting') {
    return { text: 'Starting Cam…', tone: 'is-warn' };
  }
  if (cameraStatus === 'off') {
    return { text: 'Face Cam Off', tone: '' };
  }
  if (trackingStatus === 'loading-model') {
    return { text: 'Loading Hand CV…', tone: 'is-warn' };
  }
  if (trackingStatus === 'hand-detected') {
    return { text: 'Hand Detected', tone: 'is-active' };
  }
  return { text: 'Face Cam Live', tone: 'is-accent' };
}

function getAudioLabel(
  audioStatus: AudioStatus,
  fileName: string | null,
): { text: string; tone: string } {
  switch (audioStatus) {
    case 'playing':
      return { text: 'Audio Playing', tone: 'is-active' };
    case 'paused':
      return { text: 'Audio Paused', tone: 'is-accent' };
    case 'ready':
      return { text: fileName ? 'Track Ready' : 'Audio Ready', tone: 'is-accent' };
    case 'loading':
      return { text: 'Loading Track…', tone: 'is-warn' };
    case 'error':
      return { text: 'Audio Error', tone: 'is-error' };
    default:
      return { text: 'No Audio Selected', tone: '' };
  }
}

export function HeaderBar({
  cameraStatus,
  trackingStatus,
  audioStatus,
  audioFileName,
  focusMode,
  onToggleCamera,
  onToggleFocusMode,
  onOpenSettings,
}: HeaderBarProps) {
  const camBadge = getCameraLabel(cameraStatus, trackingStatus);
  const audioBadge = getAudioLabel(audioStatus, audioFileName);
  const isCamActive = cameraStatus === 'active';

  return (
    <header className="aura-header">
      <div className="aura-brand">
        <div className="aura-brand-mark" aria-hidden="true">
          <div className="aura-brand-dot" />
        </div>
        <div>
          <span className="aura-wordmark">AURA</span>
          <span className="aura-subtitle">Face Cam 3D Lyrics &amp; Gesture Stage</span>
        </div>
      </div>

      <div className="aura-header-status" aria-label="System status">
        <span className={`status-pill ${camBadge.tone}`}>
          <span className="status-dot" />
          {camBadge.text}
        </span>

        <span className={`status-pill ${audioBadge.tone}`}>
          <span className="status-dot" />
          {audioBadge.text}
        </span>

        <span
          className="status-pill"
          title="Video kamera & audio diproses 100% lokal di browser. Pencarian lirik otomatis hanya mengirim judul/artis."
        >
          <ShieldCheck size={13} style={{ color: 'var(--accent-primary)' }} />
          Local Camera &amp; Audio
        </span>
      </div>

      <div className="aura-header-actions">
        <button
          type="button"
          className={`icon-btn ${isCamActive ? 'is-danger' : 'is-primary'}`}
          onClick={onToggleCamera}
          disabled={cameraStatus === 'requesting'}
          title="Toggle Face Cam (C)"
        >
          {isCamActive ? <CameraOff size={15} /> : <Camera size={15} />}
          <span>{isCamActive ? 'Stop Cam' : 'Face Cam'}</span>
        </button>

        <button
          type="button"
          className={`icon-btn ${focusMode ? 'is-active' : ''}`}
          onClick={onToggleFocusMode}
          title="Full Screen Face Cam Stage (H)"
        >
          {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          <span>{focusMode ? 'Show Gestures' : 'Full Cam'}</span>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          title="Settings (S)"
        >
          <Settings size={15} />
          <span>Settings</span>
        </button>
      </div>
    </header>
  );
}
