import { useSyncExternalStore } from 'react';

export type SoundSource = 'pc' | 'casio';
export type LabelMode = 'off' | 'c' | 'all';
export type HintMode = 'auto' | 'always' | 'never';

export interface Settings {
  /** Who makes the sound for notes played on the Casio. Virtual/QWERTY notes always use the PC. */
  soundSource: SoundSource;
  pianoVolume: number; // 0..1
  labels: LabelMode;
  reducedMotion: boolean;
  /** Note-name hints in sight-reading: 'auto' follows the level (on for early levels, after a mistake later). */
  hints: HintMode;
  /** Size of sheet music (1 = normal). */
  sheetZoom: number;
  /** Which hand(s) to practise in song practice. */
  practiceHands: 'R' | 'L' | 'both';
  /** How song chords are simplified: as written, playable (max an octave per hand), or one note per hand. */
  chordMode: 'full' | 'playable' | 'comfortable' | 'easy' | 'middleC' | 'middleCKey';
  /** Show suggested finger numbers and hand-position bands. */
  showFingers: boolean;
  /** In practice, wrong notes make no sound through the PC speakers. */
  muteWrong: boolean;
  /** record every lesson round automatically so you can hear yourself afterwards */
  autoRecord: boolean;
  /** Hints (glowing keys, letter names, finger numbers) fade for notes you've mastered. */
  hintFade: boolean;
  /** Timing: device + audio delay, measured by calibration (ms, + = your taps register late). */
  latencyMs: number;
  /** Metronome clicks during play-in-time and rhythm practice. */
  metronome: boolean;
  /** Free Play chord mode: the app plays a matching bass part to the chord you hold. */
  accompOn: boolean;
  accompStyle: 'bass' | 'bass5' | 'lowchord' | 'pulse' | 'oompah' | 'waltz' | 'alberti' | 'arpeggio';
  accompBpm: number;
  /** One key on its own plays a major chord (like a keyboard's one-finger chord mode). */
  accompOneKey: boolean;
  version?: number;
}

const KEY = 'pianoman.settings';

const defaults: Settings = {
  soundSource: 'pc',
  pianoVolume: 0.8,
  labels: 'all',
  hints: 'auto',
  sheetZoom: 1,
  practiceHands: 'R',
  chordMode: 'comfortable',
  showFingers: true,
  muteWrong: false,
  autoRecord: true,
  hintFade: true,
  latencyMs: 0,
  metronome: true,
  accompOn: false,
  accompStyle: 'bass5',
  accompBpm: 90,
  accompOneKey: false,
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
};

const VERSION = 2;

function load(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    // v2: 'comfortable' (max a 6th per hand) became the default; move people off the old default
    if ((stored.version ?? 1) < 2 && stored.chordMode === 'playable') stored.chordMode = 'comfortable';
    return { ...defaults, ...stored, version: VERSION };
  } catch {
    return defaults;
  }
}

let current = load();
const listeners = new Set<() => void>();

export function getSettings() {
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((fn) => fn());
}

export function subscribeSettings(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export const ZOOM_MIN = 0.7;
export const ZOOM_MAX = 2;
export function stepZoom(dir: 1 | -1) {
  const z = Math.round((current.sheetZoom + dir * 0.1) * 10) / 10;
  updateSettings({ sheetZoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) });
}

export function useSettings() {
  return useSyncExternalStore(subscribeSettings, getSettings);
}
