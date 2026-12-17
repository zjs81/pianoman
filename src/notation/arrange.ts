import type { Hand, Song, SongNote } from '../songs/types';
import { detectKey, quantize } from './convert';
import { fingerKey, type Finger, type Fingering } from './fingering.types';

/**
 * Make a song playable for two real hands before showing/practising it.
 *
 *  full        : exactly what the file says.
 *  playable    : no hand is asked to cover more than an octave at once.
 *  comfortable : no hand is asked to cover more than a 6th (easy for beginners and small hands).
 *  easy        : one note per hand at a time: the right hand's top note (melody) and the
 *                left hand's bottom note (bass).
 *
 * When a chord is too wide: first give a note to the other hand if it can reach it; otherwise
 * drop an octave doubling (the same note an octave away: musically almost nothing is lost);
 * otherwise drop the least important note (left hand keeps its bass, right hand its melody).
 */
export type ChordMode = 'full' | 'playable' | 'comfortable' | 'easy' | 'middleC' | 'middleCKey';

/** Widest chord one hand is asked to play in 'playable': an octave. */
export const MAX_SPAN = 12;
/** ...and in 'comfortable': a major 6th. */
export const COMFORT_SPAN = 9;

export const spanFor = (mode: ChordMode) => (mode === 'comfortable' ? COMFORT_SPAN : MAX_SPAN);
const MAX_NOTES = 5;

const span = (ns: SongNote[]) => (ns.length ? Math.max(...ns.map((n) => n.midi)) - Math.min(...ns.map((n) => n.midi)) : 0);

export function arrangeForHands(song: Song, mode: ChordMode, grid = 0.25): Song {
  if (mode === 'full') return song;
  if (mode === 'middleC') return middleCVersion(song, grid).song;
  if (mode === 'middleCKey') return middleCVersion(song, grid, { keepKey: true }).song;

  // group by quantized onset
  const groups = new Map<number, { L: SongNote[]; R: SongNote[] }>();
  for (const n of song.notes) {
    const q = quantize(n.time, grid);
    const g = groups.get(q) ?? { L: [], R: [] };
    g[n.hand].push({ ...n });
    groups.set(q, g);
  }

  const out: SongNote[] = [];
  for (const g of groups.values()) {
    let L = dedupe(g.L).sort((a, b) => a.midi - b.midi);
    let R = dedupe(g.R).sort((a, b) => a.midi - b.midi);

    if (mode === 'easy') {
      L = L.length ? [L[0]] : [];
      R = R.length ? [R[R.length - 1]] : [];
    } else {
      const max = spanFor(mode);
      // left hand too wide: its top note goes to the right hand, or an upper doubling / the top note is dropped
      while (L.length > 1 && (span(L) > max || L.length > MAX_NOTES)) {
        const top = L[L.length - 1];
        if (canTake(R, top, max)) {
          L = L.slice(0, -1);
          R = insert(R, { ...top, hand: 'R' });
        } else L = dropOne(L, 'L');
      }
      // right hand too wide: its bottom note goes to the left hand, or a lower doubling / the bottom note is dropped
      while (R.length > 1 && (span(R) > max || R.length > MAX_NOTES)) {
        const bottom = R[0];
        if (canTake(L, bottom, max)) {
          R = R.slice(1);
          L = insert(L, { ...bottom, hand: 'L' });
        } else R = dropOne(R, 'R');
      }
    }
    // the same key can't be played by both hands
    const rKeys = new Set(R.map((n) => n.midi));
    L = L.filter((n) => !rKeys.has(n.midi));
    out.push(...L, ...R);
  }
  out.sort((a, b) => a.time - b.time || a.midi - b.midi);
  return { ...song, notes: out };
}

function dedupe(ns: SongNote[]): SongNote[] {
  const byKey = new Map<number, SongNote>();
  for (const n of ns) {
    const prev = byKey.get(n.midi);
    if (!prev || n.dur > prev.dur) byKey.set(n.midi, n);
  }
  return [...byKey.values()];
}

function canTake(hand: SongNote[], n: SongNote, max: number): boolean {
  if (hand.length >= MAX_NOTES) return false;
  if (hand.some((h) => h.midi === n.midi)) return true; // already playing it
  return span([...hand, n]) <= max;
}

/**
 * Remove one note from a chord that's too wide (sorted low→high). Prefer an octave doubling,
 * never the melody (top of the right hand) or the bass (bottom of the left hand).
 */
function dropOne(ns: SongNote[], hand: Hand): SongNote[] {
  const pcs = ns.map((n) => n.midi % 12);
  const doubled = (i: number) => pcs.filter((p) => p === pcs[i]).length > 1;
  // right hand: lowest doubled note that isn't the top; left hand: highest doubled note that isn't the bottom
  const order = hand === 'R' ? ns.map((_, i) => i).slice(0, -1) : ns.map((_, i) => i).slice(1).reverse();
  const d = order.find(doubled);
  const idx = d ?? (hand === 'R' ? 0 : ns.length - 1);
  return ns.filter((_, i) => i !== idx);
}

function insert(hand: SongNote[], n: SongNote): SongNote[] {
  if (hand.some((h) => h.midi === n.midi)) return hand;
  return [...hand, n].sort((a, b) => a.midi - b.midi);
}

/** Widest chord (in semitones) per hand anywhere in the song, for tests and hints. */
export function widestChord(song: Song, hand: Hand, grid = 0.25): number {
  const groups = new Map<number, SongNote[]>();
  for (const n of song.notes) if (n.hand === hand) {
    const q = quantize(n.time, grid);
    groups.set(q, [...(groups.get(q) ?? []), n]);
  }
  let w = 0;
  for (const g of groups.values()) w = Math.max(w, span(g));
  return w;
}

// ---------------------------------------------------------------- Middle C version

/** Semitones from C up to each major key's tonic. */
const KEY_PC: Record<string, number> = { C: 0, G: 7, D: 2, A: 9, E: 4, B: 11, 'F#': 6, 'C#': 1, F: 5, Bb: 10, Eb: 3, Ab: 8, Db: 1, Gb: 6, Cb: 11 };

/**
 * Right hand rests in middle C position (C4..G4 = fingers 1..5); A goes just above it (pinky
 * stretch) and B♭/B just below middle C (thumb stretch), so every note is in reach.
 * Left hand rests in C position just below middle C (C3..G3 = fingers 5..1); A and B go just
 * under it (A2, B2: a small pinky stretch). Neither hand ever has to shift.
 */
export const RH_WINDOW: [number, number] = [58, 69];
export const LH_WINDOW: [number, number] = [45, 56];

/** Put a note in [lo, hi] by whole octaves, as close as possible to `near`. */
function fold(midi: number, lo: number, hi: number, near: number): number {
  let best = midi;
  let bestD = Infinity;
  for (let m = midi - 48; m <= midi + 48; m += 12) {
    if (m < lo || m > hi) continue;
    const d = Math.abs(m - near);
    if (d < bestD) { best = m; bestD = d; }
  }
  return best;
}

export interface MiddleCResult {
  song: Song;
  /** Semitones the song was moved (e.g. -10 for B♭ → C... folded to the nearest direction). */
  transpose: number;
  fromKey: string;
}

/**
 * An easy version that never leaves middle C: transposed to C major (or A minor) unless keepKey
 * (then the original key's black keys stay, played inside the same hand positions), right hand =
 * melody only, folded into middle C position (B♭3..A4); left hand = one held bass note per bar, folded into
 * the left hand's C position (A2..G#3, resting on C3..G3). Notes are moved by octaves to stay close to the previous note, so the hands barely move.
 */
export function middleCVersion(song: Song, grid = 0.25, opts: { keepKey?: boolean } = {}): MiddleCResult {
  const fromKey = detectKey(song);
  // keepKey: stay in the song's own key (black keys included); otherwise move to C (white keys)
  let t = opts.keepKey ? 0 : -(KEY_PC[fromKey] ?? 0);
  t = ((((t + 6) % 12) + 12) % 12) - 6; // smallest move, -6..+5

  const easy = arrangeForHands(song, 'easy', grid);
  const rh = easy.notes.filter((n) => n.hand === 'R').sort((a, b) => a.time - b.time);
  const lh = easy.notes.filter((n) => n.hand === 'L').sort((a, b) => a.time - b.time);

  // right hand: best overall octave first, then fold any stragglers next to their neighbour
  const [rlo, rhi] = RH_WINDOW;
  let shift = 0;
  let bestIn = -1;
  for (let o = -36; o <= 36; o += 12) {
    const inside = rh.filter((n) => n.midi + t + o >= rlo && n.midi + t + o <= rhi).length;
    if (inside > bestIn || (inside === bestIn && Math.abs(o) < Math.abs(shift))) { bestIn = inside; shift = o; }
  }
  const out: SongNote[] = [];
  let prev = 63;
  for (const n of rh) {
    const m = n.midi + t + shift;
    const placed = m >= rlo && m <= rhi ? m : fold(m, rlo, rhi, prev);
    out.push({ ...n, midi: placed });
    prev = placed;
  }

  // left hand: one bass note per bar, held for the bar
  const bpb = song.beatsPerBar;
  const byBar = new Map<number, SongNote[]>();
  for (const n of lh) {
    const b = Math.floor(quantize(n.time, grid) / bpb + 1e-9);
    byBar.set(b, [...(byBar.get(b) ?? []), n]);
  }
  const [llo, lhi] = LH_WINDOW;
  let prevL = 53;
  for (const b of [...byBar.keys()].sort((a, c) => a - c)) {
    const notes = byBar.get(b)!;
    // prefer a note on the downbeat / first half of the bar, lowest first
    const firstHalf = notes.filter((n) => n.time - b * bpb < bpb / 2 + 1e-6);
    const pick = (firstHalf.length ? firstHalf : notes).reduce((a, c) => (c.midi < a.midi ? c : a));
    const placed = fold(pick.midi + t, llo, lhi, prevL);
    out.push({ midi: placed, time: Math.max(pick.time, b * bpb), dur: Math.max(0.5, (b + 1) * bpb - Math.max(pick.time, b * bpb)), hand: 'L', vel: pick.vel });
    prevL = placed;
  }

  out.sort((a, b) => a.time - b.time || a.midi - b.midi);
  return { song: { ...song, notes: out }, transpose: t, fromKey };
}

/** Right-hand fingers for the Middle C version: thumb on middle C, pinky on G, never moving. */
const RH_C_POSITION: Record<number, Finger> = {
  58: 1, 59: 1, // B♭3, B3: thumb reaches down
  60: 1, 61: 2, 62: 2, 63: 3, 64: 3, 65: 4, 66: 4, 67: 5,
  68: 5, 69: 5, // A♭4, A4: pinky reaches up
};

/**
 * Left-hand fingers for the Middle C version: the hand never moves from C position.
 * C3=5 D3=4 E3=3 F3=2 G3=1; black keys use the finger of the key next to them;
 * A2/B2 (just below C) are a pinky stretch.
 */
const LH_C_POSITION: Record<number, Finger> = {
  45: 5, 46: 5, 47: 5, // A2, B♭2, B2: pinky reaches down
  48: 5, 49: 4, 50: 4, 51: 3, 52: 3, 53: 2, 54: 2, 55: 1, 56: 1,
};

export function middleCFingering(song: Song, base: Fingering, grid = 0.25): Fingering {
  const fingers = new Map(base.fingers);
  let end = 0;
  for (const n of song.notes) {
    end = Math.max(end, n.time + n.dur);
    const f = (n.hand === 'L' ? LH_C_POSITION : RH_C_POSITION)[n.midi];
    if (f) fingers.set(fingerKey(n.hand, quantize(n.time, grid), n.midi), f);
  }
  const zones = [
    { hand: 'R' as const, fromBeat: 0, toBeat: end, thumb: 60, pinky: 67 },
    { hand: 'L' as const, fromBeat: 0, toBeat: end, thumb: 55, pinky: 48 },
  ];
  return { fingers, zones };
}
