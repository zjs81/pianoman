/**
 * True sight-reading: short, fresh passages played CONTINUOUSLY at a steady pulse, scored per bar
 * on pitch, rhythm and continuity, plus the advancement gate (7 of 8 bars clean on pitch AND
 * rhythm with no stops, across 3 fresh passages on at least 2 different days).
 *
 * Pure logic: no DOM, no React, no audio. Times are in quarter-note beats (quarter = 1), like Song.
 * Internally all generation positions are integer sixteenth-note units, like rhythm.ts.
 *
 * Generation: pick a key and five-finger position(s), build each bar's rhythm from the stage's
 * cells (rhythm.ts approach: each cell says where in the bar it may start, so the score prints with
 * no ties), then walk the position mostly by steps and skips, starting and ending on stable notes
 * (tonic, 3rd, 5th) and ending on a long note. A passage is kept only if songToScore's key
 * detection agrees with the intended key (so the key signature and spelling come out right) and,
 * for G/F, it actually uses the F♯/B♭.
 */
import type { Hand, Song, SongNote } from '../songs/types';
import { detectKey } from '../notation/convert';
import { KEY_SIGS, diatonicIndex, fromDiatonic, label, parse, toMidi, type Spelled } from './spelling';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ReadStage {
  id: number;
  title: string;
  blurb: string;
  clef: 'treble' | 'bass' | 'grand';
  bars: number;
  timeSig: [number, number];
  beatsPerBar: number;
  bpm: number;
  /** Five-finger positions: thumb is the lowest key for R, the highest for L. */
  positions: { hand: 'L' | 'R'; thumb: string }[];
  keySigs: string[];
  texture: 'one-hand' | 'alternating' | 'melody+bass';
  previewSeconds: number;
}

export interface ReadPassage {
  stage: ReadStage;
  song: Song;
  keySig: string;
  positionLabel: string;
}

export interface PlayedNote {
  midi: number;
  on: number;
  off: number | null;
}

export interface BarScore {
  bar: number;
  pitchOk: boolean;
  rhythmOk: boolean;
  notes: number;
  issues: string[];
}

export interface ReadResult {
  bars: BarScore[];
  total: number;
  pitchClean: number;
  rhythmClean: number;
  stops: number;
  passed: boolean;
  summary: string;
}

export interface GatePass {
  date: string;
  pitchClean: number;
  rhythmClean: number;
  total: number;
  stops: number;
}

// ---------------------------------------------------------------------------
// Stages
// ---------------------------------------------------------------------------

const R = (thumb: string) => ({ hand: 'R' as const, thumb });
const L = (thumb: string) => ({ hand: 'L' as const, thumb });

export const READ_STAGES: ReadStage[] = [
  {
    id: 301, title: 'First Landmarks',
    blurb: 'Right hand in C position (thumb on middle C). Quarter and half notes only. Keep going, even after a slip!',
    clef: 'treble', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 60,
    positions: [R('C4')], keySigs: ['C'], texture: 'one-hand', previewSeconds: 20,
  },
  {
    id: 302, title: 'Bass Clef Reading',
    blurb: 'Left hand in C position below middle C (pinky on C3). Whole notes join the quarters and halves.',
    clef: 'bass', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 60,
    positions: [L('G3')], keySigs: ['C'], texture: 'one-hand', previewSeconds: 20,
  },
  {
    id: 303, title: 'New Hand Positions',
    blurb: 'The right hand moves to G position and F position. Quarter rests appear: count them, don\'t stop.',
    clef: 'treble', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 63,
    positions: [R('G4'), R('F4')], keySigs: ['C'], texture: 'one-hand', previewSeconds: 25,
  },
  {
    id: 304, title: 'Bass Clef in Three',
    blurb: 'Left hand in new spots, in 3/4 time. A dotted half note fills the whole bar: count 1-2-3.',
    clef: 'bass', bars: 4, timeSig: [3, 4], beatsPerBar: 3, bpm: 66,
    positions: [L('C4'), L('D3'), L('G3')], keySigs: ['C'], texture: 'one-hand', previewSeconds: 25,
  },
  {
    id: 305, title: 'Eighth-Note Pairs',
    blurb: 'Two eighth notes share one beat. Read them as a step or a skip, not as two separate notes.',
    clef: 'treble', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 56,
    positions: [R('C4'), R('G4')], keySigs: ['C'], texture: 'one-hand', previewSeconds: 25,
  },
  {
    id: 306, title: 'Hands Take Turns',
    blurb: 'The grand staff: right hand on top, left hand below. The hands take turns, never playing together.',
    clef: 'grand', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 60,
    positions: [R('C4'), L('G3')], keySigs: ['C'], texture: 'alternating', previewSeconds: 25,
  },
  {
    id: 307, title: 'Melody Over Bass',
    blurb: 'The right hand plays the tune while the left hand holds one long bass note per bar.',
    clef: 'grand', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 56,
    positions: [R('C4'), R('G4'), L('G3')], keySigs: ['C'], texture: 'melody+bass', previewSeconds: 30,
  },
  {
    id: 308, title: 'One Sharp, One Flat',
    blurb: 'G major has F♯ and F major has B♭. Check the key signature before you start: it applies to every bar.',
    clef: 'treble', bars: 4, timeSig: [4, 4], beatsPerBar: 4, bpm: 60,
    positions: [R('D4'), R('E4'), R('F4'), R('G4')], keySigs: ['G', 'F'], texture: 'one-hand', previewSeconds: 25,
  },
  {
    id: 309, title: 'Moving Hand Positions',
    blurb: 'Halfway through, the hand moves to a new position. Look ahead for the move during the long note.',
    clef: 'treble', bars: 6, timeSig: [4, 4], beatsPerBar: 4, bpm: 60,
    positions: [R('C4'), R('D4'), R('E4'), R('F4'), R('G4')], keySigs: ['C', 'G', 'F'], texture: 'one-hand', previewSeconds: 30,
  },
  {
    id: 310, title: 'Simple Accompaniment',
    blurb: 'A longer tune over a left hand that moves between root and fifth. Dotted rhythms and wider leaps appear.',
    clef: 'grand', bars: 8, timeSig: [4, 4], beatsPerBar: 4, bpm: 56,
    positions: [R('C4'), R('D4'), R('E4'), R('F4'), R('G4'), L('G3'), L('D3'), L('C3')],
    keySigs: ['C', 'G', 'F'], texture: 'melody+bass', previewSeconds: 30,
  },
];

export const readStageById = (id: number): ReadStage | undefined => READ_STAGES.find((s) => s.id === id);

// ---------------------------------------------------------------------------
// Rhythm cells (rhythm.ts approach)
// ---------------------------------------------------------------------------

/** Units per quarter beat (1 unit = sixteenth note). */
const U = 4;

type CellName = 'q' | 'h' | 'w' | 'dh' | 'qr' | 'ee' | 'dqe';
interface CellDef {
  parts: number[]; // units; negative = rest
  at: (p: number, bar: number) => boolean;
}
const onBeat = (p: number) => p % U === 0;
/** On a beat, not crossing the middle of a 4/4 bar. */
const halfBarAligned = (p: number, bar: number) => onBeat(p) && (bar !== 4 * U || p % (2 * U) === 0);
const CELLS: Record<CellName, CellDef> = {
  q: { parts: [4], at: onBeat },
  h: { parts: [8], at: halfBarAligned },
  w: { parts: [16], at: (p, bar) => p === 0 && bar === 16 },
  dh: { parts: [12], at: (p, bar) => p === 0 && bar === 12 },
  qr: { parts: [-4], at: onBeat },
  ee: { parts: [2, 2], at: onBeat },
  dqe: { parts: [6, 2], at: halfBarAligned },
};
const SIMPLE_CELLS = new Set<CellName>(['q', 'h', 'w', 'dh']);
const cellLen = (c: CellDef) => c.parts.reduce((a, x) => a + Math.abs(x), 0);

interface StageCfg {
  cells: [CellName, number][];
  /** Leaps of a 4th/5th inside the position. */
  leaps: boolean;
  /** One-hand passages move to a second position halfway. */
  change: boolean;
  /** melody+bass: one bass note per bar, or root then fifth in halves. */
  bass: 'whole' | 'halves';
  /** alternating: hands may swap every half bar (4/4). */
  halfBars: boolean;
}

const CFG: Record<number, StageCfg> = {
  301: { cells: [['q', 3], ['h', 2]], leaps: false, change: false, bass: 'whole', halfBars: false },
  302: { cells: [['q', 3], ['h', 2], ['w', 0.8]], leaps: false, change: false, bass: 'whole', halfBars: false },
  303: { cells: [['q', 3], ['h', 2], ['w', 0.6], ['qr', 0.8]], leaps: false, change: false, bass: 'whole', halfBars: false },
  304: { cells: [['q', 3], ['h', 2], ['dh', 1], ['qr', 0.6]], leaps: false, change: false, bass: 'whole', halfBars: false },
  305: { cells: [['q', 2], ['h', 1.2], ['ee', 2.2], ['qr', 0.5]], leaps: false, change: false, bass: 'whole', halfBars: false },
  306: { cells: [['q', 3], ['h', 2], ['w', 0.4], ['ee', 1]], leaps: false, change: false, bass: 'whole', halfBars: true },
  307: { cells: [['q', 3], ['h', 2], ['ee', 1], ['qr', 0.4]], leaps: false, change: false, bass: 'whole', halfBars: false },
  308: { cells: [['q', 2.5], ['h', 1.5], ['w', 0.4], ['ee', 1.5], ['qr', 0.5]], leaps: false, change: false, bass: 'whole', halfBars: false },
  309: { cells: [['q', 2], ['h', 1.2], ['ee', 1.5], ['dqe', 1.2], ['qr', 0.5]], leaps: true, change: true, bass: 'whole', halfBars: false },
  310: { cells: [['q', 2], ['h', 1.2], ['ee', 1.5], ['dqe', 1], ['qr', 0.4]], leaps: true, change: false, bass: 'halves', halfBars: false },
};

function cfgFor(stage: ReadStage): StageCfg {
  return CFG[stage.id] ?? { cells: [['q', 3], ['h', 2]], leaps: false, change: false, bass: 'whole', halfBars: false };
}

function pickW<T>(items: [T, number][], rng: () => number): T {
  const total = items.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [it, w] of items) {
    r -= w;
    if (r < 0) return it;
  }
  return items[items.length - 1][0];
}

interface URhythm { s: number; d: number }

/** Fill [from, to) of a bar of `bar` units with cells. Positions are relative to the bar start. */
function fillSpan(
  cfg: StageCfg, bar: number, from: number, to: number, rng: () => number,
  o: { simple: boolean; endLong: boolean },
): URhythm[] {
  const cells = cfg.cells.filter(([n]) => !o.simple || SIMPLE_CELLS.has(n));
  for (let attempt = 0; attempt < 80; attempt++) {
    const out: URhythm[] = [];
    let p = from;
    let ok = true;
    let lastRest = false;
    while (p < to) {
      const fits = cells.filter(([n]) => {
        const c = CELLS[n];
        const rest = c.parts[0] < 0;
        if (rest && (p === from || lastRest)) return false; // never open a span with a rest, no rest runs
        return p + cellLen(c) <= to && c.at(p, bar);
      });
      if (fits.length === 0) { ok = false; break; }
      const c = CELLS[pickW(fits, rng)];
      for (const x of c.parts) {
        if (x > 0) out.push({ s: p, d: x });
        p += Math.abs(x);
      }
      lastRest = c.parts[0] < 0;
    }
    if (!ok || out.length === 0) continue;
    const sounding = out.reduce((a, n) => a + n.d, 0);
    if (sounding * 2 < to - from) continue;
    if (o.endLong) {
      const last = out[out.length - 1];
      if (last.s + last.d !== to || last.d < 2 * U) continue;
    }
    return out;
  }
  // Fallback: quarters, ending with a half note if a long ending is needed.
  const out: URhythm[] = [];
  let p = from;
  if (o.endLong && to - from >= 2 * U) {
    for (; p < to - 2 * U; p += U) out.push({ s: p, d: U });
    out.push({ s: p, d: to - p });
  } else {
    for (; p < to; p += U) out.push({ s: p, d: Math.min(U, to - p) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Keys and positions
// ---------------------------------------------------------------------------

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const tonicPc = (key: string) => LETTER_PC[key[0]] ?? 0;
const pcOf = (m: number) => ((m % 12) + 12) % 12;
const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(pcOf(m));

/** Pitch classes of the stable notes (tonic, 3rd, 5th) of a major key. */
export function stablePcs(key: string): number[] {
  const t = tonicPc(key);
  return [t, (t + 4) % 12, (t + 7) % 12];
}

/** Pitch classes altered by the key signature (F♯ in G, B♭ in F…). */
function alteredPcs(key: string): number[] {
  const sig = KEY_SIGS[key] ?? {};
  return Object.entries(sig).map(([l, a]) => pcOf(LETTER_PC[l] + (a === '#' ? 1 : -1)));
}

type Position = ReadStage['positions'][number];

/** The five keys of a position in a key, low to high. */
function positionSpelled(pos: Position, key: string): Spelled[] {
  const idx = diatonicIndex(parse(pos.thumb));
  const low = pos.hand === 'R' ? idx : idx - 4;
  const sig = KEY_SIGS[key] ?? {};
  return [0, 1, 2, 3, 4].map((i) => {
    const s = fromDiatonic(low + i);
    return { ...s, acc: sig[s.letter] ?? '' };
  });
}
const positionMidis = (pos: Position, key: string) => positionSpelled(pos, key).map(toMidi);

function positionName(pos: Position, key: string): string {
  const sp = positionSpelled(pos, key);
  const lo = sp[0];
  const hi = sp[4];
  const hand = pos.hand === 'R' ? 'Right hand' : 'Left hand';
  return `${hand} ${label(lo)} position (${label(lo)}${lo.octave}–${label(hi)}${hi.octave})`;
}

/** Positions of one hand usable in a key: thumb on a white key, and the key's ♯/♭ inside if any. */
function positionsFor(stage: ReadStage, hand: Hand, key: string): Position[] {
  const all = stage.positions.filter((p) => p.hand === hand);
  const altered = alteredPcs(key);
  const ok = all.filter((p) => {
    const m = positionMidis(p, key);
    const thumb = hand === 'R' ? m[0] : m[4];
    if (isBlack(thumb)) return false;
    return altered.length === 0 || m.some((x) => altered.includes(pcOf(x)));
  });
  return ok.length ? ok : all;
}

/** Left-hand position with the pinky on the tonic (holds I, IV, V roots and fifths). */
function tonicPositionL(stage: ReadStage, key: string): Position {
  const t = tonicPc(key);
  const listed = stage.positions.filter((p) => p.hand === 'L' && pcOf(positionMidis(p, key)[0]) === t);
  if (listed.length) return listed[0];
  // Tonic between F2 and E3, thumb a fifth above.
  let low = 36 + t;
  while (low < 41) low += 12;
  const s = fromDiatonic(diatonicIndex({ letter: key[0] as Spelled['letter'], octave: Math.floor(low / 12) - 1 }) + 4);
  return { hand: 'L', thumb: `${s.letter}${s.octave}` };
}

// ---------------------------------------------------------------------------
// Melody
// ---------------------------------------------------------------------------

interface Slot {
  hand: Hand;
  s: number; // units from passage start
  d: number;
  voice: number;
  strong: boolean; // downbeat or long note
  final: boolean;
  bar: number;
}

interface Voice {
  hand: Hand;
  midis: number[];
  idx: number | null;
  lastMove: number;
  /** Voice of the same hand this one continues from (position change). */
  prev: number | null;
}

function chooseStart(v: Voice, stable: Set<number>, tonic: number, prevMidi: number | null, rng: () => number): number {
  const opts: [number, number][] = [];
  v.midis.forEach((m, i) => {
    if (!stable.has(pcOf(m))) return;
    let w = pcOf(m) === tonic ? 3 : 1;
    if (prevMidi !== null) w *= 1 / (1 + Math.abs(m - prevMidi) / 2) ** 2;
    opts.push([i, w]);
  });
  return opts.length ? pickW(opts, rng) : 0;
}

function chooseNext(v: Voice, cfg: StageCfg, rng: () => number, prefer: (i: number) => number, wantStable: Set<number> | null, tonic: number): number {
  const cur = v.idx ?? 0;
  const opts: [number, number][] = [];
  for (let i = 0; i < 5; i++) {
    const d = Math.abs(i - cur);
    let w = d === 0 ? (v.lastMove === 0 ? 0.15 : 0.7) : d === 1 ? 5 : d === 2 ? 2.5 : d === 3 ? (cfg.leaps ? 0.8 : 0) : cfg.leaps ? 0.35 : 0;
    // After a skip or leap, turn back by step.
    if (Math.abs(v.lastMove) >= 2 && d === 1 && Math.sign(i - cur) === -Math.sign(v.lastMove)) w *= 2.5;
    w *= prefer(i);
    if (wantStable) {
      const pc = pcOf(v.midis[i]);
      if (!wantStable.has(pc)) w = 0;
      else if (pc === tonic) w *= 2;
      if (d === 0) w *= 0.3;
    }
    if (w > 0) opts.push([i, w]);
  }
  if (opts.length === 0) {
    // Nearest stable (always within one key in a five-finger position).
    let best = cur;
    let bd = Infinity;
    v.midis.forEach((m, i) => {
      if (wantStable && !wantStable.has(pcOf(m))) return;
      const d = Math.abs(i - cur);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  return pickW(opts, rng);
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

type Chord = 0 | 3 | 4; // I, IV, V as scale-degree offsets (0-based)
const CHORD_ROOT_SEMI: Record<Chord, number> = { 0: 0, 3: 5, 4: 7 };
const chordPcs = (key: string, c: Chord) => {
  const r = (tonicPc(key) + CHORD_ROOT_SEMI[c]) % 12;
  return [r, (r + 4) % 12, (r + 7) % 12];
};

function progression(bars: number, rng: () => number): Chord[] {
  const out: Chord[] = [];
  for (let b = 0; b < bars; b++) {
    if (b === 0 || b === bars - 1) out.push(0);
    else if (b === bars - 2) out.push(4);
    else {
      const prev = out[b - 1];
      out.push(pickW<Chord>([[0, prev === 0 ? 0.5 : 2], [3, prev === 3 ? 0.3 : 2], [4, prev === 4 ? 0.3 : 1.5]], rng));
    }
  }
  return out;
}

function pickOne<T>(xs: T[], rng: () => number): T {
  return xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))];
}

interface Draft { notes: SongNote[]; label: string }

function draft(stage: ReadStage, key: string, rng: () => number): Draft {
  const cfg = cfgFor(stage);
  const bar = Math.max(1, Math.round(stage.beatsPerBar * U));
  const bars = Math.max(1, Math.floor(stage.bars));
  const stable = new Set(stablePcs(key));
  const tonic = tonicPc(key);
  const voices: Voice[] = [];
  const slots: Slot[] = [];
  const notes: SongNote[] = [];
  const labels: string[] = [];
  const addVoice = (pos: Position, prev: number | null) => {
    voices.push({ hand: pos.hand, midis: positionMidis(pos, key), idx: null, lastMove: 0, prev });
    return voices.length - 1;
  };
  const pushSpan = (b: number, from: number, to: number, hand: Hand, voice: number, o: { simple: boolean; endLong: boolean }) => {
    for (const r of fillSpan(cfg, bar, from, to, rng, o)) {
      slots.push({ hand, s: b * bar + r.s, d: r.d, voice, strong: r.s === 0 || r.d >= 2 * U, final: false, bar: b });
    }
  };
  let chords: Chord[] | null = null;

  if (stage.texture === 'one-hand') {
    const hand: Hand = stage.positions.some((p) => p.hand === 'R') ? 'R' : 'L';
    const cands = positionsFor(stage, hand, key);
    const first = pickOne(cands, rng);
    const v0 = addVoice(first, null);
    let switchBar = bars;
    let v1 = v0;
    const others = cands.filter((p) => p.thumb !== first.thumb);
    if (cfg.change && bars >= 2 && others.length) {
      switchBar = Math.floor(bars / 2);
      const second = pickOne(others, rng);
      v1 = addVoice(second, v0);
      labels.push(`${positionName(first, key)}, then ${positionName(second, key).replace(/^(Right|Left) hand /, '')}`);
    } else {
      labels.push(positionName(first, key));
    }
    for (let b = 0; b < bars; b++) {
      pushSpan(b, 0, bar, hand, b < switchBar ? v0 : v1, { simple: b === 0, endLong: b === bars - 1 || b === switchBar - 1 });
    }
  } else if (stage.texture === 'alternating') {
    const pr = pickOne(positionsFor(stage, 'R', key), rng);
    const pl = pickOne(positionsFor(stage, 'L', key), rng);
    const vr = addVoice(pr, null);
    const vl = addVoice(pl, null);
    labels.push(positionName(pr, key), positionName(pl, key));
    const half = cfg.halfBars && bar === 16 && rng() < 0.5;
    const segs = half ? bars * 2 : bars;
    const segLen = half ? bar / 2 : bar;
    for (let k = 0; k < segs; k++) {
      const b = Math.floor((k * segLen) / bar);
      const from = (k * segLen) % bar;
      const hand: Hand = k % 2 === 0 ? 'R' : 'L';
      pushSpan(b, from, from + segLen, hand, hand === 'R' ? vr : vl, { simple: b === 0, endLong: k === segs - 1 });
    }
  } else {
    const pr = pickOne(positionsFor(stage, 'R', key), rng);
    const pl = tonicPositionL(stage, key);
    const vr = addVoice(pr, null);
    const lh = positionMidis(pl, key);
    labels.push(positionName(pr, key), positionName(pl, key));
    chords = progression(bars, rng);
    for (let b = 0; b < bars; b++) pushSpan(b, 0, bar, 'R', vr, { simple: b === 0, endLong: b === bars - 1 });
    const bassMidi = (pc: number) => lh.find((m) => pcOf(m) === pc) ?? 48 + ((pc - 48 + 120) % 12);
    for (let b = 0; b < bars; b++) {
      const [root, , fifth] = chordPcs(key, chords[b]);
      const start = b * stage.beatsPerBar;
      if (cfg.bass === 'halves' && bar === 16 && b < bars - 1) {
        notes.push({ midi: bassMidi(root), time: start, dur: 2, hand: 'L' });
        notes.push({ midi: bassMidi(fifth), time: start + 2, dur: 2, hand: 'L' });
      } else {
        notes.push({ midi: bassMidi(root), time: start, dur: stage.beatsPerBar, hand: 'L' });
      }
    }
  }

  // Pitches, in time order.
  slots.sort((a, b) => a.s - b.s);
  if (slots.length) slots[slots.length - 1].final = true;
  const lastMidi: Partial<Record<Hand, number>> = {};
  for (const sl of slots) {
    const v = voices[sl.voice];
    const chord = chords ? new Set(chordPcs(key, chords[sl.bar])) : null;
    const prefer = (i: number) => (chord && sl.strong ? (chord.has(pcOf(v.midis[i])) ? 3 : 0.5) : 1);
    let i: number;
    if (v.idx === null) {
      const prevMidi = v.prev !== null ? lastMidi[v.hand] ?? null : null;
      i = sl.final ? chooseNext({ ...v, idx: 2 }, cfg, rng, prefer, stable, tonic) : chooseStart(v, stable, tonic, prevMidi, rng);
    } else {
      i = chooseNext(v, cfg, rng, prefer, sl.final ? stable : null, tonic);
    }
    v.lastMove = v.idx === null ? 0 : i - v.idx;
    v.idx = i;
    lastMidi[v.hand] = v.midis[i];
    notes.push({ midi: v.midis[i], time: sl.s / U, dur: sl.d / U, hand: sl.hand });
  }
  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  return { notes, label: labels.join(' · ') };
}

/**
 * A fresh passage for a stage. Deterministic for a seeded rng. song.id = `read:${stage.id}:${seed}`
 * where the seed is drawn from rng.
 */
export function generatePassage(stage: ReadStage, rng: () => number = Math.random): ReadPassage {
  const seed = Math.floor(rng() * 1e9);
  const keys = stage.keySigs.filter((k) => k in KEY_SIGS);
  const keyList = keys.length ? keys : ['C'];
  const makeSong = (notes: SongNote[]): Song => ({
    id: `read:${stage.id}:${seed}`,
    title: stage.title,
    composer: 'Sight-reading',
    bpm: stage.bpm,
    beatsPerBar: stage.beatsPerBar,
    timeSig: [stage.timeSig[0], stage.timeSig[1]],
    difficulty: 1,
    notes,
    source: 'built-in',
  });
  let fallback: { d: Draft; key: string } | null = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    const key = pickOne(keyList, rng);
    const d = draft(stage, key, rng);
    fallback ??= { d, key };
    const altered = alteredPcs(key);
    if (altered.length && !d.notes.some((n) => altered.includes(pcOf(n.midi)))) continue;
    const song = makeSong(d.notes);
    if (detectKey(song) !== key) continue;
    return { stage, song, keySig: key, positionLabel: d.label };
  }
  const f = fallback!;
  return { stage, song: makeSong(f.d.notes), keySig: f.key, positionLabel: f.d.label };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** Rhythm window: ±150 ms, or a quarter of a beat if larger (slow tempos). */
export const RHYTHM_WINDOW_MS = 150;
/** Two onsets closer than this count as one (bounce or a slightly split chord). */
export const DUPLICATE_MS = 60;

const valueName = (dur: number) =>
  dur >= 4 ? 'whole note' : dur >= 3 ? 'dotted half note' : dur >= 2 ? 'half note' : dur >= 1.5 ? 'dotted quarter note' : 'note';

function beatLabel(time: number, bpb: number): string {
  const inBar = time - Math.floor(time / bpb + 1e-9) * bpb;
  const n = Math.floor(inBar + 1e-9) + 1;
  const frac = inBar - (n - 1);
  return Math.abs(frac - 0.5) < 1e-6 ? `the & of beat ${n}` : `beat ${n}`;
}

interface ExpN { i: number; midi: number; time: number; dur: number; on: number; bar: number }
interface PlayN { midi: number; on: number; off: number | null; dup: boolean }

/**
 * Score one continuous read. played: every key press (ms, performance.now() clock); t0: time of
 * beat 0 (ms); msPerBeat: quarter-note length in ms. latencyMs is subtracted from played times.
 *
 * Matching: played notes are paired greedily with expected notes, cheapest first, where cost =
 * |time difference| + (a rhythm window if the pitch differs), within a "who played what" window of
 * max(2 × rhythm window, half a beat). Each expected and each played note is used at most once.
 * A matched note further than the rhythm window from its expected time is right (or wrong) for
 * pitch, but a late/early entry for rhythm.
 */
export function scorePassage(
  passage: ReadPassage, played: PlayedNote[], t0: number, msPerBeat: number, opts?: { latencyMs?: number },
): ReadResult {
  const song = passage.song;
  const bpb = song.beatsPerBar > 0 ? song.beatsPerBar : 4;
  const lat = opts?.latencyMs ?? 0;
  const rw = Math.max(RHYTHM_WINDOW_MS, msPerBeat / 4);
  const mw = Math.max(2 * rw, msPerBeat / 2);

  const exp: ExpN[] = [...song.notes]
    .sort((a, b) => a.time - b.time || a.midi - b.midi)
    .map((n, i) => ({ i, midi: n.midi, time: n.time, dur: n.dur, on: t0 + n.time * msPerBeat, bar: Math.floor(n.time / bpb + 1e-9) }));
  const endBeat = exp.reduce((a, n) => Math.max(a, n.time + n.dur), 0);
  const nBars = Math.max(passage.stage.bars, Math.ceil(endBeat / bpb - 1e-9), 1);
  const endMs = t0 + endBeat * msPerBeat;

  // Played notes: latency removed, outside the passage ignored, same-key bounces dropped.
  const raw = played
    .map((p) => ({ midi: p.midi, on: p.on - lat, off: p.off === null ? null : p.off - lat }))
    .filter((p) => Number.isFinite(p.on) && p.on >= t0 - mw && p.on <= endMs + msPerBeat)
    .sort((a, b) => a.on - b.on);
  const ps: PlayN[] = [];
  for (const p of raw) {
    const bounce = ps.find((q) => q.midi === p.midi && p.on - q.on <= DUPLICATE_MS);
    if (bounce) {
      if (bounce.off !== null) bounce.off = p.off === null ? null : Math.max(bounce.off, p.off);
      continue;
    }
    // A different key within DUPLICATE_MS of another onset is one rhythmic onset.
    const dup = ps.some((q) => p.on - q.on <= DUPLICATE_MS);
    ps.push({ ...p, dup });
  }

  // Greedy matching.
  const pairs: { e: number; p: number; cost: number }[] = [];
  exp.forEach((e, ei) => {
    ps.forEach((p, pi) => {
      const dist = Math.abs(p.on - e.on);
      if (dist <= mw) pairs.push({ e: ei, p: pi, cost: dist + (p.midi === e.midi ? 0 : rw) });
    });
  });
  pairs.sort((a, b) => a.cost - b.cost || a.e - b.e || a.p - b.p);
  const eMatch: (number | null)[] = exp.map(() => null);
  const pMatch: (number | null)[] = ps.map(() => null);
  for (const pr of pairs) {
    if (eMatch[pr.e] !== null || pMatch[pr.p] !== null) continue;
    eMatch[pr.e] = pr.p;
    pMatch[pr.p] = pr.e;
  }

  const bars: BarScore[] = Array.from({ length: nBars }, (_, bar) => ({ bar, pitchOk: true, rhythmOk: true, notes: 0, issues: [] }));
  const note = (b: number, issue: string, pitch: boolean, rhythm: boolean) => {
    const bs = bars[Math.min(nBars - 1, Math.max(0, b))];
    if (pitch) bs.pitchOk = false;
    if (rhythm) bs.rhythmOk = false;
    if (!bs.issues.includes(issue)) bs.issues.push(issue);
  };

  // Pitch: every expected note matched with the same key.
  exp.forEach((e, ei) => {
    bars[e.bar].notes++;
    const pi = eMatch[ei];
    if (pi === null) note(e.bar, `missed note on ${beatLabel(e.time, bpb)}`, true, false);
    else if (ps[pi].midi !== e.midi) note(e.bar, `wrong note on ${beatLabel(e.time, bpb)}`, true, false);
  });

  // Rhythm: each expected onset has a played onset within the window.
  const groups = new Map<number, number[]>();
  exp.forEach((e, ei) => {
    const g = groups.get(e.time);
    if (g) g.push(ei);
    else groups.set(e.time, [ei]);
  });
  for (const [time, members] of groups) {
    const e0 = exp[members[0]];
    const deltas = members.flatMap((ei) => (eMatch[ei] === null ? [] : [ps[eMatch[ei]!].on - exp[ei].on]));
    if (deltas.some((d) => Math.abs(d) <= rw)) continue;
    if (deltas.length === 0) note(e0.bar, `missed note on ${beatLabel(time, bpb)}`, false, true);
    else {
      const d = deltas.reduce((a, x) => (Math.abs(x) < Math.abs(a) ? x : a));
      note(e0.bar, `${d > 0 ? 'late' : 'early'} entry on ${beatLabel(time, bpb)}`, false, true);
    }
  }

  // Rhythm: long notes held long enough.
  exp.forEach((e, ei) => {
    const pi = eMatch[ei];
    if (e.dur < 1.5 || pi === null) return;
    const p = ps[pi];
    if (p.off !== null && p.off - p.on < (e.dur - 0.5) * msPerBeat) note(e.bar, `let go of the ${valueName(e.dur)} early`, false, true);
  });

  // Extra notes: wrong for pitch; also for rhythm unless they doubled another onset.
  ps.forEach((p, pi) => {
    if (pMatch[pi] !== null) return;
    const b = Math.floor((p.on - t0) / msPerBeat / bpb);
    note(b, 'extra note', true, !p.dup);
  });

  // Continuity: stretches of > 1.5 beats with expected notes and nothing played, then resuming.
  const onsets = [...new Set(exp.map((e) => e.on))].sort((a, b) => a - b);
  const playOn = ps.map((p) => p.on);
  let stops = 0;
  let prev = -Infinity;
  for (let k = 0; k <= playOn.length; k++) {
    const next = k < playOn.length ? playOn[k] : Infinity;
    const missed = onsets.filter((t) => t > prev + rw && t < next - rw);
    if (missed.length) {
      const first = missed[0];
      const tail = next === Infinity;
      if (tail || next - first > 1.5 * msPerBeat) {
        stops++;
        const b = Math.floor((first - t0) / msPerBeat / bpb + 1e-9);
        note(b, tail ? 'stopped before the end' : 'stopped here', false, true);
      }
    }
    prev = next;
  }

  const pitchClean = bars.filter((b) => b.pitchOk).length;
  const rhythmClean = bars.filter((b) => b.rhythmOk).length;
  const passed = qualifies({ pitchClean, rhythmClean, total: nBars, stops });
  const stopText = stops === 0 ? 'no stops' : stops === 1 ? '1 stop' : `${stops} stops`;
  const advice = passed
    ? 'a clean read, it counts toward moving up'
    : stops > 0
      ? 'keep the beat going through mistakes and keep this level'
      : 'keep this level';
  const summary = `${pitchClean}/${nBars} bars clean for pitch, ${rhythmClean}/${nBars} for rhythm, ${stopText}: ${advice}.`;
  return { bars, total: nBars, pitchClean, rhythmClean, stops, passed, summary };
}

// ---------------------------------------------------------------------------
// Advancement gate
// ---------------------------------------------------------------------------

/** Clean bars needed: 7 of 8, scaled to the bar count. */
export const cleanNeeded = (total: number) => Math.ceil((total * 7) / 8 - 1e-9);

function qualifies(p: Pick<GatePass, 'pitchClean' | 'rhythmClean' | 'total' | 'stops'>): boolean {
  if (!(p.total > 0)) return false;
  const need = cleanNeeded(p.total);
  return p.stops === 0 && p.pitchClean >= need && p.rhythmClean >= need;
}

const PASSES_NEEDED = 3;
const DAYS_NEEDED = 2;

export function gateStatus(passes: GatePass[]): { qualifying: number; days: number; ready: boolean; needed: string } {
  const good = passes.filter(qualifies);
  const qualifying = good.length;
  const days = new Set(good.map((p) => p.date.slice(0, 10))).size;
  const ready = qualifying >= PASSES_NEEDED && days >= DAYS_NEEDED;
  const plural = (n: number) => (n === 1 ? '1 more clean passage' : `${n} more clean passages`);
  const moreQ = Math.max(0, PASSES_NEEDED - qualifying);
  let needed: string;
  if (ready) needed = 'Ready to move up: raise one thing at a time (a new range, a faster tempo or another staff).';
  else if (qualifying === 0) needed = 'Play 3 fresh passages with at least 7 of every 8 bars clean and no stops, on at least 2 different days.';
  else if (moreQ > 0 && days >= DAYS_NEEDED) needed = `${plural(moreQ)} needed.`;
  else if (moreQ > 0) needed = `${plural(moreQ)} needed, at least one of them on another day.`;
  else needed = '1 more clean passage on a different day.';
  return { qualifying, days, ready, needed };
}
