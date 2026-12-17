import { describe, expect, it } from 'vitest';
import { spellChord } from '../notation/chords';
import { PATTERNS, voicing } from './accompany';

describe('chord mode voicings', () => {
  it('C major: bass C2, fifth G2, chord C3 E3 G3', () => {
    const v = voicing(spellChord(0, 'maj', 0, 'C'));
    expect(v.bass).toBe(36);
    expect(v.fifth).toBe(43);
    expect(v.chord3).toEqual([48, 52, 55]);
  });
  it('A minor and A♭ major sit in the bass register', () => {
    const am = voicing(spellChord(9, 'min', 9, 'C'));
    expect(am.bass).toBe(45);
    expect(am.chord3).toEqual([57, 60, 64]);
    const ab = voicing(spellChord(8, 'maj', 8, 'Eb'));
    expect(ab.bass).toBe(44);
    expect(ab.third3).toBe(56 + 4);
  });
  it('every bass note stays in C2..B2 and chord tones start at C3..B3', () => {
    for (let pc = 0; pc < 12; pc++) {
      const v = voicing(spellChord(pc, 'maj', pc, 'C'));
      expect(v.bass).toBeGreaterThanOrEqual(36);
      expect(v.bass).toBeLessThanOrEqual(47);
      expect(v.chord3[0]).toBeGreaterThanOrEqual(48);
    }
  });
  it('patterns fit their bar and use real notes', () => {
    const v = voicing(spellChord(7, '7', 7, 'C'));
    for (const [name, p] of Object.entries(PATTERNS)) {
      for (const s of p.steps) {
        expect(s.beat, name).toBeGreaterThanOrEqual(0);
        expect(s.beat + s.dur, name).toBeLessThanOrEqual(p.beats + 1e-6);
        for (const m of s.notes(v)) expect(Number.isFinite(m), name).toBe(true);
      }
    }
  });
});
