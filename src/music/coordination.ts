/**
 * Hand-independence lesson: short graded drills that teach the hands NOT to copy each other.
 *
 * Order (from piano pedagogy and motor-control research on bimanual coupling):
 *  1. Mirror motion: the hands move in opposite directions with the SAME finger numbers.
 *     This is what the hands want to do anyway: a comfortable start.
 *  2. Parallel motion: both hands move the same way, so the finger numbers DIFFER
 *     (right 1 with left 5). This is the skill that fixes the slip.
 *  3. Unmatched fingers: jumps between pairs like right 5 + left 1, with the pair you slipped on
 *     coming up most often.
 *  4. One hand still: one hand holds a note while the other moves.
 *  5. Your trouble spot: the bars where it happened, slowly, hands together.
 *
 * Built from the hand positions you were actually using, so the drills transfer straight back.
 */

import type { Hand, Song, SongNote } from '../songs/types';
import { keyForFinger, type Position } from '../engine/mirror';

export interface CoordStep {
  id: string;
  title: string;
  /** why this step helps */
  why: string;
  /** what to focus on while playing */
  tip: string;
  song: Song;
  /** finger for each note: key `${hand}:${time}:${midi}` */
  fingers: Map<string, number>;
  /** notes that must keep sounding while the other hand moves */
  holds: { hand: Hand; midi: number; from: number; to: number }[];
}

export interface CoordInput {
  R: Position;
  L: Position;
  /** the finger pair you slipped on most (right finger, left finger it should have been / was) */
  slipPair?: { R: number; L: number };
  /** the bars you slipped in, as a small song (both hands, starting at beat 0) */
  trouble?: { title: string; notes: SongNote[]; beatsPerBar: number; fingers?: Map<string, number> };
}

/** Default: both hands in C position around middle C. */
export const C_POSITIONS: { R: Position; L: Position } = { R: { thumb: 60, pinky: 67 }, L: { thumb: 55, pinky: 48 } };

const fk = (hand: Hand, time: number, midi: number) => `${hand}:${time}:${midi}`;

function makeStep(id: string, title: string, why: string, tip: string, notes: (SongNote & { finger: number })[], holds: CoordStep['holds'] = [], beatsPerBar = 4): CoordStep {
  const fingers = new Map<string, number>();
  for (const n of notes) fingers.set(fk(n.hand, n.time, n.midi), n.finger);
  return {
    id,
    title,
    why,
    tip,
    song: {
      id: `coord-${id}`,
      title,
      composer: 'Hand independence',
      bpm: 60,
      beatsPerBar,
      difficulty: 1,
      notes: notes.map(({ finger: _f, ...n }) => n),
    },
    fingers,
    holds,
  };
}

export function buildCoordLesson(inp: CoordInput = C_POSITIONS): CoordStep[] {
  const R = (f: number) => keyForFinger(inp.R, f);
  const L = (f: number) => keyForFinger(inp.L, f);
  const steps: CoordStep[] = [];
  const both = (time: number, dur: number, rf: number, lf: number) => [
    { hand: 'R' as Hand, midi: R(rf), time, dur, finger: rf },
    { hand: 'L' as Hand, midi: L(lf), time, dur, finger: lf },
  ];

  // 1. mirror motion: same finger numbers, opposite directions
  const up = [1, 2, 3, 4, 5, 4, 3, 2, 1];
  steps.push(
    makeStep(
      'mirror',
      'Mirror warm-up',
      'Your hands like to copy each other. Here that is exactly right: both hands play the SAME finger number at the same time, moving apart and back together.',
      'Say the finger numbers out loud: "1, 2, 3, 4, 5…". Keep both hands loose and even.',
      up.flatMap((f, i) => both(i, i === up.length - 1 ? 4 : 1, f, f)),
    ),
  );

  // 2. parallel motion: same direction, different finger numbers
  const rUp = [1, 2, 3, 4, 5, 4, 3, 2, 1];
  steps.push(
    makeStep(
      'parallel',
      'Same direction, different fingers',
      'Now both hands move the SAME way, so the finger numbers are different: when the right hand uses 1, the left uses 5. This is the skill that stops the copying.',
      'Watch the left hand: its numbers count DOWN while the right hand counts up. Go slowly, the music waits.',
      rUp.flatMap((f, i) => both(i, i === rUp.length - 1 ? 4 : 1, f, 6 - f)),
    ),
  );

  // 3. unmatched pairs, with your slip pair most often
  const slip = inp.slipPair ?? { R: 5, L: 1 };
  const pairs: [number, number][] = [
    [slip.R, slip.L],
    [1, 5],
    [slip.R, slip.L],
    [4, 2],
    [2, 4],
    [slip.R, slip.L],
    [3, 3],
    [5, 1],
    [1, 5],
    [slip.R, slip.L],
  ];
  steps.push(
    makeStep(
      'pairs',
      'Fingers that don\'t match',
      `Jumps between finger pairs where the numbers differ. The pair you slipped on (right ${slip.R} with left ${slip.L}) comes up most.`,
      'Before each one, look at BOTH finger numbers and find both keys, then press together. Accuracy first, speed later.',
      pairs.flatMap(([rf, lf], i) => both(i * 2, 2, rf, lf)),
      [],
    ),
  );

  // 4. one hand still while the other moves
  const holdNotes: (SongNote & { finger: number })[] = [];
  const holds: CoordStep['holds'] = [];
  const moveBar = (bar: number, holdHand: Hand, holdFinger: number, moveFingers: number[]) => {
    const t = bar * 4;
    const moveHand: Hand = holdHand === 'L' ? 'R' : 'L';
    const hk = holdHand === 'L' ? L(holdFinger) : R(holdFinger);
    holdNotes.push({ hand: holdHand, midi: hk, time: t, dur: 4, finger: holdFinger });
    holds.push({ hand: holdHand, midi: hk, from: t, to: t + 4 });
    moveFingers.forEach((f, i) => holdNotes.push({ hand: moveHand, midi: moveHand === 'L' ? L(f) : R(f), time: t + i, dur: 1, finger: f }));
  };
  moveBar(0, 'L', 5, [1, 2, 3, 4]);
  moveBar(1, 'R', 5, [1, 2, 3, 4]);
  moveBar(2, 'L', 1, [5, 4, 3, 2]);
  moveBar(3, 'R', 1, [5, 4, 3, 2]);
  steps.push(
    makeStep(
      'hold',
      'One hand still',
      'One hand holds its note for the whole bar while the other hand plays four notes. Keeping the still hand still teaches the hands to work separately.',
      'Keep the held key down until the next bar. The moving hand should feel light; the still hand relaxed, not pressing harder.',
      holdNotes,
      holds,
    ),
  );

  // 5. back to the music
  if (inp.trouble && inp.trouble.notes.length) {
    const fingers = new Map<string, number>();
    const notes = inp.trouble.notes.map((n) => {
      const f = inp.trouble!.fingers?.get(fk(n.hand, n.time, n.midi)) ?? null;
      return { ...n, finger: f ?? 0 };
    });
    const step = makeStep(
      'trouble',
      `Back to ${inp.trouble.title}`,
      'The bars where your hands copied each other. Same idea: read both finger numbers before you play.',
      'Slowly. If a hand slips, stop, say both finger numbers, and play just that moment again.',
      notes,
      [],
      inp.trouble.beatsPerBar,
    );
    for (const n of notes) if (n.finger) fingers.set(fk(n.hand, n.time, n.midi), n.finger);
    step.fingers = fingers;
    steps.push(step);
  }
  return steps;
}

/** Steps for the wait-for-you judge: notes grouped by onset, with each note's hand. */
export function coordSteps(step: CoordStep): { beat: number; notes: number[]; hands: Map<number, Hand> }[] {
  const by = new Map<number, Map<number, Hand>>();
  for (const n of step.song.notes) {
    const m = by.get(n.time) ?? new Map<number, Hand>();
    m.set(n.midi, n.hand);
    by.set(n.time, m);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([beat, hands]) => ({ beat, notes: [...hands.keys()], hands }));
}
