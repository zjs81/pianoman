import { describe, expect, it } from 'vitest';
import { SONGS } from '../songs/library';
import { MAX_PHRASE_NOTES, ECHO_SONG_IDS, melodyOf, songPhrases, stitchTake, wholeMelody, type Pressed } from './echoSong';
import { scoreEcho } from './echo';

const song = (id: string) => SONGS.find((s) => s.id === id)!;

describe('echo a song', () => {
  it('every echo song exists and splits into short phrases covering the whole melody', () => {
    for (const id of ECHO_SONG_IDS) {
      const s = song(id);
      expect(s, id).toBeTruthy();
      const ph = songPhrases(s);
      expect(ph.length).toBeGreaterThan(2);
      const total = ph.reduce((a, p) => a + p.phrase.notes.length, 0);
      expect(total).toBe(melodyOf(s).length);
      for (const p of ph) {
        expect(p.phrase.notes.length).toBeLessThanOrEqual(MAX_PHRASE_NOTES);
        expect(p.phrase.notes[0].time).toBe(0);
        expect(p.bars[1]).toBeGreaterThanOrEqual(p.bars[0]);
      }
      // phrases in order, no overlaps
      for (let i = 1; i < ph.length; i++) expect(ph[i].startBeat).toBeGreaterThan(ph[i - 1].startBeat);
    }
  });

  it('Ode to Joy opens with E E F G', () => {
    const first = songPhrases(song('ode-to-joy'))[0];
    expect(first.phrase.notes.slice(0, 4).map((n) => n.midi)).toEqual([64, 64, 65, 67]);
  });

  it('a perfect echo of each phrase passes', () => {
    for (const p of songPhrases(song('mary-had-a-little-lamb'))) {
      const ms = 60000 / p.phrase.bpm;
      const played = p.phrase.notes.map((n) => ({ midi: n.midi, time: 1000 + n.time * ms }));
      expect(scoreEcho(p.phrase, played).passed).toBe(true);
    }
  });

  it('stitches your phrases at the song tempo, keeping your rhythm inside each phrase', () => {
    const s = song('mary-had-a-little-lamb');
    const ph = songPhrases(s);
    const ms = 60000 / s.bpm;
    // you play every phrase at half speed, at random times of day
    const attempts = ph.map((p, i) =>
      p.phrase.notes.map((n): Pressed => ({ midi: n.midi, on: 50000 * (i + 1) + n.time * ms * 2, off: 50000 * (i + 1) + (n.time + n.dur * 0.9) * ms * 2, velocity: 0.6 })),
    );
    const { events, filled } = stitchTake(ph, attempts, ms, 0);
    expect(filled).toBe(0);
    const ons = events.filter((e) => e.type === 'on');
    expect(ons.length).toBe(melodyOf(s).length);
    // every note lands where it is written in the song
    const mel = melodyOf(s);
    const start = mel[0].time;
    ons.forEach((e, i) => expect(e.t).toBeCloseTo((mel[i].time - start + ph[0].startBeat) * ms, 0));
    // nothing rings into the next phrase
    for (let i = 0; i + 1 < ph.length; i++) {
      const nextAt = ph[i + 1].startBeat * ms;
      const offs = events.filter((e) => e.type === 'off' && e.t < nextAt + 1);
      expect(offs.every((e) => e.t <= nextAt)).toBe(true);
    }
  });

  it('a phrase you skipped is filled in quietly from the original', () => {
    const s = song('ode-to-joy');
    const ph = songPhrases(s);
    const { events, filled } = stitchTake(ph, [undefined], 60000 / s.bpm);
    expect(filled).toBe(ph.length);
    expect(events.filter((e) => e.type === 'on').every((e) => e.vel < 0.4)).toBe(true);
  });

  it('the whole melody scores as one long echo', () => {
    const w = wholeMelody(song('twinkle'));
    const ms = 60000 / w.bpm;
    expect(scoreEcho(w, w.notes.map((n) => ({ midi: n.midi, time: n.time * ms }))).passed).toBe(true);
  });
});
