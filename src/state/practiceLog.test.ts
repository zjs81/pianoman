import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
const log = await import('./practiceLog');

const day = (offset: number) => {
  const d = new Date(2026, 11, 16);
  d.setDate(d.getDate() + offset);
  return d;
};

describe('practice log', () => {
  beforeEach(() => log._resetLog());

  it('adds practice time per day and kind', () => {
    log.addPracticeTime(60000, 'reading', day(0).getTime());
    log.addPracticeTime(30000, 'song', day(0).getTime());
    const d = log.getLog().days[log.dateKey(day(0))];
    expect(d.ms).toBe(90000);
    expect(d.byKind).toEqual({ reading: 60000, song: 30000 });
    const m = log.minutesByDay(3, day(0));
    expect(m.map((x) => x.minutes)).toEqual([0, 0, 1.5]);
  });

  it('counts a streak of days, with today still in progress', () => {
    for (const o of [-3, -2, -1]) log.addPracticeTime(5 * 60000, 'reading', day(o).getTime());
    expect(log.streak(day(0))).toEqual({ current: 3, best: 3 });
    log.addPracticeTime(5 * 60000, 'reading', day(0).getTime());
    expect(log.streak(day(0)).current).toBe(4);
    // a gap breaks it
    log._resetLog();
    for (const o of [-5, -4, -1]) log.addPracticeTime(5 * 60000, 'reading', day(o).getTime());
    expect(log.streak(day(0))).toEqual({ current: 1, best: 2 });
  });

  it('a note is mastered after a run of right answers, and one mistake brings hints back', () => {
    for (let i = 0; i < 4; i++) log.recordAttempt(60, true);
    expect(log.isMastered(60)).toBe(false); // too few yet
    log.recordAttempt(60, true);
    expect(log.isMastered(60)).toBe(true);
    log.recordAttempt(60, false);
    expect(log.isMastered(60)).toBe(false);
    log.recordAttempt(60, true);
    expect(log.masteredNotes()).toEqual(log.isMastered(60) ? [60] : []);
  });

  it('logs sessions with a date', () => {
    log.logActivity({ kind: 'rhythm', ref: '201', accuracy: 0.9, at: day(0).getTime() });
    expect(log.sessionsOn(log.dateKey(day(0)))).toHaveLength(1);
  });
});
