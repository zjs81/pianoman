import { useSyncExternalStore } from 'react';
import type { KeyMark } from '../render/PianoKeyboard';

/**
 * Colour marks on the virtual keyboard, set by game modes.
 * Hints (keys to play next) and flashes (brief correct/wrong feedback) are kept apart,
 * so a flash on a key shows on top of its hint and the hint comes back afterwards.
 */
let hints: number[] = [];
let hintKind = new Map<number, KeyMark>(); // optional per-key hint colour (by hand)
const flashes = new Map<number, 'good' | 'bad'>();
const timers = new Map<number, number>();
let merged: ReadonlyMap<number, KeyMark> = new Map();
const listeners = new Set<() => void>();

function emit() {
  const m = new Map<number, KeyMark>();
  for (const n of hints) m.set(n, hintKind.get(n) ?? 'hint');
  for (const [n, f] of flashes) m.set(n, f);
  merged = m;
  listeners.forEach((fn) => fn());
}

export function setHints(notes: number[], kinds?: Map<number, 'hintL' | 'hintR'>) {
  hints = notes;
  hintKind = kinds ?? new Map();
  emit();
}

/** Flash a key green or red for a moment. */
export function flashKey(note: number, mark: 'good' | 'bad', ms = 380) {
  flashes.set(note, mark);
  clearTimeout(timers.get(note));
  timers.set(
    note,
    window.setTimeout(() => {
      flashes.delete(note);
      timers.delete(note);
      emit();
    }, ms),
  );
  emit();
}

export function clearMarks() {
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
  flashes.clear();
  hints = [];
  emit();
}

export function useKeyMarks() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    () => merged,
  );
}

// ---------------------------------------------------------------- fingers + hand zones

export interface KeyOverlay {
  /** Finger number badges on keys (shown on hinted keys). */
  fingers: ReadonlyMap<number, { finger: number; hand: 'L' | 'R' }>;
  /** Where each hand should rest: lowest and highest key it covers, and the thumb's key. */
  zones: { hand: 'L' | 'R'; low: number; high: number; thumb?: number }[];
}
let overlay: KeyOverlay = { fingers: new Map(), zones: [] };
const overlayListeners = new Set<() => void>();

export function setKeyOverlay(next: Partial<KeyOverlay>) {
  overlay = { ...overlay, ...next };
  overlayListeners.forEach((fn) => fn());
}
export function clearKeyOverlay() {
  setKeyOverlay({ fingers: new Map(), zones: [] });
}
export function useKeyOverlay() {
  return useSyncExternalStore(
    (fn) => {
      overlayListeners.add(fn);
      return () => { overlayListeners.delete(fn); };
    },
    () => overlay,
  );
}

/** Are any keys/fingers being shown as help right now? (for the independence metric) */
export function hintsShowing(): boolean {
  return hints.length > 0 || overlay.fingers.size > 0;
}
