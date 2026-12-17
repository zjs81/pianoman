import { describe, expect, it } from 'vitest';
import { SONGS } from '../songs/library';
import type { Song, SongNote } from '../songs/types';
import type { QualityId } from './chords.types';
import { QUALITIES, analyzeChords, chordTones, matchesChord, rootPositionVoicing, spellChord } from './chords';

const n = (midi: number, time: number, dur: number, hand: 'L' | 'R' = 'R'): SongNote => ({ midi, time, dur, hand });
const song = (notes: SongNote[], beatsPerBar = 4): Song => ({
  id: 't', title: 't', composer: 'c', bpm: 100, beatsPerBar, difficulty: 2, notes,
});
const names = (s: Song, keySig?: string) => analyzeChords(s, keySig ? { keySig } : undefined).map((g) => g.chord?.name ?? null);
const byId = (id: string) => SONGS.find((s) => s.id === id)!;
/** Chord name of the segment covering beat t. */
const at = (segs: ReturnType<typeof analyzeChords>, t: number) =>
  segs.find((g) => g.fromBeat <= t && t < g.toBeat)?.chord?.name ?? null;

describe('QUALITIES', () => {
  it('fills every quality with intervals, label and recipe', () => {
    const ids: QualityId[] = ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4', '7', 'maj7', 'm7', 'dim7', 'm7b5', '6', 'm6', 'add9', '5'];
    for (const id of ids) {
      const q = QUALITIES[id];
      expect(q.id).toBe(id);
      expect(q.intervals[0]).toBe(0);
      expect(q.label.length).toBeGreaterThan(0);
      expect(q.recipe).toMatch(/root/);
    }
    expect(QUALITIES.maj.recipe).toBe('root + 4 keys + 3 keys');
    expect(QUALITIES.min.recipe).toBe('root + 3 keys + 4 keys');
    expect(QUALITIES.m7b5.suffix).toBe('ø7');
  });
});

describe('chordTones and spellChord', () => {
  const cases: [number, QualityId, number, string, string, number[], string[]][] = [
    [0, 'maj', 0, 'C', 'C', [0, 4, 7], ['C', 'E', 'G']],
    [9, 'min', 9, 'C', 'Am', [9, 0, 4], ['A', 'C', 'E']],
    [7, '7', 7, 'C', 'G7', [7, 11, 2, 5], ['G', 'B', 'D', 'F']],
    [5, 'maj', 9, 'C', 'F/A', [5, 9, 0], ['F', 'A', 'C']],
    [10, 'maj', 10, 'F', 'B♭', [10, 2, 5], ['B♭', 'D', 'F']],
    [7, 'min', 7, 'F', 'Gm', [7, 10, 2], ['G', 'B♭', 'D']],
    [3, 'maj7', 3, 'Bb', 'E♭maj7', [3, 7, 10, 2], ['E♭', 'G', 'B♭', 'D']],
    [2, 'maj', 2, 'G', 'D', [2, 6, 9], ['D', 'F♯', 'A']],
    [11, 'dim', 11, 'C', 'B°', [11, 2, 5], ['B', 'D', 'F']],
    [5, 'sus4', 5, 'C', 'Fsus4', [5, 10, 0], ['F', 'B♭', 'C']],
    [0, 'add9', 0, 'C', 'Cadd9', [0, 4, 7, 2], ['C', 'E', 'G', 'D']],
  ];
  for (const [root, q, bass, key, name, pcs, noteNames] of cases) {
    it(name, () => {
      expect(chordTones(root, q)).toEqual(pcs);
      const c = spellChord(root, q, bass, key);
      expect(c.name).toBe(name);
      expect(c.pcs).toEqual(pcs);
      expect(c.noteNames).toEqual(noteNames);
      expect(c.root).toBe(root);
      expect(c.bass).toBe(bass);
      expect(c.quality).toBe(q);
    });
  }

  it('names black-key roots for the key', () => {
    expect(spellChord(10, 'maj', 10, 'Bb').name).toBe('B♭');
    expect(spellChord(6, 'min', 6, 'D').name).toBe('F♯m');
    expect(spellChord(1, '7', 1, 'A').noteNames).toEqual(['C♯', 'E♯', 'G♯', 'B']);
    expect(spellChord(3, 'maj', 3, 'Eb').noteNames).toEqual(['E♭', 'G', 'B♭']);
    // Avoids double sharps: B♭ major in C rather than A♯ (C𝄪) major.
    expect(spellChord(10, 'maj', 10, 'C').noteNames).toEqual(['B♭', 'D', 'F']);
  });

  it('slash chords show the bass', () => {
    expect(spellChord(0, 'maj', 4, 'C').name).toBe('C/E');
    expect(spellChord(7, '7', 11, 'C').name).toBe('G7/B');
    expect(spellChord(2, 'm7', 0, 'C').name).toBe('Dm7/C');
  });
});

describe('rootPositionVoicing', () => {
  it('G minor near middle C', () => {
    expect(rootPositionVoicing(spellChord(7, 'min', 7, 'F'))).toEqual([55, 58, 62]);
  });
  it('stays in range and in root position', () => {
    for (let root = 0; root < 12; root++) {
      for (const q of Object.keys(QUALITIES) as QualityId[]) {
        for (const near of [20, 36, 60, 90, 120]) {
          const chord = spellChord(root, q, (root + 4) % 12, 'C');
          const v = rootPositionVoicing(chord, near);
          expect(v[0] % 12).toBe(root);
          for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThan(v[i - 1]);
          expect(Math.min(...v)).toBeGreaterThanOrEqual(36);
          expect(Math.max(...v)).toBeLessThanOrEqual(96);
          expect(v.map((m) => m % 12)).toEqual(chord.pcs);
        }
      }
    }
  });
  it('root at or just below near', () => {
    expect(rootPositionVoicing(spellChord(0, 'maj', 0, 'C'))).toEqual([60, 64, 67]);
    expect(rootPositionVoicing(spellChord(11, 'dim', 11, 'C'), 60)).toEqual([59, 62, 65]);
  });
});

describe('matchesChord', () => {
  const C = spellChord(0, 'maj', 0, 'C');
  const G7 = spellChord(7, '7', 7, 'C');
  it('inversion is complete', () => expect(matchesChord([52, 55, 60], C)).toBe('complete'));
  it('octaves are fine', () => expect(matchesChord([48, 60, 64, 67, 72], C)).toBe('complete'));
  it('extra wrong note is wrong', () => expect(matchesChord([60, 64, 67, 69], C)).toBe('wrong'));
  it('missing third is partial', () => expect(matchesChord([60, 67], C)).toBe('partial'));
  it('nothing held is partial', () => expect(matchesChord([], C)).toBe('partial'));
  it('G7 without D is complete', () => expect(matchesChord([55, 59, 65], G7)).toBe('complete'));
  it('G7 without D is partial when the fifth is required', () =>
    expect(matchesChord([55, 59, 65], G7, { allowMissingFifth: false })).toBe('partial'));
  it('a triad still needs its fifth', () => expect(matchesChord([60, 64], C)).toBe('partial'));
});

// ---------------------------------------------------------------------------
// Synthetic songs
// ---------------------------------------------------------------------------

/** C - Am - F - G as block chords, one per bar. */
function blockProgression(jitter = 0): Song {
  const chords = [[48, 60, 64, 67], [45, 60, 64, 69], [41, 60, 65, 69], [43, 59, 62, 67]];
  const notes: SongNote[] = [];
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * jitter;
  chords.forEach((c, bar) => {
    c.forEach((m, i) => notes.push(n(m, Math.max(0, bar * 4 + rnd()), 4 - 0.1 + rnd(), i === 0 ? 'L' : 'R')));
  });
  return song(notes);
}

/** C - Am - F - G with an Alberti bass and a melody with passing tones. */
function albertiProgression(): Song {
  // Alberti: low, high, middle, high in eighths.
  const lh = [[48, 55, 52], [45, 52, 48], [41, 48, 45], [43, 50, 47]];
  const melody: [number, number, number][][] = [
    [[64, 0, 1], [65, 1, 0.5], [67, 1.5, 0.5], [72, 2, 1.5], [71, 3.5, 0.5]], // C: E F(pass) G C B(pass)
    [[69, 0, 1], [71, 1, 0.5], [72, 1.5, 0.5], [76, 2, 1], [74, 3, 0.5], [72, 3.5, 0.5]], // Am: A B(pass) C E D(pass) C
    [[69, 0, 1.5], [67, 1.5, 0.5], [65, 2, 1], [64, 3, 0.5], [62, 3.5, 0.5]], // F: A G(pass) F E D(pass)
    [[67, 0, 1], [69, 1, 0.5], [71, 1.5, 0.5], [74, 2, 1.5], [72, 3.5, 0.5]], // G: G A(pass) B D C(pass)
  ];
  const notes: SongNote[] = [];
  lh.forEach(([lo, hi, mid], bar) => {
    [lo, hi, mid, hi, lo, hi, mid, hi].forEach((m, i) => notes.push(n(m, bar * 4 + i * 0.5, 0.5, 'L')));
    for (const [m, t, d] of melody[bar]) notes.push(n(m, bar * 4 + t, d, 'R'));
  });
  return song(notes);
}

function coverage(segs: ReturnType<typeof analyzeChords>, s: Song) {
  const end = Math.max(...s.notes.map((x) => x.time + x.dur));
  expect(segs.length).toBeGreaterThan(0);
  expect(segs[0].fromBeat).toBe(0);
  expect(segs[segs.length - 1].toBeat).toBeCloseTo(end, 9);
  for (let i = 0; i < segs.length; i++) {
    expect(segs[i].toBeat).toBeGreaterThan(segs[i].fromBeat);
    if (i > 0) expect(segs[i].fromBeat).toBe(segs[i - 1].toBeat);
    const c = segs[i].chord;
    if (c) {
      expect(c.pcs).toEqual(chordTones(c.root, c.quality));
      expect(c.noteNames.length).toBe(c.pcs.length);
    }
    expect(segs[i].confidence).toBeGreaterThanOrEqual(0);
    expect(segs[i].confidence).toBeLessThanOrEqual(1);
  }
}

describe('analyzeChords: synthetic', () => {
  it('block chords C Am F G', () => {
    const s = blockProgression();
    expect(names(s)).toEqual(['C', 'Am', 'F', 'G']);
    const segs = analyzeChords(s);
    coverage(segs, s);
    expect(segs.map((g) => g.fromBeat)).toEqual([0, 4, 8, 12]);
    expect(segs[0].voicing).toEqual([48, 60, 64, 67]);
  });

  it('block chords with human timing', () => {
    expect(names(blockProgression(0.06))).toEqual(['C', 'Am', 'F', 'G']);
  });

  it('Alberti bass with a melody and passing tones', () => {
    const s = albertiProgression();
    expect(names(s)).toEqual(['C', 'Am', 'F', 'G']);
    coverage(analyzeChords(s), s);
  });

  it('first inversion becomes a slash chord', () => {
    const s = song([n(40, 0, 4, 'L'), n(55, 0, 4, 'R'), n(60, 0, 4, 'R'), n(64, 0, 4, 'R')]);
    expect(names(s)).toEqual(['C/E']);
  });

  it('two chords in one bar split at the half bar', () => {
    const s = song([
      n(48, 0, 2, 'L'), n(64, 0, 2), n(67, 0, 2),
      n(43, 2, 2, 'L'), n(62, 2, 2), n(65, 2, 2), n(71, 2, 2),
    ]);
    expect(names(s)).toEqual(['C', 'G7']);
  });

  it('melody notes over one held bass do not split the bar', () => {
    const s = song([n(48, 0, 4, 'L'), n(64, 0, 1), n(64, 1, 1), n(65, 2, 1), n(67, 3, 1)]);
    expect(names(s)).toEqual(['C']);
  });

  it('6/8 splits into dotted-quarter halves', () => {
    const s: Song = { ...song([
      n(48, 0, 1.5, 'L'), n(64, 0, 1.5), n(67, 0, 1.5),
      n(41, 1.5, 1.5, 'L'), n(65, 1.5, 1.5), n(69, 1.5, 1.5), n(72, 1.5, 1.5),
    ], 3), timeSig: [6, 8] };
    expect(names(s)).toEqual(['C', 'F']);
  });

  it('silence and lone melody notes give null', () => {
    const s = song([n(72, 0, 1), n(48, 8, 4, 'L'), n(64, 8, 4), n(67, 8, 4)]);
    const segs = analyzeChords(s);
    coverage(segs, s);
    expect(segs.map((g) => g.chord?.name ?? null)).toEqual([null, 'C']);
    expect(segs[1].fromBeat).toBe(8);
  });

  it('empty song gives no segments', () => {
    expect(analyzeChords(song([]))).toEqual([]);
  });

  it('power chord only with a clear root-fifth block', () => {
    const s = song([n(40, 0, 4, 'L'), n(47, 0, 4, 'L'), n(52, 0, 4, 'R')]);
    expect(names(s)).toEqual(['E5']);
  });

  it('respects keySig for spelling', () => {
    const s = song([n(46, 0, 4, 'L'), n(62, 0, 4), n(65, 0, 4)]);
    expect(names(s, 'F')).toEqual(['B♭']);
  });
});

describe('analyzeChords: built-in songs', () => {
  it('Prelude in C bars 1-8', () => {
    const segs = analyzeChords(byId('prelude-in-c'));
    const bar = (b: number) => at(segs, b * 4 + 0.5);
    expect(bar(0)).toBe('C');
    expect(['Dm7/C', 'Dm/C']).toContain(bar(1));
    expect(['G7/B', 'G/B']).toContain(bar(2));
    expect(bar(3)).toBe('C');
    expect(bar(4)).toBe('Am/C');
    expect(bar(5)).toBe('D7/C');
    expect(bar(6)).toBe('G/B');
  });

  it('Canon in D starts D A Bm F#m', () => {
    const segs = analyzeChords(byId('canon-in-d')).filter((g) => g.chord);
    expect(segs.slice(0, 4).map((g) => g.chord!.root)).toEqual([2, 9, 11, 6]);
    expect(segs.slice(0, 4).map((g) => g.chord!.name)).toEqual(['D', 'A', 'Bm', 'F♯m']);
  });

  it('Gymnopédie alternates Gmaj7 and Dmaj7', () => {
    const segs = analyzeChords(byId('gymnopedie-1'));
    for (let bar = 0; bar < 20; bar++) expect(at(segs, bar * 3 + 0.5)).toBe(bar % 2 ? 'Dmaj7' : 'Gmaj7');
  });

  it('Ode to Joy is C and G', () => {
    const segs = analyzeChords(byId('ode-to-joy'));
    for (const g of segs) expect(['C', 'G']).toContain(g.chord?.name);
  });

  for (const s of SONGS) {
    it(`${s.id}: segments cover the song`, () => coverage(analyzeChords(s), s));
  }
});

describe('analyzeChords: performance', () => {
  it('2000 notes / 110 bars in well under 100 ms', () => {
    const prog = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]];
    const notes: SongNote[] = [];
    for (let bar = 0; notes.length < 2000; bar++) {
      const [lo, mid, hi] = prog[bar % 4];
      for (let i = 0; i < 8; i++) notes.push(n([lo, hi, mid, hi][i % 4], bar * 4 + i * 0.5, 0.5, 'L'));
      for (let i = 0; i < 10 && notes.length < 2000; i++) notes.push(n(72 + ((bar + i) % 7), bar * 4 + i * 0.4, 0.4, 'R'));
    }
    const s = song(notes.slice(0, 2000));
    expect(Math.ceil(Math.max(...s.notes.map((x) => x.time + x.dur)) / 4)).toBeGreaterThanOrEqual(110);
    analyzeChords(s); // warm-up
    const t0 = performance.now();
    const segs = analyzeChords(s);
    const ms = performance.now() - t0;
    console.log(`analyzeChords: ${s.notes.length} notes in ${ms.toFixed(1)} ms`);
    expect(segs.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(100);
  });
});
