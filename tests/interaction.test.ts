import { describe, expect, it } from 'vitest';
import { createNeutralGestureState } from '../src/lib/gesture/stabilizer';
import {
  createDefaultPointerFallback,
  InteractionEngine,
} from '../src/lib/interaction/interactionEngine';
import type { AudioMetrics } from '../src/types/aura';

function makeAudioMetrics(overrides: Partial<AudioMetrics> = {}): AudioMetrics {
  return {
    bass: 0.4,
    mid: 0.3,
    treble: 0.2,
    volume: 0.5,
    energyPulse: 0.1,
    frequencyData: new Uint8Array(new ArrayBuffer(512)),
    waveformData: new Float32Array(new ArrayBuffer(1024)),
    sampleRate: 48000,
    fftSize: 1024,
    isPlaying: true,
    ...overrides,
  };
}

describe('InteractionEngine', () => {
  it('scales audio and hand gesture controls by sensitivity settings', () => {
    const engine = new InteractionEngine();
    const audio = makeAudioMetrics({ bass: 0.5, mid: 0.4, treble: 0.25, volume: 0.6 });
    const gesture = createNeutralGestureState();
    gesture.handDetected = true;
    gesture.activeGesture = 'open_palm';
    gesture.spreadFactor = 0.8;
    gesture.handOffset = { x: 0.5, y: -0.4 };

    const frame = engine.compose(
      audio,
      gesture,
      createDefaultPointerFallback(),
      { audioSensitivity: 1.5, gestureSensitivity: 1.2 },
      0.016,
      1.0,
    );

    expect(frame.controlSource).toBe('hand');
    expect(frame.bass).toBeCloseTo(0.75, 4);
    expect(frame.spreadFactor).toBeCloseTo(0.96, 4);
    expect(frame.directionalOffset.x).toBeCloseTo(0.6, 4);
  });

  it('activates mouse and keyboard fallback when hand tracking is not detecting a hand', () => {
    const engine = new InteractionEngine();
    const audio = makeAudioMetrics();
    const gesture = createNeutralGestureState();
    const pointer = createDefaultPointerFallback();
    pointer.active = true;
    pointer.x = 0.8;
    pointer.y = -0.5;
    pointer.spreadKeyHeld = true;

    let frame = engine.compose(
      audio,
      gesture,
      pointer,
      { audioSensitivity: 1, gestureSensitivity: 1 },
      0.05,
      1.0,
    );
    for (let i = 0; i < 15; i += 1) {
      frame = engine.compose(
        audio,
        gesture,
        pointer,
        { audioSensitivity: 1, gestureSensitivity: 1 },
        0.05,
        1.0 + i * 0.05,
      );
    }

    expect(frame.controlSource).toBe('pointer');
    expect(frame.activeGesture).toBe('open_palm');
    expect(frame.spreadFactor).toBeGreaterThan(0.8);
    expect(frame.influenceActive).toBe(true);
    expect(frame.influencePoint.x).toBeGreaterThan(0.65);
  });
});
