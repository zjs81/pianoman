import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Metronome, clickUnit } from '../audio/metronome';
import { TempoJudge, calibrateLatency, type Grade } from '../engine/timing';
import { activeFx, hslToHex } from '../fx/fxStage';
import { noteBus } from '../midi/noteBus';
import { RHYTHM_LEVELS, countingSyllables, generateRhythm, rhythmToSong, type RhythmLevel } from '../music/rhythm';
import { HOLD_FROM, heldLongEnough } from '../music/hold';
import { songToScore } from '../notation/convert';
import { ScoreView, type BeatState } from '../render/ScoreView';
import { setActivity } from '../state/activity';
import { flashKey } from '../state/keyMarks';
import { consumeNav, useNav } from '../state/nav';
import { logActivity } from '../state/practiceLog';
import { getProgress, recordLevelResult, useProgress } from '../state/progress';
import { updateSettings, useSettings } from '../state/settings';
import './rhythm.css';
import { HearYourself, modelEvents, useAutoTake } from './HearYourself';
import { useNoteCapture } from './capture';

/**
 * Rhythm training: tap any key in time with the written rhythm. A metronome counts you in,
 * the music scrolls in real time, and every tap is judged early / on time / late.
 */

const unlocked = (i: number) => i === 0 || (getProgress().levels[RHYTHM_LEVELS[i - 1].id]?.stars ?? 0) >= 2;
const GRADE_TEXT: Record<Grade, string> = { perfect: 'Perfect!', good: 'Good', ok: 'OK', miss: 'Missed' };

// ---------------------------------------------------------------- timing calibration

function Calibrate() {
  const settings = useSettings();
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle');
  const [result, setResult] = useState<string | null>(null);
  const [beat, setBeat] = useState(-1);

  const run = () => {
    const ms = 600; // 100 bpm
    const t0 = performance.now() + 900;
    const clicks = Array.from({ length: 10 }, (_, i) => t0 + i * ms);
    const taps: number[] = [];
    const m = new Metronome(t0, ms, 4, 1, 10, 0).start();
    const unsub = noteBus.subscribe((e) => {
      if (e.type === 'on' && e.source !== 'playback') taps.push(e.time);
    });
    const shown = window.setInterval(() => setBeat(Math.floor((performance.now() - t0) / ms)), 50);
    setState('running');
    setResult(null);
    window.setTimeout(() => {
      m.stop();
      unsub();
      clearInterval(shown);
      // skip the first two clicks: they're for finding the beat
      const lat = calibrateLatency(clicks.slice(2), taps.filter((t) => t > clicks[1] + ms / 2));
      setState('done');
      if (lat === null) setResult("Not enough taps. Try again and tap a key on every click.");
      else {
        updateSettings({ latencyMs: Math.round(lat) });
        setResult(`Saved: your keyboard + speakers add about ${Math.round(lat)} ms. Timing is now judged with that taken into account.`);
      }
    }, 900 + 10 * ms + 500);
  };

  return (
    <div className="calib">
      <div>
        <b>Timing calibration</b>
        <p>
          Every setup has a small delay between pressing a key and hearing it. Tap any key on each click (10 clicks) so the app can
          measure it. Current: <b>{settings.latencyMs} ms</b>.
        </p>
        {result && <p className="calib-result">{result}</p>}
      </div>
      {state === 'running' ? (
        <div className="calib-beats">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={i <= beat ? 'on' : ''} />
          ))}
        </div>
      ) : (
        <button className="ghost-btn" onClick={run}>{state === 'done' ? 'Calibrate again' : 'Calibrate'}</button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- level select

function RhythmSelect({ onPlay }: { onPlay: (id: number) => void }) {
  const p = useProgress();
  return (
    <div className="levels">
      <h1>Rhythm</h1>
      <p className="sub">
        Play in time. A metronome counts you in, the music moves on its own, and every tap is judged as early, on time, or late. Tap any key.
      </p>
      <Calibrate />
      <div className="level-grid">
        {RHYTHM_LEVELS.map((l, i) => {
          const rec = p.levels[l.id];
          const open = unlocked(i);
          return (
            <button key={l.id} className={`level-card${open ? '' : ' locked'}`} disabled={!open} onClick={() => onPlay(l.id)}>
              <div className="lc-top">
                <span className="lc-num">{i + 1}</span>
                <span className="lc-tag">{l.timeSig[0]}/{l.timeSig[1]} · {l.bpm} bpm</span>
              </div>
              <div className="lc-title">{l.title}</div>
              <div className="lc-blurb">{l.blurb}</div>
              <div className="lc-foot">
                {open ? (
                  <span className="stars">{[1, 2, 3].map((s) => <span key={s} className={s <= (rec?.stars ?? 0) ? 'on' : ''}>★</span>)}</span>
                ) : (
                  <span className="lock">🔒 Locked</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- visual metronome

/** A row of dots that light exactly on each click, so you can see the beat as well as hear it. */
function BeatDots({ clock, beatsPerBar, unit, active }: { clock: () => number; beatsPerBar: number; unit: number; active: boolean }) {
  const n = Math.round(beatsPerBar / unit);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const b = clock();
      const el = ref.current;
      if (!el) return;
      const beat = Math.floor(b / unit + 1e-6);
      const inBar = ((beat % n) + n) % n;
      const phase = b / unit - beat; // 0 right on the click … 1 just before the next
      [...el.children].forEach((d, i) => {
        const on = i === inBar;
        (d as HTMLElement).style.opacity = on ? String(1 - phase * 0.7) : '0.18';
        (d as HTMLElement).style.transform = on ? `scale(${1.35 - phase * 0.35})` : 'scale(1)';
      });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, clock, n, unit]);
  return (
    <div className="beat-dots" ref={ref} aria-hidden>
      {Array.from({ length: n }, (_, i) => <span key={i} className={i === 0 ? 'down' : ''} />)}
    </div>
  );
}

const valueName = (dur: number) =>
  dur >= 4 ? 'whole notes for 4 beats (count 1-2-3-4)'
  : dur >= 3 ? 'dotted half notes for 3 beats (count 1-2-3)'
  : dur >= 2 ? 'half notes for 2 beats (count 1-2)'
  : `this note for ${dur} beats`;

/** Plain-language timing feedback. Landing a little before the click is normal; it isn't "rushing". */
function timingAdvice(mean: number): string {
  const ms = Math.round(Math.abs(mean));
  if (ms < 40) return `Right on the beat (average ${ms} ms off). Great timing!`;
  if (mean < 0 && ms <= 90) return `A little ahead of the beat (about ${ms} ms). That's very common: most people tap slightly before the click. Try to land with it, not before it.`;
  if (mean > 0 && ms <= 90) return `A little behind the beat (about ${ms} ms). Count ahead in your head so your finger is already on its way.`;
  if (mean < 0) return `Rushing (about ${ms} ms early). Let each note arrive at the hit line before you press, and count out loud.`;
  return `Dragging (about ${ms} ms late). Don't wait to see the note; feel the count and press as the note reaches the line.`;
}

// ---------------------------------------------------------------- a round

type Phase = 'ready' | 'demo' | 'countin' | 'play' | 'done';

interface Summary { accuracy: number; stars: 0 | 1 | 2 | 3; tendency: 'early' | 'late' | 'steady'; meanDelta: number; perfect: number; good: number; ok: number; miss: number; extra: number; shortHolds: number; longNotes: number; goodHolds: number }

function RhythmRound({ level, onBack, onNext }: { level: RhythmLevel; onBack: () => void; onNext: (() => void) | null }) {
  const settings = useSettings();
  const [bpm, setBpm] = useState(level.bpm);
  const [seed, setSeed] = useState(0);
  const notes = useMemo(() => generateRhythm(level), [level, seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const syll = useMemo(() => countingSyllables(level, notes), [level, notes]);
  const song = useMemo(() => rhythmToSong(level, notes), [level, notes]);
  // rhythm only: no key signature (the single tapped note is B, which needs no accidental in C)
  const score = useMemo(() => ({ ...songToScore(song), keySig: 'C' }), [song]);
  const total = level.bars * level.beatsPerBar;
  const msPerBeat = 60000 / bpm;

  const [phase, setPhase] = useState<Phase>('ready');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const t0 = useRef(0);
  const judge = useRef<TempoJudge | null>(null);
  const metro = useRef<Metronome | null>(null);
  const timers = useRef<number[]>([]);
  const [states, setStates] = useState<Map<number, BeatState>>(new Map());
  const [msg, setMsg] = useState<{ text: string; kind: 'good' | 'bad'; id: number } | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [nextIdx, setNextIdx] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  /** keys currently held that matched a note: midi -> { note index, press time } */
  const holding = useRef(new Map<number, { id: number; at: number }>());
  const shortHolds = useRef(0);
  const goodHolds = useRef(0);
  const capture = useNoteCapture(phase === 'countin' || phase === 'play');
  const auto = useAutoTake();
  const autoRef = useRef(auto);
  autoRef.current = auto;

  useEffect(() => setActivity('rhythm'), []);

  const stopAll = useCallback(() => {
    metro.current?.stop();
    metro.current = null;
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => stopAll, [stopAll]);

  const beatNow = useCallback(() => (performance.now() - t0.current) / msPerBeat, [msPerBeat]);
  const cursor = useCallback(() => (phaseRef.current === 'ready' || phaseRef.current === 'done' ? 0 : beatNow()), [beatNow]);

  /** Start a run: 'demo' plays the rhythm for you, 'play' is your turn. */
  const start = (mode: 'demo' | 'play') => {
    stopAll();
    setStates(new Map());
    setSummary(null);
    setMsg(null);
    setNextIdx(0);
    holding.current.clear();
    capture.reset();
    shortHolds.current = 0;
    goodHolds.current = 0;
    const lead = 500;
    t0.current = performance.now() + lead + level.beatsPerBar * msPerBeat;
    const unit = clickUnit(level.timeSig, level.beatsPerBar);
    // count-in bar always clicks; the rest only if the metronome is on
    metro.current = new Metronome(t0.current, msPerBeat, level.beatsPerBar, unit, settings.metronome ? total : 0, -level.beatsPerBar).start();
    judge.current = mode === 'play'
      ? new TempoJudge(notes.map((n, i) => ({ id: i, time: t0.current + n.time * msPerBeat, midi: null })), { latencyMs: settings.latencyMs })
      : null;
    setPhase(mode === 'demo' ? 'demo' : 'countin');
    if (mode === 'demo') {
      notes.forEach((n) => {
        const at = t0.current + n.time * msPerBeat - performance.now();
        timers.current.push(
          window.setTimeout(() => noteBus.noteOn(71, 0.75, 'playback'), at),
          window.setTimeout(() => noteBus.noteOff(71, 'playback'), at + Math.min(n.dur * msPerBeat * 0.9, 600)),
        );
      });
    }
    timers.current.push(window.setTimeout(() => mode === 'play' && setPhase('play'), t0.current - performance.now()));
  };

  // count-in numbers, sweeping misses, and the end of the round
  useEffect(() => {
    if (phase === 'ready' || phase === 'done') return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const b = beatNow();
      setCount(b < 0 ? Math.floor(b + level.beatsPerBar) + 1 : null);
      const j = judge.current;
      if (j) {
        for (const h of j.sweep(performance.now())) {
          setStates((m) => new Map(m).set(notes[h.id].time, 'wrong'));
          setMsg({ text: 'Missed one: keep going!', kind: 'bad', id: performance.now() });
        }
      }
      setNextIdx(() => {
        const i = notes.findIndex((n) => n.time >= b - 0.05);
        return i < 0 ? notes.length : i;
      });
      if (b > total + 0.4) {
        cancelAnimationFrame(raf);
        stopAll();
        if (j) {
          // a long note still held when the round ends counts if it was held long enough
          for (const h of holding.current.values()) {
            const n = notes[h.id];
            if (n.dur >= HOLD_FROM && heldLongEnough(n.dur, (performance.now() - h.at) / msPerBeat)) goodHolds.current++;
          }
          holding.current.clear();
          const raw = j.summary();
          const longNotes = notes.filter((n) => n.dur >= HOLD_FROM).length;
          const short = shortHolds.current;
          // each long note let go too soon costs a little, like an off-time note
          const accuracy = Math.max(0, raw.accuracy - (short * 0.5) / Math.max(1, notes.length));
          const stars: Summary['stars'] = accuracy >= 0.9 && raw.miss === 0 && short === 0 ? 3 : accuracy >= 0.75 ? 2 : accuracy >= 0.5 ? 1 : 0;
          const s: Summary = { ...raw, accuracy, stars, shortHolds: short, longNotes, goodHolds: goodHolds.current };
          setSummary(s);
          autoRef.current.save(`Rhythm · ${level.title}`, capture.notes.current);
          recordLevelResult(level.id, s.stars, Math.round(s.accuracy * 1000));
          logActivity({ kind: 'rhythm', ref: String(level.id), accuracy: s.accuracy, meanDelta: s.meanDelta, notes: notes.length });
          if (s.stars >= 2) activeFx?.confetti(s.stars === 3 ? 1 : 0.5);
          setPhase('done');
        } else setPhase('ready');
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, beatNow, notes, total, level, stopAll]);

  // your taps
  useEffect(
    () =>
      noteBus.subscribe((e) => {
        if (e.source === 'playback' || e.type === 'sustain') return;
        if (phaseRef.current !== 'play' && phaseRef.current !== 'countin') return;
        const j = judge.current;
        if (!j) return;
        if (e.type === 'off') {
          // letting go: long notes (half, dotted half, whole) must be held for their value
          const h = holding.current.get(e.note);
          if (!h) return;
          holding.current.delete(e.note);
          const n = notes[h.id];
          const held = (e.time - h.at) / msPerBeat;
          if (n.dur >= HOLD_FROM && heldLongEnough(n.dur, held)) goodHolds.current++;
          if (!heldLongEnough(n.dur, held)) {
            shortHolds.current++;
            setStates((m) => (m.get(n.time) === 'good' ? new Map(m).set(n.time, 'ok') : m));
            setMsg({ text: `Let go too soon: hold ${valueName(n.dur)}`, kind: 'bad', id: performance.now() });
          }
          return;
        }
        const out = j.noteOn(e.note, e.time);
        if (out.kind === 'hit') {
          const { grade, delta } = out.hit;
          const beat = notes[out.hit.id].time;
          holding.current.set(e.note, { id: out.hit.id, at: e.time });
          setStates((m) => new Map(m).set(beat, grade === 'perfect' || grade === 'good' ? 'good' : grade === 'ok' ? 'ok' : 'wrong'));
          flashKey(e.note, grade === 'ok' ? 'bad' : 'good', 200);
          const side = delta === null || Math.abs(delta) < 25 ? '' : delta > 0 ? ' · a bit late' : ' · a bit early';
          const dur = notes[out.hit.id].dur;
          const hold = dur >= HOLD_FROM ? ` · now hold it for ${dur} beats` : '';
          setMsg({ text: GRADE_TEXT[grade] + (grade === 'perfect' ? '' : side) + hold, kind: grade === 'ok' ? 'bad' : 'good', id: performance.now() });
          const r = document.querySelector('.score-view')?.getBoundingClientRect();
          if (r && grade !== 'ok') activeFx?.burst(r.left + r.width * 0.28, r.top + r.height * 0.4, hslToHex(grade === 'perfect' ? 145 : 190, 95, 60), 0.5);
        } else {
          flashKey(e.note, 'bad', 200);
          setMsg({ text: 'Extra tap: wait for the next note', kind: 'bad', id: performance.now() });
        }
      }),
    [notes, msPerBeat],
  );

  const shownStates = useMemo(() => {
    if (phase !== 'play' && phase !== 'countin' && phase !== 'demo') return states;
    const m = new Map(states);
    const n = notes[nextIdx];
    if (n && !m.has(n.time)) m.set(n.time, 'current');
    return m;
  }, [states, phase, nextIdx, notes]);

  const running = phase === 'demo' || phase === 'countin' || phase === 'play';

  return (
    <div className="round rhythm-round">
      <div className="hud">
        <button className="ghost-btn" onClick={() => { stopAll(); onBack(); }}>← Rhythm</button>
        <div className="hud-title">
          <span className="hud-num">{level.timeSig[0]}/{level.timeSig[1]}</span> {level.title}
        </div>
        <div className="hud-stats">
          <label className="tempo" title="Tempo: start slow, speed up when it's easy">
            <span>{bpm} bpm</span>
            <input type="range" min={40} max={140} step={2} value={bpm} disabled={running} onChange={(e) => setBpm(+e.target.value)} />
          </label>
          <label className="check" title="Clicks on every beat (the count-in always clicks)">
            <input type="checkbox" checked={settings.metronome} onChange={(e) => updateSettings({ metronome: e.target.checked })} /> Metronome
          </label>
        </div>
      </div>

      <div className="staff-card rhythm-card">
        <ScoreView score={score} cursor={cursor} states={shownStates} colorStaves={['treble']} zoom={settings.sheetZoom} />
        {count !== null && running && <div className="countin">{count}</div>}
        <BeatDots clock={beatNow} beatsPerBar={level.beatsPerBar} unit={clickUnit(level.timeSig, level.beatsPerBar)} active={running} />
      </div>

      <div className="rhythm-info">
        {phase === 'ready' && (
          <>
            <p className="tip">💡 {level.tip}</p>
            <div className="res-actions">
              <button className="ghost-btn" onClick={() => start('demo')}>▶ Listen first</button>
              <button className="primary-btn" onClick={() => start('play')}>Start (1 bar count-in)</button>
            </div>
          </>
        )}
        {running && (
          <div className="count-now">
            {phase === 'demo' ? 'Listen and count along: ' : 'Count: '}
            <b>{syll[nextIdx] ?? ''}</b>
            {msg && phase !== 'demo' && <span key={msg.id} className={`fb ${msg.kind}`}>{msg.text}</span>}
          </div>
        )}
        {phase === 'done' && summary && (
          <div className="rhythm-result">
            <div className="stars big">{[1, 2, 3].map((s) => <span key={s} className={s <= summary.stars ? 'on' : ''}>★</span>)}</div>
            <div className="res-stats">
              <div><b>{Math.round(summary.accuracy * 100)}%</b><span>timing</span></div>
              <div><b>{summary.perfect + summary.good}</b><span>on time</span></div>
              <div><b>{summary.ok}</b><span>a bit off</span></div>
              <div><b>{summary.miss + summary.extra}</b><span>missed / extra</span></div>
              {summary.longNotes > 0 && (
                <div><b>{summary.goodHolds}/{summary.longNotes}</b><span>long notes held</span></div>
              )}
            </div>
            <p className="tendency">
              {summary.perfect + summary.good + summary.ok === 0
                ? 'No taps landed on the notes. Count along with the clicks and tap as each note reaches the line.'
                : timingAdvice(summary.meanDelta)}
            </p>
            <div className="res-actions">
              <HearYourself take={auto.take} model={modelEvents(notes.map((n) => ({ midi: 71, time: n.time, dur: Math.min(n.dur, 600 / msPerBeat) })), msPerBeat)} />
              <button className="ghost-btn" onClick={() => { setSeed((s) => s + 1); setPhase('ready'); }}>New rhythm</button>
              <button className="ghost-btn" onClick={() => start('play')}>↻ Same again</button>
              {summary.stars >= 2 && bpm < 140 && <button className="ghost-btn" onClick={() => { setBpm((b) => Math.min(140, b + 8)); setPhase('ready'); }}>Faster (+8 bpm)</button>}
              {onNext && summary.stars >= 2 && <button className="primary-btn" onClick={onNext}>Next level →</button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- controller

export function Rhythm() {
  const [levelId, setLevelId] = useState<number | null>(null);
  const [run, setRun] = useState(0);
  const nav = useNav();
  useEffect(() => {
    if (nav?.tab === 'rhythm' && nav.rhythmLevelId) {
      setLevelId(nav.rhythmLevelId);
      setRun((r) => r + 1);
      consumeNav(nav.id);
    }
  }, [nav]);
  useProgress();

  const level = RHYTHM_LEVELS.find((l) => l.id === levelId);
  if (!level) return <RhythmSelect onPlay={(id) => { setLevelId(id); setRun((r) => r + 1); }} />;
  const i = RHYTHM_LEVELS.indexOf(level);
  const next = RHYTHM_LEVELS[i + 1];
  return (
    <RhythmRound
      key={`${level.id}-${run}`}
      level={level}
      onBack={() => setLevelId(null)}
      onNext={next && unlocked(i + 1) ? () => { setLevelId(next.id); setRun((r) => r + 1); } : null}
    />
  );
}
