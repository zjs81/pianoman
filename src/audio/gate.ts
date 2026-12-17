/**
 * Lets a practice screen say which notes are "right" right now, so wrong notes can be
 * kept silent (Settings → Mute wrong notes). Only one screen is active at a time.
 */
type Gate = (note: number) => boolean;

let gate: Gate | null = null;

/** Set the check for the current exercise; returns a function that removes it. */
export function setNoteGate(fn: Gate): () => void {
  gate = fn;
  return () => {
    if (gate === fn) gate = null;
  };
}

/** True if the note fits the current exercise (or no exercise is running). */
export function isNoteAllowed(note: number): boolean {
  return gate ? gate(note) : true;
}

/** Should the PC speakers play this key press? (Pure, so it can be tested without audio.) */
export function shouldPlay(
  e: { note: number; source: 'midi' | 'virtual' | 'qwerty' | 'playback' },
  settings: { soundSource: 'pc' | 'casio'; muteWrong: boolean },
): boolean {
  if (e.source === 'midi' && settings.soundSource === 'casio') return false;
  // practice: keep wrong notes silent if asked (the app's own playback always sounds)
  if (e.source !== 'playback' && settings.muteWrong && !isNoteAllowed(e.note)) return false;
  return true;
}
