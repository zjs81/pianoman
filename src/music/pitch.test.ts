import { describe, expect, it } from 'vitest';
import { describeMiss, isBlack, noteName, pitchHue, pitchNameInKey, whiteIndex, whiteKeyCount } from './pitch';

describe('pitch', () => {
  it('names notes in scientific pitch', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(61)).toBe('C#4');
    expect(noteName(36)).toBe('C2');
    expect(noteName(96)).toBe('C7');
    expect(noteName(69)).toBe('A4');
  });

  it('identifies black keys', () => {
    expect([60, 61, 62, 63, 64, 65, 66].map(isBlack)).toEqual([false, true, false, true, false, false, true]);
  });

  it('counts the 36 white keys on a 61-key keyboard', () => {
    expect(whiteKeyCount(36, 96)).toBe(36);
  });

  it('indexes white keys from the bottom', () => {
    expect(whiteIndex(36, 36)).toBe(0);
    expect(whiteIndex(38, 36)).toBe(1);
    expect(whiteIndex(37, 36)).toBe(0); // black key sits on the white key to its left
    expect(whiteIndex(60, 36)).toBe(14);
  });

  it('names black keys to suit the key', () => {
    expect(pitchNameInKey(61, 'Bb')).toBe('D♭');
    expect(pitchNameInKey(61, 'C')).toBe('C♯');
    expect(pitchNameInKey(66, 'G')).toBe('F♯');
    expect(pitchNameInKey(70, 'F')).toBe('B♭');
    expect(pitchNameInKey(64, 'Bb')).toBe('E');
  });

  it('explains a wrong note with octave and direction', () => {
    expect(describeMiss(73, [70], 'Bb')).toBe('That was D♭5. You need B♭4: go down 3 keys');
    expect(describeMiss(82, [70], 'Bb')).toBe('Right letter, wrong octave: that was B♭5, you need B♭4 (one octave down)');
    expect(describeMiss(48, [72], 'C')).toBe('Right letter, wrong octave: that was C3, you need C5 (2 octaves up)');
    expect(describeMiss(61, [60, 64], 'C')).toBe('That was C♯4. You need C4: go down 1 key');
  });

  it('maps low notes warm and high notes cool', () => {
    expect(pitchHue(36)).toBeLessThan(pitchHue(96));
  });
});
