/**
 * Chord recognition: Song (timed notes) -> chord segments, plus chord spelling, voicings and
 * a matcher for what the player is holding.
 *
 * Pure logic: no DOM, no React. Output types live in chords.types.ts.
 *
 * Approach (analyzeChords):
 *  - Candidate windows: each bar, and each half bar when the bar has an even number of beats
 *    (4/4: 2+2, 6/8: 1.5+1.5, 2/4: 1+1). Odd meters (3/4, 3/8, 5/4…) use the whole bar.
 *  - In each window every pitch class gets a weight: how long its notes sound inside the window,
 *    boosted for left hand, for attacks on the window start / on beats, and for the lowest note;
 *    short right-hand notes off the beat (passing tones) count less.
 *  - Each root × quality template is scored: weighted reward for chord tones present (root and
 *    third weigh most), penalty for weight outside the chord, penalty for missing chord tones
 *    (a missing perfect fifth is cheap), a prior per quality (triads are cheapest), a bonus when
 *    the lowest note is the root, and a small key-aware tie-break.
 *  - A bar is split into halves only when a half's own best chord clearly beats the whole-bar
 *    chord there. Adjacent segments with the same chord are merged.
 */
import type { Song, SongNote } from '../songs/types';
import type { ChordSegment, ChordSymbol, Quality, QualityId } from './chords.types';
import { detectKey, timeSigOf } from './convert';

// ---------------------------------------------------------------------------
// Qualities
// ---------------------------------------------------------------------------

/** Chord-tone roles: R root, 3 third (or the sus tone), 5 fifth, 7 seventh, 6 sixth, 9 ninth. */
type Role = 'R' | '3' | '5' | 'a5' | 'f5' | '7' | '6' | '9' | '11' | '13';

interface QualityDef extends Quality {
  /** Letter steps above the root letter for each interval (for spelling). */
  steps: number[];
  roles: Role[];
  /** Prior cost, as a fraction of the window weight: simpler chords are cheaper. */
  prior: number;
  /** Only for naming what someone plays; song analysis ignores it (too easy to over-fit). */
  identifyOnly?: boolean;
}

const DEFS: QualityDef[] = [
  { id: 'maj', intervals: [0, 4, 7], suffix: '', label: 'major', recipe: 'root + 4 keys + 3 keys', steps: [0, 2, 4], roles: ['R', '3', '5'], prior: 0 },
  { id: 'min', intervals: [0, 3, 7], suffix: 'm', label: 'minor', recipe: 'root + 3 keys + 4 keys', steps: [0, 2, 4], roles: ['R', '3', '5'], prior: 0.01 },
  { id: 'dim', intervals: [0, 3, 6], suffix: '°', label: 'diminished', recipe: 'root + 3 keys + 3 keys', steps: [0, 2, 4], roles: ['R', '3', 'a5'], prior: 0.25 },
  { id: 'aug', intervals: [0, 4, 8], suffix: '+', label: 'augmented', recipe: 'root + 4 keys + 4 keys', steps: [0, 2, 4], roles: ['R', '3', 'a5'], prior: 0.16 },
  { id: 'sus2', intervals: [0, 2, 7], suffix: 'sus2', label: 'suspended 2nd', recipe: 'root + 2 keys + 5 keys', steps: [0, 1, 4], roles: ['R', '3', 'f5'], prior: 0.2 },
  { id: 'sus4', intervals: [0, 5, 7], suffix: 'sus4', label: 'suspended 4th', recipe: 'root + 5 keys + 2 keys', steps: [0, 3, 4], roles: ['R', '3', 'f5'], prior: 0.18 },
  { id: '7', intervals: [0, 4, 7, 10], suffix: '7', label: 'dominant 7th', recipe: 'root + 4 keys + 3 keys + 3 keys', steps: [0, 2, 4, 6], roles: ['R', '3', '5', '7'], prior: 0.08 },
  { id: 'maj7', intervals: [0, 4, 7, 11], suffix: 'maj7', label: 'major 7th', recipe: 'root + 4 keys + 3 keys + 4 keys', steps: [0, 2, 4, 6], roles: ['R', '3', '5', '7'], prior: 0.1 },
  { id: 'm7', intervals: [0, 3, 7, 10], suffix: 'm7', label: 'minor 7th', recipe: 'root + 3 keys + 4 keys + 3 keys', steps: [0, 2, 4, 6], roles: ['R', '3', '5', '7'], prior: 0.1 },
  { id: 'dim7', intervals: [0, 3, 6, 9], suffix: '°7', label: 'diminished 7th', recipe: 'root + 3 keys + 3 keys + 3 keys', steps: [0, 2, 4, 6], roles: ['R', '3', 'a5', '7'], prior: 0.14 },
  { id: 'm7b5', intervals: [0, 3, 6, 10], suffix: 'ø7', label: 'half-diminished 7th', recipe: 'root + 3 keys + 3 keys + 4 keys', steps: [0, 2, 4, 6], roles: ['R', '3', 'a5', '7'], prior: 0.14 },
  { id: '6', intervals: [0, 4, 7, 9], suffix: '6', label: 'major 6th', recipe: 'root + 4 keys + 3 keys + 2 keys', steps: [0, 2, 4, 5], roles: ['R', '3', 'f5', '6'], prior: 0.18 },
  { id: 'm6', intervals: [0, 3, 7, 9], suffix: 'm6', label: 'minor 6th', recipe: 'root + 3 keys + 4 keys + 2 keys', steps: [0, 2, 4, 5], roles: ['R', '3', 'f5', '6'], prior: 0.2 },
  { id: 'add9', intervals: [0, 4, 7, 14], suffix: 'add9', label: 'major add 9', recipe: 'root + 4 keys + 3 keys, plus the note 2 keys above the root (an octave up)', steps: [0, 2, 4, 8], roles: ['R', '3', '5', '9'], prior: 0.16 },
  { id: '5', intervals: [0, 7], suffix: '5', label: 'power chord (root and fifth)', recipe: 'root + 7 keys', steps: [0, 4], roles: ['R', '5'], prior: 0.1 },
  // ---- recognised in Free Play only (letter steps give correct spellings, e.g. C7♯9 = C E G B♭ D♯)
  { id: 'madd9', intervals: [0, 3, 7, 14], suffix: 'm(add9)', label: 'minor add 9', recipe: 'minor chord plus the note 2 keys above the root (an octave up)', steps: [0, 2, 4, 8], roles: ['R', '3', '5', '9'], prior: 1, identifyOnly: true },
  { id: 'add11', intervals: [0, 4, 7, 17], suffix: 'add11', label: 'major add 11', recipe: 'major chord plus the 4th (an octave up)', steps: [0, 2, 4, 10], roles: ['R', '3', '5', '11'], prior: 1, identifyOnly: true },
  { id: '6/9', intervals: [0, 4, 7, 9, 14], suffix: '6/9', label: 'six-nine', recipe: 'major chord plus the 6th and the 9th', steps: [0, 2, 4, 5, 8], roles: ['R', '3', '5', '6', '9'], prior: 1, identifyOnly: true },
  { id: 'm6/9', intervals: [0, 3, 7, 9, 14], suffix: 'm6/9', label: 'minor six-nine', recipe: 'minor chord plus the 6th and the 9th', steps: [0, 2, 4, 5, 8], roles: ['R', '3', '5', '6', '9'], prior: 1, identifyOnly: true },
  { id: '7sus4', intervals: [0, 5, 7, 10], suffix: '7sus4', label: 'dominant 7th, suspended 4th', recipe: 'root + 5 keys + 2 keys + 3 keys', steps: [0, 3, 4, 6], roles: ['R', '3', '5', '7'], prior: 1, identifyOnly: true },
  { id: 'mMaj7', intervals: [0, 3, 7, 11], suffix: 'm(maj7)', label: 'minor–major 7th', recipe: 'root + 3 keys + 4 keys + 4 keys', steps: [0, 2, 4, 6], roles: ['R', '3', '5', '7'], prior: 1, identifyOnly: true },
  { id: 'augMaj7', intervals: [0, 4, 8, 11], suffix: '+maj7', label: 'augmented major 7th', recipe: 'root + 4 keys + 4 keys + 3 keys', steps: [0, 2, 4, 6], roles: ['R', '3', 'a5', '7'], prior: 1, identifyOnly: true },
  { id: '7#5', intervals: [0, 4, 8, 10], suffix: '7♯5', label: 'augmented 7th', recipe: 'root + 4 keys + 4 keys + 2 keys', steps: [0, 2, 4, 6], roles: ['R', '3', 'a5', '7'], prior: 1, identifyOnly: true },
  { id: '7b5', intervals: [0, 4, 6, 10], suffix: '7♭5', label: 'dominant 7th flat 5', recipe: 'root + 4 keys + 2 keys + 4 keys', steps: [0, 2, 4, 6], roles: ['R', '3', 'a5', '7'], prior: 1, identifyOnly: true },
  { id: '9', intervals: [0, 4, 7, 10, 14], suffix: '9', label: 'dominant 9th', recipe: 'dominant 7th plus the 9th', steps: [0, 2, 4, 6, 8], roles: ['R', '3', '5', '7', '9'], prior: 1, identifyOnly: true },
  { id: 'maj9', intervals: [0, 4, 7, 11, 14], suffix: 'maj9', label: 'major 9th', recipe: 'major 7th plus the 9th', steps: [0, 2, 4, 6, 8], roles: ['R', '3', '5', '7', '9'], prior: 1, identifyOnly: true },
  { id: 'm9', intervals: [0, 3, 7, 10, 14], suffix: 'm9', label: 'minor 9th', recipe: 'minor 7th plus the 9th', steps: [0, 2, 4, 6, 8], roles: ['R', '3', '5', '7', '9'], prior: 1, identifyOnly: true },
  { id: '7b9', intervals: [0, 4, 7, 10, 13], suffix: '7♭9', label: 'dominant 7th flat 9', recipe: 'dominant 7th plus the flat 9th (1 key above the root)', steps: [0, 2, 4, 6, 8], roles: ['R', '3', '5', '7', '9'], prior: 1, identifyOnly: true },
  { id: '7#9', intervals: [0, 4, 7, 10, 15], suffix: '7♯9', label: 'dominant 7th sharp 9 (the "Hendrix chord")', recipe: 'dominant 7th plus the sharp 9th (3 keys above the root)', steps: [0, 2, 4, 6, 8], roles: ['R', '3', '5', '7', '9'], prior: 1, identifyOnly: true },
  { id: '9sus4', intervals: [0, 5, 7, 10, 14], suffix: '9sus4', label: 'dominant 9th, suspended 4th', recipe: '7sus4 plus the 9th', steps: [0, 3, 4, 6, 8], roles: ['R', '3', '5', '7', '9'], prior: 1, identifyOnly: true },
  { id: '11', intervals: [0, 4, 7, 10, 14, 17], suffix: '11', label: 'dominant 11th', recipe: 'dominant 9th plus the 11th (the 3rd is often left out)', steps: [0, 2, 4, 6, 8, 10], roles: ['R', '3', '5', '7', '9', '11'], prior: 1, identifyOnly: true },
  { id: 'm11', intervals: [0, 3, 7, 10, 14, 17], suffix: 'm11', label: 'minor 11th', recipe: 'minor 9th plus the 11th', steps: [0, 2, 4, 6, 8, 10], roles: ['R', '3', '5', '7', '9', '11'], prior: 1, identifyOnly: true },
  { id: '7#11', intervals: [0, 4, 7, 10, 18], suffix: '7♯11', label: 'dominant 7th sharp 11', recipe: 'dominant 7th plus the sharp 11th', steps: [0, 2, 4, 6, 10], roles: ['R', '3', '5', '7', '11'], prior: 1, identifyOnly: true },
  { id: 'maj7#11', intervals: [0, 4, 7, 11, 18], suffix: 'maj7♯11', label: 'major 7th sharp 11', recipe: 'major 7th plus the sharp 11th', steps: [0, 2, 4, 6, 10], roles: ['R', '3', '5', '7', '11'], prior: 1, identifyOnly: true },
  { id: '13', intervals: [0, 4, 7, 10, 14, 21], suffix: '13', label: 'dominant 13th', recipe: 'dominant 7th plus the 13th (the 6th, an octave up); the 5th and 9th are often left out', steps: [0, 2, 4, 6, 8, 12], roles: ['R', '3', '5', '7', '9', '13'], prior: 1, identifyOnly: true },
  { id: 'maj13', intervals: [0, 4, 7, 11, 14, 21], suffix: 'maj13', label: 'major 13th', recipe: 'major 7th plus the 13th', steps: [0, 2, 4, 6, 8, 12], roles: ['R', '3', '5', '7', '9', '13'], prior: 1, identifyOnly: true },
  { id: 'm13', intervals: [0, 3, 7, 10, 14, 21], suffix: 'm13', label: 'minor 13th', recipe: 'minor 7th plus the 13th', steps: [0, 2, 4, 6, 8, 12], roles: ['R', '3', '5', '7', '9', '13'], prior: 1, identifyOnly: true },
];

const DEF: Record<QualityId, QualityDef> = Object.fromEntries(DEFS.map((d) => [d.id, d])) as Record<QualityId, QualityDef>;

export const QUALITIES: Record<QualityId, Quality> = Object.fromEntries(
  DEFS.map(({ id, intervals, suffix, label, recipe }) => [id, { id, intervals, suffix, label, recipe }]),
) as Record<QualityId, Quality>;

const mod12 = (x: number) => ((x % 12) + 12) % 12;

/** Pitch classes of the chord, root first, in interval order. */
export function chordTones(root: number, quality: QualityId): number[] {
  return DEF[quality].intervals.map((i) => mod12(root + i));
}

// ---------------------------------------------------------------------------
// Spelling
// ---------------------------------------------------------------------------

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const ACC: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);
const KEY_TONIC: Record<string, number> = {
  C: 0, G: 7, D: 2, A: 9, E: 4, B: 11, 'F#': 6, 'C#': 1, F: 5, Bb: 10, Eb: 3, Ab: 8, Db: 1, Gb: 6, Cb: 11,
};
const MAJOR_TO_NAME_SHARP = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Normalise a key name to a major key: "B♭" -> "Bb", "Dm" -> "F" (relative major). */
function normKey(keySig: string): string {
  let k = (keySig || 'C').trim().replace(/♭/g, 'b').replace(/♯/g, '#');
  const minor = /^[A-G][#b]?(m|min|minor)$/.test(k);
  k = k.replace(/(m|min|minor|maj|major)$/, '');
  if (!(k in KEY_TONIC)) return 'C';
  if (minor) return MAJOR_TO_NAME_SHARP[mod12(KEY_TONIC[k] + 3)];
  return k;
}

interface Sp { letter: number; acc: number }

const spName = (s: Sp) => LETTERS[s.letter] + ACC[s.acc];

function spellPc(pc: number, flat: boolean): Sp {
  const nat = LETTER_PC.indexOf(pc);
  if (nat >= 0) return { letter: nat, acc: 0 };
  return flat ? { letter: LETTER_PC.indexOf(mod12(pc + 1)), acc: -1 } : { letter: LETTER_PC.indexOf(pc - 1), acc: 1 };
}

function spellTones(root: Sp, rootPc: number, q: QualityDef): Sp[] {
  return q.intervals.map((iv, i) => {
    const letter = (root.letter + q.steps[i]) % 7;
    const acc = mod12(rootPc + iv - LETTER_PC[letter] + 6) - 6;
    return { letter, acc };
  });
}

/** Awkwardness of a spelling: double accidentals are very awkward, E♯/B♯/F♭/C♭ a little. */
function awkward(tones: Sp[]): number {
  let a = 0;
  for (const t of tones) {
    if (Math.abs(t.acc) >= 2) a += 10;
    else if ((t.acc === 1 && (t.letter === 2 || t.letter === 6)) || (t.acc === -1 && (t.letter === 3 || t.letter === 0))) a += 1;
  }
  return a;
}

export function spellChord(root: number, quality: QualityId, bass: number, keySig: string): ChordSymbol {
  root = mod12(root);
  bass = mod12(bass);
  const q = DEF[quality];
  const flat = FLAT_KEYS.has(normKey(keySig));
  let rootSp = spellPc(root, flat);
  let tones = spellTones(rootSp, root, q);
  if (rootSp.acc !== 0) {
    // Use the other enharmonic root only if the key's choice needs double sharps/flats (A♯ -> B♭).
    const altSp = spellPc(root, !flat);
    const altTones = spellTones(altSp, root, q);
    if (awkward(tones) >= 10 && awkward(altTones) < awkward(tones)) { rootSp = altSp; tones = altTones; }
  }
  const pcs = chordTones(root, quality);
  const noteNames = tones.map(spName);
  let name = spName(rootSp) + q.suffix;
  if (bass !== root) {
    const i = pcs.indexOf(bass);
    name += '/' + (i >= 0 ? noteNames[i] : spName(spellPc(bass, flat || rootSp.acc === -1)));
  }
  return { root, quality, bass, name, pcs, noteNames };
}

// ---------------------------------------------------------------------------
// Voicing and matching
// ---------------------------------------------------------------------------

export function rootPositionVoicing(chord: ChordSymbol, near = 60): number[] {
  const ivs = DEF[chord.quality].intervals;
  let r = Math.floor(near) - mod12(Math.floor(near) - chord.root); // root at or just below `near`
  while (r + ivs[ivs.length - 1] > 96) r -= 12;
  while (r < 36) r += 12;
  return ivs.map((i) => r + i);
}

const FIFTH_OPTIONAL = new Set<QualityId>(['7', 'maj7', 'm7', '6', 'm6']);

export function matchesChord(
  heldMidi: Iterable<number>,
  chord: ChordSymbol,
  opts?: { allowMissingFifth?: boolean },
): 'complete' | 'partial' | 'wrong' {
  const allowMissingFifth = opts?.allowMissingFifth ?? true;
  const held = new Set<number>();
  for (const m of heldMidi) held.add(mod12(m));
  const pcs = chordTones(chord.root, chord.quality);
  for (const pc of held) if (!pcs.includes(pc)) return 'wrong';
  const fifth = mod12(chord.root + 7);
  const optionalFifth = allowMissingFifth && FIFTH_OPTIONAL.has(chord.quality);
  for (const pc of pcs) {
    if (held.has(pc)) continue;
    if (optionalFifth && pc === fifth) continue;
    return 'partial';
  }
  return 'complete';
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

const EPS = 1e-6;
/** Human timing: an attack this close to a position counts as on it. */
const ON_TOL = 0.1;

/** Role reward weights and missing-tone penalties (fraction of window weight). */
const ROLE_REWARD: Record<Role, number> = { R: 1, '3': 1, '5': 0.7, a5: 0.8, f5: 0.7, '7': 0.8, '6': 0.8, '9': 0.6, '11': 0.5, '13': 0.5 };
const ROLE_MISSING: Record<Role, number> = { R: 0.3, '3': 0.15, '5': 0.04, a5: 0.25, f5: 0.3, '7': 0.3, '6': 0.3, '9': 0.3, '11': 0.3, '13': 0.3 };
const OUT_PENALTY = 1;
const ROOT_BASS_BONUS = 0.15;
/** Penalty when the root is only a weak voice (it is probably not the root then). */
const WEAK_ROOT = 0.08;
/** Extra penalty per clearly present pitch class that the chord does not explain. */
const OUT_PC = 0.06;
const MISSING_FIFTH_4 = 0.12;
/** An inverted 6th/7th chord without its fifth is rarer still (Em7/G minus B is more likely G). */
const MISSING_FIFTH_4_INV = 0.3;
const MISSING_THIRD_4 = 0.3;
const BASS_NOT_IN_CHORD = 0.06;
/** A pitch class with less than this share of the window weight counts as absent. */
const PRESENT = 0.04;
/** Splitting a bar needs a half's own chord to beat the bar's chord by this share of weight. */
const SPLIT_MARGIN = 0.08;

interface WindowInfo {
  w: number[];
  total: number;
  bass: number; // pitch class of the lowest note, -1 if none
  hasLow: boolean; // left-hand or clear bass note present
  blocks: number[][]; // pitch-class sets of attacks with 3+ simultaneous notes
  /** Per pitch class: attacks in the window (left hand counts double) + 1 if held from before. */
  support: number[];
}

interface Pick {
  chord: ChordSymbol | null;
  root: number;
  quality: QualityId | null;
  score: number; // normalised by total
  confidence: number;
  /** Set when the window holds a single pitch class over a bass (the chord is a guess). */
  single?: number;
}

interface Ctx {
  notes: SongNote[];
  beatUnit: number;
  scale: Set<number>; // major scale of the key
  scaleExt: Set<number>; // + leading tone of the relative minor
  keySig: string;
}

function windowInfo(ctx: Ctx, idx: number[], a: number, b: number): WindowInfo {
  const w = new Array(12).fill(0);
  const L = b - a;
  const perPitch = new Map<number, number>();
  const startSounding: number[] = [];
  const onsets: { t: number; pc: number }[] = [];
  let hasLeft = false;
  const attacks = new Array(12).fill(0);
  const passing: { pc: number; k: number }[] = [];
  for (const i of idx) {
    const n = ctx.notes[i];
    const end = n.time + n.dur;
    const ov = Math.min(end, b) - Math.max(n.time, a);
    if (ov <= EPS) continue;
    const startsBefore = n.time < a - ON_TOL;
    // Ignore release tails of notes from before that barely reach into the window.
    if (startsBefore && ov < Math.min(0.25, 0.1 * L)) continue;
    if (startsBefore) attacks[mod12(n.midi)] += 1;
    // Ignore notes that only start in the last sliver of the window (early attacks of the next chord).
    if (n.time > b - ON_TOL && n.time >= a + ON_TOL) continue;
    let k = ov;
    if (n.hand === 'L') { k *= 1.5; hasLeft = true; }
    if (!startsBefore) {
      const pos = n.time - a;
      const offBeat = Math.abs(pos / ctx.beatUnit - Math.round(pos / ctx.beatUnit)) * ctx.beatUnit > ON_TOL;
      if (Math.abs(pos) <= ON_TOL) k *= 1.5;
      else if (!offBeat) k *= 1.15;
      else if (n.hand === 'R' && n.dur < 0.75 * ctx.beatUnit) passing.push({ pc: mod12(n.midi), k: 0.4 * k });
      onsets.push({ t: n.time, pc: mod12(n.midi) });
      attacks[mod12(n.midi)] += n.hand === 'L' ? 2 : 1;
    }
    const pc = mod12(n.midi);
    w[pc] += k;
    perPitch.set(n.midi, (perPitch.get(n.midi) ?? 0) + ov);
    if (n.time <= a + ON_TOL && end > a + ON_TOL) startSounding.push(n.midi);
  }
  // Short off-beat right-hand notes count less (passing tones), unless the pitch class keeps
  // coming back (arpeggios / broken chords) or is held.
  for (const p of passing) if (attacks[p.pc] < 2) w[p.pc] -= p.k;
  let total = w.reduce((s, x) => s + x, 0);
  // Lowest note: the lowest pitch sounding at the window start, or that sounds long enough.
  let low = Infinity;
  for (const [m, d] of perPitch) if (m < low && (d >= 0.12 * L || startSounding.includes(m))) low = m;
  const bass = low === Infinity ? -1 : mod12(low);
  if (bass >= 0) {
    w[bass] += 0.2 * total;
    total = w.reduce((s, x) => s + x, 0);
  }
  // Groups of 3+ notes attacked together (for power-chord detection).
  onsets.sort((x, y) => x.t - y.t);
  const blocks: number[][] = [];
  for (let i = 0; i < onsets.length;) {
    let j = i;
    while (j < onsets.length && onsets[j].t - onsets[i].t <= 0.05) j++;
    if (j - i >= 3) blocks.push([...new Set(onsets.slice(i, j).map((o) => o.pc))]);
    i = j;
  }
  const lowEnough = low !== Infinity && (hasLeft || low < 60);
  return { w, total, bass, hasLow: lowEnough, blocks, support: attacks };
}

function scoreChord(ctx: Ctx, info: WindowInfo, root: number, q: QualityDef): number {
  const { w, total } = info;
  let reward = 0;
  let inSum = 0;
  let missing = 0;
  let pcsMask = 0;
  for (let i = 0; i < q.intervals.length; i++) {
    const pc = mod12(root + q.intervals[i]);
    pcsMask |= 1 << pc;
    const role = q.roles[i];
    inSum += w[pc];
    reward += ROLE_REWARD[role] * w[pc];
    if (w[pc] < PRESENT * total) {
      // A 4-note chord without its fifth is easily another chord (Em7 minus B = G6 minus B…).
      // A 6th/7th needs its third to be "clearly present".
      missing += q.intervals.length > 3 && role === '5' ? (info.bass === root || info.bass < 0 ? MISSING_FIFTH_4 : MISSING_FIFTH_4_INV)
        : q.intervals.length > 3 && role === '3' ? MISSING_THIRD_4 : ROLE_MISSING[role];
      // Missing third: lean toward the quality whose third is in the key.
      if (role === '3' && !ctx.scale.has(pc)) missing += 0.05;
    }
  }
  const rootShare = w[root] / total;
  if (rootShare < WEAK_ROOT) missing += (WEAK_ROOT - rootShare);
  const out = total - inSum;
  for (let pc = 0; pc < 12; pc++) if (!(pcsMask & (1 << pc)) && w[pc] >= PRESENT * total) missing += OUT_PC;
  let s = reward - OUT_PENALTY * out - (missing + q.prior) * total;
  if (info.bass >= 0) {
    if (info.bass === root) s += ROOT_BASS_BONUS * total;
    else if (!(pcsMask & (1 << info.bass))) s -= BASS_NOT_IN_CHORD * total;
  }
  // Tiny diatonic preference for tie-breaks.
  for (const iv of q.intervals) if (!ctx.scaleExt.has(mod12(root + iv))) s -= 0.01 * total;
  return s / total;
}

function allowed(info: WindowInfo, root: number, q: QualityDef): boolean {
  const { w, total } = info;
  if (q.id === '5') {
    // Power chord: no third at all, and a block of 3+ notes made only of root and fifth.
    const fifth = mod12(root + 7);
    if (w[mod12(root + 3)] > 0.02 * total || w[mod12(root + 4)] > 0.02 * total) return false;
    return info.blocks.some((b) => b.length === 2 && b.includes(root) && b.includes(fifth));
  }
  if (q.intervals.length === 4 && q.id !== 'add9') {
    // A 7th/6th must be clearly there: a real share of the sound, or struck/held repeatedly.
    const ext = mod12(root + q.intervals[3]);
    return w[ext] >= 0.12 * total || info.support[ext] >= 2;
  }
  if (q.id === 'sus2' || q.id === 'sus4') {
    // The suspended note must be clearly there (not a passing tone).
    return w[mod12(root + q.intervals[1])] >= 0.12 * total && w[mod12(root + 7)] >= 0.05 * total;
  }
  if (q.id === 'add9') {
    return w[mod12(root + 2)] >= 0.12 * total && w[mod12(root + 4)] >= 0.08 * total;
  }
  return true;
}

function bestChord(ctx: Ctx, info: WindowInfo): Pick {
  const none: Pick = { chord: null, root: -1, quality: null, score: -Infinity, confidence: 0 };
  if (info.total <= EPS) return none;
  const present = info.w.filter((x) => x >= 0.05 * info.total).length;
  if (present < 2) {
    // One pitch class (e.g. octaves) over a bass: guess the key's triad on it; the caller may
    // instead continue the previous chord when that contains the note.
    if (!info.hasLow) return none;
    const pc = info.w.indexOf(Math.max(...info.w));
    const q: QualityId = !ctx.scale.has(mod12(pc + 4)) && ctx.scale.has(mod12(pc + 3)) ? 'min' : 'maj';
    return {
      chord: spellChord(pc, q, pc, ctx.keySig), root: pc, quality: q,
      score: scoreChord(ctx, info, pc, DEF[q]), confidence: 0.3, single: pc,
    };
  }
  // Melody alone (no left hand, nothing low): only name a chord when it is clearly outlined.
  if (!info.hasLow && present < 3) return none;
  let best = none;
  for (let r = 0; r < 12; r++) {
    if (info.w[r] < PRESENT * info.total) continue; // roots must sound
    for (const q of DEFS) {
      if (q.identifyOnly) continue; // song analysis only uses the common chord types
      if (!allowed(info, r, q)) continue;
      const s = scoreChord(ctx, info, r, q);
      if (s > best.score) best = { chord: null, root: r, quality: q.id, score: s, confidence: 0 };
    }
  }
  if (best.quality === null) return none;
  const pcs = chordTones(best.root, best.quality);
  const inSum = pcs.reduce((s, pc) => s + info.w[pc], 0);
  const fit = inSum / info.total;
  const bass = info.bass >= 0 && pcs.includes(info.bass) ? info.bass : best.root;
  best.chord = spellChord(best.root, best.quality, bass, ctx.keySig);
  best.confidence = Math.max(0, Math.min(1, 0.5 * fit + 0.5 * Math.max(0, best.score)));
  if (!info.hasLow && best.confidence < 0.75) return none;
  return best;
}


function sameChord(a: ChordSymbol | null, b: ChordSymbol | null): boolean {
  if (!a || !b) return a === b;
  return a.root === b.root && a.quality === b.quality && a.bass === b.bass;
}

export function analyzeChords(song: Song, opts?: { keySig?: string }): ChordSegment[] {
  const notes = song.notes.filter((n) => n.dur > 0 && Number.isFinite(n.time)).slice().sort((a, b) => a.time - b.time);
  let songEnd = 0;
  for (const n of notes) songEnd = Math.max(songEnd, n.time + n.dur);
  if (songEnd <= EPS) return [];

  const keySig = normKey(opts?.keySig ?? detectKey(song));
  const tonic = KEY_TONIC[keySig] ?? 0;
  const scale = new Set([0, 2, 4, 5, 7, 9, 11].map((i) => mod12(tonic + i)));
  const scaleExt = new Set([...scale, mod12(tonic + 8)]); // + G♯ in C (E major = V of vi)

  const [num, den] = timeSigOf(song);
  const barLen = song.beatsPerBar > 0 ? song.beatsPerBar : 4;
  const compound = den === 8 && num % 3 === 0 && num > 3;
  const beatsInBar = compound ? num / 3 : den === 8 && num === 3 ? 1 : num;
  const beatUnit = barLen / Math.max(1, beatsInBar);
  const canSplit = beatsInBar % 2 === 0;

  const ctx: Ctx = { notes, beatUnit, scale, scaleExt, keySig };
  const nBars = Math.max(1, Math.ceil(songEnd / barLen - 1e-9));

  // Bucket note indices by the bars they touch.
  const buckets: number[][] = Array.from({ length: nBars }, () => []);
  notes.forEach((n, i) => {
    const b0 = Math.max(0, Math.floor(n.time / barLen + 1e-9));
    const b1 = Math.min(nBars - 1, Math.floor((n.time + n.dur - EPS) / barLen));
    for (let b = b0; b <= b1; b++) buckets[b].push(i);
  });

  const raw: { from: number; to: number; chord: ChordSymbol | null; conf: number }[] = [];
  let prev: ChordSymbol | null = null;
  const push = (from: number, to: number, pick: Pick) => {
    let chord = pick.chord;
    if (pick.single !== undefined && prev && prev.pcs.includes(pick.single)) chord = prev;
    const conf = chord ? pick.confidence : 0;
    raw.push({ from, to, chord, conf });
    prev = chord;
  };

  for (let bar = 0; bar < nBars; bar++) {
    const a = bar * barLen;
    const b = Math.min(songEnd, a + barLen);
    const idx = buckets[bar];
    const whole = windowInfo(ctx, idx, a, b);
    const wholePick = bestChord(ctx, whole);
    const mid = a + barLen / 2;
    if (canSplit && b > mid + EPS) {
      const h1 = windowInfo(ctx, idx, a, mid);
      const h2 = windowInfo(ctx, idx, mid, b);
      const p1 = bestChord(ctx, h1);
      const p2 = bestChord(ctx, h2);
      if (shouldSplit(ctx, wholePick, [h1, h2], [p1, p2], newAttackAt(notes, idx, mid))) {
        push(a, mid, p1);
        push(mid, b, p2);
        continue;
      }
    }
    push(a, b, wholePick);
  }

  // Merge equal neighbours.
  const merged: typeof raw = [];
  for (const s of raw) {
    const last = merged[merged.length - 1];
    if (last && sameChord(last.chord, s.chord)) {
      const l1 = last.to - last.from, l2 = s.to - s.from;
      last.conf = (last.conf * l1 + s.conf * l2) / (l1 + l2);
      last.to = s.to;
    } else merged.push({ ...s });
  }
  merged[merged.length - 1].to = songEnd;

  return merged.map((s) => ({
    fromBeat: s.from,
    toBeat: s.to,
    chord: s.chord,
    confidence: s.chord ? Math.round(s.conf * 1000) / 1000 : 0,
    voicing: voicingAt(notes, s.from),
  }));
}

/**
 * True when the harmony is re-struck at beat t: a left-hand attack, or 2+ notes attacked together.
 */
function newAttackAt(notes: SongNote[], idx: number[], t: number): boolean {
  let count = 0;
  for (const i of idx) {
    const n = notes[i];
    if (Math.abs(n.time - t) > ON_TOL) continue;
    if (n.hand === 'L') return true;
    if (++count >= 2) return true;
  }
  return false;
}

function shouldSplit(ctx: Ctx, whole: Pick, infos: WindowInfo[], picks: Pick[], restruck: boolean): boolean {
  const [p1, p2] = picks;
  // A silent half (or a half with nothing clear while the other half has a chord) is its own segment.
  if ((infos[0].total <= EPS) !== (infos[1].total <= EPS)) return true;
  if (!p1.chord || !p2.chord) return false;
  if (sameChord(p1.chord, p2.chord)) return false;
  if (!whole.chord || whole.quality === null) return true;
  const wq = DEF[whole.quality];
  for (let h = 0; h < 2; h++) {
    const own = picks[h];
    if (own.quality === null) continue;
    const wholeHere = scoreChord(ctx, infos[h], whole.root, wq);
    if (restruck && own.score - wholeHere >= SPLIT_MARGIN) return true;
  }
  return false;
}

/** MIDI notes sounding at beat t (attacks up to ON_TOL late still count), sorted and deduped. */
function voicingAt(notes: SongNote[], t: number): number[] {
  const set = new Set<number>();
  for (const n of notes) {
    if (n.time > t + ON_TOL) break;
    if (n.time + n.dur > t + ON_TOL) set.add(n.midi);
  }
  return [...set].sort((x, y) => x - y);
}

export function analyzeSong(song: Song) {
  const keySig = detectKey(song);
  return { keySig, segments: analyzeChords(song, { keySig }) };
}
