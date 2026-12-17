/** A song as a list of timed notes. Times are in beats (quarter note = 1). */

export type Hand = 'L' | 'R';

export interface SongNote {
  midi: number;
  /** Start, in beats from the beginning of the song. */
  time: number;
  /** Length in beats. */
  dur: number;
  hand: Hand;
  /** 0..1, optional (defaults to 0.7). */
  vel?: number;
}

export interface Song {
  id: string;
  title: string;
  composer: string;
  /** Quarter notes per minute (the starting tempo). */
  bpm: number;
  /** Tempo changes, sorted by beat; the first should be at beat 0. Absent = constant bpm. */
  tempos?: { beat: number; bpm: number }[];
  beatsPerBar: number;
  /** Printed time signature, e.g. [6, 8]. Absent = derived from beatsPerBar (n/4). */
  timeSig?: [number, number];
  /** 1 = beginner, 2 = easy, 3 = intermediate. */
  difficulty: 1 | 2 | 3;
  notes: SongNote[];
  /** Where it came from: 'built-in' or the imported file name. */
  source?: string;
}
