import { describe, expect, it } from 'vitest';
import {
  ECHO_LEVELS, MAX_BEATS, ODE_TO_JOY_ECHO, collapseChords, echoPitches, echoTonic, generatePhrase,
  isEchoEnding, nextLength, scoreEcho, type EchoLevel, type EchoPhrase, type PlayedOnset,
} from './echo';
import { mulberry32 } from './generator';
import { KEYBOARD_HIGH, KEYBOARD_LOW, isBlack } from './pitch';

const level = (id: number) => ECHO_LEVELS.find((l) => l.id === id)!;
const SEEDS = Array.from({ length: 150 }, (_, i) => i * 7919 + 3);

/** Play a phrase back at `msPerBeat`, optionally with different pitches. */
function answer(phrase: EchoPhrase, msPerBeat = 750, midis?: number[], start = 1000): PlayedOnset[] {
  return phrase.notes.map((n, i) => ({ midi: midis ? midis[i] : n.midi, time: start + n.time * msPerBeat }));
}

function phraseOf(midis: number[], durs?: number[], lv: EchoLevel = level(402)): EchoPhrase {
  let t = 0;
  const notes = midis.map((midi, i) => {
    const dur = durs ? durs[i] : 1;
    const n = { midi, time: t, dur };
    t += dur;
    return n;
  });
  return { level: lv, notes, bpm: lv.bpm, startNote: midis[0] };
}

describe('ECHO_LEVELS', () => {
  it('has ~8 well-formed levels from 401', () => {
    expect(ECHO_LEVELS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(ECHO_LEVELS.map((l) => l.id)).size).toBe(ECHO_LEVELS.length);
    ECHO_LEVELS.forEach((l, i) => {
      expect(l.id).toBe(401 + i);
      expect(l.length[0]).toBeGreaterThanOrEqual(2);
      expect(l.length[1]).toBeGreaterThanOrEqual(l.length[0]);
      expect(l.length[1]).toBeLessThanOrEqual(8);
      expect(l.blurb.length).toBeGreaterThan(10);
      for (const p of echoPitches(l)) {
        expect(isBlack(p)).toBe(false);
        expect(p).toBeGreaterThanOrEqual(KEYBOARD_LOW);
        expect(p).toBeLessThanOrEqual(KEYBOARD_HIGH);
      }
    });
    expect(level(401)).toMatchObject({ hand: 'R', thumb: 60, span: 'five', length: [2, 3], rhythm: 'even' });
    expect(level(404).hand).toBe('L');
    expect(level(405).thumb).toBe(67);
    expect(level(406).span).toBe('octave');
    expect(level(407).startKnown).toBe(false);
    expect(level(408).length).toEqual([6, 8]);
  });

  it('thumb is the lowest key for R and highest for L', () => {
    for (const l of ECHO_LEVELS) {
      const ps = echoPitches(l);
      if (l.hand === 'R') expect(ps[0]).toBe(l.thumb);
      else expect(ps[ps.length - 1]).toBe(l.thumb);
    }
    expect(echoPitches(level(404))).toEqual([48, 50, 52, 53, 55]);
    expect(echoTonic(level(404))).toBe(48);
    expect(echoPitches(level(405))).toEqual([67, 69, 71, 72, 74]);
    expect(echoPitches(level(406))).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
  });
});

describe('generatePhrase', () => {
  for (const lv of ECHO_LEVELS) {
    it(`level ${lv.id} (${lv.title}) follows the phrase rules`, () => {
      const allowed = new Set(echoPitches(lv));
      let sawLong = false;
      for (const seed of SEEDS) {
        for (let len = lv.length[0]; len <= lv.length[1]; len++) {
          const ph = generatePhrase(lv, len, mulberry32(seed));
          const ns = ph.notes;
          expect(ns.length).toBe(len);
          expect(ph.level).toBe(lv);
          expect(ph.bpm).toBe(lv.bpm);
          expect(ph.startNote).toBe(ns[0].midi);
          for (const n of ns) expect(allowed.has(n.midi)).toBe(true);
          // Ends on tonic or 5th.
          expect(isEchoEnding(lv, ns[ns.length - 1].midi)).toBe(true);
          // No triple repeats; at most one leap larger than a 3rd (> 4 semitones).
          let leaps = 0;
          for (let i = 1; i < ns.length; i++) {
            if (i >= 2) expect(ns[i].midi === ns[i - 1].midi && ns[i].midi === ns[i - 2].midi).toBe(false);
            if (Math.abs(ns[i].midi - ns[i - 1].midi) > 4) leaps++;
          }
          expect(leaps).toBeLessThanOrEqual(1);
          // Timing: contiguous, within 2 bars of 4/4, legal durations.
          let t = 0;
          for (const n of ns) {
            expect(n.time).toBeCloseTo(t);
            if (lv.rhythm === 'even') expect(n.dur).toBe(1);
            else expect([0.5, 1, 2]).toContain(n.dur);
            t += n.dur;
          }
          expect(t).toBeLessThanOrEqual(MAX_BEATS);
          // Eighths come in pairs that start on the beat.
          for (let i = 0; i < ns.length; i++) {
            if (ns[i].dur === 0.5 && Number.isInteger(ns[i].time)) {
              expect(ns[i + 1]?.dur).toBe(0.5);
            }
          }
          if (lv.rhythm === 'simple' && ns[ns.length - 1].dur === 2) sawLong = true;
          // Deterministic given rng.
          expect(generatePhrase(lv, len, mulberry32(seed))).toEqual(ph);
        }
      }
      if (lv.rhythm === 'simple') expect(sawLong).toBe(true);
    });
  }

  it('clamps length to the level range', () => {
    expect(generatePhrase(level(401), 10, mulberry32(1)).notes.length).toBe(3);
    expect(generatePhrase(level(408), 1, mulberry32(1)).notes.length).toBe(6);
  });

  it('varies with the seed and the start note varies on the unknown-start level', () => {
    const starts = new Set(SEEDS.map((s) => generatePhrase(level(407), 4, mulberry32(s)).startNote));
    expect(starts.size).toBeGreaterThanOrEqual(3);
  });
});

describe('ODE_TO_JOY_ECHO', () => {
  it('is E4 E4 F4 G4 in quarters, RH C position', () => {
    expect(ODE_TO_JOY_ECHO.notes).toEqual([
      { midi: 64, time: 0, dur: 1 },
      { midi: 64, time: 1, dur: 1 },
      { midi: 65, time: 2, dur: 1 },
      { midi: 67, time: 3, dur: 1 },
    ]);
    expect(ODE_TO_JOY_ECHO.startNote).toBe(64);
    expect(ODE_TO_JOY_ECHO.level).toMatchObject({ hand: 'R', thumb: 60, span: 'five' });
  });
});

describe('scoreEcho', () => {
  const ode = ODE_TO_JOY_ECHO;

  it('passes an exact answer, even at half speed', () => {
    for (const ms of [750, 1500, 400]) {
      const r = scoreEcho(ode, answer(ode, ms));
      expect(r.passed).toBe(true);
      expect(r.pitchCorrect).toBe(4);
      expect(r.pitchTotal).toBe(4);
      expect(r.rhythmScore).toBe(1);
      expect(r.contourOk).toBe(true);
      expect(r.perNote.every((n) => n.ok)).toBe(true);
    }
    const rhythmic = phraseOf([60, 62, 64, 62, 60], [1, 0.5, 0.5, 1, 2], level(403));
    const r = scoreEcho(rhythmic, answer(rhythmic, 1100));
    expect(r.rhythmScore).toBe(1);
    expect(r.passed).toBe(true);
  });

  it('a wrong middle note: 3/4 pitches, contour depends on direction', () => {
    const ph = phraseOf([60, 62, 64, 65]);
    const sameShape = scoreEcho(ph, answer(ph, 750, [60, 62, 63, 65]));
    expect(sameShape.pitchCorrect).toBe(3);
    expect(sameShape.passed).toBe(false);
    expect(sameShape.contourOk).toBe(true);
    expect(sameShape.perNote[2]).toEqual({ expected: 64, played: 63, ok: false });
    expect(sameShape.rhythmScore).toBe(1);
    expect(sameShape.feedback).toBe('Right shape, but the 3rd note was D♯, not E.');

    const wrongShape = scoreEcho(ph, answer(ph, 750, [60, 62, 60, 65]));
    expect(wrongShape.pitchCorrect).toBe(3);
    expect(wrongShape.contourOk).toBe(false);
    expect(wrongShape.feedback).toMatch(/3rd note was C, not E/);

    const ode3 = scoreEcho(ode, answer(ode, 750, [64, 64, 64, 67]));
    expect(ode3.pitchCorrect).toBe(3);
    expect(ode3.contourOk).toBe(false);
  });

  it('a missing note keeps the rest aligned', () => {
    const ph = phraseOf([60, 62, 64, 65, 67]);
    const played = answer(ph).filter((_, i) => i !== 2);
    const r = scoreEcho(ph, played);
    expect(r.pitchCorrect).toBe(4);
    expect(r.perNote[2]).toEqual({ expected: 64, played: null, ok: false });
    expect(r.perNote[3].ok && r.perNote[4].ok).toBe(true);
    expect(r.contourOk).toBe(false);
    expect(r.passed).toBe(false);
    expect(r.feedback).toMatch(/missed the 3rd note \(E\)/);
    expect(r.rhythmScore).toBeGreaterThan(0.5);
  });

  it('an extra note fails but keeps every expected note right', () => {
    const ph = phraseOf([60, 62, 64, 65]);
    const played = answer(ph);
    played.splice(2, 0, { midi: 67, time: played[1].time + 300 });
    const r = scoreEcho(ph, played);
    expect(r.pitchCorrect).toBe(4);
    expect(r.perNote.every((n) => n.ok)).toBe(true);
    expect(r.passed).toBe(false);
    expect(r.contourOk).toBe(false);
    expect(r.feedback).toMatch(/extra G after the 2nd note/);
  });

  it('collapses chords within 40 ms to their first onset', () => {
    const played = answer(ode);
    played.splice(1, 0, { midi: 65, time: played[0].time + 20 });
    expect(collapseChords(played)).toHaveLength(4);
    expect(scoreEcho(ode, played).passed).toBe(true);
    // Out of order input is sorted.
    expect(scoreEcho(ode, [...answer(ode)].reverse()).passed).toBe(true);
  });

  it('rhythm differences lower rhythmScore (and fail rhythm levels)', () => {
    const ph = phraseOf([60, 62, 64, 62, 60], [1, 1, 1, 1, 1], level(403));
    const exact = scoreEcho(ph, answer(ph));
    expect(exact.rhythmScore).toBe(1);
    const times = [0, 750, 1500, 3000, 3750]; // 3rd note held twice as long
    const off = scoreEcho(ph, ph.notes.map((n, i) => ({ midi: n.midi, time: times[i] })));
    expect(off.pitchCorrect).toBe(5);
    expect(off.rhythmScore).toBeLessThan(0.8);
    expect(off.passed).toBe(false);
    expect(off.feedback).toBe('Pitches perfect! The rhythm was a little different: the 3rd note is short.');

    const long = phraseOf([60, 62, 64, 62, 60], [1, 1, 2, 1, 1], level(403));
    const even = scoreEcho(long, long.notes.map((n, i) => ({ midi: n.midi, time: i * 600 })));
    expect(even.rhythmScore).toBeLessThan(0.8);
    expect(even.feedback).toMatch(/3rd note is long/);

    // A little human wobble is fine.
    const wobble = [0, 760, 1480, 2290, 3000];
    expect(scoreEcho(ph, ph.notes.map((n, i) => ({ midi: n.midi, time: wobble[i] }))).rhythmScore).toBe(1);

    // On an even level, rhythm doesn't block a pass.
    const evenLv = phraseOf([60, 62, 64, 62, 60]);
    expect(scoreEcho(evenLv, evenLv.notes.map((n, i) => ({ midi: n.midi, time: times[i] }))).passed).toBe(true);
  });

  it('a transposed answer has the right contour but wrong pitches', () => {
    const r = scoreEcho(ode, answer(ode, 750, [67, 67, 69, 71]));
    expect(r.contourOk).toBe(true);
    expect(r.pitchCorrect).toBe(0);
    expect(r.passed).toBe(false);
    expect(r.rhythmScore).toBe(1);
    expect(r.feedback).toBe('Right shape, but you started on G: the phrase starts on E.');
  });

  it('handles empty and very short answers', () => {
    const empty = scoreEcho(ode, []);
    expect(empty.pitchCorrect).toBe(0);
    expect(empty.rhythmScore).toBe(0);
    expect(empty.contourOk).toBe(false);
    expect(empty.passed).toBe(false);
    expect(empty.perNote.every((n) => n.played === null)).toBe(true);
    expect(empty.feedback.length).toBeGreaterThan(5);

    const one = scoreEcho(ode, [{ midi: 64, time: 0 }]);
    expect(one.pitchCorrect).toBe(1);
    expect(one.passed).toBe(false);
    expect(one.feedback).toMatch(/1 of 4/);
    expect(Number.isFinite(one.rhythmScore)).toBe(true);

    const two = scoreEcho(ode, [{ midi: 64, time: 0 }, { midi: 64, time: 0 }]);
    expect(two.pitchCorrect).toBe(1);
  });
});

describe('nextLength', () => {
  const lv = level(402); // [3, 5]
  it('grows after 2 passes in a row, shrinks after a fail, stays in range', () => {
    expect(nextLength(lv, 3, true, 1)).toBe(3);
    expect(nextLength(lv, 3, true, 2)).toBe(4);
    expect(nextLength(lv, 4, true, 3)).toBe(4);
    expect(nextLength(lv, 4, true, 4)).toBe(5);
    expect(nextLength(lv, 5, true, 2)).toBe(5);
    expect(nextLength(lv, 4, false, 0)).toBe(3);
    expect(nextLength(lv, 3, false, 0)).toBe(3);
    expect(nextLength(lv, 9, false, 0)).toBe(4);
    expect(nextLength(lv, 1, true, 1)).toBe(3);
  });
});
