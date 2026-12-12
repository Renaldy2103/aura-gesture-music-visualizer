export type LyricModeId =
  | 'cinema-arc'
  | 'kinetic-pop'
  | 'vertical-rail'
  | 'echo-stack'
  | 'neon-ribbon'
  | 'minimal-editorial';

export type LyricPositionId =
  | 'top'
  | 'center'
  | 'bottom'
  | 'left'
  | 'right'
  | 'random';

export type ResolvedLyricPosition = Exclude<LyricPositionId, 'random'>;

export type QualityPreset = 'low' | 'medium' | 'high';

export type ColorThemeId =
  | 'aura-cyan'
  | 'deep-nebula'
  | 'solar-pulse'
  | 'glacial-ice';

export type GestureType =
  | 'none'
  | 'open_palm'
  | 'closed_fist'
  | 'pinch'
  | 'victory'
  | 'index_pointing';

export type CameraStatus = 'off' | 'requesting' | 'active' | 'error';

export type HandTrackingStatus =
  | 'idle'
  | 'loading-model'
  | 'waiting-hand'
  | 'hand-detected'
  | 'error';

export type AudioStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'error';

export type ControlSource = 'hand' | 'pointer' | 'idle';

export type LyricsDisplayMode = '3d' | 'both' | 'overlay' | 'off';

export type BackgroundVibeId =
  | 'live-room'
  | 'aurora'
  | 'midnight'
  | 'custom-media';

export interface CustomBackgroundMedia {
  kind: 'video' | 'image';
  url: string;
  fileName: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
}

export interface HandDetectionFrame {
  landmarks: NormalizedLandmark[] | null;
  timestampMs: number;
  handedness: 'Left' | 'Right' | 'Unknown';
}

export interface RawGestureClassification {
  gesture: GestureType;
  confidence: number;
  pinchDistance: number;
  pinchStrength: number;
  palmCenter: Point2D;
  indexTip: Point2D;
  palmScale: number;
  extendedCount: number;
}

export interface StabilizedGestureState {
  handDetected: boolean;
  activeGesture: GestureType;
  rawGesture: GestureType;
  confidence: number;
  spreadFactor: number;
  gatherFactor: number;
  pinchIntensity: number;
  isPinching: boolean;
  indexInfluence: Point2D;
  indexInfluenceActive: boolean;
  handOffset: Point2D;
  victoryTriggered: boolean;
  victoryCooldownRemainingMs: number;
}

export interface AudioMetrics {
  bass: number;
  mid: number;
  treble: number;
  volume: number;
  energyPulse: number;
  frequencyData: Uint8Array<ArrayBuffer>;
  waveformData: Float32Array<ArrayBuffer>;
  sampleRate: number;
  fftSize: number;
  isPlaying: boolean;
}

export interface AudioTrackState {
  status: AudioStatus;
  fileName: string | null;
  fileSizeBytes: number | null;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  error: AppError | null;
}

export interface PointerFallbackState {
  active: boolean;
  x: number;
  y: number;
  isDown: boolean;
  intensity: number;
  spreadKeyHeld: boolean;
  gatherKeyHeld: boolean;
}

export interface LyricLine {
  timeSec: number;
  endTimeSec?: number;
  text: string;
}

export interface TrackMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
}

export interface LyricsDocument {
  source:
    | 'embedded-synced'
    | 'embedded-unsynced'
    | 'auto-online-synced'
    | 'auto-online-unsynced'
    | 'file-lrc'
    | 'file-srt'
    | 'file-txt'
    | 'manual';
  sourceLabel: string;
  isSynced: boolean;
  lines: LyricLine[];
}

export interface ActiveLyricSnapshot {
  hasLyrics: boolean;
  isSynced: boolean;
  activeIndex: number;
  prevText: string | null;
  activeText: string | null;
  nextText: string | null;
  lineProgress: number;
}

export interface AuraSettings {
  audioSensitivity: number;
  gestureSensitivity: number;
  colorTheme: ColorThemeId;
  quality: QualityPreset;
  showLandmarks: boolean;
  mirrorPreview: boolean;
  showPerformanceHud: boolean;
  backgroundVibe: BackgroundVibeId;
  personDepthCutout: boolean;
  smartAvoidUser: boolean;
  backgroundDim: number;
  lyricsDisplayMode: LyricsDisplayMode;
  lyricsOffsetSec: number;
  autoSearchLyrics: boolean;
  lyricPosition: LyricPositionId;
  autoShuffleMode: boolean;
}

export interface VisualizerFrameState {
  deltaSec: number;
  elapsedSec: number;
  bass: number;
  mid: number;
  treble: number;
  volume: number;
  energyPulse: number;
  frequencyData: Uint8Array<ArrayBuffer>;
  waveformData: Float32Array<ArrayBuffer>;
  spreadFactor: number;
  gatherFactor: number;
  pinchIntensity: number;
  isPinching: boolean;
  influencePoint: Point2D;
  influenceActive: boolean;
  directionalOffset: Point2D;
  handDetected: boolean;
  activeGesture: GestureType;
  controlSource: ControlSource;
  audioSensitivity: number;
  gestureSensitivity: number;
}

export interface AppError {
  source: 'camera' | 'hand-tracking' | 'audio' | 'webgl';
  code: string;
  title: string;
  message: string;
  recovery: string;
}

export interface PerformanceMetrics {
  renderFps: number;
  trackingFps: number;
  frameTimeMs: number;
  quality: QualityPreset;
  isDocumentHidden: boolean;
}

export interface LyricModeMeta {
  id: LyricModeId;
  name: string;
  shortName: string;
  description: string;
  shortcut: string;
}

export const LYRIC_MODES: readonly LyricModeMeta[] = [
  {
    id: 'cinema-arc',
    name: 'Cinema Arc',
    shortName: 'Cinema',
    description: 'Busur lirik 3D lebar melengkung dengan glow atmosferik di belakangmu.',
    shortcut: '1',
  },
  {
    id: 'kinetic-pop',
    name: 'Kinetic Pop',
    shortName: 'Kinetic',
    description: 'Tipografi besar berenergi dengan pantulan elastis mengikuti hentakan bass.',
    shortcut: '2',
  },
  {
    id: 'vertical-rail',
    name: 'Vertical Rail',
    shortName: 'Side Rail',
    description: 'Tata letak editorial rapi dengan aksen garis cahaya — pas untuk posisi samping.',
    shortcut: '3',
  },
  {
    id: 'echo-stack',
    name: '3D Echo Depth',
    shortName: '3D Echo',
    description: 'Tiga lapisan gema lirik 3D bertumpuk yang melebar mengikuti bass & gestur tangan.',
    shortcut: '4',
  },
  {
    id: 'neon-ribbon',
    name: 'Tilted Ribbon',
    shortName: 'Ribbon',
    description: 'Pita lirik 3D diagonal bergaya poster konser dengan huruf kapital tegas.',
    shortcut: '5',
  },
  {
    id: 'minimal-editorial',
    name: 'Minimal Whisper',
    shortName: 'Minimal',
    description: 'Tipografi minimalis elegan dan tenang dengan cahaya lembut dan kontras bersih.',
    shortcut: '6',
  },
] as const;

export const LYRIC_POSITIONS: ReadonlyArray<{
  id: LyricPositionId;
  label: string;
}> = [
  { id: 'top', label: 'Atas' },
  { id: 'center', label: 'Tengah' },
  { id: 'bottom', label: 'Bawah' },
  { id: 'left', label: 'Kiri' },
  { id: 'right', label: 'Kanan' },
  { id: 'random', label: 'Acak' },
] as const;

export const QUALITY_PRESET_CONFIG: Record<
  QualityPreset,
  {
    label: string;
    maxDpr: number;
    targetTrackingFps: number;
    targetSegmentationFps: number;
    maxCutoutWidth: number;
    antialias: boolean;
  }
> = {
  low: {
    label: 'Eco / Fast',
    maxDpr: 1,
    targetTrackingFps: 12,
    targetSegmentationFps: 14,
    maxCutoutWidth: 480,
    antialias: false,
  },
  medium: {
    label: 'Balanced',
    maxDpr: 1.25,
    targetTrackingFps: 15,
    targetSegmentationFps: 18,
    maxCutoutWidth: 640,
    antialias: false,
  },
  high: {
    label: 'Crisp',
    maxDpr: 1.5,
    targetTrackingFps: 20,
    targetSegmentationFps: 24,
    maxCutoutWidth: 768,
    antialias: true,
  },
};

export const DEFAULT_SETTINGS: AuraSettings = {
  audioSensitivity: 1.0,
  gestureSensitivity: 1.0,
  colorTheme: 'aura-cyan',
  quality: 'medium',
  showLandmarks: true,
  mirrorPreview: true,
  showPerformanceHud: true,
  backgroundVibe: 'live-room',
  personDepthCutout: true,
  smartAvoidUser: true,
  backgroundDim: 0.48,
  lyricsDisplayMode: '3d',
  lyricsOffsetSec: 0,
  autoSearchLyrics: true,
  lyricPosition: 'top',
  autoShuffleMode: false,
};

export const GESTURE_LABELS: Record<GestureType, string> = {
  none: 'Neutral',
  open_palm: 'Open Palm',
  closed_fist: 'Closed Fist',
  pinch: 'Pinch',
  victory: 'Victory',
  index_pointing: 'Index Pointing',
};
