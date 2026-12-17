/**
 * Single hub for every note the player makes, whatever it came from
 * (the Casio over MIDI, clicking the virtual keyboard, or the computer keyboard).
 * Sound, visuals, the keyboard display and (later) the game judge all subscribe here.
 */

export type NoteSource = 'midi' | 'virtual' | 'qwerty' | 'playback';

export type NoteEvent =
  | { type: 'on'; note: number; velocity: number; source: NoteSource; time: number }
  | { type: 'off'; note: number; source: NoteSource; time: number }
  | { type: 'sustain'; down: boolean; source: NoteSource; time: number };

type Listener = (e: NoteEvent) => void;

class NoteBus {
  private listeners = new Set<Listener>();
  /** note -> number of sources currently holding it */
  private held = new Map<number, number>();
  private heldListeners = new Set<() => void>();
  private heldSnapshot: ReadonlySet<number> = new Set();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  noteOn(note: number, velocity: number, source: NoteSource, time = performance.now()) {
    this.held.set(note, (this.held.get(note) ?? 0) + 1);
    this.emit({ type: 'on', note, velocity, source, time });
    this.heldChanged();
  }

  noteOff(note: number, source: NoteSource, time = performance.now()) {
    const c = this.held.get(note) ?? 0;
    if (c <= 0) return; // stray note-off (e.g. key held while app loaded)
    if (c === 1) this.held.delete(note);
    else this.held.set(note, c - 1);
    this.emit({ type: 'off', note, source, time });
    this.heldChanged();
  }

  sustain(down: boolean, source: NoteSource, time = performance.now()) {
    this.emit({ type: 'sustain', down, source, time });
  }

  /** Release everything (e.g. device unplugged or window lost focus). */
  releaseAll(source: NoteSource) {
    for (const note of [...this.held.keys()]) {
      this.held.delete(note);
      this.emit({ type: 'off', note, source, time: performance.now() });
    }
    this.heldChanged();
  }

  // --- held-notes store for React (useSyncExternalStore) ---
  subscribeHeld = (fn: () => void) => {
    this.heldListeners.add(fn);
    return () => { this.heldListeners.delete(fn); };
  };
  getHeld = (): ReadonlySet<number> => this.heldSnapshot;
  /** Live check (up to date even inside a listener callback). */
  isHeld = (note: number) => this.held.has(note);

  private heldChanged() {
    this.heldSnapshot = new Set(this.held.keys());
    this.heldListeners.forEach((fn) => fn());
  }

  private emit(e: NoteEvent) {
    this.listeners.forEach((fn) => fn(e));
  }
}

export const noteBus = new NoteBus();
