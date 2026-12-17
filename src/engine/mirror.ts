/**
 * Mirror-error detection for hands-together playing.
 *
 * The hands like to copy each other: moving one finger partly activates the same-numbered finger
 * of the other hand (homologous coupling), and the hands like to move in mirror image. Beginners
 * feel this strongly; practice builds the ability to keep the hands apart.
 *
 * Two kinds of slip are recognised:
 *  - 'finger':    one hand plays with the same finger NUMBER the other hand is using
 *                 (right hand on 5, left hand also uses 5 instead of the 1 the music needs)
 *  - 'direction': the hands should move the same way, but one moves the opposite way (mirror image)
 *
 * Pure logic: no DOM, no audio.
 */

import type { Hand } from '../songs/types';

export type MirrorKind = 'finger' | 'direction';
export type Finger = 1 | 2 | 3 | 4 | 5;

export interface Position { thumb: number; pinky: number }

const WHITE = new Set([0, 2, 4, 5, 7, 9, 11]);
const isWhite = (m: number) => WHITE.has(((m % 12) + 12) % 12);

/** The key under each finger (index 0 = finger 1) in a five-finger position. */
export function positionKeys(pos: Position): number[] {
  const dir = pos.pinky >= pos.thumb ? 1 : -1;
  const keys: number[] = [];
  let m = pos.thumb;
  // five neighbouring keys from the thumb towards the pinky (white keys; a black thumb counts as is)
  keys.push(m);
  while (keys.length < 5) {
    m += dir;
    if (isWhite(m)) keys.push(m);
  }
  return keys;
}

/** The key finger `f` rests on in this position. */
export const keyForFinger = (pos: Position, f: number) => positionKeys(pos)[Math.max(1, Math.min(5, f)) - 1];

/** Which finger rests on this key in this position (null if outside it). Black keys use the finger to their left/right. */
export function fingerForKey(pos: Position, midi: number): Finger | null {
  const keys = positionKeys(pos);
  const i = keys.indexOf(midi);
  if (i >= 0) return (i + 1) as Finger;
  // black key between two position keys: the finger nearer the thumb
  for (let k = 0; k < 4; k++) {
    const a = keys[k];
    const b = keys[k + 1];
    if ((midi > Math.min(a, b) && midi < Math.max(a, b))) return (k + 1) as Finger;
  }
  return null;
}

export interface MirrorInput {
  /** the key you pressed (that wasn't expected) */
  played: number;
  /** what each hand should play right now, with the finger the music asks for */
  expected: { hand: Hand; midi: number; finger: number | null }[];
  /** each hand's current five-finger position */
  positions: Partial<Record<Hand, Position>>;
  /** each hand's previous note (for direction mirroring) */
  previous?: Partial<Record<Hand, number>>;
}

export interface MirrorSlip {
  kind: MirrorKind;
  /** the hand that slipped */
  hand: Hand;
  /** the key it should have played */
  needed: number;
  neededFinger: number | null;
  /** the finger it used (finger slips) */
  usedFinger: number | null;
  /** the other hand's finger it copied (finger slips) */
  copiedFinger: number | null;
}

const other = (h: Hand): Hand => (h === 'R' ? 'L' : 'R');

/**
 * Was this wrong note one hand copying the other? Returns the slip, or null for an ordinary mistake.
 * Only applies when both hands have something to play at this moment.
 */
export function classifyMirror(inp: MirrorInput): MirrorSlip | null {
  const byHand = (h: Hand) => inp.expected.filter((e) => e.hand === h);
  if (!byHand('L').length || !byHand('R').length) return null;
  if (inp.expected.some((e) => e.midi === inp.played)) return null;

  // finger mirroring: the played key is where this hand's finger N sits, and the other hand plays with finger N
  for (const h of ['L', 'R'] as Hand[]) {
    const pos = inp.positions[h];
    if (!pos) continue;
    const used = fingerForKey(pos, inp.played);
    if (used === null) continue;
    const mine = byHand(h);
    const theirs = byHand(other(h));
    // which hand pressed it? A key inside only this hand's position is this hand's;
    // if both positions cover it, the hand whose notes are nearer
    const otherPos = inp.positions[other(h)];
    if (otherPos && fingerForKey(otherPos, inp.played) !== null) {
      const dMine = Math.min(...mine.map((e) => Math.abs(e.midi - inp.played)));
      const dTheirs = Math.min(...theirs.map((e) => Math.abs(e.midi - inp.played)));
      if (dMine > dTheirs) continue;
    }
    const copied = theirs.find((e) => e.finger === used);
    const target = mine.find((e) => e.finger !== used) ?? mine[0];
    if (copied && target && target.finger !== used) {
      return { kind: 'finger', hand: h, needed: target.midi, neededFinger: target.finger, usedFinger: used, copiedFinger: copied.finger };
    }
  }

  // direction mirroring: both hands should move the same way; one went the opposite way by about the same distance
  const prev = inp.previous ?? {};
  for (const h of ['L', 'R'] as Hand[]) {
    const mine = byHand(h);
    const theirs = byHand(other(h));
    const ph = prev[h];
    const po = prev[other(h)];
    if (mine.length !== 1 || theirs.length !== 1 || ph === undefined || po === undefined) continue;
    const want = mine[0].midi - ph;
    const otherMove = theirs[0].midi - po;
    const did = inp.played - ph;
    if (want === 0 || otherMove === 0 || Math.sign(want) !== Math.sign(otherMove)) continue;
    if (Math.sign(did) === -Math.sign(want) && Math.abs(Math.abs(did) - Math.abs(want)) <= 2) {
      return { kind: 'direction', hand: h, needed: mine[0].midi, neededFinger: mine[0].finger, usedFinger: null, copiedFinger: null };
    }
  }
  return null;
}

/**
 * Watches hands-together practice and says when mirroring looks like a pattern rather than a one-off:
 * at least `threshold` mirror slips within the last `window` two-hand steps.
 */
export class MirrorWatch {
  private steps: boolean[] = []; // per two-hand step: did a mirror slip happen?
  private dismissedAt = 0;
  total = 0;
  fingers = 0;
  directions = 0;
  constructor(private threshold = 2, private window = 30) {}

  /** a two-hand step finished (call once per step, after any slips) */
  step(slipped: boolean) {
    this.steps.push(slipped);
    if (this.steps.length > this.window) this.steps.shift();
  }

  slip(kind: MirrorKind) {
    this.total++;
    if (kind === 'finger') this.fingers++;
    else this.directions++;
  }

  /** recent slips in the window */
  recent(): number {
    return this.steps.filter(Boolean).length;
  }

  shouldSuggest(): boolean {
    return this.total - this.dismissedAt >= this.threshold && this.recent() >= Math.min(this.threshold, this.steps.length);
  }

  /** don't suggest again until `threshold` more slips */
  dismiss() {
    this.dismissedAt = this.total;
  }
}

/** A short, specific message for a slip. */
export function describeSlip(s: MirrorSlip, name: (m: number) => string): string {
  const handName = s.hand === 'L' ? 'left' : 'right';
  const otherName = s.hand === 'L' ? 'right' : 'left';
  if (s.kind === 'finger')
    return `Mirror slip: your ${handName} hand copied the ${otherName} hand's finger ${s.copiedFinger}. ${handName === 'left' ? 'Left' : 'Right'} hand needs finger ${s.neededFinger ?? '?'} on ${name(s.needed)}.`;
  return `Mirror slip: your ${handName} hand went the opposite way. Both hands move the same direction here: ${name(s.needed)}.`;
}
