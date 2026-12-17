import { describe, expect, it } from 'vitest';
import { SONGS } from '../songs/library';
import type { Song, SongNote } from '../songs/types';
import { detectKey, quantize } from './convert';
import { computeFingering } from './fingering';
import { fingerKey } from './fingering.types';
import { COMFORT_SPAN, LH_WINDOW, MAX_SPAN, RH_WINDOW, arrangeForHands, middleCFingering, middleCVersion, widestChord } from './arrange';

const n = (midi: number, time: number, hand: 'L' | 'R', dur = 1): SongNote => ({ midi, time, dur, hand });
const song = (notes: SongNote[]): Song => ({ id: 't', title: 't', composer: 'c', bpm: 100, beatsPerBar: 3, difficulty: 2, notes });
const at = (s: Song, time: number, hand: 'L' | 'R') => s.notes.filter((x) => x.time === time && x.hand === hand).map((x) => x.midi);

describe('arrangeForHands', () => {
  // The chord from "A Thousand Years" bar 1: LH Bb2 + Bb3 + F4, RH D5
  const wide = song([n(46, 0, 'L'), n(58, 0, 'L'), n(65, 0, 'L'), n(74, 0, 'R')]);

  it('full leaves the song alone', () => {
    expect(arrangeForHands(wide, 'full')).toBe(wide);
  });

  it('playable hands an unreachable left-hand note to the right hand', () => {
    const s = arrangeForHands(wide, 'playable');
    expect(at(s, 0, 'L')).toEqual([46, 58]); // octave Bb2-Bb3: pinky + thumb
    expect(at(s, 0, 'R')).toEqual([65, 74]); // F4 moves to the right thumb
  });

  it('playable drops a note neither hand can reach', () => {
    const s = arrangeForHands(song([n(40, 0, 'L'), n(60, 0, 'L'), n(84, 0, 'R'), n(96, 0, 'R')]), 'playable');
    expect(at(s, 0, 'L')).toEqual([40]); // keeps the bass
    expect(at(s, 0, 'R')).toEqual([84, 96]);
  });

  it('comfortable drops an octave doubling: Eb4-G4-Eb5 becomes G4-Eb5 (melody kept)', () => {
    const s = arrangeForHands(song([n(63, 0, 'R'), n(67, 0, 'R'), n(75, 0, 'R')]), 'comfortable');
    expect(at(s, 0, 'R')).toEqual([67, 75]);
  });

  it('comfortable hands a note to a free left hand before dropping anything', () => {
    const s = arrangeForHands(song([n(48, 0, 'L'), n(63, 0, 'R'), n(67, 0, 'R'), n(75, 0, 'R')]), 'comfortable');
    expect(at(s, 0, 'L')).toEqual([48]); // C3 can't reach Eb4 within a 6th, so the doubling is dropped instead
    expect(at(s, 0, 'R')).toEqual([67, 75]);
    const s2 = arrangeForHands(song([n(57, 0, 'L'), n(63, 0, 'R'), n(67, 0, 'R'), n(75, 0, 'R')]), 'comfortable');
    expect(at(s2, 0, 'L')).toEqual([57, 63]); // A3 + Eb4 fits in the left hand
    expect(at(s2, 0, 'R')).toEqual([67, 75]);
  });

  it('comfortable keeps the left-hand bass and drops its upper doubling', () => {
    const s = arrangeForHands(wide, 'comfortable');
    expect(at(s, 0, 'L')).toEqual([46]); // Bb2 bass kept, Bb3 doubling dropped
    expect(at(s, 0, 'R')).toEqual([65, 74]);
  });

  it('easy keeps the melody and the bass only', () => {
    const s = arrangeForHands(song([n(48, 0, 'L'), n(55, 0, 'L'), n(64, 0, 'R'), n(67, 0, 'R'), n(72, 0, 'R')]), 'easy');
    expect(at(s, 0, 'L')).toEqual([48]);
    expect(at(s, 0, 'R')).toEqual([72]);
  });

  it('never gives both hands the same key', () => {
    const s = arrangeForHands(song([n(60, 0, 'L'), n(60, 0, 'R'), n(64, 0, 'R')]), 'playable');
    expect(s.notes.filter((x) => x.midi === 60)).toHaveLength(1);
  });

  it('every built-in song becomes playable (no chord over an octave)', () => {
    for (const s of SONGS) {
      const p = arrangeForHands(s, 'playable');
      expect(widestChord(p, 'L')).toBeLessThanOrEqual(MAX_SPAN);
      expect(widestChord(p, 'R')).toBeLessThanOrEqual(MAX_SPAN);
      const c = arrangeForHands(s, 'comfortable');
      expect(widestChord(c, 'L')).toBeLessThanOrEqual(COMFORT_SPAN);
      expect(widestChord(c, 'R')).toBeLessThanOrEqual(COMFORT_SPAN);
      const e = arrangeForHands(s, 'easy');
      expect(widestChord(e, 'L')).toBe(0);
      expect(widestChord(e, 'R')).toBe(0);
    }
  });
});

describe('middle C version', () => {
  it('keeps every built-in song around middle C, one note at a time per hand', () => {
    for (const s of SONGS) {
      const { song: m } = middleCVersion(s);
      for (const x of m.notes) {
        const [lo, hi] = x.hand === 'R' ? RH_WINDOW : LH_WINDOW;
        expect(x.midi).toBeGreaterThanOrEqual(lo);
        expect(x.midi).toBeLessThanOrEqual(hi);
      }
      expect(widestChord(m, 'R')).toBe(0);
      expect(widestChord(m, 'L')).toBe(0);
      // at most one left-hand note per bar
      const bars = new Set(m.notes.filter((x) => x.hand === 'L').map((x) => Math.floor(x.time / s.beatsPerBar + 1e-9)));
      expect(bars.size).toBe(m.notes.filter((x) => x.hand === 'L').length);
    }
  });

  it('right hand stays in middle C position (C4=1 D4=2 E4=3 F4=4 G4=5)', () => {
    const expected: Record<number, number> = { 60: 1, 62: 2, 64: 3, 65: 4, 67: 5 };
    for (const s of SONGS) {
      const m = middleCVersion(s).song;
      const f = middleCFingering(m, computeFingering(m));
      expect(f.zones.filter((z) => z.hand === 'R')).toEqual([expect.objectContaining({ thumb: 60, pinky: 67 })]);
      for (const x of m.notes.filter((n) => n.hand === 'R')) {
        const finger = f.fingers.get(fingerKey('R', quantize(x.time, 0.25), x.midi))!;
        if (expected[x.midi]) expect(finger, `${s.title} ${x.midi}`).toBe(expected[x.midi]);
      }
    }
  });

  it('left hand stays in C position with standard fingers (C3=5 … G3=1)', () => {
    const expected: Record<number, number> = { 48: 5, 50: 4, 52: 3, 53: 2, 55: 1 };
    for (const s of SONGS) {
      const m = middleCVersion(s).song;
      const f = middleCFingering(m, computeFingering(m));
      expect(f.zones.filter((z) => z.hand === 'L')).toEqual([expect.objectContaining({ thumb: 55, pinky: 48 })]);
      for (const x of m.notes.filter((n) => n.hand === 'L')) {
        const finger = f.fingers.get(fingerKey('L', quantize(x.time, 0.25), x.midi))!;
        if (expected[x.midi]) expect(finger, `${s.title} ${x.midi}`).toBe(expected[x.midi]);
        if (x.midi < 48) expect(finger, `${s.title} ${x.midi} below C3 uses the pinky`).toBe(5);
      }
    }
  });

  it('middle C + black keys keeps the original key and the same hand positions', () => {
    for (const s of SONGS) {
      const r = middleCVersion(s, 0.25, { keepKey: true });
      expect(r.transpose).toBe(0);
      for (const x of r.song.notes) {
        const [lo, hi] = x.hand === 'R' ? RH_WINDOW : LH_WINDOW;
        expect(x.midi).toBeGreaterThanOrEqual(lo);
        expect(x.midi).toBeLessThanOrEqual(hi);
      }
      // every note has a finger from the fixed middle C positions
      const f = middleCFingering(r.song, computeFingering(r.song));
      for (const x of r.song.notes) expect(f.fingers.get(fingerKey(x.hand, quantize(x.time, 0.25), x.midi))).toBeGreaterThan(0);
    }
    const canon = SONGS.find((s) => s.id.includes('canon'))!;
    const kept = middleCVersion(canon, 0.25, { keepKey: true }).song;
    expect(detectKey(kept)).toBe('D');
    expect(kept.notes.some((x) => [1, 6].includes(x.midi % 12))).toBe(true); // C♯ / F♯ black keys are still there
  });

  it('moves the song to C major', () => {
    const canon = SONGS.find((s) => s.id.includes('canon'))!;
    expect(detectKey(canon)).toBe('D');
    const r = middleCVersion(canon);
    expect(r.fromKey).toBe('D');
    expect(r.transpose).toBe(-2);
    expect(detectKey(r.song)).toBe('C');
  });

  it('keeps a stepwise melody stepwise when folding', () => {
    // G4 A4 B4 C5 D5 E5: everything above A4 folds back into reach
    const s = song([67, 69, 71, 72, 74, 76].map((m, i) => n(m, i, 'R')));
    const out = middleCVersion({ ...s, beatsPerBar: 4 }).song.notes.map((x) => x.midi);
    for (const m of out) expect(m).toBeGreaterThanOrEqual(RH_WINDOW[0]), expect(m).toBeLessThanOrEqual(RH_WINDOW[1]);
    expect(out.length).toBe(6);
  });
});
