import { describe, expect, it } from 'vitest';
import { applyAccidentals, generate, mulberry32, type Step } from '../music/generator';
import { LEVELS, levelById } from '../music/levels';
import { diatonicIndex, parse, toMidi } from '../music/spelling';
import { WaitJudge, multiplier, summarize } from './judge';

const notHeld = () => false;

const stepsOf = (midis: number[][]) => midis;

describe('WaitJudge', () => {
  it('advances on the right note and scores first-try hits', () => {
    const j = new WaitJudge(stepsOf([[60], [62]]), 0, 2000);
    const o = j.noteOn(60, 500, notHeld);
    expect(o.kind).toBe('hit');
    expect(j.index).toBe(1);
    expect(j.results[0]).toMatchObject({ firstTry: true, ms: 500 });
  });

  it('counts a wrong note as a miss and spots right-letter-wrong-octave', () => {
    const j = new WaitJudge(stepsOf([[60]]), 0);
    const o = j.noteOn(72, 100, notHeld);
    expect(o).toMatchObject({ kind: 'miss', octaveOff: -1 });
    j.noteOn(60, 300, notHeld);
    expect(j.results[0]).toMatchObject({ firstTry: false, mistakes: 1 });
    expect(j.done).toBe(true);
  });

  it('octaveOff is null when the letter is wrong too', () => {
    const j = new WaitJudge(stepsOf([[60]]), 0);
    expect(j.noteOn(62, 1, notHeld)).toMatchObject({ kind: 'miss', octaveOff: null });
  });

  it('needs every note of a chord held together', () => {
    const j = new WaitJudge(stepsOf([[60, 64]]), 0);
    const held = new Set<number>([60]);
    expect(j.noteOn(60, 10, (n) => held.has(n)).kind).toBe('partial');
    held.add(64);
    expect(j.noteOn(64, 20, (n) => held.has(n)).kind).toBe('hit');
  });

  it('builds a combo and resets it on mistakes', () => {
    const j = new WaitJudge(stepsOf([[60], [62], [64]]), 0);
    j.noteOn(60, 1, notHeld);
    j.noteOn(62, 2, notHeld);
    expect(j.combo).toBe(2);
    j.noteOn(70, 3, notHeld);
    expect(j.combo).toBe(0);
    expect(j.bestCombo).toBe(2);
  });

  it('multiplier steps up every 10 and caps at 3', () => {
    expect([0, 9, 10, 25, 100].map(multiplier)).toEqual([1, 1, 1.5, 2, 3]);
  });

  it('gives 3 stars for a perfect fast round', () => {
    const j = new WaitJudge(stepsOf([[60], [62], [64]]), 0);
    j.noteOn(60, 800, notHeld);
    j.noteOn(62, 1600, notHeld);
    j.noteOn(64, 2400, notHeld);
    expect(summarize(j, 2000)).toMatchObject({ accuracy: 1, stars: 3 });
  });
});

describe('generator', () => {
  it('keeps every level inside the 61-key range and its pool', () => {
    for (const level of LEVELS) {
      for (let seed = 1; seed < 30; seed++) {
        const ex = generate(level, () => 1, mulberry32(seed));
        expect(ex.steps).toHaveLength(level.length);
        for (const s of ex.steps) for (const n of s.notes) {
          expect(n.midi).toBeGreaterThanOrEqual(36);
          expect(n.midi).toBeLessThanOrEqual(96);
        }
      }
    }
  });

  it('respects maxLeap on level 1', () => {
    const level = levelById(1);
    const ex = generate(level, () => 1, mulberry32(7));
    for (let i = 1; i < ex.steps.length; i++) {
      const a = diatonicIndex(ex.steps[i - 1].notes[0].spelled);
      const b = diatonicIndex(ex.steps[i].notes[0].spelled);
      expect(Math.abs(a - b)).toBeLessThanOrEqual(level.maxLeap!);
    }
  });

  it('favours notes with higher weight', () => {
    const level = levelById(2);
    const counts = new Map<number, number>();
    const rng = mulberry32(3);
    for (let k = 0; k < 40; k++)
      for (const s of generate(level, (m) => (m === 64 ? 8 : 1), rng).steps)
        counts.set(s.notes[0].midi, (counts.get(s.notes[0].midi) ?? 0) + 1);
    const e = counts.get(64)!;
    for (const [m, c] of counts) if (m !== 64) expect(e).toBeGreaterThan(c);
  });

  it('applies key signatures to the keys you must press', () => {
    const ex = generate(levelById(9), () => 1, mulberry32(11));
    for (const s of ex.steps) {
      const n = s.notes[0];
      if (ex.keySig === 'G' && n.spelled.letter === 'F') expect(n.midi % 12).toBe(6);
      if (ex.keySig === 'F' && n.spelled.letter === 'B') expect(n.midi % 12).toBe(10);
      expect(n.shownAcc).toBeNull(); // the key signature covers it
    }
  });

  it('prints accidentals once per bar and naturals to cancel them', () => {
    const mk = (name: string) => ({ notes: [{ spelled: parse(name), midi: toMidi(parse(name)), staff: 'treble' as const, shownAcc: null }] });
    const steps: Step[] = [mk('F#4'), mk('F#4'), mk('F4'), mk('G4'), mk('F#4')];
    applyAccidentals(steps, 'C', 4);
    expect(steps.map((s) => s.notes[0].shownAcc)).toEqual(['#', null, 'n', null, '#']);
  });

  it('two-hands level gives one note per clef', () => {
    const ex = generate(levelById(10), () => 1, mulberry32(5));
    for (const s of ex.steps) expect(s.notes.map((n) => n.staff).sort()).toEqual(['bass', 'treble']);
  });
});
