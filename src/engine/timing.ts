/**
 * Play-in-time judging: compares played note times against expected times (ms, performance.now()).
 *
 * Pure logic: no DOM, no React, no audio.
 *
 * Matching: a played note (time minus latency) matches the nearest still-open expected note with
 * the same midi, or with midi null (any key), within the ok window. Ties in distance go to the
 * earlier expected note. Expected notes are kept sorted per midi; each lookup is a binary search
 * plus a short scan over already-decided neighbours. sweep() advances one pointer over all notes.
 */

export type Grade = 'perfect' | 'good' | 'ok' | 'miss';

/** time in ms (performance.now() clock); midi null = any key counts (rhythm tapping). */
export interface Expected { id: number; time: number; midi: number | null }

/** delta in ms, + = late, − = early; null for a miss. */
export interface Hit { id: number; delta: number | null; grade: Grade }

/** Windows in ms (defaults 45 / 90 / 150); latencyMs is subtracted from every played time. */
export interface TimingOptions { perfect?: number; good?: number; ok?: number; latencyMs?: number }

export type TimingOutcome =
  | { kind: 'hit'; hit: Hit; expected: Expected }
  | { kind: 'extra'; midi: number; time: number };

export interface TimingSummary {
  total: number;
  perfect: number;
  good: number;
  ok: number;
  miss: number;
  extra: number;
  /** 0..1: perfect 1, good 0.8, ok 0.5, miss 0, minus EXTRA_PENALTY per extra (floored at 0). */
  accuracy: number;
  /** Mean delta over hits in ms, + = late. */
  meanDelta: number;
  tendency: 'early' | 'late' | 'steady';
  stars: 0 | 1 | 2 | 3;
}

const POINTS: Record<Grade, number> = { perfect: 1, good: 0.8, ok: 0.5, miss: 0 };
/** Accuracy lost per extra (wrong or stray) note. */
export const EXTRA_PENALTY = 0.02;
const STEADY_MS = 25;

/** First index i in sorted indices with times[idx[i]] >= t. */
function lowerBound(idx: number[], times: number[], t: number): number {
  let lo = 0;
  let hi = idx.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[idx[mid]] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class TempoJudge {
  private readonly exp: Expected[];
  private readonly times: number[];
  /** Per expected note (sorted order): its result once decided. */
  private readonly res: (Hit | null)[];
  /** Sorted-order indices per midi; key 'any' for midi null. */
  private readonly groups = new Map<number | 'any', number[]>();
  private readonly perfectMs: number;
  private readonly goodMs: number;
  private readonly okMs: number;
  private readonly latency: number;
  private ptr = 0;
  private extras = 0;

  constructor(expected: Expected[], opts: TimingOptions = {}) {
    // Stable sort by time (ties keep input order).
    this.exp = expected
      .map((e, i) => ({ e, i }))
      .sort((a, b) => a.e.time - b.e.time || a.i - b.i)
      .map((x) => x.e);
    this.times = this.exp.map((e) => e.time);
    this.res = new Array(this.exp.length).fill(null);
    this.exp.forEach((e, i) => {
      const k = e.midi === null ? 'any' : e.midi;
      let g = this.groups.get(k);
      if (!g) this.groups.set(k, (g = []));
      g.push(i);
    });
    this.perfectMs = opts.perfect ?? 45;
    this.goodMs = opts.good ?? 90;
    this.okMs = opts.ok ?? 150;
    this.latency = opts.latencyMs ?? 0;
  }

  private grade(delta: number): Grade {
    const a = Math.abs(delta);
    if (a <= this.perfectMs) return 'perfect';
    if (a <= this.goodMs) return 'good';
    if (a <= this.okMs) return 'ok';
    return 'miss';
  }

  /** Nearest open index in a group within the ok window of t, or -1. Earlier wins ties. */
  private nearestIn(group: number[] | undefined, t: number): number {
    if (!group || group.length === 0) return -1;
    const pos = lowerBound(group, this.times, t);
    let before = -1;
    for (let i = pos - 1; i >= 0; i--) {
      const j = group[i];
      if (t - this.times[j] > this.okMs) break;
      if (this.res[j] === null) { before = j; break; }
    }
    let after = -1;
    for (let i = pos; i < group.length; i++) {
      const j = group[i];
      if (this.times[j] - t > this.okMs) break;
      if (this.res[j] === null) { after = j; break; }
    }
    if (before < 0) return after;
    if (after < 0) return before;
    return t - this.times[before] <= this.times[after] - t ? before : after;
  }

  noteOn(midi: number, time: number): TimingOutcome {
    const t = time - this.latency;
    const a = this.nearestIn(this.groups.get(midi), t);
    const b = this.nearestIn(this.groups.get('any'), t);
    let j: number;
    if (a < 0) j = b;
    else if (b < 0) j = a;
    else {
      const da = Math.abs(t - this.times[a]);
      const db = Math.abs(t - this.times[b]);
      j = da < db || (da === db && a <= b) ? a : b;
    }
    if (j < 0) {
      this.extras++;
      return { kind: 'extra', midi, time };
    }
    const e = this.exp[j];
    const delta = t - e.time;
    const hit: Hit = { id: e.id, delta, grade: this.grade(delta) };
    this.res[j] = hit;
    return { kind: 'hit', hit, expected: e };
  }

  /** Mark expected notes as missed once they're more than the ok window in the past. Returns the new misses. */
  sweep(now: number): Hit[] {
    const t = now - this.latency;
    const out: Hit[] = [];
    while (this.ptr < this.exp.length && t - this.times[this.ptr] > this.okMs) {
      if (this.res[this.ptr] === null) {
        const miss: Hit = { id: this.exp[this.ptr].id, delta: null, grade: 'miss' };
        this.res[this.ptr] = miss;
        out.push(miss);
      }
      this.ptr++;
    }
    return out;
  }

  /** The next expected notes that haven't been played or missed yet (for highlighting keys). */
  upcoming(now: number, horizonMs: number): Expected[] {
    const out: Expected[] = [];
    const end = now + horizonMs;
    for (let i = this.ptr; i < this.exp.length && this.times[i] <= end; i++) {
      if (this.res[i] === null) out.push(this.exp[i]);
    }
    return out;
  }

  /** Decided results (hits and misses), in expected-time order. */
  results(): Hit[] {
    const out: Hit[] = [];
    for (const r of this.res) if (r) out.push(r);
    return out;
  }

  /** Round summary. Expected notes not yet decided count as misses, so call it after the round. */
  summary(): TimingSummary {
    let perfect = 0, good = 0, ok = 0, miss = 0, sum = 0, hits = 0;
    for (const r of this.res) {
      const g = r ? r.grade : 'miss';
      if (g === 'perfect') perfect++;
      else if (g === 'good') good++;
      else if (g === 'ok') ok++;
      else miss++;
      if (r && r.delta !== null) { sum += r.delta; hits++; }
    }
    const total = this.exp.length;
    const raw = total > 0
      ? (perfect * POINTS.perfect + good * POINTS.good + ok * POINTS.ok) / total
      : 1;
    const accuracy = Math.min(1, Math.max(0, raw - EXTRA_PENALTY * this.extras));
    const meanDelta = hits > 0 ? sum / hits : 0;
    const tendency = Math.abs(meanDelta) < STEADY_MS ? 'steady' : meanDelta < 0 ? 'early' : 'late';
    const stars: 0 | 1 | 2 | 3 =
      accuracy >= 0.9 && miss === 0 ? 3 : accuracy >= 0.75 ? 2 : accuracy >= 0.5 ? 1 : 0;
    return { total, perfect, good, ok, miss, extra: this.extras, accuracy, meanDelta, tendency, stars };
  }
}

/**
 * Estimate input latency from taps along with metronome clicks (both ms, same clock).
 * Each tap is paired with the nearest click; offsets beyond 250 ms are dropped. Returns the
 * median offset (+ = taps late), or null with fewer than 4 usable taps.
 */
export function calibrateLatency(clicks: number[], taps: number[]): number | null {
  if (clicks.length === 0) return null;
  const c = [...clicks].sort((a, b) => a - b);
  const offs: number[] = [];
  for (const tap of taps) {
    let lo = 0, hi = c.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (c[mid] < tap) lo = mid + 1;
      else hi = mid;
    }
    let best = Infinity;
    if (lo < c.length) best = c[lo] - tap;
    if (lo > 0 && Math.abs(tap - c[lo - 1]) <= Math.abs(best)) best = c[lo - 1] - tap;
    const off = -best; // tap - click
    if (Math.abs(off) <= 250) offs.push(off);
  }
  if (offs.length < 4) return null;
  offs.sort((a, b) => a - b);
  const m = offs.length >> 1;
  return offs.length % 2 ? offs[m] : (offs[m - 1] + offs[m]) / 2;
}
