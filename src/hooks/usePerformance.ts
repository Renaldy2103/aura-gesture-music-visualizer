import { useEffect, useState } from 'react';
import type { PerformanceMetrics, QualityPreset } from '../types/aura';

export function usePerformance(quality: QualityPreset) {
  const [isDocumentHidden, setIsDocumentHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false,
  );
  const [metrics, setMetrics] = useState<PerformanceMetrics>({
    renderFps: 0,
    trackingFps: 0,
    frameTimeMs: 16.6,
    quality,
    isDocumentHidden: false,
  });

  useEffect(() => {
    const onVisibilityChange = () => {
      setIsDocumentHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    setMetrics((prev) => ({
      ...prev,
      quality,
      isDocumentHidden,
    }));
  }, [quality, isDocumentHidden]);

  return {
    metrics,
    setMetrics,
    isDocumentHidden,
  };
}
