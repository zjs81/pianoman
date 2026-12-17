import { describe, expect, it } from 'vitest';
import { songToScore } from '../notation/convert';
import { mulberry32 } from './generator';
import { RHYTHM_LEVELS, countingSyllables, generateRhythm, rhythmToSong, type RhythmLevel } from './rhythm';

const level = (id: number) => RHYTHM_LEVELS.find((l) => l.id === id)!;
const EPS = 1e-9;
const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);
/** Levels whose patterns may print ties. */
const TIE_LEVELS = new Set([205]);

describe('RHYTHM_LEVELS', () => {
  it('has unique ids from 201 and sane meters/tempos', () => {
    expect(RHYTHM_LEVELS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(RHYTHM_LEVELS.map((l) => l.id)).size).toBe(RHYTHM_LEVELS.length);
    for (const l of RHYTHM_LEVELS) {
      expect(l.id).toBeGreaterThanOrEqual(201);
      expect(l.beatsPerBar).toBeCloseTo((l.timeSig[0] * 4) / l.timeSig[1]);
      expect(l.bpm).toBeGreaterThanOrEqual(60);
      expect(l.bpm).toBeLessThanOrEqual(80);
      expect(l.blurb.length).toBeGreaterThan(10);
      expect(l.tip.length).toBeGreaterThan(10);
    }
    expect(level(206).timeSig).toEqual([3, 4]);
    expect(level(208).timeSig).toEqual([6, 8]);
    expect(level(208).beatsPerBar).toBe(3);
  });
});

describe('generateRhythm', () => {
  for (const lv of RHYTHM_LEVELS) {
    it(`level ${lv.id} (${lv.title}) makes valid, printable rounds`, () => {
      for (const seed of SEEDS) {
        const notes = generateRhythm(lv, mulberry32(seed));
        const total = lv.bars * lv.beatsPerBar;
        expect(notes.length).toBeGreaterThan(0);
        for (let i = 0; i < notes.length; i++) {
          const n = notes[i];
          expect(n.dur).toBeGreaterThan(0);
          expect(n.time).toBeGreaterThanOrEqual(0);
          expect(n.time + n.dur).toBeLessThanOrEqual(total + EPS);
          if (i > 0) expect(n.time).toBeGreaterThanOrEqual(notes[i - 1].time + notes[i - 1].dur - EPS);
        }
        for (let b = 0; b < lv.bars; b++) {
          const has = notes.some((n) => n.time >= b * lv.beatsPerBar - EPS && n.time < (b + 1) * lv.beatsPerBar - EPS);
          expect(has, `seed ${seed} bar ${b}`).toBe(true);
        }

        const score = songToScore(rhythmToSong(lv, notes));
        expect(score.measures.length).toBe(lv.bars);
        expect(score.timeSig).toEqual(lv.timeSig);
        let noteEvents = 0;
        for (const m of score.measures) {
          const sum = m.treble.reduce((a, e) => a + e.beats, 0);
          expect(sum).toBeCloseTo(lv.beatsPerBar, 9);
          for (const e of m.treble) {
            expect(['w', 'h', 'q', '8', '16']).toContain(e.value);
            if (!e.rest) noteEvents++;
          }
          expect(m.bass.every((e) => e.rest)).toBe(true);
        }
        // No ties unless the level teaches them.
        if (!TIE_LEVELS.has(lv.id)) expect(noteEvents, `seed ${seed}`).toBe(notes.length);
      }
    });
  }

  it('is deterministic for a seed', () => {
    for (const lv of RHYTHM_LEVELS) {
      expect(generateRhythm(lv, mulberry32(42))).toEqual(generateRhythm(lv, mulberry32(42)));
    }
  });

  it('level 1 uses only quarters and halves', () => {
    for (const seed of SEEDS) {
      const notes = generateRhythm(level(201), mulberry32(seed));
      for (const n of notes) expect([1, 2]).toContain(n.dur);
      const score = songToScore(rhythmToSong(level(201), notes));
      for (const m of score.measures) for (const e of m.treble) {
        expect(e.rest).toBe(false);
        expect(['q', 'h']).toContain(e.value);
        expect(e.dotted).toBe(false);
      }
    }
  });

  it('level 3 has eighths', () => {
    const any = SEEDS.some((s) => generateRhythm(level(203), mulberry32(s)).some((n) => n.dur === 0.5));
    expect(any).toBe(true);
    // Every round features the new value.
    for (const s of SEEDS) expect(generateRhythm(level(203), mulberry32(s)).some((n) => n.dur === 0.5)).toBe(true);
  });

  it('level 5 includes ties and syncopation over many seeds', () => {
    let ties = 0;
    let sync = 0;
    for (const s of SEEDS) {
      const notes = generateRhythm(level(205), mulberry32(s));
      const score = songToScore(rhythmToSong(level(205), notes));
      for (const m of score.measures) for (const e of m.treble) if (e.notes.some((n) => n.tieToNext)) ties++;
      for (const n of notes) if (n.dur === 1 && Math.abs((n.time % 1) - 0.5) < EPS) sync++;
    }
    expect(ties).toBeGreaterThan(0);
    expect(sync).toBeGreaterThan(0);
  });

  it('level 7 has sixteenths', () => {
    for (const s of SEEDS) expect(generateRhythm(level(207), mulberry32(s)).some((n) => n.dur === 0.25)).toBe(true);
  });

  it('the first bar is simple (no rests, no new values)', () => {
    for (const lv of RHYTHM_LEVELS) {
      for (const s of SEEDS) {
        const notes = generateRhythm(lv, mulberry32(s)).filter((n) => n.time < lv.beatsPerBar - EPS);
        expect(notes[0].time).toBe(0);
        for (let i = 1; i < notes.length; i++) expect(notes[i].time).toBeCloseTo(notes[i - 1].time + notes[i - 1].dur);
        if (lv.id === 203 || lv.id === 204) for (const n of notes) expect([1, 2]).toContain(n.dur);
      }
    }
  });

  it('works with the default rng', () => {
    expect(generateRhythm(level(201)).length).toBeGreaterThan(0);
  });
});

describe('rhythmToSong', () => {
  it('puts every note on B4 in the right hand with level meter and tempo', () => {
    const lv = level(208);
    const song = rhythmToSong(lv, [{ time: 0, dur: 1.5 }]);
    expect(song).toMatchObject({ id: 'rhythm:208', bpm: lv.bpm, beatsPerBar: 3, timeSig: [6, 8] });
    expect(song.notes).toEqual([{ midi: 71, time: 0, dur: 1.5, hand: 'R' }]);
  });
});

describe('countingSyllables', () => {
  const four: RhythmLevel = level(201);
  it('counts quarters in 4/4 as 1 2 3 4', () => {
    const notes = [0, 1, 2, 3, 4].map((t) => ({ time: t, dur: 1 }));
    expect(countingSyllables(four, notes)).toEqual(['1', '2', '3', '4', '1']);
  });
  it('counts an eighth pair on beat 2 as 2 &', () => {
    const notes = [{ time: 0, dur: 1 }, { time: 1, dur: 0.5 }, { time: 1.5, dur: 0.5 }, { time: 2, dur: 2 }];
    expect(countingSyllables(four, notes)).toEqual(['1', '2', '&', '3-4']);
  });
  it('counts sixteenths, dotted and tied notes', () => {
    const notes = [
      { time: 0, dur: 0.25 }, { time: 0.25, dur: 0.25 }, { time: 0.5, dur: 0.25 }, { time: 0.75, dur: 0.25 },
      { time: 1, dur: 1.5 }, { time: 2.5, dur: 0.5 }, { time: 3, dur: 2 },
    ];
    expect(countingSyllables(four, notes)).toEqual(['1', 'e', '&', 'a', '2-3', '&', '4-1']);
    expect(countingSyllables(four, [{ time: 0, dur: 4 }])).toEqual(['1-2-3-4']);
  });
  it('counts 3/4 and 6/8', () => {
    expect(countingSyllables(level(206), [{ time: 0, dur: 3 }, { time: 3, dur: 1 }])).toEqual(['1-2-3', '1']);
    const six = [{ time: 0, dur: 1.5 }, { time: 1.5, dur: 1 }, { time: 2.5, dur: 0.5 }];
    expect(countingSyllables(level(208), six)).toEqual(['1-2-3', '4-5', '6']);
  });
});
