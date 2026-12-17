/**
 * Rhythm-reading levels: generated tapping patterns on one pitch.
 *
 * Pure logic: no DOM, no React, no audio. Times are in quarter-note beats (quarter = 1), like Song.
 *
 * Patterns are built bar by bar from a vocabulary of "cells" (short groups such as two eighths or
 * dotted quarter + eighth). Each cell says where in the bar it may start, so every bar converts to
 * clean notation with songToScore (no awkward ties unless the level teaches ties).
 * Internally all positions are integer sixteenth-note units so bar arithmetic is exact.
 */
import type { Song } from '../songs/types';

export interface RhythmLevel {
  id: number;
  title: string;
  /** One sentence for a beginner. */
  blurb: string;
  /** How to count it. */
  tip: string;
  timeSig: [number, number];
  /** In quarter-note beats (6/8 -> 3). */
  beatsPerBar: number;
  /** Bars per round. */
  bars: number;
  /** Default tempo, quarter notes per minute. */
  bpm: number;
}

/** Beats from the start of the round (after any count-in). Rests are gaps between notes. */
export interface RhythmNote {
  time: number;
  dur: number;
}

/** The pitch every rhythm note is drawn on: B4, the middle line of the treble staff. */
export const RHYTHM_MIDI = 71;

export const RHYTHM_LEVELS: RhythmLevel[] = [
  {
    id: 201,
    title: 'Quarters and Halves',
    blurb: 'Quarter notes get one beat, half notes get two. Tap once on each note.',
    tip: "Count out loud: 1 2 3 4. A half note is held for 'one-two'.",
    timeSig: [4, 4], beatsPerBar: 4, bars: 4, bpm: 66,
  },
  {
    id: 202,
    title: 'Whole Notes and Rests',
    blurb: 'A whole note lasts the whole bar, and a quarter rest is one beat of silence.',
    tip: "Keep counting through rests: say the number quietly but don't tap. A whole note is '1-2-3-4'.",
    timeSig: [4, 4], beatsPerBar: 4, bars: 4, bpm: 66,
  },
  {
    id: 203,
    title: 'Eighth Notes',
    blurb: 'Two eighth notes fit in one beat, so they go twice as fast as quarters.',
    tip: "Count '1 & 2 & 3 & 4 &'. The numbers are the beats; eighths land on the number and the '&'.",
    timeSig: [4, 4], beatsPerBar: 4, bars: 4, bpm: 66,
  },
  {
    id: 204,
    title: 'Dotted Notes',
    blurb: 'A dot adds half again: a dotted half lasts three beats, a dotted quarter one and a half.',
    tip: "Dotted quarter + eighth: count '1 (2) &': tap on 1, hold through 2, tap on the '&' of 2.",
    timeSig: [4, 4], beatsPerBar: 4, bars: 4, bpm: 66,
  },
  {
    id: 205,
    title: 'Ties and Syncopation',
    blurb: 'A tie joins two notes into one long note, and syncopation puts notes between the beats.',
    tip: "Count '1 & 2 & 3 & 4 &' steadily. For eighth-quarter-eighth tap '1 &' and '2 &', holding across beat 2.",
    timeSig: [4, 4], beatsPerBar: 4, bars: 4, bpm: 60,
  },
  {
    id: 206,
    title: 'Three-Four Time',
    blurb: 'In 3/4 there are three beats in each bar, like a waltz.',
    tip: "Count '1 2 3, 1 2 3' and lean on the 1. A dotted half fills the whole bar: '1-2-3'.",
    timeSig: [3, 4], beatsPerBar: 3, bars: 4, bpm: 72,
  },
  {
    id: 207,
    title: 'Sixteenth Notes',
    blurb: 'Four sixteenth notes fit in one beat, twice as fast as eighths.',
    tip: "Count '1 e & a 2 e & a'. An eighth and two sixteenths is '1 & a'.",
    timeSig: [4, 4], beatsPerBar: 4, bars: 4, bpm: 60,
  },
  {
    id: 208,
    title: 'Six-Eight Time',
    blurb: 'In 6/8 there are six eighth notes in a bar, felt as two big beats of three.',
    tip: "Count '1 2 3 4 5 6' and lean on 1 and 4. A dotted quarter is one big beat: '1-2-3'.",
    timeSig: [6, 8], beatsPerBar: 3, bars: 4, bpm: 80,
  },
];

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

/** Units per quarter beat (1 unit = sixteenth note). */
const U = 4;

interface Cell {
  name: string;
  /** Lengths in units; negative = rest. */
  parts: number[];
  weight: number;
  /** May start at this unit offset in a bar of `bar` units. */
  at: (p: number, bar: number) => boolean;
  /** Allowed in the first bar of a round. */
  simple?: boolean;
  /** What this level teaches: a round should contain at least one. */
  featured?: boolean;
}

const len = (c: Cell) => c.parts.reduce((a, x) => a + Math.abs(x), 0);

// Start rules (unit offsets inside a bar).
const onBeat = (p: number) => p % U === 0;
/** On a beat, not crossing the middle of a 4/4 bar (bar % 8 === 0 -> half-bar rules apply). */
const halfBarAligned = (p: number, bar: number) => onBeat(p) && (bar !== 4 * U || p % (2 * U) === 0);
const barStart = (p: number) => p === 0;
/** Beat 2 of 4/4 only: a half note there is printed as quarter tied to quarter. */
const beatTwo44 = (p: number, bar: number) => bar === 4 * U && p === U;
const compoundBeat = (p: number) => p % 6 === 0;

function cell(name: string, beats: number[], weight: number, at: Cell['at'], flags: Partial<Cell> = {}): Cell {
  return { name, parts: beats.map((b) => Math.round(b * U)), weight, at, ...flags };
}

const Q = (w: number, f: Partial<Cell> = {}) => cell('q', [1], w, onBeat, f);
const QR = (w: number, f: Partial<Cell> = {}) => cell('q-rest', [-1], w, onBeat, f);
const H = (w: number, f: Partial<Cell> = {}) => cell('h', [2], w, halfBarAligned, f);
const W = (w: number, f: Partial<Cell> = {}) => cell('w', [4], w, barStart, f);
const DH = (w: number, f: Partial<Cell> = {}) => cell('h.', [3], w, barStart, f);
const EE = (w: number, f: Partial<Cell> = {}) => cell('8 8', [0.5, 0.5], w, onBeat, f);
const DQE = (w: number, f: Partial<Cell> = {}) => cell('q. 8', [1.5, 0.5], w, halfBarAligned, f);
const SYNC = (w: number, f: Partial<Cell> = {}) => cell('8 q 8', [0.5, 1, 0.5], w, halfBarAligned, f);
const TIED_H = (w: number, f: Partial<Cell> = {}) => cell('q~q', [2], w, beatTwo44, f);
const RE = (w: number, f: Partial<Cell> = {}) => cell('8-rest 8', [-0.5, 0.5], w, onBeat, f);
const SSSS = (w: number, f: Partial<Cell> = {}) => cell('16 16 16 16', [0.25, 0.25, 0.25, 0.25], w, onBeat, f);
const ESS = (w: number, f: Partial<Cell> = {}) => cell('8 16 16', [0.5, 0.25, 0.25], w, onBeat, f);
const SSE = (w: number, f: Partial<Cell> = {}) => cell('16 16 8', [0.25, 0.25, 0.5], w, onBeat, f);
// 6/8 (compound): cells fill one dotted-quarter beat (6 units) or the whole bar.
const C_DQ = (w: number, f: Partial<Cell> = {}) => cell('q.', [1.5], w, compoundBeat, f);
const C_QE = (w: number, f: Partial<Cell> = {}) => cell('q 8', [1, 0.5], w, compoundBeat, f);
const C_EEE = (w: number, f: Partial<Cell> = {}) => cell('8 8 8', [0.5, 0.5, 0.5], w, compoundBeat, f);
const C_DQR = (w: number, f: Partial<Cell> = {}) => cell('q.-rest', [-1.5], w, compoundBeat, f);
const C_DH = (w: number, f: Partial<Cell> = {}) => cell('h.', [3], w, barStart, f);

const S = { simple: true };
const F = { featured: true };

interface Vocab {
  cells: Cell[];
  /** Ties across the bar line (last quarter tied into the next bar's first quarter). */
  barTies?: boolean;
}

const VOCAB: Record<number, Vocab> = {
  201: { cells: [Q(3, { ...S, ...F }), H(2, { ...S, ...F })] },
  202: { cells: [Q(3, S), H(2, S), W(1, F), QR(1.2, F)] },
  203: { cells: [Q(2, S), H(1.2, S), QR(0.6), EE(2.2, F)] },
  204: { cells: [Q(2, S), H(1, S), EE(1.2), DH(1.2, F), DQE(1.6, F)] },
  205: { cells: [Q(2, S), H(1, S), EE(1.2, S), QR(0.5), SYNC(1.5, F), TIED_H(1.5, F), RE(0.6, F)], barTies: true },
  206: { cells: [Q(2.5, { ...S, ...F }), H(1.5, { ...S, ...F }), DH(1, { ...S, ...F }), EE(1.2), QR(0.5), DQE(0.8)] },
  207: { cells: [Q(2, S), H(1, S), EE(1.2, S), SSSS(1.5, F), ESS(1.2, F), SSE(0.8)] },
  208: { cells: [C_DQ(2, { ...S, ...F }), C_QE(2, { ...S, ...F }), C_EEE(1.6, F), C_DH(0.8, S), C_DQR(0.4)] },
};

/** Fallback for levels not in the table: quarters and halves (dotted quarters in compound time). */
function vocabFor(level: RhythmLevel): Vocab {
  const v = VOCAB[level.id];
  if (v) return v;
  const compound = level.timeSig[1] === 8 && level.timeSig[0] % 3 === 0;
  return compound ? { cells: [C_DQ(1, { ...S, ...F })] } : { cells: [Q(3, { ...S, ...F }), H(2, { ...S, ...F })] };
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

interface UNote { s: number; d: number }

function pick<T extends { weight: number }>(items: T[], rng: () => number): T {
  const total = items.reduce((a, c) => a + c.weight, 0);
  let r = rng() * total;
  for (const it of items) {
    r -= it.weight;
    if (r < 0) return it;
  }
  return items[items.length - 1];
}

/** One bar as notes in units relative to the bar start, plus whether a featured cell was used. */
function makeBar(cells: Cell[], bar: number, rng: () => number): { notes: UNote[]; featured: boolean } {
  for (let attempt = 0; attempt < 50; attempt++) {
    const notes: UNote[] = [];
    let featured = false;
    let p = 0;
    let ok = true;
    while (p < bar) {
      const fits = cells.filter((c) => p + len(c) <= bar && c.at(p, bar));
      if (fits.length === 0) { ok = false; break; }
      const c = pick(fits, rng);
      if (c.featured) featured = true;
      for (const x of c.parts) {
        if (x > 0) notes.push({ s: p, d: x });
        p += Math.abs(x);
      }
    }
    // At least one note, and not more rest than sound.
    const sounding = notes.reduce((a, n) => a + n.d, 0);
    if (ok && notes.length > 0 && sounding * 2 >= bar) return { notes, featured };
  }
  // Fallback: fill with the longest-fitting plain notes on the beat.
  const notes: UNote[] = [];
  for (let p = 0; p < bar; p += U) notes.push({ s: p, d: Math.min(U, bar - p) });
  return { notes, featured: false };
}

/** Generate one round of `level.bars` bars. Deterministic for a seeded rng. */
export function generateRhythm(level: RhythmLevel, rng: () => number = Math.random): RhythmNote[] {
  const vocab = vocabFor(level);
  const bar = Math.max(1, Math.round(level.beatsPerBar * U));
  const bars = Math.max(1, Math.floor(level.bars));
  const simple = vocab.cells.filter((c) => c.simple);
  const firstCells = simple.length ? simple : vocab.cells;
  const hasFeatured = vocab.cells.some((c) => c.featured);

  let round: UNote[][] = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    round = [];
    let featured = false;
    for (let b = 0; b < bars; b++) {
      const r = makeBar(b === 0 ? firstCells : vocab.cells, bar, rng);
      // The first bar's simple cells may also be featured (e.g. level 1); count them too.
      if (r.featured) featured = true;
      round.push(r.notes);
    }
    if (!hasFeatured || featured) break;
  }

  // Ties across the bar line: a quarter on the last beat tied into a quarter on the next downbeat.
  if (vocab.barTies && bar % U === 0) {
    for (let b = 0; b + 1 < bars; b++) {
      const cur = round[b];
      const next = round[b + 1];
      const last = cur[cur.length - 1];
      const first = next[0];
      if (
        last && first && last.s === bar - U && last.d === U && first.s === 0 && first.d === U &&
        next.length >= 2 && rng() < 0.5
      ) {
        last.d += U;
        next.shift();
      }
    }
  }

  const out: RhythmNote[] = [];
  round.forEach((notes, b) => {
    for (const n of notes) out.push({ time: (b * bar + n.s) / U, dur: n.d / U });
  });
  out.sort((a, b) => a.time - b.time);
  return out;
}

export function rhythmToSong(level: RhythmLevel, notes: RhythmNote[]): Song {
  return {
    id: `rhythm:${level.id}`,
    title: level.title,
    composer: 'Rhythm practice',
    bpm: level.bpm,
    beatsPerBar: level.beatsPerBar,
    timeSig: [level.timeSig[0], level.timeSig[1]],
    difficulty: 1,
    notes: notes.map((n) => ({ midi: RHYTHM_MIDI, time: n.time, dur: n.dur, hand: 'R' as const })),
    source: 'built-in',
  };
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

const SUB = ['', 'e', '&', 'a'];

/**
 * How to count each note, e.g. "1", "&", "3-4" (half note on 3), "4-1" (tied over the bar line),
 * "e"/"a" for sixteenths. Simple meters count quarter beats; x/8 meters count eighths (1..6 in 6/8).
 */
export function countingSyllables(level: RhythmLevel, notes: RhythmNote[]): string[] {
  const bpbU = Math.max(1, Math.round(level.beatsPerBar * U));
  const eighths = level.timeSig[1] === 8;
  const countU = eighths ? U / 2 : U; // units per counted number

  const name = (u: number): string => {
    const inBar = ((u % bpbU) + bpbU) % bpbU;
    const n = Math.floor(inBar / countU) + 1;
    const off = inBar % countU;
    if (off === 0) return String(n);
    return eighths ? '&' : SUB[off] || '&';
  };

  return notes.map((note) => {
    const s = Math.round(note.time * U);
    const e = Math.round((note.time + note.dur) * U);
    const parts = [name(s)];
    // Counts held through: every counted number strictly inside the note.
    let k = Math.floor(s / countU) * countU + countU;
    for (; k < e; k += countU) parts.push(name(k));
    return parts.join('-');
  });
}
