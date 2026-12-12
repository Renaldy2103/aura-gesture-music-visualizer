import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HandTrackerService,
  mapHandTrackerError,
} from '../lib/camera/handTracker';
import {
  clearLandmarkCanvas,
  drawHandLandmarks,
} from '../lib/camera/landmarkDrawer';
import type {
  AppError,
  CameraStatus,
  GestureType,
  HandDetectionFrame,
  HandTrackingStatus,
} from '../types/aura';

interface UseHandTrackingOptions {
  cameraStatus: CameraStatus;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  overlayCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  stageOverlayCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  drawStageOverlay?: boolean;
  targetFps: number;
  showLandmarks: boolean;
  mirrorPreview: boolean;
  onFrame: (frame: HandDetectionFrame) => GestureType;
}

export interface UseHandTrackingResult {
  status: HandTrackingStatus;
  error: AppError | null;
  delegate: 'GPU' | 'CPU';
  trackingFpsRef: React.RefObject<number>;
  clearError: () => void;
}

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    callback: (now: DOMHighResTimeStamp, metadata: unknown) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export function useHandTracking({
  cameraStatus,
  videoRef,
  overlayCanvasRef,
  stageOverlayCanvasRef,
  drawStageOverlay = false,
  targetFps,
  showLandmarks,
  mirrorPreview,
  onFrame,
}: UseHandTrackingOptions): UseHandTrackingResult {
  const [status, setStatus] = useState<HandTrackingStatus>('idle');
  const [error, setError] = useState<AppError | null>(null);
  const [delegate, setDelegate] = useState<'GPU' | 'CPU'>('GPU');

  const trackerRef = useRef<HandTrackerService | null>(null);
  const trackingFpsRef = useRef<number>(0);

  // Keep latest callbacks/settings in refs so the inference scheduler doesn't restart unnecessarily
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  const targetFpsRef = useRef(targetFps);
  targetFpsRef.current = targetFps;

  const showLandmarksRef = useRef(showLandmarks);
  showLandmarksRef.current = showLandmarks;

  const mirrorPreviewRef = useRef(mirrorPreview);
  mirrorPreviewRef.current = mirrorPreview;

  const drawStageOverlayRef = useRef(drawStageOverlay);
  drawStageOverlayRef.current = drawStageOverlay;

  const statusRef = useRef<HandTrackingStatus>(status);
  statusRef.current = status;

  const updateStatusIfChanged = useCallback((next: HandTrackingStatus) => {
    if (statusRef.current !== next) {
      statusRef.current = next;
      setStatus(next);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    updateStatusIfChanged('idle');
  }, [updateStatusIfChanged]);

  // Dispose the MediaPipe landmarker cleanly on unmount
  useEffect(() => {
    return () => {
      trackerRef.current?.dispose();
      trackerRef.current = null;
    };
  }, []);

  // Clear stage overlay immediately if Live AR or landmark display is turned off
  useEffect(() => {
    if (!drawStageOverlay || !showLandmarks) {
      const stageCanvas = stageOverlayCanvasRef?.current;
      if (stageCanvas) clearLandmarkCanvas(stageCanvas);
    }
  }, [drawStageOverlay, showLandmarks, stageOverlayCanvasRef]);

  useEffect(() => {
    if (cameraStatus !== 'active') {
      trackingFpsRef.current = 0;
      const canvas = overlayCanvasRef?.current;
      if (canvas) clearLandmarkCanvas(canvas);
      const stageCanvas = stageOverlayCanvasRef?.current;
      if (stageCanvas) clearLandmarkCanvas(stageCanvas);
      trackerRef.current?.resetFrameClock();
      if (cameraStatus === 'off') {
        setError(null);
        updateStatusIfChanged('idle');
      }
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;
    let rvfcHandle: number | null = null;
    let lastInferenceMs = 0;
    const inferenceSamples: number[] = [];

    const clearScheduled = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      const video = videoRef.current as VideoWithFrameCallback | null;
      if (rvfcHandle !== null && video?.cancelVideoFrameCallback) {
        try {
          video.cancelVideoFrameCallback(rvfcHandle);
        } catch {
          // Ignore if video element was detached
        }
        rvfcHandle = null;
      }
    };

    const runStep = (nowMs: number) => {
      if (cancelled) return;

      const minIntervalMs = 1000 / Math.max(10, Math.min(30, targetFpsRef.current));
      const video = videoRef.current as VideoWithFrameCallback | null;
      const tracker = trackerRef.current;

      if (!document.hidden && video && tracker && tracker.isReady()) {
        if (nowMs - lastInferenceMs >= minIntervalMs) {
          try {
            const frame = tracker.detectFromVideo(video, nowMs);
            if (frame) {
              lastInferenceMs = nowMs;

              // Rolling 1-second measured inference FPS
              inferenceSamples.push(nowMs);
              while (inferenceSamples.length > 0 && nowMs - inferenceSamples[0]! > 1000) {
                inferenceSamples.shift();
              }
              trackingFpsRef.current = inferenceSamples.length;

              const activeGesture = onFrameRef.current(frame);
              updateStatusIfChanged(
                frame.landmarks ? 'hand-detected' : 'waiting-hand',
              );

              // Sync optional sidebar overlay canvas backing size
              const canvas = overlayCanvasRef?.current;
              if (canvas) {
                const targetW = Math.max(1, Math.round(canvas.clientWidth));
                const targetH = Math.max(1, Math.round(canvas.clientHeight));
                if (canvas.width !== targetW || canvas.height !== targetH) {
                  canvas.width = targetW;
                  canvas.height = targetH;
                }
                drawHandLandmarks(canvas, frame.landmarks, {
                  mirror: mirrorPreviewRef.current,
                  activeGesture,
                  showSkeleton: showLandmarksRef.current,
                  videoWidth: video.videoWidth,
                  videoHeight: video.videoHeight,
                  variant: 'debug',
                });
              }

              // Sync full-stage holographic hand trace when Live AR backdrop is active
              const stageCanvas = stageOverlayCanvasRef?.current;
              if (stageCanvas) {
                if (drawStageOverlayRef.current && showLandmarksRef.current) {
                  const stageW = Math.max(1, Math.round(stageCanvas.clientWidth));
                  const stageH = Math.max(1, Math.round(stageCanvas.clientHeight));
                  if (stageCanvas.width !== stageW || stageCanvas.height !== stageH) {
                    stageCanvas.width = stageW;
                    stageCanvas.height = stageH;
                  }
                  drawHandLandmarks(stageCanvas, frame.landmarks, {
                    mirror: mirrorPreviewRef.current,
                    activeGesture,
                    showSkeleton: true,
                    videoWidth: video.videoWidth,
                    videoHeight: video.videoHeight,
                    variant: 'hologram',
                  });
                } else {
                  clearLandmarkCanvas(stageCanvas);
                }
              }
            }
          } catch (err) {
            setError(mapHandTrackerError(err));
            updateStatusIfChanged('error');
            cancelled = true;
            return;
          }
        }
      } else if (document.hidden) {
        trackingFpsRef.current = 0;
      }

      scheduleNext();
    };

    const scheduleNext = () => {
      if (cancelled) return;
      const video = videoRef.current as VideoWithFrameCallback | null;
      if (video && typeof video.requestVideoFrameCallback === 'function') {
        rvfcHandle = video.requestVideoFrameCallback((now) => {
          rvfcHandle = null;
          runStep(now);
        });
      } else {
        const delayMs = Math.max(16, Math.round(1000 / Math.max(10, targetFpsRef.current)));
        timeoutId = window.setTimeout(() => {
          timeoutId = null;
          runStep(performance.now());
        }, delayMs);
      }
    };

    const boot = async () => {
      if (!trackerRef.current) {
        trackerRef.current = new HandTrackerService();
      }

      if (!trackerRef.current.isReady()) {
        updateStatusIfChanged('loading-model');
        setError(null);
        try {
          await trackerRef.current.initialize();
        } catch (err) {
          if (cancelled) return;
          setError(mapHandTrackerError(err));
          updateStatusIfChanged('error');
          return;
        }
      }

      if (cancelled) return;
      setDelegate(trackerRef.current.getDelegate());
      updateStatusIfChanged('waiting-hand');
      scheduleNext();
    };

    void boot();

    return () => {
      cancelled = true;
      clearScheduled();
      trackingFpsRef.current = 0;
      const canvas = overlayCanvasRef?.current;
      if (canvas) clearLandmarkCanvas(canvas);
      const stageCanvas = stageOverlayCanvasRef?.current;
      if (stageCanvas) clearLandmarkCanvas(stageCanvas);
    };
  }, [cameraStatus, overlayCanvasRef, stageOverlayCanvasRef, updateStatusIfChanged, videoRef]);

  return {
    status,
    error,
    delegate,
    trackingFpsRef,
    clearError,
  };
}
