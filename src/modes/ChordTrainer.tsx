import { useEffect, useMemo, useRef, useState } from 'react';
import { setNoteGate } from '../audio/gate';
import { activeFx, hslToHex } from '../fx/fxStage';
import { noteBus } from '../midi/noteBus';
import { noteName, pitchNameInKey } from '../music/pitch';
import { QUALITIES, analyzeSong, matchesChord, rootPositionVoicing as rootVoicing, spellChord } from '../notation/chords';
import type { ChordSegment, ChordSymbol, QualityId } from '../notation/chords.types';
import { secondsAt } from '../player/playback';
import { HandDiagram } from '../render/HandDiagram';
import { clearKeyOverlay, clearMarks, flashKey, setHints, setKeyOverlay } from '../state/keyMarks';
import type { Song } from '../songs/types';
import './chords.css';

/**
 * Chord Trainer: finds the chords in a song and teaches them.
 *  Learn      : each chord with a picture; play it to move on.
 *  Quiz       : just the name; the picture shows after a mistake.
 *  Play along : play the song's chords in order while the app plays the melody.
 */

type Mode = 'learn' | 'quiz' | 'along';

/** Right-hand chord shapes start in the octave from middle C up (root C4..B4). */
const rootPositionVoicing = (c: ChordSymbol, _near?: number) => rootVoicing(c, 71);

/** Basic triad for beginners: 7ths, 6ths, add9 and sus become plain major/minor; inversions go to root position. */
const SIMPLE: Partial<Record<QualityId, QualityId>> = {
  '7': 'maj', maj7: 'maj', '6': 'maj', add9: 'maj', sus2: 'maj', sus4: 'maj', '5': 'maj',
  m7: 'min', m6: 'min', m7b5: 'dim', dim7: 'dim',
};
function simplify(c: ChordSymbol, keySig: string): ChordSymbol {
  const q = SIMPLE[c.quality] ?? c.quality;
  return spellChord(c.root, q, c.root, keySig);
}

/** Fingers for a right-hand close voicing: 1-3-5 for triads, 1-2-3-5 for four notes. */
const rhFingers = (n: number): (1 | 2 | 3 | 4 | 5)[] => (n <= 2 ? [1, 5] : n === 3 ? [1, 3, 5] : n === 4 ? [1, 2, 3, 5] : [1, 2, 3, 4, 5]);

function ChordPicture({ chord, compact }: { chord: ChordSymbol; compact?: boolean }) {
  const voicing = rootPositionVoicing(chord, 60);
  const fingers = rhFingers(voicing.length);
  const d = {
    label: compact ? '' : `Right hand, root position: ${voicing.map((m) => noteName(m)).join(' ')}`,
    fingers: voicing.map((m, i) => ({ note: noteName(m), hand: 'R' as const, finger: fingers[i] })),
  };
  return <HandDiagram d={d} />;
}

function playChord(midis: number[], ms = 1100) {
  midis.forEach((m, i) => window.setTimeout(() => noteBus.noteOn(m, 0.65, 'playback'), i * 35));
  window.setTimeout(() => midis.forEach((m) => noteBus.noteOff(m, 'playback')), ms);
}

type TrainerProps = { song: Song; onBack: () => void; onSheet: () => void; onFalling: () => void };
type Analysis = ReturnType<typeof analyzeSong>;

export function ChordTrainer(props: TrainerProps) {
  const { song } = props;
  const [result, setResult] = useState<{ song: Song; analysis: Analysis } | null>(null);

  useEffect(() => {
    let worker: Worker | undefined;
    const finish = (analysis: Analysis) => {
      worker?.terminate();
      setResult({ song, analysis });
    };
    // Keep the trainer available when workers are blocked or fail to load.
    const fallback = () => finish(analyzeSong(song));
    try {
      worker = new Worker(new URL('../notation/chords.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Analysis>) => finish(data);
      worker.onerror = fallback;
      worker.onmessageerror = fallback;
      worker.postMessage(song);
    } catch {
      fallback();
    }
    return () => worker?.terminate();
  }, [song]);

  if (result?.song !== song) {
    return (
      <div className="chordtrainer">
        <div className="ss-bar">
          <button className="ghost-btn" onClick={props.onBack}>← Songs</button>
          <span role="status">Finding chords in {song.title}…</span>
        </div>
      </div>
    );
  }
  return <Trainer {...props} {...result.analysis} />;
}

function Trainer({ song, onBack, onSheet, onFalling, keySig, segments }: TrainerProps & Analysis) {
  const [simple, setSimple] = useState(true);
  const progression = useMemo(() => {
    const out: (ChordSegment & { chord: ChordSymbol })[] = [];
    for (const s of segments) {
      if (!s.chord) continue;
      const chord = simple ? simplify(s.chord, keySig) : s.chord;
      const last = out[out.length - 1];
      if (last && last.chord.name === chord.name && last.toBeat >= s.fromBeat - 1e-6) last.toBeat = s.toBeat; // merge repeats
      else out.push({ ...s, chord });
    }
    return out;
  }, [segments, simple, keySig]);
  const unique = useMemo(() => {
    const m = new Map<string, { chord: ChordSymbol; count: number }>();
    for (const s of progression) {
      const e = m.get(s.chord.name);
      if (e) e.count++;
      else m.set(s.chord.name, { chord: s.chord, count: 1 });
    }
    // most-used first: those are the chords that make up the song
    return [...m.values()].sort((a, b) => b.count - a.count);
  }, [progression]);

  const [mode, setMode] = useState<Mode>('learn');
  const [idx, setIdx] = useState(0); // learn: index into unique; along: index into progression
  const [quizChord, setQuizChord] = useState<ChordSymbol | null>(null);
  const [reveal, setReveal] = useState(false);
  const [melody, setMelody] = useState(true);
  const [msg, setMsg] = useState<{ text: string; kind: 'good' | 'bad'; id: number } | null>(null);
  const [streak, setStreak] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const held = useRef(new Set<number>());
  const solved = useRef(false);
  const timers = useRef<number[]>([]);
  const sounding = useRef(new Set<number>());

  const stopMelody = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    sounding.current.forEach((m) => noteBus.noteOff(m, 'playback'));
    sounding.current.clear();
  };

  const pickQuiz = (avoid?: string) => {
    if (!unique.length) return;
    const pool = unique.length > 1 ? unique.filter((u) => u.chord.name !== avoid) : unique;
    setQuizChord(pool[Math.floor(Math.random() * pool.length)].chord);
    setReveal(false);
  };

  // reset when mode/song changes
  useEffect(() => {
    stopMelody();
    setIdx(0);
    setMsg(null);
    setStreak(0);
    setDoneCount(0);
    solved.current = false;
    if (mode === 'quiz') pickQuiz();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, song, simple]);
  useEffect(() => () => { stopMelody(); clearMarks(); clearKeyOverlay(); }, []);

  const target: ChordSymbol | null =
    mode === 'learn' ? unique[idx % Math.max(1, unique.length)]?.chord ?? null
    : mode === 'quiz' ? quizChord
    : progression[idx]?.chord ?? null;
  const showPicture = mode !== 'quiz' || reveal;

  // glowing keys + finger badges for the target chord (root position near middle C)
  useEffect(() => {
    if (!target || !showPicture) {
      setHints([]);
      clearKeyOverlay();
      return;
    }
    const v = rootPositionVoicing(target, 60);
    const f = rhFingers(v.length);
    setHints(v, new Map(v.map((m) => [m, 'hintR' as const])));
    setKeyOverlay({ fingers: new Map(v.map((m, i) => [m, { finger: f[i], hand: 'R' as const }])), zones: [{ hand: 'R', low: v[0], high: v[v.length - 1], thumb: v[0] }] });
  }, [target, showPicture]);

  // play the melody (right hand of the song) across a segment while you hold the chord
  const playSegmentMelody = (seg: ChordSegment) => {
    if (!melody) return;
    const t0 = secondsAt(song, seg.fromBeat);
    for (const n of song.notes) {
      if (n.hand !== 'R' || n.time < seg.fromBeat - 0.01 || n.time >= seg.toBeat - 0.01) continue;
      const delay = (secondsAt(song, n.time) - t0) * 1000;
      const dur = Math.max(0.1, secondsAt(song, Math.min(n.time + n.dur, seg.toBeat)) - secondsAt(song, n.time)) * 1000;
      timers.current.push(
        window.setTimeout(() => {
          if (sounding.current.has(n.midi)) noteBus.noteOff(n.midi, 'playback');
          noteBus.noteOn(n.midi, n.vel ?? 0.7, 'playback');
          sounding.current.add(n.midi);
        }, delay),
        window.setTimeout(() => {
          if (sounding.current.delete(n.midi)) noteBus.noteOff(n.midi, 'playback');
        }, delay + dur),
      );
    }
  };

  // judge what you play (your keys only, not the app's melody)
  useEffect(
    () =>
      noteBus.subscribe((e) => {
        if (e.source === 'playback' || e.type === 'sustain') return;
        if (e.type === 'off') {
          held.current.delete(e.note);
          if (held.current.size === 0) solved.current = false; // let go: ready for the next chord
          return;
        }
        held.current.add(e.note);
        if (!target || solved.current) return;
        const res = matchesChord(held.current, target);
        if (res === 'wrong') {
          flashKey(e.note, 'bad', 450);
          const name = pitchNameInKey(e.note, keySig);
          setMsg({ text: `${name} isn't in ${target.name} (${target.noteNames.join(' ')})`, kind: 'bad', id: performance.now() });
          setStreak(0);
          if (mode === 'quiz') setReveal(true);
        } else if (res === 'partial') {
          flashKey(e.note, 'good');
        } else {
          solved.current = true;
          held.current.forEach((m) => flashKey(m, 'good'));
          const r = document.querySelector('.ct-target')?.getBoundingClientRect();
          if (r) activeFx?.burst(r.left + r.width / 2, r.top + r.height / 2, hslToHex(145, 95, 60), 1);
          setStreak((s) => s + 1);
          setDoneCount((c) => c + 1);
          setMsg({ text: `${target.name} ✓`, kind: 'good', id: performance.now() });
          if (mode === 'learn') setIdx((i) => i + 1);
          else if (mode === 'quiz') pickQuiz(target.name);
          else {
            const seg = progression[idx];
            stopMelody();
            playSegmentMelody(seg);
            setIdx((i) => (i + 1 >= progression.length ? 0 : i + 1));
          }
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target, mode, idx, keySig, progression, melody],
  );

  // "mute wrong notes": any octave of a chord tone is right
  useEffect(() => {
    if (!target) return;
    return setNoteGate((n) => target.pcs.includes(n % 12));
  }, [target]);

  const q = target ? QUALITIES[target.quality] : null;
  const bar = (beat: number) => Math.floor(beat / song.beatsPerBar) + 1;

  return (
    <div className="chordtrainer">
      <div className="ss-bar">
        <button className="ghost-btn" onClick={onBack}>← Songs</button>
        <div className="tp-title">
          <b>{song.title}</b>
          <span>
            {song.composer} · key of {keySig.replace('b', '♭').replace('#', '♯')} · {unique.length} different chords
          </span>
        </div>
        <div className="seg">
          <button onClick={onFalling}>Falling notes</button>
          <button onClick={onSheet}>Sheet music</button>
          <button className="sel">Chords</button>
        </div>
        <div className="seg big">
          <button className={mode === 'learn' ? 'sel' : ''} onClick={() => setMode('learn')}>📖 Learn</button>
          <button className={mode === 'quiz' ? 'sel' : ''} onClick={() => setMode('quiz')}>❓ Quiz</button>
          <button className={mode === 'along' ? 'sel' : ''} onClick={() => setMode('along')}>🎶 Play along</button>
        </div>
      </div>

      {unique.length === 0 ? (
        <div className="ct-empty">No clear chords found in this song. It may be a melody on its own.</div>
      ) : (
        <div className="ct-main">
          <div className="ct-target">
            <div className="ct-kicker">
              {mode === 'learn' && `Chord ${(idx % unique.length) + 1} of ${unique.length}`}
              {mode === 'quiz' && `Quiz · streak ${streak}`}
              {mode === 'along' && progression[idx] && `Bar ${bar(progression[idx].fromBeat)} · chord ${idx + 1} of ${progression.length}`}
            </div>
            <div className="ct-name">{target?.name}</div>
            {target && q && (
              <>
                <div className="ct-quality">
                  {pitchNameInKey(target.root, keySig)} {q.label}
                  {target.bass !== target.root && <> with {pitchNameInKey(target.bass, keySig)} in the bass</>}
                </div>
                {showPicture ? (
                  <>
                    <div className="ct-notes">
                      {target.noteNames.map((n) => (
                        <span key={n} className="chip">{n}</span>
                      ))}
                    </div>
                    <div className="ct-recipe">Recipe: {q.recipe}</div>
                    <ChordPicture chord={target} />
                  </>
                ) : (
                  <button className="ghost-btn" onClick={() => setReveal(true)}>Show me</button>
                )}
                <div className="ct-actions">
                  <button className="ghost-btn" onClick={() => playChord(rootPositionVoicing(target, 60))}>🔊 Hear it</button>
                  {mode === 'along' && (
                    <label className="check">
                      <input type="checkbox" checked={melody} onChange={(e) => setMelody(e.target.checked)} /> App plays the melody
                    </label>
                  )}
                </div>
                <p className="ct-help">
                  {mode === 'along'
                    ? 'Play the chord (any octave, any order), and the app plays the melody for that part of the song. Let go, then play the next one.'
                    : 'Play these notes together, in any octave and any order. Let go after each chord.'}
                </p>
              </>
            )}
            <div className="feedback">
              {msg && <div key={msg.id} className={`fb ${msg.kind}`}>{msg.text}</div>}
            </div>
          </div>

          <div className="ct-side">
            <label className="check ct-simple" title="Turn 7ths, sus, add9 and inversions into plain major/minor chords. Best while learning.">
              <input type="checkbox" checked={simple} onChange={(e) => setSimple(e.target.checked)} /> Simple chords
            </label>
            <h3>Chords in this song (most used first)</h3>
            <div className="ct-cards">
              {unique.map((u, i) => (
                <button
                  key={u.chord.name}
                  className={`ct-card${target?.name === u.chord.name ? ' cur' : ''}`}
                  onClick={() => {
                    playChord(rootPositionVoicing(u.chord, 60));
                    if (mode === 'learn') { setIdx(i); solved.current = false; }
                  }}
                  title="Hear it"
                >
                  <b>{u.chord.name}</b>
                  <span>{u.chord.noteNames.join(' ')}</span>
                  <small>{u.count}× in the song</small>
                </button>
              ))}
            </div>
            <h3>Progression</h3>
            <div className="ct-prog">
              {progression.map((s, i) => (
                <button
                  key={i}
                  className={`ct-step${mode === 'along' && i === idx ? ' cur' : ''}${mode === 'along' && i < idx ? ' done' : ''}`}
                  onClick={() => { setMode('along'); setIdx(i); solved.current = false; stopMelody(); }}
                  title={`Bar ${bar(s.fromBeat)}: start playing along from here`}
                >
                  <small>{bar(s.fromBeat)}</small>
                  {s.chord.name}
                </button>
              ))}
            </div>
            {doneCount > 0 && <p className="ct-count">{doneCount} chords played</p>}
          </div>
        </div>
      )}
    </div>
  );
}
