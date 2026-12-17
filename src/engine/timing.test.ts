import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../music/generator';
import { TempoJudge, calibrateLatency, type Expected } from './timing';

const ex = (pairs: [number, number | null][]): Expected[] => pairs.map(([time, midi], id) => ({ id, time, midi }));

describe('TempoJudge grading', () => {
  it('grades at the window boundaries (inclusive)', () => {
    const cases: [number, string][] = [
      [0, 'perfect'], [45, 'perfect'], [-45, 'perfect'], [46, 'good'], [90, 'good'], [-90, 'good'],
      [91, 'ok'], [150, 'ok'], [-150, 'ok'],
    ];
    for (const [d, g] of cases) {
      const j = new TempoJudge(ex([[1000, 60]]));
      const o = j.noteOn(60, 1000 + d);
      expect(o.kind, `delta ${d}`).toBe('hit');
      if (o.kind === 'hit') expect(o.hit.grade, `delta ${d}`).toBe(g);
    }
    expect(new TempoJudge(ex([[1000, 60]])).noteOn(60, 1151).kind).toBe('extra');
    expect(new TempoJudge(ex([[1000, 60]])).noteOn(60, 849).kind).toBe('extra');
  });

  it('respects custom windows', () => {
    const j = new TempoJudge(ex([[1000, 60]]), { perfect: 10, good: 20, ok: 30 });
    const o = j.noteOn(60, 1025);
    expect(o.kind === 'hit' && o.hit.grade).toBe('ok');
  });

  it('signs deltas: + late, − early', () => {
    const j = new TempoJudge(ex([[1000, 60], [2000, 60]]));
    const a = j.noteOn(60, 1030);
    const b = j.noteOn(60, 1960);
    expect(a.kind === 'hit' && a.hit.delta).toBe(30);
    expect(b.kind === 'hit' && b.hit.delta).toBe(-40);
  });

  it('subtracts latency from played times', () => {
    const j = new TempoJudge(ex([[1000, 60]]), { latencyMs: 100 });
    const o = j.noteOn(60, 1110);
    expect(o.kind === 'hit' && o.hit).toMatchObject({ delta: 10, grade: 'perfect' });
    // Sweep also accounts for latency: at now = 1000 + 150 + 100 the note is still open.
    const k = new TempoJudge(ex([[1000, 60]]), { latencyMs: 100 });
    expect(k.sweep(1250)).toEqual([]);
    expect(k.sweep(1251)).toHaveLength(1);
  });

  it('a wrong key is an extra', () => {
    const j = new TempoJudge(ex([[1000, 60]]));
    expect(j.noteOn(61, 1000)).toEqual({ kind: 'extra', midi: 61, time: 1000 });
    expect(j.noteOn(60, 1000).kind).toBe('hit');
    expect(j.summary().extra).toBe(1);
  });
});

describe('TempoJudge matching', () => {
  it('sweeps misses and never matches an expected note twice', () => {
    const j = new TempoJudge(ex([[1000, 60], [1100, 60], [2000, 60]]));
    expect(j.noteOn(60, 1040).kind).toBe('hit'); // nearest is 1000
    const second = j.noteOn(60, 1040); // 1000 taken -> 1100
    expect(second.kind === 'hit' && second.expected.time).toBe(1100);
    expect(j.noteOn(60, 1040).kind).toBe('extra'); // both taken
    expect(j.sweep(2000)).toEqual([]);
    const misses = j.sweep(2151);
    expect(misses).toEqual([{ id: 2, delta: null, grade: 'miss' }]);
    expect(j.sweep(5000)).toEqual([]);
    expect(j.noteOn(60, 2100).kind).toBe('extra'); // already missed
    expect(j.results().map((r) => r.grade)).toEqual(['perfect', 'good', 'miss']);
  });

  it('picks the nearer of two open notes in the window', () => {
    const j = new TempoJudge(ex([[1000, 60], [1200, 60]]));
    const o = j.noteOn(60, 1120);
    expect(o.kind === 'hit' && o.expected.id).toBe(1);
  });

  it('matches chord notes individually', () => {
    const j = new TempoJudge(ex([[1000, 60], [1000, 64], [1000, 67]]));
    const ids = [j.noteOn(64, 1010), j.noteOn(60, 990), j.noteOn(67, 1005)].map((o) => (o.kind === 'hit' ? o.hit.id : -1));
    expect(ids).toEqual([1, 0, 2]);
    expect(j.noteOn(60, 1000).kind).toBe('extra');
    expect(j.summary()).toMatchObject({ perfect: 3, miss: 0, extra: 1 });
  });

  it('any key counts for null-midi expected notes', () => {
    const j = new TempoJudge(ex([[1000, null], [1500, null], [2000, null]]));
    expect(j.noteOn(30, 1000).kind).toBe('hit');
    expect(j.noteOn(100, 1520).kind).toBe('hit');
    expect(j.noteOn(60, 1700).kind).toBe('extra');
    expect(j.noteOn(61, 1960).kind).toBe('hit');
    expect(j.summary().perfect).toBe(3);
  });

  it('upcoming lists open notes within the horizon', () => {
    const j = new TempoJudge(ex([[1000, 60], [1000, 64], [1500, 62], [3000, 65]]));
    expect(j.upcoming(900, 700).map((e) => e.id)).toEqual([0, 1, 2]);
    j.noteOn(60, 1000);
    expect(j.upcoming(900, 700).map((e) => e.id)).toEqual([1, 2]);
    j.sweep(1200);
    expect(j.upcoming(1200, 500).map((e) => e.id)).toEqual([2]);
    expect(j.upcoming(1200, 2000).map((e) => e.id)).toEqual([2, 3]);
  });

  it('sorts unsorted input', () => {
    const j = new TempoJudge([{ id: 7, time: 2000, midi: 60 }, { id: 3, time: 1000, midi: 60 }]);
    const o = j.noteOn(60, 1000);
    expect(o.kind === 'hit' && o.hit.id).toBe(3);
  });
});

describe('TempoJudge summary', () => {
  it('perfect run: 3 stars, steady', () => {
    const j = new TempoJudge(ex([[1000, 60], [2000, 60], [3000, 60], [4000, 60]]));
    for (const t of [1000, 2010, 2990, 4005]) j.noteOn(60, t);
    expect(j.summary()).toMatchObject({ total: 4, perfect: 4, miss: 0, accuracy: 1, tendency: 'steady', stars: 3 });
  });

  it('late tendency and 2 stars with a miss', () => {
    const j = new TempoJudge(ex(Array.from({ length: 10 }, (_, i) => [i * 1000, 60] as [number, number])));
    for (let i = 0; i < 9; i++) j.noteOn(60, i * 1000 + 40);
    j.sweep(20000);
    const s = j.summary();
    expect(s).toMatchObject({ perfect: 9, miss: 1, tendency: 'late', stars: 2 });
    expect(s.accuracy).toBeCloseTo(0.9);
    expect(s.meanDelta).toBeCloseTo(40);
  });

  it('early tendency, extras penalise, stars drop', () => {
    const j = new TempoJudge(ex(Array.from({ length: 4 }, (_, i) => [i * 1000, 60] as [number, number])));
    for (let i = 0; i < 4; i++) j.noteOn(60, i * 1000 - 120); // all ok, early
    const s = j.summary();
    expect(s).toMatchObject({ ok: 4, tendency: 'early', stars: 1 });
    expect(s.accuracy).toBeCloseTo(0.5);
    j.noteOn(50, 99999);
    expect(j.summary().accuracy).toBeLessThan(0.5);
    expect(j.summary().stars).toBe(0);
  });

  it('counts undecided notes as misses and floors accuracy at 0', () => {
    const j = new TempoJudge(ex([[1000, 60]]));
    for (let i = 0; i < 100; i++) j.noteOn(40, i);
    expect(j.summary()).toMatchObject({ miss: 1, accuracy: 0, stars: 0, meanDelta: 0 });
  });
});

describe('TempoJudge performance', () => {
  it('handles 2000 notes quickly', () => {
    const rng = mulberry32(5);
    const expected: Expected[] = [];
    for (let i = 0; i < 2000; i++) {
      // Chords and repeated notes on a 125 ms grid.
      expected.push({ id: i, time: Math.floor(i / 2) * 125, midi: 60 + Math.floor(rng() * 4) });
    }
    const j = new TempoJudge(expected);
    const t0 = performance.now();
    for (const e of expected) {
      j.noteOn(e.midi!, e.time + Math.round((rng() - 0.5) * 60));
      j.sweep(e.time);
    }
    j.sweep(1e9);
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(50);
    expect(j.results()).toHaveLength(2000);
    const ids = new Set(j.results().map((r) => r.id));
    expect(ids.size).toBe(2000);
  });
});

describe('calibrateLatency', () => {
  const clicks = Array.from({ length: 16 }, (_, i) => 1000 + i * 500);

  it('returns the median offset despite jitter and outliers', () => {
    const rng = mulberry32(9);
    const taps = clicks.map((c) => c + 80 + Math.round((rng() - 0.5) * 30));
    taps.push(1000 + 3 * 500 + 260, 1000 + 7 * 500 - 240 + 500); // far off the grid -> outliers / paired elsewhere
    taps[2] = clicks[2] + 249; // still usable, but median ignores it
    const v = calibrateLatency(clicks, taps)!;
    expect(v).toBeGreaterThan(70);
    expect(v).toBeLessThan(90);
  });

  it('handles early taps', () => {
    const taps = clicks.slice(0, 6).map((c, i) => c - 30 + (i % 2) * 4);
    expect(calibrateLatency(clicks, taps)).toBe(-28);
  });

  it('drops outliers beyond 250 ms', () => {
    const near = [clicks[0] + 50, clicks[1] + 60, clicks[2] + 70];
    const wild = [100, 50000, 99999];
    expect(calibrateLatency(clicks, [...near, ...wild])).toBeNull();
    expect(calibrateLatency(clicks, [...near, clicks[3] + 55, ...wild])).toBe(57.5);
  });

  it('null with no clicks or too few taps', () => {
    expect(calibrateLatency([], [1, 2, 3, 4])).toBeNull();
    expect(calibrateLatency(clicks, [1000, 1500, 2000])).toBeNull();
  });
});
