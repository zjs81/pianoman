import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Accidental, BarlineType, BarNote, Formatter, GhostNote, Renderer, Stave, StaveConnector, StaveNote, Voice, type Note } from 'vexflow/bravura';
import type { Exercise, Step } from '../music/generator';
import type { Staff } from '../music/levels';
import { label, vexKey } from '../music/spelling';
import './staff.css';

/**
 * Sheet music as a horizontal strip that slides left so the current note sits on a glowing play line.
 * The clef + key signature stay pinned on the left.
 */

const STEP_PX = 62; // unscaled width per note
const HEADER_W = 92; // unscaled width of the pinned clef area
const TREBLE_Y = 34; // room above for ledger notes
const BASS_Y = 148; // grand staff: bass stave top (unscaled)
const SINGLE_H = 168; // includes room below for letter labels
const GRAND_H = 290;
/** VexFlow units -> screen px. The grand staff is taller, so draw it a bit smaller. */
const scaleFor = (grand: boolean, zoom = 1) => (grand ? 1.3 : 1.55) * zoom;

export type StepState = 'good' | 'ok' | 'wrong' | null;

export interface StaffHandle {
  /** Screen position of a step's note head (for particle bursts). */
  notePoint(step: number): { x: number; y: number } | null;
}

interface Props {
  exercise: Exercise;
  current: number;
  states: StepState[];
  /** Which steps show their letter names. */
  showLabel: (step: number) => boolean;
  playLine?: number; // fraction of the strip width
  zoom?: number;
}

interface Layout {
  xs: number[]; // per step, centre of note heads (unscaled, scrolling-strip coords)
  ys: number[][]; // per step, note head y's (unscaled)
  els: (SVGElement | undefined)[][]; // per step, svg groups of its notes
  width: number;
}

const fontsReady = document.fonts.load('30px Bravura').then(() => document.fonts.ready);

function staveYs(grand: boolean) {
  return grand ? { treble: TREBLE_Y, bass: BASS_Y } : { treble: TREBLE_Y, bass: TREBLE_Y };
}

function buildNote(step: Step, staff: Staff): StaveNote | null {
  const notes = step.notes.filter((n) => n.staff === staff);
  if (notes.length === 0) return null;
  notes.sort((a, b) => a.midi - b.midi);
  const sn = new StaveNote({ keys: notes.map((n) => vexKey(n.spelled)), duration: 'q', clef: staff, autoStem: true });
  notes.forEach((n, i) => {
    if (n.shownAcc) sn.addModifier(new Accidental(n.shownAcc), i);
  });
  return sn;
}

function drawHeader(el: HTMLDivElement, ex: Exercise, grand: boolean, h: number, zoom: number) {
  const SCALE = scaleFor(grand, zoom);
  el.replaceChildren();
  const r = new Renderer(el, Renderer.Backends.SVG);
  r.resize(HEADER_W * SCALE, h * SCALE);
  const ctx = r.getContext();
  ctx.scale(SCALE, SCALE);
  const ys = staveYs(grand);
  const clefs: Staff[] = ex.level.clef === 'grand' ? ['treble', 'bass'] : [ex.level.clef];
  const staves = clefs.map((c) => {
    const s = new Stave(grand ? 18 : 4, ys[c], HEADER_W - (grand ? 18 : 4));
    s.addClef(c);
    if (ex.keySig !== 'C') s.addKeySignature(ex.keySig);
    s.setEndBarType(BarlineType.NONE);
    s.setContext(ctx).draw();
    return s;
  });
  if (grand) {
    new StaveConnector(staves[0], staves[1]).setType('brace').setContext(ctx).draw();
    new StaveConnector(staves[0], staves[1]).setType('singleLeft').setContext(ctx).draw();
  }
}

function drawStrip(el: HTMLDivElement, ex: Exercise, grand: boolean, h: number, zoom: number): Layout {
  const SCALE = scaleFor(grand, zoom);
  el.replaceChildren();
  const n = ex.steps.length;
  const bars = Math.floor((n - 1) / ex.beatsPerBar);
  const width = n * STEP_PX + bars * 14 + 40;
  const r = new Renderer(el, Renderer.Backends.SVG);
  r.resize(width * SCALE, h * SCALE);
  const ctx = r.getContext();
  ctx.scale(SCALE, SCALE);

  const ys = staveYs(grand);
  const clefs: Staff[] = ex.level.clef === 'grand' ? ['treble', 'bass'] : [ex.level.clef];
  const staves = new Map<Staff, Stave>();
  for (const c of clefs) {
    const s = new Stave(0, ys[c], width);
    s.setBegBarType(BarlineType.NONE);
    s.setEndBarType(BarlineType.END);
    s.setContext(ctx).draw();
    staves.set(c, s);
  }

  // One voice per stave; empty beats become ghost notes so both staves line up.
  const real: (StaveNote | null)[][] = clefs.map(() => []);
  const voices = clefs.map((c, ci) => {
    const tickables: Note[] = [];
    ex.steps.forEach((step, i) => {
      if (i > 0 && i % ex.beatsPerBar === 0) tickables.push(new BarNote());
      const sn = buildNote(step, c);
      real[ci].push(sn);
      tickables.push(sn ?? new GhostNote({ duration: 'q' }));
    });
    const v = new Voice({ numBeats: n, beatValue: 4 }).setMode(Voice.Mode.SOFT);
    v.addTickables(tickables);
    return v;
  });

  const fmt = new Formatter();
  voices.forEach((v) => fmt.joinVoices([v]));
  fmt.format(voices, width - 40);
  voices.forEach((v, ci) => v.draw(ctx, staves.get(clefs[ci])!));

  const xs: number[] = [];
  const nys: number[][] = [];
  const els: (SVGElement | undefined)[][] = [];
  ex.steps.forEach((_, i) => {
    const notes = clefs.map((_, ci) => real[ci][i]).filter((x): x is StaveNote => !!x);
    const first = notes[0];
    xs.push((first.getNoteHeadBeginX() + first.getNoteHeadEndX()) / 2);
    nys.push(notes.flatMap((sn) => sn.getYs()));
    els.push(notes.map((sn) => sn.getSVGElement()));
  });
  return { xs, ys: nys, els, width };
}

export const StaffStrip = forwardRef<StaffHandle, Props>(function StaffStrip(
  { exercise, current, states, showLabel, playLine = 0.3, zoom = 1 },
  ref,
) {
  const headerRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [viewW, setViewW] = useState(800);
  const grand = exercise.level.clef === 'grand';
  const h = grand ? GRAND_H : SINGLE_H;
  const SCALE = scaleFor(grand, zoom);

  useEffect(() => {
    let cancelled = false;
    fontsReady.then(() => {
      if (cancelled || !headerRef.current || !stripRef.current) return;
      drawHeader(headerRef.current, exercise, grand, h, zoom);
      setLayout(drawStrip(stripRef.current, exercise, grand, h, zoom));
    });
    return () => {
      cancelled = true;
    };
  }, [exercise, grand, h, zoom]);

  useLayoutEffect(() => {
    const el = viewRef.current!;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // colour the notes by state
  useEffect(() => {
    if (!layout) return;
    layout.els.forEach((group, i) => {
      for (const el of group) {
        if (!el) continue;
        el.classList.toggle('st-good', states[i] === 'good');
        el.classList.toggle('st-ok', states[i] === 'ok');
        el.classList.toggle('st-wrong', states[i] === 'wrong');
        el.classList.toggle('st-current', i === current);
        el.classList.toggle('st-past', i < current && !states[i]);
      }
    });
  }, [layout, states, current]);

  const playX = viewW * playLine;
  const curX = layout ? layout.xs[Math.min(current, layout.xs.length - 1)] * SCALE : 0;
  // near the start keep the music against the clef (no gap) and move the cursor line to the note
  const offset = Math.min(0, playX - curX);

  useImperativeHandle(
    ref,
    () => ({
      notePoint(step) {
        if (!layout || !viewRef.current) return null;
        const r = viewRef.current.getBoundingClientRect();
        const ys = layout.ys[step];
        const y = ys.reduce((a, b) => a + b, 0) / ys.length;
        // the strip is mid-slide right after a hit, so use the target offset for the old step
        return { x: r.left + offset + layout.xs[step] * SCALE, y: r.top + y * SCALE };
      },
    }),
    [layout, offset],
  );

  return (
    <div className="staff" style={{ height: h * SCALE }}>
      <div className="staff-header" ref={headerRef} style={{ width: HEADER_W * SCALE }} />
      <div className="staff-view" ref={viewRef}>
        <div className="staff-strip" style={{ transform: `translateX(${offset}px)` }}>
          <div ref={stripRef} />
          {layout &&
            exercise.steps.map((step, i) =>
              showLabel(i) ? (
                <div
                  key={i}
                  className={`note-label${i === current ? ' cur' : ''}`}
                  style={{ left: layout.xs[i] * SCALE, top: Math.max(...layout.ys[i]) * SCALE + 26 }}
                >
                  {[...step.notes].sort((a, b) => b.midi - a.midi).map((x) => label(x.spelled)).join(' ')}
                </div>
              ) : null,
            )}
        </div>
        <div className="play-line" style={{ left: curX + offset }} />
      </div>
    </div>
  );
});
