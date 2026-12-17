import { useEffect, useRef } from 'react';
import { Formatter, GhostNote, Renderer, Stave, StaveConnector, StaveNote, Voice, type Note } from 'vexflow/bravura';
import type { StaffLandmark } from '../music/levelGuides';
import { parse, vexKey } from '../music/spelling';

/**
 * A small grand staff with landmark notes and captions underneath,
 * linking where a note sits on the staff to which key it is.
 */

const TREBLE_Y = 34;
const BASS_Y = 128;
const COL = 92; // width per note
const HEAD = 70; // clefs
const SCALE = 1.1;

const fontsReady = document.fonts.load('30px Bravura').then(() => document.fonts.ready);

export function StaffLandmarks({ notes }: { notes: StaffLandmark[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fontsReady.then(() => {
      const el = ref.current;
      if (cancelled || !el) return;
      el.replaceChildren();
      const width = HEAD + notes.length * COL + 10;
      const height = BASS_Y + 175;
      const r = new Renderer(el, Renderer.Backends.SVG);
      r.resize(width * SCALE, height * SCALE);
      const ctx = r.getContext();
      ctx.scale(SCALE, SCALE);

      const treble = new Stave(10, TREBLE_Y, width - 20).addClef('treble');
      const bass = new Stave(10, BASS_Y, width - 20).addClef('bass');
      treble.setContext(ctx).draw();
      bass.setContext(ctx).draw();
      new StaveConnector(treble, bass).setType('brace').setContext(ctx).draw();
      new StaveConnector(treble, bass).setType('singleLeft').setContext(ctx).draw();
      new StaveConnector(treble, bass).setType('singleRight').setContext(ctx).draw();

      const tv: Note[] = [];
      const bv: Note[] = [];
      const real: StaveNote[] = [];
      for (const n of notes) {
        const sn = new StaveNote({ keys: [vexKey(parse(n.note))], duration: 'w', clef: n.staff });
        real.push(sn);
        (n.staff === 'treble' ? tv : bv).push(sn);
        (n.staff === 'treble' ? bv : tv).push(new GhostNote({ duration: 'w' }));
      }
      const v1 = new Voice({ numBeats: notes.length * 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables(tv);
      const v2 = new Voice({ numBeats: notes.length * 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables(bv);
      new Formatter().joinVoices([v1]).joinVoices([v2]).format([v1, v2], treble.getNoteEndX() - treble.getNoteStartX() - 20);
      v1.draw(ctx, treble);
      v2.draw(ctx, bass);

      // captions under the grand staff, and a guide line from each note down to its caption
      notes.forEach((n, i) => {
        const sn = real[i];
        const x = (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2;
        const y = Math.max(...sn.getYs());
        const capY = BASS_Y + 145;
        ctx.save();
        ctx.setStrokeStyle('rgba(124,107,255,0.45)');
        ctx.setLineWidth(1);
        ctx.beginPath();
        ctx.moveTo(x, y + 10);
        ctx.lineTo(x, capY - 14);
        ctx.stroke();
        ctx.restore();
        ctx.openGroup('lm-label');
        ctx.setFont('Outfit', 11, 'bold');
        const w1 = ctx.measureText(n.label).width;
        ctx.fillText(n.label, x - w1 / 2, capY);
        ctx.closeGroup();
        if (n.sub) {
          ctx.openGroup('lm-sub');
          ctx.setFont('Outfit', 9, 'normal');
          const w2 = ctx.measureText(n.sub).width;
          ctx.fillText(n.sub, x - w2 / 2, capY + 13);
          ctx.closeGroup();
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [notes]);

  return <div className="staff-landmarks" ref={ref} />;
}
