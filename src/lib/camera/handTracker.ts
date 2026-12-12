import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { AppError, HandDetectionFrame, NormalizedLandmark } from '../../types/aura';

export const LOCAL_MODEL_ASSET_PATH = '/models/hand_landmarker.task';
export const LOCAL_WASM_ROOT = '/mediapipe/wasm';

export class HandTrackerService {
  private landmarker: HandLandmarker | null = null;
  private isInitializing = false;
  private lastVideoTime = -1;
  private lastTimestampMs = 0;
  private delegate: 'GPU' | 'CPU' = 'GPU';

  public isReady(): boolean {
    return this.landmarker !== null;
  }

  public getDelegate(): 'GPU' | 'CPU' {
    return this.delegate;
  }

  public async initialize(): Promise<void> {
    if (this.landmarker || this.isInitializing) return;
    this.isInitializing = true;

    try {
      await this.verifyLocalModelExists();

      const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);

      try {
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: LOCAL_MODEL_ASSET_PATH,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
        this.delegate = 'GPU';
      } catch {
        // Fallback to CPU delegate when WebGL/GPU delegate is unsupported
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: LOCAL_MODEL_ASSET_PATH,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
        this.delegate = 'CPU';
      }

      this.lastVideoTime = -1;
      this.lastTimestampMs = 0;
    } finally {
      this.isInitializing = false;
    }
  }

  private async verifyLocalModelExists(): Promise<void> {
    const response = await fetch(LOCAL_MODEL_ASSET_PATH, { method: 'HEAD' });
    if (!response.ok) {
      throw new Error(
        `Model asset missing at ${LOCAL_MODEL_ASSET_PATH} (HTTP ${response.status})`,
      );
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      throw new Error(
        `Expected MediaPipe .task binary at ${LOCAL_MODEL_ASSET_PATH}, received HTML fallback.`,
      );
    }
  }

  /**
   * Runs inference only if the video element has advanced to a new frame.
   * Returns null when the same frame was already processed or video is not ready.
   */
  public detectFromVideo(
    video: HTMLVideoElement,
    nowMs: number,
  ): HandDetectionFrame | null {
    if (!this.landmarker) return null;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    if (video.videoWidth === 0 || video.videoHeight === 0) return null;

    // Avoid re-running inference on the exact same video frame
    if (video.currentTime === this.lastVideoTime) {
      return null;
    }
    this.lastVideoTime = video.currentTime;

    // MediaPipe VIDEO mode strictly requires monotonically increasing timestamps
    const timestampMs = nowMs > this.lastTimestampMs ? nowMs : this.lastTimestampMs + 1;
    this.lastTimestampMs = timestampMs;

    const result = this.landmarker.detectForVideo(video, timestampMs);
    const firstHand = result.landmarks?.[0];

    if (!firstHand || firstHand.length < 21) {
      return {
        landmarks: null,
        timestampMs,
        handedness: 'Unknown',
      };
    }

    const landmarks: NormalizedLandmark[] = firstHand.map((lm) => ({
      x: lm.x,
      y: lm.y,
      z: lm.z,
    }));

    const rawCategory = result.handednesses?.[0]?.[0]?.categoryName;
    const handedness: 'Left' | 'Right' | 'Unknown' =
      rawCategory === 'Left' || rawCategory === 'Right' ? rawCategory : 'Unknown';

    return {
      landmarks,
      timestampMs,
      handedness,
    };
  }

  public resetFrameClock(): void {
    this.lastVideoTime = -1;
  }

  public dispose(): void {
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore double-close errors
      }
      this.landmarker = null;
    }
    this.lastVideoTime = -1;
    this.lastTimestampMs = 0;
  }
}

export function mapHandTrackerError(err: unknown): AppError {
  const message = err instanceof Error ? err.message : String(err);

  if (message.includes('hand_landmarker.task') || message.includes('HTML fallback')) {
    return {
      source: 'hand-tracking',
      code: 'MODEL_MISSING',
      title: 'Hand Landmarker Model Missing',
      message:
        'Could not load the local MediaPipe model at /models/hand_landmarker.task.',
      recovery:
        'Download the official MediaPipe Hand Landmarker float16 task file into public/models/hand_landmarker.task (see README) and reload.',
    };
  }

  if (message.toLowerCase().includes('wasm') || message.includes('/mediapipe/wasm')) {
    return {
      source: 'hand-tracking',
      code: 'WASM_LOAD_FAILED',
      title: 'MediaPipe WASM Runtime Unavailable',
      message: 'Failed to load local MediaPipe Vision WASM binaries.',
      recovery:
        'Run `npm run sync:mediapipe` in the workspace and restart the dev server.',
    };
  }

  return {
    source: 'hand-tracking',
    code: 'TRACKER_INIT_FAILED',
    title: 'Hand Tracking Initialization Failed',
    message: message || 'Unable to initialize MediaPipe Hand Landmarker.',
    recovery:
      'Try refreshing the page or toggling the camera off and on. Mouse and keyboard fallback controls remain usable.',
  };
}
