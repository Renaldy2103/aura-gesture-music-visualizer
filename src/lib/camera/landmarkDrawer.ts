import type { GestureType, NormalizedLandmark } from '../../types/aura';

/**
 * Standard MediaPipe 21-point hand skeleton topology.
 */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Thumb
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  // Index
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  // Middle
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  // Ring
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  // Pinky
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);

export interface CoverViewport {
  renderWidth: number;
  renderHeight: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Computes exact pixel geometry matching CSS `object-fit: cover` so landmarks
 * align 1:1 with the displayed webcam video regardless of container aspect ratio.
 */
export function computeCoverViewport(
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): CoverViewport {
  if (
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return {
      renderWidth: Math.max(1, canvasWidth),
      renderHeight: Math.max(1, canvasHeight),
      offsetX: 0,
      offsetY: 0,
    };
  }

  const videoAspect = videoWidth / videoHeight;
  const boxAspect = canvasWidth / canvasHeight;

  if (boxAspect > videoAspect) {
    const renderWidth = canvasWidth;
    const renderHeight = canvasWidth / videoAspect;
    return {
      renderWidth,
      renderHeight,
      offsetX: 0,
      offsetY: (canvasHeight - renderHeight) / 2,
    };
  }

  const renderHeight = canvasHeight;
  const renderWidth = canvasHeight * videoAspect;
  return {
    renderWidth,
    renderHeight,
    offsetX: (canvasWidth - renderWidth) / 2,
    offsetY: 0,
  };
}

export function clearLandmarkCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

export function drawHandLandmarks(
  canvas: HTMLCanvasElement,
  landmarks: readonly NormalizedLandmark[] | null,
  options: {
    mirror: boolean;
    activeGesture: GestureType;
    showSkeleton: boolean;
    videoWidth?: number;
    videoHeight?: number;
    variant?: 'debug' | 'hologram';
  },
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!options.showSkeleton || !landmarks || landmarks.length < 21) return;

  const w = canvas.width;
  const h = canvas.height;
  const variant = options.variant ?? 'debug';

  const vp =
    options.videoWidth && options.videoHeight
      ? computeCoverViewport(options.videoWidth, options.videoHeight, w, h)
      : { renderWidth: w, renderHeight: h, offsetX: 0, offsetY: 0 };

  const projectX = (x: number) =>
    vp.offsetX + (options.mirror ? 1 - x : x) * vp.renderWidth;
  const projectY = (y: number) => vp.offsetY + y * vp.renderHeight;

  const isHologram = variant === 'hologram';
  const strokeAlpha = isHologram ? 0.44 : 0.88;

  const accentStroke =
    options.activeGesture === 'pinch'
      ? `rgba(167, 139, 250, ${strokeAlpha})`
      : options.activeGesture === 'closed_fist'
        ? `rgba(96, 165, 250, ${strokeAlpha})`
        : options.activeGesture === 'victory'
          ? `rgba(52, 211, 153, ${strokeAlpha})`
          : `rgba(34, 211, 238, ${strokeAlpha})`;

  ctx.save();
  ctx.lineWidth = isHologram ? 1.8 : 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = accentStroke;

  if (isHologram) {
    ctx.shadowColor = 'rgba(34, 211, 238, 0.55)';
    ctx.shadowBlur = 12;
  }

  ctx.beginPath();
  for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
    const a = landmarks[startIdx];
    const b = landmarks[endIdx];
    if (!a || !b) continue;
    ctx.moveTo(projectX(a.x), projectY(a.y));
    ctx.lineTo(projectX(b.x), projectY(b.y));
  }
  ctx.stroke();

  // Highlight pinch span between thumb tip (4) and index tip (8)
  if (options.activeGesture === 'pinch') {
    const thumb = landmarks[4];
    const index = landmarks[8];
    if (thumb && index) {
      const tx = projectX(thumb.x);
      const ty = projectY(thumb.y);
      const ix = projectX(index.x);
      const iy = projectY(index.y);
      ctx.beginPath();
      ctx.strokeStyle = isHologram
        ? 'rgba(224, 242, 254, 0.85)'
        : 'rgba(248, 250, 252, 0.95)';
      ctx.lineWidth = isHologram ? 2.6 : 2.5;
      ctx.moveTo(tx, ty);
      ctx.lineTo(ix, iy);
      ctx.stroke();

      if (isHologram) {
        const midX = (tx + ix) * 0.5;
        const midY = (ty + iy) * 0.5;
        const radius = Math.max(10, Math.hypot(tx - ix, ty - iy) * 0.52);
        ctx.beginPath();
        ctx.arc(midX, midY, radius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  // Draw landmark nodes
  for (let i = 0; i < landmarks.length; i += 1) {
    const lm = landmarks[i];
    if (!lm) continue;
    const x = projectX(lm.x);
    const y = projectY(lm.y);
    const isTip = FINGERTIP_INDICES.has(i);
    const isIndexPoint = options.activeGesture === 'index_pointing' && i === 8;

    ctx.beginPath();
    const radius = isIndexPoint
      ? isHologram
        ? 6.5
        : 5.5
      : isTip
        ? isHologram
          ? 3.4
          : 3.8
        : isHologram
          ? 2.1
          : 2.6;

    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = isIndexPoint
      ? '#22d3ee'
      : isTip
        ? isHologram
          ? 'rgba(224, 242, 254, 0.78)'
          : '#e0f2fe'
        : isHologram
          ? 'rgba(139, 92, 246, 0.58)'
          : 'rgba(139, 92, 246, 0.92)';
    ctx.fill();

    if (isIndexPoint) {
      ctx.beginPath();
      ctx.arc(x, y, isHologram ? 18 : 10, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  ctx.restore();
}
