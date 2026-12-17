import { useEffect, useRef, useState } from 'react';
import { addTake, eventsFromNotes, keepTake, playEvents, stopPlayback, useRecorder, type PlayedNote, type Take, type TakeEvent } from '../audio/recorder';
import { useSettings } from '../state/settings';

/**
 * Auto-capture for a lesson round: call `save(label, notes)` when the round ends.
 * Returns the take (if recording is on) for <HearYourself>.
 */
export function useAutoTake() {
  const settings = useSettings();
  const [take, setTake] = useState<Take | null>(null);
  const save = (label: string, notes: PlayedNote[] | TakeEvent[]) => {
    if (!settings.autoRecord) {
      setTake(null);
      return null;
    }
    const evs = notes.length && 'midi' in notes[0] ? eventsFromNotes(notes as PlayedNote[]) : (notes as TakeEvent[]);
    const t = addTake(label, evs);
    setTake(t);
    return t;
  };
  useEffect(() => () => stopPlayback(), []);
  return { take, save, clear: () => setTake(null) };
}

/** "▶ Hear yourself" (and optionally "Model, then you") + ☆ Keep, for a result screen. */
export function HearYourself({ take, model, label = 'Hear yourself' }: { take: Take | null; model?: TakeEvent[]; label?: string }) {
  const rec = useRecorder();
  const live = take ? rec.takes.find((t) => t.id === take.id) : undefined;
  const [mode, setMode] = useState<'you' | 'both' | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (rec.playingId === null) setMode(null);
  }, [rec.playingId]);
  if (!take) return null;
  const playing = rec.playingId === take.id || (mode === 'both' && rec.playingId !== null);
  const stop = () => {
    clearTimeout(timer.current);
    stopPlayback();
    setMode(null);
  };
  return (
    <span className="hear-yourself">
      {playing ? (
        <button className="ghost-btn" onClick={stop}>■ Stop</button>
      ) : (
        <>
          <button className="ghost-btn hear-btn" onClick={() => { setMode('you'); playEvents(take.events, undefined, take.id); }} title="Your playing, replayed: listen for a steady beat and even notes">
            🎧 {label}
          </button>
          {model && model.length > 0 && (
            <button
              className="ghost-btn"
              onClick={() => {
                setMode('both');
                playEvents(model, () => {
                  timer.current = window.setTimeout(() => playEvents(take.events, undefined, take.id), 500);
                });
              }}
              title="The original first, then you"
            >
              ⇄ Original, then you
            </button>
          )}
        </>
      )}
      <button
        className={`ghost-btn icon keep${live?.kept ? ' on' : ''}`}
        onClick={() => keepTake(take.id, !live?.kept)}
        title={live?.kept ? 'Saved: it stays in 🎧 between visits. Click to un-save.' : 'Keep this take (saved in 🎧 between visits)'}
      >
        {live?.kept ? '★' : '☆'}
      </button>
    </span>
  );
}

/** Model events (beats → ms) for "Original, then you". */
export function modelEvents(notes: { midi: number; time: number; dur: number; velocity?: number }[], msPerBeat: number, leadMs = 300): TakeEvent[] {
  const evs: TakeEvent[] = [];
  for (const n of notes) {
    evs.push({ t: leadMs + n.time * msPerBeat, type: 'on', note: n.midi, vel: n.velocity ?? 0.7 });
    evs.push({ t: leadMs + (n.time + n.dur) * msPerBeat * 0.98, type: 'off', note: n.midi, vel: 0 });
  }
  return evs.sort((a, b) => a.t - b.t || (a.type === 'off' ? -1 : 1));
}
