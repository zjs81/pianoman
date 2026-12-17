import { useEffect, useRef } from 'react';
import { isBlack, pitchClassName } from '../music/pitch';
import { keyRect } from '../render/PianoKeyboard';
import { getSettings, subscribeSettings } from '../state/settings';
import { firstNoteAt, playback } from './playback';

/**
 * Falling-notes view: each note is a glowing bar that drops onto its key
 * and is "eaten" by the keyboard while it sounds.
 * Right hand = cyan, left hand = pink.
 */

const COLORS = {
  R: { body: '#3cc8ff', dark: '#1f8fc4', glow: 'rgba(60, 200, 255, 0.9)' },
  L: { body: '#ff5ab4', dark: '#c4337f', glow: 'rgba(255, 90, 180, 0.9)' },
};

interface KeyBox { x: number; w: number }

export function Waterfall({ pxPerBeat }: { pxPerBeat: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const redraw = useRef<() => void>(() => {});
  const ppbRef = useRef(pxPerBeat);
  useEffect(() => {
    ppbRef.current = pxPerBeat;
    redraw.current();
  }, [pxPerBeat]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let keys = new Map<number, KeyBox>();
    let keyTop = 0;
    let topLimit = 0;
    let raf = 0;

    // Coalesce changes and only run continuously during playback.
    function schedule() {
      if (!raf) raf = requestAnimationFrame(draw);
    }

    const measure = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      topLimit = document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0;
      keys = new Map();
      for (let n = 21; n <= 108; n++) {
        const r = keyRect(n);
        if (r) {
          keys.set(n, { x: r.left, w: r.width });
          keyTop = r.top;
        }
      }
      schedule();
    };
    measure();
    window.addEventListener('resize', measure);
    // the keyboard may still be laying out on the first frame
    const remeasure = window.setTimeout(measure, 300);

    function draw() {
      raf = 0;
      if (playback.getState().playing) schedule();
      const W = window.innerWidth;
      ctx.clearRect(0, 0, W, window.innerHeight);
      const { song, hands } = playback.getState();
      if (!song || keyTop <= 0) return;
      const pos = playback.pos;
      const ppb = ppbRef.current;
      const visibleBeats = (keyTop - topLimit) / ppb + 1;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, topLimit, W, keyTop - topLimit);
      ctx.clip();
      const labels = getSettings().labels !== 'off';

      // octave lanes at each C
      ctx.fillStyle = 'rgba(140, 150, 255, 0.07)';
      for (const [n, k] of keys) if (n % 12 === 0) ctx.fillRect(k.x - 0.5, 0, 1, keyTop);

      // bar lines with bar numbers
      const bpb = song.beatsPerBar;
      const firstBar = Math.max(0, Math.floor(pos / bpb));
      ctx.font = '600 12px Outfit, sans-serif';
      for (let b = firstBar; b * bpb < pos + visibleBeats; b++) {
        const y = keyTop - (b * bpb - pos) * ppb;
        if (y < topLimit || y > keyTop) continue;
        ctx.fillStyle = 'rgba(200, 205, 255, 0.12)';
        ctx.fillRect(0, y, W, 1);
        ctx.fillStyle = 'rgba(200, 205, 255, 0.35)';
        ctx.fillText(String(b + 1), 8, y - 4);
      }

      // notes: anything that started in the last 16 beats may still be sounding
      const notes = song.notes;
      const start = firstNoteAt(notes, pos - 16);
      for (let i = start; i < notes.length; i++) {
        const n = notes[i];
        if (n.time > pos + visibleBeats) break;
        if (n.time + n.dur < pos) continue;
        const k = keys.get(n.midi);
        if (!k) continue;
        const yBottom = Math.min(keyTop, keyTop - (n.time - pos) * ppb);
        const yTop = keyTop - (n.time + n.dur - pos) * ppb;
        const h = yBottom - yTop - 1;
        if (h <= 0) continue;
        const black = isBlack(n.midi);
        const pad = black ? 1 : 2;
        const x = k.x + pad;
        const w = k.w - pad * 2;
        const c = COLORS[n.hand];
        const on = hands[n.hand];
        const sounding = n.time <= pos;

        ctx.save();
        ctx.globalAlpha = on ? 1 : 0.22;
        if (sounding && on) {
          ctx.shadowColor = c.glow;
          ctx.shadowBlur = 22;
        }
        const g = ctx.createLinearGradient(0, yTop, 0, yBottom);
        g.addColorStop(0, black ? c.dark : c.body);
        g.addColorStop(1, sounding ? '#ffffff' : c.body);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(x, yTop, w, h, Math.min(6, w / 3));
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (labels && h > 20 && w > 12) {
          ctx.fillStyle = 'rgba(10, 12, 30, 0.85)';
          ctx.font = `700 ${Math.min(13, w * 0.55)}px Outfit, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(pitchClassName(n.midi), x + w / 2, yBottom - 6);
          ctx.textAlign = 'start';
        }
        ctx.restore();
      }

      // glow line where notes land
      const lg = ctx.createLinearGradient(0, keyTop - 26, 0, keyTop);
      lg.addColorStop(0, 'rgba(124, 107, 255, 0)');
      lg.addColorStop(1, 'rgba(124, 107, 255, 0.28)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, keyTop - 26, W, 26);
      ctx.restore();
    }
    redraw.current = schedule;
    const unsubscribe = playback.subscribe(schedule);
    const unsubscribeSettings = subscribeSettings(schedule);

    return () => {
      unsubscribe();
      unsubscribeSettings();
      cancelAnimationFrame(raf);
      clearTimeout(remeasure);
      window.removeEventListener('resize', measure);
    };
  }, []);

  return <canvas ref={canvasRef} className="waterfall" />;
}
