import { describe, expect, it } from 'vitest';
import { SONGS } from './library';
import type { Hand, Song } from './types';

const end = (s: Song, hand?: Hand) =>
  s.notes.filter((n) => !hand || n.hand === hand).reduce((m, n) => Math.max(m, n.time + n.dur), 0);

/** Melody pitches (RH), in order, with chords reduced to their top note. */
function melody(s: Song): number[] {
  const byTime = new Map<number, number>();
  for (const n of s.notes) if (n.hand === 'R') byTime.set(n.time, Math.max(byTime.get(n.time) ?? 0, n.midi));
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
}

const byId = (id: string) => {
  const s = SONGS.find((x) => x.id === id);
  if (!s) throw new Error(`missing song ${id}`);
  return s;
};

describe('song library', () => {
  it('has unique ids', () => {
    expect(new Set(SONGS.map((s) => s.id)).size).toBe(SONGS.length);
  });

  for (const s of SONGS) {
    describe(s.title, () => {
      it('is well formed', () => {
        expect(s.source).toBe('built-in');
        expect(s.notes.length).toBeGreaterThan(0);
        for (let i = 1; i < s.notes.length; i++) {
          expect(s.notes[i].time).toBeGreaterThanOrEqual(s.notes[i - 1].time);
        }
        for (const n of s.notes) {
          expect(n.midi).toBeGreaterThanOrEqual(36);
          expect(n.midi).toBeLessThanOrEqual(96);
          expect(n.dur).toBeGreaterThan(0);
          expect(n.time).toBeGreaterThanOrEqual(0);
          expect(['L', 'R']).toContain(n.hand);
        }
      });

      it('lasts a whole number of bars', () => {
        const bars = end(s) / s.beatsPerBar;
        expect(Math.abs(bars - Math.round(bars))).toBeLessThan(1e-9);
      });

      it('uses both hands', () => {
        expect(end(s, 'R')).toBeGreaterThan(0);
        expect(end(s, 'L')).toBeGreaterThan(0);
      });
    });
  }

  it('Ode to Joy opens E E F G G F E D', () => {
    expect(melody(byId('ode-to-joy')).slice(0, 8)).toEqual([64, 64, 65, 67, 67, 65, 64, 62]);
  });

  it('Twinkle opens C C G G A A G', () => {
    expect(melody(byId('twinkle')).slice(0, 7)).toEqual([60, 60, 67, 67, 69, 69, 67]);
  });

  it('Mary Had a Little Lamb opens E D C D E E E', () => {
    expect(melody(byId('mary-had-a-little-lamb')).slice(0, 7)).toEqual([64, 62, 60, 62, 64, 64, 64]);
  });

  it('Frère Jacques opens C D E C C D E C', () => {
    expect(melody(byId('frere-jacques')).slice(0, 8)).toEqual([60, 62, 64, 60, 60, 62, 64, 60]);
  });

  it('Jingle Bells chorus opens E E E, E E E, E G C D E', () => {
    expect(melody(byId('jingle-bells')).slice(0, 11)).toEqual([64, 64, 64, 64, 64, 64, 64, 67, 60, 62, 64]);
  });

  it('Lightly Row opens G E E F D D', () => {
    expect(melody(byId('lightly-row')).slice(0, 6)).toEqual([67, 64, 64, 65, 62, 62]);
  });

  it('Greensleeves opens A (pickup) C D E F E D B', () => {
    expect(melody(byId('greensleeves')).slice(0, 8)).toEqual([69, 72, 74, 76, 77, 76, 74, 71]);
  });
});
