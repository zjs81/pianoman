/**
 * Chord analysis output shared by the analyser (chords.ts) and the Chord Trainer UI.
 * Pitch classes: 0 = C, 1 = C#/Db, … 11 = B. Beats: quarter notes from the song start, like Song.
 */

export type QualityId =
  | 'maj' | 'min' | 'dim' | 'aug' | 'sus2' | 'sus4'
  | '7' | 'maj7' | 'm7' | 'dim7' | 'm7b5' | '6' | 'm6' | 'add9' | '5'
  // recognised when you play them (Free Play), not used for song analysis:
  | 'madd9' | 'add11' | '6/9' | 'm6/9'
  | '7sus4' | 'mMaj7' | 'augMaj7' | '7#5' | '7b5'
  | '9' | 'maj9' | 'm9' | '7b9' | '7#9' | '9sus4'
  | '11' | 'm11' | '7#11' | 'maj7#11'
  | '13' | 'maj13' | 'm13';

export interface Quality {
  id: QualityId;
  /** Semitones above the root, including 0, e.g. major = [0, 4, 7]. */
  intervals: number[];
  /** Symbol suffix: '' for major, 'm', '°', '+', 'sus2', 'sus4', '7', 'maj7', 'm7', '°7', 'ø7', '6', 'm6', 'add9', '5'. */
  suffix: string;
  /** Plain-English name for beginners, e.g. "major", "minor 7th". */
  label: string;
  /** One-line recipe for beginners, e.g. "root + 4 keys + 3 keys". */
  recipe: string;
}

export interface ChordSymbol {
  root: number; // pitch class
  quality: QualityId;
  /** Lowest sounding pitch class (equals root unless it's an inversion / slash chord). */
  bass: number;
  /** Display name spelled for the key, e.g. "B♭", "Gm7", "F/A", "E♭maj7". */
  name: string;
  /** Chord tones as pitch classes, root first (in interval order). */
  pcs: number[];
  /** Spelled note names of the chord tones in the same order, e.g. ["B♭", "D", "F"]. */
  noteNames: string[];
}

export interface ChordSegment {
  fromBeat: number;
  toBeat: number;
  /** null when nothing clear is sounding (silence, single melody notes only, ambiguous). */
  chord: ChordSymbol | null;
  /** 0..1, how well the notes fit the chord. */
  confidence: number;
  /** MIDI notes sounding at the start of the segment (both hands), low to high: the voicing used in the song. */
  voicing: number[];
}
