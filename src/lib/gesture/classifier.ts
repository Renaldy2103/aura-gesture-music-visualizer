import type {
  GestureType,
  NormalizedLandmark,
  RawGestureClassification,
} from '../../types/aura';
import {
  computeFingerStates,
  computeNormalizedPinchDistance,
  computePalmCenter,
  computePalmScale,
  LANDMARK,
  toVisualizerCoordinates,
} from './landmarks';
import { clamp, distance2D, mapRange } from './math';

export interface GestureClassifierConfig {
  pinchEnterThreshold: number;
  pinchExitThreshold: number;
  pinchMinDistance: number;
  pinchMaxDistance: number;
  victoryMinSpread: number;
  mirror: boolean;
}

export const DEFAULT_CLASSIFIER_CONFIG: GestureClassifierConfig = {
  pinchEnterThreshold: 0.42,
  pinchExitThreshold: 0.64,
  pinchMinDistance: 0.12,
  pinchMaxDistance: 0.68,
  victoryMinSpread: 0.22,
  mirror: true,
};

/**
 * Pure geometric gesture classification from 21 MediaPipe hand landmarks.
 *
 * Priority order prevents conflicting gestures:
 * 1. Pinch (continuous control; guarded against closed-fist false positives)
 * 2. Closed Fist
 * 3. Victory (index + middle raised & spread, ring + pinky curled)
 * 4. Index Pointing (index raised, middle + ring + pinky curled)
 * 5. Open Palm (4+ fingers extended)
 */
export function classifyHandGesture(
  landmarks: readonly NormalizedLandmark[],
  options: {
    currentlyPinching?: boolean;
    config?: Partial<GestureClassifierConfig>;
  } = {},
): RawGestureClassification {
  const cfg: GestureClassifierConfig = {
    ...DEFAULT_CLASSIFIER_CONFIG,
    ...options.config,
  };

  if (landmarks.length < 21) {
    return {
      gesture: 'none',
      confidence: 0,
      pinchDistance: 1,
      pinchStrength: 0.5,
      palmCenter: { x: 0, y: 0 },
      indexTip: { x: 0, y: 0 },
      palmScale: 1e-4,
      extendedCount: 0,
    };
  }

  const palmScale = computePalmScale(landmarks);
  const fingers = computeFingerStates(landmarks, palmScale);
  const pinchDistance = computeNormalizedPinchDistance(landmarks, palmScale);
  const palmCenter = computePalmCenter(landmarks, cfg.mirror);
  const indexTip = toVisualizerCoordinates(
    landmarks[LANDMARK.INDEX_TIP]!,
    cfg.mirror,
  );

  // Continuous pinch control value in [0, 1] derived from normalized thumb-index span
  const pinchStrength = mapRange(
    pinchDistance,
    cfg.pinchMinDistance,
    cfg.pinchMaxDistance,
    0,
    1,
    true,
  );

  const wrist = landmarks[LANDMARK.WRIST]!;
  const indexTipLm = landmarks[LANDMARK.INDEX_TIP]!;
  const middleTipLm = landmarks[LANDMARK.MIDDLE_TIP]!;
  const indexToWristNorm = distance2D(wrist, indexTipLm) / palmScale;
  const indexMiddleGapNorm = distance2D(indexTipLm, middleTipLm) / palmScale;

  const isTightFist =
    fingers.indexCurled &&
    fingers.middleCurled &&
    fingers.ringCurled &&
    fingers.pinkyCurled &&
    !fingers.thumb;

  const otherFingersOpenCount =
    Number(fingers.middle) + Number(fingers.ring) + Number(fingers.pinky);

  // 1. Pinch takes priority as a continuous control (with hysteresis when already pinching)
  const pinchThreshold = options.currentlyPinching
    ? cfg.pinchExitThreshold
    : cfg.pinchEnterThreshold;

  const pinchCandidate =
    pinchDistance <= pinchThreshold &&
    !isTightFist &&
    (otherFingersOpenCount >= 1 || indexToWristNorm > 1.22);

  let gesture: GestureType = 'none';
  let confidence = 0;

  if (pinchCandidate) {
    gesture = 'pinch';
    const closeness = clamp(
      1 - pinchDistance / Math.max(pinchThreshold * 1.15, 1e-4),
      0.55,
      0.99,
    );
    confidence = options.currentlyPinching ? Math.max(0.75, closeness) : closeness;
  } else if (isTightFist) {
    // 2. Closed Fist
    gesture = 'closed_fist';
    confidence = 0.92;
  } else if (
    fingers.index &&
    fingers.middle &&
    fingers.ringCurled &&
    fingers.pinkyCurled &&
    indexMiddleGapNorm >= cfg.victoryMinSpread
  ) {
    // 3. Victory
    gesture = 'victory';
    confidence = clamp(0.76 + (indexMiddleGapNorm - cfg.victoryMinSpread) * 0.6, 0.76, 0.98);
  } else if (
    fingers.index &&
    fingers.middleCurled &&
    fingers.ringCurled &&
    fingers.pinkyCurled
  ) {
    // 4. Index Pointing
    gesture = 'index_pointing';
    confidence = 0.9;
  } else if (fingers.fourFingerExtendedCount >= 4 && fingers.extendedCount >= 4) {
    // 5. Open Palm
    gesture = 'open_palm';
    confidence = fingers.thumb ? 0.96 : 0.85;
  }

  return {
    gesture,
    confidence,
    pinchDistance,
    pinchStrength,
    palmCenter,
    indexTip,
    palmScale,
    extendedCount: fingers.extendedCount,
  };
}
