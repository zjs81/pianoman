import { useSyncExternalStore } from 'react';
import { noteBus } from '../midi/noteBus';

/**
 * Record what you play (from any screen) and listen back. Hearing yourself afterwards reveals
 * rhythm and balance problems you miss while playing. Recordings are MIDI (key, timing, how hard),
 * replayed through the app's piano.
 */

export interface TakeEvent { t: number; type: 'on' | 'off' | 'sustain'; note: number; vel: number }
export interface Take {
  id: number;
  at: number;
  label: string;
  events: TakeEvent[];
  durationMs: number;
  /** recorded automatically during a lesson (vs. with ● Rec) */
  auto?: boolean;
  /** saved between visits */
  kept?: boolean;
}

/** Unsaved takes kept in memory (oldest dropped). Kept takes are saved and don't count. */
const MAX_TAKES = 12;
const KEPT_KEY = 'pianoman.takes';
const loadKept = (): Take[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEPT_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const saveKept = (takes: Take[]) => {
  try {
    localStorage.setItem(KEPT_KEY, JSON.stringify(takes.filter((t) => t.kept)));
  } catch {
    /* storage full: keep in memory only */
  }
};

interface RecState { recording: boolean; playingId: number | null; takes: Take[]; startedAt: number }
let st: RecState = { recording: false, playingId: null, takes: typeof localStorage === 'undefined' ? [] : loadKept(), startedAt: 0 };

/** Newest first; unsaved takes beyond the limit are dropped, kept ones stay. */
function withTake(take: Take): Take[] {
  const all = [take, ...st.takes];
  let unsaved = 0;
  return all.filter((t) => t.kept || ++unsaved <= MAX_TAKES);
}
const listeners = new Set<() => void>();
const set = (p: Partial<RecState>) => {
  st = { ...st, ...p };
  listeners.forEach((f) => f());
};

let events: TakeEvent[] = [];
let unsub: (() => void) | null = null;
let timers: number[] = [];
const sounding = new Set<number>();

export function startRecording() {
  if (st.recording) return;
  stopPlayback();
  events = [];
  const t0 = performance.now();
  unsub = noteBus.subscribe((e) => {
    if (e.source === 'playback') return; // only you
    if (e.type === 'sustain') events.push({ t: e.time - t0, type: 'sustain', note: e.down ? 1 : 0, vel: 0 });
    else events.push({ t: e.time - t0, type: e.type, note: e.note, vel: e.type === 'on' ? e.velocity : 0 });
  });
  set({ recording: true, startedAt: Date.now() });
}

export function stopRecording(label?: string): Take | null {
  if (!st.recording) return null;
  unsub?.();
  unsub = null;
  // trim leading silence so playback starts right away
  const first = events.find((e) => e.type === 'on');
  const shift = first ? Math.max(0, first.t - 300) : 0;
  const evs = events.map((e) => ({ ...e, t: e.t - shift })).filter((e) => e.t >= 0);
  if (!evs.some((e) => e.type === 'on')) {
    set({ recording: false });
    return null;
  }
  const take: Take = {
    id: Date.now(),
    at: Date.now(),
    label: label ?? new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    events: evs,
    durationMs: evs[evs.length - 1].t + 500,
  };
  set({ recording: false, takes: withTake(take) });
  return take;
}

/** A note you played, as captured during a lesson (performance.now() ms; velocity 0..1). */
export interface PlayedNote { midi: number; on: number; off: number | null; velocity: number }

/** Turn captured notes into take events, starting ~0.3 s before the first note. */
export function eventsFromNotes(notes: PlayedNote[], leadMs = 300): TakeEvent[] {
  if (!notes.length) return [];
  const t0 = Math.min(...notes.map((n) => n.on)) - leadMs;
  const evs: TakeEvent[] = [];
  for (const n of notes) {
    evs.push({ t: n.on - t0, type: 'on', note: n.midi, vel: n.velocity });
    evs.push({ t: (n.off ?? n.on + 600) - t0, type: 'off', note: n.midi, vel: 0 });
  }
  return evs.sort((a, b) => a.t - b.t || (a.type === 'off' ? -1 : 1));
}

/** Add a take made during a lesson (auto-capture). Returns it, or null if there was nothing to hear. */
export function addTake(label: string, events: TakeEvent[], auto = true): Take | null {
  if (!events.some((e) => e.type === 'on')) return null;
  const take: Take = { id: Date.now() + Math.random(), at: Date.now(), label, events, durationMs: events[events.length - 1].t + 500, auto };
  set({ takes: withTake(take) });
  return take;
}

/** Save a take between visits (or un-save it). */
export function keepTake(id: number, kept = true) {
  set({ takes: st.takes.map((t) => (t.id === id ? { ...t, kept } : t)) });
  saveKept(st.takes);
}

/** Play events right now (e.g. the model phrase, then your take). */
export function playEvents(events: TakeEvent[], onDone?: () => void, id = -1) {
  stopPlayback();
  schedule(events);
  const dur = (events[events.length - 1]?.t ?? 0) + 500;
  timers.push(window.setTimeout(() => { stopPlayback(); onDone?.(); }, dur));
  set({ playingId: id });
}

function schedule(events: TakeEvent[], offset = 0) {
  for (const e of events) {
    timers.push(
      window.setTimeout(() => {
        if (e.type === 'on') {
          if (sounding.has(e.note)) noteBus.noteOff(e.note, 'playback');
          noteBus.noteOn(e.note, e.vel, 'playback');
          sounding.add(e.note);
        } else if (e.type === 'off') {
          if (sounding.delete(e.note)) noteBus.noteOff(e.note, 'playback');
        } else noteBus.sustain(e.note === 1, 'playback');
      }, e.t + offset),
    );
  }
}

export function playTake(id: number) {
  stopPlayback();
  const take = st.takes.find((x) => x.id === id);
  if (!take) return;
  schedule(take.events);
  timers.push(window.setTimeout(() => stopPlayback(), take.durationMs));
  set({ playingId: id });
}

export function stopPlayback() {
  timers.forEach(clearTimeout);
  timers = [];
  sounding.forEach((n) => noteBus.noteOff(n, 'playback'));
  sounding.clear();
  if (st.playingId !== null) set({ playingId: null });
}

export function deleteTake(id: number) {
  if (st.playingId === id) stopPlayback();
  const wasKept = st.takes.find((x) => x.id === id)?.kept;
  set({ takes: st.takes.filter((x) => x.id !== id) });
  if (wasKept) saveKept(st.takes);
}

export function useRecorder() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => { listeners.delete(f); };
    },
    () => st,
  );
}
