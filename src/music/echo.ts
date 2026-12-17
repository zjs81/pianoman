/**
 * Echo (ear-training) engine: listen to a short phrase, predict, imitate on the keys, compare.
 *
 * Pure logic: no DOM, no React, no audio.
 *
 * Phrases live inside one hand position (five white keys) or one octave scale, are 2–8 notes,
 * fit in at most 2 bars of 4/4 and end on the tonic or the 5th. Answers are scored by aligning
 * played pitches to expected pitches with an edit distance (one wrong/extra/missing note doesn't
 * wreck the rest), and rhythm is compared by inter-onset-interval ratios so the echo may be
 * played at any overall tempo.
 */

import { noteNameInKey, pitchNameInKey } from './pitch';

export interface EchoLevel {
  id: number; // 401…
  title: string;
  blurb: string;
  hand: 'L' | 'R';
  /** MIDI of the thumb's key: lowest key of the position for R, highest for L. */
  thumb: number;
  /** Pitches allowed: the 5 white keys of the position, or an octave scale from the thumb. */
  span: 'five' | 'octave';
  /** Min/max notes; adaptive length lives within this. */
  length: [number, number];
  /** even = all quarter notes; simple = quarters, halves, eighth pairs. */
  rhythm: 'even' | 'simple';
  /** true: the first note is shown/played as a reference before the phrase. */
  startKnown: boolean;
  bpm: number;
}

export const ECHO_LEVELS: EchoLevel[] = [
  {
    id: 401, title: 'First echoes', hand: 'R', thumb: 60, span: 'five', length: [2, 3],
    rhythm: 'even', startKnown: true, bpm: 72,
    blurb: 'Right hand on C–G. Hear two or three notes, then play them back.',
  },
  {
    id: 402, title: 'Little phrases', hand: 'R', thumb: 60, span: 'five', length: [3, 5],
    rhythm: 'even', startKnown: true, bpm: 80,
    blurb: 'Same five keys, longer phrases of three to five notes.',
  },
  {
    id: 403, title: 'Add some rhythm', hand: 'R', thumb: 60, span: 'five', length: [3, 5],
    rhythm: 'simple', startKnown: true, bpm: 80,
    blurb: 'Now the notes have different lengths: echo the pitches and the rhythm.',
  },
  {
    id: 404, title: 'Left hand echoes', hand: 'L', thumb: 55, span: 'five', length: [3, 5],
    rhythm: 'even', startKnown: true, bpm: 72,
    blurb: 'Left hand on C3–G3, pinky on C, thumb on G.',
  },
  {
    id: 405, title: 'G position', hand: 'R', thumb: 67, span: 'five', length: [3, 5],
    rhythm: 'even', startKnown: true, bpm: 80,
    blurb: 'Move the right hand up: thumb on G4, pinky on D5.',
  },
  {
    id: 406, title: 'The whole octave', hand: 'R', thumb: 60, span: 'octave', length: [3, 5],
    rhythm: 'even', startKnown: true, bpm: 80,
    blurb: 'Phrases can use any white key from middle C up to the next C.',
  },
  {
    id: 407, title: 'Find the start', hand: 'R', thumb: 60, span: 'five', length: [3, 5],
    rhythm: 'even', startKnown: false, bpm: 80,
    blurb: 'No starting note this time: find the first note by ear, then the rest.',
  },
  {
    id: 408, title: 'Long echoes', hand: 'R', thumb: 60, span: 'five', length: [6, 8],
    rhythm: 'simple', startKnown: true, bpm: 88,
    blurb: 'Six to eight notes with rhythm: two whole bars to remember.',
  },
];

/** Times and durations in beats. */
export interface EchoNote { midi: number; time: number; dur: number }
export interface EchoPhrase { level: EchoLevel; notes: EchoNote[]; bpm: number; startNote: number }

/** Phrases never last more than 2 bars of 4/4. */
export const MAX_BEATS = 8;
const MAJOR = [0, 2, 4, 5, 7, 9, 11, 12];
const FIVE = [0, 2, 4, 5, 7];

/** Tonic of the position: thumb for R, pinky (thumb − 5th or − octave) for L. */
export function echoTonic(level: EchoLevel): number {
  if (level.hand === 'R') return level.thumb;
  return level.thumb - (level.span === 'five' ? 7 : 12);
}

/** The pitches a level may use, ascending. */
export function echoPitches(level: EchoLevel): number[] {
  const t = echoTonic(level);
  return (level.span === 'five' ? FIVE : MAJOR).map((s) => t + s);
}

/** True if a note is a valid phrase ending: the tonic or the 5th (any octave). */
export function isEchoEnding(level: EchoLevel, midi: number): boolean {
  const d = (((midi - echoTonic(level)) % 12) + 12) % 12;
  return d === 0 || d === 7;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function pickWeighted<T>(items: T[], weights: number[], rng: () => number): T | null {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r < 0 && weights[i] > 0) return items[i];
  }
  for (let i = items.length - 1; i >= 0; i--) if (weights[i] > 0) return items[i];
  return null;
}

/** Weight of moving by `d` scale degrees. Leaps (more than a 3rd, |d| ≥ 3) only up to a 5th. */
function stepWeight(d: number, leapUsed: boolean): number {
  const a = Math.abs(d);
  if (a === 0) return 0.7;
  if (a === 1) return 5;
  if (a === 2) return 2;
  if (leapUsed) return 0;
  if (a === 3) return 0.5;
  if (a === 4) return 0.35;
  return 0;
}

/** Scale-degree indices into `pitches`, or null if this attempt painted itself into a corner. */
function tryMelody(n: number, pitches: number[], endings: Set<number>, rng: () => number): number[] | null {
  const idx = pitches.map((_, i) => i);
  // Start: favour the middle of the hand and the tonic/3rd/5th a little.
  const startW = idx.map((i) => (i === 0 || pitches[i] - pitches[0] === 4 || pitches[i] - pitches[0] === 7 ? 2 : 1));
  const first = pickWeighted(idx, startW, rng);
  if (first === null) return null;
  const seq = [first];
  let leapUsed = false;
  for (let k = 1; k < n; k++) {
    const prev = seq[k - 1];
    const tripled = k >= 2 && seq[k - 2] === prev;
    const last = k === n - 1;
    const w = idx.map((j) => {
      if (last && !endings.has(j)) return 0;
      if (j === prev && tripled) return 0;
      return stepWeight(j - prev, leapUsed);
    });
    const next = pickWeighted(idx, w, rng);
    if (next === null) return null;
    if (Math.abs(next - prev) >= 3) leapUsed = true;
    seq.push(next);
  }
  if (n === 1 && !endings.has(seq[0])) return null;
  return seq;
}

const minBeats = (notes: number) => Math.ceil(notes / 2);

/** Durations in beats for n notes; total ≤ MAX_BEATS, all onsets on the beat or eighth-pair offbeats. */
function makeRhythm(n: number, simple: boolean, rng: () => number): number[] {
  if (!simple || n > MAX_BEATS * 2) return new Array(n).fill(1);
  for (let attempt = 0; attempt < 40; attempt++) {
    const durs: number[] = [];
    let t = 0;
    let ok = true;
    let rem = n - 1;
    // Usually a long final note.
    const finalDur = minBeats(rem) + 2 <= MAX_BEATS && rng() < 0.65 ? 2 : 1;
    let budget = MAX_BEATS - finalDur;
    while (rem > 0) {
      const opts: Array<'q' | 'h' | 'e'> = [];
      const w: number[] = [];
      if (minBeats(rem - 1) <= budget - 1) { opts.push('q'); w.push(3); }
      if (minBeats(rem - 1) <= budget - 2 && t % 4 !== 3) { opts.push('h'); w.push(1.2); }
      if (rem >= 2 && minBeats(rem - 2) <= budget - 1) { opts.push('e'); w.push(1.5); }
      const o = pickWeighted(opts, w, rng);
      if (o === null) { ok = false; break; }
      if (o === 'q') { durs.push(1); t += 1; budget -= 1; rem -= 1; }
      else if (o === 'h') { durs.push(2); t += 2; budget -= 2; rem -= 1; }
      else { durs.push(0.5, 0.5); t += 1; budget -= 1; rem -= 2; }
    }
    if (!ok) continue;
    if (finalDur === 2 && t % 4 === 3) continue; // no half note across the bar line
    durs.push(finalDur);
    if (n >= 2 && durs.every((d) => d === 1)) continue; // make the rhythm level actually rhythmic
    return durs;
  }
  return new Array(n).fill(1);
}

/** Generate an echo phrase. Deterministic given rng. `length` is clamped to the level's range. */
export function generatePhrase(level: EchoLevel, length: number, rng: () => number = Math.random): EchoPhrase {
  const n = clamp(Math.round(length), Math.max(1, level.length[0]), Math.min(level.length[1], MAX_BEATS));
  const pitches = echoPitches(level);
  const endings = new Set(pitches.map((p, i) => (isEchoEnding(level, p) ? i : -1)).filter((i) => i >= 0));
  let degrees: number[] | null = null;
  for (let attempt = 0; attempt < 60 && !degrees; attempt++) degrees = tryMelody(n, pitches, endings, rng);
  if (!degrees) {
    // Fallback: step down to the tonic (index 0), staying in range.
    degrees = Array.from({ length: n }, (_, i) => Math.min(pitches.length - 1, n - 1 - i));
  }
  const durs = makeRhythm(n, level.rhythm === 'simple', rng);
  const notes: EchoNote[] = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    notes.push({ midi: pitches[degrees[i]], time: t, dur: durs[i] });
    t += durs[i];
  }
  return { level, notes, bpm: level.bpm, startNote: notes[0].midi };
}

/** Ode to Joy's opening E4 E4 F4 G4 in quarters, right hand in C position: the first-day echo. */
export const ODE_TO_JOY_ECHO: EchoPhrase = {
  level: ECHO_LEVELS[0],
  notes: [64, 64, 65, 67].map((midi, i) => ({ midi, time: i, dur: 1 })),
  bpm: ECHO_LEVELS[0].bpm,
  startNote: 64,
};

// ---------------------------------------------------------------------------------------------
// Scoring

/** time in ms. */
export interface PlayedOnset { midi: number; time: number }
export interface EchoNoteResult { expected: number; played: number | null; ok: boolean }
export interface EchoResult {
  pitchCorrect: number;
  pitchTotal: number;
  /** 0..1, tempo-independent comparison of inter-onset-interval ratios; 1 = same rhythm. */
  rhythmScore: number;
  /** The up/down/same pattern matches, even if exact pitches differ. */
  contourOk: boolean;
  perNote: EchoNoteResult[];
  passed: boolean;
  feedback: string;
}

/** Presses within this many ms of a cluster's first onset count as one (chords/fumbles). */
export const CHORD_MS = 40;
/** IOI ratio deviation (|log2|) that still counts as the same rhythm (~15%). */
const RHYTHM_TOL = 0.2;
/** |log2| deviation at which an IOI scores 0 (factor 2: a quarter played as a half). */
const RHYTHM_ZERO = 1;
export const RHYTHM_PASS = 0.8;

/** Sort by time and keep only the first onset of near-simultaneous presses. */
export function collapseChords(played: PlayedOnset[]): PlayedOnset[] {
  const sorted = played
    .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.midi))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.time - b.p.time || a.i - b.i)
    .map((x) => x.p);
  const out: PlayedOnset[] = [];
  let clusterStart = -Infinity;
  for (const p of sorted) {
    if (p.time - clusterStart < CHORD_MS) continue;
    out.push(p);
    clusterStart = p.time;
  }
  return out;
}

type Op =
  | { kind: 'match' | 'sub'; e: number; p: number }
  | { kind: 'del'; e: number }
  | { kind: 'ins'; p: number };

/** Levenshtein alignment of expected to played pitches; ties prefer diagonal moves. */
function align(exp: number[], got: number[]): Op[] {
  const n = exp.length;
  const m = got.length;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = d[i - 1][j - 1] + (exp[i - 1] === got[j - 1] ? 0 : 1);
      d[i][j] = Math.min(sub, d[i - 1][j] + 1, d[i][j - 1] + 1);
    }
  }
  const ops: Op[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (exp[i - 1] === got[j - 1] ? 0 : 1)) {
      ops.push({ kind: exp[i - 1] === got[j - 1] ? 'match' : 'sub', e: i - 1, p: j - 1 });
      i--; j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ kind: 'del', e: i - 1 });
      i--;
    } else {
      ops.push({ kind: 'ins', p: j - 1 });
      j--;
    }
  }
  return ops.reverse();
}

const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);

function ordinal(k: number, total: number): string {
  if (k === total - 1 && total > 2) return 'last';
  const n = k + 1;
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}

/** Name as a player would say it: letter only, unless the letters match and only the octave differs. */
function nm(midi: number, other?: number): string {
  if (other !== undefined && (midi - other) % 12 === 0 && midi !== other) return noteNameInKey(midi);
  return pitchNameInKey(midi);
}

interface RhythmCheck { score: number; worst: { e: number; longer: boolean } | null }

/**
 * Compare inter-onset intervals between consecutive aligned notes. The answer's tempo is the
 * median ms-per-beat over those intervals, so one odd note doesn't skew the rest. Each interval
 * scores 1 within ~15% of the expected ratio, falling to 0 at a factor of 2; the score is the mean.
 * The last note's length can't be heard from onsets alone, so it isn't judged.
 */
function rhythmCheck(phrase: EchoPhrase, pairs: Array<{ e: number; t: number }>): RhythmCheck {
  const notes = phrase.notes;
  if (pairs.length < 2) return { score: notes.length <= 1 && pairs.length === notes.length ? 1 : 0, worst: null };
  const ivs: Array<{ e: number; E: number; P: number }> = [];
  for (let k = 1; k < pairs.length; k++) {
    const E = notes[pairs[k].e].time - notes[pairs[k - 1].e].time;
    const P = Math.max(1, pairs[k].t - pairs[k - 1].t);
    if (E > 0) ivs.push({ e: pairs[k - 1].e, E, P });
  }
  if (!ivs.length) return { score: 0, worst: null };
  const rates = ivs.map((v) => v.P / v.E).sort((a, b) => a - b);
  const mid = rates.length >> 1;
  const msPerBeat = rates.length % 2 ? rates[mid] : (rates[mid - 1] + rates[mid]) / 2;
  let sum = 0;
  let worst: RhythmCheck['worst'] = null;
  let worstDev = RHYTHM_TOL;
  for (const v of ivs) {
    const dev = Math.log2(v.P / msPerBeat / v.E);
    const a = Math.abs(dev);
    sum += clamp(1 - (a - RHYTHM_TOL) / (RHYTHM_ZERO - RHYTHM_TOL), 0, 1);
    if (a > worstDev) { worstDev = a; worst = { e: v.e, longer: dev < 0 }; }
  }
  // Missing notes leave intervals unjudged: scale by how much of the phrase was compared.
  const possible = Math.max(1, notes.length - 1);
  const coverage = Math.min(1, ivs.length / possible);
  return { score: (sum / ivs.length) * coverage, worst };
}

/** Score an echo answer against the phrase. */
export function scoreEcho(phrase: EchoPhrase, played: PlayedOnset[]): EchoResult {
  const exp = phrase.notes.map((n) => n.midi);
  const got = collapseChords(played ?? []);
  const gotMidi = got.map((p) => p.midi);
  const ops = align(exp, gotMidi);

  const perNote: EchoNoteResult[] = exp.map((m) => ({ expected: m, played: null, ok: false }));
  const pairs: Array<{ e: number; t: number }> = [];
  let extras = 0;
  for (const op of ops) {
    if (op.kind === 'match' || op.kind === 'sub') {
      perNote[op.e] = { expected: exp[op.e], played: gotMidi[op.p], ok: op.kind === 'match' };
      pairs.push({ e: op.e, t: got[op.p].time });
    } else if (op.kind === 'ins') extras++;
  }
  const pitchCorrect = perNote.filter((r) => r.ok).length;
  const pitchTotal = exp.length;

  const contour = (xs: number[]) => xs.slice(1).map((x, i) => sign(x - xs[i]));
  const ce = contour(exp);
  const cg = contour(gotMidi);
  const contourOk = gotMidi.length === exp.length && exp.length > 0 && ce.every((s, i) => s === cg[i]);

  const rc = rhythmCheck(phrase, pairs);
  const rhythmScore = Math.round(rc.score * 1000) / 1000;
  const pitchesPerfect = pitchCorrect === pitchTotal && extras === 0;
  const rhythmMatters = phrase.level.rhythm !== 'even';
  const passed = pitchTotal > 0 && pitchesPerfect && (!rhythmMatters || rhythmScore >= RHYTHM_PASS);

  const feedback = makeFeedback();
  return { pitchCorrect, pitchTotal, rhythmScore, contourOk, perNote, passed, feedback };

  function makeFeedback(): string {
    const n = exp.length;
    if (got.length === 0) return "I didn't hear anything yet: listen again, then play it back.";
    if (passed) {
      if (rhythmMatters) return 'Perfect echo: every pitch and the rhythm too!';
      return got.length === 1 ? 'Perfect!' : 'Perfect echo, every note right!';
    }
    if (pitchesPerfect) {
      const w = rc.worst;
      if (!w) return 'Pitches perfect! The rhythm was a little different: listen to the note lengths again.';
      const which = ordinal(w.e, n);
      return w.longer
        ? `Pitches perfect! The rhythm was a little different: the ${which} note is long.`
        : `Pitches perfect! The rhythm was a little different: the ${which} note is short.`;
    }
    if (contourOk) {
      // Same shape from a different start (exactly or diatonically transposed).
      if (gotMidi[0] !== exp[0] && pitchCorrect === 0) {
        return `Right shape, but you started on ${nm(gotMidi[0], exp[0])}: the phrase starts on ${nm(exp[0], gotMidi[0])}.`;
      }
    }
    if (got.length * 2 < n && pitchCorrect < n / 2) {
      return `You played ${got.length} of ${n} notes: listen again and try the whole phrase.`;
    }
    const errors = ops.filter((o) => o.kind !== 'match').length;
    const more = errors > 1 ? ` (${errors - 1} more to fix)` : '';
    const first = ops.find((o) => o.kind !== 'match')!;
    if (first.kind === 'sub') {
      const lead = contourOk ? 'Right shape, but' : 'Close:';
      return `${lead} the ${ordinal(first.e, n)} note was ${nm(gotMidi[first.p], exp[first.e])}, not ${nm(exp[first.e], gotMidi[first.p])}${more}.`;
    }
    if (first.kind === 'del') {
      return `Close: you missed the ${ordinal(first.e, n)} note (${nm(exp[first.e])})${more}.`;
    }
    // Extra note: say where it came.
    const before = ops.slice(0, ops.indexOf(first)).filter((o) => o.kind === 'match' || o.kind === 'sub');
    const where = before.length
      ? `after the ${ordinal((before[before.length - 1] as { e: number }).e, n)} note`
      : 'before the first note';
    return `Close: there was an extra ${nm(gotMidi[first.p])} ${where}${more}.`;
  }
}

/**
 * Adaptive phrase length. `streak` = consecutive passes including this one.
 * +1 after every 2 passes in a row (≤ max), −1 after a fail (≥ min); result always within range.
 */
export function nextLength(level: EchoLevel, current: number, lastPassed: boolean, streak: number): number {
  const [lo, hi] = level.length;
  const cur = clamp(Math.round(current), lo, hi);
  if (!lastPassed) return Math.max(lo, cur - 1);
  if (streak >= 2 && streak % 2 === 0) return Math.min(hi, cur + 1);
  return cur;
}
