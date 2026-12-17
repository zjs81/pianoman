/**
 * How a note is *written* (letter + accidental + octave), as opposed to the key you press (MIDI number).
 * F#4 and Gb4 are the same key but sit on different staff lines.
 */

export type Letter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export type Acc = '' | '#' | 'b';

export interface Spelled {
  letter: Letter;
  acc: Acc;
  octave: number;
}

export const LETTERS: Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMI: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function toMidi(s: Spelled): number {
  const accSemi = s.acc === '#' ? 1 : s.acc === 'b' ? -1 : 0;
  return (s.octave + 1) * 12 + LETTER_SEMI[s.letter] + accSemi;
}

/** Diatonic step number (C4 = 28): one per staff line/space. */
export function diatonicIndex(s: Pick<Spelled, 'letter' | 'octave'>): number {
  return s.octave * 7 + LETTERS.indexOf(s.letter);
}

export function fromDiatonic(idx: number, acc: Acc = ''): Spelled {
  return { letter: LETTERS[((idx % 7) + 7) % 7], octave: Math.floor(idx / 7), acc };
}

/** Parse "C4", "F#3", "Bb5". */
export function parse(name: string): Spelled {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return { letter: m[1] as Letter, acc: (m[2] ?? '') as Acc, octave: +m[3] };
}

export function label(s: Spelled): string {
  return `${s.letter}${s.acc === '#' ? '♯' : s.acc === 'b' ? '♭' : ''}`;
}

/** VexFlow key string, e.g. "f#/4". */
export function vexKey(s: Spelled): string {
  return `${s.letter.toLowerCase()}${s.acc}/${s.octave}`;
}

/** Key signatures used in the curriculum: which letters are altered. */
export const KEY_SIGS: Record<string, Partial<Record<Letter, Acc>>> = {
  C: {},
  G: { F: '#' },
  F: { B: 'b' },
  D: { F: '#', C: '#' },
};
