import { useEffect, useMemo, useRef, useState } from 'react';
import { WaitJudge } from '../engine/judge';
import { classifyMirror, describeSlip, type Position } from '../engine/mirror';
import { activeFx, hslToHex } from '../fx/fxStage';
import { noteBus } from '../midi/noteBus';
import { buildCoordLesson, coordSteps, type CoordInput } from '../music/coordination';
import { describeMiss, noteName } from '../music/pitch';
import { songToScore } from '../notation/convert';
import type { Finger } from '../notation/fingering.types';
import { ScoreView, type BeatState, type ScoreHandle } from '../render/ScoreView';
import { clearKeyOverlay, flashKey, setHints, setKeyOverlay } from '../state/keyMarks';
import { navigate } from '../state/nav';
import { logActivity } from '../state/practiceLog';
import { useSettings } from '../state/settings';
import type { Hand } from '../songs/types';
import './coordination.css';

/**
 * The hand-independence lesson: five short drills, each passed with 2 clean runs in a row
 * (no wrong notes, held notes kept down). The music waits for you.
 */

const CLEAN_NEEDED = 2;

const zoneOf = (hand: Hand, p: Position) => ({ hand, low: Math.min(p.thumb, p.pinky), high: Math.max(p.thumb, p.pinky), thumb: p.thumb });

export function CoordLesson({ input, back, onExit }: { input: CoordInput; back?: { songId: string; from: number; to: number }; onExit: () => void }) {
  const settings = useSettings();
  const lesson = useMemo(() => buildCoordLesson(input), [input]);
  const [idx, setIdx] = useState(0);
  const step = lesson[idx];
  const score = useMemo(() => songToScore(step.song), [step]);
  const stepsList = useMemo(() => coordSteps(step), [step]);
  const fingers = useMemo(() => {
    const m = new Map<string, Finger>();
    step.fingers.forEach((f, k) => m.set(k, f as Finger));
    return m;
  }, [step]);
  const judge = useRef<WaitJudge | null>(null);
  const [pos, setPos] = useState(0);
  const [states, setStates] = useState<Map<number, BeatState>>(new Map());
  const [msg, setMsg] = useState<{ text: string; kind: 'good' | 'bad' | 'mirror'; id: number } | null>(null);
  const [clean, setClean] = useState(0);
  const [runs, setRuns] = useState(0);
  const [stepDone, setStepDone] = useState(false);
  const [finished, setFinished] = useState(false);
  const runFlawless = useRef(true);
  const slips = useRef(0);
  const scoreRef = useRef<ScoreHandle>(null);
  const prevByHand = useRef<Partial<Record<Hand, number>>>({});

  const restart = () => {
    judge.current = new WaitJudge(stepsList.map((s) => s.notes), performance.now(), 3000);
    setPos(0);
    setStates(new Map());
    runFlawless.current = true;
    prevByHand.current = {};
  };
  useEffect(() => {
    restart();
    setClean(0);
    setRuns(0);
    setStepDone(false);
    setMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepsList]);

  // glowing keys + finger badges + both hand bands
  useEffect(() => {
    const st = stepsList[pos];
    if (!st || stepDone) {
      setHints([]);
      setKeyOverlay({ fingers: new Map(), zones: [zoneOf('L', input.L), zoneOf('R', input.R)] });
      return;
    }
    const kinds = new Map(st.notes.map((n) => [n, st.hands.get(n) === 'L' ? ('hintL' as const) : ('hintR' as const)]));
    setHints(st.notes, kinds);
    const f = new Map<number, { finger: number; hand: Hand }>();
    for (const n of st.notes) {
      const hand = st.hands.get(n) ?? 'R';
      const fin = step.fingers.get(`${hand}:${st.beat}:${n}`);
      if (fin) f.set(n, { finger: fin, hand });
    }
    setKeyOverlay({ fingers: f, zones: [zoneOf('L', input.L), zoneOf('R', input.R)] });
  }, [pos, stepsList, step, input, stepDone]);
  useEffect(() => () => { setHints([]); clearKeyOverlay(); }, []);

  useEffect(() => {
    return noteBus.subscribe((e) => {
      if (e.type !== 'on' || e.source === 'playback') return;
      const j = judge.current;
      if (!j || j.done || stepDone) return;
      const i = j.index;
      const st = stepsList[i];
      const out = j.noteOn(e.note, e.time, noteBus.isHeld);
      if (out.kind === 'partial') flashKey(e.note, 'good');
      else if (out.kind === 'miss') {
        runFlawless.current = false;
        flashKey(e.note, 'bad', 450);
        setStates((m) => new Map(m).set(st.beat, 'wrong'));
        const slip = classifyMirror({
          played: e.note,
          expected: st.notes.map((n) => {
            const hand = st.hands.get(n) ?? 'R';
            return { hand, midi: n, finger: step.fingers.get(`${hand}:${st.beat}:${n}`) ?? null };
          }),
          positions: { R: input.R, L: input.L },
          previous: prevByHand.current,
        });
        if (slip) slips.current++;
        setMsg({ text: slip ? describeSlip(slip, noteName) : describeMiss(out.played, out.expected, score.keySig), kind: slip ? 'mirror' : 'bad', id: performance.now() });
      } else if (out.kind === 'hit') {
        // held notes must still be down while the other hand moves
        const broken = step.holds.find((h) => st.beat > h.from && st.beat < h.to && !noteBus.isHeld(h.midi));
        if (broken) {
          runFlawless.current = false;
          setMsg({ text: `Keep holding the ${broken.hand === 'L' ? 'left' : 'right'}-hand ${noteName(broken.midi)} until the next bar.`, kind: 'bad', id: performance.now() });
        }
        const firstTry = out.result.firstTry && !broken;
        setStates((m) => new Map(m).set(st.beat, firstTry ? 'good' : 'ok'));
        for (const n of st.notes) {
          flashKey(n, 'good');
          prevByHand.current[st.hands.get(n) ?? 'R'] = n;
        }
        const pt = scoreRef.current?.pointAt(st.beat);
        if (pt) activeFx?.burst(pt.x, pt.y, firstTry ? hslToHex(145, 95, 60) : hslToHex(42, 95, 60), 0.4);
        if (out.done) {
          const ok = runFlawless.current;
          const c = ok ? clean + 1 : 0;
          setRuns((r) => r + 1);
          setClean(c);
          logActivity({ kind: 'coord', ref: step.id, accuracy: j.results.filter((r) => r.firstTry).length / Math.max(1, j.results.length), notes: j.results.length });
          if (c >= CLEAN_NEEDED) {
            setStepDone(true);
            activeFx?.confetti(0.5);
            setMsg({ text: `${step.title}: done! ${CLEAN_NEEDED} clean runs in a row.`, kind: 'good', id: performance.now() });
          } else {
            setMsg({
              text: ok ? `Clean! ${CLEAN_NEEDED - c} more clean run${CLEAN_NEEDED - c > 1 ? 's' : ''} to pass.` : 'Again: aim for no slips this time. Slower is fine.',
              kind: ok ? 'good' : 'bad',
              id: performance.now(),
            });
            window.setTimeout(restart, 900);
          }
        } else setPos(j.index);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepsList, step, clean, stepDone, input, score.keySig]);

  const curBeat = stepsList[pos]?.beat;
  const shown = useMemo(() => {
    if (curBeat === undefined || stepDone) return states;
    const m = new Map(states);
    if (!m.has(curBeat) || m.get(curBeat) === 'wrong') m.set(curBeat, m.get(curBeat) === 'wrong' ? 'wrong' : 'current');
    return m;
  }, [states, curBeat, stepDone]);

  const next = () => {
    if (idx + 1 >= lesson.length) {
      setFinished(true);
      activeFx?.confetti(1);
      return;
    }
    setIdx(idx + 1);
  };

  if (finished)
    return (
      <div className="round coord">
        <div className="coord-card done">
          <h2>Hand independence: lesson complete 🎉</h2>
          <p>
            You practised keeping your hands apart: same direction with different fingers, unmatched pairs, and one hand still. {slips.current === 0 ? 'No mirror slips at all!' : `Mirror slips along the way: ${slips.current}. That's normal: it fades with practice.`}
          </p>
          <p className="sub">Do this as a 3-minute warm-up for the next few days; your daily plan will suggest it. Short and often works better than long.</p>
          <div className="res-actions">
            {back && (
              <button className="primary-btn" onClick={() => navigate({ tab: 'songs', songId: back.songId, songView: 'sheet', songBars: [back.from, back.to] })}>
                Back to your song (bars {back.from}–{back.to}) →
              </button>
            )}
            <button className="ghost-btn" onClick={() => { setFinished(false); setIdx(0); }}>Do it again</button>
            <button className="ghost-btn" onClick={onExit}>Done</button>
          </div>
        </div>
      </div>
    );

  return (
    <div className="round coord">
      <div className="hud">
        <button className="ghost-btn" onClick={onExit}>← Back</button>
        <div className="hud-title">
          <span className="hud-num">Hand independence {idx + 1}/{lesson.length}</span> {step.title}
        </div>
        <div className="hud-stats coord-steps">
          {lesson.map((s, i) => (
            <span key={s.id} className={`cs ${i < idx ? 'passed' : i === idx ? 'cur' : ''}`} title={s.title} />
          ))}
        </div>
      </div>
      <div className="coord-why">
        <p>{step.why}</p>
        <p className="tip">💡 {step.tip}</p>
      </div>
      <div className="staff-card">
        <ScoreView ref={scoreRef} score={score} cursor={stepDone ? 0 : (curBeat ?? 0)} states={shown} colorStaves={['treble', 'bass']} zoom={settings.sheetZoom} fingers={fingers} />
      </div>
      <div className="feedback">
        {msg ? <div key={msg.id} className={`fb ${msg.kind === 'mirror' ? 'bad mirror' : msg.kind}`}>{msg.text}</div> : (
          <div className="fb idle">Both hands: play every glowing key together. Finger numbers: cyan = right hand, pink = left hand.</div>
        )}
      </div>
      <div className="coord-foot">
        <span className="clean-count">
          Clean runs: {[...Array(CLEAN_NEEDED)].map((_, i) => <span key={i} className={i < clean ? 'on' : ''}>●</span>)} · {runs} run{runs === 1 ? '' : 's'}
        </span>
        {stepDone ? (
          <button className="primary-btn" onClick={next}>{idx + 1 >= lesson.length ? 'Finish ✓' : `Next: ${lesson[idx + 1].title} →`}</button>
        ) : (
          <button className="ghost-btn" onClick={() => { setMsg(null); restart(); }}>↻ Start over</button>
        )}
        {!stepDone && idx + 1 < lesson.length && <button className="link-btn" onClick={next}>Skip this step</button>}
      </div>
    </div>
  );
}
