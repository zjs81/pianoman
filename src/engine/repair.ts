/**
 * Practice coaching: find where a piece breaks down, then repair that spot with the
 * "accelerated practice loop": isolate a 2-5 step fragment, get it clean a few times,
 * widen it by a note either side, then reconnect it to the whole phrase.
 *
 * Pure logic: no DOM, no React, no audio.
 */
import type { StepResult } from './judge';

/** One wait-for-me step plus the hands that play in it. */
export interface StepInfo {
  beat: number;
  measure: number;
  notes: number[];
  hands: ('L' | 'R')[];
}

export type HotspotKind = 'wrong-notes' | 'slow' | 'shift' | 'coordination';

export interface Hotspot {
  /** First step index of the fragment (inclusive). */
  from: number;
  /** Last step index of the fragment (inclusive). */
  to: number;
  /** Measure (0-based) of the trouble step. */
  measure: number;
  kind: HotspotKind;
  severity: number;
  label: string;
}

// ---------------------------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------------------------

/** Weight of the average number of wrong notes per run on a step. */
const W_MISTAKES = 3;
/** Weight of the slowness score. */
const W_SLOW = 1;
/** Weight of "failed in every run" (only counts when there is more than one run). */
const W_REPEAT = 2;
/** A step slower than this many times the player's median starts to count as slow. */
const SLOW_FROM = 1.5;
/** Slowness score cap, so one long pause can't outweigh real wrong notes. */
const SLOW_CAP = 3;
/** A jump bigger than this (semitones, within one hand) counts as a hand shift. */
const SHIFT_SEMITONES = 7;
const MIN_FRAGMENT = 2;
const MAX_FRAGMENT = 5;

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = (midi: number) => NAMES[((midi % 12) + 12) % 12];

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Representative pitch for a hand in a step. Steps only say which hands play, not which note
 * belongs to which hand, so: with both hands the left hand has the lowest note and the right
 * hand the highest; with one hand, the outer note on that hand's side.
 */
function handPitch(step: StepInfo, hand: 'L' | 'R'): number | null {
  if (!step.notes.length || !step.hands.includes(hand)) return null;
  return hand === 'L' ? Math.min(...step.notes) : Math.max(...step.notes);
}

/** Largest jump (semitones) any hand makes from step i-1 to step i, with the hand and target. */
function biggestJump(steps: StepInfo[], i: number): { size: number; hand: 'L' | 'R'; to: number; from: number } | null {
  if (i <= 0 || i >= steps.length) return null;
  let best: { size: number; hand: 'L' | 'R'; to: number; from: number } | null = null;
  for (const hand of ['R', 'L'] as const) {
    const a = handPitch(steps[i - 1], hand);
    const b = handPitch(steps[i], hand);
    if (a === null || b === null) continue;
    const size = Math.abs(b - a);
    if (!best || size > best.size) best = { size, hand, to: b, from: a };
  }
  return best;
}

const isTwoHand = (s: StepInfo | undefined) => !!s && s.hands.includes('L') && s.hands.includes('R');

interface StepStats {
  /** Runs that reached this step. */
  runs: number;
  /** Runs where the step was not right first time. */
  failedRuns: number;
  totalMistakes: number;
  avgMistakes: number;
  /** Median time of this step over the player's own median time per step. */
  slowRatio: number;
  slowScore: number;
  mistakeScore: number;
  severity: number;
}

function stepStats(steps: StepInfo[], runs: StepResult[][]): StepStats[] {
  const n = steps.length;
  const per = Array.from({ length: n }, () => ({ runs: 0, failed: 0, mistakes: 0, ms: [] as number[] }));
  const allMs: number[] = [];
  for (const run of runs) {
    run.forEach((r, k) => {
      if (r.step < 0 || r.step >= n) return;
      const p = per[r.step];
      p.runs++;
      if (!r.firstTry || r.mistakes > 0) p.failed++;
      p.mistakes += Math.max(0, r.mistakes);
      // The first step of a run includes getting ready, so its time doesn't count.
      if (k > 0) {
        p.ms.push(r.ms);
        allMs.push(r.ms);
      }
    });
  }
  const med = median(allMs);
  const multiRun = runs.filter((r) => r.length).length > 1;
  return per.map((p) => {
    const avgMistakes = p.runs ? p.mistakes / p.runs : 0;
    const slowRatio = med > 0 && p.ms.length ? median(p.ms) / med : 1;
    const slowScore = Math.min(SLOW_CAP, Math.max(0, slowRatio - SLOW_FROM));
    const repeat = multiRun && p.runs > 1 ? p.failed / p.runs : 0;
    const mistakeScore = W_MISTAKES * avgMistakes;
    const severity = mistakeScore + W_SLOW * slowScore + (p.failed ? W_REPEAT * repeat : 0);
    return {
      runs: p.runs,
      failedRuns: p.failed,
      totalMistakes: p.mistakes,
      avgMistakes,
      slowRatio,
      slowScore,
      mistakeScore,
      severity: Math.round(severity * 100) / 100,
    };
  });
}

/** Candidate fragments around trouble step i: one step before first, then starting at i. */
function fragmentsFor(i: number, n: number, stats: StepStats[]): [number, number][] {
  const build = (from: number): [number, number] => {
    let to = Math.max(i, from + MIN_FRAGMENT - 1);
    // Pull in trouble right after the step (it's usually the same problem), plus one step to land on.
    while (to + 1 < n && to - from + 1 < MAX_FRAGMENT && stats[to + 1].severity > 0 && to + 1 - i <= 2) to++;
    if (to === i && to + 1 < n) to++;
    to = Math.min(n - 1, to, from + MAX_FRAGMENT - 1);
    return [from, to];
  };
  const out: [number, number][] = [];
  if (i > 0) out.push(build(i - 1));
  out.push(build(i));
  return out.filter(([f, t]) => t - f + 1 >= Math.min(MIN_FRAGMENT, n));
}

function chordText(notes: number[]): string {
  if (!notes.length) return 'the rest';
  if (notes.length === 1) return `the ${noteName(notes[0])}`;
  return `the ${[...notes].sort((a, b) => a - b).map(noteName).join('-')} chord`;
}

function detailText(s: StepStats, kind: HotspotKind, totalRuns: number): string {
  const parts: string[] = [];
  if (s.totalMistakes > 0) parts.push(`wrong notes ${s.totalMistakes}×`);
  if (kind === 'slow' || (s.totalMistakes === 0 && s.slowScore > 0)) {
    parts.push(`slow: ${Math.round(s.slowRatio * 10) / 10}× your usual time`);
  }
  if (totalRuns > 1 && s.failedRuns > 1) parts.push(`in ${s.failedRuns} of ${s.runs} runs`);
  return parts.join(', ');
}

// ---------------------------------------------------------------------------------------------
// findHotspots
// ---------------------------------------------------------------------------------------------

/**
 * Find the worst spots in one or more practice runs.
 *
 * Each step gets a severity: 3 × average wrong notes per run, + slowness (how far the step's
 * median time exceeds 1.5× the player's own median step time, capped at 3), + 2 × the share of
 * runs it failed in (only with several runs, so a spot that breaks every time ranks higher).
 * Worst steps become 2-5 step fragments starting one step before the trouble, non-overlapping.
 */
export function findHotspots(steps: StepInfo[], runs: StepResult[][], opts: { max?: number } = {}): Hotspot[] {
  const max = opts.max ?? 3;
  const n = steps.length;
  if (!n || max <= 0) return [];
  const stats = stepStats(steps, runs);
  const totalRuns = runs.filter((r) => r.length).length;

  const order = stats
    .map((s, i) => ({ i, s }))
    .filter(({ s }) => s.severity > 0 && (s.totalMistakes > 0 || s.slowScore > 0))
    .sort((a, b) => b.s.severity - a.s.severity || a.i - b.i);

  const out: Hotspot[] = [];
  for (const { i, s } of order) {
    if (out.length >= max) break;
    const frag = fragmentsFor(i, n, stats).find(([f, t]) => out.every((h) => t < h.from || f > h.to));
    if (!frag) continue;
    const [from, to] = frag;

    const step = steps[i];
    const jump = biggestJump(steps, i);
    let troubleTotal = 0;
    let twoHandTrouble = 0;
    for (let k = from; k <= to; k++) {
      troubleTotal += stats[k].severity;
      if (isTwoHand(steps[k])) twoHandTrouble += stats[k].severity;
    }
    let kind: HotspotKind;
    if (jump && jump.size > SHIFT_SEMITONES) kind = 'shift';
    else if (isTwoHand(step) && troubleTotal > 0 && twoHandTrouble / troubleTotal >= 0.6) kind = 'coordination';
    else if (s.mistakeScore > 0 && s.mistakeScore >= s.slowScore * W_SLOW) kind = 'wrong-notes';
    else kind = 'slow';

    let what: string;
    if (kind === 'shift' && jump) {
      const up = jump.to > jump.from;
      what = `the jump ${up ? 'up' : 'down'} to the ${up ? 'high' : 'low'} ${noteName(jump.to)}${jump.hand === 'L' ? ' (left hand)' : ''}`;
    } else if (kind === 'coordination') {
      what = `hands together on ${chordText(step.notes)}`;
    } else if (kind === 'slow') {
      what = `finding ${chordText(step.notes)}`;
    } else {
      what = chordText(step.notes);
    }
    const label = `Bar ${step.measure + 1}: ${what} (${detailText(s, kind, totalRuns)})`;
    out.push({ from, to, measure: step.measure, kind, severity: s.severity, label });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// suggestHands
// ---------------------------------------------------------------------------------------------

export type HandsPlan = 'L' | 'R' | 'both' | 'simplified-both';

interface Rate {
  n: number;
  errors: number;
  rate: number;
}

/** Below this many judged steps, a rate isn't trusted. */
const MIN_SAMPLES = 3;
/** Error rate (share of steps not right first time) that counts as "struggling". */
const STRUGGLE = 0.2;

function rateOf(runs: StepResult[][] | undefined, keep: (step: number) => boolean = () => true): Rate {
  let n = 0;
  let errors = 0;
  for (const run of runs ?? []) {
    for (const r of run) {
      if (!keep(r.step)) continue;
      n++;
      if (!r.firstTry || r.mistakes > 0) errors++;
    }
  }
  return { n, errors, rate: n ? errors / n : 0 };
}

const known = (r: Rate) => r.n >= MIN_SAMPLES;
const handName = (h: 'L' | 'R') => (h === 'L' ? 'left hand' : 'right hand');

/**
 * Decide whether to practise one hand alone, hands together, or a simplified hands-together
 * version. A hand's error rate comes from its hands-alone runs when there are any, otherwise
 * from the one-hand steps of the hands-together runs.
 */
export function suggestHands(
  steps: StepInfo[],
  runsByHand: { L?: StepResult[][]; R?: StepResult[][]; both?: StepResult[][] },
): { advice: string; practise: HandsPlan } {
  const handsAt = (i: number) => steps[i]?.hands ?? [];
  const onlyHand = (h: 'L' | 'R') => (i: number) => {
    const hs = handsAt(i);
    return hs.length > 0 && hs.every((x) => x === h);
  };

  const fromAlone = { L: rateOf(runsByHand.L), R: rateOf(runsByHand.R) };
  const fromBoth = { L: rateOf(runsByHand.both, onlyHand('L')), R: rateOf(runsByHand.both, onlyHand('R')) };
  const hand = {
    L: known(fromAlone.L) ? fromAlone.L : fromBoth.L,
    R: known(fromAlone.R) ? fromAlone.R : fromBoth.R,
  };
  const twoHandSteps = rateOf(runsByHand.both, (i) => isTwoHand(steps[i]));
  const together = known(twoHandSteps) ? twoHandSteps : rateOf(runsByHand.both);

  // 1. One hand fails on its own: isolate it (the worse one, if both struggle).
  if (known(hand.L) && known(hand.R)) {
    const worse: 'L' | 'R' = hand.L.rate > hand.R.rate ? 'L' : 'R';
    const other: 'L' | 'R' = worse === 'L' ? 'R' : 'L';
    if (hand[worse].rate >= STRUGGLE) {
      if (hand[worse].rate >= 2 * hand[other].rate) {
        return {
          practise: worse,
          advice: `Most slips are in the ${handName(worse)}: practise it alone until it feels easy, then put the hands back together.`,
        };
      }
      return {
        practise: worse,
        advice: `Both hands are finding this tricky: start with the ${handName(worse)} alone, then the ${handName(other)}.`,
      };
    }
    // 2. Each hand is fine alone, but together it falls apart: simplify where the hands meet.
    if (known(together) && together.rate >= STRUGGLE) {
      return {
        practise: 'simplified-both',
        advice:
          'Each hand works on its own; the trouble is putting them together. Play hands together with just the bass notes in the left hand, and watch where the hands meet.',
      };
    }
    if (known(together)) {
      return { practise: 'both', advice: 'Both hands are working well together: keep playing hands together.' };
    }
  }

  // Only one hand measured, but it clearly struggles: that's still a line that fails on its own.
  for (const h of ['L', 'R'] as const) {
    if (known(hand[h]) && hand[h].rate >= 2 * STRUGGLE && !known(hand[h === 'L' ? 'R' : 'L'])) {
      return {
        practise: h,
        advice: `The ${handName(h)} is slipping a lot: practise it alone until it feels easy.`,
      };
    }
  }

  return {
    practise: 'both',
    advice: "Not enough to go on yet: play it hands together and I'll see where it gets tricky.",
  };
}

// ---------------------------------------------------------------------------------------------
// RepairCoach
// ---------------------------------------------------------------------------------------------

export type RepairPhase = 'isolate' | 'widen' | 'reconnect' | 'done';

export interface CoachState {
  phase: RepairPhase;
  from: number;
  to: number;
  cleanInARow: number;
  message: string;
}

const WIDEN_CLEAN = 2;
const WIDEN_FAILS_BACK = 2;
const RECONNECT_CLEAN = 2;

/**
 * Walks the player through repairing one hotspot:
 *  - isolate: the hotspot fragment, `cleanNeeded` (3) clean attempts in a row -> widen
 *  - widen: one extra step either side, 2 clean in a row -> reconnect; 2 fails in a row -> isolate
 *  - reconnect: the whole phrase, 2 clean in a row -> done; a fail only resets the count
 */
export class RepairCoach {
  private readonly cleanNeeded: number;
  private readonly frag: [number, number];
  private readonly wide: [number, number];
  private readonly phrase: [number, number];
  private s: CoachState;
  private failsInARow = 0;

  constructor(
    steps: StepInfo[],
    hotspot: Hotspot,
    opts: { cleanNeeded?: number; phraseFrom?: number; phraseTo?: number } = {},
  ) {
    const last = Math.max(0, steps.length - 1);
    const clamp = (i: number) => Math.max(0, Math.min(last, Math.round(i)));
    this.cleanNeeded = Math.max(1, Math.round(opts.cleanNeeded ?? 3));

    const f = clamp(Math.min(hotspot.from, hotspot.to));
    const t = clamp(Math.max(hotspot.from, hotspot.to));
    this.frag = [f, t];
    this.wide = [clamp(f - 1), clamp(t + 1)];

    // Default phrase: the whole bars the widened fragment touches.
    let pf: number;
    let pt: number;
    if (opts.phraseFrom !== undefined || opts.phraseTo !== undefined) {
      pf = clamp(opts.phraseFrom ?? this.wide[0]);
      pt = clamp(opts.phraseTo ?? this.wide[1]);
    } else if (steps.length) {
      const m0 = steps[this.wide[0]].measure;
      const m1 = steps[this.wide[1]].measure;
      pf = steps.findIndex((s) => s.measure >= m0);
      pt = last;
      while (pt > 0 && steps[pt].measure > m1) pt--;
    } else {
      pf = 0;
      pt = 0;
    }
    // The phrase always contains the widened fragment.
    this.phrase = [Math.min(pf, this.wide[0]), Math.max(pt, this.wide[1])];

    const len = t - f + 1;
    this.s = {
      phase: 'isolate',
      from: f,
      to: t,
      cleanInARow: 0,
      message: `Just these ${len} ${len === 1 ? 'note' : 'notes'}, slowly: get ${this.cleanNeeded} clean in a row.`,
    };
  }

  state(): CoachState {
    return { ...this.s };
  }

  /** Report one attempt at the current range: clean = no mistakes (first try on every step). Returns the new state. */
  onAttempt(clean: boolean): CoachState {
    const s = this.s;
    switch (s.phase) {
      case 'isolate':
        if (clean) {
          const c = s.cleanInARow + 1;
          if (c >= this.cleanNeeded) this.enter('widen', 'Now add the note before and after');
          else {
            const left = this.cleanNeeded - c;
            this.set(c, `${c} of ${this.cleanNeeded} clean: ${left === 1 ? 'one more!' : `${left} more to go`}`);
          }
        } else {
          this.set(0, 'Not quite: slow it right down and try the little bit again');
        }
        break;

      case 'widen':
        if (clean) {
          this.failsInARow = 0;
          const c = s.cleanInARow + 1;
          if (c >= WIDEN_CLEAN) this.enter('reconnect', 'Whole phrase now: keep the tricky spot steady');
          else this.set(c, `${c} of ${WIDEN_CLEAN} clean with the extra notes: once more!`);
        } else {
          this.failsInARow++;
          if (this.failsInARow >= WIDEN_FAILS_BACK) {
            this.enter('isolate', "Back to the small piece for a moment: let's make it easy again");
          } else {
            this.set(0, 'Nearly: same bit again, the new notes are the only change');
          }
        }
        break;

      case 'reconnect':
        if (clean) {
          const c = s.cleanInARow + 1;
          if (c >= RECONNECT_CLEAN) this.enter('done', 'Fixed! Check it again cold tomorrow, with no warm-up');
          else this.set(c, `${c} of ${RECONNECT_CLEAN} clean on the whole phrase: one more!`);
        } else {
          this.set(0, 'Keep going: whole phrase again, steady through the tricky spot');
        }
        break;

      case 'done':
        break;
    }
    return this.state();
  }

  private set(cleanInARow: number, message: string) {
    this.s = { ...this.s, cleanInARow, message };
  }

  private enter(phase: RepairPhase, message: string) {
    this.failsInARow = 0;
    const [from, to] =
      phase === 'isolate' ? this.frag : phase === 'widen' ? this.wide : phase === 'reconnect' ? this.phrase : [this.s.from, this.s.to];
    this.s = { phase, from, to, cleanInARow: 0, message };
  }
}
