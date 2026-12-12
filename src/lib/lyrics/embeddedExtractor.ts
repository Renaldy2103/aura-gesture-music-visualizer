import type {
  LyricLine,
  LyricsDocument,
  TrackMetadata,
} from '../../types/aura';
import { distributePlainLyrics, parseLrc, parseSrt } from './parser';

export interface EmbeddedAudioExtraction {
  lyrics: LyricsDocument | null;
  metadata: TrackMetadata;
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const latin1Decoder = new TextDecoder('iso-8859-1', { fatal: false });
const utf16LeDecoder = new TextDecoder('utf-16le', { fatal: false });
const utf16BeDecoder = new TextDecoder('utf-16be', { fatal: false });

function readSynchsafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! & 0x7f) << 21) |
    ((bytes[offset + 1]! & 0x7f) << 14) |
    ((bytes[offset + 2]! & 0x7f) << 7) |
    (bytes[offset + 3]! & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) >>> 0) +
    ((bytes[offset + 1]! << 16) >>> 0) +
    ((bytes[offset + 2]! << 8) >>> 0) +
    (bytes[offset + 3]! >>> 0)
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! >>> 0) +
    ((bytes[offset + 1]! << 8) >>> 0) +
    ((bytes[offset + 2]! << 16) >>> 0) +
    ((bytes[offset + 3]! << 24) >>> 0)
  );
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  if (encoding === 0) {
    return latin1Decoder.decode(bytes);
  }
  if (encoding === 1) {
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return utf16LeDecoder.decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return utf16BeDecoder.decode(bytes.subarray(2));
    }
    return utf16LeDecoder.decode(bytes);
  }
  if (encoding === 2) {
    return utf16BeDecoder.decode(bytes);
  }
  return utf8Decoder.decode(bytes);
}

function findNullTerminator(
  bytes: Uint8Array,
  start: number,
  isTwoByte: boolean,
): number {
  if (isTwoByte) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i += 1) {
    if (bytes[i] === 0) return i;
  }
  return bytes.length;
}

/**
 * Parses ID3v2 SYLT (Synchronized Lyrics) frame with millisecond timestamps.
 */
function parseId3SyltFrame(payload: Uint8Array): LyricLine[] | null {
  // Format: [encoding:1][lang:3][timestampFormat:1][contentType:1][descriptor\0][text\0 + uint32 timestamp]...
  if (payload.length < 10) return null;
  const encoding = payload[0]!;
  const timestampFormat = payload[4]!;
  // Only millisecond timestamps (format === 2) map directly to playback seconds
  if (timestampFormat !== 2) return null;

  const isTwoByte = encoding === 1 || encoding === 2;
  const nullSize = isTwoByte ? 2 : 1;

  const descEnd = findNullTerminator(payload, 6, isTwoByte);
  let cursor = descEnd + nullSize;
  const lines: LyricLine[] = [];

  while (cursor < payload.length) {
    const textEnd = findNullTerminator(payload, cursor, isTwoByte);
    const tsOffset = textEnd + nullSize;
    if (tsOffset + 4 > payload.length) break;

    const textBytes = payload.subarray(cursor, textEnd);
    const timeMs = readUint32BE(payload, tsOffset);
    const text = decodeId3Text(textBytes, encoding).replace(/\0/g, '').trim();
    if (text) {
      lines.push({ timeSec: timeMs / 1000, text });
    }
    cursor = tsOffset + 4;
  }

  if (lines.length === 0) return null;
  lines.sort((a, b) => a.timeSec - b.timeSec);
  return lines;
}

/**
 * Parses ID3v2 USLT (Unsynchronized Lyrics) frame.
 */
function parseId3UsltFrame(payload: Uint8Array): string | null {
  // Format: [encoding:1][lang:3][descriptor\0][lyrics...]
  if (payload.length < 6) return null;
  const encoding = payload[0]!;
  const isTwoByte = encoding === 1 || encoding === 2;
  const nullSize = isTwoByte ? 2 : 1;

  const descEnd = findNullTerminator(payload, 4, isTwoByte);
  const textStart = descEnd + nullSize;
  if (textStart >= payload.length) return null;

  const text = decodeId3Text(payload.subarray(textStart), encoding)
    .replace(/\0/g, '')
    .trim();
  return text.length > 0 ? text : null;
}

function parseId3TextFrame(payload: Uint8Array): string | null {
  if (payload.length < 2) return null;
  const encoding = payload[0]!;
  const text = decodeId3Text(payload.subarray(1), encoding)
    .replace(/\0/g, '')
    .trim();
  return text.length > 0 ? text : null;
}

function extractFromId3v2(
  bytes: Uint8Array,
  durationSec: number,
): EmbeddedAudioExtraction | null {
  if (
    bytes.length < 10 ||
    bytes[0] !== 0x49 || // 'I'
    bytes[1] !== 0x44 || // 'D'
    bytes[2] !== 0x33 // '3'
  ) {
    return null;
  }

  const versionMajor = bytes[3]!;
  const flags = bytes[5]!;
  const tagSize = readSynchsafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let offset = 10;
  // Skip optional ID3v2 extended header if flag bit 6 is set
  if ((flags & 0x40) !== 0 && offset + 4 <= tagEnd) {
    const extSize =
      versionMajor >= 4
        ? readSynchsafeInt(bytes, offset)
        : readUint32BE(bytes, offset) + 4;
    offset += Math.max(4, extSize);
  }

  let usltText: string | null = null;
  let syltDoc: LyricsDocument | null = null;
  const metadata: TrackMetadata = { title: null, artist: null, album: null };

  // ID3v2.2 uses 6-byte frame headers (3-char ID + 3-byte size)
  if (versionMajor === 2) {
    while (offset + 6 <= tagEnd) {
      if (bytes[offset] === 0) break;
      const frameId = latin1Decoder.decode(bytes.subarray(offset, offset + 3));
      const frameSize =
        (bytes[offset + 3]! << 16) |
        (bytes[offset + 4]! << 8) |
        bytes[offset + 5]!;
      if (frameSize <= 0 || offset + 6 + frameSize > tagEnd) break;
      const framePayload = bytes.subarray(offset + 6, offset + 6 + frameSize);
      if (frameId === 'TT2' && !metadata.title) {
        metadata.title = parseId3TextFrame(framePayload);
      } else if (frameId === 'TP1' && !metadata.artist) {
        metadata.artist = parseId3TextFrame(framePayload);
      } else if (frameId === 'TAL' && !metadata.album) {
        metadata.album = parseId3TextFrame(framePayload);
      } else if (frameId === 'ULT' && !usltText) {
        usltText = parseId3UsltFrame(framePayload);
      }
      offset += 6 + frameSize;
    }
  } else if (versionMajor >= 3) {
    // ID3v2.3 & ID3v2.4 use 10-byte frame headers
    while (offset + 10 <= tagEnd) {
      if (bytes[offset] === 0) break; // Padding reached
      const frameId = latin1Decoder.decode(bytes.subarray(offset, offset + 4));
      const frameSize =
        versionMajor >= 4
          ? readSynchsafeInt(bytes, offset + 4)
          : readUint32BE(bytes, offset + 4);

      if (frameSize <= 0 || offset + 10 + frameSize > tagEnd) break;

      const framePayload = bytes.subarray(offset + 10, offset + 10 + frameSize);

      if (frameId === 'SYLT' && !syltDoc) {
        const syltLines = parseId3SyltFrame(framePayload);
        if (syltLines && syltLines.length > 0) {
          syltDoc = {
            source: 'embedded-synced',
            sourceLabel: 'Embedded MP3 Synced Lyrics (SYLT)',
            isSynced: true,
            lines: syltLines,
          };
        }
      } else if (frameId === 'USLT' && !usltText) {
        usltText = parseId3UsltFrame(framePayload);
      } else if (frameId === 'TIT2' && !metadata.title) {
        metadata.title = parseId3TextFrame(framePayload);
      } else if (frameId === 'TPE1' && !metadata.artist) {
        metadata.artist = parseId3TextFrame(framePayload);
      } else if (frameId === 'TALB' && !metadata.album) {
        metadata.album = parseId3TextFrame(framePayload);
      }

      offset += 10 + frameSize;
    }
  }

  let lyrics: LyricsDocument | null = syltDoc;

  if (!lyrics && usltText) {
    // Many MP3 editors store [mm:ss.xx] LRC lines inside USLT frames!
    const lrcLines = parseLrc(usltText);
    if (lrcLines.length > 0) {
      lyrics = {
        source: 'embedded-synced',
        sourceLabel: 'Embedded MP3 LRC Lyrics (USLT)',
        isSynced: true,
        lines: lrcLines,
      };
    } else {
      const srtLines = parseSrt(usltText);
      if (srtLines.length > 0) {
        lyrics = {
          source: 'embedded-synced',
          sourceLabel: 'Embedded MP3 Timed Lyrics (USLT)',
          isSynced: true,
          lines: srtLines,
        };
      } else {
        const plainLines = distributePlainLyrics(usltText, durationSec);
        if (plainLines.length > 0) {
          lyrics = {
            source: 'embedded-unsynced',
            sourceLabel: 'Embedded MP3 Lyrics (Auto-Paced)',
            isSynced: false,
            lines: plainLines,
          };
        }
      }
    }
  }

  return { lyrics, metadata };
}

/**
 * Extracts LYRICS / UNSYNCEDLYRICS / SYNCEDLYRICS from FLAC metadata blocks.
 */
function extractFromFlac(
  bytes: Uint8Array,
  durationSec: number,
): LyricsDocument | null {
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x66 || // 'f'
    bytes[1] !== 0x4c || // 'L'
    bytes[2] !== 0x61 || // 'a'
    bytes[3] !== 0x43 // 'C'
  ) {
    return null;
  }

  let offset = 4;
  while (offset + 4 <= bytes.length) {
    const header = bytes[offset]!;
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen =
      (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    offset += 4;

    if (offset + blockLen > bytes.length) break;

    // Metadata block type 4 === VORBIS_COMMENT
    if (blockType === 4) {
      const commentBlock = bytes.subarray(offset, offset + blockLen);
      const found = parseVorbisCommentLyrics(commentBlock, durationSec, 'FLAC');
      if (found) return found;
    }

    offset += blockLen;
    if (isLast) break;
  }

  return null;
}

function parseVorbisCommentLyrics(
  block: Uint8Array,
  durationSec: number,
  formatName: string,
): LyricsDocument | null {
  if (block.length < 8) return null;
  let pos = 0;
  const vendorLen = readUint32LE(block, pos);
  pos += 4 + vendorLen;
  if (pos + 4 > block.length) return null;

  const commentCount = readUint32LE(block, pos);
  pos += 4;

  for (let i = 0; i < commentCount && pos + 4 <= block.length; i += 1) {
    const len = readUint32LE(block, pos);
    pos += 4;
    if (pos + len > block.length) break;

    const entry = utf8Decoder.decode(block.subarray(pos, pos + len));
    pos += len;

    const eqIdx = entry.indexOf('=');
    if (eqIdx === -1) continue;
    const key = entry.slice(0, eqIdx).trim().toUpperCase();
    const val = entry.slice(eqIdx + 1).trim();

    if (
      val &&
      (key === 'LYRICS' ||
        key === 'SYNCEDLYRICS' ||
        key === 'UNSYNCEDLYRICS' ||
        key === 'LYRIC')
    ) {
      const lrc = parseLrc(val);
      if (lrc.length > 0) {
        return {
          source: 'embedded-synced',
          sourceLabel: `Embedded ${formatName} Synced Lyrics`,
          isSynced: true,
          lines: lrc,
        };
      }
      const plain = distributePlainLyrics(val, durationSec);
      if (plain.length > 0) {
        return {
          source: 'embedded-unsynced',
          sourceLabel: `Embedded ${formatName} Lyrics (Auto-Paced)`,
          isSynced: false,
          lines: plain,
        };
      }
    }
  }

  return null;
}

/**
 * Extracts `©lyr` UTF-8 lyrics from MP4 / M4A container atoms.
 */
function extractFromMp4(
  bytes: Uint8Array,
  durationSec: number,
): LyricsDocument | null {
  // Scan bounded header/metadata slice for the 4-byte `©lyr` atom marker (0xA9, 'l', 'y', 'r')
  const limit = Math.min(bytes.length, 4 * 1024 * 1024);
  for (let i = 4; i + 20 < limit; i += 1) {
    if (
      bytes[i] === 0xa9 &&
      bytes[i + 1] === 0x6c &&
      bytes[i + 2] === 0x79 &&
      bytes[i + 3] === 0x72
    ) {
      const atomSize = readUint32BE(bytes, i - 4);
      const atomEnd = Math.min(bytes.length, i - 4 + atomSize);
      // Look for nested 'data' atom immediately after ©lyr header
      let cursor = i + 4;
      while (cursor + 16 <= atomEnd) {
        const subSize = readUint32BE(bytes, cursor);
        if (subSize < 16 || cursor + subSize > atomEnd) break;
        const subType = latin1Decoder.decode(
          bytes.subarray(cursor + 4, cursor + 8),
        );
        if (subType === 'data') {
          const text = utf8Decoder
            .decode(bytes.subarray(cursor + 16, cursor + subSize))
            .replace(/\0/g, '')
            .trim();
          if (text) {
            const lrc = parseLrc(text);
            if (lrc.length > 0) {
              return {
                source: 'embedded-synced',
                sourceLabel: 'Embedded M4A Synced Lyrics',
                isSynced: true,
                lines: lrc,
              };
            }
            const plain = distributePlainLyrics(text, durationSec);
            if (plain.length > 0) {
              return {
                source: 'embedded-unsynced',
                sourceLabel: 'Embedded M4A Lyrics (Auto-Paced)',
                isSynced: false,
                lines: plain,
              };
            }
          }
        }
        cursor += subSize;
      }
    }
  }
  return null;
}

/**
 * Extracts both embedded lyrics AND track metadata (title/artist/album) locally
 * without ever uploading the audio bytes.
 */
export function extractAudioMetadataAndLyricsFromBuffer(
  buffer: ArrayBuffer,
  durationSec = 180,
): EmbeddedAudioExtraction {
  const empty: EmbeddedAudioExtraction = {
    lyrics: null,
    metadata: { title: null, artist: null, album: null },
  };
  try {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 16) return empty;

    const fromId3 = extractFromId3v2(bytes, durationSec);
    if (fromId3) return fromId3;

    const fromFlac = extractFromFlac(bytes, durationSec);
    if (fromFlac) return { lyrics: fromFlac, metadata: empty.metadata };

    const fromMp4 = extractFromMp4(bytes, durationSec);
    if (fromMp4) return { lyrics: fromMp4, metadata: empty.metadata };

    return empty;
  } catch {
    return empty;
  }
}

/**
 * Pure, safe local extractor for embedded lyrics across MP3 (ID3v2 SYLT/USLT),
 * FLAC (Vorbis Comment), and M4A/MP4 (`©lyr`). Never throws on malformed binary.
 */
export function extractEmbeddedLyricsFromBuffer(
  buffer: ArrayBuffer,
  durationSec = 180,
): LyricsDocument | null {
  return extractAudioMetadataAndLyricsFromBuffer(buffer, durationSec).lyrics;
}

/**
 * Reads only the relevant slice of a local File (up to 4 MB) to inspect embedded
 * lyrics and title/artist tags locally in the browser.
 */
export async function extractAudioMetadataAndLyricsFromFile(
  file: File,
  durationSec = 180,
): Promise<EmbeddedAudioExtraction> {
  const maxInspectBytes = Math.min(file.size, 4 * 1024 * 1024);
  const slice = file.slice(0, maxInspectBytes);
  const buffer = await slice.arrayBuffer();
  return extractAudioMetadataAndLyricsFromBuffer(buffer, durationSec);
}

export async function extractEmbeddedLyricsFromFile(
  file: File,
  durationSec = 180,
): Promise<LyricsDocument | null> {
  const res = await extractAudioMetadataAndLyricsFromFile(file, durationSec);
  return res.lyrics;
}
