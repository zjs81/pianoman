import { useEffect, useRef } from 'react';
import { noteBus } from '../midi/noteBus';

/** One key press you made: when it went down, when it came up, how hard (0..1). Times are performance.now() ms. */
export interface Captured { midi: number; on: number; off: number | null; velocity: number }

/**
 * Records your own key presses (never the app's playback) while `active`.
 * Returns a ref with the notes so far; call reset() to start fresh.
 */
export function useNoteCapture(active: boolean, onNote?: (n: Captured, all: Captured[]) => void) {
  const notes = useRef<Captured[]>([]);
  const cb = useRef(onNote);
  cb.current = onNote;
  useEffect(() => {
    if (!active) return;
    return noteBus.subscribe((e) => {
      if (e.source === 'playback' || e.type === 'sustain') return;
      if (e.type === 'on') {
        const n: Captured = { midi: e.note, on: e.time, off: null, velocity: e.velocity };
        notes.current.push(n);
        cb.current?.(n, notes.current);
      } else {
        for (let i = notes.current.length - 1; i >= 0; i--) {
          const n = notes.current[i];
          if (n.midi === e.note && n.off === null) {
            n.off = e.time;
            break;
          }
        }
      }
    });
  }, [active]);
  return {
    notes,
    reset: () => {
      notes.current = [];
    },
  };
}

/** Play a list of timed notes (beats) through the app's piano; returns a stop function. */
export function playNotes(
  list: { midi: number; time: number; dur: number; velocity?: number }[],
  msPerBeat: number,
  startDelay = 150,
  onDone?: () => void,
): () => void {
  const timers: number[] = [];
  const sounding = new Set<number>();
  for (const n of list) {
    const at = startDelay + n.time * msPerBeat;
    timers.push(
      window.setTimeout(() => {
        if (sounding.has(n.midi)) noteBus.noteOff(n.midi, 'playback');
        noteBus.noteOn(n.midi, n.velocity ?? 0.7, 'playback');
        sounding.add(n.midi);
      }, at),
      window.setTimeout(() => {
        if (sounding.delete(n.midi)) noteBus.noteOff(n.midi, 'playback');
      }, at + Math.max(80, n.dur * msPerBeat * 0.92)),
    );
  }
  const end = Math.max(0, ...list.map((n) => n.time + n.dur)) * msPerBeat + startDelay + 100;
  timers.push(window.setTimeout(() => onDone?.(), end));
  return () => {
    timers.forEach(clearTimeout);
    sounding.forEach((m) => noteBus.noteOff(m, 'playback'));
    sounding.clear();
  };
}
