import { describe, expect, it } from 'vitest';
import { computeCoverViewport } from '../src/lib/camera/landmarkDrawer';
import { classifyHandGesture } from '../src/lib/gesture/classifier';
import {
  computeFingerStates,
  computeNormalizedPinchDistance,
  computePalmCenter,
  computePalmScale,
  toVisualizerCoordinates,
} from '../src/lib/gesture/landmarks';
import { clamp, expSmooth, lerp, mapRange } from '../src/lib/gesture/math';
import { GestureStabilizer } from '../src/lib/gesture/stabilizer';
import type { NormalizedLandmark } from '../src/types/aura';

/**
 * Helper to synthesize anatomically plausible 21-point MediaPipe hand landmarks
 * at arbitrary scale and position so tests can verify scale invariance & geometry.
 */
function buildSyntheticHand(options: {
  originX?: number;
  originY?: number;
  scale?: number;
  thumbExtended?: boolean;
  indexExtended?: boolean;
  middleExtended?: boolean;
  ringExtended?: boolean;
  pinkyExtended?: boolean;
  pinchGap?: number | null; // Normalized to scale
  victorySpread?: number;
}): NormalizedLandmark[] {
  const ox = options.originX ?? 0.5;
  const oy = options.originY ?? 0.7;
  const s = options.scale ?? 0.22;

  const pt = (dx: number, dy: number, dz = 0): NormalizedLandmark => ({
    x: ox + dx * s,
    y: oy + dy * s,
    z: dz * s,
  });

  const landmarks: NormalizedLandmark[] = new Array(21);

  // Wrist
  landmarks[0] = pt(0, 0);

  // Palm MCP knuckles
  landmarks[5] = pt(-0.34, -0.95); // Index MCP
  landmarks[9] = pt(-0.06, -1.02); // Middle MCP
  landmarks[13] = pt(0.22, -0.96); // Ring MCP
  landmarks[17] = pt(0.46, -0.82); // Pinky MCP

  // Helper to place a finger extended upward or curled into palm
  const setFinger = (
    mcpIdx: number,
    extended: boolean,
    xDrift = 0,
    lengthScale = 1,
  ) => {
    const mcp = landmarks[mcpIdx]!;
    if (extended) {
      landmarks[mcpIdx + 1] = {
        x: mcp.x + xDrift * 0.35 * s,
        y: mcp.y - 0.38 * lengthScale * s,
        z: 0,
      };
      landmarks[mcpIdx + 2] = {
        x: mcp.x + xDrift * 0.7 * s,
        y: mcp.y - 0.68 * lengthScale * s,
        z: 0,
      };
      landmarks[mcpIdx + 3] = {
        x: mcp.x + xDrift * 1.0 * s,
        y: mcp.y - 0.96 * lengthScale * s,
        z: 0,
      };
    } else {
      // Curled back toward wrist
      landmarks[mcpIdx + 1] = {
        x: mcp.x,
        y: mcp.y - 0.24 * s,
        z: -0.05 * s,
      };
      landmarks[mcpIdx + 2] = {
        x: mcp.x,
        y: mcp.y + 0.08 * s,
        z: -0.08 * s,
      };
      landmarks[mcpIdx + 3] = {
        x: mcp.x,
        y: mcp.y + 0.34 * s,
        z: -0.06 * s,
      };
    }
  };

  const spread = options.victorySpread ?? 0;
  setFinger(5, Boolean(options.indexExtended), -spread * 0.5, 1.0);
  setFinger(9, Boolean(options.middleExtended), spread * 0.5, 1.08);
  setFinger(13, Boolean(options.ringExtended), 0.05, 0.98);
  setFinger(17, Boolean(options.pinkyExtended), 0.14, 0.82);

  // Thumb
  landmarks[1] = pt(-0.34, -0.28);
  landmarks[2] = pt(-0.56, -0.58);
  if (options.thumbExtended) {
    landmarks[3] = pt(-0.78, -0.82);
    landmarks[4] = pt(-0.98, -1.04);
  } else {
    // Tucked across palm
    landmarks[3] = pt(-0.34, -0.74);
    landmarks[4] = pt(-0.18, -0.76);
  }

  // Optional pinch positioning: bring thumb tip & index tip together forward of palm
  if (options.pinchGap !== undefined && options.pinchGap !== null) {
    const midX = ox - 0.45 * s;
    const midY = oy - 1.55 * s;
    const halfGap = (options.pinchGap * s) / 2;

    landmarks[3] = pt(-0.6, -1.12);
    landmarks[4] = { x: midX - halfGap, y: midY, z: 0 };

    landmarks[6] = pt(-0.36, -1.32);
    landmarks[7] = pt(-0.4, -1.48);
    landmarks[8] = { x: midX + halfGap, y: midY, z: 0 };
  }

  return landmarks;
}

describe('gesture math utilities', () => {
  it('clamps, lerps, maps ranges, and applies exponential smoothing safely', () => {
    expect(clamp(1.5, 0, 1)).toBe(1);
    expect(clamp(-2, 0, 1)).toBe(0);
    expect(clamp(Number.NaN, 0, 1)).toBe(0);

    expect(lerp(0, 10, 0.25)).toBeCloseTo(2.5, 5);
    expect(mapRange(0.4, 0.2, 0.6, 0, 1)).toBeCloseTo(0.5, 5);
    expect(mapRange(2.0, 0.2, 0.6, 0, 1, true)).toBe(1);

    const s1 = expSmooth(0, 1, 10, 0.05);
    const s2 = expSmooth(s1, 1, 10, 0.05);
    expect(s1).toBeGreaterThan(0);
    expect(s1).toBeLessThan(1);
    expect(s2).toBeGreaterThan(s1);
  });
});

describe('landmark normalization and palm scaling', () => {
  it('computes consistent normalized pinch distance across different hand scales', () => {
    const smallHand = buildSyntheticHand({
      scale: 0.12,
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
      pinchGap: 0.24,
    });
    const largeHand = buildSyntheticHand({
      scale: 0.32,
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
      pinchGap: 0.24,
    });

    const scaleSmall = computePalmScale(smallHand);
    const scaleLarge = computePalmScale(largeHand);
    expect(scaleLarge / scaleSmall).toBeCloseTo(0.32 / 0.12, 3);

    const pinchSmall = computeNormalizedPinchDistance(smallHand);
    const pinchLarge = computeNormalizedPinchDistance(largeHand);
    expect(pinchSmall).toBeCloseTo(pinchLarge, 3);
  });

  it('mirrors x coordinates consistently when mirror preview is enabled', () => {
    const leftSideRaw = { x: 0.2, y: 0.25 };
    const mirrored = toVisualizerCoordinates(leftSideRaw, true);
    const unmirrored = toVisualizerCoordinates(leftSideRaw, false);

    // Raw x=0.2 mirrored becomes 0.8 => +0.6 on right side
    expect(mirrored.x).toBeCloseTo(0.6, 4);
    expect(mirrored.y).toBeCloseTo(0.5, 4);
    expect(unmirrored.x).toBeCloseTo(-0.6, 4);

    const hand = buildSyntheticHand({ originX: 0.25, originY: 0.5, scale: 0.2 });
    const center = computePalmCenter(hand, true);
    expect(center.x).toBeGreaterThan(0);
  });

  it('computes exact object-fit cover projection for AR stage alignment', () => {
    // 640x480 (4:3) video filling a wider 1000x500 (2:1) desktop stage
    const wide = computeCoverViewport(640, 480, 1000, 500);
    expect(wide.renderWidth).toBe(1000);
    expect(wide.renderHeight).toBeCloseTo(750, 4);
    expect(wide.offsetX).toBe(0);
    expect(wide.offsetY).toBeCloseTo(-125, 4);

    // 640x480 (4:3) video filling a taller 400x600 container
    const tall = computeCoverViewport(640, 480, 400, 600);
    expect(tall.renderHeight).toBe(600);
    expect(tall.renderWidth).toBeCloseTo(800, 4);
    expect(tall.offsetX).toBeCloseTo(-200, 4);
    expect(tall.offsetY).toBe(0);
  });
});

describe('geometric gesture classification', () => {
  it('classifies Open Palm', () => {
    const hand = buildSyntheticHand({
      thumbExtended: true,
      indexExtended: true,
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
    });
    const fingers = computeFingerStates(hand);
    expect(fingers.extendedCount).toBe(5);

    const result = classifyHandGesture(hand);
    expect(result.gesture).toBe('open_palm');
    expect(result.confidence).toBeGreaterThan(0.8);
  });

  it('classifies Closed Fist without false pinch trigger', () => {
    const hand = buildSyntheticHand({
      thumbExtended: false,
      indexExtended: false,
      middleExtended: false,
      ringExtended: false,
      pinkyExtended: false,
    });
    const result = classifyHandGesture(hand);
    expect(result.gesture).toBe('closed_fist');
  });

  it('prioritizes Pinch and computes continuous pinch strength', () => {
    const tightPinch = buildSyntheticHand({
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
      pinchGap: 0.14,
    });
    const loosePinch = buildSyntheticHand({
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
      pinchGap: 0.36,
    });

    const tightRes = classifyHandGesture(tightPinch);
    const looseRes = classifyHandGesture(loosePinch, { currentlyPinching: true });

    expect(tightRes.gesture).toBe('pinch');
    expect(looseRes.gesture).toBe('pinch');
    expect(looseRes.pinchStrength).toBeGreaterThan(tightRes.pinchStrength);
  });

  it('classifies Victory when index and middle are extended and separated', () => {
    const hand = buildSyntheticHand({
      thumbExtended: false,
      indexExtended: true,
      middleExtended: true,
      ringExtended: false,
      pinkyExtended: false,
      victorySpread: 0.45,
    });
    const result = classifyHandGesture(hand);
    expect(result.gesture).toBe('victory');
  });

  it('classifies Index Pointing when only index is extended', () => {
    const hand = buildSyntheticHand({
      thumbExtended: false,
      indexExtended: true,
      middleExtended: false,
      ringExtended: false,
      pinkyExtended: false,
    });
    const result = classifyHandGesture(hand);
    expect(result.gesture).toBe('index_pointing');
  });
});

describe('GestureStabilizer temporal smoothing, hysteresis, and cooldown', () => {
  it('filters single-frame jitter before switching gestures', () => {
    const stabilizer = new GestureStabilizer({ confirmFrames: 3 });
    const openPalm = buildSyntheticHand({
      thumbExtended: true,
      indexExtended: true,
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
    });
    const fist = buildSyntheticHand({});

    // Establish Open Palm over 3 frames
    stabilizer.ingestLandmarks(openPalm, 0);
    stabilizer.ingestLandmarks(openPalm, 50);
    const confirmed = stabilizer.ingestLandmarks(openPalm, 100);
    expect(confirmed.activeGesture).toBe('open_palm');

    // Single jitter frame of fist must NOT flip activeGesture
    const afterJitter = stabilizer.ingestLandmarks(fist, 150);
    expect(afterJitter.activeGesture).toBe('open_palm');

    // Sustained fist over 3 frames flips cleanly
    stabilizer.ingestLandmarks(fist, 200);
    const afterFist = stabilizer.ingestLandmarks(fist, 250);
    expect(afterFist.activeGesture).toBe('closed_fist');
  });

  it('enforces cooldown and hold-latch on Victory mode switching', () => {
    const stabilizer = new GestureStabilizer({
      confirmFrames: 2,
      victoryCooldownMs: 1500,
    });
    const victory = buildSyntheticHand({
      indexExtended: true,
      middleExtended: true,
      victorySpread: 0.45,
    });
    const neutralPalm = buildSyntheticHand({
      thumbExtended: true,
      indexExtended: true,
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
    });

    // Trigger Victory once at t=50
    stabilizer.ingestLandmarks(victory, 0);
    stabilizer.ingestLandmarks(victory, 50);
    expect(stabilizer.consumeVictoryTrigger()).toBe(true);

    // Holding Victory continuously must NOT re-trigger
    stabilizer.ingestLandmarks(victory, 100);
    expect(stabilizer.consumeVictoryTrigger()).toBe(false);
    stabilizer.ingestLandmarks(victory, 400);
    expect(stabilizer.consumeVictoryTrigger()).toBe(false);

    // Releasing Victory and re-entering BEFORE cooldown expires still blocks re-trigger
    stabilizer.ingestLandmarks(neutralPalm, 500);
    stabilizer.ingestLandmarks(neutralPalm, 550);
    stabilizer.ingestLandmarks(victory, 800);
    stabilizer.ingestLandmarks(victory, 850);
    expect(stabilizer.consumeVictoryTrigger()).toBe(false);

    // Holding that early Victory past the cooldown boundary must not unexpectedly pop off
    stabilizer.ingestLandmarks(victory, 1700);
    expect(stabilizer.consumeVictoryTrigger()).toBe(false);

    // Releasing and showing a fresh Victory AFTER cooldown expires triggers cleanly
    stabilizer.ingestLandmarks(neutralPalm, 1800);
    stabilizer.ingestLandmarks(neutralPalm, 1850);
    stabilizer.ingestLandmarks(victory, 1900);
    stabilizer.ingestLandmarks(victory, 1950);
    expect(stabilizer.consumeVictoryTrigger()).toBe(true);
  });

  it('smoothly decays values back to neutral when hand disappears', () => {
    const stabilizer = new GestureStabilizer({
      confirmFrames: 2,
      handLossGraceMs: 100,
    });
    const openPalm = buildSyntheticHand({
      thumbExtended: true,
      indexExtended: true,
      middleExtended: true,
      ringExtended: true,
      pinkyExtended: true,
    });

    for (let t = 0; t <= 400; t += 50) {
      stabilizer.ingestLandmarks(openPalm, t);
    }
    expect(stabilizer.getState().spreadFactor).toBeGreaterThan(0.75);

    // Hand disappears
    stabilizer.ingestLandmarks(null, 550);
    for (let i = 0; i < 40; i += 1) {
      stabilizer.stepRenderFrame(0.05, 600 + i * 50);
    }

    const finalState = stabilizer.getState();
    expect(finalState.handDetected).toBe(false);
    expect(finalState.activeGesture).toBe('none');
    expect(finalState.spreadFactor).toBeLessThan(0.05);
    expect(finalState.gatherFactor).toBeLessThan(0.05);
    expect(finalState.pinchIntensity).toBeCloseTo(0.5, 2);
  });
});
