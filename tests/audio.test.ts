import { describe, expect, it } from 'vitest';
import {
  computeBandEnergy,
  computeTimeDomainRms,
  EnergyPulseEstimator,
  hzToBinIndex,
  resolveFrequencyBandBins,
  smoothAudioLevel,
} from '../src/lib/audio/frequencyBands';

describe('frequency bin derivation', () => {
  it('derives bin indices dynamically from sampleRate and fftSize', () => {
    // At 48000 Hz / 1024 FFT => 46.875 Hz per bin
    expect(hzToBinIndex(46.875, 48000, 1024)).toBe(1);
    expect(hzToBinIndex(250, 48000, 1024)).toBe(5);

    // At 44100 Hz / 2048 FFT => 21.533 Hz per bin
    expect(hzToBinIndex(250, 44100, 2048)).toBe(12);

    // Upper clamp respects binCount - 1
    expect(hzToBinIndex(30000, 44100, 1024)).toBe(511);
  });

  it('resolves non-overlapping ordered bands for bass, mid, and treble', () => {
    const bins48k = resolveFrequencyBandBins(48000, 1024);
    const bins96k = resolveFrequencyBandBins(96000, 2048);

    expect(bins48k.bass.startBin).toBeLessThanOrEqual(bins48k.bass.endBin);
    expect(bins48k.mid.startBin).toBe(bins48k.bass.endBin);
    expect(bins48k.mid.endBin).toBeGreaterThan(bins48k.bass.endBin);
    expect(bins48k.treble.endBin).toBeGreaterThan(bins48k.mid.endBin);

    // Same Hz/bin ratio (48000/1024 === 96000/2048 === 46.875) gives identical indices
    expect(bins96k.bass).toEqual(bins48k.bass);
    expect(bins96k.mid).toEqual(bins48k.mid);
    expect(bins96k.treble).toEqual(bins48k.treble);
  });
});

describe('audio energy normalization and smoothing', () => {
  it('normalizes band energies into [0, 1]', () => {
    const silent = new Uint8Array(512);
    const full = new Uint8Array(512).fill(255);
    const bins = resolveFrequencyBandBins(48000, 1024);

    expect(computeBandEnergy(silent, bins.bass)).toBe(0);
    expect(computeBandEnergy(full, bins.bass)).toBe(1);

    // Isolate energy purely in bass bins
    const bassOnly = new Uint8Array(512);
    for (let i = bins.bass.startBin; i <= bins.bass.endBin; i += 1) {
      bassOnly[i] = 200;
    }
    expect(computeBandEnergy(bassOnly, bins.bass)).toBeGreaterThan(0.6);
    expect(computeBandEnergy(bassOnly, bins.treble)).toBe(0);
  });

  it('computes accurate normalized time-domain RMS', () => {
    const silence = new Float32Array(1024);
    expect(computeTimeDomainRms(silence)).toBe(0);

    // Pure sine wave of amplitude 0.5 has RMS = 0.5 / sqrt(2) ~= 0.35355
    const sine = new Float32Array(1024);
    for (let i = 0; i < sine.length; i += 1) {
      sine[i] = 0.5 * Math.sin((i / sine.length) * Math.PI * 16);
    }
    const rmsUnityGain = computeTimeDomainRms(sine, 1);
    expect(rmsUnityGain).toBeCloseTo(0.5 / Math.SQRT2, 2);

    // High gain still clamps cleanly at 1
    expect(computeTimeDomainRms(sine, 10)).toBe(1);
  });

  it('smooths with faster attack than release', () => {
    const attacked = smoothAudioLevel(0, 1, 0.016, 24, 6);
    const released = smoothAudioLevel(1, 0, 0.016, 24, 6);
    expect(attacked).toBeGreaterThan(1 - released);
  });

  it('triggers energy pulse on sudden transient and respects refractory cooldown', () => {
    const detector = new EnergyPulseEstimator({
      cooldownMs: 250,
      thresholdDelta: 0.14,
    });

    // Establish low baseline
    let pulse = 0;
    for (let t = 0; t < 500; t += 20) {
      pulse = detector.update(0.1, 0.02, t);
    }
    expect(pulse).toBe(0);

    // Sudden spike triggers pulse
    const triggered = detector.update(0.75, 0.02, 520);
    expect(triggered).toBeGreaterThan(0.6);

    // Another spike 60 ms later is inside cooldown and decays instead of re-triggering
    const duringCooldown = detector.update(0.85, 0.02, 580);
    expect(duringCooldown).toBeLessThan(triggered);

    // Let baseline settle again and trigger after cooldown passes
    for (let t = 600; t < 1500; t += 20) {
      detector.update(0.1, 0.02, t);
    }
    const retriggered = detector.update(0.8, 0.02, 1520);
    expect(retriggered).toBeGreaterThan(0.6);
  });
});
