import type {
  LyricPositionId,
  ResolvedLyricPosition,
} from '../../types/aura';
import type { ZoneOccupancy } from '../camera/occupancyAnalyzer';
import { CONCRETE_LYRIC_POSITIONS } from './lyricStagePlanner';

export interface OcclusionDecision {
  position: ResolvedLyricPosition;
  dodged: boolean;
  /** True when user is too close / covers all zones so 3D lyrics elevate in front smoothly */
  peekInFront: boolean;
  currentOccupancy: number;
}

export interface AutoDodgeConfig {
  /** Occupancy above which the current lyric zone is considered blocked by user */
  occludedThreshold: number;
  /** Minimum improvement required to justify gliding to a clearer zone */
  minClearImprovement: number;
  /** Duration user must occlude current zone before auto-dodging (prevents jitter) */
  holdBeforeDodgeMs: number;
  /** Minimum time between consecutive auto-dodge moves */
  dodgeCooldownMs: number;
  /** Occupancy threshold above which Adaptive Peek elevates lyrics to front */
  peekEnterThreshold: number;
  /** Hysteresis threshold below which Adaptive Peek returns lyrics behind user */
  peekExitThreshold: number;
}

export const DEFAULT_AUTO_DODGE_CONFIG: AutoDodgeConfig = {
  occludedThreshold: 0.28,
  minClearImprovement: 0.12,
  holdBeforeDodgeMs: 420,
  dodgeCooldownMs: 1300,
  peekEnterThreshold: 0.42,
  peekExitThreshold: 0.26,
};

/**
 * Picks a random open (unoccluded) zone when in `random` position mode.
 * Avoids repeating `current` and strongly favors zones with low person occupancy.
 */
export function pickSmartRandomPosition(
  current: ResolvedLyricPosition,
  occupancy: ZoneOccupancy,
  rng: () => number = Math.random,
): ResolvedLyricPosition {
  const others = CONCRETE_LYRIC_POSITIONS.filter((p) => p !== current);
  // Prefer zones with low person overlap (< 24%)
  const openPool = others.filter((p) => occupancy[p] <= 0.24);
  if (openPool.length > 0) {
    const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * openPool.length);
    return openPool[idx]!;
  }

  // Otherwise pick among the two least-occluded alternatives
  const sorted = [...others].sort((a, b) => occupancy[a] - occupancy[b]);
  const topTwo = sorted.slice(0, 2);
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * topTwo.length);
  return topTwo[idx] ?? sorted[0] ?? 'top';
}

/**
 * Picks the clearest available zone with a gentle preference against `center`
 * (where faces usually sit) unless `center` is significantly clearer.
 */
export function findClearestZone(
  occupancy: ZoneOccupancy,
  preferred?: ResolvedLyricPosition,
): { zone: ResolvedLyricPosition; occupancy: number } {
  let bestZone: ResolvedLyricPosition = preferred ?? 'top';
  let bestScore = Infinity;

  for (const zone of CONCRETE_LYRIC_POSITIONS) {
    let penalty = occupancy[zone];
    // Slight preference to stay out of dead-center face zone & gently favor user's chosen slot
    if (zone === 'center') penalty += 0.06;
    if (preferred && zone === preferred) penalty -= 0.05;

    if (penalty < bestScore) {
      bestScore = penalty;
      bestZone = zone;
    }
  }

  return { zone: bestZone, occupancy: occupancy[bestZone] };
}

/**
 * Stateful anti-occlusion controller combining Auto-Dodge (gliding lyrics into
 * open background space around the user) with Adaptive Peek (elevating lyrics
 * cleanly to front if the user leans close and fills every zone).
 */
export class AutoDodgeController {
  private readonly cfg: AutoDodgeConfig;
  private occludedSinceMs: number | null = null;
  private lastDodgeMs = -Infinity;
  private peekActive = false;

  constructor(config: Partial<AutoDodgeConfig> = {}) {
    this.cfg = { ...DEFAULT_AUTO_DODGE_CONFIG, ...config };
  }

  public reset(): void {
    this.occludedSinceMs = null;
    this.lastDodgeMs = -Infinity;
    this.peekActive = false;
  }

  public evaluate(options: {
    occupancy: ZoneOccupancy;
    currentPosition: ResolvedLyricPosition;
    preferredSetting: LyricPositionId;
    nowMs: number;
  }): OcclusionDecision {
    const { occupancy, currentPosition, preferredSetting, nowMs } = options;
    const currentOcc = occupancy[currentPosition];
    const preferredFixed =
      preferredSetting === 'random' ? undefined : preferredSetting;

    let nextPosition = currentPosition;
    let dodged = false;

    const best = findClearestZone(occupancy, preferredFixed);

    // 1. Check if current zone is occluded by the user's head/body
    if (currentOcc >= this.cfg.occludedThreshold) {
      if (this.occludedSinceMs === null) {
        this.occludedSinceMs = nowMs;
      }

      const occludedLongEnough =
        nowMs - this.occludedSinceMs >= this.cfg.holdBeforeDodgeMs;
      const cooldownReady = nowMs - this.lastDodgeMs >= this.cfg.dodgeCooldownMs;
      const clearerZoneExists =
        best.zone !== currentPosition &&
        currentOcc - best.occupancy >= this.cfg.minClearImprovement &&
        best.occupancy < this.cfg.peekEnterThreshold;

      if (occludedLongEnough && cooldownReady && clearerZoneExists) {
        nextPosition = best.zone;
        dodged = true;
        this.lastDodgeMs = nowMs;
        this.occludedSinceMs = null;
      }
    } else {
      this.occludedSinceMs = null;

      // Gently return to user's preferred fixed slot once it opens back up cleanly
      if (
        preferredFixed &&
        currentPosition !== preferredFixed &&
        occupancy[preferredFixed] <= 0.14 &&
        nowMs - this.lastDodgeMs >= this.cfg.dodgeCooldownMs * 1.4
      ) {
        nextPosition = preferredFixed;
        dodged = true;
        this.lastDodgeMs = nowMs;
      }
    }

    // 2. Adaptive Peek with hysteresis: if the chosen zone is STILL heavily covered
    //    (e.g. user leaned right up to camera filling all zones), smoothly elevate 3D lyrics to front
    const activeOcc = occupancy[nextPosition];
    if (!this.peekActive && activeOcc >= this.cfg.peekEnterThreshold) {
      this.peekActive = true;
    } else if (this.peekActive && activeOcc <= this.cfg.peekExitThreshold) {
      this.peekActive = false;
    }

    return {
      position: nextPosition,
      dodged,
      peekInFront: this.peekActive,
      currentOccupancy: activeOcc,
    };
  }
}
