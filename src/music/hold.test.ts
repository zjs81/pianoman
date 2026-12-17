import { describe, expect, it } from 'vitest';
import { heldLongEnough } from './hold';

describe('holding long notes', () => {
  it('quarter and eighth notes only need the press', () => {
    expect(heldLongEnough(1, 0.05)).toBe(true);
    expect(heldLongEnough(0.5, 0.01)).toBe(true);
  });
  it('a half note must be held for (nearly) 2 beats', () => {
    expect(heldLongEnough(2, 0.3)).toBe(false); // tapped and let go
    expect(heldLongEnough(2, 1.2)).toBe(false);
    expect(heldLongEnough(2, 1.5)).toBe(true); // let go half a beat early: fine
    expect(heldLongEnough(2, 2.4)).toBe(true); // held a bit over: fine
  });
  it('dotted half and whole notes', () => {
    expect(heldLongEnough(3, 2.0)).toBe(false);
    expect(heldLongEnough(3, 2.6)).toBe(true);
    expect(heldLongEnough(4, 3.0)).toBe(false);
    expect(heldLongEnough(4, 3.6)).toBe(true);
  });
});
