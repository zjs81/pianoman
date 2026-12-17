/**
 * Fingering output shared by the fingering algorithm (fingering.ts) and the displays
 * (sheet music finger numbers, key badges, hand-position bands on the keyboard).
 *
 * Fingers: 1 = thumb, 2 = index, 3 = middle, 4 = ring, 5 = pinky (both hands).
 * Beats are quantized onsets on the same grid as convert.ts (quantize(time, grid)).
 */
import type { Hand } from '../songs/types';

export type Finger = 1 | 2 | 3 | 4 | 5;

/** Key for looking up a note's finger: `${hand}:${beat}:${midi}` with beat = quantized onset. */
export const fingerKey = (hand: Hand, beat: number, midi: number) => `${hand}:${beat}:${midi}`;

/** Where one hand rests for a stretch of the song. */
export interface HandZone {
  hand: Hand;
  /** Quantized beat this position starts at (inclusive) … and ends at (exclusive). */
  fromBeat: number;
  toBeat: number;
  /** MIDI of the key under finger 1 and under finger 5 (thumb and pinky) in this position. */
  thumb: number;
  pinky: number;
}

export interface Fingering {
  fingers: Map<string, Finger>;
  /** Sorted by fromBeat within each hand; zones of one hand do not overlap. */
  zones: HandZone[];
}
