import { useEffect, useRef, useState } from 'react';
import { Metronome } from '../audio/metronome';
import { TOUCH_TASKS, analyzeTouch, type TouchResult, type TouchTask } from '../engine/touch';
import { noteName } from '../music/pitch';
import { setActivity } from '../state/activity';
import { setHints } from '../state/keyMarks';
import { logActivity } from '../state/practiceLog';
import { useSettings } from '../state/settings';
import { playNotes, useNoteCapture, type Captured } from './capture';
import { HearYourself, modelEvents, useAutoTake } from './HearYourself';
import { CoordLesson } from './Coordination';
import { C_POSITIONS } from '../music/coordination';
import { clearPendingCoord, takePendingCoord, type PendingCoord } from '../state/coordLesson';
import { consumeNav, useNav } from '../state/nav';
import './touch.css';

/**
 * Touch: loud and soft, getting louder, melody over accompaniment, smooth vs. detached.
 * Your keyboard reports how hard you press and how long you hold each key, so these can be measured.
 * Listen to yourself too: the numbers can't hear your tone.
 */

type Phase = 'idle' | 'countin' | 'play' | 'result';

/** How the model is played, so you hear what to aim for. */
function modelVelocity(task: TouchTask, i: number): number {
  const n = task.notes[i];
  const k = task.notes.length > 1 ? i / (task.notes.length - 1) : 0;
  if (n.target === 'soft') return 0.3;
  if (n.target === 'loud') return 0.9;
  if (task.kind === 'crescendo') return 0.25 + 0.65 * k;
  if (task.kind === 'diminuendo') return 0.9 - 0.65 * k;
  if (task.kind === 'phrase') return 0.35 + 0.5 * (1 - Math.abs(k - 0.5) * 2);
  if (task.kind === 'balance') return n.hand === 'R' ? 0.8 : 0.4;
  return 0.65;
}

/** One bar per note: height = how hard, width = how long held (relative to the time to the next note). */
function TouchChart({ task, played, result }: { task: TouchTask; played: Captured[]; result: TouchResult }) {
  const W = 640;
  const H = 150;
  const pad = 24;
  const slot = (W - pad * 2) / Math.max(1, result.perNote.length);
  const showHold = task.kind === 'legato' || task.kind === 'staccato';
  return (
    <svg viewBox={`0 0 ${W} ${H + 30}`} className="touch-chart" role="img" aria-label="How hard you played each note">
      {[0.45, 0.62].map((v) => (
        <g key={v}>
          <line x1={pad} x2={W - pad} y1={H - v * H + 10} y2={H - v * H + 10} className="grid" />
          <text x={W - pad} y={H - v * H + 6} className="axis" textAnchor="end">{v === 0.45 ? 'soft ≤ 45%' : 'loud ≥ 62%'}</text>
        </g>
      ))}
      {result.perNote.map((n, i) => {
        const v = n.velocity ?? 0;
        const h = Math.max(2, v * H);
        const x = pad + i * slot + slot * 0.15;
        const w = showHold && n.heldRatio !== undefined ? Math.max(4, slot * 0.7 * Math.min(1.2, n.heldRatio)) : slot * 0.7;
        return (
          <g key={i}>
            <rect x={x} y={H - h + 10} width={w} height={h} rx={4} fill={n.ok ? '#338ced' : '#e76624'} opacity={n.velocity === null ? 0.25 : 1} />
            <text x={x + slot * 0.35} y={H + 26} className="axis" textAnchor="middle">{noteName(n.midi).replace(/\d+$/, '')}</text>
            {n.velocity !== null && <text x={x + slot * 0.35} y={H - h + 4} className="axis val" textAnchor="middle">{Math.round(v * 100)}</text>}
          </g>
        );
      })}
      <line x1={pad} x2={W - pad} y1={H + 10} y2={H + 10} className="baseline" />
      {played.length === 0 && <text x={W / 2} y={H / 2} className="axis" textAnchor="middle">no notes played</text>}
    </svg>
  );
}

function TaskRound({ task, onBack }: { task: TouchTask; onBack: () => void }) {
  const settings = useSettings();
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<TouchResult | null>(null);
  const [playedSnap, setPlayedSnap] = useState<Captured[]>([]);
  const t0 = useRef(0);
  const metro = useRef<Metronome | null>(null);
  const stopModel = useRef<(() => void) | null>(null);
  const msPerBeat = 60000 / task.bpm;
  const total = Math.max(...task.notes.map((n) => n.time + n.dur));
  const capture = useNoteCapture(phase === 'countin' || phase === 'play');
  const auto = useAutoTake();

  useEffect(() => {
    setHints([...new Set(task.notes.map((n) => n.midi))]);
    return () => { setHints([]); metro.current?.stop(); stopModel.current?.(); };
  }, [task]);

  const hearModel = () => {
    stopModel.current?.();
    stopModel.current = playNotes(
      task.notes.map((n, i) => ({ ...n, dur: task.kind === 'staccato' ? Math.min(n.dur, 0.35) : n.dur, velocity: modelVelocity(task, i) })),
      msPerBeat,
    );
  };

  const start = () => {
    stopModel.current?.();
    capture.reset();
    setResult(null);
    const bpb = 4;
    t0.current = performance.now() + 400 + bpb * msPerBeat;
    metro.current?.stop();
    metro.current = new Metronome(t0.current, msPerBeat, bpb, 1, settings.metronome ? total : 0, -bpb).start();
    setPhase('countin');
    window.setTimeout(() => setPhase('play'), t0.current - performance.now());
    window.setTimeout(finish, t0.current - performance.now() + (total + 1.5) * msPerBeat);
  };

  function finish() {
    metro.current?.stop();
    const played = capture.notes.current.map((n) => ({ ...n }));
    const r = analyzeTouch(task, played, t0.current, msPerBeat);
    setPlayedSnap(played);
    auto.save(`Touch · ${task.title}`, played);
    setResult(r);
    setPhase('result');
    logActivity({ kind: 'touch', ref: task.id, accuracy: r.score, notes: task.notes.length });
  }

  return (
    <div className="round touch">
      <div className="hud">
        <button className="ghost-btn" onClick={onBack}>← Touch</button>
        <div className="hud-title"><span className="hud-num">Touch</span> {task.title}</div>
      </div>
      <div className="touch-card">
        <p className="touch-blurb">{task.blurb}</p>
        <p className="touch-how">💡 {task.howTo}</p>
        <div className="touch-notes">
          {task.notes.map((n, i) => (
            <span key={i} className={`chip ${n.target ?? ''} ${n.hand}`}>
              {noteName(n.midi).replace(/\d+$/, '')}
              {n.target && <small>{n.target === 'soft' ? ' p' : ' f'}</small>}
            </span>
          ))}
        </div>
        {(phase === 'countin' || phase === 'play') && <p className="touch-go">{phase === 'countin' ? 'Count-in…' : 'Play now: focus on how it sounds'}</p>}
        {phase === 'result' && result && (
          <>
            <div className={`touch-verdict ${result.passed ? 'ok' : 'bad'}`}>{result.passed ? 'Nicely done!' : 'Keep working on it'} · {Math.round(result.score * 100)}%</div>
            {result.feedback.map((f, i) => <p key={i} className="touch-fb">{f}</p>)}
            <TouchChart task={task} played={playedSnap} result={result} />
          </>
        )}
        <div className="res-actions">
          {phase === 'result' && (
            <HearYourself
              take={auto.take}
              model={modelEvents(task.notes.map((n, i) => ({ ...n, dur: task.kind === 'staccato' ? Math.min(n.dur, 0.35) : n.dur, velocity: modelVelocity(task, i) })), msPerBeat)}
            />
          )}
          <button className="ghost-btn" onClick={hearModel}>▶ Hear the model</button>
          <button className="primary-btn" onClick={start} disabled={phase === 'countin' || phase === 'play'}>{phase === 'result' ? 'Try again' : 'Start (1 bar count-in)'}</button>
        </div>
        <p className="touch-note">The app measures how hard and how long you press. Your ears judge the tone: record yourself (● Rec at the top) and listen back.</p>
      </div>
    </div>
  );
}

export function Touch() {
  const [id, setId] = useState<string | null>(null);
  const [coord, setCoord] = useState<PendingCoord | null>(null);
  const nav = useNav();
  useEffect(() => setActivity('touch'), []);
  useEffect(() => {
    if (nav?.tab === 'touch' && nav.coord) {
      setCoord(takePendingCoord() ?? { input: C_POSITIONS });
      consumeNav(nav.id);
    }
  }, [nav]);
  useEffect(() => setActivity(coord ? 'coord' : 'touch'), [coord]);
  if (coord) return <CoordLesson input={coord.input} back={coord.back} onExit={() => { clearPendingCoord(); setCoord(null); }} />;
  const task = TOUCH_TASKS.find((t) => t.id === id);
  if (task) return <TaskRound key={task.id} task={task} onBack={() => setId(null)} />;
  return (
    <div className="levels">
      <h1>Touch</h1>
      <p className="sub">
        Music isn't just the right notes: it's loud and soft, smooth and detached, and a melody you can hear over its accompaniment. Your
        keyboard senses how hard you press, so the app can show you. (If every note shows the same loudness, turn on your keyboard's touch
        response.)
      </p>
      <div className="level-grid">
        <button className="level-card coord-card-btn" onClick={() => { clearPendingCoord(); setCoord({ input: C_POSITIONS }); }}>
          <div className="lc-top">
            <span className="lc-num">✋</span>
            <span className="lc-tag">both hands · 5 steps</span>
          </div>
          <div className="lc-title">Hand independence</div>
          <div className="lc-blurb">For when your hands copy each other: mirror motion, then same direction with different fingers, then one hand still.</div>
        </button>
        {TOUCH_TASKS.map((t, i) => (
          <button key={t.id} className="level-card" onClick={() => setId(t.id)}>
            <div className="lc-top">
              <span className="lc-num">{i + 1}</span>
              <span className="lc-tag">{t.kind.replace('-', ' ')}</span>
            </div>
            <div className="lc-title">{t.title}</div>
            <div className="lc-blurb">{t.blurb}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
