/**
 * Built-in song library. All compositions are public domain; the arrangements
 * here are simple ones written for beginners.
 *
 * Each hand is written as its own sequence starting at beat 0 with a tiny text
 * format (see `seq`), then the hands are merged and sorted by time.
 */
import type { Hand, Song, SongNote } from './types';

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" -> 60, "F#3" -> 54, "Bb2" -> 46. */
function midiOf(name: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + PC[m[1]] + acc;
}

/**
 * Parse one hand: whitespace-separated tokens `NOTE:dur`, where NOTE is a note
 * name (`C4`, `F#3`, `Bb2`), a chord (`C3+E3+G3`) or `R` for a rest, and dur is
 * in beats (quarter = 1). `|` bar lines are ignored (they are only for reading).
 */
function seq(src: string, hand: Hand): { notes: SongNote[]; end: number } {
  const notes: SongNote[] = [];
  let t = 0;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [pitch, durStr] = tok.split(':');
    const dur = Number(durStr);
    if (!(dur > 0)) throw new Error(`Bad duration in token: ${tok}`);
    if (pitch !== 'R') {
      for (const n of pitch.split('+')) notes.push({ midi: midiOf(n), time: t, dur, hand });
    }
    t += dur;
  }
  return { notes, end: t };
}

/** Merge per-hand sequences, check they end together, sort by time. */
function hands(rh: string, lh: string): SongNote[] {
  const r = seq(rh, 'R');
  const l = seq(lh, 'L');
  if (r.end !== l.end) throw new Error(`Hands end at different beats: RH ${r.end}, LH ${l.end}`);
  return merge(r.notes, l.notes);
}

function merge(...parts: SongNote[][]): SongNote[] {
  return parts.flat().sort((a, b) => a.time - b.time || a.midi - b.midi);
}

const rep = (s: string, n: number) => Array(n).fill(s).join(' | ');

// ---------------------------------------------------------------------------
// 1. Twinkle Twinkle Little Star: the full tune (A B A) is 12 bars of 4/4.
// ---------------------------------------------------------------------------
const twinkleA_R = 'C4:1 C4:1 G4:1 G4:1 | A4:1 A4:1 G4:2 | F4:1 F4:1 E4:1 E4:1 | D4:1 D4:1 C4:2';
const twinkleB_R = 'G4:1 G4:1 F4:1 F4:1 | E4:1 E4:1 D4:2';
const twinkleA_L = 'C3:4 | F3:2 C3:2 | F3:2 C3:2 | G2:2 C3:2';
const twinkleB_L = 'C3:2 G2:2 | C3:2 G2:2';

const twinkle: Song = {
  id: 'twinkle',
  title: 'Twinkle Twinkle Little Star',
  composer: 'Traditional',
  bpm: 100,
  beatsPerBar: 4,
  difficulty: 1,
  source: 'built-in',
  notes: hands(
    [twinkleA_R, twinkleB_R, twinkleB_R, twinkleA_R].join(' | '),
    [twinkleA_L, twinkleB_L, twinkleB_L, twinkleA_L].join(' | '),
  ),
};

// ---------------------------------------------------------------------------
// 2. Ode to Joy: 16-bar theme in C major (A A' B A').
// ---------------------------------------------------------------------------
const odeA = 'E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 | C4:1 C4:1 D4:1 E4:1';
const odeR = [
  odeA, 'E4:1.5 D4:0.5 D4:2',
  odeA, 'D4:1.5 C4:0.5 C4:2',
  'D4:1 D4:1 E4:1 C4:1 | D4:1 E4:0.5 F4:0.5 E4:1 C4:1 | D4:1 E4:0.5 F4:0.5 E4:1 D4:1 | C4:1 D4:1 G3:2',
  odeA, 'D4:1.5 C4:0.5 C4:2',
].join(' | ');
const odeL = [
  'C3:4 | G2:4 | C3:4 | G2:4',
  'C3:4 | G2:4 | C3:4 | G2:2 C3:2',
  'G2:4 | G2:2 C3:2 | G2:4 | G2:4',
  'C3:4 | G2:4 | C3:4 | G2:2 C3:2',
].join(' | ');

const ode: Song = {
  id: 'ode-to-joy',
  title: 'Ode to Joy',
  composer: 'Ludwig van Beethoven',
  bpm: 104,
  beatsPerBar: 4,
  difficulty: 1,
  source: 'built-in',
  notes: hands(odeR, odeL),
};

// ---------------------------------------------------------------------------
// 3. Minuet in G (Petzold, BWV Anh. 114): bars 1-16, 3/4.
// ---------------------------------------------------------------------------
const minuetR1 =
  'D5:1 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5:1 G4:1 G4:1 | ' +
  'E5:1 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5:1 G4:1 G4:1 | ' +
  'C5:1 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4:1 C5:0.5 B4:0.5 A4:0.5 G4:0.5';
const minuetR = [
  minuetR1, 'F#4:1 G4:0.5 A4:0.5 B4:0.5 G4:0.5 | A4:3',
  minuetR1, 'A4:1 B4:0.5 A4:0.5 G4:0.5 F#4:0.5 | G4:3',
].join(' | ');
const minuetL = [
  // Bars 1-8: the original bass line.
  'G3+B3+D4:2 A3:1 | B3:3 | C4:3 | B3:3 | A3:3 | G3:3 | D4:1 B3:1 G3:1 | D4:1 D3:0.5 C4:0.5 B3:0.5 A3:0.5',
  // Bars 9-14: simplified to held harmony notes (not sure of every note of the
  // original here). Bars 15-16: the original cadence C D D | G G.
  'B3:3 | G3:3 | C4:3 | B3:3 | A3:3 | G3:3 | C4:1 D4:1 D3:1 | G3:2 G2:1',
].join(' | ');

const minuet: Song = {
  id: 'minuet-in-g',
  title: 'Minuet in G major',
  composer: 'Christian Petzold (attr. J. S. Bach)',
  bpm: 112,
  beatsPerBar: 3,
  difficulty: 2,
  source: 'built-in',
  notes: hands(minuetR, minuetL),
};

// ---------------------------------------------------------------------------
// 4. Für Elise: opening A section, 3/8 (beatsPerBar 1.5; sixteenth = 0.25).
// Bar 0 is the pickup, padded with a rest so every bar is complete. The A
// section is played twice (first ending leads back with E D#), then ends on A.
// ---------------------------------------------------------------------------
const eliseMotif = 'E5:0.25 D#5:0.25 E5:0.25 B4:0.25 D5:0.25 C5:0.25';
const eliseR1 = [
  eliseMotif,
  'A4:0.5 R:0.25 C4:0.25 E4:0.25 A4:0.25',
  'B4:0.5 R:0.25 E4:0.25 G#4:0.25 B4:0.25',
  'C5:0.5 R:0.25 E4:0.25 E5:0.25 D#5:0.25',
  eliseMotif,
  'A4:0.5 R:0.25 C4:0.25 E4:0.25 A4:0.25',
  'B4:0.5 R:0.25 E4:0.25 C5:0.25 B4:0.25',
].join(' | ');
const eliseAm = 'A2:0.25 E3:0.25 A3:0.25 R:0.75';
const eliseE = 'E2:0.25 E3:0.25 G#3:0.25 R:0.75';
const eliseL1 = ['R:1.5', eliseAm, eliseE, eliseAm, 'R:1.5', eliseAm, eliseE].join(' | ');
const eliseR = [
  'R:1 E5:0.25 D#5:0.25',
  eliseR1, 'A4:0.5 R:0.5 E5:0.25 D#5:0.25', // first ending
  eliseR1, 'A4:1.5', // final bar
].join(' | ');
const eliseL = ['R:1.5', eliseL1, eliseAm, eliseL1, 'A2:0.25 E3:0.25 A3:1'].join(' | ');

const furElise: Song = {
  id: 'fur-elise',
  title: 'Für Elise (opening)',
  composer: 'Ludwig van Beethoven',
  bpm: 66,
  beatsPerBar: 1.5,
  difficulty: 3,
  source: 'built-in',
  notes: hands(eliseR, eliseL),
};

// ---------------------------------------------------------------------------
// 5. Canon in D (simplified): the 8-note ground bass in half notes, 4 times,
// plus a closing D chord. RH alternates the famous half-note line
// (F# E D C# B A B C#) with a simple quarter-note chord-tone line written
// for this arrangement (not one of Pachelbel's violin parts).
// ---------------------------------------------------------------------------
const canonBass = 'D3:2 A2:2 | B2:2 F#2:2 | G2:2 D2:2 | G2:2 A2:2';
const canonHalves = 'F#5:2 E5:2 | D5:2 C#5:2 | B4:2 A4:2 | B4:2 C#5:2';
const canonQuarters =
  'A4:1 D5:1 C#5:1 E5:1 | D5:1 B4:1 C#5:1 A4:1 | B4:1 D5:1 A4:1 F#4:1 | G4:1 B4:1 A4:1 C#5:1';

const canon: Song = {
  id: 'canon-in-d',
  title: 'Canon in D (simplified)',
  composer: 'Johann Pachelbel',
  bpm: 76,
  beatsPerBar: 4,
  difficulty: 2,
  source: 'built-in',
  notes: hands(
    [canonHalves, canonQuarters, canonHalves, canonQuarters, 'F#4+A4+D5:4'].join(' | '),
    [rep(canonBass, 4), 'D2+D3:4'].join(' | '),
  ),
};

// ---------------------------------------------------------------------------
// 6. Prelude in C (WTC I, BWV 846): bars 1-8. Each bar is a five-note chord
// n1..n5 played as n1 n2 n3 n4 n5 n3 n4 n5, twice. LH holds n1 (half note)
// and n2 (from the 2nd sixteenth to the half bar); RH plays n3 n4 n5 twice.
// ---------------------------------------------------------------------------
const preludeChords = [
  'C4 E4 G4 C5 E5', // C
  'C4 D4 A4 D5 F5', // Dm7/C
  'B3 D4 G4 D5 F5', // G7/B
  'C4 E4 G4 C5 E5', // C
  'C4 E4 A4 E5 A5', // Am/C
  'C4 D4 F#4 A4 D5', // D7/C
  'B3 D4 G4 D5 G5', // G/B
  'B3 C4 E4 G4 C5', // Cmaj7/B
];

function preludeNotes(): SongNote[] {
  const out: SongNote[] = [];
  preludeChords.forEach((chord, bar) => {
    const [n1, n2, n3, n4, n5] = chord.split(' ').map(midiOf);
    for (const half of [0, 2]) {
      const t = bar * 4 + half;
      out.push({ midi: n1, time: t, dur: 2, hand: 'L' });
      out.push({ midi: n2, time: t + 0.25, dur: 1.75, hand: 'L' });
      [n3, n4, n5, n3, n4, n5].forEach((midi, i) => {
        out.push({ midi, time: t + 0.5 + i * 0.25, dur: 0.25, hand: 'R' });
      });
    }
  });
  return merge(out);
}

const prelude: Song = {
  id: 'prelude-in-c',
  title: 'Prelude in C major (bars 1–8)',
  composer: 'Johann Sebastian Bach',
  bpm: 60,
  beatsPerBar: 4,
  difficulty: 2,
  source: 'built-in',
  notes: preludeNotes(),
};

// ---------------------------------------------------------------------------
// 7. Gymnopédie No. 1: 4 intro bars of the Gmaj7 / Dmaj7 alternation, then
// 16 bars of melody. The second 8-bar phrase is simplified to a repeat of the
// first (the original varies it). While the RH holds its low F#4, the LH
// chords leave out their F#4 so the two hands never share a key.
// ---------------------------------------------------------------------------
const gymG = 'G2:1 B3+D4+F#4:2';
const gymD = 'D2:1 A3+C#4+F#4:2';
const gymGnoF = 'G2:1 B3+D4:2';
const gymDnoF = 'D2:1 A3+C#4:2';
const gymPhraseR = 'R:1 F#5:1 A5:1 | G5:1 F#5:1 C#5:1 | B4:1 C#5:1 D5:1 | A4:3 | F#4:12';
const gymPhraseL = [gymG, gymD, gymG, gymD, gymGnoF, gymDnoF, gymGnoF, gymDnoF].join(' | ');

const gymnopedie: Song = {
  id: 'gymnopedie-1',
  title: 'Gymnopédie No. 1',
  composer: 'Erik Satie',
  bpm: 72,
  beatsPerBar: 3,
  difficulty: 2,
  source: 'built-in',
  notes: hands(
    ['R:12', gymPhraseR, gymPhraseR].join(' | '),
    [gymG, gymD, gymG, gymD, gymPhraseL, gymPhraseL].join(' | '),
  ),
};

// ---------------------------------------------------------------------------
// 8. Mary Had a Little Lamb: 8 bars of 4/4, RH in C position, LH whole notes.
// ---------------------------------------------------------------------------
const mary: Song = {
  id: 'mary-had-a-little-lamb',
  title: 'Mary Had a Little Lamb',
  composer: 'Traditional',
  bpm: 100,
  beatsPerBar: 4,
  difficulty: 1,
  source: 'built-in',
  notes: hands(
    'E4:1 D4:1 C4:1 D4:1 | E4:1 E4:1 E4:2 | D4:1 D4:1 D4:2 | E4:1 G4:1 G4:2 | ' +
      'E4:1 D4:1 C4:1 D4:1 | E4:1 E4:1 E4:1 E4:1 | D4:1 D4:1 E4:1 D4:1 | C4:4',
    'C3:4 | C3:4 | G2:4 | C3:4 | C3:4 | C3:4 | G2:4 | C3:4',
  ),
};

// ---------------------------------------------------------------------------
// 9. Frère Jacques: the round's 4 phrases, each played twice (8 bars of 4/4).
// ---------------------------------------------------------------------------
const frere: Song = {
  id: 'frere-jacques',
  title: 'Frère Jacques',
  composer: 'Traditional',
  bpm: 96,
  beatsPerBar: 4,
  difficulty: 1,
  source: 'built-in',
  notes: hands(
    [
      rep('C4:1 D4:1 E4:1 C4:1', 2),
      rep('E4:1 F4:1 G4:2', 2),
      rep('G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:1 C4:1', 2),
      rep('C4:1 G3:1 C4:2', 2),
    ].join(' | '),
    [rep('C3:4', 6), rep('C3:1 G2:1 C3:2', 2)].join(' | '),
  ),
};

// ---------------------------------------------------------------------------
// 10. Jingle Bells: the 16-bar chorus in C major, LH C / F / G bass.
// ---------------------------------------------------------------------------
const jingleOpen = 'E4:1 E4:1 E4:2 | E4:1 E4:1 E4:2 | E4:1 G4:1 C4:1.5 D4:0.5 | E4:4';
const jingle: Song = {
  id: 'jingle-bells',
  title: 'Jingle Bells (chorus)',
  composer: 'James Lord Pierpont',
  bpm: 112,
  beatsPerBar: 4,
  difficulty: 1,
  source: 'built-in',
  notes: hands(
    [
      jingleOpen,
      'F4:1 F4:1 F4:1.5 F4:0.5 | F4:1 E4:1 E4:1 E4:0.5 E4:0.5 | E4:1 D4:1 D4:1 E4:1 | D4:2 G4:2',
      jingleOpen,
      'F4:1 F4:1 F4:1 F4:1 | F4:1 E4:1 E4:1 E4:0.5 E4:0.5 | G4:1 G4:1 F4:1 D4:1 | C4:4',
    ].join(' | '),
    [rep('C3:4', 4), 'F3:4 | C3:4 | G2:4 | G2:4', rep('C3:4', 4), 'F3:4 | C3:4 | G2:4 | C3:4'].join(' | '),
  ),
};

// ---------------------------------------------------------------------------
// 11. Lightly Row: 16 bars of 4/4 (A A' B A'), RH in C position.
// ---------------------------------------------------------------------------
const lightlyA = 'G4:1 E4:1 E4:2 | F4:1 D4:1 D4:2';
const lightlyEnd = 'C4:1 E4:1 G4:1 G4:1 | C4:4';
const lightly: Song = {
  id: 'lightly-row',
  title: 'Lightly Row',
  composer: 'Traditional',
  bpm: 100,
  beatsPerBar: 4,
  difficulty: 1,
  source: 'built-in',
  notes: hands(
    [
      lightlyA, 'C4:1 D4:1 E4:1 F4:1 | G4:1 G4:1 G4:2',
      lightlyA, lightlyEnd,
      'D4:1 D4:1 D4:1 D4:1 | D4:1 E4:1 F4:2 | E4:1 E4:1 E4:1 E4:1 | E4:1 F4:1 G4:2',
      lightlyA, lightlyEnd,
    ].join(' | '),
    [
      'C3:4 | G2:4 | C3:4 | C3:4',
      'C3:4 | G2:4 | C3:4 | C3:4',
      'G2:4 | G2:4 | C3:4 | C3:4',
      'C3:4 | G2:4 | C3:4 | C3:4',
    ].join(' | '),
  ),
};

// ---------------------------------------------------------------------------
// 12. Greensleeves (simplified): the 16-bar A section in A minor, written in
// 3/4 (quarter + eighth rhythms of the usual 6/8 version doubled up). Bar 0
// is the pickup, padded with a rest. The last A is held through bars 15-16.
// LH: one dotted-half bass note per bar (A / C / G / E / F), our own choice.
// ---------------------------------------------------------------------------
const greenR = [
  'R:2 A4:1',
  'C5:2 D5:1 | E5:1.5 F5:0.5 E5:1 | D5:2 B4:1 | G4:1.5 A4:0.5 B4:1',
  'C5:2 A4:1 | A4:1.5 G#4:0.5 A4:1 | B4:2 G#4:1 | E4:2 A4:1',
  'C5:2 D5:1 | E5:1.5 F5:0.5 E5:1 | D5:2 B4:1 | G4:1.5 A4:0.5 B4:1',
  'C5:1.5 B4:0.5 A4:1 | G#4:1.5 F#4:0.5 G#4:1 | A4:6',
].join(' | ');
const greenL = [
  'R:3',
  'A2:3 | C3:3 | G2:3 | E2:3 | A2:3 | A2:3 | E2:3 | E2:3',
  'A2:3 | C3:3 | G2:3 | E2:3 | F2:3 | E2:3 | A2:6',
].join(' | ');

const greensleeves: Song = {
  id: 'greensleeves',
  title: 'Greensleeves (simplified)',
  composer: 'Traditional',
  bpm: 84,
  beatsPerBar: 3,
  difficulty: 2,
  source: 'built-in',
  notes: hands(greenR, greenL),
};

// ---------------------------------------------------------------------------
// 13. Schumann, Melody (Album for the Young, Op. 68 No. 1): bars 1-12, i.e.
// the opening phrase (its repeat not written out) and the phrase that answers
// it, ending on the tonic. Notes follow the original: RH melody, LH eighths.
// Bar 8: the RH inner voice (A C B under the held F) is added separately; its
// last eighth, D, is the same key as the melody's D and is played once.
// Bar 12: the LH ends on a quarter C (as in the piece's final bar) instead of
// the C E that lead on into the next phrase.
// ---------------------------------------------------------------------------
const melodyR = [
  'E5:1 D5:1 C5:1 B4:1 | A4:0.5 C5:0.5 B4:0.5 D5:0.5 C5:1 G4:1 | G5:1 F5:1 E5:1 C5:1 | B4:1 F#4+A4:1 G4:1 R:1',
  'D5:1 C5:1 B4:1 R:1 | F5:1 E5:1 D5:1 R:1 | A5:1 G5:1 F5:1 E5:1 | D5:0.5 F5:0.5 E5:0.5 G5:0.5 F5:1.5 D5:0.5',
  'C5+E5:1 D5:1 C5:1 B4:1 | A4:0.5 C5:0.5 B4:0.5 D5:0.5 C5:1 G4:1 | A5:1 G5:1 B4+F5:1 C5+E5:1 | D5:0.5 F5:0.5 B4:0.5 D5:0.5 C5:1 R:1',
].join(' | ');
const melodyL1 = 'C4:0.5 G4:0.5 F4:0.5 G4:0.5 E4:0.5 G4:0.5 C4:0.5 E4:0.5';
const melodyL2 = 'F4:0.5 D4:0.5 G4:0.5 F4:0.5 E4:0.5 F4:0.5 E4:0.5';
const melodyL = [
  melodyL1, `${melodyL2} D4:0.5`,
  'E4:0.5 G4:0.5 D4:0.5 G4:0.5 C4:0.5 G4:0.5 E4:0.5 G4:0.5',
  'D4:0.5 G4:0.5 C4:0.5 D4:0.5 B3:0.5 D4:0.5 G3:1',
  'F4:0.5 G4:0.5 E4:0.5 G4:0.5 D4:0.5 G4:0.5 F#4:0.5 G4:0.5',
  'D4:0.5 G4:0.5 C4:0.5 G4:0.5 B3:0.5 G4:0.5 F#4:0.5 G4:0.5',
  'F4:0.5 G4:0.5 E4:0.5 G4:0.5 D4:0.5 G4:0.5 C4:0.5 G4:0.5',
  'B3:0.5 G4:0.5 C4:0.5 C#4:0.5 D4:1 G4:1',
  melodyL1, `${melodyL2} C4:0.5`,
  'F4:0.5 C5:0.5 E4:0.5 C5:0.5 D4:0.5 G4:0.5 C4:0.5 G4:0.5',
  'F4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:0.5 G4:0.5 C4:1',
].join(' | ');

const schumannMelody: Song = {
  id: 'schumann-melody',
  title: 'Melody, Op. 68 No. 1',
  composer: 'Robert Schumann',
  bpm: 76,
  beatsPerBar: 4,
  difficulty: 2,
  source: 'built-in',
  // Inner voice of bar 8 (starts at beat 7 * 4 + 2 = 30).
  notes: merge(hands(melodyR, melodyL), seq('R:30 A4:0.5 C5:0.5 B4:0.5', 'R').notes),
};

// ---------------------------------------------------------------------------
// 14. Burgmüller, Arabesque (Op. 100 No. 2): the opening, 2/4 (10 bars).
// Two bars of LH chords alone, the four sixteenth-note runs, the phrase that
// answers them, and the second-ending bar. Staccato and accents are not shown.
// ---------------------------------------------------------------------------
const am = 'A3+C4+E4:1';
const arabesqueR = [
  'R:2 | R:2',
  'A4:0.25 B4:0.25 C5:0.25 B4:0.25 A4:0.5 R:0.5',
  'A4:0.25 B4:0.25 C5:0.25 D5:0.25 E5:0.5 R:0.5',
  'D5:0.25 E5:0.25 F5:0.25 G5:0.25 A5:0.5 R:0.5',
  'A5:0.25 B5:0.25 C6:0.25 D6:0.25 E6:0.5 R:0.5',
  // The D in bar 8 is tied over the bar line into bar 9.
  'R:0.5 E5:0.5 E5:0.5 F5:0.5 | D5:0.5 R:0.5 D5:1.5 G5:0.5 D5:0.5 E5:0.5',
  'C5:1 C6:0.5 R:0.5',
].join(' | ');
const arabesqueL = [
  rep(`${am} ${am}`, 4),
  'A3+D4+F4:1 A3+D4+F4:1', `${am} ${am}`,
  'G3+C4+E4:1 G3+C4+E4:1', rep('G3+B3+F4:1 G3+B3+F4:1', 2),
  // Held to the end of the bar (originally a dotted quarter and an eighth
  // rest) so the song ends on a bar line.
  'C4+E4:2',
].join(' | ');

const arabesque: Song = {
  id: 'burgmuller-arabesque',
  title: 'Arabesque, Op. 100 No. 2 (opening)',
  composer: 'Friedrich Burgmüller',
  bpm: 96,
  beatsPerBar: 2,
  difficulty: 3,
  source: 'built-in',
  notes: hands(arabesqueR, arabesqueL),
};

// ---------------------------------------------------------------------------
// 15. Clementi, Sonatina in C, Op. 36 No. 1, 1st movement: bars 1-15 (the
// exposition, ending in G). The original is in cut time (2/2); written here in
// 4/4 with the same notes. The LH is the original's: single bass notes on the
// beat, with short broken-chord figures in bars 9, 11 and 15.
// ---------------------------------------------------------------------------
const clementiR = [
  'C5:1 E5:0.5 C5:0.5 G4:1 G4:1 | C5:1 E5:0.5 C5:0.5 G4:1 G5:1',
  'F5:0.5 E5:0.5 D5:0.5 C5:0.5 B4:0.5 C5:0.5 B4:0.5 C5:0.5 | D5:0.5 C5:0.5 B4:0.5 A4:0.5 G4:1 R:1',
  'C5:1 E5:0.5 C5:0.5 G4:1 G4:1 | E5:1 G5:0.5 E5:0.5 C5:1 E5:0.5 C5:0.5',
  'D5:0.5 B4:0.5 C5:0.5 A4:0.5 B4:0.5 G4:0.5 A4:0.5 F#4:0.5 | G4:0.5 A4:0.5 B4:0.5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 G5:0.5',
  'A4:1 A5:1 A5:1 A5:1 | B4:0.5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 G5:0.5 A5:0.5 B5:0.5',
  'C5:1 C6:1 C6:1 C6:1 | D5:0.5 G5:0.5 B5:0.5 D6:0.5 C6:0.5 B5:0.5 A5:0.5 G5:0.5',
  'F#5:0.5 E5:0.5 G5:0.5 F#5:0.5 A5:0.5 G5:0.5 F#5:0.5 E5:0.5 | E5:0.5 D5:0.5 C5:0.5 B4:0.5 D5:0.5 C5:0.5 B4:0.5 A4:0.5',
  // Held for the whole bar (originally a half note and a half rest) so the
  // song ends on a bar line.
  'G4:4',
].join(' | ');
const clementiL = [
  'C3:1 R:3 | C3:1 R:3 | C3:1 R:1 C3:1 R:1 | G2:1 R:1 G3:0.5 F3:0.5 E3:0.5 D3:0.5',
  'C3:1 R:3 | C4:1 R:2 F#3:1 | G3:1 C3:1 D3:1 D2:1 | G2:1 R:3',
  'F#3:0.5 D4:0.5 A3:0.5 D4:0.5 F#3:0.5 D4:0.5 A3:0.5 D4:0.5 | G3:1 R:3',
  'A3:0.5 D4:0.5 C4:0.5 D4:0.5 A3:0.5 D4:0.5 C4:0.5 D4:0.5 | B3:1 R:3',
  'C4:1 R:1 C3:1 R:1 | D3:1 R:1 D2:1 R:1 | G2:0.5 B2:0.5 D3:0.5 G3:0.5 G2:1 R:1',
].join(' | ');

const clementi: Song = {
  id: 'clementi-sonatina-op36-1',
  title: 'Sonatina in C, Op. 36 No. 1 (1st mvt, opening)',
  composer: 'Muzio Clementi',
  bpm: 100,
  beatsPerBar: 4,
  difficulty: 2,
  source: 'built-in',
  notes: hands(clementiR, clementiL),
};

export const SONGS: Song[] = [
  twinkle, ode, minuet, furElise, canon, prelude, gymnopedie,
  mary, frere, jingle, lightly, greensleeves, schumannMelody, arabesque, clementi,
];
