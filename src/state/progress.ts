import { useSyncExternalStore } from 'react';
import type { StepResult } from '../engine/judge';
import type { Exercise } from '../music/generator';
import { nextInTrack, prevInTrack } from '../music/levels';

export interface LevelRecord {
  stars: number;
  bestScore: number;
  plays: number;
}

export interface NoteStat {
  seen: number;
  firstTry: number;
  totalMs: number;
}

export interface Progress {
  levels: Record<number, LevelRecord>;
  notes: Record<number, NoteStat>; // by MIDI number
  xp: number;
  /** Levels whose how-to-play intro and demo have been shown. */
  introSeen: number[];
}

const KEY = 'pianoman.progress';

function load(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (p && p.levels && p.notes) return { xp: 0, introSeen: [], ...p };
  } catch {
    /* fall through */
  }
  return { levels: {}, notes: {}, xp: 0, introSeen: [] };
}

let current = load();
const listeners = new Set<() => void>();

function save(next: Progress) {
  current = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((fn) => fn());
}

export const getProgress = () => current;
export function subscribeProgress(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const useProgress = () => useSyncExternalStore(subscribeProgress, getProgress);

/** A level is open if it's the first, or the one before has at least 2 stars. */
export function isUnlocked(p: Progress, levelId: number): boolean {
  const prev = prevInTrack(levelId);
  if (!prev) return true; // first level of a track
  return (p.levels[prev.id]?.stars ?? 0) >= 2;
}

/**
 * Practice weight for a note: notes you miss or are slow on come up more often.
 * New notes get a mild boost so they are introduced.
 */
export function noteWeight(midi: number, p: Progress = current): number {
  const s = p.notes[midi];
  if (!s || s.seen === 0) return 1.6;
  const missRate = (s.seen - s.firstTry + 0.5) / (s.seen + 2); // smoothed
  const avg = s.totalMs / s.seen;
  const slow = Math.min(2, Math.max(0, (avg - 1500) / 1500));
  return 1 + 3.5 * missRate + slow;
}

export interface RoundRecord {
  levelId: number;
  stars: number;
  score: number;
  xpGained: number;
  newBest: boolean;
  unlockedNext: boolean;
}

export function recordRound(ex: Exercise, results: StepResult[], stars: number, score: number): RoundRecord {
  const p = structuredClone(current);
  const levelId = ex.level.id;
  const prev = p.levels[levelId] ?? { stars: 0, bestScore: 0, plays: 0 };
  const next = nextInTrack(levelId);
  const wasNextUnlocked = !!next && isUnlocked(current, next.id);

  p.levels[levelId] = {
    stars: Math.max(prev.stars, stars),
    bestScore: Math.max(prev.bestScore, score),
    plays: prev.plays + 1,
  };

  for (const r of results) {
    for (const n of ex.steps[r.step].notes) {
      const s = (p.notes[n.midi] ??= { seen: 0, firstTry: 0, totalMs: 0 });
      s.seen++;
      if (r.firstTry) s.firstTry++;
      s.totalMs += Math.min(r.ms, 8000);
    }
  }

  const xpGained = Math.round(score / 10) + stars * 25;
  p.xp += xpGained;
  save(p);

  return {
    levelId,
    stars,
    score,
    xpGained,
    newBest: score > prev.bestScore,
    unlockedNext: !!next && !wasNextUnlocked && isUnlocked(p, next.id),
  };
}

/** Save a round that isn't a note-reading exercise (e.g. rhythm): stars, best score, XP. */
export function recordLevelResult(levelId: number, stars: number, score: number): { newBest: boolean; xpGained: number } {
  const p = structuredClone(current);
  const prev = p.levels[levelId] ?? { stars: 0, bestScore: 0, plays: 0 };
  p.levels[levelId] = { stars: Math.max(prev.stars, stars), bestScore: Math.max(prev.bestScore, score), plays: prev.plays + 1 };
  const xpGained = Math.round(score / 10) + stars * 25;
  p.xp += xpGained;
  save(p);
  return { newBest: score > prev.bestScore, xpGained };
}

export function markIntroSeen(levelId: number) {
  if (current.introSeen.includes(levelId)) return;
  save({ ...current, introSeen: [...current.introSeen, levelId] });
}

/** Player level from XP: each level needs a bit more than the last. */
export function playerLevel(xp: number) {
  let lvl = 1;
  let need = 300;
  let rest = xp;
  while (rest >= need) {
    rest -= need;
    lvl++;
    need = Math.round(need * 1.25);
  }
  return { lvl, into: rest, need };
}
