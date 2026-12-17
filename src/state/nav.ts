import { useSyncExternalStore } from 'react';

/**
 * Cross-screen navigation: the daily plan (and others) can ask to open a tab,
 * a specific level, rhythm level or song. Screens read and clear the request.
 */
export type Tab = 'today' | 'read' | 'sightread' | 'rhythm' | 'ear' | 'touch' | 'songs' | 'free';

export interface NavRequest {
  tab: Tab;
  levelId?: number; // sight-reading level
  rhythmLevelId?: number;
  /** song: start with a cold check (one first attempt, no warm-up) */
  cold?: boolean;
  /** sight-read: run the weekly reading test */
  weeklyTest?: boolean;
  /** ear: open this echo level; firstLesson = the Ode to Joy echo from the first-day lesson */
  echoLevelId?: number;
  firstLesson?: boolean;
  /** touch: open the hand-independence lesson */
  coord?: boolean;
  /** songs: open with these bars selected */
  songBars?: [number, number];
  songId?: string;
  songView?: 'falling' | 'sheet' | 'chords';
  id: number; // unique, so the same request can be repeated
}

let current: NavRequest | null = null;
const listeners = new Set<() => void>();

export function navigate(req: Omit<NavRequest, 'id'>) {
  current = { ...req, id: Date.now() + Math.random() };
  listeners.forEach((fn) => fn());
}

/** Mark a request as handled (by the screen that opened it). */
export function consumeNav(id: number) {
  if (current?.id !== id) return;
  current = { ...current, levelId: undefined, rhythmLevelId: undefined, songId: undefined, cold: undefined, weeklyTest: undefined, echoLevelId: undefined, firstLesson: undefined, coord: undefined, songBars: undefined };
  listeners.forEach((fn) => fn());
}

export function useNav() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    () => current,
  );
}
