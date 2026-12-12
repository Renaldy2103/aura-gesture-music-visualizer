import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine, type AudioEngineSnapshot } from '../lib/audio/audioEngine';

export interface UseAudioEngineResult {
  track: AudioEngineSnapshot;
  engineRef: React.RefObject<AudioEngine | null>;
  loadFile: (file: File) => void;
  removeFile: () => void;
  play: () => Promise<void>;
  pause: () => void;
  togglePlay: () => Promise<void>;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  clearError: () => void;
}

const INITIAL_TRACK: AudioEngineSnapshot = {
  status: 'idle',
  fileName: null,
  fileSizeBytes: null,
  currentTime: 0,
  duration: 0,
  volume: 0.85,
  muted: false,
  error: null,
};

export function useAudioEngine(): UseAudioEngineResult {
  const engineRef = useRef<AudioEngine | null>(null);
  const [track, setTrack] = useState<AudioEngineSnapshot>(INITIAL_TRACK);

  useEffect(() => {
    const engine = new AudioEngine();
    engineRef.current = engine;

    const unsubscribe = engine.subscribe((snap) => {
      setTrack(snap);
    });

    // Throttled timeline update (~5 Hz) while audio is playing — avoids 60fps React re-renders
    const progressTimer = window.setInterval(() => {
      const snap = engine.getSnapshot();
      if (snap.status === 'playing') {
        setTrack(snap);
      }
    }, 200);

    return () => {
      window.clearInterval(progressTimer);
      unsubscribe();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const loadFile = useCallback((file: File) => {
    engineRef.current?.loadFile(file);
  }, []);

  const removeFile = useCallback(() => {
    engineRef.current?.removeFile();
  }, []);

  const play = useCallback(async () => {
    await engineRef.current?.play();
  }, []);

  const pause = useCallback(() => {
    engineRef.current?.pause();
  }, []);

  const togglePlay = useCallback(async () => {
    await engineRef.current?.togglePlay();
  }, []);

  const seek = useCallback((seconds: number) => {
    engineRef.current?.seek(seconds);
  }, []);

  const setVolume = useCallback((volume: number) => {
    engineRef.current?.setVolume(volume);
  }, []);

  const toggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const clearError = useCallback(() => {
    engineRef.current?.clearError();
  }, []);

  return {
    track,
    engineRef,
    loadFile,
    removeFile,
    play,
    pause,
    togglePlay,
    seek,
    setVolume,
    toggleMute,
    clearError,
  };
}
