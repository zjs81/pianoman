export interface StepResult {
  step: number;
  firstTry: boolean;
  mistakes: number;
  ms: number;
  points: number;
}

export type Outcome =
  | { kind: 'ignored' }
  | { kind: 'partial'; note: number } // one correct note of a chord, waiting for the rest
  | { kind: 'hit'; result: StepResult; combo: number; done: boolean }
  | { kind: 'miss'; played: number; expected: number[]; octaveOff: number | null };

/** Combo multiplier: x1, then +0.5 every 10 notes in a row, up to x3. */
export const multiplier = (combo: number) => Math.min(3, 1 + Math.floor(combo / 10) * 0.5);

/**
 * Wait-mode judge: the music waits on each step until every note in it is held down.
 * Pure logic, no DOM or timers, so it's easy to test.
 */
export class WaitJudge {
  index = 0;
  combo = 0;
  bestCombo = 0;
  score = 0;
  results: StepResult[] = [];
  private stepStart: number;
  private mistakes = 0;

  /**
   * @param steps   MIDI notes to press together, one entry per step.
   * @param targetMs average time per step that earns the full speed bonus.
   */
  constructor(private steps: number[][], now: number, private targetMs = 2000) {
    this.stepStart = now;
  }

  get done() {
    return this.index >= this.steps.length;
  }

  /** Jump to a step (e.g. when practising a loop), keeping score and combo. */
  jumpTo(index: number, now: number) {
    this.index = Math.max(0, Math.min(index, this.steps.length));
    this.mistakes = 0;
    this.stepStart = now;
  }

  expected(): number[] {
    return this.done ? [] : this.steps[this.index];
  }

  /** Restart the reaction timer for the current step (e.g. after unpausing). */
  resetTimer(now: number) {
    this.stepStart = now;
  }

  noteOn(note: number, time: number, isHeld: (n: number) => boolean): Outcome {
    if (this.done) return { kind: 'ignored' };
    const expected = this.expected();

    if (!expected.includes(note)) {
      this.mistakes++;
      this.combo = 0;
      const sameLetter = expected.filter((e) => e % 12 === note % 12);
      const octaveOff = sameLetter.length ? Math.round((sameLetter[0] - note) / 12) : null;
      return { kind: 'miss', played: note, expected, octaveOff };
    }

    if (!expected.every((e) => e === note || isHeld(e))) return { kind: 'partial', note };

    const ms = Math.max(0, time - this.stepStart);
    const firstTry = this.mistakes === 0;
    this.combo = firstTry ? this.combo + 1 : 0;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const speedBonus = firstTry ? Math.round(50 * Math.min(1, Math.max(0, (this.targetMs - ms) / (this.targetMs - 400)))) : 0;
    const points = Math.round((firstTry ? 100 + speedBonus : 25) * multiplier(this.combo));
    this.score += points;
    const result: StepResult = { step: this.index, firstTry, mistakes: this.mistakes, ms, points };
    this.results.push(result);

    this.index++;
    this.mistakes = 0;
    this.stepStart = time;
    return { kind: 'hit', result, combo: this.combo, done: this.done };
  }
}

export interface Summary {
  accuracy: number; // 0..1, fraction of steps right first time
  avgMs: number;
  score: number;
  bestCombo: number;
  stars: 0 | 1 | 2 | 3;
}

export function summarize(j: WaitJudge, targetMs: number): Summary {
  const n = j.results.length || 1;
  const accuracy = j.results.filter((r) => r.firstTry).length / n;
  // ignore the first note's time (you may not have been ready yet)
  const timed = j.results.length > 1 ? j.results.slice(1) : j.results;
  const avgMs = timed.reduce((a, r) => a + Math.min(r.ms, 10000), 0) / (timed.length || 1);
  const stars: Summary['stars'] =
    accuracy >= 0.95 && avgMs <= targetMs ? 3 : accuracy >= 0.85 ? 2 : accuracy >= 0.6 ? 1 : 0;
  return { accuracy, avgMs, score: j.score, bestCombo: j.bestCombo, stars };
}
