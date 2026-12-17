/**
 * "How to play" instructions shown before each sight-reading level:
 * where to put your hands (with finger numbers) and how to approach the notes.
 * Finger numbers: 1 = thumb, 2 = index, 3 = middle, 4 = ring, 5 = pinky (same for both hands).
 */

export type GuideHand = 'L' | 'R';

export interface GuideDiagram {
  label: string;
  /** Keys with a finger on them. */
  fingers?: { note: string; hand: GuideHand; finger: 1 | 2 | 3 | 4 | 5 }[];
  /** Keys to point out without a finger (e.g. black keys, landmarks). */
  marks?: { note: string; text: string }[];
}

/** A note to show on a small grand staff, with a caption (used to link staff positions to keys). */
export interface StaffLandmark {
  note: string; // e.g. "C4"
  staff: 'treble' | 'bass';
  label: string; // e.g. "Middle C"
  sub?: string; // e.g. "3rd C from the left"
}

export interface LevelGuide {
  hands: string; // short summary, e.g. "Right hand"
  diagrams: GuideDiagram[];
  shift?: string;
  /** Optional staff picture showing where landmark notes sit. */
  staffPicture?: StaffLandmark[];
  steps: string[];
  tip?: string;
}

const pos = (hand: GuideHand, notes: string[], fingers: (1 | 2 | 3 | 4 | 5)[]) =>
  notes.map((note, i) => ({ note, hand, finger: fingers[i] }));

const RH_C = pos('R', ['C4', 'D4', 'E4', 'F4', 'G4'], [1, 2, 3, 4, 5]);
const LH_C = pos('L', ['C3', 'D3', 'E3', 'F3', 'G3'], [5, 4, 3, 2, 1]);

export const POSTURE = [
  'Sit facing middle C (the key with the orange dot), far enough back that your elbows are a little in front of your body.',
  'Curve your fingers as if you are holding a small ball. Play on the fingertips, not flat fingers.',
  'Keep wrists level and relaxed: not drooping below the keys, not raised high.',
  'Finger numbers: thumb = 1, index = 2, middle = 3, ring = 4, pinky = 5, on both hands.',
];

const C_LADDER: StaffLandmark[] = [
  { note: 'C2', staff: 'bass', label: 'C2', sub: '1st C (lowest key)' },
  { note: 'C3', staff: 'bass', label: 'C3', sub: '2nd C' },
  { note: 'C4', staff: 'treble', label: 'C4 = middle C', sub: '3rd C' },
  { note: 'C5', staff: 'treble', label: 'C5', sub: '4th C' },
  { note: 'C6', staff: 'treble', label: 'C6', sub: '5th C' },
];

export const LEVEL_GUIDES: Record<number, LevelGuide> = {
  1: {
    hands: 'Right hand',
    diagrams: [{ label: 'Right hand, C position', fingers: RH_C }],
    steps: [
      'Find middle C: it is the white key just left of the two black keys in the middle of your keyboard.',
      'Put your right thumb (1) on middle C, then let the other fingers rest on D, E, F, G. One finger per key: you will not need to move your hand.',
      'On the staff, middle C sits on its own short line below the treble staff. Each step up the staff (line → space → line) is the next white key up.',
      'Read the note, think which finger it is, then press. Speed comes later; aim for no mistakes first.',
    ],
    tip: 'Notes going up the staff = move right on the keyboard. Down the staff = move left.',
  },
  2: {
    hands: 'Right hand',
    shift: 'Move three white keys right',
    diagrams: [
      { label: 'Start with your thumb on middle C', fingers: RH_C },
      { label: 'For A, B or high C, move your thumb to F', fingers: pos('R', ['F4', 'G4', 'A4', 'B4', 'C5'], [1, 2, 3, 4, 5]) },
    ],
    steps: [
      'Begin in C position: right thumb on middle C.',
      'When a note above G comes up, slide your whole hand up (thumb onto F) instead of stretching.',
      'Landmarks on the treble staff: G is the line the treble clef curls around (2nd line from the bottom), and the C an octave above middle C is in the 3rd space.',
      'Slide back down to C position when the notes come back down.',
    ],
    tip: 'Watch for the next note while you play this one. That is the core skill of sight reading.',
  },
  3: {
    hands: 'Left hand',
    shift: 'Move three white keys right',
    diagrams: [
      { label: 'Start with your pinky on low C and thumb on G', fingers: LH_C },
      { label: 'For A, B or middle C, move your thumb to middle C', fingers: pos('L', ['F3', 'G3', 'A3', 'B3', 'C4'], [5, 4, 3, 2, 1]) },
    ],
    steps: [
      'Left hand now. Put your left pinky (5) on the C below middle C, and rest the other fingers on D, E, F, G. Your thumb (1) lands on G.',
      'The bass clef has two dots around the F line (2nd line from the top): that line is the F just below middle C.',
      'Middle C sits on its own short line just above the bass staff.',
      'For A, B and middle C, slide your hand up so your left thumb is on middle C.',
    ],
    tip: 'In the left hand, finger numbers go the other way: thumb (1) is on the right side of the hand.',
  },
  4: {
    hands: 'Both hands (one note at a time)',
    diagrams: [{ label: 'Both hands in C position', fingers: [...LH_C, ...RH_C] }],
    steps: [
      'Put both hands in C position: left pinky on low C (C3), right thumb on middle C (C4).',
      'Treble staff (top) notes = right hand. Bass staff (bottom) notes = left hand.',
      'Before each note, check which staff it is on first, then read the note.',
      'For A or B just below middle C, reach with your left thumb. For A, B or C above G, slide your right hand up.',
    ],
    tip: 'Only one note sounds at a time here, so keep the other hand resting quietly on its keys.',
  },
  5: {
    hands: 'Both hands',
    diagrams: [
      {
        label: 'High notes (right hand) and low notes (left hand)',
        fingers: [...pos('L', ['C2', 'D2', 'E2'], [5, 4, 3]), ...pos('R', ['A5', 'B5', 'C6'], [3, 4, 5])],
      },
      {
        label: 'Around middle C: same keys, written in either clef',
        marks: [
          { note: 'A3', text: 'A' },
          { note: 'B3', text: 'B' },
          { note: 'C4', text: 'Middle C' },
          { note: 'D4', text: 'D' },
          { note: 'E4', text: 'E' },
        ],
      },
    ],
    steps: [
      'Ledger lines are short extra lines above or below a staff. Count them like normal lines: line, space, line…',
      'Above the treble staff: A has 1 ledger line through it, B sits on top of it, high C has 2 lines. Play them with your right hand.',
      'Below the bass staff: F sits just under it, E has 1 ledger line through it, D hangs below that line, and low C has 2 lines. Play them with your left hand.',
      'Middle C can be written in either clef. It is one ledger line below the treble staff or one above the bass staff, but it is the same key!',
    ],
    tip: 'Notes between the staves (A, B, C, D, E around middle C) can belong to either hand: use whichever hand the staff says.',
  },
  6: {
    hands: 'Both hands, moving',
    diagrams: [
      {
        label: 'Use the Cs as landmarks: each one is just left of a pair of black keys',
        marks: ['C2', 'C3', 'C4', 'C5', 'C6'].map((n) => ({ note: n, text: n })),
      },
    ],
    steps: [
      'Notes can be anywhere from C2 to C6, so your hands will travel.',
      'Find the nearest landmark you know (middle C, treble G, bass F), then count up or down from it by lines and spaces.',
      'Move your hand to the area before you play, then press. Do not jump and hope!',
      'Right hand for the treble staff, left hand for the bass staff.',
    ],
    tip: 'Every C on the keyboard is to the left of a group of two black keys. Your eyes can find them without counting.',
  },
  7: {
    hands: 'Right hand',
    diagrams: [{ label: 'Right hand, C position: play two keys at once', fingers: RH_C }],
    steps: [
      'Two notes stacked on the staff are played together, at exactly the same time.',
      'A 2nd (notes touching: line and space) uses neighbouring fingers, such as 1+2 or 3+4.',
      'A 3rd (both on lines or both in spaces) skips one finger, such as 1+3, 2+4 or 3+5.',
      'Read the bottom note first, then see how far the top note is: next door (2nd) or one skip (3rd).',
    ],
    tip: 'Press both fingers down as one movement, from the hand, not one finger after the other.',
  },
  8: {
    hands: 'Right hand',
    diagrams: [
      {
        label: 'C position, plus the black keys you will meet',
        fingers: RH_C,
        marks: [
          { note: 'C#4', text: 'C♯' },
          { note: 'Eb4', text: 'E♭' },
          { note: 'F#4', text: 'F♯' },
          { note: 'G#4', text: 'G♯/A♭' },
          { note: 'Bb4', text: 'B♭' },
          { note: 'C#5', text: 'C♯' },
        ],
      },
    ],
    steps: [
      '♯ (sharp) = play the key just to the RIGHT (usually a black key).',
      '♭ (flat) = play the key just to the LEFT.',
      '♮ (natural) cancels a sharp or flat: go back to the white key.',
      'A sharp or flat lasts until the next bar line, even when the sign is not repeated.',
    ],
    tip: 'Use the same finger you would for the white note: e.g. F♯ is still played by finger 4 in C position.',
  },
  9: {
    hands: 'Right hand',
    diagrams: [
      {
        label: 'C position: key of G uses F♯, key of F uses B♭',
        fingers: RH_C,
        marks: [
          { note: 'F#4', text: 'F♯ in G' },
          { note: 'Bb4', text: 'B♭ in F' },
        ],
      },
    ],
    steps: [
      'Look at the start of the staff, right after the clef: that is the key signature.',
      'One ♯ on the F line = key of G: every F you see is played as F♯ (black key).',
      'One ♭ on the B line = key of F: every B is played as B♭.',
      'The signs are NOT repeated next to the notes. You have to remember them!',
    ],
    tip: 'Before you play the first note, say the key signature to yourself: "every F is sharp".',
  },
  10: {
    hands: 'Both hands together',
    diagrams: [{ label: 'Both hands in C position', fingers: [...LH_C, ...RH_C] }],
    steps: [
      'Left pinky on C3 and right thumb on middle C. Both hands stay in C position the whole time.',
      'Each beat has one note in each staff. Read them as a pair: bass note (left hand), then treble note (right hand).',
      'Press both keys at the same moment.',
      'Notice the finger numbers mirror each other: the thumbs are closest together.',
    ],
    tip: 'Go slowly. Reading two staves at once is a big step, and accuracy matters more than speed.',
  },
  101: {
    hands: 'Either hand',
    staffPicture: C_LADDER,
    diagrams: [], // the Cs glow on the big keyboard instead (a 4-octave picture is too small to read)
    steps: [
      'Middle C is home base: the 3rd C from the left on your Casio, written on one short line between the two staves.',
      'Going up: C5 sits in the 3rd space of the treble staff (counting up), and C6 has two short lines above the treble staff.',
      'Going down: C3 sits in the 2nd space of the bass staff, and C2 hangs below the bass staff on two short lines. It is the lowest key on your keyboard.',
      'Each C is an octave (8 white keys) from the next. On the staff, an octave is 7 steps: a C on a line jumps to a C in a space.',
    ],
    tip: 'Say it out loud as you play: "fourth C", "second C". Soon you\'ll see the octave instantly.',
  },
  102: {
    hands: 'Either hand',
    staffPicture: [
      { note: 'G2', staff: 'bass', label: 'G2', sub: 'bass bottom line' },
      { note: 'F3', staff: 'bass', label: 'F3', sub: 'bass clef dots' },
      { note: 'A3', staff: 'bass', label: 'A3', sub: 'bass top line' },
      { note: 'C4', staff: 'treble', label: 'Middle C', sub: 'between staves' },
      { note: 'E4', staff: 'treble', label: 'E4', sub: 'treble bottom line' },
      { note: 'G4', staff: 'treble', label: 'G4', sub: 'treble clef curl' },
      { note: 'F5', staff: 'treble', label: 'F5', sub: 'treble top line' },
    ],
    diagrams: [],
    steps: [
      'Outer lines: the treble staff runs from E4 (bottom line, just above middle C) to F5 (top line). The bass staff runs from G2 (bottom line) to A3 (top line, just below middle C).',
      'Clef notes: the treble clef curls around the G line (G4). The bass clef\'s two dots sit either side of the F line (F3).',
      'The Cs from the C Ladder are landmarks too: middle C between the staves, C5 in the treble\'s 3rd space, C3 in the bass\'s 2nd space.',
      'For any other note, find the nearest landmark and count steps (line, space, line…) up or down from it.',
    ],
    tip: 'Rule of thumb: the treble staff lives just above middle C, and the bass staff just below it.',
  },
  103: {
    hands: 'Either hand',
    staffPicture: C_LADDER,
    diagrams: [],
    steps: [
      'The same letter will come back in different octaves. E.g. G2, G3 and G5 look completely different on the staff.',
      'Ask three questions: which staff? Which C is nearest? How many steps from that C?',
      'Move your hand to the right part of the keyboard first, then press.',
      'Right letter but wrong octave? The app tells you how many octaves to move and which way.',
    ],
    tip: 'An octave up on the staff is always 7 steps: a note on a line moves to a space, and a space note moves to a line.',
  },
};
