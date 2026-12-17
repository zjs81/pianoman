import { describe, expect, it } from 'vitest';
import { TempoLadder } from './tempoLadder';

describe('TempoLadder', () => {
  it('defaults to [0.6, 0.8, 1.0] starting at the bottom', () => {
    const t = new TempoLadder();
    expect(t.steps).toEqual([0.6, 0.8, 1.0]);
    expect(t.index).toBe(0);
    expect(t.speed).toBe(0.6);
  });

  it('honours custom steps and clamps the start index', () => {
    expect(new TempoLadder([0.5, 0.75, 0.9, 1], 2).speed).toBe(0.9);
    expect(new TempoLadder([0.5, 1], 9).index).toBe(1);
    expect(new TempoLadder([0.5, 1], -3).index).toBe(0);
  });

  it('steps getter is a copy', () => {
    const t = new TempoLadder();
    t.steps.push(5);
    expect(t.steps).toEqual([0.6, 0.8, 1.0]);
  });

  it('a clean run moves up one step', () => {
    const t = new TempoLadder();
    const r = t.onRun({ accuracy: 0.95, miss: 1, total: 40 });
    expect(r).toMatchObject({ speed: 0.8, moved: 'up' });
    expect(t.index).toBe(1);
    expect(r.message).toMatch(/80%/);
  });

  it('clean boundaries: accuracy exactly 0.9, misses exactly max(1, 5%)', () => {
    expect(new TempoLadder().onRun({ accuracy: 0.9, miss: 1, total: 10 }).moved).toBe('up'); // max(1, 0.5) = 1
    expect(new TempoLadder().onRun({ accuracy: 0.9, miss: 5, total: 100 }).moved).toBe('up'); // 5% of 100 = 5
    expect(new TempoLadder().onRun({ accuracy: 0.9, miss: 6, total: 100 }).moved).toBe('stay');
    expect(new TempoLadder().onRun({ accuracy: 0.89, miss: 0, total: 100 }).moved).toBe('stay');
    expect(new TempoLadder().onRun({ accuracy: 1, miss: 2, total: 20 }).moved).toBe('stay'); // max(1, 1) = 1
  });

  it('at the top a clean run stays and suggests a performance run', () => {
    const t = new TempoLadder(undefined, 2);
    expect(t.onRun({ accuracy: 1, miss: 0, total: 30 })).toEqual({
      speed: 1,
      moved: 'stay',
      message: 'At full speed: try a performance run',
    });
  });

  it('a weak run moves down one step', () => {
    const t = new TempoLadder(undefined, 2);
    expect(t.onRun({ accuracy: 0.5, miss: 3, total: 40 })).toEqual({
      speed: 0.8,
      moved: 'down',
      message: "Slower for now: let's get it clean",
    });
  });

  it('weak boundaries: accuracy just below 0.7 or misses above 25%', () => {
    expect(new TempoLadder(undefined, 1).onRun({ accuracy: 0.69, miss: 0, total: 100 }).moved).toBe('down');
    expect(new TempoLadder(undefined, 1).onRun({ accuracy: 0.7, miss: 25, total: 100 }).moved).toBe('stay'); // exactly 25%
    expect(new TempoLadder(undefined, 1).onRun({ accuracy: 0.8, miss: 26, total: 100 }).moved).toBe('down');
  });

  it('a weak run at the bottom stays put', () => {
    const t = new TempoLadder();
    const r = t.onRun({ accuracy: 0.2, miss: 20, total: 30 });
    expect(r).toEqual({ speed: 0.6, moved: 'stay', message: "Slower for now: let's get it clean" });
    expect(t.index).toBe(0);
  });

  it('an in-between run stays at the same speed', () => {
    const t = new TempoLadder(undefined, 1);
    expect(t.onRun({ accuracy: 0.8, miss: 4, total: 40 })).toEqual({
      speed: 0.8,
      moved: 'stay',
      message: 'Same speed again, nearly there',
    });
  });

  it('climbs systematically to full speed', () => {
    const t = new TempoLadder();
    const clean = { accuracy: 1, miss: 0, total: 20 };
    expect(t.onRun(clean).speed).toBe(0.8);
    expect(t.onRun(clean).speed).toBe(1);
    expect(t.onRun(clean).moved).toBe('stay');
  });
});
