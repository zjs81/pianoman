/** The beginner sight-reading curriculum. */

export type ClefMode = 'treble' | 'bass' | 'grand';
export type Staff = 'treble' | 'bass';
export type LevelKind = 'single' | 'interval' | 'hands' | 'key' | 'octaves';
export type Track = 'reading' | 'octave';

export interface Level {
  id: number;
  /** Levels unlock in order within their track. Default 'reading'. */
  track?: Track;
  title: string;
  blurb: string;
  clef: ClefMode;
  kind: LevelKind;
  /**
   * Candidate notes. "C4" goes on the default staff for its pitch;
   * "C4@bass" forces a staff (used for ledger-line practice around middle C).
   * For 'hands' levels: pool = right hand, poolLH = left hand.
   */
  pool: string[];
  poolLH?: string[];
  /** For 'key' levels: key signatures to pick from. */
  keys?: string[];
  /** Max jump between consecutive notes in staff steps (keeps early levels tune-like). */
  maxLeap?: number;
  /** 'always' = letter names and key highlight shown; 'delayed' = only after a wrong try or a pause. */
  hints: 'always' | 'delayed';
  length: number;
  /** Average time per note (ms) needed for 3 stars. */
  targetMs: number;
}

const whites = (from: string, to: string): string[] => {
  const L = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const idx = (n: string) => +n.slice(-1) * 7 + L.indexOf(n[0]);
  const out: string[] = [];
  for (let i = idx(from); i <= idx(to); i++) out.push(`${L[i % 7]}${Math.floor(i / 7)}`);
  return out;
};

export const LEVELS: Level[] = [
  {
    id: 1, title: 'Middle C Position', blurb: 'Right hand, treble clef: C D E F G starting on middle C.',
    clef: 'treble', kind: 'single', pool: whites('C4', 'G4'), maxLeap: 4, hints: 'always', length: 16, targetMs: 2200,
  },
  {
    id: 2, title: 'Treble Octave', blurb: 'The whole octave from middle C up to C5.',
    clef: 'treble', kind: 'single', pool: whites('C4', 'C5'), maxLeap: 4, hints: 'always', length: 16, targetMs: 2000,
  },
  {
    id: 3, title: 'Bass Clef', blurb: 'Left hand, bass clef: C3 up to middle C.',
    clef: 'bass', kind: 'single', pool: whites('C3', 'C4'), maxLeap: 4, hints: 'always', length: 16, targetMs: 2200,
  },
  {
    id: 4, title: 'Grand Staff', blurb: 'Both clefs together, one note at a time.',
    clef: 'grand', kind: 'single', pool: whites('C3', 'C5'), maxLeap: 6, hints: 'delayed', length: 20, targetMs: 2000,
  },
  {
    id: 5, title: 'Ledger Lines', blurb: 'Notes above, below and between the staves, including middle C in both clefs.',
    clef: 'grand', kind: 'single',
    pool: ['A3@treble', 'B3@treble', 'C4@treble', 'C4@bass', 'D4@bass', 'E4@bass', 'A5', 'B5', 'C6', 'C2', 'D2', 'E2'],
    hints: 'delayed', length: 20, targetMs: 2400,
  },
  {
    id: 6, title: 'Full Range', blurb: 'Anywhere from C2 to C6. Time to fly!',
    clef: 'grand', kind: 'single', pool: whites('C2', 'C6'), hints: 'delayed', length: 24, targetMs: 1900,
  },
  {
    id: 7, title: 'Two at Once', blurb: 'Read stacked notes (2nds and 3rds) and play them together.',
    clef: 'treble', kind: 'interval', pool: whites('C4', 'C5'), hints: 'delayed', length: 16, targetMs: 2600,
  },
  {
    id: 8, title: 'Sharps & Flats', blurb: 'Black keys appear. ♯ = one key up, ♭ = one key down.',
    clef: 'treble', kind: 'single',
    pool: [...whites('C4', 'C5'), 'F#4', 'C#4', 'C#5', 'G#4', 'Bb4', 'Eb4', 'Ab4'],
    maxLeap: 5, hints: 'delayed', length: 20, targetMs: 2400,
  },
  {
    id: 9, title: 'Key Signatures', blurb: 'Sharps or flats at the start apply to every note on that letter.',
    clef: 'treble', kind: 'key', pool: whites('C4', 'C5'), keys: ['G', 'F'], maxLeap: 5, hints: 'delayed', length: 20, targetMs: 2300,
  },
  {
    id: 10, title: 'Hands Together', blurb: 'A note in each clef at the same time: left hand and right hand.',
    clef: 'grand', kind: 'hands', pool: whites('C4', 'G4'), poolLH: whites('C3', 'G3'), hints: 'delayed', length: 16, targetMs: 3000,
  },
];

// ---- "Find the Octave" track: the same letter lives in several octaves; read exactly which one.
LEVELS.push(
  {
    id: 101, track: 'octave', title: 'The C Ladder', blurb: 'Every C from the bottom of your keyboard to the top. Play the exact one.',
    clef: 'grand', kind: 'single', pool: ['C2', 'C3', 'C4@treble', 'C4@bass', 'C5', 'C6'], hints: 'delayed', length: 16, targetMs: 2600,
  },
  {
    id: 102, track: 'octave', title: 'Landmark Notes', blurb: 'The anchor notes good readers know instantly: lines, clef notes, and the Cs.',
    clef: 'grand', kind: 'single',
    pool: ['C2', 'G2', 'C3', 'F3', 'A3', 'C4@bass', 'C4@treble', 'E4', 'G4', 'C5', 'F5', 'C6'],
    hints: 'delayed', length: 20, targetMs: 2400,
  },
  {
    id: 103, track: 'octave', title: 'Octave Jumps', blurb: 'The same letter keeps coming back in a different octave. Read the octave, not just the letter!',
    clef: 'grand', kind: 'octaves', pool: whites('C2', 'C6'), hints: 'delayed', length: 20, targetMs: 2600,
  },
);

export const TRACKS: { id: Track; title: string; blurb: string }[] = [
  { id: 'reading', title: 'Note Reading', blurb: 'Read the note on the staff, find it on the keyboard. The music waits for you.' },
  { id: 'octave', title: 'Find the Octave', blurb: 'Every letter appears in several octaves. Learn exactly which key a note means, using middle C and the C ladder.' },
];

export const trackOf = (l: Level): Track => l.track ?? 'reading';
export const levelsIn = (t: Track) => LEVELS.filter((l) => trackOf(l) === t);
/** The level before / after this one in its track. */
export function prevInTrack(id: number): Level | undefined {
  const l = levelById(id);
  const list = levelsIn(trackOf(l));
  return list[list.indexOf(l) - 1];
}
export function nextInTrack(id: number): Level | undefined {
  const l = levelById(id);
  const list = levelsIn(trackOf(l));
  return list[list.indexOf(l) + 1];
}

export const levelById = (id: number) => LEVELS.find((l) => l.id === id)!;
