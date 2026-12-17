import { describe, expect, it } from 'vitest';
import { setNoteGate, shouldPlay } from './gate';

const on = { soundSource: 'pc' as const, muteWrong: true };
const off = { soundSource: 'pc' as const, muteWrong: false };

describe('mute wrong notes', () => {
  it('plays everything when no exercise is running', () => {
    expect(shouldPlay({ note: 61, source: 'midi' }, on)).toBe(true);
  });

  it('silences wrong notes only when the setting is on', () => {
    const remove = setNoteGate((n) => n === 60 || n === 64);
    expect(shouldPlay({ note: 60, source: 'midi' }, on)).toBe(true);
    expect(shouldPlay({ note: 61, source: 'midi' }, on)).toBe(false);
    expect(shouldPlay({ note: 61, source: 'virtual' }, on)).toBe(false);
    expect(shouldPlay({ note: 61, source: 'midi' }, off)).toBe(true);
    remove();
    expect(shouldPlay({ note: 61, source: 'midi' }, on)).toBe(true);
  });

  it("never silences the app's own playback (accompaniment, demos)", () => {
    const remove = setNoteGate(() => false);
    expect(shouldPlay({ note: 50, source: 'playback' }, on)).toBe(true);
    remove();
  });

  it('respects "Casio only" sound', () => {
    expect(shouldPlay({ note: 60, source: 'midi' }, { soundSource: 'casio', muteWrong: false })).toBe(false);
    expect(shouldPlay({ note: 60, source: 'virtual' }, { soundSource: 'casio', muteWrong: false })).toBe(true);
  });

  it('a stale gate removal does not clear a newer gate', () => {
    const removeOld = setNoteGate(() => true);
    const removeNew = setNoteGate((n) => n === 72);
    removeOld();
    expect(shouldPlay({ note: 60, source: 'midi' }, on)).toBe(false);
    removeNew();
  });
});
