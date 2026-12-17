import { Midi } from '@tonejs/midi';
import { describe, expect, it, vi } from 'vitest';
import { planMeter, songFromMidi, titleFromFileName } from '../songs/midiImport';
import type { Song } from '../songs/types';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
const { bpmAt, firstNoteAt, playback, secondsAt, songLength } = await import('./playback');

const song = (notes: [number, number, number][], bpb = 4): Song => ({
  id: 't', title: 't', composer: 'c', bpm: 120, beatsPerBar: bpb, difficulty: 1,
  notes: notes.map(([midi, time, dur]) => ({ midi, time, dur, hand: 'R' as const })),
});

describe('playback helpers', () => {
  it('tracks tempo boundaries and backward seeks across repeated tempo changes', () => {
    const s = song([]);
    s.tempos = [
      { beat: 0, bpm: 120 }, { beat: 4, bpm: 100 },
      { beat: 4, bpm: 60 }, { beat: 8, bpm: 240 },
    ];
    for (const [beat, bpm, seconds] of [[10, 240, 6.5], [4, 60, 2], [-1, 120, 0], [7, 60, 5], [8, 240, 6]]) {
      expect(bpmAt(s, beat)).toBe(bpm);
      expect(secondsAt(s, beat)).toBe(seconds);
    }
  });

  it('finds the first note at or after a beat', () => {
    const s = song([[60, 0, 1], [62, 1, 1], [64, 2, 1], [65, 2, 1], [67, 4, 1]]);
    expect(firstNoteAt(s.notes, -4)).toBe(0);
    expect(firstNoteAt(s.notes, 1)).toBe(1);
    expect(firstNoteAt(s.notes, 1.5)).toBe(2);
    expect(firstNoteAt(s.notes, 2)).toBe(2);
    expect(firstNoteAt(s.notes, 9)).toBe(5);
  });

  it('rounds song length up to whole bars', () => {
    expect(songLength(song([[60, 0, 1], [62, 4, 1.5]]))).toBe(8);
    expect(songLength(song([[60, 0, 3]], 3))).toBe(3);
  });
});

describe('MIDI import', () => {
  function makeMidi(build: (m: Midi) => void): ArrayBuffer {
    const m = new Midi();
    m.header.setTempo(90);
    build(m);
    const bytes = m.toArray();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }

  it('reads notes in beats, tempo, and splits two tracks into hands', () => {
    const data = makeMidi((m) => {
      const ppq = m.header.ppq;
      const rh = m.addTrack();
      rh.addNote({ midi: 72, ticks: 0, durationTicks: ppq });
      rh.addNote({ midi: 74, ticks: ppq, durationTicks: ppq * 2 });
      const lh = m.addTrack();
      lh.addNote({ midi: 48, ticks: 0, durationTicks: ppq * 4 });
    });
    const s = songFromMidi(data, 'test.mid');
    expect(s.bpm).toBe(90);
    expect(s.title).toBe('test');
    expect(s.notes.map((n) => [n.midi, n.time, n.dur, n.hand])).toEqual([
      [48, 0, 4, 'L'],
      [72, 0, 1, 'R'],
      [74, 1, 2, 'R'],
    ]);
  });

  it('folds out-of-range notes into the 61-key range and drops drums', () => {
    const data = makeMidi((m) => {
      const t = m.addTrack();
      t.addNote({ midi: 24, ticks: 0, durationTicks: 480 });
      t.addNote({ midi: 103, ticks: 480, durationTicks: 480 });
      const drums = m.addTrack();
      drums.channel = 9;
      drums.addNote({ midi: 38, ticks: 0, durationTicks: 100 });
    });
    const s = songFromMidi(data, 'x.mid');
    expect(s.notes.map((n) => n.midi)).toEqual([36, 91]);
  });

  it('moves a late start back to the first bar', () => {
    const data = makeMidi((m) => {
      const t = m.addTrack();
      t.addNote({ midi: 60, ticks: m.header.ppq * 9, durationTicks: 480 });
    });
    expect(songFromMidi(data, 'x.mid').notes[0].time).toBe(1);
  });
});

describe('tempo changes', () => {
  const s: Song = { ...song([[60, 0, 1]]), bpm: 120, tempos: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }] };

  it('knows the tempo at any beat', () => {
    expect(bpmAt(s, 0)).toBe(120);
    expect(bpmAt(s, 3.9)).toBe(120);
    expect(bpmAt(s, 4)).toBe(60);
  });

  it('converts beats to seconds across a tempo change', () => {
    expect(secondsAt(s, 4)).toBe(2); // 4 beats at 120
    expect(secondsAt(s, 6)).toBe(4); // + 2 beats at 60
  });

  it('constant tempo without a map', () => {
    expect(secondsAt(song([[60, 0, 1]]), 8)).toBe(4);
  });
});

describe('importing files with any name', () => {
  it('rejects files that are not MIDI', () => {
    const junk = new TextEncoder().encode('hello world').buffer as ArrayBuffer;
    expect(() => songFromMidi(junk, 'notes.mid')).toThrow(/isn't a MIDI file/);
  });

  it('imports MIDI with no .mid extension and reads tempo changes', () => {
    const m = new Midi();
    m.header.setTempo(96);
    m.header.tempos.push({ ticks: m.header.ppq * 8, bpm: 75 });
    m.header.update();
    m.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: 480 });
    const bytes = m.toArray();
    const s = songFromMidi(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'Golden_Hour_–_JVKE_(Updated_Ver_)');
    expect(s.title).toBe('Golden Hour – JVKE (Updated Ver)');
    expect(s.bpm).toBe(96);
    expect(s.tempos?.map((t) => [t.beat, Math.round(t.bpm)])).toEqual([[0, 96], [8, 75]]);
  });

  it('cleans file names into titles', () => {
    expect(titleFromFileName('my_song.MID')).toBe('my song');
  });
});

describe('time signatures', () => {
  it('uses the main meter, puts a pickup at the end of bar 1 and pads an odd bar', () => {
    // like River Flows In You: 1/4 pickup, 4/4, one 2/4 bar, 4/4
    const plan = planMeter(
      [
        { beat: 0, ts: [1, 4] },
        { beat: 1, ts: [4, 4] },
        { beat: 81, ts: [2, 4] },
        { beat: 83, ts: [4, 4] },
      ],
      231,
    );
    expect(plan.ts).toEqual([4, 4]);
    expect(plan.inserts).toEqual([
      { at: 0, pad: 3 },
      { at: 83, pad: 2 },
    ]);
  });

  it('imports a pickup so the first full bar starts on a bar line', () => {
    const m = new Midi();
    const ppq = m.header.ppq;
    m.header.timeSignatures.push({ ticks: 0, timeSignature: [1, 4] }, { ticks: ppq, timeSignature: [4, 4] });
    m.header.update();
    const t = m.addTrack();
    t.addNote({ midi: 64, ticks: 0, durationTicks: ppq }); // pickup
    t.addNote({ midi: 60, ticks: ppq, durationTicks: ppq * 2 }); // downbeat of bar 1 (a half note)
    const bytes = m.toArray();
    const s = songFromMidi(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'x.mid');
    expect(s.timeSig).toEqual([4, 4]);
    expect(s.notes.map((n) => [n.midi, n.time])).toEqual([
      [64, 3],
      [60, 4],
    ]);
  });
});

it('updates the sheet on paused seeks and playback frames until unsubscribed', () => {
  let frame!: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frame = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const positions: number[] = [];
  const unsubscribe = playback.subscribePosition((pos) => positions.push(pos));
  try {
    playback.load(song([[60, 3, 1]]));
    playback.seek(1);
    playback.play();
    frame(performance.now() + 16);
    expect(positions).toEqual([-4, 1, playback.pos]);
    expect(playback.pos).toBeGreaterThan(1);
    unsubscribe();
    playback.seek(0);
    expect(positions).toHaveLength(3);
  } finally {
    unsubscribe();
    playback.unload();
    vi.unstubAllGlobals();
  }
});
