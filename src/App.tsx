import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { startAudio } from './audio/piano';
import { FxStage } from './fx/fxStage';
import { midiService } from './midi/midiService';
import { noteBus } from './midi/noteBus';
import { getQwertyBase, installQwerty, onOctaveChange } from './midi/qwerty';
import { noteName, octaveOf } from './music/pitch';
import { Player } from './modes/Player';
import { Rhythm } from './modes/Rhythm';
import { ACCOMP_STYLES, accompanist, isRhythmic } from './audio/accompany';
import { QUALITIES, spellChord } from './notation/chords';
import type { ChordSymbol } from './notation/chords.types';
import { INVERSION_NAMES, identifyChord, intervalName } from './notation/identify';
import { SightReading } from './modes/SightReading';
import { Today } from './modes/Today';
import { SightRead } from './modes/SightRead';
import { Ear } from './modes/Ear';
import { Touch } from './modes/Touch';
import { deleteTake, keepTake, playTake, startRecording, stopPlayback, stopRecording, useRecorder } from './audio/recorder';
import { onBreakDue } from './state/activity';
import { installActivityTracker, setActivity } from './state/activity';
import { type Tab, useNav } from './state/nav';
import { PianoKeyboard, keyRect } from './render/PianoKeyboard';
import { useKeyMarks, useKeyOverlay } from './state/keyMarks';
import { playerLevel, useProgress } from './state/progress';
import { ZOOM_MAX, ZOOM_MIN, stepZoom, updateSettings, useSettings } from './state/settings';
import './app.css';

function useMidi() {
  return useSyncExternalStore(midiService.subscribe, midiService.getState);
}

function StartScreen({ onStart }: { onStart: () => void }) {
  const [loading, setLoading] = useState(false);
  return (
    <div className="start">
      <h1 className="logo">
        Piano<span>man</span>
      </h1>
      <p className="tagline">Learn to read music by playing it.</p>
      <button
        className="big-btn"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          await Promise.all([startAudio(), midiService.init()]);
          onStart();
        }}
      >
        {loading ? 'Tuning the piano…' : 'Start'}
      </button>
      <p className="hint">Plug in your Casio over USB, then press Start. Chrome will ask to use MIDI devices: allow it.</p>
    </div>
  );
}

function DeviceStatus() {
  const midi = useMidi();
  const label =
    midi.status === 'connected' ? midi.deviceName
    : midi.status === 'no-device' ? 'No keyboard found: plug in your Casio'
    : midi.status === 'denied' ? 'MIDI access blocked: allow it in Chrome site settings'
    : midi.status === 'unsupported' ? 'This browser has no Web MIDI: use Chrome'
    : 'Connecting…';
  return (
    <div className={`pill ${midi.status === 'connected' ? 'ok' : 'warn'}`}>
      <span className="dot" />
      {label}
      {midi.inputs.length > 1 && (
        <select value={midi.activeId ?? ''} onChange={(e) => midiService.select(e.target.value)} title="Choose which MIDI keyboard to use">
          {midi.inputs.map((i) => (
            <option key={i.id} value={i.id}>{i.name}</option>
          ))}
        </select>
      )}
    </div>
  );
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  const midi = useMidi();
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>Settings</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
      </div>

      <label className="row">
        <span>Sound for the Casio's keys</span>
        <div className="seg">
          <button className={s.soundSource === 'pc' ? 'sel' : ''} onClick={() => updateSettings({ soundSource: 'pc' })}>PC speakers</button>
          <button className={s.soundSource === 'casio' ? 'sel' : ''} onClick={() => updateSettings({ soundSource: 'casio' })}>Casio only</button>
        </div>
      </label>

      {midi.canSetLocalControl && (
        <div className="row">
          <span>
            Casio's own speaker
            <small>Turn it off to hear only the PC piano (sends "Local Control off").</small>
          </span>
          <button className="toggle" onClick={() => midiService.setLocalControl(midi.localControlOff)}>
            {midi.localControlOff ? 'Off: turn back on' : 'On: turn off'}
          </button>
        </div>
      )}

      <label className="row">
        <span>
          Fade hints as you learn
          <small>Glowing keys, letter names and finger numbers disappear for notes you've mastered, and come back after a mistake or a pause.</small>
        </span>
        <input type="checkbox" checked={s.hintFade} onChange={(e) => updateSettings({ hintFade: e.target.checked })} />
      </label>

      <label className="row">
        <span>
          Mute wrong notes
          <small>While practising, only correct notes play through the PC speakers. (Turn the Casio's own speaker down too, or it will still play them.)</small>
        </span>
        <input type="checkbox" checked={s.muteWrong} onChange={(e) => updateSettings({ muteWrong: e.target.checked })} />
      </label>

      <label className="row">
        <span>
          Record lessons automatically
          <small>Each sight-read, performance, ear, touch and rhythm round is captured so you can press 🎧 Hear yourself afterwards. Only the keys you press, kept in memory; ☆ saves one.</small>
        </span>
        <input type="checkbox" checked={s.autoRecord} onChange={(e) => updateSettings({ autoRecord: e.target.checked })} />
      </label>

      <label className="row">
        <span>Piano volume</span>
        <input type="range" min={0} max={1} step={0.01} value={s.pianoVolume} onChange={(e) => updateSettings({ pianoVolume: +e.target.value })} />
      </label>

      <label className="row">
        <span>Key labels</span>
        <div className="seg">
          {(['all', 'c', 'off'] as const).map((m) => (
            <button key={m} className={s.labels === m ? 'sel' : ''} onClick={() => updateSettings({ labels: m })}>
              {m === 'all' ? 'All' : m === 'c' ? 'C only' : 'None'}
            </button>
          ))}
        </div>
      </label>

      <label className="row">
        <span>
          Note-name hints
          <small>Auto: on for the first levels, then only after a mistake or a pause.</small>
        </span>
        <div className="seg">
          {(['auto', 'always', 'never'] as const).map((m) => (
            <button key={m} className={s.hints === m ? 'sel' : ''} onClick={() => updateSettings({ hints: m })}>
              {m[0].toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      </label>

      <div className="row">
        <span>Sheet music size</span>
        <div className="seg">
          <button disabled={s.sheetZoom <= ZOOM_MIN} onClick={() => stepZoom(-1)}>−</button>
          <button className="sel" style={{ minWidth: 56 }}>{Math.round(s.sheetZoom * 100)}%</button>
          <button disabled={s.sheetZoom >= ZOOM_MAX} onClick={() => stepZoom(1)}>+</button>
        </div>
      </div>

      <label className="row">
        <span>
          Finger numbers &amp; hand position
          <small>Suggested finger on each glowing key, and a band showing where each hand rests.</small>
        </span>
        <input type="checkbox" checked={s.showFingers} onChange={(e) => updateSettings({ showFingers: e.target.checked })} />
      </label>

      <label className="row">
        <span>Reduced motion</span>
        <input type="checkbox" checked={s.reducedMotion} onChange={(e) => updateSettings({ reducedMotion: e.target.checked })} />
      </label>

      <div className="keys-help">
        <b>No keyboard plugged in?</b> Play with your computer: <kbd>A</kbd>–<kbd>;</kbd> are white keys, <kbd>W E T Y U O P</kbd> black keys,
        <kbd>Z</kbd>/<kbd>X</kbd> change octave, <kbd>Space</kbd> holds sustain. You can also click or drag across the keys on screen.
      </div>
    </div>
  );
}

/** Big readout of what's being played, plus a range check for the keyboard. */
/** Keys you're holding (not the app's own playback, like the chord-mode bass). */
function useUserHeld(): number[] {
  const [held, setHeld] = useState<number[]>([]);
  useEffect(() => {
    const set = new Set<number>();
    return noteBus.subscribe((e) => {
      if (e.source === 'playback' || e.type === 'sustain') return;
      if (e.type === 'on') set.add(e.note);
      else set.delete(e.note);
      setHeld([...set].sort((a, b) => a - b));
    });
  }, []);
  return held;
}

/** Chord mode: hold a chord, the app plays a matching bass part. */
function ChordModePanel({ held }: { held: number[] }) {
  const s = useSettings();
  const lastChord = useRef<ChordSymbol | null>(null);
  const [playing, setPlaying] = useState<ChordSymbol | null>(null);

  useEffect(() => accompanist.setStyle(s.accompStyle), [s.accompStyle]);
  useEffect(() => accompanist.setTempo(s.accompBpm), [s.accompBpm]);
  useEffect(() => () => accompanist.stop(), []);
  useEffect(() => {
    if (!s.accompOn) {
      accompanist.stop();
      setPlaying(null);
      return;
    }
    if (!held.length) {
      lastChord.current = null;
      accompanist.setChord(null);
      setPlaying(null);
      return;
    }
    let chord = identifyChord(held)?.chord ?? null;
    if (!chord && s.accompOneKey && new Set(held.map((m) => m % 12)).size === 1) {
      const pc = held[0] % 12;
      chord = spellChord(pc, 'maj', pc, [1, 3, 6, 8, 10].includes(pc) ? 'Eb' : 'C');
    }
    // two keys or an unknown cluster: keep the chord you had while you're still holding keys
    chord = chord ?? lastChord.current;
    lastChord.current = chord;
    accompanist.setChord(chord);
    setPlaying(chord);
  }, [held, s.accompOn, s.accompOneKey]);

  const style = ACCOMP_STYLES.find((x) => x.id === s.accompStyle)!;
  return (
    <div className={`chord-mode${s.accompOn ? ' on' : ''}`}>
      <label className="cm-toggle">
        <input type="checkbox" checked={s.accompOn} onChange={(e) => updateSettings({ accompOn: e.target.checked })} />
        <b>Chord mode</b>
        <span>{s.accompOn ? (playing ? `playing ${playing.name} in the bass` : 'hold a chord with your right hand') : 'play a chord, get a matching bass part'}</span>
      </label>
      {s.accompOn && (
        <>
          <div className="cm-styles">
            {ACCOMP_STYLES.map((x) => (
              <button key={x.id} className={x.id === s.accompStyle ? 'sel' : ''} title={x.hint} onClick={() => updateSettings({ accompStyle: x.id })}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="cm-row">
            <span className="cm-hint">{style.hint}</span>
            {isRhythmic(s.accompStyle) && (
              <label className="tp-speed">
                <span>Tempo {s.accompBpm} bpm</span>
                <input type="range" min={50} max={180} step={2} value={s.accompBpm} onChange={(e) => updateSettings({ accompBpm: +e.target.value })} />
              </label>
            )}
            <label className="check" title="A single key plays that key's major chord in the bass">
              <input type="checkbox" checked={s.accompOneKey} onChange={(e) => updateSettings({ accompOneKey: e.target.checked })} /> One key = chord
            </label>
          </div>
        </>
      )}
    </div>
  );
}

function NowPlaying() {
  const held = useUserHeld();
  const [count, setCount] = useState(0);
  const [range, setRange] = useState<{ lo: number; hi: number } | null>(null);
  // the fullest set of keys held since you last let go of everything (kept, faded, after release)
  const [peak, setPeak] = useState<number[]>([]);
  const released = useRef(true);

  useEffect(
    () =>
      noteBus.subscribe((e) => {
        if (e.type !== 'on' || e.source === 'playback') return;
        setCount((c) => c + 1);
        if (e.source === 'midi') {
          setRange((r) => (r ? { lo: Math.min(r.lo, e.note), hi: Math.max(r.hi, e.note) } : { lo: e.note, hi: e.note }));
        }
      }),
    [],
  );

  useEffect(() => {
    if (held.length === 0) {
      released.current = true;
      return;
    }
    setPeak((p) => {
      const next = released.current || held.length >= p.length ? held : p;
      released.current = false;
      return next;
    });
  }, [held]);

  const live = held.length > 0;
  const shown = live ? held : peak;
  const id = identifyChord(shown);
  const interval = id ? null : intervalName(shown);
  // spell the notes the way the chord spells them (A♭ C E♭, not G♯ C D♯)
  const spell = (n: number) => {
    if (id) {
      const i = id.chord.pcs.indexOf(((n % 12) + 12) % 12);
      if (i >= 0) return id.chord.noteNames[i];
    }
    return noteName(n).replace(/\d+$/, '').replace('#', '♯');
  };
  const q = id ? QUALITIES[id.chord.quality] : null;

  return (
    <div className="now">
      {shown.length === 0 ? (
        <div className="now-empty">Play something on your Casio ✨</div>
      ) : (
        <>
          <div className={`now-notes ${live ? 'live' : ''}`}>
            {shown.map((n) => (
              <span key={n} className="now-note">
                {spell(n)}
                <sub>{octaveOf(n)}</sub>
              </span>
            ))}
          </div>
          {id && q && (
            <div className={`now-chord ${live ? 'live' : ''}`}>
              <b>{id.chord.name}</b>
              <span>
                {id.chord.noteNames[0]} {q.label}
                {id.chord.bass !== id.chord.root && <> · {spell(shown[0])} in the bass</>} · {INVERSION_NAMES[id.inversion]}
              </span>
            </div>
          )}
          {interval && (
            <div className={`now-chord ${live ? 'live' : ''}`}>
              <span>{interval}</span>
            </div>
          )}
        </>
      )}
      <div className="now-meta">
        <span>{count} notes played</span>
        {range && (
          <span>
            Casio range seen: {noteName(range.lo)} – {noteName(range.hi)}
          </span>
        )}
      </div>
      <ChordModePanel held={held} />
    </div>
  );
}

function SustainToggle() {
  const [on, setOn] = useState(false);
  useEffect(
    () =>
      noteBus.subscribe((e) => {
        if (e.type === 'sustain') setOn(e.down);
      }),
    [],
  );
  return (
    <button
      className={`toggle sustain ${on ? 'active' : ''}`}
      onClick={() => noteBus.sustain(!on, 'virtual')}
      title="Let notes ring after you let go (like a sustain pedal). Space bar also works."
    >
      Sustain {on ? 'on' : 'off'}
    </button>
  );
}

function OctaveBadge() {
  const [base, setBase] = useState(getQwertyBase());
  useEffect(() => onOctaveChange(setBase), []);
  return <span className="octave">Computer keys: {noteName(base)}</span>;
}


/** Record yourself from any screen and listen back. */
function RecorderControls() {
  const r = useRecorder();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!r.recording) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [r.recording]);
  const secs = Math.floor((now - r.startedAt) / 1000);
  return (
    <div className="rec">
      {r.recording ? (
        <button className="rec-btn on" onClick={() => { stopRecording(); setOpen(true); }} title="Stop recording">
          ■ {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
        </button>
      ) : (
        <button className="rec-btn" onClick={() => startRecording()} title="Record what you play, then listen back">● Rec</button>
      )}
      {r.takes.length > 0 && (
        <button className="icon-btn small" onClick={() => setOpen((o) => !o)} title="Your recordings">🎧</button>
      )}
      {open && r.takes.length > 0 && (
        <div className="takes">
          <b>Listen back</b>
          <p>Listen for: steady beat, notes held for their full length, melody louder than the accompaniment.</p>
          {r.takes.map((t) => (
            <div key={t.id} className="take">
              <span>{t.kept && <span className="kept-star">★ </span>}{t.label} · {Math.round(t.durationMs / 1000)}s</span>
              {r.playingId === t.id ? (
                <button className="ghost-btn" onClick={() => stopPlayback()}>■ Stop</button>
              ) : (
                <button className="ghost-btn" onClick={() => playTake(t.id)}>▶ Play</button>
              )}
              <button className="ghost-btn icon" onClick={() => keepTake(t.id, !t.kept)} title={t.kept ? 'Un-save' : 'Keep (saved between visits)'}>{t.kept ? '★' : '☆'}</button>
              <button className="sc-remove" onClick={() => deleteTake(t.id)} title="Delete">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** After 25 minutes of continuous playing, suggest a short break. */
function BreakToast() {
  const [mins, setMins] = useState<number | null>(null);
  useEffect(() => onBreakDue((m) => setMins(m)), []);
  if (mins === null) return null;
  return (
    <div className="toast">
      <b>Time for a short break ☕</b>
      <span>You've played for {mins} minutes. Rest your hands for 3–5 minutes: it helps you play comfortably for longer.</span>
      <button className="ghost-btn" onClick={() => setMins(null)}>OK</button>
    </div>
  );
}

function XpBadge() {
  const p = useProgress();
  const { lvl, into, need } = playerLevel(p.xp);
  return (
    <div className="xp" title={`${p.xp} XP total`}>
      <span className="xp-lvl">Lv {lvl}</span>
      <span className="xp-bar"><span style={{ width: `${(into / need) * 100}%` }} /></span>
    </div>
  );
}

function Shell() {
  const s = useSettings();
  const marks = useKeyMarks();
  const overlay = useKeyOverlay();
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('pianoman.tab') as Tab) ?? 'today');
  // the daily plan (and other screens) can switch tabs
  const nav = useNav();
  useEffect(() => {
    if (nav) setTab(nav.tab);
  }, [nav?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => installActivityTracker(), []);
  useEffect(() => {
    if (tab === 'free') setActivity('free');
  }, [tab]);
  const [showSettings, setShowSettings] = useState(false);
  const fxHost = useRef<HTMLDivElement>(null);

  useEffect(() => localStorage.setItem('pianoman.tab', tab), [tab]);
  useEffect(() => installQwerty(), []);
  useEffect(() => {
    const fx = new FxStage(keyRect);
    fx.mount(fxHost.current!);
    return () => fx.destroy();
  }, [s.reducedMotion]);

  return (
    <div className="stage">
      <div className="bg" />
      <div className="fx" ref={fxHost} />
      <header className="top">
        <div className="logo small">
          Piano<span>man</span>
        </div>
        <nav className="tabs">
          {(
            [
              ['today', 'Today', 'Your practice plan and progress'],
              ['read', 'Notes', 'Find notes on the staff: landmarks, octaves, the music waits for you'],
              ['sightread', 'Sight-read', 'Play new music at a steady pulse without stopping'],
              ['rhythm', 'Rhythm', 'Tap rhythms in time'],
              ['ear', 'Ear', 'Hear a phrase, play it back'],
              ['touch', 'Touch', 'Loud and soft, smooth and detached'],
              ['songs', 'Songs', 'Learn real pieces'],
              ['free', 'Free Play', 'Play anything; chord names and chord mode'],
            ] as [Tab, string, string][]
          ).map(([id, label, hint]) => (
            <button key={id} className={tab === id ? 'sel' : ''} onClick={() => setTab(id)} title={hint}>
              {label}
            </button>
          ))}
        </nav>
        <DeviceStatus />
        <div className="top-right">
          <RecorderControls />
          <XpBadge />
          <OctaveBadge />
          <SustainToggle />
          <button className="icon-btn" onClick={() => setShowSettings((v) => !v)} aria-label="Settings">⚙</button>
        </div>
      </header>
      <main className="center">
        {tab === 'today' ? <Today /> : tab === 'free' ? <NowPlaying /> : tab === 'songs' ? <Player /> : tab === 'rhythm' ? <Rhythm />
          : tab === 'sightread' ? <SightRead /> : tab === 'ear' ? <Ear /> : tab === 'touch' ? <Touch /> : <SightReading />}
      </main>
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
      <BreakToast />
      <footer className="bottom">
        <PianoKeyboard labels={s.labels} marks={marks} overlay={overlay} />
      </footer>
    </div>
  );
}

export default function App() {
  const [started, setStarted] = useState(false);
  return started ? <Shell /> : <StartScreen onStart={() => setStarted(true)} />;
}
