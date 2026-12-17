import { describe, expect, it } from 'vitest';
import { SONGS } from '../songs/library';
import type { Hand, Song, SongNote } from '../songs/types';
import { toMidi } from '../music/spelling';
import { detectKey, practiceSteps, quantize, songToScore, timeSigOf } from './convert';
import type { Score, ScoreEvent, StaffName } from './score';

const VALUE_BEATS = { w: 4, h: 2, q: 1, '8': 0.5, '16': 0.25 } as const;
const STAVES: StaffName[] = ['treble', 'bass'];

function song(notes: SongNote[], extra: Partial<Song> = {}): Song {
  return { id: 't', title: 't', composer: 't', bpm: 100, beatsPerBar: 4, difficulty: 1, notes, ...extra };
}

/** Build notes from a "C4:1 D4:0.5 R:1 C4+E4:2" string (like the library's format). */
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midiOf(name: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name)!;
  return (Number(m[3]) + 1) * 12 + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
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

/** Deterministic PRNG. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function messySong(nNotes: number, seed = 1, extra: Partial<Song> = {}): Song {
  const r = rng(seed);
  const notes: SongNote[] = [];
  let t = 0;
  while (notes.length < nNotes) {
    const hand: Hand = r() < 0.5 ? 'R' : 'L';
    const base = hand === 'R' ? 60 : 40;
    const chord = r() < 0.3 ? 1 + Math.floor(r() * 4) : 1;
    const dur = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5][Math.floor(r() * 8)];
    for (let c = 0; c < chord; c++) {
      notes.push({
        midi: base + Math.floor(r() * 24),
        time: Math.max(0, t + (r() - 0.5) * 0.1),
        dur: Math.max(0.01, dur + (r() - 0.5) * 0.1),
        hand,
      });
    }
    t += [0, 0.25, 0.5, 0.5, 1, 1][Math.floor(r() * 6)];
  }
  return song(notes, extra);
}

/** Structural invariants every score must satisfy. */
function checkScore(score: Score, s: Song) {
  const bpb = s.beatsPerBar;
  const end = s.notes.reduce((m, n) => Math.max(m, quantize(n.time + n.dur, 0.25)), 0);
  expect(score.measures.length).toBe(Math.max(1, Math.ceil(end / bpb - 1e-9)));
  score.measures.forEach((m, i) => {
    expect(m.index).toBe(i);
    expect(m.startBeat).toBeCloseTo(i * bpb, 9);
    for (const staff of STAVES) {
      const evs = m[staff];
      expect(evs.length).toBeGreaterThan(0);
      let pos = m.startBeat;
      for (const ev of evs) {
        expect(ev.beat).toBeCloseTo(pos, 9);
        const wholeBarRest = ev.rest && ev.value === 'w' && ev.beats === bpb && evs.length === 1;
        if (!wholeBarRest) expect(ev.beats).toBeCloseTo(VALUE_BEATS[ev.value] * (ev.dotted ? 1.5 : 1), 9);
        if (ev.rest) expect(ev.notes).toEqual([]);
        else {
          expect(ev.notes.length).toBeGreaterThan(0);
          for (let k = 1; k < ev.notes.length; k++) expect(ev.notes[k].midi).toBeGreaterThan(ev.notes[k - 1].midi);
          for (const n of ev.notes) expect(toMidi(n.spelled)).toBe(n.midi);
        }
        pos += ev.beats;
      }
      expect(pos - m.startBeat).toBeCloseTo(bpb, 9);
    }
  });
  // Ties always lead into the same pitch in the next event of the staff.
  for (const staff of STAVES) {
    const all = score.measures.flatMap((m) => m[staff]);
    all.forEach((ev, i) => {
      for (const n of ev.notes) {
        if (!n.tieToNext) continue;
        const next = all[i + 1];
        expect(next && !next.rest && next.notes.some((x) => x.midi === n.midi)).toBe(true);
      }
    });
  }
}

const staffEvents = (score: Score, staff: StaffName): ScoreEvent[] => score.measures.flatMap((m) => m[staff]);

describe('quantize', () => {
  it('rounds to the nearest grid multiple', () => {
    expect(quantize(1.03, 0.25)).toBe(1);
    expect(quantize(1.13, 0.25)).toBe(1.25);
    expect(quantize(0.97, 0.5)).toBe(1);
    expect(quantize(2.24, 0.5)).toBe(2);
  });

  it('quantizes jittered input into a clean score', () => {
    const r = rng(7);
    const clean = seq('C4:1 D4:1 E4:1 F4:1 | G4:2 A4:0.5 B4:0.5 C5:1');
    const jittered = clean.map((n) => ({ ...n, time: Math.max(0, n.time + (r() - 0.5) * 0.1), dur: n.dur + (r() - 0.5) * 0.1 }));
    const a = songToScore(song(clean));
    const b = songToScore(song(jittered));
    expect(b).toEqual(a);
    expect(staffEvents(b, 'treble').map((e) => e.beat)).toEqual([0, 1, 2, 3, 4, 6, 6.5, 7]);
  });

  it('gives zero-length notes one grid unit', () => {
    const s = songToScore(song([{ midi: 60, time: 1.01, dur: 0.02, hand: 'R' }]));
    const ev = staffEvents(s, 'treble').find((e) => !e.rest)!;
    expect(ev.beat).toBe(1);
    expect(ev.beats).toBe(0.25);
  });
});

describe('songToScore structure', () => {
  for (const s of SONGS) {
    it(`fills every bar exactly: ${s.id}`, () => checkScore(songToScore(s), s));
  }

  it('fills every bar exactly for a messy imported-style song (4/4, 6/8, 3/4, 3/8)', () => {
    for (const [seed, extra] of [
      [1, {}],
      [2, { beatsPerBar: 3, timeSig: [6, 8] as [number, number] }],
      [3, { beatsPerBar: 3 }],
      [4, { beatsPerBar: 1.5 }],
      [5, { beatsPerBar: 2 }],
    ] as const) {
      const s = messySong(400, seed, extra);
      checkScore(songToScore(s), s);
    }
  });

  it('converts a 2000-note song quickly', () => {
    const s = messySong(2000, 42);
    songToScore(s); // warm up
    const t0 = performance.now();
    const score = songToScore(s);
    practiceSteps(s, { L: true, R: true });
    const ms = performance.now() - t0;
    checkScore(score, s);
    expect(score.measures.length).toBeGreaterThan(100);
    expect(ms).toBeLessThan(100);
  });

  it('puts R on treble and L on bass', () => {
    const s = songToScore(song([...seq('C5:4', 'R'), ...seq('C3:4', 'L')]));
    expect(s.measures[0].treble[0].notes[0].midi).toBe(72);
    expect(s.measures[0].bass[0].notes[0].midi).toBe(48);
  });

  it('uses a whole-bar rest for an empty bar, in any meter', () => {
    const s = songToScore(song(seq('R:3 C4:3'), { beatsPerBar: 3 }));
    expect(s.measures[0].treble).toEqual([{ beat: 0, beats: 3, value: 'w', dotted: false, rest: true, notes: [] }]);
    expect(s.measures[0].bass[0]).toMatchObject({ value: 'w', beats: 3, rest: true });
  });

  it('makes one voice from overlapping notes, chords grouped by onset', () => {
    // C4 held 4 beats, E4 enters at beat 1: C4 is cut at beat 1; the E4 chord is the longest.
    const s = songToScore(song([
      { midi: 60, time: 0, dur: 4, hand: 'R' },
      { midi: 67, time: 0, dur: 1, hand: 'R' },
      { midi: 64, time: 1, dur: 1, hand: 'R' },
    ]));
    const evs = s.measures[0].treble;
    expect(evs.map((e) => [e.beat, e.beats, e.rest, e.notes.map((n) => n.midi)])).toEqual([
      [0, 1, false, [60, 67]],
      [1, 1, false, [64]],
      [2, 2, true, []],
    ]);
  });
});

describe('durations and ties', () => {
  const values = (evs: ScoreEvent[]) => evs.map((e) => `${e.rest ? 'r' : ''}${e.value}${e.dotted ? '.' : ''}`);

  it('ties a note across a bar line with the right total length', () => {
    const s = songToScore(song(seq('R:3 C4:3 R:2')));
    const notes = staffEvents(s, 'treble').filter((e) => !e.rest);
    expect(notes.reduce((a, e) => a + e.beats, 0)).toBe(3);
    expect(notes[0].beat).toBe(3);
    expect(notes.slice(0, -1).every((e) => e.notes[0].tieToNext)).toBe(true);
    expect(notes[notes.length - 1].notes[0].tieToNext).toBe(false);
    expect(notes.some((e) => e.beat === 4)).toBe(true); // split at the bar line
    expect(values(s.measures[0].treble)).toEqual(['rh.', 'q']);
    expect(values(s.measures[1].treble)).toEqual(['h', 'rh']);
  });

  it('ties a chord across several bars', () => {
    const s = songToScore(song(seq('C4+E4+G4:10 R:2')));
    const notes = staffEvents(s, 'treble').filter((e) => !e.rest);
    expect(notes.reduce((a, e) => a + e.beats, 0)).toBe(10);
    for (const e of notes.slice(0, -1)) expect(e.notes.every((n) => n.tieToNext)).toBe(true);
    expect(notes[notes.length - 1].notes.every((n) => !n.tieToNext)).toBe(true);
  });

  it('writes readable values in 4/4', () => {
    expect(values(songToScore(song(seq('C4:3 D4:1'))).measures[0].treble)).toEqual(['h.', 'q']);
    expect(values(songToScore(song(seq('C4:1 D4:3'))).measures[0].treble)).toEqual(['q', 'q', 'h']); // no h. over beat 3
    expect(values(songToScore(song(seq('C4:1.5 D4:0.5 E4:2'))).measures[0].treble)).toEqual(['q.', '8', 'h']);
    expect(values(songToScore(song(seq('C4:4'))).measures[0].treble)).toEqual(['w']);
    expect(values(songToScore(song(seq('C4:0.5 D4:1 E4:0.5 F4:2'))).measures[0].treble)).toEqual(['8', 'q', '8', 'h']);
  });

  it('prefers dotted-quarter groupings in 6/8 and 3/8', () => {
    const six = { beatsPerBar: 3, timeSig: [6, 8] as [number, number] };
    expect(values(songToScore(song(seq('C4:3'), six)).measures[0].treble)).toEqual(['h.']);
    expect(values(songToScore(song(seq('C4:1.5 D4:1.5'), six)).measures[0].treble)).toEqual(['q.', 'q.']);
    // A half note (4 eighths) in 6/8 is q. tied to 8.
    const half = songToScore(song(seq('C4:2 D4:1'), six)).measures[0].treble;
    expect(values(half)).toEqual(['q.', '8', 'q']);
    expect(half[0].notes[0].tieToNext).toBe(true);
    expect(values(songToScore(song(seq('A4:1.5'), { beatsPerBar: 1.5 })).measures[0].treble)).toEqual(['q.']);
  });

  it('never ties rests', () => {
    const s = messySong(300, 9);
    for (const staff of STAVES) for (const e of staffEvents(songToScore(s), staff)) if (e.rest) expect(e.notes).toEqual([]);
  });
});

describe('key detection', () => {
  it('C major scale -> C', () => {
    expect(detectKey(song(seq('C4:1 D4:1 E4:1 F4:1 G4:1 A4:1 B4:1 C5:2')))).toBe('C');
  });

  it('G-major tune with F# -> G', () => {
    const tune = seq('G4:1 A4:1 B4:1 G4:1 | D5:2 B4:1 G4:1 | F#4:1 A4:1 D5:1 F#4:1 | G4:4');
    const bass = seq('G2:4 | G2:4 | D3:4 | G2:4', 'L');
    expect(detectKey(song([...tune, ...bass]))).toBe('G');
  });

  it('F-major tune with Bb -> F', () => {
    const tune = seq('F4:1 G4:1 A4:1 Bb4:1 | C5:2 A4:1 F4:1 | Bb4:1 A4:1 G4:1 E4:1 | F4:4');
    const bass = seq('F2:4 | F2:4 | C3:4 | F2:4', 'L');
    expect(detectKey(song([...tune, ...bass]))).toBe('F');
  });

  it('maps a minor key to its relative major and handles built-ins', () => {
    const aMinor = seq('A3:1 C4:1 E4:1 A4:1 | G#4:1 B4:1 E4:2 | A4:1 E4:1 C4:1 A3:1 | E3:1 G#3:1 A3:2');
    expect(detectKey(song(aMinor))).toBe('C');
    const byId = (id: string) => SONGS.find((x) => x.id === id)!;
    expect(detectKey(byId('twinkle'))).toBe('C');
    expect(detectKey(byId('minuet-in-g'))).toBe('G');
    expect(detectKey(byId('canon-in-d'))).toBe('D');
    expect(detectKey(byId('fur-elise'))).toBe('C');
    expect(detectKey(byId('gymnopedie-1'))).toBe('D');
    expect(detectKey(byId('ode-to-joy'))).toBe('C');
  });

  it('only returns keys with at most 6 accidentals', () => {
    const allowed = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb'];
    for (let t = 0; t < 12; t++) {
      const scale = [0, 2, 4, 5, 7, 9, 11, 12].map((d, i) => ({ midi: 60 + t + d, time: i, dur: i === 0 || i === 7 ? 2 : 1, hand: 'R' as Hand }));
      expect(allowed).toContain(detectKey(song(scale)));
    }
    expect(detectKey(song([]))).toBe('C');
  });
});

describe('spelling and accidentals', () => {
  it('spells notes in Bb major with flats, and no printed accidental for diatonic notes', () => {
    const tune = seq('Bb4:1 C5:1 D5:1 Eb5:1 | F5:2 D5:1 Bb4:1 | Eb5:1 D5:1 C5:1 A4:1 | Bb4:4');
    const bass = seq('Bb2:4 | Bb2:4 | F2:4 | Bb2:4', 'L');
    const s = songToScore(song([...tune, ...bass]));
    expect(s.keySig).toBe('Bb');
    const notes = staffEvents(s, 'treble').flatMap((e) => e.notes);
    const bb = notes.find((n) => n.midi === 70)!;
    expect(bb.spelled).toEqual({ letter: 'B', acc: 'b', octave: 4 });
    expect(notes.find((n) => n.midi === 75)!.spelled).toEqual({ letter: 'E', acc: 'b', octave: 5 });
    expect(notes.every((n) => n.shownAcc === null)).toBe(true);
    // A chromatic black key in a flat key is a flat.
    const withAb = songToScore(song([...tune, ...bass, { midi: 68, time: 16, dur: 1, hand: 'R' }]));
    expect(staffEvents(withAb, 'treble').flatMap((e) => e.notes).find((n) => n.midi === 68)!.spelled).toMatchObject({ letter: 'A', acc: 'b' });
  });

  it('prints an accidental once per bar and cancels it with a natural', () => {
    // C major: F#4 F#4 F4 F#4 | F#4
    const base = seq('C4:1 E4:1 G4:1 C5:1 | C5:1 G4:1 E4:1 C4:1 | C4:4 | C4:4');
    const extra = [...seq('F#4:0.5 F#4:0.5 F4:0.5 F#4:0.5', 'R', 16), ...seq('F#4:2', 'R', 20)];
    const ctx = seq('C3+E3:2 G2+F3:2 | C3+E3:2 G2+F3:2 | B2+F3:2 C3+E3:2 | B2+F3:2 C3:2', 'L'); // establish C major firmly
    const s = songToScore(song([...base, ...extra, ...ctx]));
    expect(s.keySig).toBe('C');
    const shown = (bar: number) => s.measures[bar].treble.filter((e) => !e.rest).map((e) => e.notes[0].shownAcc);
    expect(shown(4)).toEqual(['#', null, 'n', '#']);
    expect(shown(5)[0]).toBe('#'); // new bar: printed again
  });

  it('uses naturals against the key signature, and sharps for chromatic notes in sharp keys', () => {
    const tune = seq('G4:1 A4:1 B4:1 G4:1 | D5:2 B4:1 G4:1 | F#4:1 A4:1 D5:1 F#4:1 | G4:1 F4:1 F4:1 G#4:1');
    const s = songToScore(song(tune));
    expect(s.keySig).toBe('G');
    const bar3 = s.measures[3].treble.map((e) => e.notes[0]);
    expect(bar3.map((n) => n.shownAcc)).toEqual([null, 'n', null, '#']);
    expect(bar3[3].spelled).toMatchObject({ letter: 'G', acc: '#' });
  });

  it('does not reprint the accidental on a tied note into a new bar, but keeps the state', () => {
    // C major: F#4 tied over the bar line, then F#4 again (no sign), then F4 (natural).
    const base = seq('C3+F3:4 | C3+F3:4 | C3+F3:4 | G3:2 C3+E3:2', 'L');
    const melody = seq('C5:3 F#4:2 F#4:1 F4:1 C5:1 | C5:4 | C5:4', 'R');
    const s = songToScore(song([...base, ...melody]));
    expect(s.keySig).toBe('C');
    const bar0 = s.measures[0].treble.filter((e) => !e.rest);
    const bar1 = s.measures[1].treble.filter((e) => !e.rest);
    expect(bar0[1].notes[0]).toMatchObject({ midi: 66, shownAcc: '#', tieToNext: true });
    expect(bar1[0].notes[0]).toMatchObject({ midi: 66, shownAcc: null, tieToNext: false });
    expect(bar1.map((e) => e.notes[0].shownAcc)).toEqual([null, null, 'n', null]);
  });
});

describe('practiceSteps', () => {
  it('step beats are event beats in the same staff (built-ins and messy input)', () => {
    for (const s of [...SONGS, messySong(500, 11), messySong(300, 12, { beatsPerBar: 3, timeSig: [6, 8] })]) {
      const score = songToScore(s);
      for (const hand of ['L', 'R'] as Hand[]) {
        const staff: StaffName = hand === 'R' ? 'treble' : 'bass';
        const beats = new Set(staffEvents(score, staff).filter((e) => !e.rest).map((e) => e.beat));
        const steps = practiceSteps(s, { L: hand === 'L', R: hand === 'R' });
        for (const st of steps) {
          expect(beats.has(st.beat)).toBe(true);
          expect(st.measure).toBe(Math.floor(st.beat / s.beatsPerBar));
          expect(st.measure).toBeLessThan(score.measures.length);
          const ev = score.measures[st.measure][staff].find((e) => e.beat === st.beat)!;
          expect(ev.notes.map((n) => n.midi)).toEqual(st.notes);
        }
      }
    }
  });

  it('filters by hand and groups chords', () => {
    const s = song([
      ...seq('C4+E4+G4:1 D4:1', 'R'),
      ...seq('C3:2', 'L'),
      { midi: 64, time: 0.02, dur: 1, hand: 'R' }, // duplicate, jittered
    ]);
    expect(practiceSteps(s, { L: true, R: true })).toEqual([
      { beat: 0, notes: [48, 60, 64, 67], measure: 0 },
      { beat: 1, notes: [62], measure: 0 },
    ]);
    expect(practiceSteps(s, { L: false, R: true })).toEqual([
      { beat: 0, notes: [60, 64, 67], measure: 0 },
      { beat: 1, notes: [62], measure: 0 },
    ]);
    expect(practiceSteps(s, { L: true, R: false })).toEqual([{ beat: 0, notes: [48], measure: 0 }]);
    expect(practiceSteps(s, { L: false, R: false })).toEqual([]);
  });

  it('uses the same grid as the score', () => {
    const s = song(seq('C4:0.5 D4:0.5 E4:1'));
    expect(practiceSteps(s, { L: false, R: true }, { grid: 1 }).map((x) => x.beat)).toEqual([0, 1]);
    const score = songToScore(s, { grid: 1 });
    expect(score.measures[0].treble.filter((e) => !e.rest).map((e) => e.beat)).toEqual([0, 1]);
  });
});

describe('time signatures', () => {
  it('passes 6/8 through from song.timeSig', () => {
    const s = song(seq('C4:3'), { beatsPerBar: 3, timeSig: [6, 8] });
    expect(timeSigOf(s)).toEqual([6, 8]);
    expect(songToScore(s).timeSig).toEqual([6, 8]);
  });

  it('derives n/4 and n/8 from beatsPerBar', () => {
    expect(timeSigOf(song([], { beatsPerBar: 1.5 }))).toEqual([3, 8]);
    expect(timeSigOf(song([], { beatsPerBar: 3 }))).toEqual([3, 4]);
    expect(timeSigOf(song([], { beatsPerBar: 4 }))).toEqual([4, 4]);
    expect(songToScore(SONGS.find((x) => x.id === 'fur-elise')!).timeSig).toEqual([3, 8]);
  });
});
