/**
 * Automatic piano fingering.
 *
 * Each hand is fingered independently over its own sequence of onsets (the set of that
 * hand's notes at one quantized beat, as in practiceSteps). The search is a Viterbi
 * (dynamic programming) pass over candidate states per onset.
 *
 * Physical model
 * - Keys map to a white-key coordinate: white keys are consecutive integers, a black key
 *   sits halfway between its neighbours (C=0, C#=0.5, D=1, ...).
 * - The left hand is mirrored (x = -white) so both hands share one model: the thumb is
 *   finger 1 at the low end of x and the pinky finger 5 at the high end.
 * - A hand position is an integer anchor `a` (the thumb's resting white key). At rest,
 *   finger f lies over a + f - 1. Playing a note x with finger f costs nothing when it is
 *   within half a white key of that finger's rest (so black keys are reachable), and a
 *   convex stretch cost beyond that.
 *
 * State per onset: (anchor, fingers for the onset's notes). For each anchor only the
 * cheapest finger assignments are kept (chords: increasing fingers in x order, i.e. RH
 * lowest note -> lowest finger, LH lowest note -> highest finger).
 *
 * Costs
 * - local: stretch beyond a finger's rest, thumb/pinky on a black key, a tiny centring
 *   term to break ties deterministically.
 * - transition: a hand-position change costs a base amount plus a per-white-key amount;
 *   a shift that is a conventional thumb-under / finger-over crossing gets a discount;
 *   the same finger on a different key in consecutive onsets is penalised, and so (less)
 *   is a repeated key changing finger.
 */
import type { Hand, Song } from '../songs/types';
import { quantize } from './convert';
import { fingerKey, type Finger, type Fingering, type HandZone } from './fingering.types';

// --- tuning --------------------------------------------------------------------------
const STRETCH_LIN = 1;
const STRETCH_SQ = 0.75;
const INNER_LIN = 3;
const INNER_SQ = 1;
const THUMB_BLACK = 1.5;
const PINKY_BLACK = 1;
const CENTRE = 0.05;
const SHIFT_BASE = 3;
const SHIFT_PER_KEY = 0.5;
const CROSSING_DISCOUNT = 1.5;
const SAME_FINGER = 3;
const REPEAT_CHANGE = 1;
const EPS = 1e-9;

// --- key geometry --------------------------------------------------------------------
const PC_TO_WHITE = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
const WHITE_TO_PC = [0, 2, 4, 5, 7, 9, 11];

/** White-key coordinate of a MIDI note (C=0, C#=0.5, D=1 ... within each octave of 7). */
export function whitePos(midi: number): number {
  const oct = Math.floor(midi / 12);
  return oct * 7 + PC_TO_WHITE[((midi % 12) + 12) % 12];
}

/** MIDI note of an integer white-key coordinate. */
function whiteToMidi(w: number): number {
  const oct = Math.floor(w / 7);
  return oct * 12 + WHITE_TO_PC[w - oct * 7];
}

const isBlack = (x: number) => Math.abs(x - Math.round(x)) > EPS;

// --- per-onset candidates ------------------------------------------------------------
interface Onset {
  beat: number;
  /** Distinct MIDI notes, sorted so that x (mirrored coordinate) ascends. */
  midis: number[];
  xs: number[];
  maxDur: number;
}

interface State {
  anchor: number;
  /** Finger per note, parallel to onset.midis. */
  fingers: Finger[];
  local: number;
}

/** All increasing k-subsets of fingers 1..5. */
const COMBOS: Finger[][][] = [[[]]];
for (let k = 1; k <= 5; k++) {
  const out: Finger[][] = [];
  const rec = (start: number, acc: Finger[]) => {
    if (acc.length === k) {
      out.push(acc.slice());
      return;
    }
    for (let f = start; f <= 5; f++) {
      acc.push(f as Finger);
      rec(f + 1, acc);
      acc.pop();
    }
  };
  rec(1, []);
  COMBOS.push(out);
}

/**
 * Cost of a finger assignment for one onset in position `anchor`. Only the thumb (below
 * its rest) and the pinky (above its rest) stretch cheaply; inner fingers must stay near
 * their rest. When a chord spans thumb to pinky, the inner fingers' rests are spread
 * evenly between the outer notes (a stretched hand).
 */
function comboCost(xs: number[], combo: Finger[], anchor: number): number {
  const k = xs.length;
  const spread = k >= 3 && combo[0] === 1 && combo[k - 1] === 5;
  let c = 0;
  for (let i = 0; i < k; i++) {
    const x = xs[i];
    const f = combo[i];
    const rest =
      spread && i > 0 && i < k - 1 ? xs[0] + ((f - 1) / 4) * (xs[k - 1] - xs[0]) : anchor + f - 1;
    const d = x - rest;
    const e = Math.abs(d) - 0.5;
    if (e > 0) {
      const outward = (f === 1 && d < 0) || (f === 5 && d > 0);
      c += outward ? STRETCH_LIN * e + STRETCH_SQ * e * e : INNER_LIN * e + INNER_SQ * e * e;
    }
    if (isBlack(x)) {
      if (f === 1) c += THUMB_BLACK;
      else if (f === 5) c += PINKY_BLACK;
    }
  }
  return c;
}

/** Fingers for more than five notes: spread 1..5 over them (duplicates unavoidable). */
function interpolated(k: number): Finger[] {
  return Array.from({ length: k }, (_, i) => (1 + Math.round((i * 4) / (k - 1))) as Finger);
}

function candidates(on: Onset): State[] {
  const xs = on.xs;
  const lo = xs[0];
  const hi = xs[xs.length - 1];
  let aMin = Math.floor(hi) - 7;
  let aMax = Math.ceil(lo) + 1;
  if (aMin > aMax) {
    // Wider than any hand: anchor near the low end and stretch.
    aMin = Math.floor(lo) - 1;
    aMax = Math.ceil(lo) + 1;
  }
  const centre = (lo + hi) / 2;
  const combos = xs.length <= 5 ? COMBOS[xs.length] : [interpolated(xs.length)];
  const states: State[] = [];
  for (let a = aMin; a <= aMax; a++) {
    let best = Infinity;
    const costs: number[] = [];
    for (const combo of combos) {
      const c = comboCost(xs, combo, a);
      costs.push(c);
      if (c < best) best = c;
    }
    const tie = CENTRE * Math.abs(centre - (a + 2));
    combos.forEach((combo, i) => {
      if (costs[i] <= best + EPS) states.push({ anchor: a, fingers: combo, local: best + tie });
    });
  }
  return states;
}

function transitionCost(prev: Onset, ps: State, cur: Onset, cs: State): number {
  let c = 0;
  // Same finger on a different key, in consecutive onsets.
  for (let i = 0; i < cs.fingers.length; i++) {
    const f = cs.fingers[i];
    const j = ps.fingers.indexOf(f);
    if (j >= 0 && prev.midis[j] !== cur.midis[i]) c += SAME_FINGER;
    // A repeated key played with a different finger (finger substitution).
    const r = prev.midis.indexOf(cur.midis[i]);
    if (r >= 0 && ps.fingers[r] !== f) c += REPEAT_CHANGE;
  }
  if (ps.anchor !== cs.anchor) {
    let shift = SHIFT_BASE + SHIFT_PER_KEY * Math.abs(cs.anchor - ps.anchor);
    if (prev.xs.length === 1 && cur.xs.length === 1) {
      const step = cur.xs[0] - prev.xs[0];
      const f1 = ps.fingers[0];
      const f2 = cs.fingers[0];
      const small = Math.abs(step) <= 2 + EPS;
      // Thumb under (moving towards the pinky side) or finger over (towards the thumb side).
      if (small && step > 0 && f2 === 1 && f1 >= 2 && f1 <= 4) shift -= CROSSING_DISCOUNT;
      else if (small && step < 0 && f1 === 1 && f2 >= 2 && f2 <= 4) shift -= CROSSING_DISCOUNT;
    }
    c += shift;
  }
  return c;
}

interface HandResult {
  onsets: Onset[];
  path: State[];
}

function fingerHand(onsets: Onset[]): HandResult {
  if (onsets.length === 0) return { onsets, path: [] };
  const cands = onsets.map(candidates);
  let score = cands[0].map((s) => s.local);
  const back: Int32Array[] = [new Int32Array(cands[0].length).fill(-1)];
  for (let t = 1; t < onsets.length; t++) {
    const prevC = cands[t - 1];
    const curC = cands[t];
    const next = new Array<number>(curC.length);
    const bp = new Int32Array(curC.length);
    for (let j = 0; j < curC.length; j++) {
      let best = Infinity;
      let arg = 0;
      for (let i = 0; i < prevC.length; i++) {
        const v = score[i] + transitionCost(onsets[t - 1], prevC[i], onsets[t], curC[j]);
        if (v < best - EPS) {
          best = v;
          arg = i;
        }
      }
      next[j] = best + curC[j].local;
      bp[j] = arg;
    }
    score = next;
    back.push(bp);
  }
  let arg = 0;
  for (let j = 1; j < score.length; j++) if (score[j] < score[arg] - EPS) arg = j;
  const path: State[] = new Array(onsets.length);
  for (let t = onsets.length - 1; t >= 0; t--) {
    path[t] = cands[t][arg];
    arg = back[t][arg];
  }
  return { onsets, path };
}

function buildOnsets(song: Song, hand: Hand, grid: number): Onset[] {
  const byBeat = new Map<number, { midis: Set<number>; maxDur: number }>();
  for (const n of song.notes) {
    if (n.hand !== hand) continue;
    const beat = quantize(n.time, grid);
    let g = byBeat.get(beat);
    if (!g) byBeat.set(beat, (g = { midis: new Set(), maxDur: 0 }));
    g.midis.add(n.midi);
    if (n.dur > g.maxDur) g.maxDur = n.dur;
  }
  const sign = hand === 'R' ? 1 : -1;
  return [...byBeat.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([beat, g]) => {
      const midis = [...g.midis].sort((a, b) => sign * (a - b));
      return { beat, midis, xs: midis.map((m) => sign * whitePos(m)), maxDur: g.maxDur };
    });
}

function zonesFor(hand: Hand, res: HandResult): HandZone[] {
  const { onsets, path } = res;
  const sign = hand === 'R' ? 1 : -1;
  const zones: HandZone[] = [];
  let start = 0;
  for (let t = 1; t <= onsets.length; t++) {
    if (t < onsets.length && path[t].anchor === path[start].anchor) continue;
    const a = path[start].anchor;
    // Outer keys: rest keys unless the thumb/pinky actually reach beyond them.
    let thumbX = a;
    let thumbMidi = whiteToMidi(sign * a);
    let pinkyX = a + 4;
    let pinkyMidi = whiteToMidi(sign * (a + 4));
    for (let k = start; k < t; k++) {
      const st = path[k];
      const on = onsets[k];
      st.fingers.forEach((f, i) => {
        const x = on.xs[i];
        if (f === 1 && x < thumbX - EPS) {
          thumbX = x;
          thumbMidi = on.midis[i];
        } else if (f === 5 && x > pinkyX + EPS) {
          pinkyX = x;
          pinkyMidi = on.midis[i];
        }
      });
    }
    const last = onsets[t - 1];
    zones.push({
      hand,
      fromBeat: onsets[start].beat,
      toBeat: t < onsets.length ? onsets[t].beat : last.beat + last.maxDur,
      thumb: thumbMidi,
      pinky: pinkyMidi,
    });
    start = t;
  }
  return zones;
}

/** Suggest a finger for every note and the hand positions (zones) over time. */
export function computeFingering(song: Song, opts?: { grid?: number }): Fingering {
  const grid = opts?.grid ?? 0.25;
  const fingers = new Map<string, Finger>();
  const zones: HandZone[] = [];
  for (const hand of ['R', 'L'] as Hand[]) {
    const res = fingerHand(buildOnsets(song, hand, grid));
    res.onsets.forEach((on, t) => {
      on.midis.forEach((m, i) => fingers.set(fingerKey(hand, on.beat, m), res.path[t].fingers[i]));
    });
    zones.push(...zonesFor(hand, res));
  }
  zones.sort((a, b) => a.fromBeat - b.fromBeat || (a.hand < b.hand ? -1 : a.hand > b.hand ? 1 : 0));
  return { fingers, zones };
}
