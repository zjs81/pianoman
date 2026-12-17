import { describe, expect, it } from 'vitest';
import { C_POSITIONS, buildCoordLesson, coordSteps } from './coordination';
import { songToScore } from '../notation/convert';

describe('hand independence lesson', () => {
  const lesson = buildCoordLesson({ ...C_POSITIONS, slipPair: { R: 5, L: 1 } });

  it('has the graded steps in order', () => {
    expect(lesson.map((s) => s.id)).toEqual(['mirror', 'parallel', 'pairs', 'hold']);
  });

  it('mirror step: same finger numbers, hands move apart', () => {
    const s = lesson[0];
    const first = s.song.notes.filter((n) => n.time === 1);
    const r = first.find((n) => n.hand === 'R')!;
    const l = first.find((n) => n.hand === 'L')!;
    expect(s.fingers.get(`R:1:${r.midi}`)).toBe(2);
    expect(s.fingers.get(`L:1:${l.midi}`)).toBe(2);
    expect(r.midi).toBe(62); // D4 (right 2)
    expect(l.midi).toBe(53); // F3 (left 2)
  });

  it('parallel step: same note names, finger numbers add up to 6', () => {
    const s = lesson[1];
    for (const t of [0, 1, 2, 3, 4]) {
      const at = s.song.notes.filter((n) => n.time === t);
      const r = at.find((n) => n.hand === 'R')!;
      const l = at.find((n) => n.hand === 'L')!;
      expect(r.midi - l.midi).toBe(12); // an octave apart = same letter
      expect(s.fingers.get(`R:${t}:${r.midi}`)! + s.fingers.get(`L:${t}:${l.midi}`)!).toBe(6);
    }
  });

  it('pairs step: the slip pair (right 5 + left 1 = G4 + G3) comes up most', () => {
    const s = lesson[2];
    const g = coordSteps(s).filter((st) => st.notes.includes(67) && st.notes.includes(55));
    expect(g.length).toBeGreaterThanOrEqual(4);
  });

  it('hold step: every bar has one held whole note and four moving notes in the other hand', () => {
    const s = lesson[3];
    expect(s.holds).toHaveLength(4);
    for (const h of s.holds) {
      const moving = s.song.notes.filter((n) => n.hand !== h.hand && n.time >= h.from && n.time < h.to);
      expect(moving).toHaveLength(4);
    }
  });

  it('adds your trouble bars as the last step', () => {
    const withSpot = buildCoordLesson({
      ...C_POSITIONS,
      trouble: { title: 'A Song', beatsPerBar: 4, notes: [{ midi: 67, time: 0, dur: 1, hand: 'R' }, { midi: 55, time: 0, dur: 2, hand: 'L' }], fingers: new Map([['R:0:67', 5], ['L:0:55', 1]]) },
    });
    expect(withSpot.at(-1)!.id).toBe('trouble');
    expect(withSpot.at(-1)!.fingers.get('L:0:55')).toBe(1);
  });

  it('every step notates cleanly', () => {
    for (const s of lesson) {
      const score = songToScore(s.song);
      expect(score.measures.length).toBeGreaterThan(0);
    }
  });

  it('works for other hand positions too (right G position, left C position)', () => {
    const l = buildCoordLesson({ R: { thumb: 67, pinky: 74 }, L: { thumb: 55, pinky: 48 } });
    expect(Math.min(...l[1].song.notes.filter((n) => n.hand === 'R').map((n) => n.midi))).toBe(67);
  });
});
