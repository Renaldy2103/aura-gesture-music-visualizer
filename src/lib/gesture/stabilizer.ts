import type {
  GestureType,
  NormalizedLandmark,
  Point2D,
  StabilizedGestureState,
} from '../../types/aura';
import {
  classifyHandGesture,
  type GestureClassifierConfig,
} from './classifier';
import { clamp, expSmooth, smoothPoint2D } from './math';

export interface GestureStabilizerConfig {
  /** Number of consecutive matching frames required before switching discrete gesture */
  confirmFrames: number;
  /** Cooldown after Victory triggers a mode switch (ms) */
  victoryCooldownMs: number;
  /** Grace window before declaring hand lost on transient detection drops (ms) */
  handLossGraceMs: number;
  /** Smoothing rate for active hand control values */
  activeSmoothSpeed: number;
  /** Smoothing rate when returning smoothly to neutral after hand disappears */
  neutralReturnSpeed: number;
  /** Classifier options */
  classifier?: Partial<GestureClassifierConfig>;
}

export const DEFAULT_STABILIZER_CONFIG: GestureStabilizerConfig = {
  confirmFrames: 3,
  victoryCooldownMs: 1600,
  handLossGraceMs: 220,
  activeSmoothSpeed: 11,
  neutralReturnSpeed: 4.5,
};

export function createNeutralGestureState(): StabilizedGestureState {
  return {
    handDetected: false,
    activeGesture: 'none',
    rawGesture: 'none',
    confidence: 0,
    spreadFactor: 0,
    gatherFactor: 0,
    pinchIntensity: 0.5,
    isPinching: false,
    indexInfluence: { x: 0, y: 0 },
    indexInfluenceActive: false,
    handOffset: { x: 0, y: 0 },
    victoryTriggered: false,
    victoryCooldownRemainingMs: 0,
  };
}

/**
 * Stateful gesture stabilizer with temporal hysteresis, victory cooldown + release latch,
 * continuous pinch priority, and smooth return to neutral when tracking drops.
 */
export class GestureStabilizer {
  private readonly config: GestureStabilizerConfig;
  private state: StabilizedGestureState = createNeutralGestureState();

  private candidateGesture: GestureType = 'none';
  private candidateCount = 0;

  private lastTimestampMs: number | null = null;
  private lastHandSeenMs: number | null = null;
  private lastVictoryTriggerMs = -Infinity;

  // Target values updated on hand inference frames, interpolated smoothly on render ticks
  private targetSpread = 0;
  private targetGather = 0;
  private targetPinchIntensity = 0.5;
  private targetHandOffset: Point2D = { x: 0, y: 0 };
  private targetIndexInfluence: Point2D = { x: 0, y: 0 };

  constructor(config: Partial<GestureStabilizerConfig> = {}) {
    this.config = {
      ...DEFAULT_STABILIZER_CONFIG,
      ...config,
    };
  }

  public getState(): StabilizedGestureState {
    return this.state;
  }

  public setMirror(mirror: boolean): void {
    this.config.classifier = {
      ...this.config.classifier,
      mirror,
    };
  }

  public reset(): void {
    this.state = createNeutralGestureState();
    this.candidateGesture = 'none';
    this.candidateCount = 0;
    this.lastTimestampMs = null;
    this.lastHandSeenMs = null;
    this.lastVictoryTriggerMs = -Infinity;
    this.targetSpread = 0;
    this.targetGather = 0;
    this.targetPinchIntensity = 0.5;
    this.targetHandOffset = { x: 0, y: 0 };
    this.targetIndexInfluence = { x: 0, y: 0 };
  }

  /**
   * Consumes a hand detection inference frame (typically 15–24 Hz).
   */
  public ingestLandmarks(
    landmarks: readonly NormalizedLandmark[] | null,
    timestampMs: number,
  ): StabilizedGestureState {
    const dtSec =
      this.lastTimestampMs === null
        ? 1 / 20
        : clamp((timestampMs - this.lastTimestampMs) / 1000, 0, 0.25);
    this.lastTimestampMs = timestampMs;

    this.state.victoryTriggered = false;

    if (!landmarks || landmarks.length < 21) {
      const elapsedSinceSeen =
        this.lastHandSeenMs === null ? Infinity : timestampMs - this.lastHandSeenMs;

      if (elapsedSinceSeen >= this.config.handLossGraceMs) {
        this.state.handDetected = false;
        this.state.activeGesture = 'none';
        this.state.rawGesture = 'none';
        this.state.confidence = 0;
        this.state.isPinching = false;
        this.state.indexInfluenceActive = false;
        this.candidateGesture = 'none';
        this.candidateCount = 0;

        this.targetSpread = 0;
        this.targetGather = 0;
        this.targetPinchIntensity = 0.5;
        this.targetHandOffset = { x: 0, y: 0 };
        this.targetIndexInfluence = { x: 0, y: 0 };
      }

      this.updateCooldown(timestampMs);
      this.advanceSmoothing(dtSec);
      return this.state;
    }

    this.lastHandSeenMs = timestampMs;
    this.state.handDetected = true;

    const raw = classifyHandGesture(landmarks, {
      currentlyPinching: this.state.activeGesture === 'pinch',
      config: this.config.classifier,
    });

    this.state.rawGesture = raw.gesture;

    const prevActiveGesture = this.state.activeGesture;

    // Temporal hysteresis / consecutive-frame voting
    if (raw.gesture === this.state.activeGesture) {
      this.candidateGesture = raw.gesture;
      this.candidateCount = this.config.confirmFrames;
      this.state.confidence = raw.confidence;
    } else {
      if (raw.gesture === this.candidateGesture) {
        this.candidateCount += 1;
      } else {
        this.candidateGesture = raw.gesture;
        this.candidateCount = 1;
      }

      // Pinch activates one frame faster when close for crisp continuous responsiveness
      const needed =
        raw.gesture === 'pinch'
          ? Math.max(2, this.config.confirmFrames - 1)
          : this.config.confirmFrames;

      if (this.candidateCount >= needed) {
        this.state.activeGesture = raw.gesture;
        this.state.confidence = raw.confidence;
      }
    }

    // Edge-trigger Victory mode switch once on fresh entry into 'victory', guarded by cooldown
    const enteredVictory =
      prevActiveGesture !== 'victory' &&
      this.state.activeGesture === 'victory' &&
      raw.gesture === 'victory';

    if (enteredVictory) {
      const timeSinceLast = timestampMs - this.lastVictoryTriggerMs;
      if (timeSinceLast >= this.config.victoryCooldownMs) {
        this.state.victoryTriggered = true;
        this.lastVictoryTriggerMs = timestampMs;
      }
    }

    // Update continuous target values without conflicting states
    const active = this.state.activeGesture;
    this.state.isPinching = active === 'pinch';
    this.state.indexInfluenceActive = active === 'index_pointing';

    this.targetHandOffset = raw.palmCenter;
    this.targetIndexInfluence = raw.indexTip;

    if (active === 'pinch') {
      this.targetSpread = 0;
      this.targetGather = 0;
      this.targetPinchIntensity = raw.pinchStrength;
    } else if (active === 'open_palm') {
      this.targetSpread = 1;
      this.targetGather = 0;
      this.targetPinchIntensity = 0.5;
    } else if (active === 'closed_fist') {
      this.targetSpread = 0;
      this.targetGather = 1;
      this.targetPinchIntensity = 0.5;
    } else {
      this.targetSpread = 0;
      this.targetGather = 0;
      this.targetPinchIntensity = 0.5;
    }

    this.updateCooldown(timestampMs);
    this.advanceSmoothing(dtSec);
    return this.state;
  }

  /**
   * Advances continuous smoothing on high-frequency render frames (e.g. 60 Hz)
   * so motion stays silky smooth between 15–24 Hz hand inference updates,
   * and smoothly returns to neutral when hand tracking is off or absent.
   */
  public stepRenderFrame(deltaSec: number, nowMs: number): StabilizedGestureState {
    if (
      this.state.handDetected &&
      this.lastHandSeenMs !== null &&
      nowMs - this.lastHandSeenMs > this.config.handLossGraceMs * 2.5
    ) {
      this.state.handDetected = false;
      this.state.activeGesture = 'none';
      this.state.rawGesture = 'none';
      this.state.confidence = 0;
      this.state.isPinching = false;
      this.state.indexInfluenceActive = false;
      this.targetSpread = 0;
      this.targetGather = 0;
      this.targetPinchIntensity = 0.5;
      this.targetHandOffset = { x: 0, y: 0 };
      this.targetIndexInfluence = { x: 0, y: 0 };
    }

    this.updateCooldown(nowMs);
    this.advanceSmoothing(clamp(deltaSec, 0, 0.1));
    return this.state;
  }

  /**
   * Consumes and clears the one-shot Victory trigger flag so it is handled once.
   */
  public consumeVictoryTrigger(): boolean {
    if (!this.state.victoryTriggered) return false;
    this.state.victoryTriggered = false;
    return true;
  }

  private updateCooldown(nowMs: number): void {
    const remaining = this.config.victoryCooldownMs - (nowMs - this.lastVictoryTriggerMs);
    this.state.victoryCooldownRemainingMs = remaining > 0 ? Math.round(remaining) : 0;
  }

  private advanceSmoothing(deltaSec: number): void {
    const speed = this.state.handDetected
      ? this.config.activeSmoothSpeed
      : this.config.neutralReturnSpeed;

    this.state.spreadFactor = expSmooth(
      this.state.spreadFactor,
      this.targetSpread,
      speed,
      deltaSec,
    );
    this.state.gatherFactor = expSmooth(
      this.state.gatherFactor,
      this.targetGather,
      speed,
      deltaSec,
    );
    this.state.pinchIntensity = expSmooth(
      this.state.pinchIntensity,
      this.targetPinchIntensity,
      speed,
      deltaSec,
    );
    this.state.handOffset = smoothPoint2D(
      this.state.handOffset,
      this.targetHandOffset,
      speed,
      deltaSec,
    );
    this.state.indexInfluence = smoothPoint2D(
      this.state.indexInfluence,
      this.targetIndexInfluence,
      speed * 1.2,
      deltaSec,
    );
  }
}
