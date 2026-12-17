import * as Tone from 'tone';

/**
 * Metronome clicks scheduled on the audio clock (sample-accurate, unlike screen frames).
 * Times are given on the performance.now() clock, the same clock MIDI key presses use,
 * and converted to audio-context time here.
 */

let synth: Tone.Synth | null = null;

function ensureSynth() {
  if (!synth) {
    synth = new Tone.Synth({
      oscillator: { type: 'square' },
      envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.01 },
      volume: -14,
    }).toDestination();
  }
  return synth;
}

/** Convert a performance.now() time (ms) to audio-context time (s). */
export function perfToAudio(perfMs: number): number {
  const ctx = Tone.getContext().rawContext as AudioContext;
  const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (ts && ts.contextTime !== undefined && ts.performanceTime) {
    return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
  }
  return ctx.currentTime + (perfMs - performance.now()) / 1000;
}

/** One click at a performance.now() time. Accented clicks (bar starts) are higher. */
export function click(atPerfMs: number, accent = false) {
  const s = ensureSynth();
  const t = Math.max(Tone.getContext().currentTime + 0.005, perfToAudio(atPerfMs));
  s.triggerAttackRelease(accent ? 2093 : 1568, 0.03, t, accent ? 1 : 0.6);
}

/** Beats between clicks: a quarter in simple time, a dotted quarter in 6/8, 9/8, 12/8 and 3/8. */
export function clickUnit(timeSig: [number, number] | undefined, beatsPerBar: number): number {
  const [n, d] = timeSig ?? [beatsPerBar, 4];
  if (d === 8 && n % 3 === 0) return 1.5;
  return 1;
}

/**
 * A free-running metronome for exercises with a fixed tempo. Clicks are scheduled a little
 * ahead from a timer, so they stay steady even if the page is busy.
 */
export class Metronome {
  private timer = 0;
  private nextBeat = 0;

  constructor(
    /** performance.now() time of beat 0 */
    private t0: number,
    private msPerBeat: number,
    private beatsPerBar: number,
    private unit = 1,
    /** stop clicking after this beat (exclusive); Infinity = until stopped */
    private until = Infinity,
    /** first beat to click (negative = count-in) */
    from = 0,
  ) {
    this.nextBeat = from;
  }

  timeOf(beat: number) {
    return this.t0 + beat * this.msPerBeat;
  }

  start() {
    const tick = () => {
      const horizon = performance.now() + 150;
      while (this.nextBeat < this.until && this.timeOf(this.nextBeat) <= horizon) {
        const b = this.nextBeat;
        const inBar = ((b % this.beatsPerBar) + this.beatsPerBar) % this.beatsPerBar;
        click(this.timeOf(b), Math.abs(inBar) < 1e-6);
        this.nextBeat += this.unit;
      }
    };
    tick();
    this.timer = window.setInterval(tick, 25);
    return this;
  }

  stop() {
    clearInterval(this.timer);
  }
}
