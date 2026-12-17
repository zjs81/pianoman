import { click, clickUnit } from '../audio/metronome';
import { noteBus } from '../midi/noteBus';
import type { Hand, Song, SongNote } from '../songs/types';

/**
 * Plays a Song by sending its notes into the note bus (source 'playback'),
 * so the speakers, virtual keyboard and effects all react as if someone were playing.
 * Position is kept in beats; speed scales the tempo.
 */

export interface PlaybackState {
  song: Song | null;
  playing: boolean;
  /** Current position in beats (negative = lead-in before the first bar). */
  pos: number;
  speed: number;
  hands: Record<Hand, boolean>; // which hands are heard
  loop: boolean;
}

/** Index of the first note starting at or after `beat` (notes are sorted by time). */
export function firstNoteAt(notes: SongNote[], beat: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].time < beat) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type Tempos = NonNullable<Song['tempos']>;

// Tempo arrays are immutable after import. Share elapsed times across views.
const elapsed = new WeakMap<Tempos, Float64Array>();

function tempoIndex(t: Tempos, beat: number) {
  let lo = 0;
  let hi = t.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (t[mid].beat <= beat) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Tempo (bpm) in effect at a beat. */
export function bpmAt(song: Song, beat: number): number {
  const t = song.tempos;
  return t?.length ? t[tempoIndex(t, beat)].bpm : song.bpm;
}

/** Seconds from the start of the song to a beat (at 100% speed), following tempo changes. */
export function secondsAt(song: Song, beat: number): number {
  const t = song.tempos;
  if (!t?.length) return (beat * 60) / song.bpm;
  if (beat <= t[0].beat) return 0;
  let times = elapsed.get(t);
  if (!times) {
    times = new Float64Array(t.length);
    for (let i = 1; i < t.length; i++) {
      times[i] = times[i - 1] + ((t[i].beat - t[i - 1].beat) * 60) / t[i - 1].bpm;
    }
    elapsed.set(t, times);
  }
  const i = tempoIndex(t, beat);
  return times[i] + ((beat - t[i].beat) * 60) / t[i].bpm;
}

export function songLength(song: Song): number {
  const end = song.notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
  return Math.ceil(end / song.beatsPerBar) * song.beatsPerBar;
}

class Playback {
  private state: PlaybackState = { song: null, playing: false, pos: 0, speed: 1, hands: { L: true, R: true }, loop: false };
  private listeners = new Set<() => void>();
  private positionListeners = new Set<(pos: number) => void>();
  private raf = 0;
  private lastT = 0;
  private next = 0; // index of next note to start
  private sounding: SongNote[] = [];
  private length = 0;
  /** Position updates happen every frame; UI listeners only hear about it ~10x/s. */
  private lastNotify = 0;
  /** Metronome: clicks on each beat (scheduled on the audio clock, slightly ahead). */
  private clicking = false;
  private clickedUpTo = -Infinity;
  /** Stop (or loop) here instead of at the end of the song. */
  private rangeEnd: number | null = null;
  private rangeStart: number | null = null;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  // Let moving displays follow the same frame that triggered the notes.
  subscribePosition = (fn: (pos: number) => void) => {
    this.positionListeners.add(fn);
    return () => { this.positionListeners.delete(fn); };
  };
  getState = () => this.state;
  /** Exact position for per-frame drawing. */
  get pos() {
    return this.state.pos;
  }
  get songLength() {
    return this.length;
  }

  private set(patch: Partial<PlaybackState>) {
    this.state = { ...this.state, ...patch };
    if (patch.pos !== undefined) this.positionListeners.forEach((fn) => fn(this.state.pos));
    this.listeners.forEach((fn) => fn());
  }

  load(song: Song) {
    this.stop();
    this.rangeStart = this.rangeEnd = null;
    this.clicking = false;
    this.length = songLength(song);
    this.set({ song, pos: -song.beatsPerBar });
    this.next = 0;
  }

  unload() {
    this.pause();
    this.length = 0;
    this.next = 0;
    this.set({ song: null, pos: 0 });
  }

  play() {
    if (!this.state.song || this.state.playing) return;
    if (this.state.pos >= (this.rangeEnd ?? this.length)) this.seek((this.rangeStart ?? 0) - this.state.song.beatsPerBar);
    this.lastT = performance.now();
    this.clickedUpTo = this.state.pos - 1e-6;
    this.set({ playing: true });
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    cancelAnimationFrame(this.raf);
    this.releaseAll();
    if (this.state.playing) this.set({ playing: false });
  }

  toggle() {
    if (this.state.playing) this.pause();
    else this.play();
  }

  stop() {
    this.pause();
    if (this.state.song) this.seek(-this.state.song.beatsPerBar);
  }

  seek(beat: number) {
    this.releaseAll();
    const song = this.state.song;
    if (!song) return;
    const pos = Math.max(-song.beatsPerBar, Math.min(beat, this.length));
    this.next = firstNoteAt(song.notes, pos);
    this.clickedUpTo = pos - 1e-6;
    this.set({ pos });
  }

  setSpeed(speed: number) {
    this.set({ speed });
  }

  setHand(hand: Hand, on: boolean) {
    if (!on) {
      for (const n of this.sounding.filter((s) => s.hand === hand)) noteBus.noteOff(n.midi, 'playback');
      this.sounding = this.sounding.filter((s) => s.hand !== hand);
    }
    this.set({ hands: { ...this.state.hands, [hand]: on } });
  }

  setLoop(loop: boolean) {
    this.set({ loop });
  }

  /** Turn metronome clicks on or off (they also count you in during the lead-in bar). */
  setClick(on: boolean) {
    this.clicking = on;
    this.clickedUpTo = this.state.pos - 1e-6;
  }

  /** Play only bars [from, to) (in beats); null = whole song. Looping returns to `from`. */
  setRange(from: number | null, to: number | null) {
    this.rangeStart = from;
    this.rangeEnd = to;
  }

  /** Beats per millisecond right now (tempo × speed). */
  rate(): number {
    const song = this.state.song;
    if (!song) return 0;
    return (bpmAt(song, Math.max(0, this.state.pos)) / 60000) * this.state.speed;
  }

  /** Song position (beats) at a performance.now() time: exact even between frames. */
  beatAt(perfMs: number): number {
    if (!this.state.playing) return this.state.pos;
    return this.state.pos + (perfMs - this.lastT) * this.rate();
  }

  /** performance.now() time at which a (near-future) beat will be reached. */
  timeOfBeat(beat: number): number {
    const r = this.rate();
    return r > 0 ? this.lastT + (beat - this.state.pos) / r : Infinity;
  }

  private releaseAll() {
    for (const n of this.sounding) noteBus.noteOff(n.midi, 'playback');
    this.sounding = [];
  }

  private tick = (t: number) => {
    const song = this.state.song!;
    const dt = Math.min(0.1, (t - this.lastT) / 1000);
    this.lastT = t;
    const pos = this.state.pos + dt * (bpmAt(song, Math.max(0, this.state.pos)) / 60) * this.state.speed;

    // end notes
    const still: SongNote[] = [];
    for (const n of this.sounding) {
      if (n.time + n.dur <= pos) noteBus.noteOff(n.midi, 'playback');
      else still.push(n);
    }
    this.sounding = still;

    // start notes
    const notes = song.notes;
    while (this.next < notes.length && notes[this.next].time <= pos) {
      const n = notes[this.next++];
      if (!this.state.hands[n.hand]) continue;
      // retrigger: if this key is already sounding from an earlier note, end that one first
      const dup = this.sounding.findIndex((s) => s.midi === n.midi);
      if (dup >= 0) {
        noteBus.noteOff(n.midi, 'playback');
        this.sounding.splice(dup, 1);
      }
      noteBus.noteOn(n.midi, n.vel ?? 0.7, 'playback');
      this.sounding.push(n);
    }

    // metronome: schedule clicks for beats coming up in the next ~120 ms
    if (this.clicking) {
      const unit = clickUnit(song.timeSig, song.beatsPerBar);
      const rate = (bpmAt(song, Math.max(0, pos)) / 60000) * this.state.speed;
      const ahead = pos + 120 * rate;
      let b = Math.ceil((this.clickedUpTo + 1e-6) / unit) * unit;
      while (b <= ahead && b < (this.rangeEnd ?? this.length)) {
        const at = t + (b - pos) / rate;
        const inBar = ((b % song.beatsPerBar) + song.beatsPerBar) % song.beatsPerBar;
        click(at, inBar < 1e-6 || song.beatsPerBar - inBar < 1e-6);
        this.clickedUpTo = b;
        b += unit;
      }
    }

    this.state = { ...this.state, pos };
    const end = this.rangeEnd ?? this.length;
    if (pos >= end) {
      if (this.state.loop) {
        this.seek((this.rangeStart ?? 0) - song.beatsPerBar);
      } else {
        this.pause();
        this.set({ pos: end });
        return;
      }
    } else this.positionListeners.forEach((fn) => fn(pos));
    if (t - this.lastNotify > 100) {
      this.lastNotify = t;
      this.listeners.forEach((fn) => fn());
    }
    this.raf = requestAnimationFrame(this.tick);
  };
}

export const playback = new Playback();
