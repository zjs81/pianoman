import { useEffect, useMemo, useRef, useState } from 'react';
import { activeFx, hslToHex } from '../fx/fxStage';
import { noteBus } from '../midi/noteBus';
import { ECHO_LEVELS, ODE_TO_JOY_ECHO, generatePhrase, nextLength, scoreEcho, type EchoLevel, type EchoPhrase, type EchoResult } from '../music/echo';
import { noteName } from '../music/pitch';
import { setActivity } from '../state/activity';
import { clearKeyOverlay, setHints, setKeyOverlay } from '../state/keyMarks';
import { consumeNav, useNav } from '../state/nav';
import { logActivity, recordEcho, useLog } from '../state/practiceLog';
import { getProgress, recordLevelResult, useProgress } from '../state/progress';
import { playNotes, useNoteCapture, type Captured } from './capture';
import { eventsFromNotes, playEvents, stopPlayback, useRecorder } from '../audio/recorder';
import { HearYourself, modelEvents, useAutoTake } from './HearYourself';
import { ECHO_SONG_IDS, songPhrases, stitchTake, wholeMelody } from '../music/echoSong';
import { SONGS } from '../songs/library';
import type { Song } from '../songs/types';
import './ear.css';

/**
 * Ear training ("Echo"): hear a short phrase, play it back. Listening, predicting and imitating
 * builds the link between sound and keys. Phrases grow as you succeed.
 */

type Phase = 'ready' | 'listening' | 'answer' | 'result';

const unlocked = (i: number) => i === 0 || (getProgress().levels[ECHO_LEVELS[i - 1].id]?.stars ?? 0) >= 2;

function positionZone(level: EchoLevel) {
  const whites = [0, 2, 4, 5, 7, 9, 11];
  const step = (m: number, dir: number) => {
    let x = m + dir;
    while (!whites.includes(((x % 12) + 12) % 12)) x += dir;
    return x;
  };
  let other = level.thumb;
  const n = level.span === 'octave' ? 7 : 4;
  for (let i = 0; i < n; i++) other = step(other, level.hand === 'R' ? 1 : -1);
  return { hand: level.hand, low: Math.min(level.thumb, other), high: Math.max(level.thumb, other), thumb: level.thumb };
}

const AUTO_MS = 5000;
const SKIP_TO_MS = 1000; // pressing a key jumps to 1 second left

/** Counts down AUTO_MS while `active`, then runs `action`. Playing any key skips to 1 s left. */
function useAutoAdvance(active: boolean, action: () => void, resetKey: unknown) {
  const [paused, setPaused] = useState(false);
  const [left, setLeft] = useState(AUTO_MS);
  const deadline = useRef(0);
  const act = useRef(action);
  act.current = action;
  useEffect(() => {
    if (!active) setPaused(false);
  }, [active]);
  useEffect(() => {
    if (!active || paused) return;
    deadline.current = performance.now() + AUTO_MS;
    setLeft(AUTO_MS);
    let raf = 0;
    const tick = () => {
      const l = deadline.current - performance.now();
      if (l <= 0) {
        setLeft(0);
        act.current();
        return;
      }
      setLeft(l);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const off = noteBus.subscribe((e) => {
      if (e.type === 'on' && e.source !== 'playback') deadline.current = Math.min(deadline.current, performance.now() + SKIP_TO_MS);
    });
    return () => {
      cancelAnimationFrame(raf);
      off();
    };
  }, [active, paused, resetKey]);
  return { left, paused, setPaused };
}

function AutoButton({ label, onClick, timer }: { label: string; onClick: () => void; timer: ReturnType<typeof useAutoAdvance> }) {
  return (
    <>
      <button className={`primary-btn auto-btn${timer.paused ? ' paused' : ''}`} onClick={onClick} title="Starts by itself when the bar fills. Play any key to skip ahead.">
        <span className="auto-fill" aria-hidden style={{ transform: `scaleX(${timer.paused ? 0 : 1 - timer.left / AUTO_MS})` }} />
        <span className="auto-label">
          {label}
          {!timer.paused && <span className="auto-sec">{Math.ceil(timer.left / 1000)}s</span>}
        </span>
      </button>
      <button className="ghost-btn icon" onClick={() => timer.setPaused((p) => !p)} title={timer.paused ? 'Resume the timer' : 'Stay here: pause the timer'}>
        {timer.paused ? '▶' : '❚❚'}
      </button>
    </>
  );
}

/** "⇄ Original, then you" for one phrase (not saved to 🎧). Pauses the timer while it plays. */
function CompareButton({ phrase, played, onStart }: { phrase: EchoPhrase; played: Captured[]; onStart?: () => void }) {
  const r = useRecorder();
  if (!played.length) return null;
  const ms = 60000 / phrase.bpm;
  if (r.playingId === -2 || r.playingId === -3)
    return <button className="ghost-btn" onClick={() => stopPlayback()}>■ Stop</button>;
  return (
    <button
      className="ghost-btn"
      title="Hear the phrase, then what you played"
      onClick={() => {
        onStart?.();
        playEvents(modelEvents(phrase.notes, ms), () => window.setTimeout(() => playEvents(eventsFromNotes(played), undefined, -3), 400), -2);
      }}
    >
      ⇄ Original, then you
    </button>
  );
}

function EarRound({ level, first, onBack }: { level: EchoLevel; first?: boolean; onBack: () => void }) {
  const [length, setLength] = useState(level.length[0]);
  const [streak, setStreak] = useState(0);
  const [seed, setSeed] = useState(1);
  const phrase: EchoPhrase = useMemo(() => {
    if (first && seed === 1) return ODE_TO_JOY_ECHO;
    let x = seed * 7919 + length * 31;
    const rng = () => ((x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296);
    return generatePhrase(level, length, rng);
  }, [level, length, seed, first]);
  const [phase, setPhase] = useState<Phase>('ready');
  const [result, setResult] = useState<EchoResult | null>(null);
  const [tries, setTries] = useState(0);
  const stop = useRef<(() => void) | null>(null);
  const silence = useRef(0);
  const msPerBeat = 60000 / phrase.bpm;

  const capture = useNoteCapture(phase === 'answer', () => {
    // score after a short silence once enough notes are in
    clearTimeout(silence.current);
    silence.current = window.setTimeout(finish, Math.max(1400, msPerBeat * 2.2));
  });

  useEffect(() => {
    setKeyOverlay({ fingers: new Map(), zones: [positionZone(level)] });
    return () => clearKeyOverlay();
  }, [level]);
  useEffect(() => () => { stop.current?.(); clearTimeout(silence.current); setHints([]); }, []);

  const listen = () => {
    stop.current?.();
    setResult(null);
    setPhase('listening');
    if (level.startKnown) setHints([phrase.startNote]);
    stop.current = playNotes(phrase.notes, msPerBeat, 300, () => {
      capture.reset();
      setPhase('answer');
    });
  };

  function finish() {
    if (!capture.notes.current.length) return;
    const r = scoreEcho(phrase, capture.notes.current.map((n) => ({ midi: n.midi, time: n.on })));
    setResult(r);
    setLastPlayed(capture.notes.current.map((n) => ({ ...n })));
    setPhase('result');
    setTries((t) => t + 1);
    setHints([]);
    recordEcho(phrase.notes.length, r.passed);
    logActivity({ kind: 'ear', ref: String(level.id), accuracy: r.pitchCorrect / Math.max(1, r.pitchTotal), notes: phrase.notes.length });
    const newStreak = r.passed ? streak + 1 : 0;
    setStreak(newStreak);
    if (r.passed) {
      activeFx?.confetti(0.25);
      const best = Math.max(getProgress().levels[level.id]?.bestScore ?? 0, phrase.notes.length);
      const stars = best >= level.length[1] ? 3 : best >= Math.ceil((level.length[0] + level.length[1]) / 2) ? 2 : 1;
      recordLevelResult(level.id, stars, best);
    }
    const r2 = document.querySelector('.ear-card')?.getBoundingClientRect();
    if (r2 && r.passed) activeFx?.burst(r2.left + r2.width / 2, r2.top + 60, hslToHex(145, 95, 60), 1);
  }

  const next = () => {
    const nl = result ? nextLength(level, length, result.passed, streak) : length;
    setLength(nl);
    setSeed((s) => s + 1);
    setPhase('ready');
    setResult(null);
    setTries(0);
  };

  // after a result: count down, then move on by itself.
  // Passed → next phrase. Missed → hear the same phrase again (a new one after 3 tries).
  const retry = () => {
    capture.reset();
    setResult(null);
    listen();
  };
  const autoAction = result?.passed || tries >= 3 ? next : retry;
  const timer = useAutoAdvance(phase === 'result', autoAction, result);
  const [lastPlayed, setLastPlayed] = useState<Captured[]>([]);

  // first listen happens straight away
  useEffect(() => {
    if (phase === 'ready') {
      const t = window.setTimeout(listen, 500);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phrase]);

  return (
    <div className="round ear">
      <div className="hud">
        <button className="ghost-btn" onClick={onBack}>← Ear</button>
        <div className="hud-title">
          <span className="hud-num">{first ? 'First lesson' : 'Echo'}</span> {first && seed === 1 ? 'Ode to Joy: the first four notes' : level.title}
        </div>
        <div className="hud-stats">
          <span className="ear-len">{phrase.notes.length} notes · streak {streak}</span>
        </div>
      </div>
      <div className="ear-card">
        <div className="ear-phase">
          {phase === 'listening' && <><span className="ear-wave">🎧</span> Listen… {level.startKnown && <>starts on <b>{noteName(phrase.startNote)}</b></>}</>}
          {phase === 'answer' && <><span className="ear-wave">🎹</span> Your turn: play it back{level.startKnown ? ` (start on ${noteName(phrase.startNote)}, the glowing key)` : ''}</>}
          {phase === 'ready' && <>Get ready…</>}
          {phase === 'result' && result && (
            <div key={tries} className={`ear-result ${result.passed ? 'ok' : 'bad'}`}>
              <b>{result.passed ? 'Spot on!' : 'Close, have another listen'}</b>
              <span>{result.feedback}</span>
            </div>
          )}
        </div>
        {phase === 'result' && result && (
          <div className="ear-notes" key={`n${tries}`}>
            {result.perNote.map((n, i) => (
              <div key={i} className={`ear-note ${n.ok ? 'ok' : 'bad'}`} style={{ animationDelay: `${120 + i * 90}ms` }}>
                <b>{noteName(n.expected)}</b>
                <small>{n.played === null ? 'missed' : n.ok ? '✓' : `you: ${noteName(n.played)}`}</small>
              </div>
            ))}
          </div>
        )}
        <p className="ear-tip">
          {first && seed === 1
            ? 'Right hand in C position: thumb on middle C. Ode to Joy starts with fingers 3-3-4-5. Hum it first, then play.'
            : 'Tip: hum or sing it back first. Notice if it goes up or down, by steps or skips, then find it on the keys.'}
        </p>
        <div className="res-actions">
          {phase !== 'result' && <button className="ghost-btn" onClick={listen} disabled={phase === 'listening'}>▶ Listen again</button>}
          {phase === 'result' && !result?.passed && tries < 3 && (
            <button className="ghost-btn" onClick={next}>New phrase →</button>
          )}
          {phase === 'result' && <CompareButton phrase={phrase} played={lastPlayed} onStart={() => timer.setPaused(true)} />}
          {phase === 'result' && <AutoButton timer={timer} onClick={autoAction} label={result?.passed ? 'Next phrase →' : tries >= 3 ? 'New phrase →' : '↻ Hear it again'} />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- echo a whole song

type SongPhase = 'intro' | 'listening' | 'answer' | 'result' | 'assembled' | 'whole' | 'whole-result';

function EarSong({ song, onBack }: { song: Song; onBack: () => void }) {
  const phrases = useMemo(() => songPhrases(song), [song]);
  const whole = useMemo(() => wholeMelody(song), [song]);
  const msPerBeat = 60000 / song.bpm;
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<SongPhase>('intro');
  const [result, setResult] = useState<EchoResult | null>(null);
  const [tries, setTries] = useState(0);
  const [status, setStatus] = useState<('passed' | 'tried' | null)[]>(() => phrases.map(() => null));
  const attempts = useRef<(Captured[] | undefined)[]>([]);
  const [lastPlayed, setLastPlayed] = useState<Captured[]>([]);
  const [filled, setFilled] = useState(0);
  const stop = useRef<(() => void) | null>(null);
  const silence = useRef(0);
  const assembled = useAutoTake();
  const wholeTake = useAutoTake();
  const phrase = phrases[idx]?.phrase;

  const capture = useNoteCapture(phase === 'answer' || phase === 'whole', () => {
    clearTimeout(silence.current);
    silence.current = window.setTimeout(phase === 'whole' ? finishWhole : finishPhrase, phase === 'whole' ? 2500 : Math.max(1400, msPerBeat * 2.2));
  });

  // the hand covers the tune's range
  useEffect(() => {
    const ms = whole.notes.map((n) => n.midi);
    const low = Math.min(...ms);
    setKeyOverlay({ fingers: new Map(), zones: [{ hand: 'R', low, high: Math.max(...ms), thumb: low }] });
    return () => clearKeyOverlay();
  }, [whole]);
  useEffect(() => () => { stop.current?.(); clearTimeout(silence.current); setHints([]); stopPlayback(); }, []);

  const play = (notes: { midi: number; time: number; dur: number }[], then: () => void) => {
    stop.current?.();
    stop.current = playNotes(notes, msPerBeat, 300, then);
  };
  const listen = (i = idx) => {
    const p = phrases[i];
    if (!p) return;
    setResult(null);
    setPhase('listening');
    setHints([p.phrase.startNote]);
    play(p.phrase.notes, () => {
      capture.reset();
      setPhase('answer');
    });
  };
  // whole → parts → whole: hear the full tune first
  useEffect(() => {
    if (phase !== 'intro') return;
    const t = window.setTimeout(() => play(whole.notes, () => {}), 600);
    return () => clearTimeout(t); // leaving the intro early cancels it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function finishPhrase() {
    if (!capture.notes.current.length || !phrase) return;
    const played = capture.notes.current.map((n) => ({ ...n }));
    const r = scoreEcho(phrase, played.map((n) => ({ midi: n.midi, time: n.on })));
    setResult(r);
    setLastPlayed(played);
    setTries((t) => t + 1);
    setHints([]);
    // keep a passed attempt; otherwise keep the latest try
    if (r.passed || status[idx] !== 'passed') attempts.current[idx] = played;
    setStatus((st) => st.map((x, i) => (i === idx ? (r.passed ? 'passed' : x === 'passed' ? x : 'tried') : x)));
    recordEcho(phrase.notes.length, r.passed);
    logActivity({ kind: 'ear', ref: song.id, accuracy: r.pitchCorrect / Math.max(1, r.pitchTotal), notes: phrase.notes.length });
    if (r.passed) {
      const box = document.querySelector('.ear-card')?.getBoundingClientRect();
      if (box) activeFx?.burst(box.left + box.width / 2, box.top + 60, hslToHex(145, 95, 60), 0.8);
    }
    setPhase('result');
  }

  const assemble = () => {
    const { events, filled: f } = stitchTake(phrases, attempts.current, msPerBeat);
    setFilled(f);
    setPhase('assembled');
    activeFx?.confetti(0.6);
    const t = assembled.save(`Ear · ${song.title} (put together)`, events);
    window.setTimeout(() => playEvents(t ? t.events : events, undefined, t?.id ?? -4), 700);
  };
  const nextPhrase = () => {
    setTries(0);
    if (idx + 1 >= phrases.length) return assemble();
    setIdx(idx + 1);
    listen(idx + 1);
  };
  const retry = () => listen();
  const autoAction = phase === 'intro' ? () => listen(0) : result?.passed || tries >= 3 ? nextPhrase : retry;
  const timer = useAutoAdvance(phase === 'result', autoAction, `${idx}-${tries}`);

  // ---- the whole tune, from memory
  const startWhole = () => {
    stopPlayback();
    stop.current?.();
    capture.reset();
    setResult(null);
    setHints([whole.startNote]);
    setPhase('whole');
  };
  function finishWhole() {
    const played = capture.notes.current.map((n) => ({ ...n }));
    if (played.length < Math.min(3, whole.notes.length)) return;
    clearTimeout(silence.current);
    const r = scoreEcho(whole, played.map((n) => ({ midi: n.midi, time: n.on })));
    setResult(r);
    setHints([]);
    wholeTake.save(`Ear · ${song.title} (whole)`, played);
    logActivity({ kind: 'ear', ref: `${song.id}:whole`, accuracy: r.pitchCorrect / Math.max(1, r.pitchTotal), notes: whole.notes.length });
    if (r.passed) activeFx?.confetti(1);
    setPhase('whole-result');
  }
  const wholeModel = modelEvents(whole.notes, msPerBeat);

  const dots = (
    <div className="phrase-dots" aria-label="Phrases">
      {phrases.map((p, i) => (
        <span key={i} className={`pd ${status[i] ?? ''}${i === idx && (phase === 'listening' || phase === 'answer' || phase === 'result') ? ' cur' : ''}`} title={`Bars ${p.bars[0]}–${p.bars[1]}`} />
      ))}
    </div>
  );

  return (
    <div className="round ear">
      <div className="hud">
        <button className="ghost-btn" onClick={onBack}>← Ear</button>
        <div className="hud-title">
          <span className="hud-num">Echo a song</span> {song.title}
        </div>
        <div className="hud-stats">{dots}</div>
      </div>
      <div className="ear-card">
        {phase === 'intro' && (
          <>
            <div className="ear-phase"><span className="ear-wave">🎧</span> Here's the whole tune first</div>
            <p className="ear-tip">
              Then you'll learn it by ear, {phrases.length} short phrases at a time. At the end you'll hear all your phrases put together, and then play the whole thing from memory.
            </p>
            <div className="res-actions">
              <button className="ghost-btn" onClick={() => play(whole.notes, () => {})}>▶ Hear it again</button>
              <button className="primary-btn" onClick={() => listen(0)}>Start phrase 1 →</button>
            </div>
          </>
        )}

        {(phase === 'listening' || phase === 'answer' || phase === 'result') && phrase && (
          <>
            <div className="ear-phase">
              {phase === 'listening' && <><span className="ear-wave">🎧</span> Phrase {idx + 1} of {phrases.length}: listen… starts on <b>{noteName(phrase.startNote)}</b></>}
              {phase === 'answer' && <><span className="ear-wave">🎹</span> Your turn: phrase {idx + 1} (start on the glowing key)</>}
              {phase === 'result' && result && (
                <div key={`${idx}-${tries}`} className={`ear-result ${result.passed ? 'ok' : 'bad'}`}>
                  <b>{result.passed ? 'Spot on!' : tries >= 3 ? "Let's keep going" : 'Close, have another listen'}</b>
                  <span>{result.passed || tries < 3 ? result.feedback : "We'll come back to this one: the whole-tune run at the end will show it."}</span>
                </div>
              )}
            </div>
            {phase === 'result' && result && (
              <div className="ear-notes" key={`n${idx}-${tries}`}>
                {result.perNote.map((n, i) => (
                  <div key={i} className={`ear-note ${n.ok ? 'ok' : 'bad'}`} style={{ animationDelay: `${120 + i * 70}ms` }}>
                    <b>{noteName(n.expected)}</b>
                    <small>{n.played === null ? 'missed' : n.ok ? '✓' : `you: ${noteName(n.played)}`}</small>
                  </div>
                ))}
              </div>
            )}
            <div className="res-actions">
              {phase !== 'result' && <button className="ghost-btn" onClick={() => listen()} disabled={phase === 'listening'}>▶ Listen again</button>}
              {phase === 'result' && <CompareButton phrase={phrase} played={lastPlayed} onStart={() => timer.setPaused(true)} />}
              {phase === 'result' && (
                <AutoButton
                  timer={timer}
                  onClick={autoAction}
                  label={result?.passed || tries >= 3 ? (idx + 1 >= phrases.length ? 'Put it together ♪' : 'Next phrase →') : '↻ Hear it again'}
                />
              )}
            </div>
          </>
        )}

        {phase === 'assembled' && (
          <>
            <div className="ear-phase">
              <div className="ear-result ok">
                <b>🎶 Your {song.title}, put together</b>
                <span>
                  All your phrases, one after another at the song's speed{filled ? ` (${filled} phrase${filled > 1 ? 's' : ''} you skipped filled in softly)` : ''}.
                  Listen for where it flows and where it hesitates.
                </span>
              </div>
            </div>
            <div className="res-actions">
              {assembled.take ? <HearYourself take={assembled.take} model={wholeModel} label="Hear it again" /> : <span className="ear-tip">Turn on "Record lessons automatically" in ⚙ to hear yourself.</span>}
            </div>
            <p className="ear-tip">Next step: play it <b>all the way through</b> from memory, without stopping between phrases. That's what joins the pieces into one tune.</p>
            <div className="res-actions">
              <button className="primary-btn" onClick={startWhole}>Now play it all the way through →</button>
            </div>
          </>
        )}

        {phase === 'whole' && (
          <>
            <div className="ear-phase"><span className="ear-wave">🎹</span> The whole tune, from memory: start on the glowing key and keep going</div>
            <p className="ear-tip">Don't stop to fix mistakes: keep the tune moving. It finishes when you pause for a couple of seconds.</p>
            <div className="res-actions">
              <button className="ghost-btn" onClick={finishWhole}>I'm done</button>
            </div>
          </>
        )}

        {phase === 'whole-result' && result && (
          <>
            <div className="ear-phase">
              <div className={`ear-result ${result.passed ? 'ok' : 'bad'}`}>
                <b>{result.passed ? 'You played the whole tune by ear!' : `${result.pitchCorrect} of ${result.pitchTotal} notes`}</b>
                <span>{result.feedback} · rhythm {Math.round(result.rhythmScore * 100)}%</span>
              </div>
            </div>
            <div className="res-actions">
              <HearYourself take={wholeTake.take} model={wholeModel} />
            </div>
            <div className="res-actions">
              <button className="ghost-btn" onClick={startWhole}>↻ Whole tune again</button>
              <button className="primary-btn" onClick={onBack}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function Ear() {
  const p = useProgress();
  const log = useLog();
  const nav = useNav();
  const [levelId, setLevelId] = useState<number | null>(null);
  const [first, setFirst] = useState(false);
  const [songId, setSongId] = useState<string | null>(null);
  useEffect(() => setActivity('ear'), []);
  useEffect(() => {
    if (nav?.tab === 'ear' && (nav.echoLevelId || nav.firstLesson)) {
      setFirst(!!nav.firstLesson);
      setLevelId(nav.echoLevelId ?? ECHO_LEVELS[0].id);
      consumeNav(nav.id);
    }
  }, [nav]);
  const echoSong = SONGS.find((x) => x.id === songId);
  if (echoSong) return <EarSong key={echoSong.id} song={echoSong} onBack={() => setSongId(null)} />;
  const level = ECHO_LEVELS.find((l) => l.id === levelId);
  if (level) return <EarRound key={`${level.id}-${first}`} level={level} first={first} onBack={() => { setLevelId(null); setFirst(false); }} />;
  return (
    <div className="levels">
      <h1>Ear</h1>
      <p className="sub">
        Hear a short phrase, then play it back. This builds the link between sound and keys, so you can find tunes by ear and hear what you
        read. Longest phrase you've echoed: <b>{log.echoBest ?? 0} notes</b>.
      </p>
      <div className="level-grid">
        {ECHO_LEVELS.map((l, i) => {
          const rec = p.levels[l.id];
          const open = unlocked(i);
          return (
            <button key={l.id} className={`level-card${open ? '' : ' locked'}`} disabled={!open} onClick={() => setLevelId(l.id)}>
              <div className="lc-top">
                <span className="lc-num">{i + 1}</span>
                <span className="lc-tag">{l.hand === 'R' ? 'right hand' : 'left hand'} · {l.length[0]}–{l.length[1]} notes</span>
              </div>
              <div className="lc-title">{l.title}</div>
              <div className="lc-blurb">{l.blurb}</div>
              <div className="lc-foot">
                {open ? <span className="stars">{[1, 2, 3].map((s) => <span key={s} className={s <= (rec?.stars ?? 0) ? 'on' : ''}>★</span>)}</span> : <span className="lock">🔒 Locked</span>}
                {rec?.bestScore ? <span className="lc-best">best {rec.bestScore} notes</span> : null}
              </div>
            </button>
          );
        })}
      </div>
      <h2 className="ear-h2">Echo a song</h2>
      <p className="sub">Learn a real tune by ear, phrase by phrase. At the end you'll hear your phrases put together, then play it all the way through.</p>
      <div className="level-grid">
        {ECHO_SONG_IDS.map((id) => SONGS.find((x) => x.id === id)).filter((x): x is Song => !!x).map((x) => {
          const n = songPhrases(x).length;
          const best = log.sessions.filter((se) => se.kind === 'ear' && se.ref === `${x.id}:whole`).reduce((a, se) => Math.max(a, se.accuracy ?? 0), -1);
          return (
            <button key={x.id} className="level-card song-echo" onClick={() => setSongId(x.id)}>
              <div className="lc-top">
                <span className="lc-num">♪</span>
                <span className="lc-tag">{n} phrases · right hand</span>
              </div>
              <div className="lc-title">{x.title}</div>
              <div className="lc-blurb">{x.composer}</div>
              <div className="lc-foot">{best >= 0 ? <span className="lc-best">whole tune best {Math.round(best * 100)}%</span> : <span className="lc-best">not tried yet</span>}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
