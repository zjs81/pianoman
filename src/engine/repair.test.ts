import { describe, expect, it } from 'vitest';
import type { StepResult } from './judge';
import { RepairCoach, findHotspots, suggestHands, type Hotspot, type StepInfo } from './repair';

/** Right-hand melody, 4 steps per bar, small steps (no shifts). */
function melody(n: number): StepInfo[] {
  const scale = [60, 62, 64, 65, 67, 65, 64, 62];
  return Array.from({ length: n }, (_, i) => ({
    beat: i,
    measure: Math.floor(i / 4),
    notes: [scale[i % scale.length]],
    hands: ['R'],
  }));
}

/** A clean run over all steps, 500 ms each, with overrides per step. */
function run(n: number, over: Record<number, Partial<StepResult>> = {}): StepResult[] {
  return Array.from({ length: n }, (_, i) => {
    const o = over[i] ?? {};
    const mistakes = o.mistakes ?? 0;
    return { step: i, firstTry: mistakes === 0, mistakes, ms: 500, points: 100, ...o };
  });
}

const bad = (mistakes: number): Partial<StepResult> => ({ mistakes, firstTry: false });

describe('findHotspots', () => {
  it('finds nothing in clean runs', () => {
    expect(findHotspots(melody(16), [run(16), run(16)])).toEqual([]);
    expect(findHotspots([], [])).toEqual([]);
  });

  it('finds the step where mistakes concentrate, starting one step before', () => {
    const steps = melody(16);
    const hs = findHotspots(steps, [run(16, { 9: bad(2) }), run(16, { 9: bad(1) })]);
    expect(hs).toHaveLength(1);
    const h = hs[0];
    expect(h.from).toBe(8);
    expect(h.to).toBeGreaterThanOrEqual(9);
    expect(h.to - h.from + 1).toBeGreaterThanOrEqual(2);
    expect(h.to - h.from + 1).toBeLessThanOrEqual(5);
    expect(h.kind).toBe('wrong-notes');
    expect(h.measure).toBe(2);
    expect(h.label).toBe('Bar 3: the D (wrong notes 3×, in 2 of 2 runs)');
  });

  it('starts at the trouble step when it is the first step', () => {
    const [h] = findHotspots(melody(8), [run(8, { 0: bad(2) })]);
    expect(h.from).toBe(0);
    expect(h.to).toBeGreaterThanOrEqual(1);
  });

  it('keeps the fragment inside the piece at the last step', () => {
    const [h] = findHotspots(melody(8), [run(8, { 7: bad(2) })]);
    expect(h).toMatchObject({ from: 6, to: 7 });
  });

  it('returns several non-overlapping hotspots, worst first, capped by max', () => {
    const steps = melody(24);
    const runs = [run(24, { 3: bad(1), 10: bad(3), 11: bad(1), 18: bad(2) }), run(24, { 10: bad(2), 18: bad(1) })];
    const hs = findHotspots(steps, runs);
    expect(hs).toHaveLength(3);
    for (let k = 1; k < hs.length; k++) expect(hs[k].severity).toBeLessThanOrEqual(hs[k - 1].severity);
    expect(hs[0].from).toBe(9); // trouble at 10
    expect(hs[0].to).toBeGreaterThanOrEqual(11); // pulls in the trouble right after
    expect(hs[1].from).toBe(17); // trouble at 18
    expect(hs[2].from).toBe(2); // trouble at 3
    const sorted = [...hs].sort((a, b) => a.from - b.from);
    for (let k = 1; k < sorted.length; k++) expect(sorted[k].from).toBeGreaterThan(sorted[k - 1].to);
    for (const h of hs) {
      expect(h.to - h.from + 1).toBeGreaterThanOrEqual(2);
      expect(h.to - h.from + 1).toBeLessThanOrEqual(5);
      expect(h.label).toMatch(/^Bar \d+: /);
    }
    expect(findHotspots(steps, runs, { max: 1 })).toHaveLength(1);
  });

  it('a neighbouring problem gets its own fragment without overlapping', () => {
    // Trouble at 4 and 7: the second can't start at 6 if the first already reaches it.
    const hs = findHotspots(melody(12), [run(12, { 4: bad(3), 5: bad(1), 7: bad(2) })]);
    expect(hs.length).toBe(2);
    const [a, b] = hs;
    expect(a.to < b.from || b.to < a.from).toBe(true);
  });

  it('repeated failure across runs ranks above a one-off with the same mistakes', () => {
    const runs = [run(16, { 2: bad(1), 12: bad(2) }), run(16, { 2: bad(1) })];
    const hs = findHotspots(melody(16), runs);
    expect(hs[0].from).toBe(1); // step 2: 2 mistakes in 2 of 2 runs
    expect(hs[1].from).toBe(11); // step 12: 2 mistakes in one run
  });

  it('flags slow steps relative to the player own median', () => {
    const [h] = findHotspots(melody(16), [run(16, { 6: { ms: 2000 } }), run(16, { 6: { ms: 1800 } })]);
    expect(h.kind).toBe('slow');
    expect(h.from).toBe(5);
    expect(h.label).toBe('Bar 2: finding the E (slow: 3.8× your usual time)');
  });

  it('ignores the first step time (getting ready)', () => {
    expect(findHotspots(melody(8), [run(8, { 0: { ms: 9000 } })])).toEqual([]);
  });

  it('mistakes weigh more than slowness', () => {
    const hs = findHotspots(melody(16), [run(16, { 5: { ms: 1600 }, 12: bad(1) })]);
    expect(hs[0].kind).toBe('wrong-notes');
    expect(hs[0].from).toBe(11);
  });

  it("labels a big jump as a 'shift'", () => {
    const steps = melody(8);
    steps[4].notes = [76]; // previous step is F (65): 11 semitones up
    const [h] = findHotspots(steps, [run(8, { 4: bad(2) })]);
    expect(h.kind).toBe('shift');
    expect(h.label).toBe('Bar 2: the jump up to the high E (wrong notes 2×)');
  });

  it('a jump of exactly 7 semitones is not a shift', () => {
    const steps = melody(8);
    steps[4].notes = [72]; // 65 -> 72
    const [h] = findHotspots(steps, [run(8, { 4: bad(2) })]);
    expect(h.kind).toBe('wrong-notes');
  });

  it('measures left-hand jumps by the lowest note', () => {
    const steps: StepInfo[] = [
      { beat: 0, measure: 0, notes: [48, 64], hands: ['L', 'R'] },
      { beat: 1, measure: 0, notes: [48, 64], hands: ['L', 'R'] },
      { beat: 2, measure: 0, notes: [36, 64], hands: ['L', 'R'] }, // left hand drops an octave
      { beat: 3, measure: 0, notes: [64], hands: ['R'] },
    ];
    const [h] = findHotspots(steps, [run(4, { 2: bad(2) })]);
    expect(h.kind).toBe('shift');
    expect(h.label).toContain('the jump down to the low C (left hand)');
  });

  it("labels trouble in two-hand steps as 'coordination'", () => {
    const steps: StepInfo[] = melody(12).map((s, i) =>
      i >= 4 && i < 8 ? { ...s, notes: [48, s.notes[0]], hands: ['L', 'R'] } : s,
    );
    const hs = findHotspots(steps, [run(12, { 5: bad(2), 6: bad(1) }), run(12, { 5: bad(1) })]);
    expect(hs[0].kind).toBe('coordination');
    expect(hs[0].label).toBe('Bar 2: hands together on the C-F chord (wrong notes 3×, in 2 of 2 runs)');
  });

  it('a two-hand trouble step among one-hand trouble is not coordination', () => {
    const steps = melody(12);
    steps[5] = { ...steps[5], notes: [53, 64], hands: ['L', 'R'] }; // F + E, no big jumps
    const hs = findHotspots(steps, [run(12, { 4: bad(3), 5: bad(3), 6: bad(3) })]);
    const h = hs.find((x) => x.from <= 5 && x.to >= 5)!;
    expect(h.kind).not.toBe('coordination');
  });

  it('ignores results whose step is out of range', () => {
    expect(findHotspots(melody(4), [[{ step: 9, firstTry: false, mistakes: 3, ms: 1, points: 0 }]])).toEqual([]);
  });
});

describe('suggestHands', () => {
  const steps = melody(8);
  const twoHand: StepInfo[] = melody(8).map((s, i) =>
    i % 2 ? { ...s, notes: [48, ...s.notes], hands: ['L', 'R'] } : s,
  );

  it('not enough data: both, neutral sentence', () => {
    expect(suggestHands(steps, {})).toEqual({
      practise: 'both',
      advice: "Not enough to go on yet: play it hands together and I'll see where it gets tricky.",
    });
    expect(suggestHands(steps, { L: [run(2)] }).practise).toBe('both');
  });

  it('errors mostly in the left hand alone: practise L', () => {
    const r = suggestHands(steps, { L: [run(8, { 1: bad(1), 3: bad(1), 5: bad(2) })], R: [run(8)] });
    expect(r.practise).toBe('L');
    expect(r.advice).toMatch(/left hand/);
  });

  it('errors mostly in the right hand alone: practise R', () => {
    const r = suggestHands(steps, { L: [run(8, { 1: bad(1) })], R: [run(8, { 1: bad(1), 2: bad(1), 4: bad(1), 6: bad(1) })] });
    expect(r.practise).toBe('R');
    expect(r.advice).toMatch(/right hand/);
  });

  it('both hands struggle alone: start with the worse one', () => {
    const r = suggestHands(steps, {
      L: [run(8, { 1: bad(1), 2: bad(1), 3: bad(1) })],
      R: [run(8, { 1: bad(1), 2: bad(1), 3: bad(1), 4: bad(1) })],
    });
    expect(r.practise).toBe('R');
    expect(r.advice).toMatch(/Both hands/);
  });

  it('hands fine alone but errors together: simplified-both', () => {
    const r = suggestHands(twoHand, {
      L: [run(8)],
      R: [run(8)],
      both: [run(8, { 1: bad(1), 3: bad(1), 5: bad(1) })],
    });
    expect(r.practise).toBe('simplified-both');
    expect(r.advice).toMatch(/bass notes/);
  });

  it('hands fine alone and together: both, keep going', () => {
    const r = suggestHands(twoHand, { L: [run(8)], R: [run(8)], both: [run(8)] });
    expect(r).toEqual({ practise: 'both', advice: 'Both hands are working well together: keep playing hands together.' });
  });

  it('infers each hand from one-hand steps of a hands-together run', () => {
    const mixed: StepInfo[] = [
      ...Array.from({ length: 4 }, (_, i): StepInfo => ({ beat: i, measure: 0, notes: [48], hands: ['L'] })),
      ...Array.from({ length: 4 }, (_, i): StepInfo => ({ beat: 4 + i, measure: 1, notes: [64], hands: ['R'] })),
      ...Array.from({ length: 4 }, (_, i): StepInfo => ({ beat: 8 + i, measure: 2, notes: [48, 64], hands: ['L', 'R'] })),
    ];
    // left-hand-only steps fail
    expect(suggestHands(mixed, { both: [run(12, { 0: bad(1), 1: bad(1), 2: bad(1) })] }).practise).toBe('L');
    // one-hand steps are clean, two-hand steps fail
    expect(suggestHands(mixed, { both: [run(12, { 8: bad(1), 9: bad(1), 10: bad(1) })] }).practise).toBe('simplified-both');
  });

  it('one hand measured and failing badly: practise it', () => {
    expect(suggestHands(steps, { R: [run(8, { 0: bad(1), 1: bad(1), 2: bad(1), 3: bad(1) })] }).practise).toBe('R');
  });
});

describe('RepairCoach', () => {
  const steps = melody(16); // 4 bars of 4 steps
  const hot: Hotspot = { from: 5, to: 7, measure: 1, kind: 'wrong-notes', severity: 6, label: 'Bar 2: the E' };

  it('starts isolating the hotspot fragment', () => {
    const c = new RepairCoach(steps, hot);
    expect(c.state()).toEqual({
      phase: 'isolate',
      from: 5,
      to: 7,
      cleanInARow: 0,
      message: 'Just these 3 notes, slowly: get 3 clean in a row.',
    });
  });

  it('needs 3 clean in a row to widen; a fail resets the count', () => {
    const c = new RepairCoach(steps, hot);
    expect(c.onAttempt(true)).toMatchObject({ phase: 'isolate', cleanInARow: 1, message: '1 of 3 clean: 2 more to go' });
    expect(c.onAttempt(true)).toMatchObject({ phase: 'isolate', cleanInARow: 2, message: '2 of 3 clean: one more!' });
    expect(c.onAttempt(false)).toMatchObject({ phase: 'isolate', cleanInARow: 0 });
    c.onAttempt(true);
    c.onAttempt(true);
    expect(c.onAttempt(true)).toEqual({
      phase: 'widen',
      from: 4,
      to: 8,
      cleanInARow: 0,
      message: 'Now add the note before and after',
    });
  });

  it('widen -> reconnect after 2 clean; reconnect covers the surrounding bars by default', () => {
    const c = new RepairCoach(steps, hot, { cleanNeeded: 1 });
    c.onAttempt(true); // -> widen 4..8 (bars 2-3)
    expect(c.onAttempt(true)).toMatchObject({ phase: 'widen', cleanInARow: 1 });
    expect(c.onAttempt(true)).toEqual({
      phase: 'reconnect',
      from: 4,
      to: 11,
      cleanInARow: 0,
      message: 'Whole phrase now: keep the tricky spot steady',
    });
  });

  it('two fails in a row in widen go back to isolate', () => {
    const c = new RepairCoach(steps, hot, { cleanNeeded: 1 });
    c.onAttempt(true);
    expect(c.onAttempt(false)).toMatchObject({ phase: 'widen', cleanInARow: 0 });
    const s = c.onAttempt(false);
    expect(s).toMatchObject({ phase: 'isolate', from: 5, to: 7, cleanInARow: 0 });
    expect(s.message).toMatch(/small piece/);
  });

  it('a clean attempt between widen fails breaks the fail streak', () => {
    const c = new RepairCoach(steps, hot, { cleanNeeded: 1 });
    c.onAttempt(true);
    c.onAttempt(false);
    c.onAttempt(true);
    expect(c.onAttempt(false).phase).toBe('widen');
  });

  it('reconnect: a fail resets the count only; 2 clean -> done', () => {
    const c = new RepairCoach(steps, hot, { cleanNeeded: 1, phraseFrom: 0, phraseTo: 15 });
    c.onAttempt(true);
    c.onAttempt(true);
    expect(c.onAttempt(true)).toMatchObject({ phase: 'reconnect', from: 0, to: 15 });
    expect(c.onAttempt(true)).toMatchObject({ phase: 'reconnect', cleanInARow: 1, message: '1 of 2 clean on the whole phrase: one more!' });
    c.onAttempt(false);
    c.onAttempt(false);
    expect(c.state()).toMatchObject({ phase: 'reconnect', cleanInARow: 0 });
    c.onAttempt(true);
    const done = c.onAttempt(true);
    expect(done.phase).toBe('done');
    expect(done.message).toMatch(/tomorrow/);
    expect(c.onAttempt(false)).toEqual(done);
  });

  it('clamps the widened range at the ends of the piece', () => {
    const c = new RepairCoach(steps, { ...hot, from: 0, to: 2 }, { cleanNeeded: 1 });
    expect(c.onAttempt(true)).toMatchObject({ phase: 'widen', from: 0, to: 3 });
    const e = new RepairCoach(steps, { ...hot, from: 13, to: 15 }, { cleanNeeded: 1 });
    expect(e.onAttempt(true)).toMatchObject({ phase: 'widen', from: 12, to: 15 });
  });

  it('the phrase always contains the widened fragment', () => {
    const c = new RepairCoach(steps, hot, { cleanNeeded: 1, phraseFrom: 6, phraseTo: 6 });
    c.onAttempt(true);
    c.onAttempt(true);
    expect(c.onAttempt(true)).toMatchObject({ phase: 'reconnect', from: 4, to: 8 });
  });

  it('state() returns a copy', () => {
    const c = new RepairCoach(steps, hot);
    c.state().phase = 'done';
    expect(c.state().phase).toBe('isolate');
  });
});
