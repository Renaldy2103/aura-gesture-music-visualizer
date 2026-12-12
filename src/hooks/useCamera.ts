import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acquireCameraStream,
  DEFAULT_CAMERA_CONFIG,
  mapCameraError,
  stopCameraStream,
} from '../lib/camera/cameraService';
import type { AppError, CameraStatus } from '../types/aura';

export interface UseCameraResult {
  status: CameraStatus;
  error: AppError | null;
  stream: MediaStream | null;
  resolutionLabel: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  enableCamera: () => Promise<void>;
  disableCamera: () => void;
  clearError: () => void;
}

export function useCamera(): UseCameraResult {
  const [status, setStatus] = useState<CameraStatus>('off');
  const [error, setError] = useState<AppError | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [resolutionLabel, setResolutionLabel] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);

  const detachStream = useCallback(() => {
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    setStream(null);

    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    setResolutionLabel(null);
  }, []);

  const disableCamera = useCallback(() => {
    requestIdRef.current += 1;
    detachStream();
    setError(null);
    setStatus('off');
  }, [detachStream]);

  const enableCamera = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setError(null);
    setStatus('requesting');

    // Clean up any existing stream before requesting a new one
    detachStream();

    try {
      const stream = await acquireCameraStream(DEFAULT_CAMERA_CONFIG);

      // Guard against race if user disabled camera or unmounted mid-request
      if (reqId !== requestIdRef.current) {
        stopCameraStream(stream);
        return;
      }

      streamRef.current = stream;
      setStream(stream);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        const handleEnded = () => {
          if (streamRef.current === stream) {
            detachStream();
            setStatus('off');
          }
        };
        videoTrack.addEventListener('ended', handleEnded, { once: true });
      }

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        await video.play();
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          setResolutionLabel(`${video.videoWidth}×${video.videoHeight}`);
        } else {
          const settings = videoTrack?.getSettings();
          if (settings?.width && settings?.height) {
            setResolutionLabel(`${settings.width}×${settings.height}`);
          }
        }
      }

      if (reqId !== requestIdRef.current) {
        detachStream();
        return;
      }

      setStatus('active');
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      detachStream();
      setError(mapCameraError(err));
      setStatus('error');
    }
  }, [detachStream]);

  const clearError = useCallback(() => {
    setError(null);
    setStatus((prev) => (prev === 'error' ? 'off' : prev));
  }, []);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      detachStream();
    };
  }, [detachStream]);

  return {
    status,
    error,
    stream,
    resolutionLabel,
    videoRef,
    enableCamera,
    disableCamera,
    clearError,
  };
}
