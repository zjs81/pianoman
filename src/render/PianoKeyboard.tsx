import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { noteBus } from '../midi/noteBus';
import { KEYBOARD_HIGH, KEYBOARD_LOW, MIDDLE_C, isBlack, noteName, octaveOf, pitchClassName, pitchHue, whiteIndex, whiteKeyCount } from '../music/pitch';
import type { KeyOverlay } from '../state/keyMarks';
import type { LabelMode } from '../state/settings';
import './keyboard.css';

export type KeyMark = 'hint' | 'hintL' | 'hintR' | 'good' | 'bad';

interface Props {
  low?: number;
  high?: number;
  labels: LabelMode;
  /** Per-key colour marks used by game modes (next note, correct, wrong). */
  marks?: ReadonlyMap<number, KeyMark>;
  /** Finger number badges and hand-position bands. */
  overlay?: KeyOverlay;
}

/** Find a key's on-screen rectangle (used by the effects layer). */
export function keyRect(note: number): DOMRect | null {
  const el = document.querySelector<HTMLElement>(`.kb [data-note="${note}"]`);
  return el ? el.getBoundingClientRect() : null;
}

export function PianoKeyboard({ low = KEYBOARD_LOW, high = KEYBOARD_HIGH, labels, marks, overlay }: Props) {
  const held = useSyncExternalStore(noteBus.subscribeHeld, noteBus.getHeld);
  const whites = whiteKeyCount(low, high);
  const keys = useMemo(() => {
    const out: number[] = [];
    for (let n = low; n <= high; n++) out.push(n);
    return out;
  }, [low, high]);

  // Mouse / touch playing, including sliding across keys (glissando).
  const pointerNotes = useRef(new Map<number, number>()); // pointerId -> note
  useEffect(() => {
    const up = (e: PointerEvent) => {
      const n = pointerNotes.current.get(e.pointerId);
      if (n !== undefined) {
        pointerNotes.current.delete(e.pointerId);
        noteBus.noteOff(n, 'virtual');
      }
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  const velocityFrom = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0.25, 0.35 + 0.65 * ((e.clientY - r.top) / r.height)));
  };

  const press = (note: number, e: React.PointerEvent<HTMLElement>) => {
    const prev = pointerNotes.current.get(e.pointerId);
    if (prev === note) return;
    if (prev !== undefined) noteBus.noteOff(prev, 'virtual');
    pointerNotes.current.set(e.pointerId, note);
    noteBus.noteOn(note, velocityFrom(e), 'virtual');
  };

  const ww = 100 / whites;

  // faint finger numbers on every key of a resting hand position (5 white keys),
  // so you can see how the hand lies: left hand 5 4 3 2 1, right hand 1 2 3 4 5
  const restFingers = new Map<number, { finger: number; hand: 'L' | 'R' }>();
  for (const z of overlay?.zones ?? []) {
    const lo = Math.min(z.low, z.high);
    const hi = Math.max(z.low, z.high);
    const ws: number[] = [];
    for (let n = lo; n <= hi; n++) if (!isBlack(n)) ws.push(n);
    if (ws.length !== 5) continue;
    ws.forEach((n, i) => restFingers.set(n, { finger: z.hand === 'R' ? i + 1 : 5 - i, hand: z.hand }));
  }
  const bw = ww * 0.62;

  return (
    <div className="kb" style={{ ['--whites' as string]: whites }}>
      <div className="kb-felt" />
      {overlay?.zones.map((z) => {
        const lo = Math.max(low, Math.min(z.low, z.high));
        const hi = Math.min(high, Math.max(z.low, z.high));
        if (hi < lo) return null;
        const left = whiteIndex(lo, low) * ww + (isBlack(lo) ? ww / 2 : 0);
        const right = (whiteIndex(hi, low) + 1) * ww - (isBlack(hi) ? ww / 2 : 0);
        return (
          <div key={z.hand} className={`hand-zone ${z.hand}`} style={{ left: `calc(14px + (100% - 28px) * ${left / 100})`, width: `calc((100% - 28px) * ${(right - left) / 100})` }}>
            <span>
              {z.hand === 'L' ? 'Left hand' : 'Right hand'}
              {z.thumb !== undefined && <> · thumb on {pitchClassName(z.thumb).replace('#', '♯')}</>}
            </span>
          </div>
        );
      })}
      <div className="kb-keys">
        {keys.map((n) => {
          const black = isBlack(n);
          const on = held.has(n);
          const mark = marks?.get(n);
          const left = black ? (whiteIndex(n, low) + 1) * ww - bw / 2 : whiteIndex(n, low) * ww;
          const pc = pitchClassName(n);
          const showLabel =
            !black && (labels === 'all' || (labels === 'c' && pc === 'C'));
          return (
            <div
              key={n}
              data-note={n}
              title={noteName(n)}
              className={`key ${black ? 'black' : 'white'}${on ? ' on' : ''}${mark ? ` mark-${mark}` : ''}`}
              style={{ left: `${left}%`, width: `${black ? bw : ww}%`, ['--hue' as string]: pitchHue(n) }}
              onPointerDown={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
                press(n, e);
              }}
              onPointerEnter={(e) => {
                if (pointerNotes.current.has(e.pointerId) && e.buttons) press(n, e);
              }}
            >
              {n === MIDDLE_C && <span className="middle-c" title="Middle C" />}
              {!overlay?.fingers.get(n) && restFingers.get(n) && (
                <span className={`rest-finger ${restFingers.get(n)!.hand}`}>{restFingers.get(n)!.finger}</span>
              )}
              {overlay?.fingers.get(n) && (
                <span className={`finger-badge ${overlay.fingers.get(n)!.hand}`} title="Suggested finger">
                  {overlay.fingers.get(n)!.finger}
                </span>
              )}
              {showLabel && (
                <span className={`label${pc === 'C' ? ' c' : ''}`}>
                  {pc}
                  {pc === 'C' && <sub>{octaveOf(n)}</sub>}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
