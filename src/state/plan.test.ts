import { describe, expect, it } from 'vitest';
import { LEVELS } from '../music/levels';
import { buildPlan, itemComplete, nextLevel } from './plan';
import type { LogState } from './practiceLog';
import type { Progress } from './progress';

const emptyLog = (): LogState => ({ days: {}, sessions: [], mastery: {}, dailyGoalMin: 20 });
const progress = (levels: Record<number, number> = {}): Progress => ({
  levels: Object.fromEntries(Object.entries(levels).map(([id, stars]) => [id, { stars, bestScore: 0, plays: 1 }])),
  notes: {},
  xp: 0,
  introSeen: [],
});
const rhythm = [{ id: 201, title: 'Quarters' }, { id: 202, title: 'Rests' }];
const today = '2026-12-16';

describe('daily plan', () => {
  it('picks the first unlocked level that is not 3 stars yet', () => {
    const list = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(nextLevel(list, progress())?.id).toBe(1);
    expect(nextLevel(list, progress({ 1: 3 }))?.id).toBe(2);
    expect(nextLevel(list, progress({ 1: 2 }))?.id).toBe(1); // 2★ unlocks 2, but 1 still not perfect
    expect(nextLevel(list, progress({ 1: 1 }))?.id).toBe(1);
    expect(nextLevel(list, progress({ 1: 3, 2: 3, 3: 3 }))).toBeNull();
  });

  const echo = [{ id: 401, title: 'First echoes' }];
  const stages = [{ id: 301, title: 'C position, right hand' }];
  const base = { readingLevels: LEVELS, rhythmLevels: rhythm, echoLevels: echo, readStages: stages };

  it('day one is a short first lesson: echo Ode to Joy, read first notes, add a bass note', () => {
    const plan = buildPlan({ ...base, progress: progress(), log: emptyLog(), today });
    expect(plan.map((p) => p.id)).toEqual(['first-echo', 'first-read', 'first-bass']);
    expect(plan[0].nav).toEqual({ tab: 'ear', firstLesson: true });
  });

  it('a normal weekday follows the session template, ending with the log', () => {
    const log = { ...emptyLog(), onboarded: true };
    const plan = buildPlan({ ...base, progress: progress(), log, today, weekday: 3 });
    expect(plan.map((p) => p.section)).toEqual(['Warm-up', 'Ear & rhythm', 'Ear & rhythm', 'Reading', 'Reading', 'Repair', 'Reflect']);
    expect(plan.find((p) => p.kind === 'sightread')!.nav).toEqual({ tab: 'sightread' });
    const total = plan.reduce((a, p) => a + p.minutes, 0);
    expect(total).toBeGreaterThanOrEqual(25);
    expect(total).toBeLessThanOrEqual(35);
    expect(plan.every((p) => !itemComplete(p))).toBe(true);
  });

  it('a short session is about half as long', () => {
    const log = { ...emptyLog(), onboarded: true };
    const full = buildPlan({ ...base, progress: progress(), log, today, weekday: 3 });
    const short = buildPlan({ ...base, progress: progress(), log, today, weekday: 3, short: true });
    const sum = (p: typeof full) => p.reduce((a, x) => a + x.minutes, 0);
    expect(sum(short)).toBeLessThan(sum(full) * 0.65);
  });

  it('a song practised yesterday gets a cold check first, which ticks off after a cold run', () => {
    const log = { ...emptyLog(), onboarded: true, lastSong: { id: 'ode-to-joy', title: 'Ode to Joy', from: 1, to: 8 } };
    log.sessions.push({ at: 0, date: '2026-12-15', kind: 'song', ref: 'ode-to-joy' });
    let plan = buildPlan({ ...base, progress: progress(), log, today, weekday: 3 });
    expect(plan[0].section).toBe('Check');
    expect(plan[0].nav).toEqual({ tab: 'songs', songId: 'ode-to-joy', songView: 'sheet', cold: true });
    log.sessions.push({ at: 1, date: today, kind: 'song', ref: 'ode-to-joy', cold: true });
    plan = buildPlan({ ...base, progress: progress(), log, today, weekday: 3 });
    expect(itemComplete(plan[0])).toBe(true);
  });

  it('no cold check for a song only started today', () => {
    const log = { ...emptyLog(), onboarded: true, lastSong: { id: 'x', title: 'X', from: 1, to: 4 } };
    log.sessions.push({ at: 0, date: today, kind: 'song', ref: 'x' });
    expect(buildPlan({ ...base, progress: progress(), log, today, weekday: 3 }).some((p) => p.section === 'Check')).toBe(false);
  });

  it('Saturday: weekly reading test and a recorded performance; Sunday: light, no reading or rhythm', () => {
    const log = { ...emptyLog(), onboarded: true, lastSong: { id: 'x', title: 'X', from: 1, to: 4 } };
    const sat = buildPlan({ ...base, progress: progress(), log, today, weekday: 6 });
    expect(sat.find((p) => p.kind === 'sightread')!.nav).toEqual({ tab: 'sightread', weeklyTest: true });
    expect(sat.some((p) => p.section === 'Perform')).toBe(true);
    const sun = buildPlan({ ...base, progress: progress(), log, today, weekday: 0 });
    expect(sun.some((p) => p.kind === 'sightread' || p.kind === 'rhythm')).toBe(false);
    expect(sun.find((p) => p.kind === 'song')!.title).toMatch(/fun/);
  });

  it('the journal ticks off once saved', () => {
    const log = { ...emptyLog(), onboarded: true, journal: { [today]: { trouble: 'bar 3', comfort: 'relaxed' as const } } };
    const j = buildPlan({ ...base, progress: progress(), log, today, weekday: 3 }).find((p) => p.kind === 'journal')!;
    expect(itemComplete(j)).toBe(true);
  });

  it('suggests the hand-independence drill for a week after mirroring was noticed', () => {
    const log = { ...emptyLog(), onboarded: true, mirrorNoticed: { date: '2026-12-12', song: 'A Song', slips: 3 } };
    const plan = buildPlan({ ...base, progress: progress(), log, today, weekday: 3 });
    const c = plan.find((p) => p.id === 'coord')!;
    expect(c.section).toBe('Warm-up');
    expect(c.nav).toEqual({ tab: 'touch', coord: true });
    const later = buildPlan({ ...base, progress: progress(), log: { ...log, mirrorNoticed: { date: '2026-12-01', slips: 3 } }, today, weekday: 3 });
    expect(later.some((p) => p.id === 'coord')).toBe(false);
  });
});
