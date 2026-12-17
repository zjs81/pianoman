import * as Tone from 'tone';
import { noteBus, type NoteEvent } from '../midi/noteBus';
import { noteName } from '../music/pitch';
import { getSettings, subscribeSettings } from '../state/settings';
import { shouldPlay } from './gate';

/**
 * Sampled grand piano (Salamander, CC-BY, Alexander Holm) played through the PC speakers.
 * Samples live in public/samples/salamander, every minor third, and Tone pitch-shifts between them.
 */
const SAMPLE_NOTES = ['A0', 'C1', 'D#1', 'F#1', 'A1', 'C2', 'D#2', 'F#2', 'A2', 'C3', 'D#3', 'F#3', 'A3', 'C4', 'D#4', 'F#4',
  'A4', 'C5', 'D#5', 'F#5', 'A5', 'C6', 'D#6', 'F#6', 'A6', 'C7', 'D#7', 'F#7', 'A7', 'C8'];

let sampler: Tone.Sampler | null = null;
let volume: Tone.Volume | null = null;
let loaded = false;
let startPromise: Promise<void> | null = null;

/** Notes released while the pedal was down; they ring until the pedal lifts. */
const sustained = new Set<number>();
let pedalDown = false;

function gainToDb(g: number) {
  return g <= 0.001 ? -Infinity : 20 * Math.log10(g);
}

/** Must be called from a user gesture (browsers block audio until then). */
export function startAudio(): Promise<void> {
  if (startPromise) return startPromise;
  startPromise = (async () => {
    // Zero look-ahead: we play live, so trade scheduling slack for low latency.
    Tone.setContext(new Tone.Context({ latencyHint: 'interactive', lookAhead: 0 }));
    await Tone.start();

    volume = new Tone.Volume(gainToDb(getSettings().pianoVolume));
    const reverb = new Tone.Reverb({ decay: 2.2, wet: 0.16 });
    const urls: Record<string, string> = {};
    for (const n of SAMPLE_NOTES) urls[n] = `${n.replace('#', 's')}.mp3`;

    await new Promise<void>((resolve) => {
      sampler = new Tone.Sampler({
        urls,
        baseUrl: `${import.meta.env.BASE_URL}samples/salamander/`,
        release: 1.2,
        onload: () => resolve(),
      });
    });
    sampler!.chain(volume, reverb, Tone.getDestination());
    await reverb.ready;
    loaded = true;

    subscribeSettings(() => volume?.volume.rampTo(gainToDb(getSettings().pianoVolume), 0.05));
    noteBus.subscribe(onNote);
  })();
  return startPromise;
}

export const isAudioReady = () => loaded;

function shouldSound(e: NoteEvent & { type: 'on' }) {
  return shouldPlay(e, getSettings());
}

function onNote(e: NoteEvent) {
  if (!sampler || !loaded) return;
  const now = Tone.immediate();
  if (e.type === 'on') {
    if (!shouldSound(e)) return;
    sustained.delete(e.note);
    // Gentle curve so soft playing is still audible.
    const vel = 0.15 + 0.85 * Math.pow(e.velocity, 1.3);
    sampler.triggerAttack(noteName(e.note), now, vel);
  } else if (e.type === 'off') {
    if (noteBus.isHeld(e.note)) return; // still held from another input
    if (pedalDown) sustained.add(e.note);
    else sampler.triggerRelease(noteName(e.note), now);
  } else if (e.type === 'sustain') {
    pedalDown = e.down;
    if (!e.down) {
      for (const n of sustained) if (!noteBus.isHeld(n)) sampler.triggerRelease(noteName(n), now);
      sustained.clear();
    }
  }
}
