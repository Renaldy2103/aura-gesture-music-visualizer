import type {
  ActiveLyricSnapshot,
  LyricLine,
  LyricsDocument,
} from '../../types/aura';
import { clamp } from '../gesture/math';

const LRC_TIMESTAMP_GLOBAL = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_TAG = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i;
const LRC_METADATA_LINE = /^\s*\[(ar|ti|al|by|re|ve|length|author|tool):[^\]]*\]\s*$/i;

/**
 * Parses standard LRC synced lyrics (including multi-timestamp lines and [offset:ms]).
 */
export function parseLrc(rawText: string): LyricLine[] {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');

  let offsetSec = 0;
  const parsed: LyricLine[] = [];

  for (const line of rawLines) {
    const offsetMatch = line.match(LRC_OFFSET_TAG);
    if (offsetMatch) {
      const ms = Number(offsetMatch[1]);
      if (Number.isFinite(ms)) {
        // Per LRC spec, positive [offset:+N] shifts lyrics earlier by N ms
        offsetSec = -ms / 1000;
      }
      continue;
    }

    if (LRC_METADATA_LINE.test(line)) {
      continue;
    }

    const timestamps: number[] = [];
    LRC_TIMESTAMP_GLOBAL.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LRC_TIMESTAMP_GLOBAL.exec(line)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] ?? '0';
      const frac =
        fracStr.length === 1
          ? Number(fracStr) / 10
          : fracStr.length === 2
            ? Number(fracStr) / 100
            : Number(fracStr) / 1000;
      const total = Math.max(0, mins * 60 + secs + frac + offsetSec);
      timestamps.push(total);
    }

    if (timestamps.length === 0) continue;

    const text = line.replace(LRC_TIMESTAMP_GLOBAL, '').trim();
    if (!text) continue;

    for (const timeSec of timestamps) {
      parsed.push({ timeSec, text });
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed;
}

/**
 * Parses SubRip (.srt) timed subtitle / lyric files.
 */
export function parseSrt(rawText: string): LyricLine[] {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const parsed: LyricLine[] = [];

  const timePattern =
    /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    const timeLineIdx = lines.findIndex((l) => timePattern.test(l));
    if (timeLineIdx === -1) continue;

    const m = lines[timeLineIdx]!.match(timePattern);
    if (!m) continue;

    const toSec = (h: string, min: string, s: string, ms: string) =>
      Number(h) * 3600 +
      Number(min) * 60 +
      Number(s) +
      Number(ms.padEnd(3, '0')) / 1000;

    const startSec = toSec(m[1]!, m[2]!, m[3]!, m[4]!);
    const endSec = toSec(m[5]!, m[6]!, m[7]!, m[8]!);

    const text = lines
      .slice(timeLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();

    if (text) {
      parsed.push({
        timeSec: startSec,
        endTimeSec: endSec > startSec ? endSec : undefined,
        text,
      });
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed;
}

/**
 * Converts unsynchronized plain text lyrics into evenly paced lines across track duration.
 */
export function distributePlainLyrics(
  rawText: string,
  durationSec = 180,
): LyricLine[] {
  const cleaned = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !LRC_METADATA_LINE.test(line));

  if (cleaned.length === 0) return [];

  const safeDuration = Number.isFinite(durationSec) && durationSec > 4 ? durationSec : 180;
  const introMargin = Math.min(4, safeDuration * 0.04);
  const outroMargin = Math.min(4, safeDuration * 0.05);
  const usableSpan = Math.max(1, safeDuration - introMargin - outroMargin);
  const step = usableSpan / cleaned.length;

  return cleaned.map((text, idx) => ({
    timeSec: introMargin + idx * step,
    endTimeSec: introMargin + (idx + 1) * step,
    text,
  }));
}

/**
 * Automatically detects LRC, SRT, or plain text lyrics and builds a typed LyricsDocument.
 */
export function parseLyricsText(
  rawText: string,
  options: {
    sourceLabel: string;
    durationSec?: number;
    manual?: boolean;
  },
): LyricsDocument | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const lrcLines = parseLrc(trimmed);
  if (lrcLines.length > 0) {
    return {
      source: options.manual ? 'manual' : 'file-lrc',
      sourceLabel: options.sourceLabel,
      isSynced: true,
      lines: lrcLines,
    };
  }

  const srtLines = parseSrt(trimmed);
  if (srtLines.length > 0) {
    return {
      source: options.manual ? 'manual' : 'file-srt',
      sourceLabel: options.sourceLabel,
      isSynced: true,
      lines: srtLines,
    };
  }

  const plainLines = distributePlainLyrics(trimmed, options.durationSec);
  if (plainLines.length === 0) return null;

  return {
    source: options.manual ? 'manual' : 'file-txt',
    sourceLabel: options.sourceLabel,
    isSynced: false,
    lines: plainLines,
  };
}

/**
 * Redistributes unsynchronized lyrics once the audio element's real duration becomes known.
 */
export function retimeUnsyncedLyrics(
  doc: LyricsDocument,
  durationSec: number,
): LyricsDocument {
  if (doc.isSynced || doc.lines.length === 0 || !Number.isFinite(durationSec) || durationSec <= 4) {
    return doc;
  }
  const plainText = doc.lines.map((l) => l.text).join('\n');
  return {
    ...doc,
    lines: distributePlainLyrics(plainText, durationSec),
  };
}

export const EMPTY_LYRIC_SNAPSHOT: ActiveLyricSnapshot = {
  hasLyrics: false,
  isSynced: false,
  activeIndex: -1,
  prevText: null,
  activeText: null,
  nextText: null,
  lineProgress: 0,
};

/**
 * Resolves the active, previous, and upcoming lyric lines plus 0..1 progress
 * for the given playback timestamp and user sync offset.
 */
export function resolveActiveLyric(
  doc: LyricsDocument | null,
  currentTimeSec: number,
  offsetSec = 0,
  trackDurationSec = 0,
): ActiveLyricSnapshot {
  if (!doc || doc.lines.length === 0) {
    return EMPTY_LYRIC_SNAPSHOT;
  }

  const lines = doc.lines;
  const effectiveTime = currentTimeSec + offsetSec;

  // Before the first lyric cue
  if (effectiveTime < lines[0]!.timeSec) {
    return {
      hasLyrics: true,
      isSynced: doc.isSynced,
      activeIndex: -1,
      prevText: null,
      activeText: null,
      nextText: lines[0]!.text,
      lineProgress: 0,
    };
  }

  // Binary search for the latest line whose timeSec <= effectiveTime
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]!.timeSec <= effectiveTime) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const activeIndex = lo;
  const active = lines[activeIndex]!;
  const next = lines[activeIndex + 1] ?? null;
  const prev = activeIndex > 0 ? lines[activeIndex - 1]! : null;

  const fallbackEnd =
    active.endTimeSec ??
    next?.timeSec ??
    (trackDurationSec > active.timeSec
      ? trackDurationSec
      : active.timeSec + 4.5);

  const span = Math.max(0.25, fallbackEnd - active.timeSec);
  const lineProgress = clamp((effectiveTime - active.timeSec) / span, 0, 1);

  // If SRT explicitly ended well before the next line, show instrumental gap cleanly
  if (
    active.endTimeSec !== undefined &&
    effectiveTime > active.endTimeSec + 0.35 &&
    next &&
    effectiveTime < next.timeSec
  ) {
    return {
      hasLyrics: true,
      isSynced: doc.isSynced,
      activeIndex: -1,
      prevText: active.text,
      activeText: null,
      nextText: next.text,
      lineProgress: 0,
    };
  }

  return {
    hasLyrics: true,
    isSynced: doc.isSynced,
    activeIndex,
    prevText: prev?.text ?? null,
    activeText: active.text,
    nextText: next?.text ?? null,
    lineProgress,
  };
}
