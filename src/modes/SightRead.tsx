import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Metronome, clickUnit } from '../audio/metronome';
import { READ_STAGES, gateStatus, generatePassage, scorePassage, type ReadPassage, type ReadResult } from '../music/sightread';
import { songToScore } from '../notation/convert';
import { ScoreView, type BeatState } from '../render/ScoreView';
import { setActivity } from '../state/activity';
import { clearKeyOverlay, setKeyOverlay } from '../state/keyMarks';
import { consumeNav, useNav } from '../state/nav';
import { dateKey, logActivity, recordReadPass, setReadStage, useLog } from '../state/practiceLog';
import { useSettings } from '../state/settings';
import { parse, toMidi } from '../music/spelling';
import { playNotes, useNoteCapture } from './capture';
import { HearYourself, modelEvents, useAutoTake } from './HearYourself';
import './sightread.css';

/**
 * True sight-reading: new music, a short preview, a count-in, then the music keeps moving and
 * so do you: no stopping, no hints. Scored afterwards bar by bar for pitch, rhythm and continuity.
 * A passage only counts the first time you play it.
 */

type Phase = 'preview' | 'countin' | 'play' | 'result';

export function SightRead() {
  const settings = useSettings();
  const log = useLog();
  const nav = useNav();
  const [weekly, setWeekly] = useState(false);
  useEffect(() => setActivity('sightread'), []);
  useEffect(() => {
    if (nav?.tab === 'sightread' && nav.weeklyTest) {
      setWeekly(true);
      consumeNav(nav.id);
    }
  }, [nav]);

  const stageIdx = Math.max(0, READ_STAGES.findIndex((s) => s.id === log.readStage));
  const stage = READ_STAGES[stageIdx];
  const [seed, setSeed] = useState(() => Date.now());
  const passage: ReadPassage = useMemo(() => {
    let x = seed;
    const rng = () => ((x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296);
    return generatePassage(stage, rng);
  }, [stage, seed]);
  const score = useMemo(() => songToScore(passage.song), [passage]);
  const bpb = passage.song.beatsPerBar;
  const msPerBeat = 60000 / passage.song.bpm;
  const totalBeats = stage.bars * bpb;

  const [phase, setPhase] = useState<Phase>('preview');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [previewLeft, setPreviewLeft] = useState(stage.previewSeconds);
  const [attempt, setAttempt] = useState(1); // only attempt 1 is a sight-read
  const [result, setResult] = useState<ReadResult | null>(null);
  const t0 = useRef(0);
  const metro = useRef<Metronome | null>(null);
  const stopDemo = useRef<(() => void) | null>(null);
  const capture = useNoteCapture(phase === 'countin' || phase === 'play');
  const auto = useAutoTake();

  // new passage → fresh preview
  useEffect(() => {
    setPhase('preview');
    setResult(null);
    setAttempt(1);
    setPreviewLeft(stage.previewSeconds);
  }, [passage, stage.previewSeconds]);

  // preview countdown, then start automatically
  useEffect(() => {
    if (phase !== 'preview') return;
    if (previewLeft <= 0) {
      start();
      return;
    }
    const t = window.setTimeout(() => setPreviewLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, previewLeft]);

  // show where the hands start (allowed in a preview); no note hints during the read
  useEffect(() => {
    const zones = stage.positions.map((p) => {
      const thumb = toMidi(parse(p.thumb));
      const whites = [0, 2, 4, 5, 7, 9, 11];
      const step = (m: number, dir: number) => {
        let x = m + dir;
        while (!whites.includes(((x % 12) + 12) % 12)) x += dir;
        return x;
      };
      let pinky = thumb;
      for (let i = 0; i < 4; i++) pinky = step(pinky, p.hand === 'R' ? 1 : -1);
      return { hand: p.hand, low: Math.min(thumb, pinky), high: Math.max(thumb, pinky), thumb };
    });
    setKeyOverlay({ fingers: new Map(), zones });
    return () => clearKeyOverlay();
  }, [stage]);

  const stopAll = useCallback(() => {
    metro.current?.stop();
    metro.current = null;
    stopDemo.current?.();
    stopDemo.current = null;
  }, []);
  useEffect(() => stopAll, [stopAll]);

  const start = () => {
    stopAll();
    capture.reset();
    const countBeats = bpb * 2; // count in two bars
    t0.current = performance.now() + 400 + countBeats * msPerBeat;
    const unit = clickUnit(passage.song.timeSig, bpb);
    metro.current = new Metronome(t0.current, msPerBeat, bpb, unit, settings.metronome ? totalBeats : 0, -countBeats).start();
    setResult(null);
    setPhase('countin');
    window.setTimeout(() => phaseRef.current === 'countin' && setPhase('play'), t0.current - performance.now());
  };

  // finish after the last bar
  useEffect(() => {
    if (phase !== 'play') return;
    const end = t0.current + (totalBeats + 1) * msPerBeat - performance.now();
    const t = window.setTimeout(() => {
      stopAll();
      const r = scorePassage(passage, capture.notes.current, t0.current, msPerBeat, { latencyMs: settings.latencyMs });
      setResult(r);
      setPhase('result');
      auto.save(`Sight-read · ${stage.title}${attempt > 1 ? ` (try ${attempt})` : ''}`, capture.notes.current);
      if (attempt === 1) {
        // only a first attempt is a sight-read
        recordReadPass(stage.id, { date: dateKey(), pitchClean: r.pitchClean, rhythmClean: r.rhythmClean, total: r.total, stops: r.stops });
        logActivity({ kind: 'sightread', ref: String(stage.id), accuracy: (r.pitchClean + r.rhythmClean) / (2 * r.total), mode: 'firstread', notes: passage.song.notes.length });
      }
    }, end);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const beatNow = useCallback(() => (phaseRef.current === 'countin' || phaseRef.current === 'play' ? (performance.now() - t0.current) / msPerBeat : 0), [msPerBeat]);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (phase !== 'countin') {
      setCount(null);
      return;
    }
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const b = beatNow();
      setCount(b < 0 ? Math.floor(b + bpb * 2) % bpb + 1 : null);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, beatNow, bpb]);

  // colour each bar's notes after the read: green clean, yellow one dimension off, red both
  const states = useMemo(() => {
    const m = new Map<number, BeatState>();
    if (!result) return m;
    for (const n of passage.song.notes) {
      const bar = result.bars[Math.floor(n.time / bpb + 1e-9)];
      if (!bar) continue;
      m.set(n.time, bar.pitchOk && bar.rhythmOk ? 'good' : bar.pitchOk || bar.rhythmOk ? 'ok' : 'wrong');
    }
    return m;
  }, [result, passage, bpb]);

  const passes = log.readPasses?.[stage.id] ?? [];
  const gate = gateStatus(passes);
  const next = READ_STAGES[stageIdx + 1];
  const listen = () => {
    stopDemo.current?.();
    stopDemo.current = playNotes(passage.song.notes.map((n) => ({ ...n, velocity: n.hand === 'L' ? 0.5 : 0.7 })), msPerBeat);
  };

  return (
    <div className="round sightread">
      <div className="hud">
        <div className="hud-title">
          <span className="hud-num">{weekly ? 'Weekly reading test' : `Stage ${stageIdx + 1}`}</span> {stage.title}
        </div>
        <select className="mini-select" value={stage.id} onChange={(e) => setReadStage(+e.target.value)} disabled={phase === 'countin' || phase === 'play'} title="Reading stage">
          {READ_STAGES.map((s, i) => (
            <option key={s.id} value={s.id} disabled={i > stageIdx + 1 && !(log.readPasses?.[READ_STAGES[i - 1].id] && gateStatus(log.readPasses[READ_STAGES[i - 1].id]).ready)}>
              {i + 1}. {s.title}
            </option>
          ))}
        </select>
        <div className="hud-stats gate">
          <span title="Move up after 3 clean first reads (7 of 8 bars for pitch and rhythm, no stops) on 2 different days">
            Ready check: <b>{gate.qualifying}</b>/3 clean reads · <b>{gate.days}</b>/2 days
          </span>
        </div>
      </div>

      <div className="staff-card">
        <ScoreView score={score} cursor={phase === 'preview' ? 0 : phase === 'result' ? 0 : beatNow} states={states} colorStaves={['treble', 'bass']} zoom={settings.sheetZoom} />
        {count !== null && <div className="countin">{count}</div>}
      </div>

      <div className="sr-info">
        {phase === 'preview' && (
          <>
            <div className="sr-preview">
              <span className="sr-timer">{previewLeft}s</span>
              <div>
                <b>Look it over before you play:</b> key of {passage.keySig.replace('b', '♭')}, {passage.song.timeSig?.[0] ?? bpb}/{passage.song.timeSig?.[1] ?? 4} time, start: {passage.positionLabel}.
                <br />
                Find the rhythm patterns and where the melody steps, skips or jumps. When it starts, <b>keep going no matter what</b>: a missed note is fine, stopping isn't.
              </div>
            </div>
            <div className="res-actions">
              <button className="primary-btn" onClick={start}>I'm ready: count me in</button>
            </div>
          </>
        )}
        {(phase === 'countin' || phase === 'play') && <p className="sr-go">{phase === 'countin' ? 'Two bars of clicks, then go…' : 'Keep going! Eyes on the music, slightly ahead of where you are.'}</p>}
        {phase === 'result' && result && (
          <div className="sr-result">
            <div className="sr-scores">
              <div><b>{result.pitchClean}/{result.total}</b><span>bars clean · pitch</span></div>
              <div><b>{result.rhythmClean}/{result.total}</b><span>bars clean · rhythm</span></div>
              <div><b>{result.stops}</b><span>{result.stops === 1 ? "stop" : "stops"}</span></div>
            </div>
            <div className="res-actions">
              <HearYourself take={auto.take} model={modelEvents(passage.song.notes, msPerBeat)} />
              <button className="ghost-btn" onClick={listen}>▶ Hear it</button>
              <button className="ghost-btn" onClick={() => { setAttempt((a) => a + 1); start(); }}>Practise it again (won't count)</button>
              {gate.ready && next && <button className="ghost-btn" onClick={() => setReadStage(next.id)}>Move up →</button>}
              <button className="primary-btn" onClick={() => { setWeekly(false); setSeed(Date.now()); }}>New passage →</button>
            </div>
            <p className="sr-summary">{attempt === 1 ? result.summary : `Practice run (attempt ${attempt}): this doesn't count as a sight-read.`}</p>
            {attempt === 1 && (
              <p className="sr-gate">
                {gate.ready
                  ? next
                    ? `Ready to move up: 3 clean reads on ${gate.days} days. Next: ${next.title} (only one thing gets harder).`
                    : 'You have cleared the last stage. Brilliant!'
                  : gate.needed}
              </p>
            )}
            <div className="sr-bars">
              {result.bars.map((b) => (
                <div key={b.bar} className={`sr-bar ${b.pitchOk && b.rhythmOk ? 'ok' : b.pitchOk || b.rhythmOk ? 'half' : 'bad'}`} title={b.issues.join(' · ') || 'clean'}>
                  <small>bar {b.bar + 1}</small>
                  <span>{b.pitchOk ? '✓' : '✗'} pitch · {b.rhythmOk ? '✓' : '✗'} rhythm</span>
                  {b.issues[0] && <em>{b.issues[0]}</em>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
