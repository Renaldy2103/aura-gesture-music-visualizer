import { useEffect, useRef, useState } from 'react';
import { clearLandmarkCanvas } from '../lib/camera/landmarkDrawer';
import type { ZoneOccupancy } from '../lib/camera/occupancyAnalyzer';
import { PersonSegmenterService } from '../lib/camera/personSegmenter';
import type { CameraStatus } from '../types/aura';

export type SegmentationStatus = 'idle' | 'loading' | 'active' | 'error';

interface UsePersonSegmentationOptions {
  cameraStatus: CameraStatus;
  enabled: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  foregroundCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  mirror: boolean;
  targetFps: number;
  maxCutoutWidth: number;
  onOccupancy?: (occupancy: ZoneOccupancy, nowMs: number) => void;
}

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    callback: (now: DOMHighResTimeStamp, metadata: unknown) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export function usePersonSegmentation({
  cameraStatus,
  enabled,
  videoRef,
  foregroundCanvasRef,
  mirror,
  targetFps,
  maxCutoutWidth,
  onOccupancy,
}: UsePersonSegmentationOptions): { status: SegmentationStatus } {
  const [status, setStatus] = useState<SegmentationStatus>('idle');
  const serviceRef = useRef<PersonSegmenterService | null>(null);

  const mirrorRef = useRef(mirror);
  mirrorRef.current = mirror;

  const targetFpsRef = useRef(targetFps);
  targetFpsRef.current = targetFps;

  const maxCutoutWidthRef = useRef(maxCutoutWidth);
  maxCutoutWidthRef.current = maxCutoutWidth;

  const onOccupancyRef = useRef(onOccupancy);
  onOccupancyRef.current = onOccupancy;

  useEffect(() => {
    return () => {
      serviceRef.current?.dispose();
      serviceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (cameraStatus !== 'active' || !enabled) {
      const canvas = foregroundCanvasRef.current;
      if (canvas) clearLandmarkCanvas(canvas);
      serviceRef.current?.resetFrameClock();
      setStatus('idle');
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;
    let rvfcHandle: number | null = null;
    let lastRunMs = 0;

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
          // Ignore detached video
        }
        rvfcHandle = null;
      }
    };

    const runStep = (nowMs: number) => {
      if (cancelled) return;

      const minIntervalMs = 1000 / Math.max(12, Math.min(30, targetFpsRef.current));
      const video = videoRef.current as VideoWithFrameCallback | null;
      const canvas = foregroundCanvasRef.current;
      const service = serviceRef.current;

      if (!document.hidden && video && canvas && service?.isReady()) {
        if (nowMs - lastRunMs >= minIntervalMs) {
          try {
            const occupancy = service.renderForegroundPerson(
              video,
              canvas,
              nowMs,
              mirrorRef.current,
              maxCutoutWidthRef.current,
            );
            if (occupancy) {
              lastRunMs = nowMs;
              onOccupancyRef.current?.(occupancy, nowMs);
            }
          } catch {
            setStatus('error');
            cancelled = true;
            return;
          }
        }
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
        const delayMs = Math.max(16, Math.round(1000 / Math.max(12, targetFpsRef.current)));
        timeoutId = window.setTimeout(() => {
          timeoutId = null;
          runStep(performance.now());
        }, delayMs);
      }
    };

    const boot = async () => {
      if (!serviceRef.current) {
        serviceRef.current = new PersonSegmenterService();
      }
      if (!serviceRef.current.isReady()) {
        setStatus('loading');
        try {
          await serviceRef.current.initialize();
        } catch {
          if (!cancelled) setStatus('error');
          return;
        }
      }
      if (cancelled) return;
      setStatus('active');
      scheduleNext();
    };

    void boot();

    return () => {
      cancelled = true;
      clearScheduled();
      const canvas = foregroundCanvasRef.current;
      if (canvas) clearLandmarkCanvas(canvas);
    };
  }, [cameraStatus, enabled, foregroundCanvasRef, videoRef]);

  return { status };
}
