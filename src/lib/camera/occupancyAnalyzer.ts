import type { ResolvedLyricPosition } from '../../types/aura';
import { computeCoverViewport } from './landmarkDrawer';

export type ZoneOccupancy = Record<ResolvedLyricPosition, number>;

interface NormalizedBox {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

/**
 * Screen-space normalized bounding boxes matching where each 3D Lyric position
 * renders on the stage (top-left origin, 0..1).
 */
const ZONE_BOXES: Record<ResolvedLyricPosition, NormalizedBox> = {
  top: { xMin: 0.18, xMax: 0.82, yMin: 0.06, yMax: 0.3 },
  center: { xMin: 0.2, xMax: 0.8, yMin: 0.34, yMax: 0.62 },
  bottom: { xMin: 0.18, xMax: 0.82, yMin: 0.68, yMax: 0.9 },
  left: { xMin: 0.02, xMax: 0.33, yMin: 0.2, yMax: 0.72 },
  right: { xMin: 0.67, xMax: 0.98, yMin: 0.2, yMax: 0.72 },
};

export const EMPTY_ZONE_OCCUPANCY: ZoneOccupancy = {
  top: 0,
  center: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

/**
 * Measures person silhouette occupancy (0 = completely open, 1 = completely covered)
 * across all 5 lyric zones directly from the 256x144 segmentation alpha mask.
 * Accounts for mirror orientation and `object-fit: cover` cropping.
 * Runs in < 0.05 ms via strided sampling.
 */
export function computeZoneOccupancy(
  alphaMask: Float32Array,
  maskWidth: number,
  maskHeight: number,
  options: {
    mirror: boolean;
    videoWidth?: number;
    videoHeight?: number;
    stageWidth?: number;
    stageHeight?: number;
    stride?: number;
  },
): ZoneOccupancy {
  if (
    maskWidth <= 0 ||
    maskHeight <= 0 ||
    alphaMask.length < maskWidth * maskHeight
  ) {
    return { ...EMPTY_ZONE_OCCUPANCY };
  }

  const stageW = Math.max(1, options.stageWidth ?? maskWidth);
  const stageH = Math.max(1, options.stageHeight ?? maskHeight);
  const vidW = Math.max(1, options.videoWidth ?? maskWidth);
  const vidH = Math.max(1, options.videoHeight ?? maskHeight);

  const vp = computeCoverViewport(vidW, vidH, stageW, stageH);
  const stride = Math.max(1, options.stride ?? 4);

  const measureBox = (box: NormalizedBox): number => {
    // Project visible stage box [0..1] back into video-normalized [0..1] coordinates
    const sx0 = box.xMin * stageW;
    const sx1 = box.xMax * stageW;
    const sy0 = box.yMin * stageH;
    const sy1 = box.yMax * stageH;

    let vx0 = (sx0 - vp.offsetX) / vp.renderWidth;
    let vx1 = (sx1 - vp.offsetX) / vp.renderWidth;
    const vy0 = (sy0 - vp.offsetY) / vp.renderHeight;
    const vy1 = (sy1 - vp.offsetY) / vp.renderHeight;

    if (options.mirror) {
      const mx0 = 1 - vx1;
      const mx1 = 1 - vx0;
      vx0 = mx0;
      vx1 = mx1;
    }

    const px0 = Math.max(0, Math.floor(vx0 * maskWidth));
    const px1 = Math.min(maskWidth - 1, Math.ceil(vx1 * maskWidth));
    const py0 = Math.max(0, Math.floor(vy0 * maskHeight));
    const py1 = Math.min(maskHeight - 1, Math.ceil(vy1 * maskHeight));

    if (px1 < px0 || py1 < py0) return 0;

    let sum = 0;
    let count = 0;
    for (let y = py0; y <= py1; y += stride) {
      const rowOffset = y * maskWidth;
      for (let x = px0; x <= px1; x += stride) {
        sum += alphaMask[rowOffset + x] ?? 0;
        count += 1;
      }
    }

    return count > 0 ? sum / count : 0;
  };

  return {
    top: measureBox(ZONE_BOXES.top),
    center: measureBox(ZONE_BOXES.center),
    bottom: measureBox(ZONE_BOXES.bottom),
    left: measureBox(ZONE_BOXES.left),
    right: measureBox(ZONE_BOXES.right),
  };
}
