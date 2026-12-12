import type { LyricsDocument, TrackMetadata } from '../../types/aura';
import { extractAudioMetadataAndLyricsFromFile } from './embeddedExtractor';
import { distributePlainLyrics, parseLrc } from './parser';

const LRCLIB_BASE = 'https://lrclib.net/api';
const LRCLIB_CLIENT_HEADER = 'AURA Gesture Music Visualizer v1.0';

export interface LrclibCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

export interface AutoLyricsResult {
  lyrics: LyricsDocument | null;
  metadata: TrackMetadata;
  queryUsed: string | null;
  statusNote: string;
}

/**
 * Cleans a local audio filename into normalized artist/title hints.
 * Examples:
 * - "Guyon Waton - Perlahan (Official Music Video).mp3" => { artist: "Guyon Waton", title: "Perlahan" }
 * - "01_Christmas_Jingle_Bells.mp3" => { artist: null, title: "Christmas Jingle Bells" }
 */
export function parseTrackFilename(fileName: string): TrackMetadata {
  // Strip extension
  let stem = fileName.replace(/\.[a-z0-9]{2,5}$/i, '');
  // Strip leading track numbers like "01 - ", "01_", "1. "
  stem = stem.replace(/^\s*\d{1,3}[\s._-]+/, '');
  // Strip common download/video noise tags in brackets or parentheses
  stem = stem
    .replace(
      /\s*[\[(](official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics?|audio|hd|4k|hq|320\s*kbps|mp3|visualizer|live|remastered)[\])]/gi,
      '',
    )
    .replace(/[_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Split "Artist - Title" if separated by spaced dash
  const dashParts = stem.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2) {
    const artist = dashParts[0]!.trim();
    const title = dashParts.slice(1).join(' - ').trim();
    return {
      artist: artist || null,
      title: title || stem || null,
      album: null,
    };
  }

  return {
    artist: null,
    title: stem || null,
    album: null,
  };
}

/**
 * Scores and picks the best candidate from LRCLIB results, strongly favoring
 * millisecond-synced lyrics and close track duration matches.
 */
export function selectBestLrclibCandidate(
  candidates: readonly LrclibCandidate[],
  targetDurationSec = 0,
): LrclibCandidate | null {
  const withText = candidates.filter(
    (c) =>
      !c.instrumental &&
      Boolean(c.syncedLyrics?.trim() || c.plainLyrics?.trim()),
  );
  if (withText.length === 0) return null;

  let best = withText[0]!;
  let bestScore = -Infinity;

  for (const cand of withText) {
    let score = 0;
    if (cand.syncedLyrics && cand.syncedLyrics.trim().length > 0) {
      score += 100;
    } else if (cand.plainLyrics && cand.plainLyrics.trim().length > 0) {
      score += 30;
    }

    if (targetDurationSec > 5 && cand.duration > 5) {
      const diff = Math.abs(cand.duration - targetDurationSec);
      if (diff <= 2) score += 40;
      else if (diff <= 5) score += 25;
      else if (diff <= 15) score += 10;
      else score -= Math.min(35, diff * 0.4);
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

/**
 * Converts a selected LRCLIB record into an AURA LyricsDocument.
 */
export function lrclibCandidateToDocument(
  candidate: LrclibCandidate,
  durationSec = 180,
): LyricsDocument | null {
  const label = `${candidate.artistName} — ${candidate.trackName}`;

  if (candidate.syncedLyrics && candidate.syncedLyrics.trim()) {
    const lines = parseLrc(candidate.syncedLyrics);
    if (lines.length > 0) {
      return {
        source: 'auto-online-synced',
        sourceLabel: `Synced: ${label}`,
        isSynced: true,
        lines,
      };
    }
  }

  if (candidate.plainLyrics && candidate.plainLyrics.trim()) {
    const targetDur =
      durationSec > 4
        ? durationSec
        : candidate.duration > 4
          ? candidate.duration
          : 180;
    const lines = distributePlainLyrics(candidate.plainLyrics, targetDur);
    if (lines.length > 0) {
      return {
        source: 'auto-online-unsynced',
        sourceLabel: `Auto-Paced: ${label}`,
        isSynced: false,
        lines,
      };
    }
  }

  return null;
}

/**
 * Searches LRCLIB public CORS-enabled synced lyrics database using text metadata ONLY.
 * Audio files are NEVER uploaded.
 */
export async function searchLrclibLyrics(
  query: string,
  signal?: AbortSignal,
): Promise<LrclibCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const params = new URLSearchParams({ q: trimmed });
  const response = await fetch(`${LRCLIB_BASE}/search?${params.toString()}`, {
    headers: { 'Lrclib-Client': LRCLIB_CLIENT_HEADER },
    signal,
  });

  if (!response.ok) {
    throw new Error(`LRCLIB search returned HTTP ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) return [];
  return data as LrclibCandidate[];
}

/**
 * Full automatic lyrics resolution pipeline when a user loads a local track:
 * 1. Inspect embedded ID3/Vorbis/M4A lyrics & title/artist metadata locally.
 * 2. If not embedded and `allowOnlineLookup` is enabled, query LRCLIB by metadata
 *    or cleaned filename (never uploading audio bytes).
 */
export async function autoResolveSongLyrics(options: {
  file: File;
  durationSec?: number;
  allowOnlineLookup: boolean;
  signal?: AbortSignal;
}): Promise<AutoLyricsResult> {
  const durationSec = options.durationSec ?? 0;
  const extracted = await extractAudioMetadataAndLyricsFromFile(
    options.file,
    durationSec || 180,
  );
  const fromFilename = parseTrackFilename(options.file.name);

  const metadata: TrackMetadata = {
    title: extracted.metadata.title ?? fromFilename.title,
    artist: extracted.metadata.artist ?? fromFilename.artist,
    album: extracted.metadata.album,
  };

  if (extracted.lyrics) {
    return {
      lyrics: extracted.lyrics,
      metadata,
      queryUsed: null,
      statusNote: `Embedded lyrics detected (${extracted.lyrics.lines.length} lines)`,
    };
  }

  if (!options.allowOnlineLookup) {
    return {
      lyrics: null,
      metadata,
      queryUsed: null,
      statusNote: 'No embedded lyrics (auto online lookup disabled)',
    };
  }

  const queryParts = [metadata.artist, metadata.title].filter(Boolean);
  const query = queryParts.join(' ').trim();
  if (!query) {
    return {
      lyrics: null,
      metadata,
      queryUsed: null,
      statusNote: 'Could not infer song title — use manual Lyrics search or paste',
    };
  }

  try {
    // Try exact /api/get first if both artist and title are known
    if (metadata.artist && metadata.title) {
      const getParams = new URLSearchParams({
        track_name: metadata.title,
        artist_name: metadata.artist,
      });
      if (durationSec > 5) {
        getParams.set('duration', String(Math.round(durationSec)));
      }
      const exactResp = await fetch(
        `${LRCLIB_BASE}/get?${getParams.toString()}`,
        {
          headers: { 'Lrclib-Client': LRCLIB_CLIENT_HEADER },
          signal: options.signal,
        },
      );
      if (exactResp.ok) {
        const exactRecord = (await exactResp.json()) as LrclibCandidate;
        const doc = lrclibCandidateToDocument(exactRecord, durationSec);
        if (doc) {
          return {
            lyrics: doc,
            metadata,
            queryUsed: query,
            statusNote: `Auto-matched ${doc.isSynced ? 'synced' : 'plain'} lyrics`,
          };
        }
      }
    }

    // Fallback to broad search and score best duration + synced match
    const candidates = await searchLrclibLyrics(query, options.signal);
    const best = selectBestLrclibCandidate(candidates, durationSec);
    if (best) {
      const doc = lrclibCandidateToDocument(best, durationSec);
      if (doc) {
        return {
          lyrics: doc,
          metadata,
          queryUsed: query,
          statusNote: `Auto-matched ${doc.isSynced ? 'synced' : 'plain'} lyrics`,
        };
      }
    }

    return {
      lyrics: null,
      metadata,
      queryUsed: query,
      statusNote: `No lyrics matched for "${query}" — try manual search or paste`,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      lyrics: null,
      metadata,
      queryUsed: query,
      statusNote: 'Offline or lyrics lookup unavailable — use manual Lyrics option',
    };
  }
}
