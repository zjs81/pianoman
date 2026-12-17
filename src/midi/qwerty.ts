import { noteBus } from './noteBus';

/**
 * Computer-keyboard fallback, laid out like a piano:
 *   W E   T Y U   O P        <- black keys
 *  A S D F G H J K L ;      <- white keys, A = C
 * Z / X shift the octave down / up. Space = sustain pedal.
 */
const LAYOUT: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7,
  KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16,
};

export function qwertyNote(code: string, baseC: number): number | null {
  const off = LAYOUT[code];
  return off === undefined ? null : baseC + off;
}

let baseC = 60;
const down = new Map<string, number>();
const octaveListeners = new Set<(base: number) => void>();

export function onOctaveChange(fn: (base: number) => void) {
  octaveListeners.add(fn);
  return () => { octaveListeners.delete(fn); };
}
export const getQwertyBase = () => baseC;

/** Only text boxes take the keyboard; checkboxes, sliders and buttons shouldn't stop you playing. */
function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  if (t.tagName === 'INPUT') return !['checkbox', 'radio', 'range', 'button', 'submit'].includes((t as HTMLInputElement).type);
  return false;
}

export function installQwerty() {
  const onDown = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      baseC = Math.min(84, Math.max(36, baseC + (e.code === 'KeyZ' ? -12 : 12)));
      octaveListeners.forEach((fn) => fn(baseC));
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      noteBus.sustain(true, 'qwerty');
      return;
    }
    const note = qwertyNote(e.code, baseC);
    if (note === null || down.has(e.code)) return;
    down.set(e.code, note);
    noteBus.noteOn(note, 0.75, 'qwerty');
  };
  const onUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      noteBus.sustain(false, 'qwerty');
      return;
    }
    const note = down.get(e.code);
    if (note === undefined) return;
    down.delete(e.code);
    noteBus.noteOff(note, 'qwerty');
  };
  const onBlur = () => {
    down.forEach((note) => noteBus.noteOff(note, 'qwerty'));
    down.clear();
  };
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', onBlur);
  };
}
