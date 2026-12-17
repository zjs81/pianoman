import { describe, expect, it } from 'vitest';
import { MirrorWatch, classifyMirror, describeSlip, fingerForKey, keyForFinger, positionKeys } from './mirror';

// C position: right thumb C4 (60) → pinky G4 (67); left thumb G3 (55) → pinky C3 (48)
const RH = { thumb: 60, pinky: 67 };
const LH = { thumb: 55, pinky: 48 };

describe('positions', () => {
  it('maps fingers to keys in both hands', () => {
    expect(positionKeys(RH)).toEqual([60, 62, 64, 65, 67]);
    expect(positionKeys(LH)).toEqual([55, 53, 52, 50, 48]);
    expect(keyForFinger(LH, 5)).toBe(48);
    expect(fingerForKey(LH, 55)).toBe(1);
    expect(fingerForKey(RH, 61)).toBe(1); // C# between thumb and 2
    expect(fingerForKey(RH, 72)).toBeNull();
  });
});

describe('classifyMirror', () => {
  it('the screenshot: right hand 5 on G4, left hand should be 1 on G3, pressed C3 (left 5)', () => {
    const slip = classifyMirror({
      played: 48,
      expected: [
        { hand: 'R', midi: 67, finger: 5 },
        { hand: 'L', midi: 55, finger: 1 },
      ],
      positions: { R: RH, L: LH },
    });
    expect(slip).toMatchObject({ kind: 'finger', hand: 'L', needed: 55, neededFinger: 1, usedFinger: 5, copiedFinger: 5 });
    expect(describeSlip(slip!, (m) => String(m))).toMatch(/left hand copied the right hand's finger 5.*finger 1/);
  });

  it('the other way round: left 1 on G3, right hand should play 1 on C4 but uses 1→? (right 5 copying left 5)', () => {
    const slip = classifyMirror({
      played: 67, // right pinky
      expected: [
        { hand: 'R', midi: 60, finger: 1 },
        { hand: 'L', midi: 48, finger: 5 },
      ],
      positions: { R: RH, L: LH },
    });
    expect(slip).toMatchObject({ kind: 'finger', hand: 'R', usedFinger: 5 });
  });

  it('the screenshot spot the other way: right hand copies the left thumb and presses C4 (nearer the left hand\'s G3)', () => {
    const slip = classifyMirror({
      played: 60,
      expected: [
        { hand: 'R', midi: 67, finger: 5 },
        { hand: 'L', midi: 55, finger: 1 },
      ],
      positions: { R: RH, L: LH },
    });
    expect(slip).toMatchObject({ kind: 'finger', hand: 'R', usedFinger: 1, copiedFinger: 1, needed: 67, neededFinger: 5 });
  });

  it('an ordinary wrong note is not a mirror slip', () => {
    expect(
      classifyMirror({ played: 52, expected: [{ hand: 'R', midi: 67, finger: 5 }, { hand: 'L', midi: 55, finger: 1 }], positions: { R: RH, L: LH } }),
    ).toBeNull(); // E3 = left 3, right is on 5
  });

  it('only for hands-together moments', () => {
    expect(classifyMirror({ played: 48, expected: [{ hand: 'L', midi: 55, finger: 1 }], positions: { R: RH, L: LH } })).toBeNull();
  });

  it('direction: both hands should step up, the left hand stepped down', () => {
    const slip = classifyMirror({
      played: 50, // D3: stepped down from E3
      expected: [
        { hand: 'R', midi: 65, finger: 4 },
        { hand: 'L', midi: 53, finger: 2 },
      ],
      positions: {}, // no positions known → only direction can be checked
      previous: { R: 64, L: 52 },
    });
    expect(slip).toMatchObject({ kind: 'direction', hand: 'L', needed: 53 });
  });

  it('direction: contrary motion in the music is not flagged', () => {
    expect(
      classifyMirror({
        played: 53,
        expected: [{ hand: 'R', midi: 65, finger: 4 }, { hand: 'L', midi: 50, finger: 4 }],
        positions: {},
        previous: { R: 64, L: 52 },
      }),
    ).toBeNull();
  });
});

describe('MirrorWatch', () => {
  it('suggests help after repeated slips, not after one, and backs off when dismissed', () => {
    const w = new MirrorWatch(2, 30);
    for (let i = 0; i < 10; i++) w.step(false);
    w.slip('finger');
    w.step(true);
    expect(w.shouldSuggest()).toBe(false);
    w.step(false);
    w.slip('finger');
    w.step(true);
    expect(w.shouldSuggest()).toBe(true);
    w.dismiss();
    expect(w.shouldSuggest()).toBe(false);
    w.slip('direction');
    w.step(true);
    w.slip('finger');
    w.step(true);
    expect(w.shouldSuggest()).toBe(true);
    expect(w.fingers).toBe(3);
    expect(w.directions).toBe(1);
  });
});
