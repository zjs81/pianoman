import type { Level, Staff } from './levels';
import { KEY_SIGS, diatonicIndex, fromDiatonic, parse, toMidi, type Acc, type Spelled } from './spelling';

export interface ExNote {
  spelled: Spelled;
  midi: number;
  staff: Staff;
  /** Accidental to print next to the note ('n' = natural sign), or null if none needed. */
  shownAcc: '#' | 'b' | 'n' | null;
}

export interface Step {
  notes: ExNote[]; // more than one = play together
}

export interface Exercise {
  level: Level;
  keySig: string;
  steps: Step[];
  beatsPerBar: number;
}

export type Rng = () => number;

/** Small seeded PRNG so exercises are reproducible in tests. */
export function mulberry32(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How much extra practice a note needs (>= 1). Fed from saved per-note stats. */
export type WeightFn = (midi: number) => number;

interface Candidate {
  spelled: Spelled;
  staff: Staff;
}

function defaultStaff(s: Spelled, clef: Level['clef']): Staff {
  if (clef === 'treble') return 'treble';
  if (clef === 'bass') return 'bass';
  return toMidi(s) >= 60 ? 'treble' : 'bass';
}

function candidate(entry: string, clef: Level['clef'], key: string): Candidate {
  const [name, forced] = entry.split('@');
  const s = parse(name);
  // In a key signature, apply its sharps/flats to plain letters.
  if (s.acc === '') s.acc = KEY_SIGS[key]?.[s.letter] ?? '';
  return { spelled: s, staff: (forced as Staff) ?? defaultStaff(s, clef) };
}

function pickWeighted<T>(items: T[], weight: (t: T) => number, rng: Rng): T {
  const ws = items.map(weight);
  const total = ws.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= ws[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function pickNext(pool: Candidate[], prev: Candidate[], level: Level, weight: WeightFn, rng: Rng): Candidate {
  const last = prev.at(-1);
  let options = pool.filter((c) => {
    if (!last) return true;
    // never the same note three times in a row
    if (prev.length >= 2 && prev.slice(-2).every((p) => toMidi(p.spelled) === toMidi(c.spelled) && p.staff === c.staff)) return false;
    if (level.maxLeap !== undefined && Math.abs(diatonicIndex(c.spelled) - diatonicIndex(last.spelled)) > level.maxLeap) return false;
    return true;
  });
  if (options.length === 0) options = pool;
  return pickWeighted(options, (c) => weight(toMidi(c.spelled)), rng);
}

/** Work out which accidentals need printing, given the key signature and accidentals earlier in the bar. */
export function applyAccidentals(steps: Step[], keySig: string, beatsPerBar: number) {
  const sig = KEY_SIGS[keySig] ?? {};
  let barState = new Map<string, Acc>(); // "staff:letter+octave" -> current accidental
  steps.forEach((step, i) => {
    if (i % beatsPerBar === 0) barState = new Map();
    for (const n of step.notes) {
      const k = `${n.staff}:${n.spelled.letter}${n.spelled.octave}`;
      const current = barState.has(k) ? barState.get(k)! : (sig[n.spelled.letter] ?? '');
      if (current === n.spelled.acc) n.shownAcc = null;
      else n.shownAcc = n.spelled.acc === '' ? 'n' : n.spelled.acc;
      barState.set(k, n.spelled.acc);
    }
  });
}

const toExNote = (c: Candidate): ExNote => ({ spelled: c.spelled, midi: toMidi(c.spelled), staff: c.staff, shownAcc: null });

export function generate(level: Level, weight: WeightFn = () => 1, rng: Rng = Math.random): Exercise {
  const keySig = level.kind === 'key' && level.keys ? level.keys[Math.floor(rng() * level.keys.length)] : 'C';
  const pool = level.pool.map((e) => candidate(e, level.clef, keySig));
  const steps: Step[] = [];
  const history: Candidate[] = [];

  for (let i = 0; i < level.length; i++) {
    if (level.kind === 'interval') {
      // root + a 2nd or 3rd above, both inside the pool range
      const top = Math.max(...pool.map((c) => diatonicIndex(c.spelled)));
      const roots = pool.filter((c) => diatonicIndex(c.spelled) <= top - 1);
      const root = pickNext(roots, history, level, weight, rng);
      const gap = diatonicIndex(root.spelled) + 2 <= top && rng() < 0.5 ? 2 : 1;
      const upper = fromDiatonic(diatonicIndex(root.spelled) + gap);
      history.push(root);
      steps.push({ notes: [toExNote(root), toExNote({ spelled: upper, staff: root.staff })] });
    } else if (level.kind === 'hands') {
      const lhPool = (level.poolLH ?? []).map((e) => ({ ...candidate(e, level.clef, keySig), staff: 'bass' as Staff }));
      const rh = pickNext(pool, history, level, weight, rng);
      const lh = pickWeighted(lhPool, (c) => weight(toMidi(c.spelled)), rng);
      history.push(rh);
      steps.push({ notes: [toExNote(lh), toExNote(rh)] });
    } else if (level.kind === 'octaves' && history.length && rng() < 0.65) {
      // same letter, different octave: you have to read where it sits
      const last = history[history.length - 1];
      const same = pool.filter((c) => c.spelled.letter === last.spelled.letter && c.spelled.octave !== last.spelled.octave);
      const c = same.length ? same[Math.floor(rng() * same.length)] : pickNext(pool, history, level, weight, rng);
      history.push(c);
      steps.push({ notes: [toExNote(c)] });
    } else {
      const c = pickNext(pool, history, level, weight, rng);
      history.push(c);
      steps.push({ notes: [toExNote(c)] });
    }
  }

  const ex: Exercise = { level, keySig, steps, beatsPerBar: 4 };
  applyAccidentals(ex.steps, keySig, ex.beatsPerBar);
  return ex;
}
