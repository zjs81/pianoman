import type { ChordSymbol, QualityId } from './chords.types';
import { QUALITIES, chordTones, spellChord } from './chords';

/**
 * Name what you're holding: a chord (with inversion) for 3+ different notes,
 * or an interval for 2. Used by Free Play.
 */

/** Simpler chords first, so ambiguous note sets get the friendliest name. */
const ORDER: QualityId[] = [
  'maj', 'min', 'dim', 'aug', '7', 'maj7', 'm7', 'sus4', 'sus2', '6', 'm6', 'dim7', 'm7b5', 'add9', '5',
  'madd9', '7sus4', 'mMaj7', '7#5', '7b5', 'augMaj7', 'add11',
  '9', 'maj9', 'm9', '6/9', 'm6/9', '7b9', '7#9', '9sus4',
  '7#11', 'maj7#11', '11', 'm11', '13', 'maj13', 'm13',
];

/**
 * Notes pianists often leave out (as intervals above the root, mod 12): the perfect 5th in any
 * chord of 4+ notes, and in 13th chords the 9th too. E.g. C–E–B♭–A is still C13.
 */
function omittable(q: QualityId, intervals: number[]): Set<number> {
  const out = new Set<number>();
  const ivs = intervals.map(mod12);
  if (ivs.length >= 4 && ivs.includes(7) && !['5', 'sus2', 'sus4'].includes(q)) out.add(7);
  if (q === '13' || q === 'maj13' || q === 'm13' || q === 'm11') out.add(2);
  if (q === '11') out.add(4); // the 3rd clashes with the 11th, so it's usually dropped
  return out;
}

const mod12 = (n: number) => ((n % 12) + 12) % 12;
const AWKWARD = /B♯|E♯|C♭|F♭|𝄪|𝄫/;

export interface Identified {
  chord: ChordSymbol;
  /** 0 = root position, 1 = first inversion (third in the bass), 2 = second (fifth), 3 = third (seventh) */
  inversion: number;
}

/** Spell with sharps or flats, whichever reads more naturally (no B♯/E♯, fewer accidentals). */
function bestSpelling(root: number, q: QualityId, bass: number): ChordSymbol {
  const options = [spellChord(root, q, bass, 'C'), spellChord(root, q, bass, 'F'), spellChord(root, q, bass, 'Eb')];
  const score = (c: ChordSymbol) =>
    (AWKWARD.test(c.noteNames.join(' ') + c.name) ? 10 : 0) + c.noteNames.filter((n) => /[♯♭]/.test(n)).length;
  return options.reduce((best, c) => (score(c) < score(best) ? c : best));
}

export function identifyChord(midis: Iterable<number>): Identified | null {
  const notes = [...midis].sort((a, b) => a - b);
  if (!notes.length) return null;
  const pcs = new Set(notes.map(mod12));
  if (pcs.size < 3) return null;
  const bass = mod12(notes[0]);

  let found: { root: number; q: QualityId } | null = null;
  let foundRank = Infinity;
  for (const root of pcs) {
    ORDER.forEach((q, qi) => {
      const full = new Set(chordTones(root, q));
      if (![...pcs].every((p) => full.has(p))) return; // you played a note that isn't in this chord
      const skip = omittable(q, QUALITIES[q].intervals);
      const missing = [...full].filter((t) => !pcs.has(t));
      if (!missing.every((t) => skip.has(mod12(t - root)))) return; // a note it needs is missing
      // prefer: root in the bass, then simpler chord types, then fuller voicings
      const rank = (root === bass ? 0 : 1000) + qi * 3 + missing.length;
      if (rank < foundRank) {
        found = { root, q };
        foundRank = rank;
      }
    });
  }
  if (!found) return null;
  const { root, q } = found as { root: number; q: QualityId };
  const chord = bestSpelling(root, q, bass);
  const steps = mod12(bass - root);
  const inversion = steps === 0 ? 0 : [3, 4].includes(steps) ? 1 : [6, 7, 8].includes(steps) ? 2 : [9, 10, 11].includes(steps) ? 3 : 0;
  return { chord, inversion };
}

const INTERVALS = ['unison', 'minor 2nd', 'major 2nd', 'minor 3rd', 'major 3rd', 'perfect 4th', 'tritone', 'perfect 5th', 'minor 6th', 'major 6th', 'minor 7th', 'major 7th'];

/** For exactly two different notes: the interval between them, e.g. "major 3rd". */
export function intervalName(midis: Iterable<number>): string | null {
  const notes = [...new Set(midis)].sort((a, b) => a - b);
  if (notes.length !== 2) return null;
  const d = notes[1] - notes[0];
  if (d === 12) return 'octave';
  const base = INTERVALS[d % 12];
  return d > 12 ? `${base} (+ ${Math.floor(d / 12)} octave${d >= 24 ? 's' : ''})` : base;
}

export const INVERSION_NAMES = ['root position', '1st inversion', '2nd inversion', '3rd inversion'];
