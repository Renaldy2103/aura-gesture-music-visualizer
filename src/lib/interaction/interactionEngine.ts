import type {
  AudioMetrics,
  AuraSettings,
  ControlSource,
  PointerFallbackState,
  StabilizedGestureState,
  VisualizerFrameState,
} from '../../types/aura';
import { clamp, expSmooth } from '../gesture/math';

export function createDefaultPointerFallback(): PointerFallbackState {
  return {
    active: false,
    x: 0,
    y: 0,
    isDown: false,
    intensity: 0.5,
    spreadKeyHeld: false,
    gatherKeyHeld: false,
  };
}

/**
 * Decouples visualizers from React, webcam, and audio engine internals.
 * Combines live audio metrics, stabilized hand gestures, mouse/keyboard fallback,
 * and sensitivity settings into a single typed per-frame state.
 */
export class InteractionEngine {
  private pointerSpread = 0;
  private pointerGather = 0;
  private pointerOffsetX = 0;
  private pointerOffsetY = 0;
  private pointerIntensity = 0.5;

  private readonly frameState: VisualizerFrameState = {
    deltaSec: 1 / 60,
    elapsedSec: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    volume: 0,
    energyPulse: 0,
    frequencyData: new Uint8Array(new ArrayBuffer(512)),
    waveformData: new Float32Array(new ArrayBuffer(1024)),
    spreadFactor: 0,
    gatherFactor: 0,
    pinchIntensity: 0.5,
    isPinching: false,
    influencePoint: { x: 0, y: 0 },
    influenceActive: false,
    directionalOffset: { x: 0, y: 0 },
    handDetected: false,
    activeGesture: 'none',
    controlSource: 'idle',
    audioSensitivity: 1,
    gestureSensitivity: 1,
  };

  public compose(
    audio: AudioMetrics,
    gesture: StabilizedGestureState,
    pointer: PointerFallbackState,
    settings: Pick<AuraSettings, 'audioSensitivity' | 'gestureSensitivity'>,
    deltaSec: number,
    elapsedSec: number,
  ): VisualizerFrameState {
    const dt = clamp(deltaSec, 0, 0.1);
    const audioSens = clamp(settings.audioSensitivity, 0.25, 2.5);
    const gestureSens = clamp(settings.gestureSensitivity, 0.25, 2.5);

    // Smooth fallback controls independently so releasing keys/pointer eases smoothly
    const targetPtrSpread = pointer.spreadKeyHeld ? 1 : 0;
    const targetPtrGather = pointer.gatherKeyHeld && !pointer.spreadKeyHeld ? 1 : 0;
    const targetPtrX = pointer.active ? clamp(pointer.x, -1, 1) : 0;
    const targetPtrY = pointer.active ? clamp(pointer.y, -1, 1) : 0;

    this.pointerSpread = expSmooth(this.pointerSpread, targetPtrSpread, 10, dt);
    this.pointerGather = expSmooth(this.pointerGather, targetPtrGather, 10, dt);
    this.pointerOffsetX = expSmooth(
      this.pointerOffsetX,
      targetPtrX,
      pointer.active ? 12 : 4,
      dt,
    );
    this.pointerOffsetY = expSmooth(
      this.pointerOffsetY,
      targetPtrY,
      pointer.active ? 12 : 4,
      dt,
    );
    this.pointerIntensity = expSmooth(
      this.pointerIntensity,
      clamp(pointer.intensity, 0, 1),
      10,
      dt,
    );

    const hasPointerControl =
      !gesture.handDetected &&
      (pointer.active ||
        pointer.spreadKeyHeld ||
        pointer.gatherKeyHeld ||
        this.pointerSpread > 0.02 ||
        this.pointerGather > 0.02);

    const controlSource: ControlSource = gesture.handDetected
      ? 'hand'
      : hasPointerControl
        ? 'pointer'
        : 'idle';

    const out = this.frameState;
    out.deltaSec = dt;
    out.elapsedSec = elapsedSec;

    out.bass = clamp(audio.bass * audioSens, 0, 1.35);
    out.mid = clamp(audio.mid * audioSens, 0, 1.35);
    out.treble = clamp(audio.treble * audioSens, 0, 1.35);
    out.volume = clamp(audio.volume * audioSens, 0, 1.35);
    out.energyPulse = clamp(audio.energyPulse * audioSens, 0, 1.25);
    out.frequencyData = audio.frequencyData;
    out.waveformData = audio.waveformData;

    out.audioSensitivity = audioSens;
    out.gestureSensitivity = gestureSens;
    out.handDetected = gesture.handDetected;
    out.controlSource = controlSource;

    if (gesture.handDetected) {
      out.activeGesture = gesture.activeGesture;
      out.spreadFactor = clamp(gesture.spreadFactor * gestureSens, 0, 1.4);
      out.gatherFactor = clamp(gesture.gatherFactor * gestureSens, 0, 1.4);
      out.pinchIntensity = clamp(
        0.5 + (gesture.pinchIntensity - 0.5) * gestureSens,
        0.05,
        1.25,
      );
      out.isPinching = gesture.isPinching;
      out.influencePoint.x = clamp(gesture.indexInfluence.x * gestureSens, -1.2, 1.2);
      out.influencePoint.y = clamp(gesture.indexInfluence.y * gestureSens, -1.2, 1.2);
      out.influenceActive = gesture.indexInfluenceActive;
      out.directionalOffset.x = clamp(gesture.handOffset.x * gestureSens, -1.2, 1.2);
      out.directionalOffset.y = clamp(gesture.handOffset.y * gestureSens, -1.2, 1.2);
    } else if (hasPointerControl) {
      out.activeGesture = pointer.spreadKeyHeld
        ? 'open_palm'
        : pointer.gatherKeyHeld
          ? 'closed_fist'
          : pointer.isDown
            ? 'index_pointing'
            : 'none';
      out.spreadFactor = clamp(this.pointerSpread * gestureSens, 0, 1.4);
      out.gatherFactor = clamp(this.pointerGather * gestureSens, 0, 1.4);
      out.pinchIntensity = clamp(
        0.5 + (this.pointerIntensity - 0.5) * gestureSens,
        0.08,
        1.25,
      );
      out.isPinching = Math.abs(this.pointerIntensity - 0.5) > 0.08;
      out.influencePoint.x = this.pointerOffsetX;
      out.influencePoint.y = this.pointerOffsetY;
      out.influenceActive = pointer.active;
      out.directionalOffset.x = this.pointerOffsetX * 0.7;
      out.directionalOffset.y = this.pointerOffsetY * 0.7;
    } else {
      out.activeGesture = 'none';
      out.spreadFactor = clamp(gesture.spreadFactor, 0, 1);
      out.gatherFactor = clamp(gesture.gatherFactor, 0, 1);
      out.pinchIntensity = gesture.pinchIntensity;
      out.isPinching = false;
      out.influencePoint.x = gesture.indexInfluence.x;
      out.influencePoint.y = gesture.indexInfluence.y;
      out.influenceActive = false;
      out.directionalOffset.x = gesture.handOffset.x;
      out.directionalOffset.y = gesture.handOffset.y;
    }

    return out;
  }
}
