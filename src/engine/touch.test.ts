import { describe, expect, it } from 'vitest';
import { TOUCH_TASKS, analyzeTouch, kendallTau, type PlayedTouch, type TouchKind, type TouchTask } from './touch';

const task = (kind: TouchKind): TouchTask => TOUCH_TASKS.find((t) => t.kind === kind)!;
const mpbOf = (t: TouchTask) => 60000 / t.bpm;

interface PerfOpts {
  vel?: (i: number, n: number, t: TouchTask) => number;
  /** fraction of the written duration the key is held (default 0.95) */
  hold?: number;
  /** if set, release this many ms relative to the next onset in the same hand (negative = before) */
  releaseVsNext?: number;
  jitterMs?: number;
}

/** Build a performance of a task, in ms from t0 = 1000. */
function perform(t: TouchTask, o: PerfOpts = {}): PlayedTouch[] {
  const mpb = mpbOf(t);
  const t0 = 1000;
  const n = t.notes.length;
  return t.notes.map((note, i) => {
    const jitter = o.jitterMs ? ((i * 37) % 11 - 5) * (o.jitterMs / 5) : 0;
    const on = t0 + note.time * mpb + jitter;
    let off = on + note.dur * mpb * (o.hold ?? 0.95);
    if (o.releaseVsNext !== undefined) {
      const next = t.notes.find((m, k) => k !== i && m.hand === note.hand && m.time > note.time);
      if (next) off = t0 + next.time * mpb + o.releaseVsNext;
    }
    return { midi: note.midi, on, off, velocity: o.vel ? o.vel(i, n, t) : 0.6 };
  });
}

const run = (t: TouchTask, p: PlayedTouch[]) => analyzeTouch(t, p, 1000, mpbOf(t));
const text = (r: { feedback: string[] }) => r.feedback.join(' ');

describe('TOUCH_TASKS', () => {
  it('covers every kind', () => {
    const kinds: TouchKind[] = ['soft-loud', 'crescendo', 'diminuendo', 'balance', 'legato', 'staccato', 'phrase'];
    for (const k of kinds) expect(TOUCH_TASKS.some((t) => t.kind === k)).toBe(true);
    expect(new Set(TOUCH_TASKS.map((t) => t.id)).size).toBe(TOUCH_TASKS.length);
  });

  it.each(TOUCH_TASKS.map((t) => [t.id, t] as const))('%s has sensible notes', (_id, t) => {
    expect(t.title.length).toBeGreaterThan(0);
    expect(t.blurb.length).toBeGreaterThan(0);
    expect(t.howTo.length).toBeGreaterThan(20);
    expect(t.bpm).toBeGreaterThanOrEqual(40);
    expect(t.bpm).toBeLessThanOrEqual(140);
    expect(t.notes.length).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < t.notes.length; i++) {
      const n = t.notes[i];
      expect(n.midi).toBeGreaterThanOrEqual(43);
      expect(n.midi).toBeLessThanOrEqual(72);
      expect(n.time).toBeGreaterThanOrEqual(0);
      expect(n.dur).toBeGreaterThan(0);
      if (i > 0) expect(n.time).toBeGreaterThanOrEqual(t.notes[i - 1].time);
      if (n.hand === 'R') expect(n.midi).toBeGreaterThanOrEqual(60);
      else expect(n.midi).toBeLessThan(60);
    }
    if (t.kind === 'soft-loud') {
      expect(t.notes.some((n) => n.target === 'soft')).toBe(true);
      expect(t.notes.some((n) => n.target === 'loud')).toBe(true);
    }
    if (t.kind === 'balance') {
      expect(t.notes.some((n) => n.hand === 'L')).toBe(true);
      expect(t.notes.some((n) => n.hand === 'R')).toBe(true);
    }
  });

  it('a model performance passes every task', () => {
    for (const t of TOUCH_TASKS) {
      const good: Record<TouchKind, PerfOpts> = {
        'soft-loud': { vel: (i) => (t.notes[i].target === 'loud' ? 0.75 : 0.3) },
        crescendo: { vel: (i, n) => 0.25 + (0.5 * i) / (n - 1) },
        diminuendo: { vel: (i, n) => 0.75 - (0.5 * i) / (n - 1) },
        balance: { vel: (i) => (t.notes[i].hand === 'R' ? 0.7 : 0.4) },
        legato: { releaseVsNext: 20 },
        staccato: { hold: 0.3 },
        phrase: { vel: (i, n) => 0.75 - 0.4 * Math.abs(i / (n - 1) - 0.5) * 2 },
      };
      const r = run(t, perform(t, good[t.kind]));
      expect(r.passed, `${t.id}: ${text(r)}`).toBe(true);
      expect(r.score).toBeGreaterThan(0.8);
      expect(r.feedback.length).toBeGreaterThanOrEqual(1);
      expect(r.feedback.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('soft-loud', () => {
  const t = task('soft-loud');
  it('passes a clear contrast', () => {
    const r = run(t, perform(t, { vel: (i) => (t.notes[i].target === 'loud' ? 0.72 : 0.34) }));
    expect(r.passed).toBe(true);
    expect(r.perNote.every((p) => p.ok)).toBe(true);
  });
  it('fails weak loud notes and says so', () => {
    const r = run(t, perform(t, { vel: (i) => (t.notes[i].target === 'loud' ? 0.52 : 0.34) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/soft notes were good \(avg 34%\)/);
    expect(text(r)).toMatch(/loud ones need more weight: avg 52%, aim for 62%\+/);
    expect(r.perNote.filter((p) => !p.ok)).toHaveLength(5);
  });
  it('fails too-strong soft notes', () => {
    const r = run(t, perform(t, { vel: (i) => (t.notes[i].target === 'loud' ? 0.8 : 0.55) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/soft notes were too strong/);
  });
});

describe('crescendo / diminuendo', () => {
  it('passes a crescendo with a small local dip', () => {
    const t = task('crescendo');
    const v = [0.25, 0.3, 0.36, 0.34, 0.45, 0.5, 0.55, 0.6, 0.7];
    const r = run(t, perform(t, { vel: (i) => v[i] }));
    expect(r.passed, text(r)).toBe(true);
  });
  it('fails a crescendo that barely grows', () => {
    const t = task('crescendo');
    const r = run(t, perform(t, { vel: (i) => 0.4 + 0.01 * i }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/aim for at least 20 points/);
  });
  it('fails a jagged crescendo and names the wrong-way notes', () => {
    const t = task('crescendo');
    const v = [0.2, 0.6, 0.3, 0.65, 0.35, 0.7, 0.4, 0.75, 0.6];
    const r = run(t, perform(t, { vel: (i) => v[i] }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/wasn't steady/);
  });
  it('fails a crescendo played as a diminuendo', () => {
    const t = task('crescendo');
    const r = run(t, perform(t, { vel: (i, n) => 0.75 - (0.5 * i) / (n - 1) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/didn't get louder/);
  });
  it('diminuendo: passes falling, fails rising', () => {
    const t = task('diminuendo');
    expect(run(t, perform(t, { vel: (i, n) => 0.8 - (0.5 * i) / (n - 1) })).passed).toBe(true);
    const bad = run(t, perform(t, { vel: (i, n) => 0.3 + (0.5 * i) / (n - 1) }));
    expect(bad.passed).toBe(false);
    expect(text(bad)).toMatch(/didn't get softer/);
  });
  it('kendallTau', () => {
    expect(kendallTau([1, 2, 3, 4])).toBe(1);
    expect(kendallTau([4, 3, 2, 1])).toBe(-1);
    expect(kendallTau([1, 1, 1])).toBe(0);
  });
});

describe('balance', () => {
  const t = task('balance');
  it('passes a singing melody', () => {
    expect(run(t, perform(t, { vel: (i) => (t.notes[i].hand === 'R' ? 0.68 : 0.45) })).passed).toBe(true);
  });
  it('fails when the melody is only slightly louder', () => {
    const r = run(t, perform(t, { vel: (i) => (t.notes[i].hand === 'R' ? 0.55 : 0.5) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/only 5 points louder/);
  });
  it('fails when the accompaniment covers the melody', () => {
    const r = run(t, perform(t, { vel: (i) => (t.notes[i].hand === 'R' ? 0.45 : 0.7) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/accompaniment covered the melody/);
  });
});

describe('legato', () => {
  const t = task('legato');
  it('passes with small overlaps', () => {
    const r = run(t, perform(t, { releaseVsNext: 80 }));
    expect(r.passed, text(r)).toBe(true);
    expect(r.perNote[0].legatoGapMs).toBe(-80);
  });
  it('passes with a tiny gap', () => {
    expect(run(t, perform(t, { releaseVsNext: -40 })).passed).toBe(true);
  });
  it('fails with gaps and reports them', () => {
    const r = run(t, perform(t, { releaseVsNext: -150 }));
    expect(r.passed).toBe(false);
    expect(r.perNote[0].legatoGapMs).toBe(150);
    expect(text(r)).toMatch(/8 of 8 joins had a gap \(avg 150 ms/);
  });
  it('fails with long smudgy overlaps', () => {
    const r = run(t, perform(t, { releaseVsNext: 300 }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/overlapped too long/);
  });
  it('does not require dynamics even with flat velocity', () => {
    const r = run(t, perform(t, { releaseVsNext: 30 }));
    expect(r.flatVelocity).toBe(true);
    expect(r.passed).toBe(true);
  });
});

describe('staccato', () => {
  const t = task('staccato');
  it('passes short notes', () => {
    const r = run(t, perform(t, { hold: 0.35 }));
    expect(r.passed).toBe(true);
    expect(r.perNote[0].heldRatio).toBeCloseTo(0.35, 2);
  });
  it('fails held notes', () => {
    const r = run(t, perform(t, { hold: 0.9 }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/held too long/);
  });
  it('judges the last note against its written value', () => {
    const p = perform(t, { hold: 0.3 });
    p[p.length - 1].off = p[p.length - 1].on + 0.8 * mpbOf(t);
    const r = run(t, p);
    expect(r.perNote[r.perNote.length - 1].ok).toBe(false);
    expect(r.passed).toBe(true); // 8 of 9 still fine
  });
  it('treats a key still held as not staccato', () => {
    const p = perform(t, { hold: 0.3 }).map((n) => ({ ...n, off: null }));
    expect(run(t, p).passed).toBe(false);
  });
});

describe('phrase', () => {
  const t = task('phrase');
  const shape = (peakAt: number) => (i: number, n: number) => 0.75 - 0.4 * Math.abs(i / (n - 1) - peakAt) / Math.max(peakAt, 1 - peakAt);
  it('passes a rise-and-fall shape', () => {
    expect(run(t, perform(t, { vel: shape(0.5) })).passed).toBe(true);
  });
  it('fails when the peak is at the start', () => {
    const r = run(t, perform(t, { vel: shape(0) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/loudest point came near the start/);
  });
  it('fails a phrase that never relaxes at the end', () => {
    const r = run(t, perform(t, { vel: (i, n) => 0.3 + (0.45 * Math.min(i, n / 2)) / (n / 2) }));
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/Let the end relax/);
  });
});

describe('flatVelocity', () => {
  it('detects fixed velocity and blames touch response for dynamics tasks', () => {
    for (const kind of ['soft-loud', 'crescendo', 'balance', 'phrase'] as TouchKind[]) {
      const t = task(kind);
      const r = run(t, perform(t, { vel: () => 0.79 }));
      expect(r.flatVelocity).toBe(true);
      expect(r.passed).toBe(false);
      expect(r.feedback[0]).toMatch(/touch response/i);
      expect(r.feedback[0]).toMatch(/Touch/);
    }
  });
  it('is not triggered by varied velocities or very short attempts', () => {
    const t = task('crescendo');
    expect(run(t, perform(t, { vel: (i) => 0.3 + 0.05 * i })).flatVelocity).toBe(false);
    expect(run(t, perform(t, { vel: () => 0.5 }).slice(0, 3)).flatVelocity).toBe(false);
  });
});

describe('matching', () => {
  it('tolerates sloppy timing', () => {
    const t = task('soft-loud');
    const r = run(t, perform(t, { jitterMs: 120, vel: (i) => (t.notes[i].target === 'loud' ? 0.75 : 0.3) }));
    expect(r.passed).toBe(true);
  });

  it('missing notes score zero for those notes', () => {
    const t = task('crescendo');
    const all = perform(t, { vel: (i, n) => 0.25 + (0.5 * i) / (n - 1) });
    const full = run(t, all);
    const p = all.filter((_, i) => i !== 4);
    const r = run(t, p);
    expect(r.perNote[4]).toMatchObject({ velocity: null, ok: false });
    expect(r.passed).toBe(true); // still a clear crescendo
    expect(r.score).toBeLessThan(full.score);
    expect(text(r)).toMatch(/1 of 9 notes were missing/);
  });

  it('fails when most notes are missing', () => {
    const t = task('crescendo');
    const p = perform(t, { vel: (i, n) => 0.25 + (0.5 * i) / (n - 1) }).filter((_, i) => i % 2 === 0);
    const r = run(t, p);
    expect(r.passed).toBe(false);
    expect(text(r)).toMatch(/4 of 9 notes were missing/);
  });

  it('ignores extra wrong notes', () => {
    const t = task('soft-loud');
    const p = perform(t, { vel: (i) => (t.notes[i].target === 'loud' ? 0.75 : 0.3) });
    p.splice(3, 0, { midi: 61, on: p[2].on + 100, off: p[2].on + 200, velocity: 0.9 });
    p.push({ midi: 70, on: p[p.length - 1].on + 500, off: null, velocity: 0.2 });
    const r = run(t, p);
    expect(r.passed).toBe(true);
    expect(r.perNote.every((x) => x.velocity !== null)).toBe(true);
  });

  it('handles an empty attempt', () => {
    const r = analyzeTouch(task('legato'), []);
    expect(r).toMatchObject({ score: 0, passed: false, flatVelocity: false });
    expect(r.feedback[0]).toMatch(/No notes/);
    expect(r.perNote.every((p) => p.velocity === null && !p.ok)).toBe(true);
  });

  it('handles completely wrong notes', () => {
    const r = analyzeTouch(task('legato'), [{ midi: 30, on: 0, off: 100, velocity: 0.5 }]);
    expect(r.passed).toBe(false);
    expect(r.feedback[0]).toMatch(/None of the notes matched.*C4/);
  });

  it('matches chords played in either order within a hand-pair', () => {
    const t = task('balance');
    const p = perform(t, { vel: (i) => (t.notes[i].hand === 'R' ? 0.7 : 0.4) });
    // LH lands 10 ms after RH on the downbeats
    for (const n of p) if (n.midi < 60) n.on += 10;
    expect(run(t, p).passed).toBe(true);
  });

  it('works without t0 / msPerBeat', () => {
    const t = task('staccato');
    expect(analyzeTouch(t, perform(t, { hold: 0.3 })).passed).toBe(true);
  });
});
