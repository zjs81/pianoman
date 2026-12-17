import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WaitJudge, multiplier, summarize, type StepResult, type Summary } from '../engine/judge';
import { setNoteGate } from '../audio/gate';
import { activeFx, hslToHex } from '../fx/fxStage';
import { noteBus } from '../midi/noteBus';
import { generate, type Exercise } from '../music/generator';
import { LEVEL_GUIDES, POSTURE } from '../music/levelGuides';
import { parse, toMidi } from '../music/spelling';
import { HandDiagram, HandPosture } from '../render/HandDiagram';
import { StaffLandmarks } from '../render/StaffLandmarks';
import { TRACKS, levelById, levelsIn, nextInTrack, type Level } from '../music/levels';
import { describeMiss, noteName } from '../music/pitch';
import { StaffStrip, type StaffHandle, type StepState } from '../render/StaffStrip';
import { clearKeyOverlay, clearMarks, flashKey, setHints, setKeyOverlay } from '../state/keyMarks';
import { getProgress, isUnlocked, markIntroSeen, noteWeight, recordRound, useProgress, type RoundRecord } from '../state/progress';
import { useSettings } from '../state/settings';
import { setActivity } from '../state/activity';
import { consumeNav, useNav } from '../state/nav';
import { isMastered, logActivity, recordAttempt, useLog } from '../state/practiceLog';
import './sightreading.css';

const CLEF_TAG: Record<Level['clef'], string> = { treble: 'Treble', bass: 'Bass', grand: 'Grand staff' };
const PRAISE = ['Nice!', 'Great!', 'Yes!', 'Sweet!', 'Perfect!', 'Clean!', 'Smooth!'];

function Stars({ n, size = 18, animate = false }: { n: number; size?: number; animate?: boolean }) {
  return (
    <span className={`stars${animate ? ' anim' : ''}`} style={{ fontSize: size }}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= n ? 'on' : ''} style={{ animationDelay: `${0.25 + i * 0.28}s` }}>
          ★
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------- level select

function LevelSelect({ onPlay }: { onPlay: (id: number) => void }) {
  const p = useProgress();
  return (
    <div className="levels">
      <h1>Sight Reading</h1>
      {TRACKS.map((t) => (
        <section key={t.id} className="track">
          <h2>{t.title}</h2>
          <p className="sub">{t.blurb} Get 2★ to unlock the next level.</p>
          <div className="level-grid">
            {levelsIn(t.id).map((l, i) => {
              const rec = p.levels[l.id];
              const open = isUnlocked(p, l.id);
              return (
                <button key={l.id} className={`level-card${open ? '' : ' locked'}${rec?.stars ? ' played' : ''}`} disabled={!open} onClick={() => onPlay(l.id)}>
                  <div className="lc-top">
                    <span className="lc-num">{i + 1}</span>
                    <span className="lc-tag">{CLEF_TAG[l.clef]}</span>
                  </div>
                  <div className="lc-title">{l.title}</div>
                  <div className="lc-blurb">{l.blurb}</div>
                  <div className="lc-foot">
                    {open ? <Stars n={rec?.stars ?? 0} /> : <span className="lock">🔒 Locked</span>}
                    {rec?.bestScore ? <span className="lc-best">Best {rec.bestScore.toLocaleString()}</span> : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- how to play

function IntroCard({ level, onDemo, onSkip }: { level: Level; onDemo: () => void; onSkip: () => void }) {
  const g = LEVEL_GUIDES[level.id];
  // Keep the keyboard fixed while the hand changes position.
  const positions = g.diagrams.flatMap((d) => d.fingers ?? []);
  const range = g.shift ? positions.map((f) => toMidi(parse(f.note))) : undefined;
  const hands = new Set(positions.map((f) => f.hand));
  return (
    <div className="intro-card">
      <div className="intro-head">
        <span className="intro-kicker">How to play · {g.hands}</span>
        <h2>{level.title}</h2>
      </div>
      {g.staffPicture && <StaffLandmarks notes={g.staffPicture} />}
      <div className={g.shift ? 'intro-diagrams shifting' : 'intro-diagrams'}>
        {g.diagrams.map((d, i) => (
          <Fragment key={i}>
            {i > 0 && g.shift && (
              <div className="intro-shift"><span aria-hidden>⟶</span>{g.shift}</div>
            )}
            <HandDiagram d={d} range={range} />
          </Fragment>
        ))}
      </div>
      {g.staffPicture && !g.diagrams.length && (
        <div className="intro-legend">These notes are glowing on the keyboard below: find each one on your Casio.</div>
      )}
      {hands.size > 0 && (
        <div className="intro-legend">
          {hands.size > 1 && <span><span className="dot L" /> Left hand <span className="dot R" /> Right hand</span>}
          {['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].map((name, i) => (
            <span key={name}><b>{i + 1}</b> {name}</span>
          ))}
        </div>
      )}
      <div className="intro-body">
        <ol className="intro-steps">
          {g.steps.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ol>
        <HandPosture />
      </div>
      {g.tip && <div className="intro-tip">💡 {g.tip}</div>}
      {level.id === 1 && (
        <details className="intro-posture" open>
          <summary>Sitting and hand shape</summary>
          <ul>
            {POSTURE.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="intro-actions">
        <button className="ghost-btn" onClick={onSkip}>Skip, I'm ready</button>
        <button className="primary-btn" onClick={onDemo}>▶ Watch it played</button>
      </div>
    </div>
  );
}

/** Keys used by a level's hand positions (lit on the big keyboard while reading the intro). */
function guideKeys(levelId: number): number[] {
  const g = LEVEL_GUIDES[levelId];
  return [
    ...g.diagrams.flatMap((d) => [...(d.fingers ?? []).map((f) => f.note), ...(d.marks ?? []).map((m) => m.note)]),
    ...(g.staffPicture ?? []).map((l) => l.note),
  ].map((n) => toMidi(parse(n)));
}

/**
 * Finger + hand position for a note, from the level's hand-position diagrams
 * (the first diagram that has the note: levels with a hand shift list the home position first).
 */
function guideFinger(levelId: number, midi: number) {
  for (const d of LEVEL_GUIDES[levelId].diagrams) {
    const f = (d.fingers ?? []).find((x) => toMidi(parse(x.note)) === midi);
    if (f) {
      const sameHand = (d.fingers ?? []).filter((x) => x.hand === f.hand);
      const same = sameHand.map((x) => toMidi(parse(x.note)));
      const thumb = sameHand.find((x) => x.finger === 1);
      return {
        finger: f.finger,
        hand: f.hand,
        zone: { hand: f.hand, low: Math.min(...same), high: Math.max(...same), thumb: thumb ? toMidi(parse(thumb.note)) : undefined },
      };
    }
  }
  return null;
}

const DEMO_STEP_MS = 760;

// ---------------------------------------------------------------- the round

interface Finished {
  ex: Exercise;
  results: StepResult[];
  summary: Summary;
  record: RoundRecord;
}

function Round({ level, onFinish, onQuit }: { level: Level; onFinish: (f: Finished) => void; onQuit: () => void }) {
  const settings = useSettings();
  useEffect(() => setActivity(level.track === 'octave' ? 'octave' : 'reading'), [level.track]);
  const [seed, setSeed] = useState(0);
  const ex = useMemo(() => generate(level, (m) => noteWeight(m, getProgress())), [level, seed]);
  const judge = useRef<WaitJudge>(null as unknown as WaitJudge);
  const staffRef = useRef<StaffHandle>(null);
  const [current, setCurrent] = useState(0);
  const [states, setStates] = useState<StepState[]>([]);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [msg, setMsg] = useState<{ text: string; kind: 'good' | 'bad' | 'combo'; id: number } | null>(null);
  const [hintNow, setHintNow] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const finished = useRef(false);
  // First visit: instructions, then a demo of the exercise, then your turn.
  type Phase = 'intro' | 'demo' | 'play';
  const [phase, setPhase] = useState<Phase>(() => (getProgress().introSeen.includes(level.id) ? 'play' : 'intro'));
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [demoIdx, setDemoIdx] = useState(0);

  // fresh judge for each exercise, and whenever play (re)starts
  useEffect(() => {
    if (phase !== 'play') return;
    judge.current = new WaitJudge(ex.steps.map((st) => st.notes.map((n) => n.midi)), performance.now(), level.targetMs);
    finished.current = false;
    setCurrent(0);
    setStates(new Array(ex.steps.length).fill(null));
    setScore(0);
    setCombo(0);
  }, [ex, phase, level.targetMs]);

  // the demo: play the exercise from start to finish, then hand over
  useEffect(() => {
    if (phase !== 'demo') return;
    const timers: number[] = [];
    const sounding = new Set<number>();
    setDemoIdx(0);
    setMsg(null);
    setStates(new Array(ex.steps.length).fill(null));
    ex.steps.forEach((step, i) => {
      const at = 700 + i * DEMO_STEP_MS;
      timers.push(
        window.setTimeout(() => {
          setDemoIdx(i);
          for (const n of step.notes) {
            noteBus.noteOn(n.midi, 0.7, 'playback');
            sounding.add(n.midi);
          }
        }, at),
        window.setTimeout(() => {
          for (const n of step.notes) if (sounding.delete(n.midi)) noteBus.noteOff(n.midi, 'playback');
        }, at + DEMO_STEP_MS * 0.85),
      );
    });
    timers.push(
      window.setTimeout(() => {
        markIntroSeen(level.id);
        setMsg({ text: 'Your turn! 🎹', kind: 'good', id: performance.now() });
        setPhase('play');
      }, 700 + ex.steps.length * DEMO_STEP_MS + 400),
    );
    return () => {
      timers.forEach(clearTimeout);
      sounding.forEach((m) => noteBus.noteOff(m, 'playback'));
    };
  }, [phase, ex, level.id]);

  const skipToPlay = () => {
    markIntroSeen(level.id);
    setMsg(null);
    setPhase('play');
  };

  // reveal hints after a pause on 'delayed' levels
  useEffect(() => {
    setHintNow(false);
    const t = window.setTimeout(() => setHintNow(true), 4500);
    return () => clearTimeout(t);
  }, [current, ex]);

  // fading hints: notes you've mastered lose their hints (they come back after a mistake or a pause)
  const log = useLog();
  const known = useCallback(
    (step: number) => settings.hintFade && !!ex.steps[step]?.notes.every((n) => isMastered(n.midi, log)),
    [settings.hintFade, ex, log],
  );

  const showLabel = useCallback(
    (step: number) => {
      if (phase === 'demo') return step === demoIdx;
      if (phase !== 'play') return false;
      if (step < current) return false;
      if (settings.hints === 'never') return false;
      if (settings.hints === 'always') return true;
      if (level.hints === 'always' && !known(step)) return true;
      return step === current && hintNow;
    },
    [current, hintNow, settings.hints, level.hints, phase, demoIdx, known],
  );

  // highlight keys: the hand position while reading the intro, otherwise the note(s) to play
  useEffect(() => {
    if (phase === 'intro') return setHints(guideKeys(level.id));
    const idx = phase === 'demo' ? demoIdx : current;
    const step = ex.steps[idx];
    setHints(step && showLabel(idx) ? step.notes.map((n) => n.midi) : []);
  }, [current, ex, showLabel, phase, demoIdx, level.id]);
  useEffect(() => () => { clearMarks(); clearKeyOverlay(); }, []);

  // "mute wrong notes": only the current step's notes are right
  useEffect(
    () => setNoteGate((n) => phaseRef.current !== 'play' || !judge.current || judge.current.expected().includes(n)),
    [],
  );

  // finger numbers and hand position for the note(s) being hinted
  useEffect(() => {
    const idx = phase === 'demo' ? demoIdx : current;
    const step = ex.steps[idx];
    if (phase === 'intro' || !settings.showFingers || !step || !showLabel(idx)) return clearKeyOverlay();
    const fingers = new Map<number, { finger: number; hand: 'L' | 'R' }>();
    const zones = new Map<string, { hand: 'L' | 'R'; low: number; high: number; thumb?: number }>();
    for (const n of step.notes) {
      const g = guideFinger(level.id, n.midi);
      if (!g) continue;
      fingers.set(n.midi, { finger: g.finger, hand: g.hand });
      zones.set(g.hand, g.zone);
    }
    setKeyOverlay({ fingers, zones: [...zones.values()] });
  }, [current, ex, showLabel, phase, demoIdx, level.id, settings.showFingers]);

  useEffect(
    () =>
      noteBus.subscribe((e) => {
        if (e.type !== 'on' || e.source === 'playback' || finished.current || phaseRef.current !== 'play') return;
        const j = judge.current;
        const step = j.index;
        const out = j.noteOn(e.note, e.time, noteBus.isHeld);
        if (out.kind === 'partial') {
          flashKey(e.note, 'good');
        } else if (out.kind === 'miss') {
          flashKey(e.note, 'bad', 450);
          setStates((s) => s.map((v, i) => (i === step ? 'wrong' : v)));
          window.setTimeout(() => setStates((s) => s.map((v, i) => (i === step && v === 'wrong' ? null : v))), 380);
          if (!settings.reducedMotion)
            cardRef.current?.animate(
              [{ transform: 'translateX(0)' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(0)' }],
              { duration: 320, easing: 'ease-out' },
            );
          setHintNow(true);
          setCombo(0);
          const text = describeMiss(out.played, out.expected, ex.keySig);
          setMsg({ text, kind: 'bad', id: performance.now() });
        } else if (out.kind === 'hit') {
          const r = out.result;
          // mastery for fading hints: right first time, and not much slower than the level's target
          for (const n of ex.steps[step].notes) recordAttempt(n.midi, r.firstTry && r.ms <= level.targetMs * 1.5);
          for (const n of ex.steps[step].notes) flashKey(n.midi, 'good');
          setStates((s) => s.map((v, i) => (i === step ? (r.firstTry ? 'good' : 'ok') : v)));
          setScore(j.score);
          setCombo(out.combo);
          const pt = staffRef.current?.notePoint(step);
          if (pt && activeFx) {
            activeFx.burst(pt.x, pt.y, r.firstTry ? hslToHex(145, 95, 60) : hslToHex(42, 95, 60), 0.6 + Math.min(1, out.combo / 25));
          }
          if (out.combo > 0 && [10, 25, 50, 100].includes(out.combo)) {
            setMsg({ text: `${out.combo} in a row! ×${multiplier(out.combo)}`, kind: 'combo', id: performance.now() });
            activeFx?.confetti(0.35);
          } else if (r.firstTry && out.combo % 5 === 0 && out.combo > 0) {
            setMsg({ text: PRAISE[Math.floor(Math.random() * PRAISE.length)], kind: 'good', id: performance.now() });
          }
          if (out.done) {
            finished.current = true;
            const summary = summarize(j, level.targetMs);
            const record = recordRound(ex, j.results, summary.stars, summary.score);
            logActivity({ kind: level.track === 'octave' ? 'octave' : 'reading', ref: String(level.id), accuracy: summary.accuracy, notes: j.results.length });
            window.setTimeout(() => onFinish({ ex, results: j.results, summary, record }), 750);
          } else {
            setCurrent(j.index);
          }
        }
      }),
    [ex, level, onFinish, settings.reducedMotion],
  );

  const total = ex.steps.length;
  const done = states.filter((s) => s === 'good' || s === 'ok').length;

  return (
    <div className="round">
      <div className="hud">
        <button className="ghost-btn" onClick={onQuit}>← Levels</button>
        <div className="hud-title">
          <span className="hud-num">{level.track === 'octave' ? 'Octaves' : `Level ${level.id}`}</span> {level.title}
          {ex.keySig !== 'C' && <span className="hud-key">Key of {ex.keySig} major</span>}
        </div>
        <div className="hud-stats">
          <div className={`combo${combo >= 10 ? ' hot' : ''}`} key={combo >= 10 ? Math.floor(combo / 5) : 'c'}>
            <b>{combo}</b> combo {multiplier(combo) > 1 && <em>×{multiplier(combo)}</em>}
          </div>
          <div className="score">
            <b>{score.toLocaleString()}</b> pts
          </div>
          <button className="ghost-btn" onClick={() => setPhase('intro')} title="Hand position and instructions">📖 How to play</button>
          <button className="ghost-btn" onClick={() => setPhase('demo')} title="Hear and watch this exercise played (restarts the round)">▶ Demo</button>
          <button className="ghost-btn" onClick={() => { setSeed((s) => s + 1); setPhase('play'); }} title="New notes, start over">↻ Restart</button>
        </div>
      </div>

      <div className="progress-bar">
        <div style={{ width: `${((phase === 'demo' ? demoIdx + 1 : done) / total) * 100}%` }} className={phase === 'demo' ? 'demo' : ''} />
      </div>

      {phase === 'intro' ? (
        <IntroCard level={level} onDemo={() => setPhase('demo')} onSkip={skipToPlay} />
      ) : (
        <>
          <div className={`staff-card${phase === 'demo' ? ' demo' : combo >= 25 ? ' blazing' : combo >= 10 ? ' hot' : ''}`} ref={cardRef}>
            {phase === 'demo' && (
              <div className="demo-banner">
                <span className="demo-dot" /> Demo: watch and listen ({demoIdx + 1}/{total})
                <button className="ghost-btn" onClick={skipToPlay}>Skip demo</button>
              </div>
            )}
            <StaffStrip ref={staffRef} exercise={ex} zoom={settings.sheetZoom} current={phase === 'demo' ? demoIdx : current} states={states} showLabel={showLabel} />
          </div>

          <div className="feedback">
            {msg && (
              <div key={msg.id} className={`fb ${msg.kind}`}>
                {msg.text}
              </div>
            )}
            {!msg && phase === 'play' && current === 0 && <div className="fb idle">Play the glowing note to begin</div>}
            {phase === 'demo' && <div className="fb idle">Follow along: notice where each note sits on the staff and which key lights up</div>}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- results

function Results({ f, onRetry, onNext, onLevels }: { f: Finished; onRetry: () => void; onNext: (() => void) | null; onLevels: () => void }) {
  const { summary: s, record: r } = f;
  useEffect(() => {
    if (s.stars >= 2) {
      const t = window.setTimeout(() => activeFx?.confetti(s.stars === 3 ? 1.2 : 0.6), 900);
      return () => clearTimeout(t);
    }
  }, [s.stars]);

  // notes that tripped you up this round
  const missed = new Map<number, number>();
  for (const res of f.results) if (!res.firstTry) for (const n of f.ex.steps[res.step].notes) missed.set(n.midi, (missed.get(n.midi) ?? 0) + 1);
  const missedList = [...missed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  const headline = s.stars === 3 ? 'Flawless!' : s.stars === 2 ? 'Great job!' : s.stars === 1 ? 'Getting there!' : 'Keep practicing!';

  return (
    <div className="results">
      <div className="res-card">
        <div className="res-level">{f.ex.level.title}</div>
        <h2>{headline}</h2>
        <Stars n={s.stars} size={64} animate />
        <div className="res-stats">
          <div><b>{Math.round(s.accuracy * 100)}%</b><span>first-try accuracy</span></div>
          <div><b>{(s.avgMs / 1000).toFixed(1)}s</b><span>per note (3★ ≤ {(f.ex.level.targetMs / 1000).toFixed(1)}s)</span></div>
          <div><b>{s.bestCombo}</b><span>best combo</span></div>
          <div><b>{s.score.toLocaleString()}</b><span>points{r.newBest ? ' · new best!' : ''}</span></div>
        </div>
        <div className="res-xp">+{r.xpGained} XP</div>
        {r.unlockedNext && <div className="res-unlock">🔓 {nextInTrack(f.ex.level.id)?.title} unlocked!</div>}
        {missedList.length > 0 && (
          <div className="res-missed">
            Notes to practice:
            {missedList.map(([m]) => (
              <span key={m} className="chip">{noteName(m)}</span>
            ))}
            <small>These will come up more often next time.</small>
          </div>
        )}
        <div className="res-actions">
          <button className="ghost-btn" onClick={onLevels}>Levels</button>
          <button className="ghost-btn" onClick={onRetry}>↻ Play again</button>
          {onNext && <button className="primary-btn" onClick={onNext}>Next level →</button>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- controller

type View = { name: 'select' } | { name: 'play'; levelId: number; run: number } | { name: 'results'; f: Finished };

export function SightReading() {
  const [view, setView] = useState<View>({ name: 'select' });
  // the daily plan can open a level directly
  const nav = useNav();
  useEffect(() => {
    if (nav?.tab === 'read' && nav.levelId) {
      setView({ name: 'play', levelId: nav.levelId, run: Date.now() });
      consumeNav(nav.id);
    }
  }, [nav]);
  const play = (levelId: number) => setView({ name: 'play', levelId, run: Date.now() });
  const onFinish = useCallback((f: Finished) => setView({ name: 'results', f }), []);

  if (view.name === 'select') return <LevelSelect onPlay={play} />;
  if (view.name === 'play')
    return <Round key={view.run} level={levelById(view.levelId)} onFinish={onFinish} onQuit={() => setView({ name: 'select' })} />;

  const id = view.f.ex.level.id;
  const next = nextInTrack(id);
  return (
    <Results
      f={view.f}
      onRetry={() => play(id)}
      onNext={next && isUnlocked(getProgress(), next.id) ? () => play(next.id) : null}
      onLevels={() => setView({ name: 'select' })}
    />
  );
}
