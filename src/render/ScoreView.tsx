import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import {
  Accidental, BarlineType, Beam, Dot, Formatter, Renderer, Stave, StaveConnector, StaveNote, StaveTie, Voice,
} from 'vexflow/bravura';
import { diatonicIndex, vexKey } from '../music/spelling';
import { fingerKey, type Finger } from '../notation/fingering.types';
import type { Score, ScoreEvent, StaffName } from '../notation/score';
import { playback } from '../player/playback';
import './score.css';

/**
 * Sheet music for a whole song on a grand staff, as a strip that scrolls under a fixed cursor.
 * Bars are drawn in blocks only when they come near the view, so long songs stay fast.
 */

const BASE_SCALE = 1.12;
const TREBLE_Y = 56;
const BASS_Y = 178;
const HEIGHT = 330;
const BLOCK = 4; // measures per rendered block
const PAD_L = 14;

export type BeatState = 'good' | 'ok' | 'wrong' | 'current';

export interface ScoreHandle {
  /** Screen point of the notes at a beat (for particle effects). */
  pointAt(beat: number): { x: number; y: number } | null;
}

interface Props {
  score: Score;
  /**
   * 'playback' follows the song player smoothly; a number pins the cursor to that beat;
   * a function is read every frame (for exercises with their own clock, like rhythm rounds).
   */
  cursor: 'playback' | number | (() => number);
  /** Colours for the notes at given beats, in the given staves. */
  states: ReadonlyMap<number, BeatState>;
  /** Which staves the states apply to (the hands being practised). */
  colorStaves: StaffName[];
  playLine?: number;
  /** Size multiplier (1 = normal). */
  zoom?: number;
  /** Suggested fingers, keyed by fingerKey(hand, beat, midi). Treble = right hand, bass = left hand. */
  fingers?: ReadonlyMap<string, Finger>;
}

interface MeasureLayout { x: number; w: number }
interface Rendered {
  el: HTMLDivElement;
  /** beat -> svg groups of the notes starting there, per staff */
  notes: Map<number, { staff: StaffName; el: SVGElement }[]>;
  /** note-head centre per beat, in unscaled strip coordinates (taken from the layout, no DOM reads) */
  anchors: { beat: number; x: number }[];
}

const fontsReady = document.fonts.load('30px Bravura').then(() => document.fonts.ready);

function measureWidths(score: Score): MeasureLayout[] {
  let x = 0;
  return score.measures.map((m) => {
    const weight = (evs: ScoreEvent[]) =>
      evs.reduce((a, e) => a + (e.value === '16' ? 22 : e.value === '8' ? 27 : 34) + (e.notes.some((n) => n.shownAcc) ? 10 : 0), 0);
    const w = Math.max(120, 30 + Math.max(weight(m.treble), weight(m.bass)));
    const out = { x, w };
    x += w;
    return out;
  });
}

/** Staff steps outside the five lines for a note in a clef (0 = on the staff). Treble E4–F5, bass G2–A3. */
function ledgerCost(d: number, clef: StaffName): number {
  const [lo, hi] = clef === 'treble' ? [30, 38] : [18, 26];
  return Math.max(0, lo - d, d - hi);
}

/**
 * Clef for the lower staff in each bar: whichever needs fewer ledger lines for the left-hand
 * notes around that bar, so a high left hand isn't buried under ledger lines and a low one
 * isn't hanging below a treble staff. Decided over a few neighbouring bars (like a real
 * arrangement changes clef per passage, not per bar), and never for just one bar.
 */
export function lowerClefs(score: Score): StaffName[] {
  const n = score.measures.length;
  // squared: a note far off the staff is much harder to read than a few just outside it
  const costs = score.measures.map((m) => {
    const ds = m.bass.flatMap((e) => e.notes.map((x) => diatonicIndex(x.spelled)));
    return {
      treble: ds.reduce((a, d) => a + ledgerCost(d, 'treble') ** 2, 0),
      bass: ds.reduce((a, d) => a + ledgerCost(d, 'bass') ** 2, 0),
    };
  });
  const win = (i: number, c: StaffName) => {
    let sum = 0;
    for (let k = i - 1; k <= i + 2; k++) if (k >= 0 && k < n) sum += costs[k][c] * (k === i - 1 || k === i + 2 ? 0.5 : 1);
    return sum;
  };
  const out: StaffName[] = [];
  let cur: StaffName = win(0, 'treble') < win(0, 'bass') * 0.7 ? 'treble' : 'bass';
  for (let i = 0; i < n; i++) {
    const now = win(i, cur);
    const alt = win(i, cur === 'treble' ? 'bass' : 'treble');
    if (alt + 4 < now * 0.7) cur = cur === 'treble' ? 'bass' : 'treble';
    out.push(cur);
  }
  // drop single-bar clef changes
  for (let i = 1; i < n - 1; i++) if (out[i - 1] === out[i + 1] && out[i] !== out[i - 1]) out[i] = out[i - 1];
  return out;
}

function makeNote(ev: ScoreEvent, clef: StaffName, fullBar: boolean): StaveNote {
  const dur = `${ev.value}${ev.dotted ? 'd' : ''}${ev.rest ? 'r' : ''}`;
  const keys = ev.rest ? [clef === 'treble' ? 'b/4' : 'd/3'] : ev.notes.map((n) => vexKey(n.spelled));
  const sn = new StaveNote({ keys, duration: dur, clef, autoStem: true, alignCenter: ev.rest && fullBar });
  if (!ev.rest) ev.notes.forEach((n, i) => n.shownAcc && sn.addModifier(new Accidental(n.shownAcc), i));
  if (ev.dotted) Dot.buildAndAttach([sn], { all: true });
  return sn;
}

/** Draw one block of measures into its own SVG. */
interface FingerInfo { map: ReadonlyMap<string, Finger>; continuations: Set<string> }

/** Notes that are tied over from the previous note don't get a finger number (you don't press them again). */
function tieContinuations(score: Score): Set<string> {
  const out = new Set<string>();
  for (const staff of ['treble', 'bass'] as StaffName[]) {
    const evs = score.measures.flatMap((m) => m[staff]);
    evs.forEach((ev, i) => {
      for (const n of ev.notes) if (n.tieToNext && evs[i + 1]) out.add(`${staff}:${evs[i + 1].beat}:${n.midi}`);
    });
  }
  return out;
}

function renderBlock(host: HTMLDivElement, score: Score, layout: MeasureLayout[], clefs: StaffName[], first: number, last: number, SCALE: number, fing: FingerInfo | null): Rendered {
  const x0 = layout[first].x;
  const width = layout[last].x + layout[last].w - x0 + 2;
  const el = document.createElement('div');
  el.className = 'score-block';
  el.style.left = `${(PAD_L + x0) * SCALE}px`;
  host.appendChild(el);

  const r = new Renderer(el, Renderer.Backends.SVG);
  r.resize(width * SCALE, HEIGHT * SCALE);
  const ctx = r.getContext();
  ctx.scale(SCALE, SCALE);

  const [tsN, tsD] = score.timeSig;
  const beamGroups = Beam.getDefaultBeamGroups(`${tsN}/${tsD}`);
  const notes = new Map<number, { staff: StaffName; el: SVGElement }[]>();
  const anchorAt = new Map<number, number>();
  const ties: { staff: StaffName; from: StaveNote | null; to: StaveNote | null; idx: number[] }[] = [];

  // carry-over ties from the previous block start at the left edge
  const prevLast = first > 0 ? score.measures[first - 1] : null;

  for (let mi = first; mi <= last; mi++) {
    const m = score.measures[mi];
    const { x, w } = layout[mi];
    const sx = x - x0;
    const staves = {
      treble: new Stave(sx, TREBLE_Y, w),
      bass: new Stave(sx, BASS_Y, w),
    };
    // left hand moved up or down: show the new clef at the start of the bar
    if (mi > 0 && clefs[mi] !== clefs[mi - 1]) staves.bass.addClef(clefs[mi], 'small');
    for (const s of Object.values(staves)) {
      s.setBegBarType(BarlineType.NONE);
      s.setEndBarType(mi === score.measures.length - 1 ? BarlineType.END : BarlineType.SINGLE);
      s.setContext(ctx).draw();
    }
    new StaveConnector(staves.treble, staves.bass).setType(mi === score.measures.length - 1 ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
    if ((mi + 1) % 4 === 0 || mi === 0) {
      ctx.save();
      ctx.setFont('Outfit', 10, 'bold');
      ctx.fillText(String(mi + 1), sx + 3, TREBLE_Y - 14);
      ctx.restore();
    }

    const voices: Voice[] = [];
    const built: Record<StaffName, { ev: ScoreEvent; sn: StaveNote }[]> = { treble: [], bass: [] };
    for (const staff of ['treble', 'bass'] as StaffName[]) {
      const evs = m[staff];
      const fullBar = evs.length === 1 && evs[0].rest;
      const sns = evs.map((ev) => {
        const sn = makeNote(ev, staff === 'bass' ? clefs[mi] : 'treble', fullBar);
        built[staff].push({ ev, sn });
        return sn;
      });
      const v = new Voice({ numBeats: tsN, beatValue: tsD }).setMode(Voice.Mode.SOFT);
      v.addTickables(sns);
      voices.push(v);
    }
    const beams = (['treble', 'bass'] as StaffName[]).flatMap((staff) =>
      Beam.generateBeams(built[staff].map((b) => b.sn), { groups: beamGroups }),
    );
    const fmt = new Formatter();
    voices.forEach((v) => fmt.joinVoices([v]));
    fmt.format(voices, staves.treble.getNoteEndX() - staves.treble.getNoteStartX() - 12);
    voices[0].draw(ctx, staves.treble);
    voices[1].draw(ctx, staves.bass);
    beams.forEach((b) => b.setContext(ctx).draw());

    // suggested finger numbers: above for the right hand (treble), below for the left (bass)
    if (fing) {
      for (const staff of ['treble', 'bass'] as StaffName[]) {
        const hand = staff === 'treble' ? 'R' : 'L';
        const stave = staves[staff];
        for (const { ev, sn } of built[staff]) {
          if (ev.rest) continue;
          const nums = ev.notes
            .map((n) => (fing.continuations.has(`${staff}:${ev.beat}:${n.midi}`) ? null : fing.map.get(fingerKey(hand, ev.beat, n.midi))))
            .filter((f): f is Finger => !!f);
          if (!nums.length) continue;
          const x = (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2;
          const ys = sn.getYs();
          const ext = sn.getStemExtents();
          ctx.openGroup(`finger-${hand}`);
          ctx.setFont('Outfit', 9, 'bold');
          if (staff === 'treble') {
            let y = Math.min(...ys, ext.topY, ext.baseY, stave.getYForLine(0)) - 5;
            for (const f of [...nums].reverse()) {
              ctx.fillText(String(f), x - 2.5, y); // lowest pitch nearest the note
              y -= 9;
            }
          } else {
            let y = Math.max(...ys, ext.topY, ext.baseY, stave.getYForLine(4)) + 12;
            for (const f of nums) {
              ctx.fillText(String(f), x - 2.5, y);
              y += 9;
            }
          }
          ctx.closeGroup();
        }
      }
    }

    for (const staff of ['treble', 'bass'] as StaffName[]) {
      const list = built[staff];
      // a tie left open by the previous measure ends on this measure's first note
      const pend = pendingTies.get(staff);
      if (pend) {
        if (pend.mi === mi - 1 && list[0] && !list[0].ev.rest) ties.push({ staff, from: pend.from, to: list[0].sn, idx: pend.idx });
        pendingTies.delete(staff);
      }
      list.forEach(({ ev, sn }, i) => {
        if (ev.rest) return;
        const ax = PAD_L + x0 + (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2;
        const prevX = anchorAt.get(ev.beat);
        if (prevX === undefined || ax < prevX) anchorAt.set(ev.beat, ax);
        const g = sn.getSVGElement();
        if (g) {
          const arr = notes.get(ev.beat) ?? [];
          arr.push({ staff, el: g });
          notes.set(ev.beat, arr);
        }
        // ties to the next event in this staff (possibly in the next measure / block)
        const tiedIdx = ev.notes.map((n, k) => (n.tieToNext ? k : -1)).filter((k) => k >= 0);
        if (!tiedIdx.length) return;
        const nextInBar = list[i + 1]?.sn ?? null;
        if (nextInBar) ties.push({ staff, from: sn, to: nextInBar, idx: tiedIdx });
        else pendingTies.set(staff, { from: sn, idx: tiedIdx, mi });
      });
    }
    // incoming tie from the previous block: draw a half tie at the left edge
    if (mi === first && prevLast) {
      for (const staff of ['treble', 'bass'] as StaffName[]) {
        const lastEv = prevLast[staff].at(-1);
        const firstEv = built[staff][0];
        if (lastEv && !lastEv.rest && firstEv && !firstEv.ev.rest) {
          const idx = lastEv.notes.map((n, k) => (n.tieToNext ? k : -1)).filter((k) => k >= 0);
          if (idx.length) ties.push({ staff, from: null, to: firstEv.sn, idx });
        }
      }
    }
  }
  // ties still open at the end of the block run off the right edge
  for (const [staff, p] of pendingTies) if (p.mi === last) ties.push({ staff, from: p.from, to: null, idx: p.idx });
  pendingTies.clear();

  for (const t of ties) {
    try {
      new StaveTie({ firstNote: t.from, lastNote: t.to, firstIndexes: t.idx, lastIndexes: t.idx }).setContext(ctx).draw();
    } catch {
      /* mismatched chord sizes: skip the tie rather than fail the bar */
    }
  }
  return { el, notes, anchors: [...anchorAt].map(([beat, x]) => ({ beat, x })) };
}

// shared across one renderBlock call (ties spanning measures inside a block)
const pendingTies = new Map<StaffName, { from: StaveNote; idx: number[]; mi: number }>();

function headerWidth(keySig: string) {
  const acc: Record<string, number> = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: 1, Bb: 2, Eb: 3, Ab: 4, Db: 5, Gb: 6, Cb: 7 };
  return 78 + (acc[keySig] ?? 0) * 10 + 26;
}

function drawHeader(el: HTMLDivElement, score: Score, lowerClef: StaffName, SCALE: number) {
  el.replaceChildren();
  const w = headerWidth(score.keySig);
  const r = new Renderer(el, Renderer.Backends.SVG);
  r.resize(w * SCALE, HEIGHT * SCALE);
  const ctx = r.getContext();
  ctx.scale(SCALE, SCALE);
  const ts = `${score.timeSig[0]}/${score.timeSig[1]}`;
  const staves = (['treble', 'bass'] as StaffName[]).map((c) => {
    const s = new Stave(16, c === 'treble' ? TREBLE_Y : BASS_Y, w - 16);
    s.addClef(c === 'bass' ? lowerClef : 'treble').addKeySignature(score.keySig).addTimeSignature(ts);
    s.setEndBarType(BarlineType.NONE);
    s.setContext(ctx).draw();
    return s;
  });
  new StaveConnector(staves[0], staves[1]).setType('brace').setContext(ctx).draw();
  new StaveConnector(staves[0], staves[1]).setType('singleLeft').setContext(ctx).draw();
}

const resolveBeat = (c: Props['cursor']) =>
  typeof c === 'function' ? Math.max(0, c()) : c === 'playback' ? Math.max(0, playback.pos) : c;

export const ScoreView = forwardRef<ScoreHandle, Props>(function ScoreView({ score, cursor, states, colorStaves, playLine = 0.28, zoom = 1, fingers }, ref) {
  const SCALE = BASE_SCALE * zoom;
  const headerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => measureWidths(score), [score]);
  const clefs = useMemo(() => lowerClefs(score), [score]);
  const fing = useMemo<FingerInfo | null>(() => (fingers ? { map: fingers, continuations: tieContinuations(score) } : null), [fingers, score]);
  const headerClef = useRef<StaffName | null>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const viewWidth = useRef(0);
  const blocks = useRef(new Map<number, Rendered>());
  const anchors = useRef<{ beat: number; x: number }[]>([]); // rendered note x's, sorted by beat
  const ready = useRef(false);
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const statesRef = useRef({ states, colorStaves });
  statesRef.current = { states, colorStaves };

  /** x (unscaled, strip coords) of a beat: interpolate between drawn notes, else spread evenly in its bar. */
  const xForBeat = (beat: number): number => {
    const bpb = score.beatsPerBar;
    const mi = Math.max(0, Math.min(score.measures.length - 1, Math.floor(beat / bpb)));
    const ml = layout[mi];
    const a = anchors.current;
    if (a.length) {
      // Include the next downbeat so the strip never jumps at the bar line.
      let lo = 0;
      let hi = a.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (a[mid].beat < beat) lo = mid + 1;
        else hi = mid;
      }
      const after = a[lo];
      const before = a[lo - 1];
      const barStart = mi * bpb;
      const inBar = (p?: { beat: number }) => p && p.beat >= barStart && p.beat < barStart + bpb;
      if (after && after.beat === beat) return after.x;
      const left = inBar(before) ? before! : { beat: barStart, x: PAD_L + ml.x + 8 };
      const end = barStart + bpb;
      const right = after && after.beat <= end ? after
        : { beat: end, x: PAD_L + ml.x + ml.w + (layout[mi + 1] ? 8 : 0) };
      if (right.beat > left.beat) return left.x + ((beat - left.beat) / (right.beat - left.beat)) * (right.x - left.x);
    }
    return PAD_L + ml.x + 8 + ((beat - mi * bpb) / bpb) * ml.w;
  };

  const applyStates = (r: Rendered) => {
    const { states: st, colorStaves: cs } = statesRef.current;
    for (const [beat, list] of r.notes) {
      const s = st.get(beat);
      for (const { staff, el } of list) {
        const on = s && cs.includes(staff) ? s : null;
        el.classList.toggle('st-good', on === 'good');
        el.classList.toggle('st-ok', on === 'ok');
        el.classList.toggle('st-wrong', on === 'wrong');
        el.classList.toggle('st-current', on === 'current');
      }
    }
  };

  const idleQueued = useRef(new Set<number>());

  const rebuildAnchors = () => {
    const list: { beat: number; x: number }[] = [];
    for (const rb of blocks.current.values()) list.push(...rb.anchors);
    list.sort((a, b) => a.beat - b.beat);
    anchors.current = list;
  };

  const renderBlockNow = (b: number) => {
    const strip = stripRef.current;
    if (!strip || blocks.current.has(b)) return;
    const first = b * BLOCK;
    const last = Math.min(score.measures.length - 1, first + BLOCK - 1);
    const rb = renderBlock(strip, score, layout, clefs, first, last, SCALE, fing);
    blocks.current.set(b, rb);
    if (statesRef.current.states.size) applyStates(rb);
    rebuildAnchors();
  };

  /** Draw upcoming blocks while the browser is idle, so scrolling never stalls on drawing. */
  const queueIdle = (b: number) => {
    if (blocks.current.has(b) || idleQueued.current.has(b)) return;
    const queue = idleQueued.current;
    queue.add(b);
    const run = () => {
      if (queue !== idleQueued.current) return;
      queue.delete(b);
      if (ready.current) renderBlockNow(b);
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(run, { timeout: 600 });
    else window.setTimeout(run, 30);
  };

  const ensureBlocks = (beat: number) => {
    const view = viewRef.current;
    const strip = stripRef.current;
    if (!view || !strip || !ready.current) return;
    const cx = xForBeat(beat);
    const left = cx - (viewWidth.current * playLine) / SCALE - 60;
    const right = cx + (viewWidth.current * (1 - playLine)) / SCALE + 60;
    const ahead = right + 1800; // pre-draw this far ahead
    let removed = false;
    for (let b = 0; b * BLOCK < score.measures.length; b++) {
      const first = b * BLOCK;
      const last = Math.min(score.measures.length - 1, first + BLOCK - 1);
      const bx0 = PAD_L + layout[first].x;
      const bx1 = PAD_L + layout[last].x + layout[last].w;
      const visible = bx1 >= left && bx0 <= right;
      const soon = !visible && bx1 >= left - 400 && bx0 <= ahead;
      const have = blocks.current.get(b);
      if (visible && !have) renderBlockNow(b);
      else if (soon && !have) queueIdle(b);
      else if (!visible && !soon && have && (bx1 < left - 3000 || bx0 > ahead + 3000)) {
        have.el.remove();
        blocks.current.delete(b);
        removed = true;
      }
    }
    if (removed) rebuildAnchors();
  };

  const place = (beat: number, animate: boolean) => {
    const view = viewRef.current;
    const strip = stripRef.current;
    if (!view || !strip) return;
    // the pinned clef follows the bar under the cursor
    const mi = Math.max(0, Math.min(score.measures.length - 1, Math.floor(beat / score.beatsPerBar)));
    if (headerRef.current && headerClef.current !== clefs[mi]) {
      headerClef.current = clefs[mi];
      drawHeader(headerRef.current, score, clefs[mi], SCALE);
    }
    // Near the start, don't push the music right (that left a gap after the clef):
    // keep the first bar against the clef and let the cursor line travel to the note instead.
    const cx = xForBeat(beat) * SCALE;
    const offset = Math.min(0, viewWidth.current * playLine - cx);
    const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    strip.style.transition = animate ? `transform 300ms ${ease}` : 'none';
    strip.style.transform = `translateX(${offset}px)`;
    offsetRef.current = offset;
    if (lineRef.current) {
      lineRef.current.style.transition = animate ? `transform 300ms ${ease}` : 'none';
      lineRef.current.style.transform = `translateX(${Math.min(cx, viewWidth.current * playLine)}px)`;
    }
  };

  // (re)build when the score changes
  useLayoutEffect(() => {
    let cancelled = false;
    blocks.current.forEach((b) => b.el.remove());
    blocks.current.clear();
    idleQueued.current = new Set();
    anchors.current = [];
    ready.current = false;
    fontsReady.then(() => {
      if (cancelled || !headerRef.current) return;
      headerClef.current = null; // place() draws the header for the cursor's bar
      anchors.current = [];
      viewWidth.current = viewRef.current?.clientWidth ?? 0;
      ready.current = true;
      const beat = resolveBeat(cursorRef.current);
      // anchors are measured relative to the strip, so measure with it unshifted
      if (stripRef.current) stripRef.current.style.transform = 'none';
      ensureBlocks(beat);
      place(beat, false);
    });
    return () => {
      cancelled = true;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score, SCALE, fing]);

  // practice cursor: slide to the beat
  useEffect(() => {
    if (typeof cursor !== 'number' || !ready.current) return;
    ensureBlocks(cursor);
    place(cursor, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  // Use the playback tick directly, including seeks while paused.
  useLayoutEffect(() => {
    if (cursor !== 'playback') return;
    let lastCheck = -Infinity;
    const follow = (pos: number) => {
      if (!ready.current) return;
      const beat = Math.max(0, pos);
      if (Math.abs(beat - lastCheck) >= 0.5) {
        lastCheck = beat;
        ensureBlocks(beat);
      }
      place(beat, false);
    };
    follow(playback.pos);
    return playback.subscribePosition(follow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, score, SCALE, fing, playLine]);

  // a clock function: follow it every frame
  useLayoutEffect(() => {
    if (typeof cursor !== 'function') return;
    let raf = 0;
    let lastCheck = -Infinity;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!ready.current) return;
      const beat = Math.max(0, cursor());
      if (Math.abs(beat - lastCheck) >= 0.5) {
        lastCheck = beat;
        ensureBlocks(beat);
      }
      place(beat, false);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, score, SCALE, fing, playLine]);

  // note colours
  useEffect(() => {
    blocks.current.forEach(applyStates);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states, colorStaves]);

  // keep the cursor right when the window resizes
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      viewWidth.current = entry.contentRect.width;
      if (!ready.current) return;
      const beat = resolveBeat(cursorRef.current);
      ensureBlocks(beat);
      place(beat, false);
    });
    if (viewRef.current) ro.observe(viewRef.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score, SCALE, fing, playLine]);

  useImperativeHandle(ref, () => ({
    pointAt(beat) {
      const view = viewRef.current;
      if (!view) return null;
      const r = view.getBoundingClientRect();
      for (const rb of blocks.current.values()) {
        const els = rb.notes.get(beat);
        if (els?.length) {
          const b = els[0].el.getBoundingClientRect();
          return { x: r.left + xForBeat(beat) * SCALE + offsetRef.current, y: b.top + b.height / 2 };
        }
      }
      return null;
    },
  }));

  return (
    <div className="score" style={{ height: HEIGHT * SCALE }}>
      <div className="score-header" ref={headerRef} style={{ width: headerWidth(score.keySig) * SCALE }} />
      <div className="score-view" ref={viewRef}>
        <div className="score-strip" ref={stripRef} />
        <div className="play-line" ref={lineRef} style={{ left: 0 }} />
      </div>
    </div>
  );
});
