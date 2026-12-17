import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });

const { handleMidiMessage } = await import('./midiService');
const { noteBus } = await import('./noteBus');
const { qwertyNote } = await import('./qwerty');

describe('MIDI parsing', () => {
  const events: unknown[] = [];
  beforeEach(() => {
    events.length = 0;
    noteBus.releaseAll('midi');
    events.length = 0;
  });
  noteBus.subscribe((e) => events.push(e));

  it('turns note-on into a note event with normalised velocity', () => {
    handleMidiMessage(new Uint8Array([0x90, 60, 127]), 5);
    expect(events).toEqual([{ type: 'on', note: 60, velocity: 1, source: 'midi', time: 5 }]);
    expect(noteBus.getHeld().has(60)).toBe(true);
  });

  it('treats note-on with velocity 0 as note-off (Casio style)', () => {
    handleMidiMessage(new Uint8Array([0x90, 64, 80]), 1);
    handleMidiMessage(new Uint8Array([0x90, 64, 0]), 2);
    expect(events.at(-1)).toMatchObject({ type: 'off', note: 64 });
    expect(noteBus.getHeld().has(64)).toBe(false);
  });

  it('handles 0x80 note-off on any channel', () => {
    handleMidiMessage(new Uint8Array([0x93, 50, 80]), 1);
    handleMidiMessage(new Uint8Array([0x83, 50, 0]), 2);
    expect(events.at(-1)).toMatchObject({ type: 'off', note: 50 });
  });

  it('reads the sustain pedal and ignores active sensing', () => {
    handleMidiMessage(new Uint8Array([0xfe]), 1);
    handleMidiMessage(new Uint8Array([0xb0, 64, 127]), 2);
    handleMidiMessage(new Uint8Array([0xb0, 64, 0]), 3);
    expect(events).toMatchObject([
      { type: 'sustain', down: true },
      { type: 'sustain', down: false },
    ]);
  });

  it('ignores stray note-offs for notes not held', () => {
    handleMidiMessage(new Uint8Array([0x80, 70, 0]), 1);
    expect(events).toEqual([]);
  });
});

describe('qwerty layout', () => {
  it('maps the home row to white keys from C', () => {
    expect(qwertyNote('KeyA', 60)).toBe(60);
    expect(qwertyNote('KeyW', 60)).toBe(61);
    expect(qwertyNote('KeyK', 60)).toBe(72);
    expect(qwertyNote('KeyQ', 60)).toBeNull();
  });
});
