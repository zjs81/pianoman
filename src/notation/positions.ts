import type { Hand, Song } from '../songs/types';
import { quantize } from './convert';
import { fingerKey, type Finger, type Fingering, type HandZone } from './fingering.types';

/**
 * Beginner fingering in strict five-finger positions.
 *
 * A hand position is exactly 5 neighbouring white keys, one finger each (right hand: thumb on
 * the lowest; left hand: thumb on the highest). Black keys between them are played by the
 * finger next to them. Every note must fit inside the current position; if it doesn't, the
 * hand MOVES (the band on the keyboard slides) rather than stretching. So a finger number
 * always matches the band: thumb = 1, then 2, 3, 4, 5 counting along it.
 *
 * Onsets that can't fit in 5 keys (wide chords) keep the fingers from `fallback`.
 */

const WHITE_IN_OCTAVE = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
const WHITE_SEMIS = [0, 2, 4, 5, 7, 9, 11];

/** White-key position: C4 = 28, C#4 = 28.5, D4 = 29 … */
export function whiteIndex(midi: number): number {
  const octave = Math.floor(midi / 12) - 1;
  return octave * 7 + WHITE_IN_OCTAVE[((midi % 12) + 12) % 12];
}
export function whiteToMidi(w: number): number {
  const octave = Math.floor(w / 7);
  return (octave + 1) * 12 + WHITE_SEMIS[((w % 7) + 7) % 7];
}

/** Finger for a key `k` white-steps from the thumb (0..4; black keys at x.5 take the next finger). */
function fingerFor(k: number): Finger {
  const f = Math.floor(k + 1e-9) + 1 + (k % 1 > 0.25 ? 1 : 0);
  return Math.max(1, Math.min(5, f)) as Finger;
}

interface Onset { beat: number; end: number; notes: number[] }

function onsets(song: Song, hand: Hand, grid: number): Onset[] {
  const m = new Map<number, Onset>();
  for (const n of song.notes) {
    if (n.hand !== hand) continue;
    const b = quantize(n.time, grid);
    const o = m.get(b) ?? { beat: b, end: b, notes: [] };
    if (!o.notes.includes(n.midi)) o.notes.push(n.midi);
    o.end = Math.max(o.end, b + n.dur);
    m.set(b, o);
  }
  return [...m.values()].sort((a, b) => a.beat - b.beat);
}

/** Thumb positions (white index) where every note of the onset fits, in [0, 4] steps from the thumb. */
function candidates(o: Onset, hand: Hand): number[] {
  const ps = o.notes.map(whiteIndex);
  const lo = Math.min(...ps);
  const hi = Math.max(...ps);
  const out: number[] = [];
  if (hand === 'R') for (let a = Math.ceil(hi - 4); a <= Math.floor(lo); a++) out.push(a);
  else for (let a = Math.ceil(hi); a <= Math.floor(lo + 4); a++) out.push(a);
  // a thumb resting on a black key isn't a position: anchors are white keys (integers) already
  return out.filter((a) => {
    const fs = o.notes.map((m) => fingerFor(hand === 'R' ? whiteIndex(m) - a : a - whiteIndex(m)));
    return new Set(fs).size === fs.length; // a chord needs different fingers
  });
}

const stepsFromThumb = (m: number, a: number, hand: Hand) => (hand === 'R' ? whiteIndex(m) - a : a - whiteIndex(m));

export function positionFingering(song: Song, fallback: Fingering, grid = 0.25): Fingering {
  const fingers = new Map(fallback.fingers);
  const zones: HandZone[] = [];

  for (const hand of ['L', 'R'] as Hand[]) {
    const os = onsets(song, hand, grid);
    if (!os.length) continue;
    const cands = os.map((o) => candidates(o, hand));

    // Viterbi: cost of a note set in a position (prefer the hand centred on its notes),
    // plus a cost for each move (bigger moves cost more). Onsets with no fit break the chain.
    type Cell = { cost: number; prev: number };
    const table: Map<number, Cell>[] = [];
    for (let i = 0; i < os.length; i++) {
      const here = new Map<number, Cell>();
      for (const a of cands[i]) {
        const ks = os[i].notes.map((m) => stepsFromThumb(m, a, hand));
        const centre = Math.abs(ks.reduce((x, y) => x + y, 0) / ks.length - 2) * 0.05;
        const thumbOnBlack = ks.some((k) => k < 0.25 && k % 1 > 0.25) ? 0.5 : 0;
        const local = centre + thumbOnBlack;
        let best: Cell = { cost: local, prev: NaN };
        const before = i > 0 ? table[i - 1] : null;
        if (before && before.size) {
          best = { cost: Infinity, prev: NaN };
          for (const [pa, cell] of before) {
            const move = pa === a ? 0 : 2.5 + 0.5 * Math.abs(pa - a);
            const c = cell.cost + move + local;
            if (c < best.cost) best = { cost: c, prev: pa };
          }
        }
        here.set(a, best);
      }
      table.push(here);
    }

    // walk back
    const choice: (number | null)[] = new Array(os.length).fill(null);
    let i = os.length - 1;
    while (i >= 0) {
      if (!table[i].size) {
        i--;
        continue;
      }
      let a = [...table[i].entries()].reduce((x, y) => (y[1].cost < x[1].cost ? y : x))[0];
      while (i >= 0 && table[i].size) {
        choice[i] = a;
        const p = table[i].get(a)!.prev;
        i--;
        if (Number.isNaN(p)) break;
        a = p;
      }
    }

    // fingers and zones
    let zoneStart = -1;
    const closeZone = (endIdx: number) => {
      if (zoneStart < 0) return;
      const a = choice[zoneStart]!;
      const thumb = whiteToMidi(a);
      const pinky = whiteToMidi(hand === 'R' ? a + 4 : a - 4);
      zones.push({ hand, fromBeat: os[zoneStart].beat, toBeat: endIdx < os.length ? os[endIdx].beat : os[os.length - 1].end, thumb, pinky });
      zoneStart = -1;
    };
    for (let j = 0; j < os.length; j++) {
      const a = choice[j];
      if (a === null) {
        closeZone(j);
        continue;
      }
      for (const m of os[j].notes) fingers.set(fingerKey(hand, os[j].beat, m), fingerFor(stepsFromThumb(m, a, hand)));
      if (zoneStart >= 0 && choice[zoneStart] !== a) closeZone(j);
      if (zoneStart < 0) zoneStart = j;
    }
    closeZone(os.length);
    // onsets that didn't fit keep the fallback's zones for their span
    for (const z of fallback.zones) {
      if (z.hand !== hand) continue;
      const uncovered = os.some((o, j) => choice[j] === null && o.beat >= z.fromBeat && o.beat < z.toBeat);
      if (uncovered) zones.push(z);
    }
  }
  zones.sort((x, y) => (x.hand === y.hand ? x.fromBeat - y.fromBeat : x.hand < y.hand ? -1 : 1));
  return { fingers, zones };
}
