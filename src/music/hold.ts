/**
 * Holding long notes: a half note lasts 2 beats, a dotted half 3, a whole note 4. Pressing on
 * time isn't enough; you must keep the key down for (almost) the whole value.
 */

/** Notes at least this long (beats) must be held; shorter ones only need the press on time. */
export const HOLD_FROM = 1.5;
/** You may let go this much (beats) before a long note ends and still count as holding it. */
export const HOLD_SLACK = 0.5;

/** Did you hold a long note long enough? (Short notes always pass.) */
export function heldLongEnough(durBeats: number, heldBeats: number): boolean {
  if (durBeats < HOLD_FROM) return true;
  return heldBeats >= durBeats - HOLD_SLACK;
}
