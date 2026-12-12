import { useRef, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Music,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioEngineSnapshot } from '../lib/audio/audioEngine';
import type { LyricsDocument } from '../types/aura';
import { ErrorBanner } from './ErrorBanner';

export interface LiveAudioLevels {
  bass: number;
  mid: number;
  treble: number;
  volume: number;
}

interface MusicPlayerProps {
  track: AudioEngineSnapshot;
  levels: LiveAudioLevels;
  lyricsDoc: LyricsDocument | null;
  isAnalyzingLyrics: boolean;
  onLoadFile: (file: File) => void;
  onLoadLyricsFile: (file: File) => void;
  onOpenLyricsModal: () => void;
  onRemoveFile: () => void;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onSetVolume: (volume: number) => void;
  onToggleMute: () => void;
  onClearError: () => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isLyricsFile(file: File): boolean {
  return /\.(lrc|srt|txt)$/i.test(file.name);
}

export function MusicPlayer({
  track,
  levels,
  lyricsDoc,
  isAnalyzingLyrics,
  onLoadFile,
  onLoadLyricsFile,
  onOpenLyricsModal,
  onRemoveFile,
  onTogglePlay,
  onSeek,
  onSetVolume,
  onToggleMute,
  onClearError,
}: MusicPlayerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const hasTrack = Boolean(track.fileName);
  const isPlaying = track.status === 'playing';
  const canPlay = hasTrack && track.status !== 'loading' && track.status !== 'error';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const audioFile = files.find((f) => !isLyricsFile(f));
    const lyricFile = files.find((f) => isLyricsFile(f));
    if (audioFile) onLoadFile(audioFile);
    if (lyricFile) onLoadLyricsFile(lyricFile);
    // Reset input value so picking the same file again triggers onChange
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    const audioFile = files.find((f) => !isLyricsFile(f));
    const lyricFile = files.find((f) => isLyricsFile(f));
    if (audioFile) onLoadFile(audioFile);
    if (lyricFile) onLoadLyricsFile(lyricFile);
  };

  return (
    <section
      className="player-card"
      aria-label="Local music player"
      style={
        isDragOver
          ? {
              borderColor: 'var(--accent-primary)',
              boxShadow: '0 0 0 1px var(--accent-primary), var(--shadow-panel)',
            }
          : undefined
      }
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus,.lrc,.srt,.txt"
        onChange={handleFileChange}
        style={{ display: 'none' }}
        aria-label="Choose local audio or lyrics file"
      />

      {track.error ? (
        <ErrorBanner
          error={track.error}
          onDismiss={onClearError}
          actionLabel="Choose Another File"
          onAction={() => fileInputRef.current?.click()}
        />
      ) : null}

      <div className="player-row">
        <div className="player-controls">
          <button
            type="button"
            className="play-btn"
            onClick={onTogglePlay}
            disabled={!canPlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            title={hasTrack ? 'Play / Pause (Space)' : 'Load an audio file first'}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: 2 }} />}
          </button>

          <div className="player-track-info">
            <span className="player-track-name" title={track.fileName ?? undefined}>
              {track.fileName ?? 'No audio track loaded'}
            </span>
            <span className="player-track-meta">
              {hasTrack
                ? `${track.status === 'playing' ? 'Playing locally' : track.status === 'loading' ? 'Decoding…' : 'Local audio'} ${formatFileSize(track.fileSizeBytes) ? `• ${formatFileSize(track.fileSizeBytes)}` : ''}`
                : 'Select or drop MP3 / WAV / OGG — never uploaded'}
            </span>
          </div>
        </div>

        <div className="player-timeline">
          <span className="timecode">{formatTime(track.currentTime)}</span>
          <input
            type="range"
            className="aura-range"
            min={0}
            max={track.duration > 0 ? track.duration : 1}
            step={0.1}
            value={Math.min(track.currentTime, track.duration || 1)}
            disabled={!hasTrack || track.duration <= 0}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Seek track position"
          />
          <span className="timecode timecode-end">
            {formatTime(track.duration)}
          </span>
        </div>

        <div className="player-volume">
          <button
            type="button"
            className="icon-btn icon-btn-square"
            onClick={onToggleMute}
            aria-label={track.muted || track.volume === 0 ? 'Unmute' : 'Mute'}
            title={track.muted ? 'Unmute' : 'Mute'}
          >
            {track.muted || track.volume === 0 ? (
              <VolumeX size={15} />
            ) : (
              <Volume2 size={15} />
            )}
          </button>
          <input
            type="range"
            className="aura-range"
            min={0}
            max={1}
            step={0.01}
            value={track.muted ? 0 : track.volume}
            onChange={(e) => onSetVolume(Number(e.target.value))}
            aria-label="Audio volume"
          />
        </div>

        <div className="player-file-actions">
          <button
            type="button"
            className={`icon-btn ${lyricsDoc || isAnalyzingLyrics ? 'is-active' : ''}`}
            onClick={onOpenLyricsModal}
            title={
              isAnalyzingLyrics
                ? 'Analyzing track metadata & searching synced lyrics…'
                : lyricsDoc
                  ? `${lyricsDoc.sourceLabel} (${lyricsDoc.lines.length} lines) — Click to search or edit manually`
                  : 'Search, import .lrc, or paste lyrics manually'
            }
          >
            <FileText size={14} />
            <span>
              {isAnalyzingLyrics
                ? 'Analyzing…'
                : lyricsDoc
                  ? `Lyrics (${lyricsDoc.lines.length})`
                  : 'Lyrics'}
            </span>
          </button>

          <button
            type="button"
            className={`icon-btn ${!hasTrack ? 'is-primary' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            title={hasTrack ? 'Replace local audio file' : 'Load local audio file (or audio + .lrc)'}
          >
            {hasTrack ? <RefreshCw size={14} /> : <FolderOpen size={14} />}
            <span>{hasTrack ? 'Replace' : 'Load Audio'}</span>
          </button>

          {hasTrack ? (
            <button
              type="button"
              className="icon-btn icon-btn-square"
              onClick={onRemoveFile}
              title="Remove current track"
              aria-label="Remove current track"
            >
              <Trash2 size={14} />
            </button>
          ) : (
            <span
              className="icon-btn icon-btn-square"
              style={{ pointerEvents: 'none', opacity: 0.4 }}
              aria-hidden="true"
            >
              <Music size={14} />
            </span>
          )}
        </div>
      </div>

      <div className="audio-bands-mini" aria-label="Live frequency bands">
        <div className="band-meter">
          <span className="band-label">Bass</span>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-bass"
              style={{ width: `${Math.min(100, Math.round(levels.bass * 100))}%` }}
            />
          </div>
        </div>
        <div className="band-meter">
          <span className="band-label">Mid</span>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-mid"
              style={{ width: `${Math.min(100, Math.round(levels.mid * 100))}%` }}
            />
          </div>
        </div>
        <div className="band-meter">
          <span className="band-label">Treble</span>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-treble"
              style={{ width: `${Math.min(100, Math.round(levels.treble * 100))}%` }}
            />
          </div>
        </div>
        <div className="band-meter">
          <span className="band-label">RMS</span>
          <div className="band-bar-track">
            <div
              className="band-bar-fill is-vol"
              style={{ width: `${Math.min(100, Math.round(levels.volume * 100))}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
