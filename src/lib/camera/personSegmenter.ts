import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { LOCAL_WASM_ROOT } from './handTracker';
import { computeCoverViewport } from './landmarkDrawer';
import { computeZoneOccupancy, type ZoneOccupancy } from './occupancyAnalyzer';

export const LOCAL_SEGMENTER_MODEL_PATH =
  '/models/selfie_segmenter_landscape.tflite';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Lightweight local MediaPipe Selfie Segmenter + zero-blur hardware-interpolated
 * foreground person compositor. Caps backing canvas resolution to match native
 * webcam detail so laptops stay locked near 55-60 FPS.
 */
export class PersonSegmenterService {
  private segmenter: ImageSegmenter | null = null;
  private isInitializing = false;
  private personChannelIndex = 0;
  private lastVideoTime = -1;
  private lastTimestampMs = 0;

  // Reusable small offscreen alpha mask canvas (256x144)
  private maskCanvas: HTMLCanvasElement | null = null;
  private maskCtx: CanvasRenderingContext2D | null = null;
  private maskImageData: ImageData | null = null;
  private prevAlpha: Float32Array | null = null;

  // Cached destination canvas context
  private cachedTargetCanvas: HTMLCanvasElement | null = null;
  private cachedTargetCtx: CanvasRenderingContext2D | null = null;

  public isReady(): boolean {
    return this.segmenter !== null;
  }

  public async initialize(): Promise<void> {
    if (this.segmenter || this.isInitializing) return;
    this.isInitializing = true;

    try {
      const head = await fetch(LOCAL_SEGMENTER_MODEL_PATH, { method: 'HEAD' });
      if (!head.ok) {
        throw new Error(
          `Selfie segmenter model missing at ${LOCAL_SEGMENTER_MODEL_PATH}`,
        );
      }

      const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);

      try {
        this.segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: LOCAL_SEGMENTER_MODEL_PATH,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch {
        this.segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: LOCAL_SEGMENTER_MODEL_PATH,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      }

      const labels = this.segmenter.getLabels();
      const personIdx = labels.findIndex((label) =>
        /person|selfie|foreground/i.test(label),
      );
      if (personIdx >= 0) {
        this.personChannelIndex = personIdx;
      } else {
        this.personChannelIndex = labels.length >= 2 ? 1 : 0;
      }

      this.lastVideoTime = -1;
      this.lastTimestampMs = 0;
    } finally {
      this.isInitializing = false;
    }
  }

  /**
   * Segments the live video frame, renders the foreground person cutout onto
   * `targetCanvas`, and returns live 5-zone person occupancy for Auto-Dodge + Adaptive Peek.
   */
  public renderForegroundPerson(
    video: HTMLVideoElement,
    targetCanvas: HTMLCanvasElement,
    nowMs: number,
    mirror: boolean,
    maxBackingWidth = 640,
  ): ZoneOccupancy | null {
    if (!this.segmenter) return null;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    if (video.videoWidth === 0 || video.videoHeight === 0) return null;

    if (video.currentTime === this.lastVideoTime) {
      return null;
    }
    this.lastVideoTime = video.currentTime;

    const timestampMs =
      nowMs > this.lastTimestampMs ? nowMs : this.lastTimestampMs + 1;
    this.lastTimestampMs = timestampMs;

    const result = this.segmenter.segmentForVideo(video, timestampMs);
    try {
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0) return null;

      const safeIdx = Math.min(this.personChannelIndex, masks.length - 1);
      const mask = masks[safeIdx]!;
      const mw = mask.width;
      const mh = mask.height;
      const probs = mask.getAsFloat32Array();

      this.ensureMaskSurface(mw, mh);
      if (!this.maskCanvas || !this.maskCtx || !this.maskImageData || !this.prevAlpha) {
        return null;
      }

      const data = this.maskImageData.data;
      const prev = this.prevAlpha;
      const pixelCount = mw * mh;

      // Soft smoothstep + temporal smoothing produces clean hair/shoulder edges without blur filters
      for (let i = 0; i < pixelCount; i += 1) {
        const rawProb = probs[i] ?? 0;
        const soft = smoothstep(0.3, 0.74, rawProb);
        const smoothed = prev[i]! * 0.25 + soft * 0.75;
        prev[i] = smoothed;
        data[i * 4 + 3] = (smoothed * 255) | 0;
      }

      this.maskCtx.putImageData(this.maskImageData, 0, 0);

      // Cap internal canvas pixels to webcam resolution — slashes fill-rate 3-4x with same sharpness
      const cssW = Math.max(1, targetCanvas.clientWidth);
      const cssH = Math.max(1, targetCanvas.clientHeight);
      const scale = cssW > maxBackingWidth ? maxBackingWidth / cssW : 1;
      const cw = Math.max(1, Math.round(cssW * scale));
      const ch = Math.max(1, Math.round(cssH * scale));

      if (targetCanvas.width !== cw || targetCanvas.height !== ch) {
        targetCanvas.width = cw;
        targetCanvas.height = ch;
      }

      if (this.cachedTargetCanvas !== targetCanvas) {
        this.cachedTargetCanvas = targetCanvas;
        this.cachedTargetCtx = targetCanvas.getContext('2d', {
          alpha: true,
          desynchronized: true,
        });
      }
      const ctx = this.cachedTargetCtx;
      if (!ctx) return null;

      const vp = computeCoverViewport(video.videoWidth, video.videoHeight, cw, ch);

      ctx.save();
      ctx.clearRect(0, 0, cw, ch);

      if (mirror) {
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
      }

      // Pass 1: Hardware-interpolated alpha mask (zero Gaussian filter overhead)
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(
        this.maskCanvas,
        vp.offsetX,
        vp.offsetY,
        vp.renderWidth,
        vp.renderHeight,
      );

      // Pass 2: Composite crisp live video strictly inside person silhouette
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(video, vp.offsetX, vp.offsetY, vp.renderWidth, vp.renderHeight);

      ctx.restore();

      // Compute 5-zone occupancy directly from smoothed mask in < 0.05 ms
      return computeZoneOccupancy(prev, mw, mh, {
        mirror,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        stageWidth: cw,
        stageHeight: ch,
        stride: 4,
      });
    } finally {
      result.close();
    }
  }

  private ensureMaskSurface(width: number, height: number): void {
    if (
      this.maskCanvas &&
      this.maskCanvas.width === width &&
      this.maskCanvas.height === height &&
      this.prevAlpha &&
      this.prevAlpha.length === width * height
    ) {
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(width, height);
    // Pre-fill RGB to 255 once so the per-frame loop only writes the alpha byte
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = 0;
    }

    this.maskCanvas = canvas;
    this.maskCtx = ctx;
    this.maskImageData = imgData;
    this.prevAlpha = new Float32Array(width * height);
  }

  public resetFrameClock(): void {
    this.lastVideoTime = -1;
    this.prevAlpha?.fill(0);
  }

  public dispose(): void {
    if (this.segmenter) {
      try {
        this.segmenter.close();
      } catch {
        // Ignore double-close
      }
      this.segmenter = null;
    }
    this.maskCanvas = null;
    this.maskCtx = null;
    this.maskImageData = null;
    this.prevAlpha = null;
    this.cachedTargetCanvas = null;
    this.cachedTargetCtx = null;
    this.lastVideoTime = -1;
    this.lastTimestampMs = 0;
  }
}
