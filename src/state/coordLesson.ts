import type { CoordInput } from '../music/coordination';

/**
 * Hands a tailored hand-independence lesson from the song screen to the lesson screen,
 * and remembers where to go back to.
 */
export interface PendingCoord {
  input: CoordInput;
  /** song to return to afterwards */
  back?: { songId: string; from: number; to: number };
}

let pending: PendingCoord | null = null;
export const setPendingCoord = (p: PendingCoord | null) => {
  pending = p;
};
/** The lesson handed over (safe to read more than once; cleared when a new one is set or the lesson closes). */
export const takePendingCoord = () => pending;
export const clearPendingCoord = () => {
  pending = null;
};
