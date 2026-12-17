/**
 * "Echo a song": learn a real tune by ear, phrase by phrase, then hear your phrases put back
 * together, then play it all the way through (whole → parts → whole).
 *
 * Pure logic: phrases from a song's right-hand melody, and stitching your attempts into one take.
 */

import type { Song } from '../songs/types';
import type { EchoLevel, EchoNote, EchoPhrase } from './echo';

/** Beginner tunes that sit in (or near) right-hand C position. */
export const ECHO_SONG_IDS = ['mary-had-a-little-lamb', 'ode-to-joy', 'twinkle', 'frere-jacques', 'lightly-row'];

export interface SongPhrase {
  phrase: EchoPhrase;
  /** where the phrase's first note falls in the song (beats) */
  startBeat: number;
  /** bars covered, 1-based, inclusive */
  bars: [number, number];
}

/** Most notes in one phrase: more is too much to hold in your ear. */
export const MAX_PHRASE_NOTES = 8;

/** The melody: right-hand notes, top note of any chord, in time order. */
export function melodyOf(song: Song): EchoNote[] {
  const rh = song.notes.filter((n) => n.hand === 'R');
  const byTime = new Map<number, EchoNote>();
  for (const n of rh) {
    const t = Math.round(n.time * 1000) / 1000;
    const cur = byTime.get(t);
    if (!cur || n.midi > cur.midi) byTime.set(t, { midi: n.midi, time: t, dur: n.dur });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** The level settings used for scoring a song phrase: pitches decide pass/fail, rhythm is reported. */
export function songLevel(song: Song, melody: EchoNote[] = melodyOf(song)): EchoLevel {
  const low = Math.min(...melody.map((n) => n.midi));
  return {
    id: 450,
    title: song.title,
    blurb: '',
    hand: 'R',
    thumb: low,
    span: 'octave',
    length: [1, MAX_PHRASE_NOTES],
    rhythm: 'even',
    startKnown: true,
    bpm: song.bpm,
  };
}

/**
 * Split the melody into phrases: two bars at a time, or one bar when two would be more than
 * MAX_PHRASE_NOTES. Each phrase's notes start at beat 0.
 */
export function songPhrases(song: Song): SongPhrase[] {
  const melody = melodyOf(song);
  if (!melody.length) return [];
  const level = songLevel(song, melody);
  const bpb = song.beatsPerBar;
  const lastBar = Math.floor((melody[melody.length - 1].time + 1e-6) / bpb);
  const inBars = (a: number, b: number) => melody.filter((n) => n.time >= a * bpb - 1e-6 && n.time < (b + 1) * bpb - 1e-6);
  const out: SongPhrase[] = [];
  let bar = 0;
  while (bar <= lastBar) {
    let end = Math.min(lastBar, bar + 1);
    let notes = inBars(bar, end);
    if (notes.length > MAX_PHRASE_NOTES && end > bar) {
      end = bar;
      notes = inBars(bar, end);
    }
    if (notes.length) {
      const start = notes[0].time;
      const rel = notes.map((n) => ({ midi: n.midi, time: n.time - start, dur: n.dur }));
      out.push({ phrase: { level, notes: rel, bpm: song.bpm, startNote: rel[0].midi }, startBeat: start, bars: [bar + 1, end + 1] });
    }
    bar = end + 1;
  }
  return out;
}

/** The whole melody as one phrase (for the final run-through). */
export function wholeMelody(song: Song): EchoPhrase {
  const melody = melodyOf(song);
  const start = melody[0]?.time ?? 0;
  const notes = melody.map((n) => ({ ...n, time: n.time - start }));
  return { level: songLevel(song, melody), notes, bpm: song.bpm, startNote: notes[0]?.midi ?? 60 };
}

/** One key press you made (performance.now() ms; velocity 0..1). */
export interface Pressed { midi: number; on: number; off: number | null; velocity: number }
export interface StitchEvent { t: number; type: 'on' | 'off'; note: number; vel: number }

/**
 * Put your phrase attempts together into one performance at the song's tempo.
 * Inside each phrase your own rhythm is kept (stretched evenly so its first-to-last note
 * spans the written length); each phrase starts where it belongs in the song.
 * A phrase you didn't play is filled in quietly from the original, so the tune stays whole.
 */
export function stitchTake(phrases: SongPhrase[], attempts: (Pressed[] | undefined)[], msPerBeat: number, leadMs = 400): { events: StitchEvent[]; filled: number } {
  const events: StitchEvent[] = [];
  let filled = 0;
  phrases.forEach((p, i) => {
    const at = leadMs + p.startBeat * msPerBeat;
    const nextAt = i + 1 < phrases.length ? leadMs + phrases[i + 1].startBeat * msPerBeat : Infinity;
    const notes = p.phrase.notes;
    const writtenSpan = (notes[notes.length - 1].time - notes[0].time) * msPerBeat;
    const played = (attempts[i] ?? []).slice().sort((a, b) => a.on - b.on);
    if (!played.length) {
      filled++;
      for (const n of notes) {
        const on = at + n.time * msPerBeat;
        events.push({ t: on, type: 'on', note: n.midi, vel: 0.3 });
        events.push({ t: Math.min(on + n.dur * msPerBeat * 0.95, nextAt - 5), type: 'off', note: n.midi, vel: 0 });
      }
      return;
    }
    const first = played[0].on;
    const span = played[played.length - 1].on - first;
    // stretch your timing to fit the phrase (a single note just starts on time)
    const k = span > 30 && writtenSpan > 0 ? writtenSpan / span : 1;
    const lastWritten = notes[notes.length - 1];
    played.forEach((n, j) => {
      const on = at + (n.on - first) * k;
      const rawOff = n.off === null ? n.on + 500 : n.off;
      let off = on + Math.max(80, (rawOff - n.on) * k);
      // the last note rings for its written length at most; nothing spills into the next phrase
      if (j === played.length - 1) off = Math.min(off, on + lastWritten.dur * msPerBeat);
      off = Math.min(off, nextAt - 5);
      events.push({ t: on, type: 'on', note: n.midi, vel: n.velocity });
      events.push({ t: Math.max(on + 40, off), type: 'off', note: n.midi, vel: 0 });
    });
  });
  events.sort((a, b) => a.t - b.t || (a.type === 'off' ? -1 : 1));
  return { events, filled };
}
