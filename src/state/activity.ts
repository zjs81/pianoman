import { noteBus } from '../midi/noteBus';
import { hintsShowing } from './keyMarks';
import { addPracticeTime, countAssist, type ActivityKind } from './practiceLog';

/**
 * Counts active practice time: while you're playing (gaps under 20 s), the time between notes
 * is added to today's total, under whatever activity is on screen.
 */
let kind: ActivityKind = 'free';
let last = 0;
const MAX_GAP = 20000;

// Break reminders (performing-arts health guidance: a few minutes' break after 20–25 minutes).
const BREAK_AFTER = 25 * 60000;
const REST_GAP = 3 * 60000; // a pause this long counts as a break
let blockStart = 0;
let breakNotified = false;
const breakListeners = new Set<(minutes: number) => void>();
export function onBreakDue(fn: (minutes: number) => void) {
  breakListeners.add(fn);
  return () => { breakListeners.delete(fn); };
}
/** Practice kinds where the independence metric applies (not free play / listening). */
const PRACTICE: ActivityKind[] = ['reading', 'octave', 'song', 'sightread', 'rhythm'];

export function setActivity(k: ActivityKind) {
  kind = k;
}

export function installActivityTracker() {
  return noteBus.subscribe((e) => {
    if (e.type !== 'on' || e.source === 'playback') return;
    const now = Date.now();
    if (last && now - last < MAX_GAP) addPracticeTime(now - last, kind, now);
    if (!last || now - last >= REST_GAP) {
      blockStart = now;
      breakNotified = false;
    }
    if (!breakNotified && now - blockStart >= BREAK_AFTER) {
      breakNotified = true;
      breakListeners.forEach((fn) => fn(Math.round((now - blockStart) / 60000)));
    }
    if (PRACTICE.includes(kind)) countAssist(hintsShowing(), now);
    last = now;
  });
}
