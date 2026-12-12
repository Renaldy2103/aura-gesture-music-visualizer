import type { AppError } from '../../types/aura';

export interface CameraConstraintsConfig {
  width: number;
  height: number;
  idealFrameRate: number;
}

export const DEFAULT_CAMERA_CONFIG: CameraConstraintsConfig = {
  width: 640,
  height: 480,
  idealFrameRate: 24,
};

export function mapCameraError(err: unknown): AppError {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      source: 'camera',
      code: 'INSECURE_CONTEXT',
      title: 'Secure Context Required',
      message: 'Browser webcam access requires localhost or HTTPS.',
      recovery:
        'Open AURA via http://localhost:5173 or an HTTPS origin instead of file:// or an insecure IP.',
    };
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      source: 'camera',
      code: 'MEDIA_DEVICES_UNAVAILABLE',
      title: 'Camera API Unavailable',
      message: 'This browser does not expose navigator.mediaDevices.getUserMedia().',
      recovery:
        'Use a modern Chromium/Edge/Firefox browser, or continue using mouse & keyboard fallback controls.',
    };
  }

  const domErr = err as { name?: string; message?: string } | null;
  const name = domErr?.name ?? 'UnknownError';

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return {
        source: 'camera',
        code: 'PERMISSION_DENIED',
        title: 'Camera Permission Denied',
        message: 'Access to the webcam was blocked by browser or OS privacy settings.',
        recovery:
          'Allow camera permissions in your browser address bar, then click Enable Camera again. Mouse and keyboard controls remain active.',
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        source: 'camera',
        code: 'DEVICE_NOT_FOUND',
        title: 'No Webcam Detected',
        message: 'No camera device was found on this computer.',
        recovery:
          'Connect a webcam or enable your built-in camera in system settings, or use mouse and keyboard controls.',
      };
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        source: 'camera',
        code: 'CAMERA_BUSY',
        title: 'Webcam Already In Use',
        message: 'Another application or browser tab is currently holding the camera.',
        recovery:
          'Close video call apps (Zoom, Meet, Teams, OBS) or other tabs using the webcam, then retry.',
      };
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return {
        source: 'camera',
        code: 'CONSTRAINTS_UNSUPPORTED',
        title: 'Camera Resolution Unsupported',
        message: 'The camera rejected the requested capture configuration.',
        recovery: 'Retry enabling the camera; AURA will fall back to default webcam settings.',
      };
    default:
      return {
        source: 'camera',
        code: name,
        title: 'Camera Initialization Failed',
        message: domErr?.message || 'Unable to start the webcam stream.',
        recovery: 'Verify your webcam connection and browser permissions, then click Retry.',
      };
  }
}

export async function acquireCameraStream(
  config: CameraConstraintsConfig = DEFAULT_CAMERA_CONFIG,
): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('MediaDevices API is not available', 'NotSupportedError');
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: config.width, max: 1280 },
        height: { ideal: config.height, max: 720 },
        frameRate: { ideal: config.idealFrameRate, max: 30 },
      },
    });
  } catch (err) {
    const domErr = err as { name?: string };
    if (
      domErr?.name === 'OverconstrainedError' ||
      domErr?.name === 'ConstraintNotSatisfiedError'
    ) {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
    }
    throw err;
  }
}

export function stopCameraStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore tracks that are already stopped
    }
  }
}
