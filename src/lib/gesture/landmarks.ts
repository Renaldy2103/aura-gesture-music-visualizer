import type { NormalizedLandmark, Point2D } from '../../types/aura';
import { clamp, distance2D } from './math';

export const LANDMARK = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

export interface FingerExtensionState {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
  indexCurled: boolean;
  middleCurled: boolean;
  ringCurled: boolean;
  pinkyCurled: boolean;
  extendedCount: number;
  fourFingerExtendedCount: number;
}

/**
 * Computes a robust distance-invariant palm scale from wrist-to-MCP and palm width.
 */
export function computePalmScale(landmarks: readonly NormalizedLandmark[]): number {
  if (landmarks.length < 21) return 1e-4;
  const wrist = landmarks[LANDMARK.WRIST]!;
  const indexMcp = landmarks[LANDMARK.INDEX_MCP]!;
  const middleMcp = landmarks[LANDMARK.MIDDLE_MCP]!;
  const pinkyMcp = landmarks[LANDMARK.PINKY_MCP]!;

  const wristToMiddle = distance2D(wrist, middleMcp);
  const wristToIndex = distance2D(wrist, indexMcp);
  const palmWidth = distance2D(indexMcp, pinkyMcp);

  const scale = wristToMiddle * 0.45 + wristToIndex * 0.25 + palmWidth * 0.3;
  return Math.max(scale, 1e-4);
}

/**
 * Computes normalized thumb-tip to index-tip distance divided by palm scale.
 */
export function computeNormalizedPinchDistance(
  landmarks: readonly NormalizedLandmark[],
  palmScale = computePalmScale(landmarks),
): number {
  if (landmarks.length < 21) return 1;
  const thumbTip = landmarks[LANDMARK.THUMB_TIP]!;
  const indexTip = landmarks[LANDMARK.INDEX_TIP]!;
  return distance2D(thumbTip, indexTip) / Math.max(palmScale, 1e-4);
}

/**
 * Projects a MediaPipe normalized landmark (0..1 top-left origin) into centered
 * visualizer coordinates (-1..1, +x right, +y up), respecting mirrored webcam preview.
 */
export function toVisualizerCoordinates(
  point: Pick<NormalizedLandmark, 'x' | 'y'>,
  mirror = true,
): Point2D {
  const projectedX = mirror ? 1 - point.x : point.x;
  return {
    x: clamp((projectedX - 0.5) * 2, -1, 1),
    y: clamp(-(point.y - 0.5) * 2, -1, 1),
  };
}

/**
 * Computes the palm center in centered visualizer coordinates (-1..1).
 */
export function computePalmCenter(
  landmarks: readonly NormalizedLandmark[],
  mirror = true,
): Point2D {
  if (landmarks.length < 21) return { x: 0, y: 0 };
  const wrist = landmarks[LANDMARK.WRIST]!;
  const indexMcp = landmarks[LANDMARK.INDEX_MCP]!;
  const middleMcp = landmarks[LANDMARK.MIDDLE_MCP]!;
  const ringMcp = landmarks[LANDMARK.RING_MCP]!;
  const pinkyMcp = landmarks[LANDMARK.PINKY_MCP]!;

  const avgX = (wrist.x + indexMcp.x + middleMcp.x + ringMcp.x + pinkyMcp.x) / 5;
  const avgY = (wrist.y + indexMcp.y + middleMcp.y + ringMcp.y + pinkyMcp.y) / 5;
  return toVisualizerCoordinates({ x: avgX, y: avgY }, mirror);
}

/**
 * Evaluates whether a single non-thumb finger is extended or curled using
 * scale-invariant ratios from wrist and MCP joints.
 */
function evaluateFinger(
  landmarks: readonly NormalizedLandmark[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number,
  palmScale: number,
): { extended: boolean; curled: boolean } {
  const wrist = landmarks[LANDMARK.WRIST]!;
  const mcp = landmarks[mcpIdx]!;
  const pip = landmarks[pipIdx]!;
  const tip = landmarks[tipIdx]!;

  const wristToTip = distance2D(wrist, tip);
  const wristToPip = distance2D(wrist, pip);
  const wristToMcp = distance2D(wrist, mcp);
  const mcpToTipNorm = distance2D(mcp, tip) / palmScale;

  const radialRatio = wristToTip / Math.max(wristToPip, 1e-4);
  const extended = radialRatio > 1.14 && mcpToTipNorm > 0.62;
  const curled =
    wristToTip < wristToPip * 1.04 ||
    (wristToTip < wristToMcp * 1.28 && mcpToTipNorm < 0.58);

  return { extended, curled };
}

/**
 * Computes extension and curl state for all 5 fingers.
 */
export function computeFingerStates(
  landmarks: readonly NormalizedLandmark[],
  palmScale = computePalmScale(landmarks),
): FingerExtensionState {
  if (landmarks.length < 21) {
    return {
      thumb: false,
      index: false,
      middle: false,
      ring: false,
      pinky: false,
      indexCurled: true,
      middleCurled: true,
      ringCurled: true,
      pinkyCurled: true,
      extendedCount: 0,
      fourFingerExtendedCount: 0,
    };
  }

  const index = evaluateFinger(
    landmarks,
    LANDMARK.INDEX_MCP,
    LANDMARK.INDEX_PIP,
    LANDMARK.INDEX_TIP,
    palmScale,
  );
  const middle = evaluateFinger(
    landmarks,
    LANDMARK.MIDDLE_MCP,
    LANDMARK.MIDDLE_PIP,
    LANDMARK.MIDDLE_TIP,
    palmScale,
  );
  const ring = evaluateFinger(
    landmarks,
    LANDMARK.RING_MCP,
    LANDMARK.RING_PIP,
    LANDMARK.RING_TIP,
    palmScale,
  );
  const pinky = evaluateFinger(
    landmarks,
    LANDMARK.PINKY_MCP,
    LANDMARK.PINKY_PIP,
    LANDMARK.PINKY_TIP,
    palmScale,
  );

  const thumbTip = landmarks[LANDMARK.THUMB_TIP]!;
  const thumbIp = landmarks[LANDMARK.THUMB_IP]!;
  const thumbMcp = landmarks[LANDMARK.THUMB_MCP]!;
  const indexMcp = landmarks[LANDMARK.INDEX_MCP]!;
  const pinkyMcp = landmarks[LANDMARK.PINKY_MCP]!;

  const thumbToPinky = distance2D(thumbTip, pinkyMcp) / palmScale;
  const thumbIpToPinky = distance2D(thumbIp, pinkyMcp) / palmScale;
  const thumbToIndexMcp = distance2D(thumbTip, indexMcp) / palmScale;
  const thumbSpan = distance2D(thumbMcp, thumbTip) / palmScale;

  const thumbExtended =
    thumbToPinky > thumbIpToPinky * 1.06 &&
    thumbToIndexMcp > 0.48 &&
    thumbSpan > 0.45;

  const fourFingerExtendedCount =
    Number(index.extended) +
    Number(middle.extended) +
    Number(ring.extended) +
    Number(pinky.extended);

  return {
    thumb: thumbExtended,
    index: index.extended,
    middle: middle.extended,
    ring: ring.extended,
    pinky: pinky.extended,
    indexCurled: index.curled,
    middleCurled: middle.curled,
    ringCurled: ring.curled,
    pinkyCurled: pinky.curled,
    extendedCount: fourFingerExtendedCount + Number(thumbExtended),
    fourFingerExtendedCount,
  };
}
