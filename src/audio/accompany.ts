import { noteBus } from '../midi/noteBus';
import type { ChordSymbol } from '../notation/chords.types';

/**
 * Chord mode (auto-accompaniment): you play a chord, the app plays a matching part in the bass.
 * Notes go into the note bus as 'playback', so they sound, light the keys and sparkle.
 */

export type AccompStyle = 'bass' | 'bass5' | 'lowchord' | 'pulse' | 'oompah' | 'waltz' | 'alberti' | 'arpeggio';

export const ACCOMP_STYLES: { id: AccompStyle; label: string; hint: string }[] = [
  { id: 'bass', label: 'Bass note', hint: "Holds the chord's root, low down" },
  { id: 'bass5', label: 'Root + 5th', hint: 'Holds the root and fifth: a full, open sound' },
  { id: 'lowchord', label: 'Low chord', hint: 'Holds the whole chord in the octave below middle C' },
  { id: 'pulse', label: 'Steady beat', hint: 'The root on every beat' },
  { id: 'oompah', label: 'Oom-pah', hint: 'Bass note, then chord, alternating (4 beats)' },
  { id: 'waltz', label: 'Waltz', hint: 'Bass on 1, chord on 2 and 3 (3 beats)' },
  { id: 'alberti', label: 'Broken chord', hint: 'Low chord tones rolling 1-5-3-5 (Alberti bass)' },
  { id: 'arpeggio', label: 'Arpeggio', hint: 'Root, 5th, octave, 10th: rising and falling' },
];

const HELD_STYLES: AccompStyle[] = ['bass', 'bass5', 'lowchord'];
export const isRhythmic = (s: AccompStyle) => !HELD_STYLES.includes(s);

/** Bass root in octave 2 (C2–B2), chord tones from octave 3 up. */
export function voicing(chord: ChordSymbol) {
  const root2 = 36 + chord.root; // C2..B2
  const root3 = root2 + 12;
  const ivs = chord.pcs.map((pc) => (((pc - chord.root) % 12) + 12) % 12).sort((a, b) => a - b);
  const third = ivs.find((i) => i === 3 || i === 4 || i === 2 || i === 5) ?? 4; // sus chords use their 2nd/4th
  const fifth = ivs.find((i) => i === 7 || i === 6 || i === 8) ?? 7;
  return {
    bass: root2,
    fifth: root2 + fifth,
    octave: root3,
    third3: root3 + third,
    fifth3: root3 + fifth,
    chord3: ivs.map((i) => root3 + i), // close position above C3
  };
}

interface Step { beat: number; dur: number; notes: (v: ReturnType<typeof voicing>) => number[] }

/** One bar of each rhythmic style (beats are quarter notes). */
export const PATTERNS: Record<Exclude<AccompStyle, 'bass' | 'bass5' | 'lowchord'>, { beats: number; steps: Step[] }> = {
  pulse: { beats: 4, steps: [0, 1, 2, 3].map((b) => ({ beat: b, dur: 0.85, notes: (v) => [v.bass] })) },
  oompah: {
    beats: 4,
    steps: [
      { beat: 0, dur: 0.9, notes: (v) => [v.bass] },
      { beat: 1, dur: 0.6, notes: (v) => v.chord3 },
      { beat: 2, dur: 0.9, notes: (v) => [v.fifth] },
      { beat: 3, dur: 0.6, notes: (v) => v.chord3 },
    ],
  },
  waltz: {
    beats: 3,
    steps: [
      { beat: 0, dur: 0.95, notes: (v) => [v.bass] },
      { beat: 1, dur: 0.6, notes: (v) => v.chord3 },
      { beat: 2, dur: 0.6, notes: (v) => v.chord3 },
    ],
  },
  alberti: {
    beats: 2,
    steps: [0, 0.5, 1, 1.5].map((b, i) => ({ beat: b, dur: 0.48, notes: (v) => [[v.octave, v.fifth3, v.third3, v.fifth3][i]] })),
  },
  arpeggio: {
    beats: 4,
    steps: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((b, i) => ({
      beat: b,
      dur: 0.48,
      notes: (v) => [[v.bass, v.fifth, v.octave, v.third3, v.fifth3, v.third3, v.octave, v.fifth][i]],
    })),
  },
};

class Accompanist {
  private chord: ChordSymbol | null = null;
  private style: AccompStyle = 'bass5';
  private bpm = 90;
  private held: number[] = []; // notes sounding for held styles
  private timer = 0;
  private t0 = 0;
  private nextBeat = 0;
  private offs = new Set<number>(); // pending note-off timers
  private sounding = new Map<number, number>(); // midi -> count

  private on(m: number) {
    if (this.sounding.has(m)) noteBus.noteOff(m, 'playback');
    noteBus.noteOn(m, 0.55, 'playback');
    this.sounding.set(m, (this.sounding.get(m) ?? 0) + 1);
  }
  private off(m: number) {
    const c = this.sounding.get(m) ?? 0;
    if (c <= 0) return;
    if (c === 1) this.sounding.delete(m);
    else this.sounding.set(m, c - 1);
    noteBus.noteOff(m, 'playback');
  }

  setStyle(style: AccompStyle) {
    if (style === this.style) return;
    const chord = this.chord;
    this.stop();
    this.style = style;
    if (chord) this.setChord(chord);
  }

  setTempo(bpm: number) {
    // keep the pattern's place: re-anchor the clock at the current beat
    const now = performance.now();
    const beatNow = this.timer ? (now - this.t0) / (60000 / this.bpm) : 0;
    this.bpm = bpm;
    if (this.timer) {
      this.t0 = now - beatNow * (60000 / bpm);
    }
  }

  /** Change chord (null = you let go: stop). */
  setChord(chord: ChordSymbol | null) {
    const same = chord && this.chord && chord.name === this.chord.name;
    if (same) return;
    this.chord = chord;
    if (!chord) {
      this.stop();
      return;
    }
    if (!isRhythmic(this.style)) {
      const v = voicing(chord);
      const notes = this.style === 'bass' ? [v.bass] : this.style === 'bass5' ? [v.bass, v.fifth] : [v.bass, ...v.chord3];
      for (const m of this.held) this.off(m);
      this.held = notes;
      for (const m of notes) this.on(m);
      return;
    }
    // rhythmic: start the clock on the first chord; later changes apply from the next step
    if (!this.timer) {
      this.t0 = performance.now() + 30;
      this.nextBeat = 0;
      this.timer = window.setInterval(this.tick, 20);
      this.tick();
    }
  }

  private tick = () => {
    const chord = this.chord;
    if (!chord || !isRhythmic(this.style)) return;
    const pat = PATTERNS[this.style as keyof typeof PATTERNS];
    const msPerBeat = 60000 / this.bpm;
    const horizon = performance.now() + 60;
    const v = voicing(chord);
    // steps of the repeating bar, in absolute beats
    while (this.t0 + this.nextBeat * msPerBeat <= horizon) {
      const bar = Math.floor(this.nextBeat / pat.beats + 1e-9);
      const inBar = this.nextBeat - bar * pat.beats;
      const step = pat.steps.find((s) => Math.abs(s.beat - inBar) < 1e-6);
      if (step) {
        const at = this.t0 + this.nextBeat * msPerBeat - performance.now();
        const notes = step.notes(v);
        const startT = window.setTimeout(() => {
          this.offs.delete(startT);
          for (const m of notes) this.on(m);
          const endT = window.setTimeout(() => {
            this.offs.delete(endT);
            for (const m of notes) this.off(m);
          }, step.dur * msPerBeat);
          this.offs.add(endT);
        }, Math.max(0, at));
        this.offs.add(startT);
      }
      // advance to the next step start in this pattern
      const later = pat.steps.map((s) => s.beat).filter((b) => b > inBar + 1e-6);
      this.nextBeat = later.length ? bar * pat.beats + later[0] : (bar + 1) * pat.beats + pat.steps[0].beat;
    }
  };

  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    this.offs.forEach((t) => clearTimeout(t));
    this.offs.clear();
    for (const m of [...this.sounding.keys()]) {
      while (this.sounding.has(m)) this.off(m);
    }
    this.held = [];
    this.chord = null;
  }
}

export const accompanist = new Accompanist();
