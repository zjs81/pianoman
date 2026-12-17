/**
 * Tempo ladder: practise at a controlled speed, then approach the target tempo in a small set
 * of systematically ordered steps (not random tempos). Pure logic, no timers or audio.
 *
 * After each full in-time run:
 *  - clean run (accuracy >= 0.9 and misses <= max(1, 5% of notes)) -> one step up
 *    (already at the top: stay, suggest a performance run)
 *  - weak run (accuracy < 0.7 or misses > 25% of notes) -> one step down (at the bottom: stay)
 *  - anything else -> same speed again
 */
export interface LadderResult {
  speed: number;
  moved: 'up' | 'down' | 'stay';
  message: string;
}

const pct = (s: number) => `${Math.round(s * 100)}%`;

export class TempoLadder {
  private readonly _steps: number[];
  private _index: number;

  constructor(steps: number[] = [0.6, 0.8, 1.0], start = 0) {
    const clean = steps.filter((s) => Number.isFinite(s) && s > 0);
    this._steps = clean.length ? [...clean] : [0.6, 0.8, 1.0];
    this._index = Math.max(0, Math.min(this._steps.length - 1, Math.floor(start) || 0));
  }

  get speed(): number {
    return this._steps[this._index];
  }

  get index(): number {
    return this._index;
  }

  get steps(): number[] {
    return [...this._steps];
  }

  /** After a full in-time run. */
  onRun(r: { accuracy: number; miss: number; total: number }): LadderResult {
    const total = Math.max(0, r.total);
    const isClean = r.accuracy >= 0.9 && r.miss <= Math.max(1, 0.05 * total);
    const isWeak = r.accuracy < 0.7 || r.miss > 0.25 * total;
    const top = this._index >= this._steps.length - 1;

    if (isClean) {
      if (top) return { speed: this.speed, moved: 'stay', message: 'At full speed: try a performance run' };
      this._index++;
      const message =
        this._index === this._steps.length - 1
          ? `Clean run! Now try it at full speed (${pct(this.speed)})`
          : `Clean run! Up to ${pct(this.speed)} speed`;
      return { speed: this.speed, moved: 'up', message };
    }
    if (isWeak) {
      if (this._index === 0) return { speed: this.speed, moved: 'stay', message: "Slower for now: let's get it clean" };
      this._index--;
      return { speed: this.speed, moved: 'down', message: "Slower for now: let's get it clean" };
    }
    return { speed: this.speed, moved: 'stay', message: 'Same speed again, nearly there' };
  }
}
