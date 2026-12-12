import type { AppError, AudioMetrics, AudioStatus } from '../../types/aura';
import { clamp } from '../gesture/math';
import {
  computeBandEnergy,
  computeTimeDomainRms,
  EnergyPulseEstimator,
  resolveFrequencyBandBins,
  smoothAudioLevel,
  type ResolvedBandBins,
} from './frequencyBands';

export interface AudioEngineSnapshot {
  status: AudioStatus;
  fileName: string | null;
  fileSizeBytes: number | null;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  error: AppError | null;
}

type SnapshotListener = (snapshot: AudioEngineSnapshot) => void;

const DEFAULT_FFT_SIZE = 512;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export class AudioEngine {
  private readonly audioElement: HTMLAudioElement;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;

  private objectUrl: string | null = null;
  private fileName: string | null = null;
  private fileSizeBytes: number | null = null;
  private status: AudioStatus = 'idle';
  private error: AppError | null = null;
  private volume = 0.85;
  private muted = false;

  // Pre-allocated analysis buffers (zero per-frame allocations)
  private frequencyData: Uint8Array<ArrayBuffer> = new Uint8Array(
    new ArrayBuffer(DEFAULT_FFT_SIZE / 2),
  );
  private waveformData: Float32Array<ArrayBuffer> = new Float32Array(
    new ArrayBuffer(DEFAULT_FFT_SIZE),
  );
  private bandBins: ResolvedBandBins = resolveFrequencyBandBins(
    48000,
    DEFAULT_FFT_SIZE,
  );

  private smoothedBass = 0;
  private smoothedMid = 0;
  private smoothedTreble = 0;
  private smoothedVolume = 0;
  private readonly pulseEstimator = new EnergyPulseEstimator();

  private readonly metrics: AudioMetrics;
  private readonly listeners = new Set<SnapshotListener>();

  private readonly onLoadedMetadata: () => void;
  private readonly onCanPlay: () => void;
  private readonly onPlay: () => void;
  private readonly onPause: () => void;
  private readonly onEnded: () => void;
  private readonly onMediaError: () => void;

  constructor() {
    this.audioElement = new Audio();
    this.audioElement.preload = 'metadata';
    this.audioElement.volume = this.volume;
    this.audioElement.crossOrigin = 'anonymous';

    this.metrics = {
      bass: 0,
      mid: 0,
      treble: 0,
      volume: 0,
      energyPulse: 0,
      frequencyData: this.frequencyData,
      waveformData: this.waveformData,
      sampleRate: 48000,
      fftSize: DEFAULT_FFT_SIZE,
      isPlaying: false,
    };

    this.onLoadedMetadata = () => {
      if (this.status === 'loading') {
        this.status = 'ready';
      }
      this.emit();
    };

    this.onCanPlay = () => {
      if (this.status === 'loading') {
        this.status = 'ready';
        this.emit();
      }
    };

    this.onPlay = () => {
      this.status = 'playing';
      this.emit();
    };

    this.onPause = () => {
      if (this.fileName && this.status !== 'error') {
        this.status = 'paused';
        this.emit();
      }
    };

    this.onEnded = () => {
      if (this.fileName) {
        this.status = 'paused';
        this.emit();
      }
    };

    this.onMediaError = () => {
      if (!this.objectUrl) return;
      const mediaErr = this.audioElement.error;
      this.status = 'error';
      this.error = mapAudioMediaError(mediaErr?.code ?? 0, this.fileName);
      this.emit();
    };

    this.audioElement.addEventListener('loadedmetadata', this.onLoadedMetadata);
    this.audioElement.addEventListener('canplay', this.onCanPlay);
    this.audioElement.addEventListener('play', this.onPlay);
    this.audioElement.addEventListener('pause', this.onPause);
    this.audioElement.addEventListener('ended', this.onEnded);
    this.audioElement.addEventListener('error', this.onMediaError);
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getCurrentTime(): number {
    return Number.isFinite(this.audioElement.currentTime)
      ? this.audioElement.currentTime
      : 0;
  }

  public getDuration(): number {
    const raw = this.audioElement.duration;
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  public getSnapshot(): AudioEngineSnapshot {
    const rawDuration = this.audioElement.duration;
    const duration =
      Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;

    return {
      status: this.status,
      fileName: this.fileName,
      fileSizeBytes: this.fileSizeBytes,
      currentTime: Number.isFinite(this.audioElement.currentTime)
        ? this.audioElement.currentTime
        : 0,
      duration,
      volume: this.volume,
      muted: this.muted,
      error: this.error,
    };
  }

  /**
   * Lazily initializes the Web Audio graph ONCE on the persistent HTMLAudioElement:
   * HTMLAudioElement -> MediaElementAudioSourceNode -> AnalyserNode -> AudioContext.destination
   */
  private ensureAudioGraph(): boolean {
    if (this.audioContext && this.analyserNode && this.sourceNode) {
      return true;
    }

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      this.status = 'error';
      this.error = {
        source: 'audio',
        code: 'AUDIO_CONTEXT_UNAVAILABLE',
        title: 'Web Audio API Unavailable',
        message: 'This browser does not support AudioContext for live audio analysis.',
        recovery: 'Switch to a modern Chrome, Edge, or Firefox browser.',
      };
      this.emit();
      return false;
    }

    try {
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = DEFAULT_FFT_SIZE;
      analyser.smoothingTimeConstant = 0.72;
      analyser.minDecibels = -85;
      analyser.maxDecibels = -18;

      const source = ctx.createMediaElementSource(this.audioElement);
      source.connect(analyser);
      analyser.connect(ctx.destination);

      this.audioContext = ctx;
      this.sourceNode = source;
      this.analyserNode = analyser;

      this.frequencyData = new Uint8Array(
        new ArrayBuffer(analyser.frequencyBinCount),
      );
      this.waveformData = new Float32Array(new ArrayBuffer(analyser.fftSize));
      this.bandBins = resolveFrequencyBandBins(ctx.sampleRate, analyser.fftSize);

      this.metrics.frequencyData = this.frequencyData;
      this.metrics.waveformData = this.waveformData;
      this.metrics.sampleRate = ctx.sampleRate;
      this.metrics.fftSize = analyser.fftSize;

      return true;
    } catch (err) {
      this.status = 'error';
      this.error = {
        source: 'audio',
        code: 'AUDIO_GRAPH_FAILED',
        title: 'Audio Engine Failed to Start',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to initialize the Web Audio graph.',
        recovery:
          'Reload the page or choose another local audio file, then click Play.',
      };
      this.emit();
      return false;
    }
  }

  public loadFile(file: File): void {
    // Reject obviously empty or non-audio files cleanly
    if (file.size === 0) {
      this.status = 'error';
      this.error = {
        source: 'audio',
        code: 'EMPTY_AUDIO_FILE',
        title: 'Empty File Selected',
        message: `"${file.name}" has zero bytes and cannot be decoded.`,
        recovery: 'Choose a valid local MP3, WAV, OGG, FLAC, or M4A audio file.',
      };
      this.emit();
      return;
    }

    const lower = file.name.toLowerCase();
    const looksLikeAudio =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|ogg|oga|flac|m4a|aac|webm|opus)$/i.test(lower);

    if (!looksLikeAudio) {
      this.status = 'error';
      this.error = {
        source: 'audio',
        code: 'UNSUPPORTED_FILE_TYPE',
        title: 'Unsupported File Format',
        message: `"${file.name}" does not appear to be a browser-decodable audio file.`,
        recovery: 'Select a local MP3, WAV, OGG, M4A, or FLAC track.',
      };
      this.emit();
      return;
    }

    this.audioElement.pause();
    this.revokeCurrentObjectUrl();

    const nextUrl = URL.createObjectURL(file);
    this.objectUrl = nextUrl;
    this.fileName = file.name;
    this.fileSizeBytes = file.size;
    this.error = null;
    this.status = 'loading';
    this.pulseEstimator.reset();

    this.audioElement.src = nextUrl;
    this.audioElement.currentTime = 0;
    this.audioElement.load();
    this.emit();
  }

  public removeFile(): void {
    this.audioElement.pause();
    this.revokeCurrentObjectUrl();
    this.audioElement.removeAttribute('src');
    this.audioElement.load();

    this.fileName = null;
    this.fileSizeBytes = null;
    this.error = null;
    this.status = 'idle';
    this.resetAnalysisValues();
    this.emit();
  }

  public async play(): Promise<void> {
    if (!this.objectUrl) return;
    this.error = null;

    const graphOk = this.ensureAudioGraph();
    if (!graphOk) return;

    try {
      if (this.audioContext && this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      await this.audioElement.play();
    } catch (err) {
      const domErr = err as { name?: string; message?: string } | null;
      this.status = 'error';
      this.error = {
        source: 'audio',
        code: domErr?.name ?? 'PLAYBACK_FAILED',
        title:
          domErr?.name === 'NotAllowedError'
            ? 'Audio Playback Blocked'
            : 'Unable to Play Track',
        message:
          domErr?.message ||
          'Browser blocked or failed to start audio playback.',
        recovery:
          'Click the Play button again to resume browser AudioContext, or try another audio file (MP3/WAV).',
      };
      this.emit();
    }
  }

  public pause(): void {
    this.audioElement.pause();
  }

  public async togglePlay(): Promise<void> {
    if (this.audioElement.paused) {
      await this.play();
    } else {
      this.pause();
    }
  }

  public seek(seconds: number): void {
    const duration = this.audioElement.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    this.audioElement.currentTime = clamp(seconds, 0, duration);
    this.emit();
  }

  public setVolume(nextVolume: number): void {
    this.volume = clamp(nextVolume, 0, 1);
    this.audioElement.volume = this.volume;
    if (this.volume > 0 && this.muted) {
      this.muted = false;
      this.audioElement.muted = false;
    }
    this.emit();
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    this.audioElement.muted = this.muted;
    this.emit();
  }

  public clearError(): void {
    this.error = null;
    if (this.status === 'error') {
      this.status = this.fileName ? 'ready' : 'idle';
    }
    this.emit();
  }

  /**
   * Samples live FFT frequency bands, RMS volume, and time-domain waveform
   * without triggering React state updates. Safe to call every animation frame.
   */
  public sampleMetrics(deltaSec: number, nowMs: number): AudioMetrics {
    const isPlaying =
      !this.audioElement.paused &&
      !this.audioElement.ended &&
      this.analyserNode !== null &&
      this.audioContext?.state === 'running';

    this.metrics.isPlaying = isPlaying;

    if (isPlaying && this.analyserNode) {
      this.analyserNode.getByteFrequencyData(this.frequencyData);
      this.analyserNode.getFloatTimeDomainData(this.waveformData);

      const rawBass = computeBandEnergy(this.frequencyData, this.bandBins.bass, 1.08);
      const rawMid = computeBandEnergy(this.frequencyData, this.bandBins.mid, 1.2);
      const rawTreble = computeBandEnergy(
        this.frequencyData,
        this.bandBins.treble,
        1.42,
      );
      const rawVolume = computeTimeDomainRms(this.waveformData, 2.35);

      this.smoothedBass = smoothAudioLevel(this.smoothedBass, rawBass, deltaSec);
      this.smoothedMid = smoothAudioLevel(this.smoothedMid, rawMid, deltaSec);
      this.smoothedTreble = smoothAudioLevel(
        this.smoothedTreble,
        rawTreble,
        deltaSec,
      );
      this.smoothedVolume = smoothAudioLevel(
        this.smoothedVolume,
        rawVolume,
        deltaSec,
        22,
        7.5,
      );

      const compositeEnergy =
        this.smoothedBass * 0.55 + this.smoothedVolume * 0.45;
      this.metrics.energyPulse = this.pulseEstimator.update(
        compositeEnergy,
        deltaSec,
        nowMs,
      );
    } else {
      // Gracefully decay levels to zero when paused/idle
      this.smoothedBass = smoothAudioLevel(this.smoothedBass, 0, deltaSec, 12, 6);
      this.smoothedMid = smoothAudioLevel(this.smoothedMid, 0, deltaSec, 12, 6);
      this.smoothedTreble = smoothAudioLevel(
        this.smoothedTreble,
        0,
        deltaSec,
        12,
        6,
      );
      this.smoothedVolume = smoothAudioLevel(
        this.smoothedVolume,
        0,
        deltaSec,
        12,
        6,
      );
      this.metrics.energyPulse = this.pulseEstimator.update(0, deltaSec, nowMs);

      // Gently decay buffers toward silence when not playing
      for (let i = 0; i < this.frequencyData.length; i += 1) {
        const v = this.frequencyData[i] ?? 0;
        this.frequencyData[i] = v > 2 ? Math.floor(v * 0.84) : 0;
      }
      for (let i = 0; i < this.waveformData.length; i += 1) {
        const w = this.waveformData[i] ?? 0;
        this.waveformData[i] = Math.abs(w) > 0.002 ? w * 0.84 : 0;
      }
    }

    this.metrics.bass = this.smoothedBass;
    this.metrics.mid = this.smoothedMid;
    this.metrics.treble = this.smoothedTreble;
    this.metrics.volume = this.smoothedVolume;

    return this.metrics;
  }

  public dispose(): void {
    this.audioElement.pause();
    this.audioElement.removeEventListener('loadedmetadata', this.onLoadedMetadata);
    this.audioElement.removeEventListener('canplay', this.onCanPlay);
    this.audioElement.removeEventListener('play', this.onPlay);
    this.audioElement.removeEventListener('pause', this.onPause);
    this.audioElement.removeEventListener('ended', this.onEnded);
    this.audioElement.removeEventListener('error', this.onMediaError);

    this.revokeCurrentObjectUrl();
    this.audioElement.removeAttribute('src');

    try {
      this.sourceNode?.disconnect();
    } catch {
      // Ignore already-disconnected nodes
    }
    try {
      this.analyserNode?.disconnect();
    } catch {
      // Ignore already-disconnected nodes
    }
    this.sourceNode = null;
    this.analyserNode = null;

    if (this.audioContext) {
      void this.audioContext.close().catch(() => {
        // Ignore close failures on already-closed contexts
      });
      this.audioContext = null;
    }

    this.listeners.clear();
  }

  private revokeCurrentObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private resetAnalysisValues(): void {
    this.smoothedBass = 0;
    this.smoothedMid = 0;
    this.smoothedTreble = 0;
    this.smoothedVolume = 0;
    this.pulseEstimator.reset();
    this.frequencyData.fill(0);
    this.waveformData.fill(0);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

function mapAudioMediaError(code: number, fileName: string | null): AppError {
  const label = fileName ? `"${fileName}"` : 'the selected audio file';
  switch (code) {
    case MediaError.MEDIA_ERR_DECODE:
      return {
        source: 'audio',
        code: 'MEDIA_ERR_DECODE',
        title: 'Corrupt or Unreadable Audio',
        message: `The browser encountered a decoding error while reading ${label}.`,
        recovery: 'Try another MP3 or WAV track, or re-encode the file.',
      };
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return {
        source: 'audio',
        code: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
        title: 'Unsupported Audio Codec',
        message: `Your browser cannot decode the audio format of ${label}.`,
        recovery: 'Use standard MP3, WAV, or OGG Vorbis audio files.',
      };
    default:
      return {
        source: 'audio',
        code: `MEDIA_ERR_${code}`,
        title: 'Audio Load Error',
        message: `Failed to load ${label} into the local audio player.`,
        recovery: 'Select another local audio file and click Play.',
      };
  }
}
