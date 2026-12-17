import { useSyncExternalStore } from 'react';

/**
 * Practice history: what was practised each day, active practice time, a streak,
 * per-note mastery (drives fading hints) and timing results (rhythm / play-in-time).
 * Kept in localStorage.
 */

export type ActivityKind = 'reading' | 'octave' | 'rhythm' | 'song' | 'chords' | 'free' | 'sightread' | 'ear' | 'touch' | 'coord';

export interface Session {
  at: number; // epoch ms
  date: string; // local YYYY-MM-DD
  kind: ActivityKind;
  /** level id, rhythm level id or song id */
  ref?: string;
  accuracy?: number; // 0..1
  /** a first attempt on a later day with no warm-up (retention check) */
  cold?: boolean;
  /** 'repair' (wait for me), 'performance' (in time), 'firstread' (first pass of new music) */
  mode?: 'repair' | 'performance' | 'firstread';
  /** timing tendency for rhythm / in-time play, ms (+ = late) */
  meanDelta?: number;
  notes?: number;
}

export interface DayLog {
  ms: number; // active practice time
  byKind: Partial<Record<ActivityKind, number>>;
  /** practice notes played while keys/letters/fingers were being shown vs. with no help (independence) */
  assisted?: number;
  independent?: number;
}

export type Comfort = 'relaxed' | 'some tension' | 'discomfort';
export interface JournalEntry { trouble?: string; strategy?: string; tomorrow?: string; comfort?: Comfort }
export interface ReadPass { date: string; pitchClean: number; rhythmClean: number; total: number; stops: number }

export interface LogState {
  days: Record<string, DayLog>;
  sessions: Session[];
  /** per MIDI note: recent results, 1 = right first time and in good time, 0 = not (last 8) */
  mastery: Record<number, number[]>;
  lastSong?: { id: string; title: string; from: number; to: number };
  dailyGoalMin: number;
  journal?: Record<string, JournalEntry>;
  /** longest phrase echoed correctly, ever, and per day */
  echoBest?: number;
  echoByDay?: Record<string, number>;
  /** sight-reading passes per stage id (for readiness gates) */
  readPasses?: Record<number, ReadPass[]>;
  /** the sight-reading stage you're working at */
  readStage?: number;
  onboarded?: boolean;
  /** when hands-together mirroring was last noticed (YYYY-MM-DD), for the daily plan */
  mirrorNoticed?: { date: string; song?: string; slips: number };
}

const KEY = 'pianoman.log';
const MAX_SESSIONS = 400;
const RECENT = 8;

export const dateKey = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function load(): LogState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && s.days) return { sessions: [], mastery: {}, dailyGoalMin: 20, ...s };
  } catch {
    /* fall through */
  }
  return { days: {}, sessions: [], mastery: {}, dailyGoalMin: 20 };
}

let state: LogState = load();
const listeners = new Set<() => void>();
let saveTimer = 0;

function commit(next: LogState, saveNow = true) {
  state = next;
  listeners.forEach((fn) => fn());
  if (saveNow) persist();
  else if (!saveTimer) saveTimer = setTimeout(persist, 5000) as unknown as number;
}
function persist() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full: keep going in memory */
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', persist);
  document.addEventListener?.('visibilitychange', () => document.visibilityState === 'hidden' && persist());
}

export const getLog = () => state;
export function subscribeLog(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const useLog = () => useSyncExternalStore(subscribeLog, getLog);

/** For tests: replace the whole state. */
export function _resetLog(next?: Partial<LogState>) {
  state = { days: {}, sessions: [], mastery: {}, dailyGoalMin: 20, ...next };
}

// ---------------------------------------------------------------- activity

export function logActivity(s: Omit<Session, 'at' | 'date'> & { at?: number }) {
  const at = s.at ?? Date.now();
  const session: Session = { ...s, at, date: dateKey(new Date(at)) };
  commit({ ...state, sessions: [...state.sessions, session].slice(-MAX_SESSIONS) });
}

/** Add active practice time (called as you play). Saved lazily. */
export function addPracticeTime(ms: number, kind: ActivityKind, at = Date.now()) {
  if (ms <= 0) return;
  const d = dateKey(new Date(at));
  const day = state.days[d] ?? { ms: 0, byKind: {} };
  const next: DayLog = { ms: day.ms + ms, byKind: { ...day.byKind, [kind]: (day.byKind[kind] ?? 0) + ms } };
  commit({ ...state, days: { ...state.days, [d]: next } }, false);
}

export function setLastSong(lastSong: LogState['lastSong']) {
  commit({ ...state, lastSong });
}

export function setDailyGoal(min: number) {
  commit({ ...state, dailyGoalMin: Math.max(5, Math.min(120, Math.round(min))) });
}

export function minutesByDay(days: number, today = new Date()): { date: string; minutes: number }[] {
  const out: { date: string; minutes: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const k = dateKey(d);
    out.push({ date: k, minutes: (state.days[k]?.ms ?? 0) / 60000 });
  }
  return out;
}

/** Days in a row with at least `minMinutes` of practice, ending today (or yesterday if today isn't done yet). */
export function streak(today = new Date(), minMinutes = 3): { current: number; best: number } {
  const practised = (d: Date) => (state.days[dateKey(d)]?.ms ?? 0) >= minMinutes * 60000;
  let current = 0;
  const d = new Date(today);
  if (!practised(d)) d.setDate(d.getDate() - 1); // today still counts as "in progress"
  while (practised(d)) {
    current++;
    d.setDate(d.getDate() - 1);
  }
  // best: scan all logged days
  const keys = Object.keys(state.days).filter((k) => (state.days[k].ms ?? 0) >= minMinutes * 60000).sort();
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of keys) {
    const [y, m, dd] = k.split('-').map(Number);
    const cur = new Date(y, m - 1, dd);
    run = prev && Math.round((cur.getTime() - prev.getTime()) / 86400000) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = cur;
  }
  return { current, best: Math.max(best, current) };
}

export function sessionsOn(date: string) {
  return state.sessions.filter((s) => s.date === date);
}

// ---------------------------------------------------------------- mastery (fading hints)

/** Record one attempt at a note: ok = right first time and not too slow. */
export function recordAttempt(midi: number, ok: boolean) {
  const prev = state.mastery[midi] ?? [];
  const next = [...prev, ok ? 1 : 0].slice(-RECENT);
  commit({ ...state, mastery: { ...state.mastery, [midi]: next } }, false);
}

/** 0..1 confidence you know this note (0 until there are a few attempts). */
export function masteryOf(midi: number, s: LogState = state): number {
  const r = s.mastery[midi] ?? [];
  if (r.length < 4) return 0;
  return r.reduce((a, b) => a + b, 0) / r.length;
}

/**
 * Mastered = the last 5+ attempts were (nearly) all right. One mistake drops it below the line,
 * so its hints come back until you've got it again.
 */
export function isMastered(midi: number, s: LogState = state): boolean {
  const r = s.mastery[midi] ?? [];
  return r.length >= 5 && masteryOf(midi, s) >= 0.85 && r[r.length - 1] === 1;
}

export function masteredNotes(s: LogState = state): number[] {
  return Object.keys(s.mastery).map(Number).filter((m) => isMastered(m, s)).sort((a, b) => a - b);
}

// ---------------------------------------------------------------- independence, journal, ear, reading

/** Count one practice note as played with help showing or without. */
export function countAssist(assisted: boolean, at = Date.now()) {
  const d = dateKey(new Date(at));
  const day = state.days[d] ?? { ms: 0, byKind: {} };
  const next: DayLog = assisted ? { ...day, assisted: (day.assisted ?? 0) + 1 } : { ...day, independent: (day.independent ?? 0) + 1 };
  commit({ ...state, days: { ...state.days, [d]: next } }, false);
}

/** Share of practice notes played with no hints, over the last `days` days (null if no data). */
export function independenceShare(days = 7, today = new Date(), s: LogState = state): number | null {
  let a = 0;
  let i = 0;
  for (let k = 0; k < days; k++) {
    const d = new Date(today);
    d.setDate(d.getDate() - k);
    const day = s.days[dateKey(d)];
    a += day?.assisted ?? 0;
    i += day?.independent ?? 0;
  }
  return a + i ? i / (a + i) : null;
}

export function saveJournal(date: string, entry: JournalEntry) {
  commit({ ...state, journal: { ...(state.journal ?? {}), [date]: { ...(state.journal?.[date] ?? {}), ...entry } } });
}

export function recordEcho(length: number, passed: boolean, at = Date.now()) {
  if (!passed) return;
  const d = dateKey(new Date(at));
  const byDay = { ...(state.echoByDay ?? {}) };
  byDay[d] = Math.max(byDay[d] ?? 0, length);
  commit({ ...state, echoBest: Math.max(state.echoBest ?? 0, length), echoByDay: byDay });
}

export function recordReadPass(stageId: number, pass: ReadPass) {
  const all = { ...(state.readPasses ?? {}) };
  all[stageId] = [...(all[stageId] ?? []), pass].slice(-30);
  commit({ ...state, readPasses: all });
}

export function setReadStage(id: number) {
  commit({ ...state, readStage: id });
}

export function setOnboarded() {
  commit({ ...state, onboarded: true });
}

/** Most recent cold checks (first attempts on a later day), newest last. */
export function coldChecks(n = 8, s: LogState = state) {
  return s.sessions.filter((x) => x.cold).slice(-n);
}

/** Remember that the hands were mirroring each other (so the plan can suggest the drill). */
export function noteMirroring(slips: number, song?: string) {
  commit({ ...state, mirrorNoticed: { date: dateKey(), song, slips } });
}
