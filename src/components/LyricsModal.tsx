import { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  searchLrclibLyrics,
  type LrclibCandidate,
} from '../lib/lyrics/autoLyrics';
import type { LyricsDocument } from '../types/aura';

interface LyricsModalProps {
  open: boolean;
  lyricsDoc: LyricsDocument | null;
  lyricsStatusNote: string | null;
  isAnalyzing: boolean;
  initialSearchQuery: string;
  offsetSec: number;
  onSelectOnlineCandidate: (candidate: LrclibCandidate) => void;
  onLoadFile: (file: File) => void;
  onApplyText: (rawText: string) => void;
  onClearLyrics: () => void;
  onOffsetChange: (offsetSec: number) => void;
  onClose: () => void;
}

const PLACEHOLDER_LRC = `[00:04.00] Paste timed .lrc lyrics like this
[00:08.50] Or paste plain lyrics line by line
[00:13.00] AURA renders them in 3D behind your Face Cam`;

function formatSecs(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function LyricsModal({
  open,
  lyricsDoc,
  lyricsStatusNote,
  isAnalyzing,
  initialSearchQuery,
  offsetSec,
  onSelectOnlineCandidate,
  onLoadFile,
  onApplyText,
  onClearLyrics,
  onOffsetChange,
  onClose,
}: LyricsModalProps) {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<LrclibCandidate[]>([]);
  const [draftText, setDraftText] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setSearchQuery(initialSearchQuery);
      setSearchError(null);
    }
  }, [open, initialSearchQuery]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onLoadFile(file);
      onClose();
    }
    e.target.value = '';
  };

  const handleApply = () => {
    if (!draftText.trim()) return;
    onApplyText(draftText);
    setDraftText('');
    onClose();
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const list = await searchLrclibLyrics(searchQuery.trim());
      const usable = list.filter(
        (c) => !c.instrumental && Boolean(c.syncedLyrics || c.plainLyrics),
      );
      // Prioritize synced lyrics at the top
      usable.sort((a, b) => Number(Boolean(b.syncedLyrics)) - Number(Boolean(a.syncedLyrics)));
      setResults(usable.slice(0, 8));
      if (usable.length === 0) {
        setSearchError('Lirik tidak ditemukan untuk kata kunci tersebut. Coba judul lain atau paste manual di bawah.');
      }
    } catch {
      setSearchError('Gagal menghubungi database lirik (offline atau rate-limit). Gunakan impor .lrc atau paste manual.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div
      className="drawer-backdrop"
      style={{ justifyContent: 'center', alignItems: 'center', padding: 16 }}
      role="dialog"
      aria-modal="true"
      aria-label="Song Lyrics Manager"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lyrics-modal">
        <div className="settings-header">
          <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <FileText size={16} style={{ color: 'var(--accent-primary)' }} />
            3D Background Lyrics (Auto &amp; Manual)
          </h2>
          <button
            type="button"
            className="icon-btn icon-btn-square"
            onClick={onClose}
            aria-label="Close lyrics modal"
          >
            <X size={16} />
          </button>
        </div>

        <div className="lyrics-modal-body">
          <input
            ref={fileRef}
            type="file"
            accept=".lrc,.srt,.txt,text/plain"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />

          {/* Current Lyrics Status */}
          <div className="lyrics-status-card">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                {isAnalyzing
                  ? 'Menganalisis metadata lagu & mencari lirik…'
                  : lyricsDoc
                    ? lyricsDoc.sourceLabel
                    : 'Belum ada lirik aktif'}
              </div>
              <div
                style={{
                  fontSize: '0.73rem',
                  color: 'var(--text-secondary)',
                  marginTop: 2,
                }}
              >
                {lyricsDoc
                  ? `${lyricsDoc.lines.length} baris • ${lyricsDoc.isSynced ? 'Sinkron milidetik' : 'Auto-paced mengikuti durasi'}`
                  : lyricsStatusNote ??
                    'Lirik otomatis dicari saat lagu dimuat. Kamu juga bisa cari judul, impor .lrc, atau paste manual.'}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="icon-btn is-primary"
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={14} />
                <span>Import .LRC</span>
              </button>

              {lyricsDoc ? (
                <button
                  type="button"
                  className="icon-btn icon-btn-square is-danger"
                  onClick={onClearLyrics}
                  title="Clear loaded lyrics"
                  aria-label="Clear loaded lyrics"
                >
                  <Trash2 size={14} />
                </button>
              ) : null}
            </div>
          </div>

          {/* Search Synced Lyrics by Title / Artist (Zero Audio Upload) */}
          <form className="setting-group" style={{ gap: 8 }} onSubmit={(e) => void handleSearch(e)}>
            <div className="setting-label-row">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={13} style={{ color: 'var(--accent-primary)' }} />
                Cari Lirik Sinkron (Judul / Artis)
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                Teks saja • audio tetap lokal
              </span>
            </div>
            <div className="lyrics-search-row">
              <input
                type="text"
                className="lyrics-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Contoh: Guyon Waton Perlahan atau Mariah Carey Christmas"
              />
              <button
                type="submit"
                className="icon-btn is-primary"
                disabled={searching || !searchQuery.trim()}
              >
                {searching ? (
                  <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
                ) : (
                  <Search size={14} />
                )}
                <span>Cari</span>
              </button>
            </div>

            {searchError ? (
              <div style={{ fontSize: '0.73rem', color: '#fca5a5' }}>
                {searchError}
              </div>
            ) : null}

            {results.length > 0 ? (
              <div className="lyrics-results-list">
                {results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="lyrics-result-item"
                    onClick={() => {
                      onSelectOnlineCandidate(item);
                      onClose();
                    }}
                  >
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <div className="lyrics-result-title">{item.trackName}</div>
                      <div className="lyrics-result-artist">
                        {item.artistName}
                        {item.albumName ? ` • ${item.albumName}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span
                        className={`lyrics-tag ${item.syncedLyrics ? 'is-synced' : ''}`}
                      >
                        {item.syncedLyrics ? 'Synced' : 'Plain'}
                      </span>
                      <span className="timecode" style={{ minWidth: 34, textAlign: 'right' }}>
                        {formatSecs(item.duration)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </form>

          {/* Timing Offset */}
          <div className="setting-group" style={{ gap: 6 }}>
            <div className="setting-label-row">
              <span>Timing Sync Offset</span>
              <span className="setting-value">
                {offsetSec >= 0 ? `+${offsetSec.toFixed(1)}s` : `${offsetSec.toFixed(1)}s`}
              </span>
            </div>
            <input
              type="range"
              className="aura-range"
              min={-3}
              max={3}
              step={0.1}
              value={offsetSec}
              onChange={(e) => onOffsetChange(Number(e.target.value))}
              aria-label="Lyric timing sync offset"
            />
          </div>

          {/* Manual Paste */}
          <div className="setting-group" style={{ gap: 6 }}>
            <div className="setting-label-row">
              <span>Opsi Manual — Paste Lirik (.lrc atau teks biasa)</span>
            </div>
            <textarea
              className="lyrics-textarea"
              rows={5}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder={PLACEHOLDER_LRC}
            />
          </div>
        </div>

        <div className="settings-footer">
          <button type="button" className="icon-btn" onClick={onClose}>
            Tutup
          </button>
          <button
            type="button"
            className="icon-btn is-primary"
            disabled={!draftText.trim()}
            onClick={handleApply}
          >
            Terapkan Lirik Manual
          </button>
        </div>
      </div>
    </div>
  );
}
