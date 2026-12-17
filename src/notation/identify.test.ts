import { describe, expect, it } from 'vitest';
import { identifyChord, intervalName } from './identify';

const name = (ms: number[]) => identifyChord(ms)?.chord.name ?? null;

describe('identifyChord', () => {
  it('the chord from the screenshot: G#3 C4 D#4 is A♭ major, root position', () => {
    const r = identifyChord([56, 60, 63])!;
    expect(r.chord.name).toBe('A♭');
    expect(r.chord.noteNames).toEqual(['A♭', 'C', 'E♭']);
    expect(r.inversion).toBe(0);
    // with C at the bottom it's the 1st inversion
    const inv = identifyChord([60, 63, 68])!;
    expect(inv.chord.name).toBe('A♭/C');
    expect(inv.inversion).toBe(1);
  });

  it('triads in root position', () => {
    expect(name([60, 64, 67])).toBe('C');
    expect(name([57, 60, 64])).toBe('Am');
    expect(name([62, 66, 69])).toBe('D');
    expect(name([59, 62, 65])).toBe('B°');
    expect(name([60, 64, 68])).toBe('C+');
    expect(name([60, 65, 67])).toBe('Csus4');
  });

  it('inversions and doubled notes', () => {
    expect(name([64, 67, 72])).toBe('C/E');
    expect(identifyChord([67, 72, 76])!.inversion).toBe(2);
    expect(name([48, 60, 64, 67, 72])).toBe('C'); // doubled C
  });

  it('sevenths, with or without the fifth', () => {
    expect(name([55, 59, 62, 65])).toBe('G7');
    expect(name([55, 59, 65])).toBe('G7'); // no fifth
    expect(name([60, 64, 67, 71])).toBe('Cmaj7');
    expect(name([57, 60, 64, 67])).toBe('Am7');
  });

  it('ambiguous sets prefer the bass as root: C E G A over C is C6, over A is Am7', () => {
    expect(name([48, 64, 67, 69])).toBe('C6');
    expect(name([45, 60, 64, 67])).toBe('Am7');
  });

  it('spells with flats or sharps naturally', () => {
    expect(name([63, 67, 70])).toBe('E♭');
    expect(name([66, 70, 73])).toMatch(/^(F♯|G♭)$/);
    expect(name([61, 64, 68])).toMatch(/^(C♯m|D♭m)$/);
  });

  it('nothing for random clusters or fewer than 3 notes', () => {
    expect(name([60, 61, 62])).toBeNull();
    expect(name([60, 64])).toBeNull();
  });
});

describe('more chord types', () => {
  const spelled = (ms: number[]) => identifyChord(ms)!.chord.noteNames.join(' ');
  it('9ths', () => {
    expect(name([60, 64, 67, 70, 74])).toBe('C9');
    expect(name([60, 64, 70, 74])).toBe('C9'); // without the 5th
    expect(name([60, 64, 67, 71, 74])).toBe('Cmaj9');
    expect(name([60, 63, 67, 70, 74])).toBe('Cm9');
    expect(name([60, 63, 67, 74])).toBe('Cm(add9)');
    expect(name([60, 64, 67, 69, 74])).toBe('C6/9');
  });
  it('altered dominants, spelled correctly', () => {
    expect(name([60, 64, 70, 75])).toBe('C7♯9');
    expect(spelled([60, 64, 70, 75])).toContain('D♯'); // not E♭
    expect(name([60, 64, 67, 70, 73])).toBe('C7♭9');
    expect(spelled([60, 64, 67, 70, 73])).toContain('D♭');
    expect(name([60, 64, 68, 70])).toBe('C7♯5');
    expect(name([60, 64, 66, 70])).toBe('C7♭5');
    expect(name([60, 64, 67, 70, 78])).toBe('C7♯11');
  });
  it('sus, minor-major and augmented-major 7ths', () => {
    expect(name([60, 65, 67, 70])).toBe('C7sus4');
    expect(name([60, 65, 67, 70, 74])).toBe('C9sus4');
    expect(name([60, 63, 67, 71])).toBe('Cm(maj7)');
    expect(name([60, 64, 68, 71])).toBe('C+maj7');
  });
  it('11ths and 13ths, including common shortened voicings', () => {
    expect(name([48, 52, 55, 58, 62, 65])).toBe('C11'); // all six notes
    expect(name([48, 55, 58, 62, 65])).toBe('C9sus4'); // same notes as a "C11 without the 3rd": both names are used
    expect(name([60, 63, 67, 70, 74, 77])).toBe('Cm11');
    expect(name([60, 64, 70, 81])).toBe('C13'); // C E B♭ A: the classic 13th voicing
    expect(spelled([60, 64, 70, 81])).toContain('A');
    expect(name([60, 64, 71, 81])).toBe('Cmaj13');
    expect(name([60, 64, 67, 71, 78])).toBe('Cmaj7♯11');
    expect(name([60, 64, 65, 67])).toBe('Cadd11');
  });
  it('other roots spell correctly', () => {
    expect(name([53, 57, 63, 68])).toBe('F7♯9'); // F A E♭ G♯
    expect(spelled([53, 57, 63, 68])).toContain('G♯');
    expect(name([58, 62, 68, 79])).toBe('B♭13'); // B♭ D A♭ G
  });
  it('still prefers the simple name when there is one', () => {
    expect(name([60, 64, 67])).toBe('C');
    expect(name([55, 59, 62, 65])).toBe('G7');
    expect(name([60, 64, 67, 69])).toBe('C6');
  });
});

describe('intervalName', () => {
  it('names two notes', () => {
    expect(intervalName([60, 64])).toBe('major 3rd');
    expect(intervalName([60, 67])).toBe('perfect 5th');
    expect(intervalName([60, 72])).toBe('octave');
    expect(intervalName([60, 76])).toBe('major 3rd (+ 1 octave)');
    expect(intervalName([60, 64, 67])).toBeNull();
  });
});
