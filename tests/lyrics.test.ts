import { describe, expect, it } from 'vitest';
import { computeZoneOccupancy } from '../src/lib/camera/occupancyAnalyzer';
import {
  lrclibCandidateToDocument,
  parseTrackFilename,
  selectBestLrclibCandidate,
  type LrclibCandidate,
} from '../src/lib/lyrics/autoLyrics';
import {
  extractAudioMetadataAndLyricsFromBuffer,
  extractEmbeddedLyricsFromBuffer,
} from '../src/lib/lyrics/embeddedExtractor';
import {
  computePlacementTransform,
  pickNextRandomMode,
  pickNextRandomPosition,
} from '../src/lib/lyrics/lyricStagePlanner';
import {
  AutoDodgeController,
  pickSmartRandomPosition,
} from '../src/lib/lyrics/occlusionController';
import {
  distributePlainLyrics,
  parseLrc,
  parseLyricsText,
  parseSrt,
  resolveActiveLyric,
} from '../src/lib/lyrics/parser';

function encodeSynchsafe(value: number): [number, number, number, number] {
  return [
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ];
}

function encodeUint32BE(value: number): [number, number, number, number] {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function buildSyntheticId3v23(
  frameId: string,
  payload: Uint8Array,
): ArrayBuffer {
  const frameHeader = new Uint8Array(10);
  for (let i = 0; i < 4; i += 1) {
    frameHeader[i] = frameId.charCodeAt(i);
  }
  const sizeBytes = encodeUint32BE(payload.length);
  frameHeader.set(sizeBytes, 4);

  const tagBodyLen = frameHeader.length + payload.length;
  const header = new Uint8Array([
    0x49,
    0x44,
    0x33, // ID3
    3,
    0, // v2.3.0
    0, // flags
    ...encodeSynchsafe(tagBodyLen),
  ]);

  const out = new Uint8Array(header.length + tagBodyLen);
  out.set(header, 0);
  out.set(frameHeader, header.length);
  out.set(payload, header.length + frameHeader.length);
  return out.buffer;
}

describe('LRC, SRT, and plain lyrics parsing', () => {
  it('parses standard LRC with multiple timestamps and offset', () => {
    const sample = `
[ti:Test Song]
[ar:AURA]
[offset:500]
[00:05.00] First line
[00:10.50][00:30.25] Repeated chorus
[00:15.00] Second verse
`;
    const lines = parseLrc(sample);
    expect(lines).toHaveLength(4);
    // +500ms offset shifts timestamps earlier by 0.5s
    expect(lines[0]!.timeSec).toBeCloseTo(4.5, 2);
    expect(lines[0]!.text).toBe('First line');
    expect(lines[1]!.timeSec).toBeCloseTo(10.0, 2);
    expect(lines[1]!.text).toBe('Repeated chorus');
    expect(lines[3]!.timeSec).toBeCloseTo(29.75, 2);
  });

  it('parses SRT subtitle blocks cleanly', () => {
    const srt = `1
00:00:02,500 --> 00:00:06,000
<i>Dashing through the snow</i>

2
00:00:07,000 --> 00:00:10,200
In a one-horse open sleigh
`;
    const lines = parseSrt(srt);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.timeSec).toBeCloseTo(2.5, 2);
    expect(lines[0]!.endTimeSec).toBeCloseTo(6.0, 2);
    expect(lines[0]!.text).toBe('Dashing through the snow');
    expect(lines[1]!.text).toBe('In a one-horse open sleigh');
  });

  it('distributes plain lyrics across track duration', () => {
    const lines = distributePlainLyrics('Line one\n\nLine two\nLine three', 100);
    expect(lines).toHaveLength(3);
    expect(lines[0]!.timeSec).toBeLessThan(lines[1]!.timeSec);
    expect(lines[1]!.timeSec).toBeLessThan(lines[2]!.timeSec);
  });

  it('resolves active, previous, and next lyric lines with progress', () => {
    const doc = parseLyricsText(
      '[00:02.00] First line\n[00:06.00] Second line\n[00:10.00] Third line',
      { sourceLabel: 'test.lrc' },
    );
    expect(doc).not.toBeNull();

    const before = resolveActiveLyric(doc, 1.0);
    expect(before.activeText).toBeNull();
    expect(before.nextText).toBe('First line');

    const mid = resolveActiveLyric(doc, 4.0);
    expect(mid.activeText).toBe('First line');
    expect(mid.nextText).toBe('Second line');
    expect(mid.lineProgress).toBeCloseTo(0.5, 2);

    const shifted = resolveActiveLyric(doc, 4.0, 2.5);
    expect(shifted.activeText).toBe('Second line');
    expect(shifted.prevText).toBe('First line');
  });
});

describe('embedded local audio lyrics extractor', () => {
  it('extracts LRC-formatted MP3 ID3v2 USLT lyrics', () => {
    const textBytes = new TextEncoder().encode(
      '[00:01.00] Hello hologram\n[00:05.00] Floating in 3D',
    );
    // encoding=3 (UTF-8), lang='eng', empty descriptor '\0'
    const payload = new Uint8Array(5 + textBytes.length);
    payload[0] = 3;
    payload[1] = 0x65;
    payload[2] = 0x6e;
    payload[3] = 0x67;
    payload[4] = 0;
    payload.set(textBytes, 5);

    const buf = buildSyntheticId3v23('USLT', payload);
    const doc = extractEmbeddedLyricsFromBuffer(buf);

    expect(doc).not.toBeNull();
    expect(doc!.isSynced).toBe(true);
    expect(doc!.lines).toHaveLength(2);
    expect(doc!.lines[1]!.text).toBe('Floating in 3D');
  });

  it('extracts MP3 ID3v2 SYLT millisecond-synced lyrics', () => {
    const enc = new TextEncoder();
    const l1 = enc.encode('Silent night');
    const l2 = enc.encode('Holy night');

    const payload = new Uint8Array(
      7 + l1.length + 1 + 4 + l2.length + 1 + 4,
    );
    let p = 0;
    payload[p++] = 3; // UTF-8
    payload[p++] = 0x65;
    payload[p++] = 0x6e;
    payload[p++] = 0x67;
    payload[p++] = 2; // ms timestamp format
    payload[p++] = 1; // lyrics content type
    payload[p++] = 0; // empty descriptor

    payload.set(l1, p);
    p += l1.length;
    payload[p++] = 0;
    payload.set(encodeUint32BE(2500), p);
    p += 4;

    payload.set(l2, p);
    p += l2.length;
    payload[p++] = 0;
    payload.set(encodeUint32BE(6800), p);

    const buf = buildSyntheticId3v23('SYLT', payload);
    const doc = extractEmbeddedLyricsFromBuffer(buf);

    expect(doc).not.toBeNull();
    expect(doc!.isSynced).toBe(true);
    expect(doc!.lines[0]!.timeSec).toBeCloseTo(2.5, 2);
    expect(doc!.lines[0]!.text).toBe('Silent night');
    expect(doc!.lines[1]!.timeSec).toBeCloseTo(6.8, 2);
    expect(doc!.lines[1]!.text).toBe('Holy night');
  });

  it('returns null safely on non-lyric or corrupt binary', () => {
    const garbage = new Uint8Array(64).fill(0xab).buffer;
    expect(extractEmbeddedLyricsFromBuffer(garbage)).toBeNull();
  });

  it('extracts ID3v2 TIT2 track title metadata alongside embedded lyrics', () => {
    const titleBytes = new TextEncoder().encode('Perlahan');
    const payload = new Uint8Array(1 + titleBytes.length);
    payload[0] = 3; // UTF-8
    payload.set(titleBytes, 1);

    const buf = buildSyntheticId3v23('TIT2', payload);
    const res = extractAudioMetadataAndLyricsFromBuffer(buf);
    expect(res.metadata.title).toBe('Perlahan');
  });
});

describe('auto lyrics filename parsing and candidate scoring', () => {
  it('cleans common artist - title filenames and strips noise tags', () => {
    const a = parseTrackFilename(
      '02 - Guyon Waton - Perlahan (Official Music Video).mp3',
    );
    expect(a.artist).toBe('Guyon Waton');
    expect(a.title).toBe('Perlahan');

    const b = parseTrackFilename('01_Christmas_Jingle_Bells.mp3');
    expect(b.artist).toBeNull();
    expect(b.title).toBe('Christmas Jingle Bells');
  });

  it('prioritizes millisecond-synced LRCLIB candidates matching track duration', () => {
    const candidates: LrclibCandidate[] = [
      {
        id: 1,
        trackName: 'Perlahan',
        artistName: 'Guyon Waton',
        duration: 245,
        instrumental: false,
        plainLyrics: 'Plain line 1\nPlain line 2',
        syncedLyrics: null,
      },
      {
        id: 2,
        trackName: 'Perlahan',
        artistName: 'Guyon Waton',
        duration: 244,
        instrumental: false,
        plainLyrics: 'Plain line 1\nPlain line 2',
        syncedLyrics: '[00:12.00] Perlahan engkau pun menjauh\n[00:18.50] Dari hidupku',
      },
      {
        id: 3,
        trackName: 'Perlahan (Live)',
        artistName: 'Guyon Waton',
        duration: 310,
        instrumental: false,
        plainLyrics: null,
        syncedLyrics: '[00:25.00] Live intro',
      },
    ];

    const best = selectBestLrclibCandidate(candidates, 244);
    expect(best?.id).toBe(2);

    const doc = lrclibCandidateToDocument(best!, 244);
    expect(doc?.isSynced).toBe(true);
    expect(doc?.lines[0]!.text).toBe('Perlahan engkau pun menjauh');
  });
});

describe('3D lyric stage placement and shuffle planner', () => {
  it('never repeats the same position or mode back-to-back on random shuffle', () => {
    for (let i = 0; i < 20; i += 1) {
      const nextPos = pickNextRandomPosition('top', () => i / 20);
      expect(nextPos).not.toBe('top');

      const nextMode = pickNextRandomMode('cinema-arc', () => i / 20);
      expect(nextMode).not.toBe('cinema-arc');
    }
  });

  it('aligns side placements inward with matching left/right text alignment', () => {
    const left = computePlacementTransform('left', 1.6, 'vertical-rail');
    const right = computePlacementTransform('right', 1.6, 'vertical-rail');
    const bottom = computePlacementTransform('bottom', 1.6, 'cinema-arc');

    expect(left.x).toBeLessThan(0);
    expect(left.rotY).toBeGreaterThan(0);
    expect(left.textAlign).toBe('left');

    expect(right.x).toBeGreaterThan(0);
    expect(right.rotY).toBeLessThan(0);
    expect(right.textAlign).toBe('right');

    expect(bottom.y).toBeLessThan(0);
    expect(bottom.textAlign).toBe('center');
  });
});

describe('anti-occlusion occupancy analyzer, Auto-Dodge, and Adaptive Peek', () => {
  it('measures mirrored screen-zone occupancy from segmentation alpha mask', () => {
    const w = 100;
    const h = 100;
    const mask = new Float32Array(w * h);

    // Fill raw LEFT side (x in [0..35], y in [20..80]) with person = 1.0
    for (let y = 20; y < 80; y += 1) {
      for (let x = 0; x < 35; x += 1) {
        mask[y * w + x] = 1;
      }
    }

    // With mirror=true, raw left appears on screen RIGHT!
    const mirrored = computeZoneOccupancy(mask, w, h, { mirror: true, stride: 2 });
    expect(mirrored.right).toBeGreaterThan(0.8);
    expect(mirrored.left).toBeLessThan(0.05);

    // With mirror=false, raw left stays on screen LEFT
    const unmirrored = computeZoneOccupancy(mask, w, h, { mirror: false, stride: 2 });
    expect(unmirrored.left).toBeGreaterThan(0.8);
    expect(unmirrored.right).toBeLessThan(0.05);
  });

  it('auto-dodges to the clearest open zone after sustained occlusion and avoids jitter', () => {
    const ctrl = new AutoDodgeController({
      holdBeforeDodgeMs: 400,
      dodgeCooldownMs: 1200,
    });

    const topBlocked = {
      top: 0.65,
      center: 0.55,
      bottom: 0.45,
      left: 0.04,
      right: 0.35,
    };

    // Brief 100ms bump must NOT dodge immediately
    const early = ctrl.evaluate({
      occupancy: topBlocked,
      currentPosition: 'top',
      preferredSetting: 'top',
      nowMs: 100,
    });
    expect(early.dodged).toBe(false);
    expect(early.position).toBe('top');

    // After sustained 450ms occlusion, smoothly dodges to open left zone
    const dodged = ctrl.evaluate({
      occupancy: topBlocked,
      currentPosition: 'top',
      preferredSetting: 'top',
      nowMs: 550,
    });
    expect(dodged.dodged).toBe(true);
    expect(dodged.position).toBe('left');
    expect(dodged.peekInFront).toBe(false);
  });

  it('activates Adaptive Peek when user leans close and fills all zones', () => {
    const ctrl = new AutoDodgeController();
    const allCovered = {
      top: 0.72,
      center: 0.92,
      bottom: 0.85,
      left: 0.64,
      right: 0.68,
    };

    const closeUp = ctrl.evaluate({
      occupancy: allCovered,
      currentPosition: 'top',
      preferredSetting: 'top',
      nowMs: 1000,
    });
    expect(closeUp.peekInFront).toBe(true);

    // Once user steps back and zone clears, returns behind user cleanly
    const steppedBack = ctrl.evaluate({
      occupancy: { top: 0.05, center: 0.5, bottom: 0.4, left: 0.08, right: 0.1 },
      currentPosition: 'top',
      preferredSetting: 'top',
      nowMs: 2000,
    });
    expect(steppedBack.peekInFront).toBe(false);
  });

  it('smart random shuffle only picks unoccupied open zones', () => {
    const occ = {
      top: 0.65,
      center: 0.8,
      bottom: 0.55,
      left: 0.05,
      right: 0.08,
    };
    const picked = pickSmartRandomPosition('top', occ, () => 0.1);
    expect(['left', 'right']).toContain(picked);
  });
});
