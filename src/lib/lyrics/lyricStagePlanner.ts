import {
  LYRIC_MODES,
  type LyricModeId,
  type LyricPositionId,
  type ResolvedLyricPosition,
} from '../../types/aura';

export const CONCRETE_LYRIC_POSITIONS: readonly ResolvedLyricPosition[] = [
  'top',
  'center',
  'bottom',
  'left',
  'right',
] as const;

export interface LyricPlacementTransform {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  textAlign: 'left' | 'center' | 'right';
}

/**
 * Picks a new random concrete position guaranteed not to repeat `current`.
 */
export function pickNextRandomPosition(
  current: ResolvedLyricPosition,
  rng: () => number = Math.random,
): ResolvedLyricPosition {
  const pool = CONCRETE_LYRIC_POSITIONS.filter((p) => p !== current);
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  return pool[idx] ?? 'top';
}

/**
 * Picks a new random 3D lyric style guaranteed not to repeat `current`.
 */
export function pickNextRandomMode(
  current: LyricModeId,
  rng: () => number = Math.random,
): LyricModeId {
  const pool = LYRIC_MODES.map((m) => m.id).filter((id) => id !== current);
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  return pool[idx] ?? 'cinema-arc';
}

/**
 * Resolves a concrete position when user selects either a fixed slot or 'random'.
 */
export function resolveConcretePosition(
  setting: LyricPositionId,
  currentResolved: ResolvedLyricPosition,
): ResolvedLyricPosition {
  if (setting === 'random') return currentResolved;
  return setting;
}

/**
 * Computes responsive 3D spatial placement & inward perspective rotation
 * for Top, Center, Bottom, Left, and Right positions behind the user's Face Cam.
 */
export function computePlacementTransform(
  position: ResolvedLyricPosition,
  aspect: number,
  mode: LyricModeId,
): LyricPlacementTransform {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.5 ? aspect : 1.5;
  // Keep side lyrics nicely framed inside the visible frustum on wide & narrow monitors
  const sideOffsetX = Math.min(2.15, Math.max(1.2, safeAspect * 1.12));
  const ribbonTilt =
    mode === 'neon-ribbon'
      ? position === 'right'
        ? 0.085
        : -0.085
      : 0;

  switch (position) {
    case 'top':
      return {
        x: 0,
        y: 1.24,
        z: 0.35,
        rotX: 0.07,
        rotY: 0,
        rotZ: ribbonTilt,
        scale: mode === 'kinetic-pop' ? 1.06 : 0.98,
        textAlign: 'center',
      };
    case 'center':
      return {
        x: 0,
        y: 0.14,
        z: 0.45,
        rotX: 0.01,
        rotY: 0,
        rotZ: ribbonTilt,
        scale: mode === 'kinetic-pop' ? 1.12 : 1.04,
        textAlign: 'center',
      };
    case 'bottom':
      return {
        x: 0,
        y: -1.16,
        z: 0.4,
        rotX: -0.08,
        rotY: 0,
        rotZ: ribbonTilt,
        scale: 0.92,
        textAlign: 'center',
      };
    case 'left':
      return {
        x: -sideOffsetX,
        y: 0.12,
        z: 0.42,
        rotX: 0.02,
        rotY: 0.34,
        rotZ: ribbonTilt * 0.5,
        scale: mode === 'vertical-rail' ? 0.84 : 0.76,
        textAlign: 'left',
      };
    case 'right':
      return {
        x: sideOffsetX,
        y: 0.12,
        z: 0.42,
        rotX: 0.02,
        rotY: -0.34,
        rotZ: ribbonTilt * 0.5,
        scale: mode === 'vertical-rail' ? 0.84 : 0.76,
        textAlign: 'right',
      };
  }
}
