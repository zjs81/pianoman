import { describe, expect, it } from 'vitest';
import { songToScore } from '../notation/convert';
import type { Song, SongNote } from '../songs/types';
import { mulberry32 } from './generator';
import {
  READ_STAGES, gateStatus, generatePassage, scorePassage, stablePcs,
  type GatePass, type PlayedNote, type ReadPassage,
} from './sightread';
import { KEY_SIGS, toMidi } from './spelling';

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);
const EPS = 1e-9;
const pc = (m: number) => ((m % 12) + 12) % 12;

describe('READ_STAGES', () => {
  it('has ~10 sane stages', () => {
    expect(READ_STAGES.length).toBeGreaterThanOrEqual(9);
    expect(new Set(READ_STAGES.map((s) => s.id)).size).toBe(READ_STAGES.length);
    for (const s of READ_STAGES) {
      expect(s.id).toBeGreaterThanOrEqual(301);
      expect(s.bars).toBeGreaterThanOrEqual(2);
      expect(s.bars).toBeLessThanOrEqual(8);
      expect(s.bpm).toBeGreaterThanOrEqual(50);
      expect(s.bpm).toBeLessThanOrEqual(72);
      expect(s.previewSeconds).toBeGreaterThanOrEqual(20);
      expect(s.previewSeconds).toBeLessThanOrEqual(30);
      expect(s.beatsPerBar).toBeCloseTo((s.timeSig[0] * 4) / s.timeSig[1]);
      for (const k of s.keySigs) expect(KEY_SIGS[k]).toBeDefined();
    }
    const tex = new Set(READ_STAGES.map((s) => s.texture));
    expect(tex).toEqual(new Set(['one-hand', 'alternating', 'melody+bass']));
  });
});

describe('generatePassage', () => {
  for (const stage of READ_STAGES) {
    it(`stage ${stage.id} (${stage.title}) makes readable passages`, () => {
      const ids = new Set<string>();
      for (const seed of SEEDS) {
        const p = generatePassage(stage, mulberry32(seed));
        const { song } = p;
        ids.add(song.id);
        expect(song.id).toMatch(new RegExp(`^read:${stage.id}:\\d+$`));
        expect(stage.keySigs).toContain(p.keySig);
        expect(p.positionLabel.length).toBeGreaterThan(5);
        expect(song.notes.length).toBeGreaterThan(0);

        // Range and hand registers.
        for (const n of song.notes) {
          expect(n.midi).toBeGreaterThanOrEqual(36);
          expect(n.midi).toBeLessThanOrEqual(96);
          if (n.hand === 'R') expect(n.midi).toBeGreaterThanOrEqual(60);
          else expect(n.midi).toBeLessThanOrEqual(60);
          if (stage.clef === 'treble') expect(n.hand).toBe('R');
          if (stage.clef === 'bass') expect(n.hand).toBe('L');
        }

        // Clean notation: whole bars, printable values, no ties, key signature and spelling.
        const score = songToScore(song);
        expect(score.keySig).toBe(p.keySig);
        expect(score.measures.length).toBe(stage.bars);
        const sig = KEY_SIGS[p.keySig];
        for (const m of score.measures) {
          for (const staff of ['treble', 'bass'] as const) {
            const evs = m[staff];
            expect(evs.reduce((a, e) => a + e.beats, 0)).toBeCloseTo(stage.beatsPerBar, 9);
            for (const e of evs) {
              expect(['w', 'h', 'q', '8']).toContain(e.value);
              for (const n of e.notes) {
                expect(n.tieToNext).toBe(false);
                expect(toMidi(n.spelled)).toBe(n.midi);
                expect(n.spelled.acc).toBe(sig[n.spelled.letter] ?? '');
                expect(n.shownAcc).toBeNull();
              }
            }
          }
        }

        // Ends on a stable note held long.
        const last = Math.max(...song.notes.map((n) => n.time));
        const stable = stablePcs(p.keySig);
        for (const n of song.notes.filter((x) => Math.abs(x.time - last) < EPS)) {
          expect(stable).toContain(pc(n.midi));
          expect(n.dur).toBeGreaterThanOrEqual(2);
          expect(n.time + n.dur).toBeCloseTo(stage.bars * stage.beatsPerBar, 9);
        }

        // Alternating hands never sound together.
        if (stage.texture === 'alternating') {
          const rs = song.notes.filter((n) => n.hand === 'R');
          const ls = song.notes.filter((n) => n.hand === 'L');
          expect(rs.length).toBeGreaterThan(0);
          expect(ls.length).toBeGreaterThan(0);
          for (const r of rs) for (const l of ls) {
            expect(r.time + r.dur <= l.time + EPS || l.time + l.dur <= r.time + EPS).toBe(true);
          }
        }
        if (stage.texture === 'melody+bass') {
          const ls = song.notes.filter((n) => n.hand === 'L');
          expect(ls.length).toBeGreaterThanOrEqual(stage.bars);
          for (const l of ls) expect(l.dur).toBeGreaterThanOrEqual(2);
        }
        // Key passages actually use their sharp/flat.
        if (p.keySig === 'G') expect(song.notes.some((n) => pc(n.midi) === 6)).toBe(true);
        if (p.keySig === 'F') expect(song.notes.some((n) => pc(n.midi) === 10)).toBe(true);

        // Mostly steps and skips within a hand.
        for (const hand of ['L', 'R'] as const) {
          const hs = song.notes.filter((n) => n.hand === hand && !(stage.texture === 'melody+bass' && hand === 'L'));
          for (let i = 1; i < hs.length; i++) expect(Math.abs(hs[i].midi - hs[i - 1].midi)).toBeLessThanOrEqual(12);
        }

        // A perfect performance is clean.
        const res = scorePassage(p, perfect(song, 1000, 500), 1000, 500);
        expect(res.stops).toBe(0);
        expect(res.pitchClean).toBe(stage.bars);
        expect(res.rhythmClean).toBe(stage.bars);
        expect(res.passed).toBe(true);
      }
      expect(ids.size).toBeGreaterThan(30);
    });
  }

  it('is deterministic for a seeded rng', () => {
    for (const stage of READ_STAGES) {
      const a = generatePassage(stage, mulberry32(42));
      const b = generatePassage(stage, mulberry32(42));
      expect(a.song).toEqual(b.song);
      expect(a.keySig).toBe(b.keySig);
      expect(a.positionLabel).toBe(b.positionLabel);
    }
  });

  it('uses every listed key over many seeds', () => {
    for (const stage of READ_STAGES) {
      const keys = new Set(SEEDS.map((s) => generatePassage(stage, mulberry32(s)).keySig));
      expect(keys).toEqual(new Set(stage.keySigs));
    }
  });
});

// ---------------------------------------------------------------------------
// Scoring, on a hand-made 4-bar passage:
// bar 1: C D E F (q)   bar 2: G F E(h)   bar 3: E F G A? -> E F G F (q)   bar 4: C (w)
// ---------------------------------------------------------------------------

function perfect(song: Song, t0: number, mpb: number): PlayedNote[] {
  return song.notes.map((n) => ({ midi: n.midi, on: t0 + n.time * mpb, off: t0 + (n.time + n.dur) * mpb }));
}

function handMade(): ReadPassage {
  const stage = READ_STAGES[0];
  const seq: [number, number][] = [
    [60, 1], [62, 1], [64, 1], [65, 1],
    [67, 1], [65, 1], [64, 2],
    [64, 1], [65, 1], [67, 1], [65, 1],
    [60, 4],
  ];
  let t = 0;
  const notes: SongNote[] = seq.map(([midi, dur]) => {
    const n = { midi, time: t, dur, hand: 'R' as const };
    t += dur;
    return n;
  });
  const song: Song = { id: 'read:301:test', title: 't', composer: 'c', bpm: 60, beatsPerBar: 4, timeSig: [4, 4], difficulty: 1, notes };
  return { stage, song, keySig: 'C', positionLabel: 'test' };
}

const T0 = 10_000;
const flags = (r: ReturnType<typeof scorePassage>) => ({
  pitch: r.bars.map((b) => b.pitchOk),
  rhythm: r.bars.map((b) => b.rhythmOk),
});

describe('scorePassage', () => {
  const p = handMade();

  it('scores a perfect performance clean', () => {
    for (const mpb of [500, 1000, 1200]) {
      const r = scorePassage(p, perfect(p.song, T0, mpb), T0, mpb);
      expect(r.total).toBe(4);
      expect(r.pitchClean).toBe(4);
      expect(r.rhythmClean).toBe(4);
      expect(r.stops).toBe(0);
      expect(r.passed).toBe(true);
      expect(r.bars.map((b) => b.notes)).toEqual([4, 3, 4, 1]);
      expect(r.summary).toMatch(/^4\/4 bars clean for pitch, 4\/4 for rhythm, no stops/);
    }
  });

  it('a wrong pitch in bar 2 breaks pitch there only', () => {
    const played = perfect(p.song, T0, 1000);
    played[4] = { ...played[4], midi: 69 };
    const r = scorePassage(p, played, T0, 1000);
    expect(flags(r)).toEqual({ pitch: [true, false, true, true], rhythm: [true, true, true, true] });
    expect(r.bars[1].issues).toContain('wrong note on beat 1');
    expect(r.stops).toBe(0);
    expect(r.passed).toBe(false);
  });

  it('a late entry (+200 ms) breaks rhythm there only', () => {
    const mpb = 500; // window = 150 ms
    const played = perfect(p.song, T0, mpb);
    played[9] = { ...played[9], on: played[9].on + 200, off: played[9].off! + 200 }; // bar 3, beat 3
    const r = scorePassage(p, played, T0, mpb);
    expect(flags(r)).toEqual({ pitch: [true, true, true, true], rhythm: [true, true, false, true] });
    expect(r.bars[2].issues).toContain('late entry on beat 3');
    expect(r.stops).toBe(0);
  });

  it('uses a quarter-beat window at slow tempos', () => {
    const played = perfect(p.song, T0, 1200); // window = 300 ms
    played[9] = { ...played[9], on: played[9].on + 200 };
    expect(scorePassage(p, played, T0, 1200).rhythmClean).toBe(4);
    played[9] = { ...played[9], on: played[9].on + 200 }; // now +400
    expect(flags(scorePassage(p, played, T0, 1200)).rhythm).toEqual([true, true, false, true]);
  });

  it('an early release of a half note breaks rhythm', () => {
    const played = perfect(p.song, T0, 1000);
    played[6] = { ...played[6], off: played[6].on + 1000 }; // half note held 1 beat
    const r = scorePassage(p, played, T0, 1000);
    expect(flags(r)).toEqual({ pitch: [true, true, true, true], rhythm: [true, false, true, true] });
    expect(r.bars[1].issues).toContain('let go of the half note early');
    // Held 1.6 beats is enough (dur - 0.5).
    played[6] = { ...played[6], off: played[6].on + 1600 };
    expect(scorePassage(p, played, T0, 1000).rhythmClean).toBe(4);
    // Still held (off null) is fine.
    played[6] = { ...played[6], off: null };
    expect(scorePassage(p, played, T0, 1000).rhythmClean).toBe(4);
  });

  it('an extra note breaks pitch and rhythm in its bar', () => {
    const played = perfect(p.song, T0, 1000);
    played.push({ midi: 72, on: T0 + 9.5 * 1000, off: T0 + 9.8 * 1000 }); // bar 3
    const r = scorePassage(p, played, T0, 1000);
    expect(flags(r)).toEqual({ pitch: [true, true, false, true], rhythm: [true, true, false, true] });
    expect(r.bars[2].issues).toContain('extra note');
  });

  it('a key bounce within 60 ms is one note', () => {
    const played = perfect(p.song, T0, 1000);
    played.push({ midi: played[2].midi, on: played[2].on + 40, off: played[2].on + 100 });
    expect(scorePassage(p, played, T0, 1000).passed).toBe(true);
  });

  it('a 3-beat silence mid-passage counts as 1 stop', () => {
    const played = perfect(p.song, T0, 1000).filter((n) => {
      const beat = (n.on - T0) / 1000;
      return !(beat >= 5 && beat < 8); // nothing for beats 5..7, resume on beat 8 (bar 3)
    });
    const r = scorePassage(p, played, T0, 1000);
    expect(r.stops).toBe(1);
    expect(r.bars[1].issues).toContain('stopped here');
    expect(r.passed).toBe(false);
    expect(r.summary).toMatch(/1 stop/);
  });

  it('a single missed quarter is not a stop, but an unplayed tail is', () => {
    const one = perfect(p.song, T0, 1000).filter((_, i) => i !== 1);
    expect(scorePassage(p, one, T0, 1000).stops).toBe(0);
    const tail = perfect(p.song, T0, 1000).filter((n) => n.on < T0 + 8 * 1000);
    const r = scorePassage(p, tail, T0, 1000);
    expect(r.stops).toBe(1);
    expect(r.rhythmClean).toBe(2);
  });

  it('subtracts latency', () => {
    const mpb = 500;
    const played = perfect(p.song, T0, mpb).map((n) => ({ ...n, on: n.on + 200, off: n.off! + 200 }));
    expect(scorePassage(p, played, T0, mpb).rhythmClean).toBe(0);
    const r = scorePassage(p, played, T0, mpb, { latencyMs: 200 });
    expect(r.rhythmClean).toBe(4);
    expect(r.pitchClean).toBe(4);
    expect(r.passed).toBe(true);
  });

  it('handles both hands at once (melody+bass)', () => {
    const stage = READ_STAGES.find((s) => s.texture === 'melody+bass')!;
    const pass = generatePassage(stage, mulberry32(7));
    const played = perfect(pass.song, T0, 1000).map((n, i) => ({ ...n, on: n.on + (i % 2 ? 30 : -30) }));
    expect(scorePassage(pass, played, T0, 1000).passed).toBe(true);
  });
});

describe('gateStatus', () => {
  const clean = (date: string, total = 8): GatePass => ({ date, pitchClean: total, rhythmClean: total, total, stops: 0 });

  it('needs 3 qualifying passes on 2 different days', () => {
    expect(gateStatus([]).ready).toBe(false);
    expect(gateStatus([]).needed.length).toBeGreaterThan(10);
    const sameDay = gateStatus([clean('2026-12-01'), clean('2026-12-01'), clean('2026-12-01')]);
    expect(sameDay).toMatchObject({ qualifying: 3, days: 1, ready: false });
    expect(sameDay.needed).toMatch(/different day/);
    const two = gateStatus([clean('2026-12-01'), clean('2026-12-02')]);
    expect(two).toMatchObject({ qualifying: 2, days: 2, ready: false });
    expect(two.needed).toMatch(/1 more clean passage/);
    const ok = gateStatus([clean('2026-12-01'), clean('2026-12-01'), clean('2026-12-02T09:00:00Z')]);
    expect(ok).toMatchObject({ qualifying: 3, days: 2, ready: true });
  });

  it('only counts passes with ≥7/8 clean on both and no stops', () => {
    const d = ['2026-12-01', '2026-12-02', '2026-12-03'];
    expect(gateStatus(d.map((x) => ({ ...clean(x), pitchClean: 7, rhythmClean: 7 }))).ready).toBe(true);
    expect(gateStatus(d.map((x) => ({ ...clean(x), pitchClean: 6 }))).qualifying).toBe(0);
    expect(gateStatus(d.map((x) => ({ ...clean(x), rhythmClean: 6 }))).qualifying).toBe(0);
    expect(gateStatus(d.map((x) => ({ ...clean(x), stops: 1 }))).qualifying).toBe(0);
  });

  it('scales 7/8 to other bar counts', () => {
    const q = (total: number, c: number) => gateStatus([{ date: 'x', pitchClean: c, rhythmClean: c, total, stops: 0 }]).qualifying;
    expect(q(4, 4)).toBe(1); // ceil(3.5) = 4
    expect(q(4, 3)).toBe(0);
    expect(q(6, 6)).toBe(1); // ceil(5.25) = 6
    expect(q(6, 5)).toBe(0);
    expect(q(16, 14)).toBe(1); // 14
    expect(q(16, 13)).toBe(0);
    expect(q(2, 2)).toBe(1);
    expect(q(2, 1)).toBe(0);
  });
});
