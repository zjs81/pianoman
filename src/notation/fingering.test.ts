import { describe, expect, it } from 'vitest';
import { SONGS } from '../songs/library';
import type { Hand, Song, SongNote } from '../songs/types';
import { quantize } from './convert';
import { computeFingering, whitePos } from './fingering';
import { fingerKey, type Fingering } from './fingering.types';

function song(notes: SongNote[], extra: Partial<Song> = {}): Song {
  return { id: 't', title: 't', composer: 't', bpm: 100, beatsPerBar: 4, difficulty: 1, notes, ...extra };
}

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midiOf(name: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name)!;
  return (Number(m[3]) + 1) * 12 + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
/** "C4:1 D4:0.5 R:1 C4+E4:2" -> notes. */
function seq(src: string, hand: Hand = 'R', start = 0): SongNote[] {
  const out: SongNote[] = [];
  let t = start;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [p, d] = tok.split(':');
    if (p !== 'R') for (const n of p.split('+')) out.push({ midi: midiOf(n), time: t, dur: +d, hand });
    t += +d;
  }
  return out;
}

/** Fingers of a list of notes, in order. */
function fingersOf(f: Fingering, notes: SongNote[], grid = 0.25): number[] {
  return notes.map((n) => f.fingers.get(fingerKey(n.hand, quantize(n.time, grid), n.midi))!);
}

const zonesOf = (f: Fingering, hand: Hand) => f.zones.filter((z) => z.hand === hand);

describe('whitePos', () => {
  it('maps white keys to integers and black keys halfway', () => {
    expect(whitePos(60)).toBe(35);
    expect(whitePos(61)).toBe(35.5);
    expect(whitePos(62)).toBe(36);
    expect(whitePos(64) + 1).toBe(whitePos(65));
  });
});

describe('computeFingering: single positions', () => {
  it('RH C major five-finger melody', () => {
    const notes = seq('C4:1 D4:1 E4:1 F4:1 G4:1 F4:1 E4:1 D4:1 C4:1');
    const f = computeFingering(song(notes));
    expect(fingersOf(f, notes)).toEqual([1, 2, 3, 4, 5, 4, 3, 2, 1]);
    const z = zonesOf(f, 'R');
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({ thumb: 60, pinky: 67, fromBeat: 0, toBeat: 9 });
  });

  it('LH C3..G3 pattern: pinky on C3, thumb on G3', () => {
    const notes = seq('C3:1 D3:1 E3:1 F3:1 G3:1', 'L');
    const f = computeFingering(song(notes));
    expect(fingersOf(f, notes)).toEqual([5, 4, 3, 2, 1]);
    const z = zonesOf(f, 'L');
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({ thumb: 55, pinky: 48 });
  });

  it('RH C4..C5 changes position and never stretches past an octave within one', () => {
    const notes = seq('C4:1 D4:1 E4:1 F4:1 G4:1 A4:1 B4:1 C5:1 B4:1 A4:1 G4:1 F4:1 E4:1 D4:1 C4:1');
    const f = computeFingering(song(notes));
    const z = zonesOf(f, 'R');
    expect(z.length).toBeGreaterThanOrEqual(2);
    const fs = fingersOf(f, notes);
    for (let i = 1; i < notes.length; i++) {
      const sameZone = z.some((zz) => zz.fromBeat <= notes[i - 1].time && notes[i].time < zz.toBeat);
      if (sameZone) {
        expect(Math.abs(whitePos(notes[i].midi) - whitePos(notes[i - 1].midi))).toBeLessThanOrEqual(7);
      }
      // Stepwise motion never repeats a finger.
      expect(fs[i]).not.toBe(fs[i - 1]);
    }
    expect(fs[0]).toBe(1);
  });
});

describe('computeFingering: chords', () => {
  it('RH C-E-G gives 1-3-5', () => {
    const notes = seq('C4+E4+G4:2');
    expect(fingersOf(computeFingering(song(notes)), notes)).toEqual([1, 3, 5]);
  });

  it('LH C3-E3-G3 gives 5-3-1', () => {
    const notes = seq('C3+E3+G3:2', 'L');
    expect(fingersOf(computeFingering(song(notes)), notes)).toEqual([5, 3, 1]);
  });

  it('LH octave Bb2-Bb3 gives 5 and 1', () => {
    const notes = seq('Bb2+Bb3:2', 'L');
    const f = computeFingering(song(notes));
    expect(fingersOf(f, notes)).toEqual([5, 1]);
    const z = zonesOf(f, 'L')[0];
    expect(z.thumb).toBeGreaterThan(z.pinky);
  });

  it('a chord wider than an octave still gets distinct, ordered fingers without throwing', () => {
    const notes = seq('C3+G3+E4:2');
    const fs = fingersOf(computeFingering(song(notes)), notes);
    expect(fs[0]).toBe(1);
    expect(fs[2]).toBe(5);
    expect(fs[1]).toBeGreaterThan(1);
    expect(fs[1]).toBeLessThan(5);
  });

  it('collapses duplicate notes and handles more than five notes in a hand', () => {
    const notes = [...seq('C4:1'), ...seq('C4:1'), ...seq('C3+D3+E3+F3+G3+A3:1', 'L')];
    const f = computeFingering(song(notes));
    expect(f.fingers.get(fingerKey('R', 0, 60))).toBeDefined();
    expect(f.fingers.size).toBe(7);
  });

  it('handles an empty song', () => {
    const f = computeFingering(song([]));
    expect(f.fingers.size).toBe(0);
    expect(f.zones).toEqual([]);
  });
});

describe('computeFingering: built-in songs', () => {
  for (const s of SONGS) {
    it(`${s.title}: complete, valid fingering and zones`, () => {
      const f = computeFingering(s);
      const groups = new Map<string, SongNote[]>();
      for (const n of s.notes) {
        const beat = quantize(n.time, 0.25);
        const fin = f.fingers.get(fingerKey(n.hand, beat, n.midi));
        expect(fin, `${n.hand} ${beat} ${n.midi}`).toBeGreaterThanOrEqual(1);
        expect(fin).toBeLessThanOrEqual(5);
        const k = `${n.hand}:${beat}`;
        if (!groups.has(k)) groups.set(k, []);
        if (!groups.get(k)!.some((m) => m.midi === n.midi)) groups.get(k)!.push(n);
      }
      for (const g of groups.values()) {
        if (g.length < 2 || g.length > 5) continue;
        const hand = g[0].hand;
        const sorted = [...g].sort((a, b) => a.midi - b.midi);
        const fs = sorted.map((n) => f.fingers.get(fingerKey(hand, quantize(n.time, 0.25), n.midi))!);
        expect(new Set(fs).size).toBe(fs.length);
        for (let i = 1; i < fs.length; i++) {
          if (hand === 'R') expect(fs[i]).toBeGreaterThan(fs[i - 1]);
          else expect(fs[i]).toBeLessThan(fs[i - 1]);
        }
      }
      for (const hand of ['L', 'R'] as Hand[]) {
        const z = zonesOf(f, hand);
        expect(z.length > 0).toBe(s.notes.some((n) => n.hand === hand));
        for (let i = 0; i < z.length; i++) {
          expect(z[i].fromBeat).toBeLessThan(z[i].toBeat);
          if (i > 0) expect(z[i].fromBeat).toBeGreaterThanOrEqual(z[i - 1].toBeat);
          if (hand === 'R') expect(z[i].thumb).toBeLessThan(z[i].pinky);
          else expect(z[i].thumb).toBeGreaterThan(z[i].pinky);
        }
      }
    });
  }

  it('Ode to Joy RH opening stays (almost) in one position', () => {
    const ode = SONGS.find((s) => s.id === 'ode-to-joy')!;
    const f = computeFingering(ode);
    const rh = ode.notes.filter((n) => n.hand === 'R').slice(0, 15);
    expect(rh.map((n) => n.midi)).toEqual([64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62]);
    const end = rh[14].time;
    const shifts = zonesOf(f, 'R').filter((z) => z.fromBeat > 0 && z.fromBeat <= end).length;
    expect(shifts).toBeLessThanOrEqual(1);
    expect(fingersOf(f, rh)).toEqual([3, 3, 4, 5, 5, 4, 3, 2, 1, 1, 2, 3, 3, 2, 2]);
  });
});

describe('computeFingering: performance', () => {
  it('fingers a 2000-note song in well under 100 ms', () => {
    const notes: SongNote[] = [];
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let r = 67;
    let l = 48;
    for (let i = 0; notes.length < 2000; i++) {
      const t = i * 0.5;
      r = Math.min(90, Math.max(55, r + Math.round((rnd() - 0.5) * 6)));
      notes.push({ midi: r, time: t, dur: 0.5, hand: 'R' });
      if (i % 2 === 0) {
        l = Math.min(55, Math.max(36, l + Math.round((rnd() - 0.5) * 8)));
        notes.push({ midi: l, time: t, dur: 1, hand: 'L' });
        if (i % 4 === 0) notes.push({ midi: l + 4, time: t, dur: 1, hand: 'L' }, { midi: l + 7, time: t, dur: 1, hand: 'L' });
      }
    }
    const s = song(notes);
    computeFingering(s); // warm up
    const t0 = performance.now();
    const f = computeFingering(s);
    const ms = performance.now() - t0;
    expect(f.fingers.size).toBeGreaterThan(1500);
    expect(ms).toBeLessThan(100);
  });
});
