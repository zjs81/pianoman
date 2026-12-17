import { describe, expect, it } from 'vitest';
import { SONGS } from '../songs/library';
import type { Song, SongNote } from '../songs/types';
import { arrangeForHands } from './arrange';
import { quantize } from './convert';
import { computeFingering } from './fingering';
import { fingerKey } from './fingering.types';
import { positionFingering, whiteIndex, whiteToMidi } from './positions';

const song = (notes: [number, number, 'L' | 'R'][]): Song => ({
  id: 't', title: 't', composer: '', bpm: 100, beatsPerBar: 4, difficulty: 1,
  notes: notes.map(([midi, time, hand]): SongNote => ({ midi, time, dur: 1, hand })),
});
const fingersOf = (s: Song, hand: 'L' | 'R') => {
  const f = positionFingering(s, computeFingering(s));
  return s.notes.filter((n) => n.hand === hand).map((n) => f.fingers.get(fingerKey(hand, quantize(n.time, 0.25), n.midi)));
};

describe('five-finger positions', () => {
  it('white index round-trips', () => {
    for (const m of [48, 55, 60, 64, 65, 71, 72]) expect(whiteToMidi(whiteIndex(m))).toBe(m);
  });

  it('right hand C position: C D E F G = 1 2 3 4 5', () => {
    expect(fingersOf(song([60, 62, 64, 65, 67].map((m, i) => [m, i, 'R'])), 'R')).toEqual([1, 2, 3, 4, 5]);
  });

  it('left hand C position: C D E F G = 5 4 3 2 1', () => {
    expect(fingersOf(song([48, 50, 52, 53, 55].map((m, i) => [m, i, 'L'])), 'L')).toEqual([5, 4, 3, 2, 1]);
  });

  it('every finger matches its zone: thumb = 1, counting along 5 keys, never a stretch', () => {
    for (const s0 of SONGS) {
      for (const mode of ['comfortable', 'easy'] as const) {
        const s = arrangeForHands(s0, mode);
        const f = positionFingering(s, computeFingering(s));
        for (const n of s.notes) {
          const b = quantize(n.time, 0.25);
          const z = f.zones.find((x) => x.hand === n.hand && x.fromBeat <= b && b < x.toBeat);
          expect(z, `${s.title} ${n.midi}@${b}`).toBeDefined();
          const thumb = whiteIndex(z!.thumb);
          const k = n.hand === 'R' ? whiteIndex(n.midi) - thumb : thumb - whiteIndex(n.midi);
          if (Math.abs(whiteIndex(z!.thumb) - whiteIndex(z!.pinky)) !== 4) continue; // wide chord: fallback zone
          expect(k, `${s.title} ${n.hand} ${n.midi}@${b} inside the band`).toBeGreaterThanOrEqual(0);
          expect(k).toBeLessThanOrEqual(4);
          const finger = f.fingers.get(fingerKey(n.hand, b, n.midi))!;
          if (k % 1 === 0) expect(finger, `${s.title} ${n.hand} ${n.midi}@${b}`).toBe(k + 1);
        }
      }
    }
  });

  it('Twinkle left hand: C is never "3" with the thumb on F', () => {
    const s = arrangeForHands(SONGS.find((x) => x.id.includes('twinkle'))!, 'comfortable');
    const f = positionFingering(s, computeFingering(s));
    for (const n of s.notes.filter((x) => x.hand === 'L')) {
      const b = quantize(n.time, 0.25);
      const z = f.zones.find((x) => x.hand === 'L' && x.fromBeat <= b && b < x.toBeat)!;
      const finger = f.fingers.get(fingerKey('L', b, n.midi))!;
      expect(finger).toBe(whiteIndex(z.thumb) - whiteIndex(n.midi) + 1);
    }
  });
});
