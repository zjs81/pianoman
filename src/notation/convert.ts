/**
 * Song (timed notes) -> Score (bars of printable notes and rests), and Song -> practice steps.
 *
 * Pure logic: no DOM, no React. See score.ts for the output conventions.
 *
 * Internally all positions are integer "units" of a sixteenth note (0.25 beat), so bar
 * arithmetic is exact. The effective grid is therefore a multiple of 0.25 (at least 0.25):
 * finer grids could not be printed with the available note values (smallest is '16').
 */
import type { Song } from '../songs/types';
import type { Letter, Acc, Spelled } from '../music/spelling';
import type { NoteValue, PracticeStep, Score, ScoreEvent, ScoreMeasure, ScoreNote, StaffName } from './score';

const DEFAULT_GRID = 0.25;
/** Units per beat (1 unit = sixteenth note). */
const UPB = 4;

// ---------------------------------------------------------------------------
// Small public helpers
// ---------------------------------------------------------------------------

/** Round a beat to the nearest multiple of grid. */
export function quantize(beat: number, grid: number): number {
  if (!(grid > 0) || !Number.isFinite(beat)) return beat;
  return Math.round(beat / grid) * grid;
}

/** Printed time signature: song.timeSig, else n/4 for whole beatsPerBar, else (2n)/8. */
export function timeSigOf(song: Song): [number, number] {
  if (song.timeSig) return [song.timeSig[0], song.timeSig[1]];
  const b = song.beatsPerBar;
  if (Number.isInteger(b)) return [b, 4];
  if (Number.isInteger(b * 2)) return [b * 2, 8];
  if (Number.isInteger(b * 4)) return [b * 4, 16];
  return [Math.max(1, Math.round(b)), 4];
}

// ---------------------------------------------------------------------------
// Keys and spelling
// ---------------------------------------------------------------------------

const LETTER_SEMI: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTER_ORDER: Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

interface KeyInfo {
  name: string;
  tonic: number; // pitch class
  flat: boolean; // flat key (chromatic black keys spelled as flats)
  sig: Record<Letter, Acc>; // key-signature accidental per letter
  /** pitch class -> spelling (letter + acc), for all 12 pitch classes. */
  spell: { letter: Letter; acc: Acc }[];
}

const SHARP_ORDER: Letter[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: Letter[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
/** Allowed keys: name, tonic letter/acc, number of sharps (+) or flats (-). */
const KEY_DEFS: [string, number][] = [
  ['C', 0], ['G', 1], ['D', 2], ['A', 3], ['E', 4], ['B', 5], ['F#', 6],
  ['F', -1], ['Bb', -2], ['Eb', -3], ['Ab', -4], ['Db', -5], ['Gb', -6],
];
const PC_TO_KEY: Record<number, string> = {
  0: 'C', 7: 'G', 2: 'D', 9: 'A', 4: 'E', 11: 'B', 6: 'F#', 5: 'F', 10: 'Bb', 3: 'Eb', 8: 'Ab', 1: 'Db',
};

const accSemi = (a: Acc) => (a === '#' ? 1 : a === 'b' ? -1 : 0);
const isBlack = (pc: number) => [1, 3, 6, 8, 10].includes(pc);

function buildKey(name: string, count: number): KeyInfo {
  const sig: Record<Letter, Acc> = { C: '', D: '', E: '', F: '', G: '', A: '', B: '' };
  if (count > 0) for (const l of SHARP_ORDER.slice(0, count)) sig[l] = '#';
  if (count < 0) for (const l of FLAT_ORDER.slice(0, -count)) sig[l] = 'b';
  const tonicLetter = name[0] as Letter;
  const tonic = (LETTER_SEMI[tonicLetter] + accSemi(sig[tonicLetter]) + 12) % 12;
  const flat = count < 0;
  const spell: { letter: Letter; acc: Acc }[] = new Array(12);
  // Diatonic notes: the key's letters with the signature's accidentals.
  for (const l of LETTER_ORDER) {
    const pc = (LETTER_SEMI[l] + accSemi(sig[l]) + 12) % 12;
    spell[pc] = { letter: l, acc: sig[l] };
  }
  // Chromatic notes: white keys as naturals; black keys as sharps (sharp keys, C) or flats.
  // Nicety: in flat keys, the leading tone of the relative minor (tonic + 8) is a sharp.
  const leadingToneOfRelMinor = (tonic + 8) % 12;
  for (let pc = 0; pc < 12; pc++) {
    if (spell[pc]) continue;
    if (!isBlack(pc)) {
      const l = LETTER_ORDER.find((x) => LETTER_SEMI[x] === pc)!;
      spell[pc] = { letter: l, acc: '' };
    } else if (!flat || pc === leadingToneOfRelMinor) {
      const l = LETTER_ORDER.find((x) => LETTER_SEMI[x] === pc - 1)!;
      spell[pc] = { letter: l, acc: '#' };
    } else {
      const l = LETTER_ORDER.find((x) => LETTER_SEMI[x] === (pc + 1) % 12)!;
      spell[pc] = { letter: l, acc: 'b' };
    }
  }
  return { name, tonic, flat, sig, spell };
}

const KEYS: Record<string, KeyInfo> = Object.fromEntries(KEY_DEFS.map(([n, c]) => [n, buildKey(n, c)]));

function spellMidi(midi: number, key: KeyInfo): Spelled {
  const { letter, acc } = key.spell[((midi % 12) + 12) % 12];
  // Octave chosen so that toMidi(spelled) === midi (Cb/B# cross the octave line).
  const octave = Math.round((midi - LETTER_SEMI[letter] - accSemi(acc)) / 12) - 1;
  return { letter, acc, octave };
}

// Krumhansl-Kessler key profiles.
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MAJOR_SCALE = new Set([0, 2, 4, 5, 7, 9, 11]);
/** Out-of-key weight (fraction of all) a key may have beyond the best-fitting key's. */
const KEY_FIT_TOLERANCE = 0.05;

function pearson(x: number[], y: number[]): number {
  const n = x.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
  mx /= n; my /= n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx, b = y[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : -Infinity;
}

/**
 * Estimate the key signature (as a major key name) with the Krumhansl-Schmuckler algorithm on
 * duration-weighted pitch classes. A minor result is mapped to its relative major.
 */
export function detectKey(song: Song): string {
  const hist = new Array(12).fill(0);
  for (const n of song.notes) {
    const w = Math.min(Math.max(n.dur, 0.05), 4); // cap very long held notes
    hist[((n.midi % 12) + 12) % 12] += w;
  }
  if (hist.every((v) => v === 0)) return 'C';
  const total = hist.reduce((a, b) => a + b, 0);
  // Weight of notes outside each major scale: a key signature that needs many accidentals is a
  // poor choice even if the profile correlation likes it, so only keys close to the best fit compete.
  const outside = new Array(12).fill(0).map((_, t) =>
    hist.reduce((a, w, pc) => (MAJOR_SCALE.has((pc - t + 12) % 12) ? a : a + w), 0),
  );
  const minOutside = Math.min(...outside);
  let best = -Infinity;
  let bestMajorPc = 0;
  for (let t = 0; t < 12; t++) {
    const rotMaj = hist.map((_, i) => KK_MAJOR[(i - t + 12) % 12]);
    const rotMin = hist.map((_, i) => KK_MINOR[(i - t + 12) % 12]);
    const cMaj = pearson(hist, rotMaj);
    const cMin = pearson(hist, rotMin);
    const relMaj = (t + 3) % 12;
    // Ties go to major (checked first, strict comparison below).
    if (outside[t] <= minOutside + KEY_FIT_TOLERANCE * total && cMaj > best) { best = cMaj; bestMajorPc = t; }
    if (outside[relMaj] <= minOutside + KEY_FIT_TOLERANCE * total && cMin > best) { best = cMin; bestMajorPc = relMaj; }
  }
  return PC_TO_KEY[bestMajorPc];
}

// ---------------------------------------------------------------------------
// Quantization shared by songToScore and practiceSteps
// ---------------------------------------------------------------------------

interface QNote { midi: number; s: number; e: number; hand: 'L' | 'R' }

/** Effective grid in units (multiple of one sixteenth, at least one). */
function gridUnits(grid: number | undefined): number {
  const g = grid ?? DEFAULT_GRID;
  if (!(g > 0) || !Number.isFinite(g)) return 1;
  return Math.max(1, Math.round(g * UPB));
}

function qUnits(beat: number, gU: number): number {
  return Math.max(0, Math.round((beat * UPB) / gU) * gU);
}

function quantizeNotes(song: Song, gU: number): QNote[] {
  const out: QNote[] = [];
  for (const n of song.notes) {
    if (!Number.isFinite(n.time) || !Number.isFinite(n.midi)) continue;
    const s = qUnits(n.time, gU);
    let e = qUnits(n.time + (Number.isFinite(n.dur) ? Math.max(0, n.dur) : 0), gU);
    if (e <= s) e = s + gU;
    out.push({ midi: Math.round(n.midi), s, e, hand: n.hand === 'L' ? 'L' : 'R' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Duration splitting
// ---------------------------------------------------------------------------

/** Printable lengths in units, largest first, with their value/dot. */
const PRINTABLE: { u: number; value: NoteValue; dotted: boolean }[] = [
  { u: 24, value: 'w', dotted: true },
  { u: 16, value: 'w', dotted: false },
  { u: 12, value: 'h', dotted: true },
  { u: 8, value: 'h', dotted: false },
  { u: 6, value: 'q', dotted: true },
  { u: 4, value: 'q', dotted: false },
  { u: 3, value: '8', dotted: true },
  { u: 2, value: '8', dotted: false },
  { u: 1, value: '16', dotted: false },
];
const BY_UNITS = new Map(PRINTABLE.map((p) => [p.u, p]));

interface Meter {
  bar: number; // units per bar
  beat: number; // units per beat (dotted quarter in compound meters)
  compound: boolean;
  mid: number | null; // half-bar line that only notes starting on the downbeat may hide
}

function meterOf(bpbU: number, ts: [number, number]): Meter {
  const [num, den] = ts;
  const perDen = { 1: 16, 2: 8, 4: 4, 8: 2, 16: 1 }[den];
  let beat: number;
  let compound = false;
  if (perDen !== undefined && num * perDen === bpbU) {
    compound = num % 3 === 0 && (num > 3 || den >= 8);
    beat = compound ? 3 * perDen : perDen;
  } else {
    // Time signature inconsistent with beatsPerBar: fall back to something sane.
    beat = bpbU % 4 === 0 ? 4 : bpbU % 6 === 0 ? 6 : bpbU % 2 === 0 ? 2 : 1;
    compound = beat === 6;
  }
  const nBeats = bpbU / beat;
  const mid = Number.isInteger(nBeats) && nBeats % 2 === 0 ? bpbU / 2 : null;
  return { bar: bpbU, beat, compound, mid };
}

/** Split [off, off+len) inside one bar into printable lengths (units). */
function splitInBar(off: number, len: number, m: Meter): number[] {
  const out: number[] = [];
  let p = off;
  let rem = len;
  while (rem > 0) {
    let chosen = 1;
    for (const { u } of PRINTABLE) {
      if (u > rem) continue;
      if (!m.compound && u === m.beat && m.beat % 2 === 0 && p % (m.beat / 2) === 0 && p % m.beat !== 0) {
        // Syncopation (8 q 8): an off-beat beat-long note is fine if it stays in its half bar.
        if (m.mid !== null && p < m.mid && p + u > m.mid) continue;
      } else if (u < m.beat) {
        // Sub-beat values must not cross a beat line.
        if (Math.floor(p / m.beat) !== Math.floor((p + u - 1) / m.beat)) continue;
      } else {
        if (p % m.beat !== 0) continue;
        if (m.compound && u % m.beat !== 0) continue;
        if (m.mid !== null && p !== 0 && p < m.mid && p + u > m.mid) continue;
      }
      chosen = u;
      break;
    }
    out.push(chosen);
    p += chosen;
    rem -= chosen;
  }
  return out;
}

// ---------------------------------------------------------------------------
// songToScore
// ---------------------------------------------------------------------------

interface Seg { s: number; e: number; midis: number[] | null }

/** One voice per staff: chords by onset, each lasting to the next onset or its longest note. */
function staffSegments(notes: QNote[], total: number): Seg[] {
  const byOnset = new Map<number, Map<number, number>>();
  for (const n of notes) {
    let c = byOnset.get(n.s);
    if (!c) byOnset.set(n.s, (c = new Map()));
    c.set(n.midi, Math.max(c.get(n.midi) ?? 0, n.e));
  }
  const onsets = [...byOnset.keys()].sort((a, b) => a - b);
  const segs: Seg[] = [];
  let pos = 0;
  for (let i = 0; i < onsets.length; i++) {
    const s = onsets[i];
    const chord = byOnset.get(s)!;
    let maxEnd = 0;
    for (const e of chord.values()) maxEnd = Math.max(maxEnd, e);
    const e = Math.min(i + 1 < onsets.length ? onsets[i + 1] : Infinity, maxEnd, total);
    if (e <= s) continue;
    if (s > pos) segs.push({ s: pos, e: s, midis: null });
    segs.push({ s, e, midis: [...chord.keys()].sort((a, b) => a - b) });
    pos = e;
  }
  if (pos < total) segs.push({ s: pos, e: total, midis: null });
  return segs;
}

function makeEvent(startU: number, u: number, rest: boolean, wholeBarRest: boolean, bpb: number): ScoreEvent {
  if (wholeBarRest) return { beat: startU / UPB, beats: bpb, value: 'w', dotted: false, rest: true, notes: [] };
  const p = BY_UNITS.get(u)!;
  return { beat: startU / UPB, beats: u / UPB, value: p.value, dotted: p.dotted, rest, notes: [] };
}

export function songToScore(song: Song, opts?: { grid?: number }): Score {
  const bpb = song.beatsPerBar > 0 ? song.beatsPerBar : 4;
  const bpbU = Math.max(1, Math.round(bpb * UPB));
  const timeSig = timeSigOf(song);
  const keySig = detectKey(song);
  const key = KEYS[keySig];
  const meter = meterOf(bpbU, timeSig);
  const gU = gridUnits(opts?.grid);
  const qn = quantizeNotes(song, gU);

  let endU = 0;
  for (const n of qn) endU = Math.max(endU, n.e);
  const nMeasures = Math.max(1, Math.ceil(endU / bpbU));
  const totalU = nMeasures * bpbU;

  const measures: ScoreMeasure[] = [];
  for (let i = 0; i < nMeasures; i++) measures.push({ index: i, startBeat: i * bpb, treble: [], bass: [] });

  const spellCache = new Map<number, Spelled>();
  const spell = (midi: number) => {
    let s = spellCache.get(midi);
    if (!s) spellCache.set(midi, (s = spellMidi(midi, key)));
    return s;
  };

  const staves: [StaffName, 'L' | 'R'][] = [['treble', 'R'], ['bass', 'L']];
  for (const [staff, hand] of staves) {
    const segs = staffSegments(qn.filter((n) => n.hand === hand), totalU);

    // Durations and ties.
    for (const seg of segs) {
      const pieces: ScoreEvent[] = [];
      let pos = seg.s;
      while (pos < seg.e) {
        const bar = Math.floor(pos / bpbU);
        const barStart = bar * bpbU;
        const pieceEnd = Math.min(seg.e, barStart + bpbU);
        const target = measures[bar][staff];
        if (!seg.midis && pos === barStart && pieceEnd === barStart + bpbU) {
          target.push(makeEvent(pos, bpbU, true, true, bpb));
        } else {
          for (const u of splitInBar(pos - barStart, pieceEnd - pos, meter)) {
            const ev = makeEvent(pos, u, !seg.midis, false, bpb);
            if (seg.midis) pieces.push(ev);
            target.push(ev);
            pos += u;
          }
        }
        pos = pieceEnd;
      }
      if (seg.midis) {
        pieces.forEach((ev, i) => {
          const last = i === pieces.length - 1;
          ev.notes = seg.midis!.map(
            (midi): ScoreNote => ({ midi, spelled: spell(midi), shownAcc: null, tieToNext: !last }),
          );
        });
      }
    }

    // Accidentals: per bar, starting from the key signature.
    let tiedIn = new Set<number>();
    for (const m of measures) {
      const state = new Map<string, Acc>();
      for (const ev of m[staff]) {
        const nextTied = new Set<number>();
        for (const n of ev.notes) {
          const k = `${n.spelled.letter}${n.spelled.octave}`;
          const inEffect = state.has(k) ? state.get(k)! : key.sig[n.spelled.letter];
          if (!tiedIn.has(n.midi) && n.spelled.acc !== inEffect) {
            n.shownAcc = n.spelled.acc === '' ? 'n' : n.spelled.acc;
          }
          state.set(k, n.spelled.acc);
          if (n.tieToNext) nextTied.add(n.midi);
        }
        tiedIn = nextTied;
      }
    }
  }

  return { keySig, timeSig, beatsPerBar: bpb, measures };
}

// ---------------------------------------------------------------------------
// practiceSteps
// ---------------------------------------------------------------------------

export function practiceSteps(
  song: Song,
  hands: { L: boolean; R: boolean },
  opts?: { grid?: number },
): PracticeStep[] {
  if (!hands.L && !hands.R) return [];
  const bpb = song.beatsPerBar > 0 ? song.beatsPerBar : 4;
  const bpbU = Math.max(1, Math.round(bpb * UPB));
  const gU = gridUnits(opts?.grid);
  const byOnset = new Map<number, Set<number>>();
  for (const n of quantizeNotes(song, gU)) {
    if (!hands[n.hand]) continue;
    let set = byOnset.get(n.s);
    if (!set) byOnset.set(n.s, (set = new Set()));
    set.add(n.midi);
  }
  return [...byOnset.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([s, set]) => ({
      beat: s / UPB,
      notes: [...set].sort((a, b) => a - b),
      measure: Math.floor(s / bpbU),
    }));
}
