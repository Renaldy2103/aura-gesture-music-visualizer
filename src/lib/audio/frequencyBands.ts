import { clamp } from '../gesture/math';

export interface FrequencyBandRangeHz {
  minHz: number;
  maxHz: number;
}

export interface FrequencyBandSpec {
  bass: FrequencyBandRangeHz;
  mid: FrequencyBandRangeHz;
  treble: FrequencyBandRangeHz;
}

export const DEFAULT_FREQUENCY_BANDS: FrequencyBandSpec = {
  bass: { minHz: 20, maxHz: 250 },
  mid: { minHz: 250, maxHz: 2000 },
  treble: { minHz: 2000, maxHz: 10000 },
};

export interface BinRange {
  startBin: number;
  endBin: number;
}

export interface ResolvedBandBins {
  bass: BinRange;
  mid: BinRange;
  treble: BinRange;
}

/**
 * Converts a target frequency (Hz) to an AnalyserNode FFT bin index
 * dynamically derived from the actual AudioContext sampleRate and fftSize.
 */
export function hzToBinIndex(
  hz: number,
  sampleRate: number,
  fftSize: number,
): number {
  const safeSampleRate = Math.max(8000, sampleRate);
  const safeFftSize = Math.max(32, fftSize);
  const binCount = Math.floor(safeFftSize / 2);
  const hzPerBin = safeSampleRate / safeFftSize;
  const rawIndex = Math.round(Math.max(0, hz) / hzPerBin);
  return clamp(rawIndex, 0, Math.max(0, binCount - 1));
}

/**
 * Resolves inclusive [startBin, endBin] indices for Bass, Mid, and Treble
 * for any sampleRate + fftSize configuration.
 */
export function resolveFrequencyBandBins(
  sampleRate: number,
  fftSize: number,
  spec: FrequencyBandSpec = DEFAULT_FREQUENCY_BANDS,
): ResolvedBandBins {
  const nyquist = Math.max(4000, sampleRate / 2);

  const toRange = (band: FrequencyBandRangeHz): BinRange => {
    const startBin = hzToBinIndex(band.minHz, sampleRate, fftSize);
    const clampedMaxHz = Math.min(band.maxHz, nyquist);
    const endBin = Math.max(
      startBin,
      hzToBinIndex(clampedMaxHz, sampleRate, fftSize),
    );
    return { startBin, endBin };
  };

  return {
    bass: toRange(spec.bass),
    mid: toRange(spec.mid),
    treble: toRange(spec.treble),
  };
}

/**
 * Computes normalized band energy in [0, 1] from 8-bit FFT magnitude bins (0..255).
 * Uses a mild power curve so subtle dynamics remain expressive without clipping.
 */
export function computeBandEnergy(
  frequencyData: Uint8Array,
  range: BinRange,
  gain = 1,
): number {
  if (frequencyData.length === 0) return 0;
  const start = clamp(range.startBin, 0, frequencyData.length - 1);
  const end = clamp(range.endBin, start, frequencyData.length - 1);

  let sum = 0;
  let count = 0;
  for (let i = start; i <= end; i += 1) {
    sum += frequencyData[i] ?? 0;
    count += 1;
  }

  if (count === 0) return 0;
  const meanNorm = sum / (count * 255);
  return clamp(Math.pow(meanNorm, 1.05) * gain, 0, 1);
}

/**
 * Computes normalized time-domain RMS amplitude in [0, 1] from float waveform samples (-1..1).
 */
export function computeTimeDomainRms(
  waveformData: Float32Array,
  gain = 2.35,
): number {
  if (waveformData.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < waveformData.length; i += 1) {
    const sample = waveformData[i] ?? 0;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / waveformData.length);
  return clamp(rms * gain, 0, 1);
}

/**
 * Asymmetric attack/release exponential smoother for musical responsiveness:
 * rises crisply on transients, decays gracefully on silence.
 */
export function smoothAudioLevel(
  current: number,
  target: number,
  deltaSec: number,
  attackSpeed = 24,
  releaseSpeed = 8.5,
): number {
  const dt = Math.max(0, deltaSec);
  const speed = target >= current ? attackSpeed : releaseSpeed;
  const alpha = 1 - Math.exp(-speed * dt);
  return clamp(current + (target - current) * alpha, 0, 1);
}

/**
 * Lightweight energy-transient pulse estimator with a refractory cooldown.
 * Produces a 0..1 visual accent pulse on sudden energy rises; this is an
 * approximate energy pulse and is intentionally not labeled musical beat detection.
 */
export class EnergyPulseEstimator {
  private baseline = 0;
  private pulseValue = 0;
  private lastTriggerMs = -Infinity;
  private readonly cooldownMs: number;
  private readonly thresholdDelta: number;

  constructor(options: { cooldownMs?: number; thresholdDelta?: number } = {}) {
    this.cooldownMs = options.cooldownMs ?? 240;
    this.thresholdDelta = options.thresholdDelta ?? 0.14;
  }

  public update(energy: number, deltaSec: number, nowMs: number): number {
    const safeEnergy = clamp(energy, 0, 1);
    const dt = clamp(deltaSec, 0, 0.1);

    // Slow rolling baseline energy
    const baseAlpha = 1 - Math.exp(-3.2 * dt);
    this.baseline = this.baseline + (safeEnergy - this.baseline) * baseAlpha;

    const delta = safeEnergy - this.baseline;
    if (
      delta >= this.thresholdDelta &&
      safeEnergy >= 0.22 &&
      nowMs - this.lastTriggerMs >= this.cooldownMs
    ) {
      this.pulseValue = clamp(0.65 + delta * 1.4, 0, 1);
      this.lastTriggerMs = nowMs;
    } else {
      // Smooth exponential decay
      this.pulseValue *= Math.exp(-7.5 * dt);
      if (this.pulseValue < 0.005) this.pulseValue = 0;
    }

    return this.pulseValue;
  }

  public reset(): void {
    this.baseline = 0;
    this.pulseValue = 0;
    this.lastTriggerMs = -Infinity;
  }
}
