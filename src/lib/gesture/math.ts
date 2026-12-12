import type { NormalizedLandmark, Point2D } from '../../types/aura';

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(current: number, target: number, factor: number): number {
  const t = clamp(factor, 0, 1);
  return current + (target - current) * t;
}

/**
 * Frame-rate independent exponential smoothing.
 * Larger `speed` converges faster (e.g. 6..18).
 */
export function expSmooth(
  current: number,
  target: number,
  speed: number,
  deltaSec: number,
): number {
  const dt = Math.max(0, deltaSec);
  const alpha = 1 - Math.exp(-Math.max(0, speed) * dt);
  return current + (target - current) * alpha;
}

export function mapRange(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
  shouldClamp = true,
): number {
  if (Math.abs(inMax - inMin) < 1e-8) return outMin;
  const normalized = (value - inMin) / (inMax - inMin);
  const t = shouldClamp ? clamp(normalized, 0, 1) : normalized;
  return outMin + (outMax - outMin) * t;
}

export function distance2D(
  a: Pick<NormalizedLandmark, 'x' | 'y'>,
  b: Pick<NormalizedLandmark, 'x' | 'y'>,
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function distance3D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.hypot(dx, dy, dz);
}

export function smoothPoint2D(
  current: Point2D,
  target: Point2D,
  speed: number,
  deltaSec: number,
): Point2D {
  return {
    x: expSmooth(current.x, target.x, speed, deltaSec),
    y: expSmooth(current.y, target.y, speed, deltaSec),
  };
}
