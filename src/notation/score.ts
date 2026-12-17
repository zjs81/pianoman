/**
 * Notation model: a Song (timed notes) turned into bars of notes and rests that can be drawn
 * as sheet music. Produced by songToScore() in convert.ts; drawn by ScoreView.
 *
 * Conventions:
 *  - Beats are quarter notes (1 = quarter), counted from the start of the song, same as Song.
 *  - Right hand ('R') goes on the treble staff, left hand ('L') on the bass staff.
 *  - Every staff in every measure is filled exactly: the durations of its events add up to beatsPerBar.
 */
import type { Spelled } from '../music/spelling';

export type StaffName = 'treble' | 'bass';

/** Note values, VexFlow style: w = whole, h = half, q = quarter, 8 = eighth, 16 = sixteenth. */
export type NoteValue = 'w' | 'h' | 'q' | '8' | '16';

export interface ScoreNote {
  midi: number;
  spelled: Spelled;
  /** Accidental to print ('n' = natural sign), following the key signature and earlier notes in the bar. */
  shownAcc: '#' | 'b' | 'n' | null;
  /** This note continues (is tied) into the same pitch in the next event of this staff. */
  tieToNext: boolean;
}

export interface ScoreEvent {
  /** Start in beats from the beginning of the song (quantized). */
  beat: number;
  /** Length in beats (quantized). Equals the value below, with the dot if dotted. */
  beats: number;
  value: NoteValue;
  dotted: boolean;
  rest: boolean;
  /** Chord tones, low to high. Empty for a rest. */
  notes: ScoreNote[];
}

export interface ScoreMeasure {
  index: number; // 0-based
  startBeat: number;
  treble: ScoreEvent[];
  bass: ScoreEvent[];
}

export interface Score {
  /** Major key name as VexFlow writes key signatures: C G D A E B F# C# F Bb Eb Ab Db Gb Cb. */
  keySig: string;
  /** Printed time signature, e.g. [4, 4], [3, 4], [6, 8]. */
  timeSig: [number, number];
  beatsPerBar: number;
  measures: ScoreMeasure[];
}

/** One "wait for me" step: the keys that must be pressed together at a moment of the song. */
export interface PracticeStep {
  beat: number; // quantized, same grid as the score
  /** MIDI notes that start here in the hands being practised (deduplicated, sorted). */
  notes: number[];
  /** Measure index this step is in. */
  measure: number;
}
