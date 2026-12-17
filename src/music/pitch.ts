/** Pitch helpers. Notes are MIDI numbers (60 = middle C = C4). */

export const KEYBOARD_LOW = 36; // C2, lowest key on a 61-key Casio
export const KEYBOARD_HIGH = 96; // C7, highest key
export const MIDDLE_C = 60;

const NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK = new Set([1, 3, 6, 8, 10]);

export function isBlack(note: number): boolean {
  return BLACK.has(((note % 12) + 12) % 12);
}

export function octaveOf(note: number): number {
  return Math.floor(note / 12) - 1;
}

/** Letter + accidental without octave, e.g. "C#". */
export function pitchClassName(note: number): string {
  return NAMES_SHARP[((note % 12) + 12) % 12];
}

const NAMES_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);

/**
 * Letter name as a player would say it in a given key: flat keys use flats (D♭), others sharps (C♯).
 * Used for feedback like "That was D♭".
 */
export function pitchNameInKey(note: number, keySig = 'C'): string {
  const pc = ((note % 12) + 12) % 12;
  return FLAT_KEYS.has(keySig) ? NAMES_FLAT[pc] : NAMES_SHARP[pc].replace('#', '♯');
}

/** Scientific pitch name, e.g. 60 -> "C4", 61 -> "C#4". */
export function noteName(note: number): string {
  return `${pitchClassName(note)}${octaveOf(note)}`;
}

/** Tone.js-friendly name. */
export function toneName(note: number): string {
  return noteName(note);
}

/** Hue 0-360 for a pitch: low notes warm (red/orange), high notes cool (blue/violet). */
export function pitchHue(note: number, low = KEYBOARD_LOW, high = KEYBOARD_HIGH): number {
  const t = Math.min(1, Math.max(0, (note - low) / (high - low)));
  return 15 + t * 255;
}

/** Number of white keys in [low, high] inclusive. */
export function whiteKeyCount(low: number, high: number): number {
  let n = 0;
  for (let k = low; k <= high; k++) if (!isBlack(k)) n++;
  return n;
}

/** Index of the white key at or immediately left of `note` within the range. */
export function whiteIndex(note: number, low: number): number {
  let n = -1;
  for (let k = low; k <= note; k++) if (!isBlack(k)) n++;
  return n;
}

/** Note name with octave, spelled for the key: 73 in B♭ -> "D♭5". */
export function noteNameInKey(note: number, keySig = 'C'): string {
  return `${pitchNameInKey(note, keySig)}${octaveOf(note)}`;
}

/**
 * Feedback for a wrong note: what you played, what was wanted, and which way to go.
 * e.g. "That was D♭5. You need B♭4: go down 3 keys"
 *      "Right letter, wrong octave: that was B♭5, you need B♭4 (one octave down)"
 */
export function describeMiss(played: number, expected: number[], keySig = 'C'): string {
  if (!expected.length) return `That was ${noteNameInKey(played, keySig)}`;
  const target = expected.reduce((a, b) => (Math.abs(b - played) < Math.abs(a - played) ? b : a));
  const p = noteNameInKey(played, keySig);
  const t = noteNameInKey(target, keySig);
  const dir = target > played ? 'up' : 'down';
  const dist = Math.abs(target - played);
  if (dist % 12 === 0) {
    const oct = dist / 12;
    return `Right letter, wrong octave: that was ${p}, you need ${t} (${oct === 1 ? 'one octave' : `${oct} octaves`} ${dir})`;
  }
  return `That was ${p}. You need ${t}: go ${dir} ${dist} key${dist === 1 ? '' : 's'}`;
}
