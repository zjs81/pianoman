import { useCallback, useEffect, useRef, useState } from 'react';
import { setNoteGate } from '../audio/gate';
import { TempoJudge, type Expected, type Grade } from '../engine/timing';
import { noteBus } from '../midi/noteBus';
import { describeMiss } from '../music/pitch';
import { playback, secondsAt } from '../player/playback';
import type { BeatState } from '../render/ScoreView';
import { flashKey, setHints } from '../state/keyMarks';
import { logActivity } from '../state/practiceLog';
import type { Hand, Song } from '../songs/types';

/**
 * "Play in time" for song practice: the music moves at tempo (with a count-in bar and an
 * optional metronome), the hands you're practising are muted so you play them, the other
 * hand plays along, and every note is judged early / on time / late.
 */

export interface InTimeSummary {
  accuracy: number;
  stars: 0 | 1 | 2 | 3;
  tendency: 'early' | 'late' | 'steady';
  meanDelta: number;
  perfect: number;
  good: number;
  ok: number;
  miss: number;
  extra: number;
}

interface Opts {
  active: boolean;
  song: Song;
  hands: Record<Hand, boolean>;
  fromBar: number;
  toBar: number;
  accompany: boolean;
  latencyMs: number;
  metronome: boolean;
  hints: boolean;
  keySig: string;
  muteWrong: boolean;
  /** how the run is logged: a performance run, or a first read of music you haven't practised */
  logMode?: 'performance' | 'firstread';
  /** the next run is a cold check (first attempt on a later day, no warm-up) */
  cold?: boolean;
}

const GRADE_TEXT: Record<Grade, string> = { perfect: 'Perfect!', good: 'Good', ok: 'OK', miss: 'Missed' };

export function useInTime(o: Opts) {
  const [phase, setPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [states, setStates] = useState<Map<number, BeatState>>(new Map());
  const [msg, setMsg] = useState<{ text: string; kind: 'good' | 'bad'; id: number } | null>(null);
  const [summary, setSummary] = useState<InTimeSummary | null>(null);
  const judge = useRef<TempoJudge | null>(null);
  const beatOf = useRef<number[]>([]); // expected id -> beat
  const optsRef = useRef(o);
  optsRef.current = o;

  /** Real milliseconds from the song start to a beat, at the current speed. */
  const ms = useCallback((beat: number) => (secondsAt(o.song, beat) * 1000) / playback.getState().speed, [o.song]);

  const cleanup = useCallback(() => {
    playback.setClick(false);
    playback.setRange(null, null);
    playback.setHand('L', true);
    playback.setHand('R', true);
    setHints([]);
  }, []);

  const stop = useCallback(() => {
    playback.pause();
    cleanup();
    judge.current = null;
    setPhase('ready');
  }, [cleanup]);

  const start = useCallback(() => {
    const { song, hands, fromBar, toBar, accompany, latencyMs, metronome } = optsRef.current;
    const bpb = song.beatsPerBar;
    const from = (fromBar - 1) * bpb;
    const to = toBar * bpb;
    if (playback.getState().song !== song) playback.load(song);
    playback.setRange(from, to);
    playback.setLoop(false);
    // you play the practised hands; the app plays the other one (if wanted)
    playback.setHand('L', !hands.L && accompany);
    playback.setHand('R', !hands.R && accompany);
    playback.setClick(metronome);
    playback.seek(from - bpb); // one bar count-in
    const notes = song.notes.filter((n) => hands[n.hand] && n.time >= from - 1e-6 && n.time < to - 1e-6);
    beatOf.current = notes.map((n) => n.time);
    const expected: Expected[] = notes.map((n, i) => ({ id: i, time: ms(n.time), midi: n.midi }));
    judge.current = new TempoJudge(expected, { latencyMs });
    setStates(new Map());
    setSummary(null);
    setMsg(null);
    setPhase('running');
    playback.play();
  }, [ms]);

  // your notes
  useEffect(() => {
    if (!o.active || phase !== 'running') return;
    return noteBus.subscribe((e) => {
      if (e.type !== 'on' || e.source === 'playback') return;
      const j = judge.current;
      if (!j) return;
      const out = j.noteOn(e.note, ms(playback.beatAt(e.time)));
      if (out.kind === 'hit') {
        const { grade, delta } = out.hit;
        const beat = beatOf.current[out.hit.id];
        setStates((m) => new Map(m).set(beat, grade === 'perfect' || grade === 'good' ? 'good' : grade === 'ok' ? 'ok' : 'wrong'));
        flashKey(e.note, grade === 'ok' ? 'bad' : 'good', 220);
        const side = delta === null || Math.abs(delta) < 25 ? '' : delta > 0 ? ' · a bit late' : ' · a bit early';
        setMsg({ text: GRADE_TEXT[grade] + (grade === 'perfect' ? '' : side), kind: grade === 'ok' ? 'bad' : 'good', id: performance.now() });
      } else {
        flashKey(e.note, 'bad', 300);
        const near = j.upcoming(ms(playback.pos), 600).map((x) => x.midi).filter((m): m is number => m !== null);
        setMsg({ text: near.length ? describeMiss(e.note, near, optsRef.current.keySig) : 'Extra note: wait for the next one', kind: 'bad', id: performance.now() });
      }
    });
  }, [o.active, phase, ms]);

  // misses, key hints, and the end of the run
  useEffect(() => {
    if (!o.active || phase !== 'running') return;
    let raf = 0;
    let lastHint = '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const j = judge.current;
      if (!j) return;
      const now = ms(Math.max(0, playback.pos));
      for (const h of j.sweep(now)) setStates((m) => new Map(m).set(beatOf.current[h.id], 'wrong'));
      if (optsRef.current.hints) {
        // glow the next notes to play (the next onset only)
        const up = j.upcoming(now, 900);
        const first = up[0];
        const keys = first ? up.filter((x) => Math.abs(x.time - first.time) < 30).map((x) => x.midi!).filter((m) => m !== null) : [];
        const sig = keys.join(',');
        if (sig !== lastHint) {
          lastHint = sig;
          setHints(keys);
        }
      }
      const st = playback.getState();
      if (!st.playing) {
        cancelAnimationFrame(raf);
        for (const h of j.sweep(Infinity)) setStates((m) => new Map(m).set(beatOf.current[h.id], 'wrong'));
        const s = j.summary();
        setSummary(s);
        logActivity({
          kind: 'song',
          ref: optsRef.current.song.id,
          accuracy: s.accuracy,
          meanDelta: s.meanDelta,
          notes: s.total,
          mode: optsRef.current.logMode ?? 'performance',
          cold: optsRef.current.cold || undefined,
        });
        cleanup();
        judge.current = null;
        setPhase('done');
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [o.active, phase, ms, cleanup]);

  // "mute wrong notes": only notes due about now sound
  useEffect(() => {
    if (!o.active || phase !== 'running') return;
    return setNoteGate((n) => !judge.current || judge.current.upcoming(ms(Math.max(0, playback.pos)), 300).some((x) => x.midi === n));
  }, [o.active, phase, ms]);

  // leaving the mode stops the run
  useEffect(() => {
    if (!o.active && phase === 'running') stop();
  }, [o.active, phase, stop]);
  useEffect(() => () => { if (judge.current) { playback.pause(); cleanup(); } }, [cleanup]);

  return { phase, states, msg, summary, start, stop };
}
