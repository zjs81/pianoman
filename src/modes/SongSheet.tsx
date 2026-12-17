import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { WaitJudge, summarize, type StepResult } from '../engine/judge';
import { RepairCoach, findHotspots, suggestHands, type CoachState, type Hotspot, type StepInfo } from '../engine/repair';
import { TempoLadder } from '../engine/tempoLadder';
import { setNoteGate } from '../audio/gate';
import { activeFx, hslToHex } from '../fx/fxStage';
import { noteBus } from '../midi/noteBus';
import { describeMiss } from '../music/pitch';
import { arrangeForHands, middleCFingering, middleCVersion } from '../notation/arrange';
import { practiceSteps, quantize, songToScore } from '../notation/convert';
import { computeFingering } from '../notation/fingering';
import { positionFingering } from '../notation/positions';
import { fingerKey } from '../notation/fingering.types';
import type { StaffName } from '../notation/score';
import { playback, secondsAt } from '../player/playback';
import { HandPosture } from '../render/HandDiagram';
import { ScoreView, type BeatState, type ScoreHandle } from '../render/ScoreView';
import { clearKeyOverlay, clearMarks, flashKey, setHints, setKeyOverlay } from '../state/keyMarks';
import { setActivity } from '../state/activity';
import { isMastered, logActivity, recordAttempt, setLastSong, useLog } from '../state/practiceLog';
import type { Hand, Song } from '../songs/types';
import { ZOOM_MAX, ZOOM_MIN, stepZoom, updateSettings, useSettings } from '../state/settings';
import { useInTime } from './useInTime';
import { MirrorWatch, classifyMirror, describeSlip, type MirrorSlip } from '../engine/mirror';
import { setPendingCoord } from '../state/coordLesson';
import { navigate } from '../state/nav';
import { noteMirroring } from '../state/practiceLog';
import { noteName } from '../music/pitch';
import './coordination.css';
import { useNoteCapture } from './capture';
import { HearYourself, modelEvents, useAutoTake } from './HearYourself';
import { getLog } from '../state/practiceLog';
import './songsheet.css';

/**
 * A song as sheet music. Listen: the song plays and the music scrolls under the cursor.
 * Practice: the music waits for you to play each note (one hand or both), and the
 * other hand can be played for you.
 */

const GRID = 0.25;

/** Number box that applies its value on Enter or when you click away (not on every keystroke). */
function BarInput({ value, min, max, onCommit }: { value: number; min: number; max: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = parseInt(draft, 10);
    const c = Number.isFinite(n) ? Math.max(min, Math.min(n, max)) : value;
    setDraft(String(c)); // always show the value actually used
    if (c !== value) onCommit(c);
  };
  return (
    <input
      className="bar-input"
      inputMode="numeric"
      value={draft}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

type HandChoice = 'R' | 'L' | 'both';
type Mode = 'practice' | 'listen' | 'intime' | 'firstread';

/** Move every note by `semis` semitones, folding by octaves into the keyboard's range. */
function transposeSong(song: Song, semis: number): Song {
  if (!semis) return song;
  return {
    ...song,
    id: `${song.id}@${semis}`,
    notes: song.notes.map((n) => {
      let m = n.midi + semis;
      while (m < 36) m += 12;
      while (m > 96) m -= 12;
      return { ...n, midi: m };
    }),
  };
}
const noHighlights = new Map<number, BeatState>();
const getPlaying = () => playback.getState().playing;
const getSpeed = () => playback.getState().speed;
const getHands = () => playback.getState().hands;

export function SongSheet({ song: original, onBack, onFalling, onChords, cold = false, initialBars }: { song: Song; onBack: () => void; onFalling: () => void; onChords: () => void; cold?: boolean; initialBars?: [number, number] }) {
  const settings = useSettings();
  // transfer: play what you've learned in another key
  const [transpose, setTranspose] = useState(0);
  const song = useMemo(() => transposeSong(original, transpose), [original, transpose]);
  // what you read and play: chords made playable for two hands (Listen still plays the original)
  const mc = useMemo(
    () =>
      settings.chordMode === 'middleC' ? middleCVersion(song, GRID)
      : settings.chordMode === 'middleCKey' ? middleCVersion(song, GRID, { keepKey: true })
      : null,
    [song, settings.chordMode],
  );
  const arranged = useMemo(() => mc?.song ?? arrangeForHands(song, settings.chordMode, GRID), [mc, song, settings.chordMode]);
  const score = useMemo(() => songToScore(arranged, { grid: GRID }), [arranged]);
  const fingering = useMemo(() => {
    // strict five-finger positions: fingers always match the hand band (no hidden stretches)
    const f = positionFingering(arranged, computeFingering(arranged, { grid: GRID }), GRID);
    // Middle C version: both hands stay in middle C position the whole song
    return mc ? middleCFingering(arranged, f, GRID) : f;
  }, [arranged, mc]);
  const bars = score.measures.length;
  // a cold check starts with one performance run of yesterday's bars, before any warm-up
  const [mode, setMode] = useState<Mode>(cold ? 'intime' : 'practice');
  const [coldPending, setColdPending] = useState(cold);
  const handChoice: HandChoice = settings.practiceHands;
  const setHandChoice = (h: HandChoice) => updateSettings({ practiceHands: h });
  const [accompany, setAccompany] = useState(true);
  const [hints, setHintsOn] = useState(true);
  const last = getLog().lastSong;
  const [from, setFrom] = useState(initialBars ? Math.max(1, Math.min(initialBars[0], bars)) : cold && last?.id === original.id ? Math.min(last.from, bars) : 1);
  const [to, setTo] = useState(initialBars ? Math.max(1, Math.min(initialBars[1], bars)) : cold && last?.id === original.id ? Math.min(last.to, bars) : bars);
  const [run, setRun] = useState(0); // bump to restart practice
  const [showPosture, setShowPosture] = useState(false);
  useEffect(() => setActivity('song'), []);
  // remember what you were working on, for tomorrow's plan
  useEffect(() => setLastSong({ id: song.id, title: song.title, from, to }), [song.id, song.title, from, to]);
  const [showTimeSig, setShowTimeSig] = useState(false);
  // Position changes drive the score directly, without re-rendering the sheet.
  const playing = useSyncExternalStore(playback.subscribe, getPlaying);
  const speed = useSyncExternalStore(playback.subscribe, getSpeed);
  const enabledHands = useSyncExternalStore(playback.subscribe, getHands);

  const hands = { L: handChoice !== 'R', R: handChoice !== 'L' };
  // play in time: the music moves at tempo and every note is judged early / on time / late
  const inTime = useInTime({
    active: mode === 'intime' || mode === 'firstread',
    logMode: mode === 'firstread' ? 'firstread' : 'performance',
    cold: coldPending,
    song: arranged,
    hands,
    fromBar: from,
    toBar: to,
    accompany: handChoice !== 'both' && accompany,
    latencyMs: settings.latencyMs,
    metronome: settings.metronome,
    hints: hints && mode !== 'firstread', // a first read has no help
    keySig: score.keySig,
    muteWrong: settings.muteWrong,
  });

  // auto-capture each performance / first-read run so you can hear yourself
  const runCapture = useNoteCapture((mode === 'intime' || mode === 'firstread') && inTime.phase === 'running');
  const auto = useAutoTake();
  useEffect(() => {
    if (inTime.phase === 'running') runCapture.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inTime.phase]);

  // performance: a tempo ladder (60% → 80% → 100%) that moves after each run
  const ladder = useRef(new TempoLadder());
  const [ladderMsg, setLadderMsg] = useState<string | null>(null);
  useEffect(() => {
    if (mode === 'intime') playback.setSpeed(ladder.current.speed);
    if (mode === 'firstread') playback.setSpeed(0.6);
    setLadderMsg(null);
  }, [mode]);
  useEffect(() => {
    if (inTime.phase !== 'done' || !inTime.summary) return;
    auto.save(`${coldPending ? 'Cold check' : mode === 'firstread' ? 'First read' : 'Performance'} · ${original.title} bars ${from}–${to}`, runCapture.notes.current);
    if (coldPending) setColdPending(false);
    if (mode !== 'intime') return;
    const r = ladder.current.onRun({ accuracy: inTime.summary.accuracy, miss: inTime.summary.miss, total: inTime.summary.perfect + inTime.summary.good + inTime.summary.ok + inTime.summary.miss });
    playback.setSpeed(r.speed);
    setLadderMsg(r.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inTime.phase, inTime.summary]);
  const fullSteps = useMemo(
    () => practiceSteps(arranged, hands, { grid: GRID }).filter((s) => s.measure + 1 >= from && s.measure + 1 <= to),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [arranged, handChoice, from, to],
  );
  // repair coach: practise just a trouble spot, then widen back out
  const [coach, setCoach] = useState<{ c: RepairCoach; st: CoachState } | null>(null);
  const steps = useMemo(() => (coach ? fullSteps.slice(coach.st.from, coach.st.to + 1) : fullSteps), [fullSteps, coach]);
  const runs = useRef<StepResult[][]>([]);
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [handAdvice, setHandAdvice] = useState<string | null>(null);
  useEffect(() => {
    runs.current = [];
    setHotspots([]);
    setHandAdvice(null);
    setCoach(null);
  }, [fullSteps]);
  const colorStaves = useMemo<StaffName[]>(
    () => handChoice === 'both' ? ['treble', 'bass'] : handChoice === 'R' ? ['treble'] : ['bass'],
    [handChoice],
  );

  // other-hand notes for accompaniment, with quantized times
  const otherHand: Hand | null = handChoice === 'both' ? null : handChoice === 'R' ? 'L' : 'R';
  const accompNotes = useMemo(
    () => (otherHand ? arranged.notes.filter((n) => n.hand === otherHand).map((n) => ({ ...n, q: quantize(n.time, GRID) })) : []),
    [arranged, otherHand],
  );

  // which hand plays each note at each beat (to colour the key hints by hand)
  const handAt = useMemo(() => {
    const m = new Map<number, Map<number, Hand>>();
    for (const n of arranged.notes) {
      const q = quantize(n.time, GRID);
      const byNote = m.get(q) ?? new Map<number, Hand>();
      byNote.set(n.midi, n.hand);
      m.set(q, byNote);
    }
    return m;
  }, [arranged]);

  const stepInfos = useMemo<StepInfo[]>(
    () => fullSteps.map((st) => ({ beat: st.beat, measure: st.measure, notes: st.notes, hands: [...new Set(st.notes.map((n) => handAt.get(st.beat)?.get(n) ?? 'R'))] })),
    [fullSteps, handAt],
  );

  // ---------------- practice state
  const judge = useRef<WaitJudge | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [states, setStates] = useState<Map<number, BeatState>>(new Map());
  const [msg, setMsg] = useState<{ text: string; kind: 'good' | 'bad' | 'combo'; id: number } | null>(null);
  const [finished, setFinished] = useState<null | { accuracy: number; avgMs: number; loops: number }>(null);
  const loops = useRef(0);
  // hands copying each other (both-hands practice): notice a pattern and suggest the drill
  const mirror = useRef(new MirrorWatch(2, 30));
  const slipThisStep = useRef(false);
  const prevByHand = useRef<Partial<Record<Hand, number>>>({});
  const lastSlip = useRef<{ slip: MirrorSlip; beat: number; measure: number } | null>(null);
  const slipBars = useRef<number[]>([]);
  const [mirrorTip, setMirrorTip] = useState<number | null>(null); // slips so far, when showing the tip
  const scoreRef = useRef<ScoreHandle>(null);
  const accompTimers = useRef<number[]>([]);
  const accompSounding = useRef(new Set<number>());

  const stopAccomp = () => {
    accompTimers.current.forEach(clearTimeout);
    accompTimers.current = [];
    accompSounding.current.forEach((m) => noteBus.noteOff(m, 'playback'));
    accompSounding.current.clear();
  };

  // (re)start practice
  useEffect(() => {
    if (mode !== 'practice') return;
    judge.current = new WaitJudge(steps.map((s) => s.notes), performance.now(), 3000);
    setStepIdx(0);
    setStates(new Map());
    setFinished(null);
    loops.current = 0;
    stopAccomp();
    return stopAccomp;
  }, [steps, mode, run]);

  // fading hints: a step whose notes you've all mastered shows no keys/fingers,
  // unless you miss or pause for 3 seconds
  const log = useLog();
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    setRevealed(false);
    const t = window.setTimeout(() => setRevealed(true), 3000);
    return () => clearTimeout(t);
  }, [stepIdx, steps]);
  const stepKnown = (i: number) => settings.hintFade && !!steps[i] && steps[i].notes.every((n) => isMastered(n, log));
  const hintOn = hints && (!stepKnown(stepIdx) || revealed);

  // keyboard hints for the current step
  useEffect(() => {
    const step = steps[stepIdx];
    if (mode === 'practice' && hintOn && step) {
      const hands = handAt.get(step.beat);
      const kinds = new Map(step.notes.map((n) => [n, hands?.get(n) === 'L' ? ('hintL' as const) : ('hintR' as const)]));
      setHints(step.notes, kinds);
    } else setHints([]);
  }, [mode, hintOn, steps, stepIdx, handAt]);
  useEffect(() => () => { clearMarks(); clearKeyOverlay(); }, []);

  // "mute wrong notes": while practising, only the notes of the current step sound
  useEffect(() => {
    if (mode !== 'practice') return;
    return setNoteGate((n) => !judge.current || judge.current.done || judge.current.expected().includes(n));
  }, [mode]);

  // suggested fingers on the glowing keys, and where each hand should rest
  useEffect(() => {
    const step = steps[stepIdx];
    if (mode !== 'practice' || !settings.showFingers || !step || !hintOn) return clearKeyOverlay();
    const hands = handAt.get(step.beat);
    const fingers = new Map<number, { finger: number; hand: Hand }>();
    for (const n of step.notes) {
      const hand = hands?.get(n) ?? 'R';
      const f = fingering.fingers.get(fingerKey(hand, step.beat, n));
      if (f && hints) fingers.set(n, { finger: f, hand });
    }
    const practised: Hand[] = handChoice === 'both' ? ['L', 'R'] : [handChoice];
    const zones = practised.flatMap((h) => {
      const z = fingering.zones.find((x) => x.hand === h && x.fromBeat <= step.beat && step.beat < x.toBeat)
        ?? [...fingering.zones].reverse().find((x) => x.hand === h && x.fromBeat <= step.beat);
      return z ? [{ hand: h, low: Math.min(z.thumb, z.pinky), high: Math.max(z.thumb, z.pinky), thumb: z.thumb }] : [];
    });
    setKeyOverlay({ fingers, zones });
  }, [mode, steps, stepIdx, settings.showFingers, hints, handAt, fingering, handChoice, hintOn]);

  const playAccompaniment = (fromBeat: number, toBeat: number) => {
    if (!accompany || !otherHand) return;
    const t0 = secondsAt(song, fromBeat);
    for (const n of accompNotes) {
      if (n.q < fromBeat || n.q >= toBeat) continue;
      const delay = Math.min(4, secondsAt(song, n.q) - t0) * 1000;
      const dur = Math.max(0.12, secondsAt(song, n.q + n.dur) - secondsAt(song, n.q)) * 1000;
      accompTimers.current.push(
        window.setTimeout(() => {
          if (accompSounding.current.has(n.midi)) noteBus.noteOff(n.midi, 'playback');
          noteBus.noteOn(n.midi, (n.vel ?? 0.7) * 0.8, 'playback');
          accompSounding.current.add(n.midi);
        }, delay),
        window.setTimeout(() => {
          if (accompSounding.current.delete(n.midi)) noteBus.noteOff(n.midi, 'playback');
        }, delay + Math.min(dur, 6000)),
      );
    }
  };

  useEffect(() => {
    if (mode !== 'practice') return;
    return noteBus.subscribe((e) => {
      if (e.type !== 'on' || e.source === 'playback') return;
      const j = judge.current;
      if (!j || j.done) return;
      const i = j.index;
      const step = steps[i];
      const out = j.noteOn(e.note, e.time, noteBus.isHeld);
      if (out.kind === 'partial') {
        flashKey(e.note, 'good');
      } else if (out.kind === 'miss') {
        setRevealed(true);
        flashKey(e.note, 'bad', 450);
        setStates((m) => new Map(m).set(step.beat, 'wrong'));
        window.setTimeout(() => setStates((m) => (m.get(step.beat) === 'wrong' ? new Map(m).set(step.beat, 'current') : m)), 350);
        let text = describeMiss(out.played, out.expected, score.keySig);
        if (handChoice === 'both') {
          const hands = handAt.get(step.beat);
          const zoneAt = (h: Hand) => fingering.zones.find((z) => z.hand === h && z.fromBeat <= step.beat && step.beat < z.toBeat);
          const zr = zoneAt('R');
          const zl = zoneAt('L');
          const slip = classifyMirror({
            played: out.played,
            expected: step.notes.map((n) => {
              const hand = hands?.get(n) ?? 'R';
              return { hand, midi: n, finger: fingering.fingers.get(fingerKey(hand, step.beat, n)) ?? null };
            }),
            positions: { ...(zr ? { R: { thumb: zr.thumb, pinky: zr.pinky } } : {}), ...(zl ? { L: { thumb: zl.thumb, pinky: zl.pinky } } : {}) },
            previous: prevByHand.current,
          });
          if (slip) {
            text = describeSlip(slip, noteName);
            mirror.current.slip(slip.kind);
            slipThisStep.current = true;
            lastSlip.current = { slip, beat: step.beat, measure: step.measure };
            slipBars.current = [...slipBars.current, step.measure + 1].slice(-6);
            if (mirror.current.shouldSuggest()) {
              setMirrorTip(mirror.current.total);
              noteMirroring(mirror.current.total, original.title);
            }
          }
        }
        setMsg({ text, kind: 'bad', id: performance.now() });
      } else if (out.kind === 'hit') {
        for (const n of step.notes) recordAttempt(n, out.result.firstTry && out.result.ms < 4000);
        for (const n of step.notes) flashKey(n, 'good');
        if (handChoice === 'both') {
          const hands = handAt.get(step.beat);
          for (const n of step.notes) prevByHand.current[hands?.get(n) ?? 'R'] = n;
          if (new Set(step.notes.map((n) => hands?.get(n))).size === 2) mirror.current.step(slipThisStep.current);
          slipThisStep.current = false;
        }
        setStates((m) => new Map(m).set(step.beat, out.result.firstTry ? 'good' : 'ok'));
        const pt = scoreRef.current?.pointAt(step.beat);
        if (pt) activeFx?.burst(pt.x, pt.y, out.result.firstTry ? hslToHex(145, 95, 60) : hslToHex(42, 95, 60), 0.5);
        const nextBeat = steps[i + 1]?.beat ?? to * score.beatsPerBar;
        playAccompaniment(step.beat, nextBeat);
        if (out.combo > 0 && out.combo % 20 === 0) setMsg({ text: `${out.combo} in a row!`, kind: 'combo', id: performance.now() });
        if (out.done) {
          loops.current++;
          const sum = summarize(j, 3000);
          logActivity({ kind: 'song', ref: song.id, accuracy: sum.accuracy, notes: j.results.length, mode: 'repair' });
          if (coach) {
            // repair loop: report the attempt, move to the coach's next range
            const st = coach.c.onAttempt(j.results.every((r) => r.firstTry));
            setMsg({ text: st.message, kind: st.phase === 'done' ? 'combo' : 'good', id: performance.now() });
            window.setTimeout(() => {
              if (st.phase === 'done') {
                setCoach(null);
                activeFx?.confetti(0.6);
              } else setCoach({ c: coach.c, st });
              setRun((r) => r + 1);
            }, 900);
            return;
          }
          // a full run: find the trouble spots
          runs.current = [...runs.current, j.results].slice(-6);
          const hs = findHotspots(stepInfos, runs.current, { max: 3 });
          setHotspots(hs);
          setHandAdvice(handChoice === 'both' ? suggestHands(stepInfos, { both: runs.current }).advice : null);
          const looping = from > 1 || to < bars;
          if (looping) {
            // section practice: go round again
            setMsg({ text: `Loop ${loops.current} done: ${Math.round(sum.accuracy * 100)}% first try. Again!`, kind: 'good', id: performance.now() });
            window.setTimeout(() => {
              judge.current = new WaitJudge(steps.map((s) => s.notes), performance.now(), 3000);
              setStepIdx(0);
              setStates(new Map());
            }, 1200);
          } else {
            setFinished({ accuracy: sum.accuracy, avgMs: sum.avgMs, loops: loops.current });
            activeFx?.confetti(sum.accuracy > 0.9 ? 1 : 0.5);
          }
        } else {
          setStepIdx(j.index);
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, steps, accompany, otherHand, accompNotes, from, to, coach, stepInfos, handChoice, fingering, handAt]);

  // current step highlight
  const curBeat = steps[stepIdx]?.beat;
  const shownStates = useMemo(() => {
    if (curBeat === undefined || finished) return states;
    const m = new Map(states);
    if (!m.has(curBeat) || m.get(curBeat) === 'current') m.set(curBeat, 'current');
    return m;
  }, [states, curBeat, finished]);

  // ---------------- listen mode
  useEffect(() => {
    if (mode === 'listen' && playing) return activeFx?.limitBackgroundFrames();
  }, [mode, playing]);

  useEffect(() => {
    if (mode !== 'listen') return;
    setMsg(null);
    setFinished(null);
    // hear the version you're practising (e.g. the Middle C version), not the original
    if (playback.getState().song !== arranged) playback.load(arranged);
    playback.setHand('L', true);
    playback.setHand('R', true);
    playback.seek((from - 1) * score.beatsPerBar - score.beatsPerBar);
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      playback.toggle();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      playback.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, arranged]);

  /** Build the drill from where your hands were when they slipped, ending on those bars. */
  const openMirrorLesson = () => {
    const ls = lastSlip.current;
    const beat = ls?.beat ?? steps[stepIdx]?.beat ?? 0;
    const zoneAt = (h: Hand) => fingering.zones.find((z) => z.hand === h && z.fromBeat <= beat && beat < z.toBeat) ?? fingering.zones.find((z) => z.hand === h);
    const zr = zoneAt('R');
    const zl = zoneAt('L');
    const s = ls?.slip;
    const slipPair =
      s?.kind === 'finger' && s.neededFinger && s.copiedFinger
        ? s.hand === 'L' ? { R: s.copiedFinger, L: s.neededFinger } : { R: s.neededFinger, L: s.copiedFinger }
        : undefined;
    // the slip bars (at most 2), as a small two-hand passage starting at beat 0
    const bpb = score.beatsPerBar;
    const firstBar = Math.min(...(slipBars.current.length ? slipBars.current : [from]));
    const lastBar = Math.min(firstBar + 1, Math.max(...(slipBars.current.length ? slipBars.current : [from])));
    const t0 = (firstBar - 1) * bpb;
    const t1 = lastBar * bpb;
    const trouble = arranged.notes
      .filter((n) => n.time >= t0 - 1e-6 && n.time < t1 - 1e-6)
      .map((n) => ({ ...n, time: quantize(n.time, GRID) - t0, dur: Math.min(n.dur, t1 - n.time) }));
    const fingers = new Map<string, number>();
    for (const n of trouble) {
      const f = fingering.fingers.get(fingerKey(n.hand, n.time + t0, n.midi));
      if (f) fingers.set(`${n.hand}:${n.time}:${n.midi}`, f);
    }
    setPendingCoord({
      input: {
        R: zr ? { thumb: zr.thumb, pinky: zr.pinky } : { thumb: 60, pinky: 67 },
        L: zl ? { thumb: zl.thumb, pinky: zl.pinky } : { thumb: 55, pinky: 48 },
        slipPair,
        trouble: trouble.length ? { title: `${original.title}, bars ${firstBar}–${lastBar}`, notes: trouble, beatsPerBar: bpb, fingers } : undefined,
      },
      back: { songId: original.id, from: firstBar, to: lastBar },
    });
    mirror.current.dismiss();
    setMirrorTip(null);
    navigate({ tab: 'touch', coord: true });
  };

  const done = Math.min(stepIdx, steps.length);
  const cursor = mode === 'listen' || mode === 'intime' || mode === 'firstread' ? ('playback' as const) : (curBeat ?? (to * score.beatsPerBar - 0.001));

  return (
    <div className={mode === 'listen' ? 'songsheet listening' : 'songsheet'}>
      <div className="ss-bar">
        <button className="ghost-btn" onClick={onBack}>← Songs</button>
        <div className="tp-title">
          <b>{song.title}</b>
          <span>
            {mc && (
              <span className="mc-badge" title="Right hand: middle C up to the next C. Left hand: the octave just below middle C. One note per hand.">
                {settings.chordMode === 'middleCKey'
                  ? `Middle C version · original key (${mc.fromKey.replace('b', '♭').replace('#', '♯')}), black keys included`
                  : `Middle C version${mc.transpose !== 0 ? ` · moved from ${mc.fromKey.replace('b', '♭').replace('#', '♯')} to C` : ''}`}
              </span>
            )}
            {song.composer} · key of {score.keySig.replace('b', '♭').replace('#', '♯')} ·{' '}
            <button className="timesig-btn" onClick={() => setShowTimeSig((v) => !v)} title="What does this mean?">
              {score.timeSig[0]}/{score.timeSig[1]} time ⓘ
            </button>
            <span className="transpose" title="Transpose: play it in another key (great for checking you really know it)">
              {' '}· key
              <button onClick={() => setTranspose((t) => Math.max(-6, t - 1))}>−</button>
              {transpose === 0 ? 'original' : `${transpose > 0 ? '+' : ''}${transpose}`}
              <button onClick={() => setTranspose((t) => Math.min(6, t + 1))}>+</button>
            </span>
          </span>
        </div>
        <div className="seg">
          <button onClick={onFalling}>Falling notes</button>
          <button className="sel">Sheet music</button>
          <button onClick={onChords}>Chords</button>
        </div>
        <div className="seg big">
          <button className={mode === 'listen' ? 'sel' : ''} onClick={() => setMode('listen')} title="Hear it while the music scrolls">🎧 Listen</button>
          <button className={mode === 'firstread' ? 'sel' : ''} onClick={() => setMode('firstread')} title="First read: play it once at 60% without stopping or hints, before you practise it">👁 First read</button>
          <button className={mode === 'practice' ? 'sel' : ''} onClick={() => setMode('practice')} title="Repair: the music waits for you; fix trouble spots one at a time">🛠 Repair</button>
          <button className={mode === 'intime' ? 'sel' : ''} onClick={() => setMode('intime')} title="Performance: the music keeps going at tempo; don't stop for mistakes">🎤 Performance</button>
        </div>
      </div>

      <div className="ss-bar sub">
        {mode === 'intime' || mode === 'firstread' ? (
          <>
            <button className={`tp-play${inTime.phase === 'running' ? ' on' : ''}`} onClick={() => (inTime.phase === 'running' ? inTime.stop() : inTime.start())} title="Start with a 1-bar count-in">
              {inTime.phase === 'running' ? '■' : '▶'}
            </button>
            <span className="ss-label">You play</span>
            <div className="seg">
              {(['R', 'L', 'both'] as HandChoice[]).map((h) => (
                <button key={h} data-hand={h} disabled={inTime.phase === 'running'} className={handChoice === h ? `sel hand-${h}` : ''} onClick={() => setHandChoice(h)}>
                  {h === 'R' ? 'Right hand' : h === 'L' ? 'Left hand' : 'Both hands'}
                </button>
              ))}
            </div>
            {handChoice !== 'both' && (
              <label className="check">
                <input type="checkbox" checked={accompany} disabled={inTime.phase === 'running'} onChange={(e) => setAccompany(e.target.checked)} /> Computer plays {handChoice === 'R' ? 'left' : 'right'}
              </label>
            )}
            {mode === 'intime' && (
              <label className="check">
                <input type="checkbox" checked={hints} onChange={(e) => setHintsOn(e.target.checked)} /> Keys
              </label>
            )}
            <label className="check" title="Clicks on every beat (the count-in always clicks)">
              <input type="checkbox" checked={settings.metronome} disabled={inTime.phase === 'running'} onChange={(e) => updateSettings({ metronome: e.target.checked })} /> Metronome
            </label>
            <label className="tp-speed" title="Start slow; speed up when you're getting it right">
              <span>Speed {Math.round(speed * 100)}%</span>
              <input type="range" min={0.25} max={1.5} step={0.05} value={speed} disabled={inTime.phase === 'running'} onChange={(e) => playback.setSpeed(+e.target.value)} />
            </label>
          </>
        ) : mode === 'practice' ? (
          <>
            <span className="ss-label">You play</span>
            <div className="seg">
              {(['R', 'L', 'both'] as HandChoice[]).map((h) => (
                <button key={h} data-hand={h} className={handChoice === h ? `sel hand-${h}` : ''} onClick={() => setHandChoice(h)}>
                  {h === 'R' ? 'Right hand' : h === 'L' ? 'Left hand' : 'Both hands'}
                </button>
              ))}
            </div>
            {handChoice !== 'both' && (
              <label className="check" title={`The app plays the ${handChoice === 'R' ? 'left' : 'right'} hand along with you`}>
                <input type="checkbox" checked={accompany} onChange={(e) => setAccompany(e.target.checked)} /> Computer plays {handChoice === 'R' ? 'left' : 'right'}
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={hints} onChange={(e) => setHintsOn(e.target.checked)} /> Keys
            </label>
            <label className="check" title="Suggested finger numbers and where to put each hand">
              <input type="checkbox" checked={settings.showFingers} onChange={(e) => updateSettings({ showFingers: e.target.checked })} /> Fingers
            </label>
            <label className="check" title="Middle C: the whole song moved to C and kept around middle C, so your hands never move. Middle C + black keys: same hand positions, but the song stays in its own key, so you play its sharps and flats. Easy: one note per hand (melody + bass). Comfortable: no stretch over a 6th. Octave stretch: up to an octave. As written: exactly what the file says.">
              Version
              <select className="mini-select" value={settings.chordMode} onChange={(e) => updateSettings({ chordMode: e.target.value as typeof settings.chordMode })}>
                <option value="middleC">Middle C: hands stay put (white keys)</option>
                <option value="middleCKey">Middle C + black keys (original key)</option>
                <option value="easy">Easy: 1 note per hand</option>
                <option value="comfortable">Comfortable: up to a 6th</option>
                <option value="playable">Octave stretch</option>
                <option value="full">As written</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <button className={`tp-play${playing ? ' on' : ''}`} onClick={() => playback.toggle()} title="Play / pause (Space)">
              {playing ? '❚❚' : '▶'}
            </button>
            <label className="tp-speed">
              <span>Speed {Math.round(speed * 100)}%</span>
              <input type="range" min={0.25} max={1.5} step={0.05} value={speed} onChange={(e) => playback.setSpeed(+e.target.value)} />
            </label>
            <div className="tp-hands">
              <button className={`hand L${enabledHands.L ? ' on' : ''}`} onClick={() => playback.setHand('L', !enabledHands.L)}>Left</button>
              <button className={`hand R${enabledHands.R ? ' on' : ''}`} onClick={() => playback.setHand('R', !enabledHands.R)}>Right</button>
            </div>
          </>
        )}
        {mode === 'practice' && (
          <button className="ghost-btn icon" onClick={() => setRun((r) => r + 1)} title="Start over">↻</button>
        )}
        <span className="ss-label push">Size</span>
        <div className="zoom-ctl">
          <button className="ghost-btn" disabled={settings.sheetZoom <= ZOOM_MIN} onClick={() => stepZoom(-1)} title="Smaller sheet music">−</button>
          <span>{Math.round(settings.sheetZoom * 100)}%</span>
          <button className="ghost-btn" disabled={settings.sheetZoom >= ZOOM_MAX} onClick={() => stepZoom(1)} title="Bigger sheet music">+</button>
        </div>
        <span className="ss-label">Bars</span>
        <BarInput value={from} min={1} max={to} onCommit={setFrom} />
        <span className="ss-label">to</span>
        <BarInput value={to} min={from} max={bars} onCommit={setTo} />
        {(from > 1 || to < bars) && (
          <button className="ghost-btn" onClick={() => { setFrom(1); setTo(bars); }} title="Whole song">All</button>
        )}
        <button className={`ghost-btn${showPosture ? ' active' : ''}`} onClick={() => setShowPosture((v) => !v)} title="How your hands should look">✋ Hands</button>

      </div>

      {showTimeSig && (
        <div className="posture-pop timesig-pop">
          <div className="ts-big">
            <b>{score.timeSig[0]}</b>
            <b>{score.timeSig[1]}</b>
          </div>
          <p>
            This is the <b>time signature</b>. It's about rhythm, not keys or fingers. The top number{' '}
            <b>{score.timeSig[0]}</b> is how many beats are in each bar. The bottom number <b>{score.timeSig[1]}</b>{' '}
            says which note gets one beat ({score.timeSig[1] === 8 ? 'an eighth note ♪' : score.timeSig[1] === 4 ? 'a quarter note ♩' : score.timeSig[1] === 2 ? 'a half note' : `a 1/${score.timeSig[1]} note`}).
            {score.timeSig[1] === 8 && score.timeSig[0] % 3 === 0 && score.timeSig[0] > 3 && (
              <> Count it in groups of three: <b>{Array.from({ length: score.timeSig[0] }, (_, i) => (i % 3 === 0 ? `${i + 1}` : `${i + 1}`)).join('-')}</b>, leaning on {Array.from({ length: score.timeSig[0] / 3 }, (_, i) => i * 3 + 1).join(' and ')}.</>
            )}
          </p>
          <button className="ghost-btn" onClick={() => setShowTimeSig(false)}>Got it</button>
        </div>
      )}

      {showPosture && (
        <div className="posture-pop">
          <HandPosture />
          <p>
            Sit centred on middle C, elbows a little in front of you. Keep each hand relaxed and rounded, and let the
            fingertips do the playing. Finger numbers: 1 thumb, 2 index, 3 middle, 4 ring, 5 pinky.
          </p>
          <button className="ghost-btn" onClick={() => setShowPosture(false)}>Got it</button>
        </div>
      )}

      {mode === 'practice' && (
        <div className="progress-bar">
          <div style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
        </div>
      )}

      <div className="staff-card">
        <ScoreView ref={scoreRef} score={score} zoom={settings.sheetZoom} fingers={settings.showFingers && mode === 'practice' ? fingering.fingers : undefined} cursor={cursor} states={mode === 'practice' ? shownStates : mode === 'intime' || mode === 'firstread' ? inTime.states : noHighlights} colorStaves={colorStaves} />
      </div>

      {coldPending && (mode === 'intime') && (
        <div className="cold-banner">
          ❄️ <b>Cold check:</b> play bars {from}–{to} once, before any warm-up. It shows how well yesterday's practice stuck. Press ▶ when ready, and keep going whatever happens.
        </div>
      )}
      {mode === 'firstread' && inTime.phase !== 'done' && (
        <div className="cold-banner">👁 <b>First read:</b> one pass at 60%, no hints, keep going whatever happens. Then switch to Repair to learn it.</div>
      )}
      {mode === 'practice' && mirrorTip !== null && (
        <div className="mirror-tip">
          <span className="mt-icon">🪞</span>
          <div className="mt-text">
            <b>Your hands are copying each other ({mirrorTip} mirror slips)</b>
            <span>
              Very common: moving a finger in one hand nudges the same-numbered finger in the other. A short drill trains them apart: mirror motion first, then the
              same direction with different fingers, then this spot.
            </span>
          </div>
          <button className="primary-btn" onClick={openMirrorLesson}>Try the 5-minute drill</button>
          <button className="ghost-btn" onClick={() => { mirror.current.dismiss(); setMirrorTip(null); }}>Not now</button>
        </div>
      )}
      {mode === 'practice' && coach && (
        <div className="coach-banner">
          🛠 <b>Fixing:</b> {coach.st.phase === 'isolate' ? 'just the tricky spot' : coach.st.phase === 'widen' ? 'tricky spot + a note either side' : 'the whole phrase'} · {coach.st.message}
          <button className="ghost-btn" onClick={() => { setCoach(null); setRun((r) => r + 1); }}>Stop fixing</button>
        </div>
      )}
      {mode === 'practice' && !coach && hotspots.length > 0 && (
        <div className="coach-banner spots">
          <b>Trouble spots:</b>
          {hotspots.map((h, i) => (
            <span key={i} className="spot">
              {h.label}
              <button
                className="ghost-btn"
                onClick={() => {
                  const c = new RepairCoach(stepInfos, h);
                  setCoach({ c, st: c.state() });
                  setMsg(null);
                  setFinished(null);
                  setRun((r) => r + 1);
                }}
              >
                Fix it
              </button>
            </span>
          ))}
          {handAdvice && <em>{handAdvice}</em>}
        </div>
      )}

      <div className="feedback">
        {mode === 'intime' || mode === 'firstread' ? (
          inTime.phase === 'done' && inTime.summary ? (
            <div className="ss-done">
              <b>{Math.round(inTime.summary.accuracy * 100)}% in time</b>
              <span className="stars">{[1, 2, 3].map((x) => <span key={x} className={x <= inTime.summary!.stars ? 'on' : ''}>★</span>)}</span>
              {inTime.summary.perfect + inTime.summary.good} on time · {inTime.summary.ok} a bit off · {inTime.summary.miss} missed ·{' '}
              {inTime.summary.perfect + inTime.summary.good + inTime.summary.ok === 0 ? 'no notes played yet' : Math.abs(inTime.summary.meanDelta) < 40 ? 'right on the beat!' : Math.abs(inTime.summary.meanDelta) <= 90 ? `a little ${inTime.summary.meanDelta < 0 ? 'ahead of' : 'behind'} the beat (~${Math.round(Math.abs(inTime.summary.meanDelta))} ms, very common)` : inTime.summary.meanDelta < 0 ? `rushing ~${Math.round(-inTime.summary.meanDelta)} ms` : `dragging ~${Math.round(inTime.summary.meanDelta)} ms`}
              <HearYourself
                take={auto.take}
                model={modelEvents(
                  arranged.notes.filter((n) => (handChoice === 'both' || n.hand === handChoice) && n.time >= (from - 1) * score.beatsPerBar && n.time < to * score.beatsPerBar).map((n) => ({ ...n, time: n.time - (from - 1) * score.beatsPerBar, velocity: n.vel })),
                  60000 / (arranged.bpm * speed),
                )}
              />
              {ladderMsg && mode === 'intime' && <em className="ladder">{ladderMsg} (now {Math.round(speed * 100)}%)</em>}
              {mode === 'firstread' ? (
                <button className="primary-btn" onClick={() => setMode('practice')}>Now learn it in Repair →</button>
              ) : (
                <button className="primary-btn" onClick={() => inTime.start()}>Again</button>
              )}
            </div>
          ) : inTime.msg && inTime.phase === 'running' ? (
            <div key={inTime.msg.id} className={`fb ${inTime.msg.kind}`}>{inTime.msg.text}</div>
          ) : (
            <div className="fb idle">
              {inTime.phase === 'running' ? 'Keep going, even after a mistake.' : 'Press ▶: one bar of clicks to count you in, then play along. Every note is judged early, on time, or late.'}
            </div>
          )
        ) : finished ? (
          <div className="ss-done">
            <b>Song complete!</b> {Math.round(finished.accuracy * 100)}% first try · {(finished.avgMs / 1000).toFixed(1)}s per note
            <button className="primary-btn" onClick={() => setRun((r) => r + 1)}>Practice again</button>
            {handChoice !== 'both' && (
              <button className="ghost-btn" onClick={() => setHandChoice(handChoice === 'R' ? 'L' : 'R')}>
                Try the {handChoice === 'R' ? 'left' : 'right'} hand
              </button>
            )}
          </div>
        ) : msg ? (
          <div key={msg.id} className={`fb ${msg.kind}`}>{msg.text}</div>
        ) : mode === 'practice' ? (
          <div className="fb idle">
            {steps.length === 0
              ? 'No notes for this hand in these bars'
              : handChoice === 'both'
                ? `Both hands: play every glowing key together (pink = left hand, cyan = right hand) · ${done}/${steps.length}`
                : `Play the glowing notes: ${handChoice === 'R' ? 'right hand (top staff)' : 'left hand (bottom staff)'} · ${done}/${steps.length}`}
          </div>
        ) : (
          <div className="fb idle">Follow the music as it plays. The cursor shows where you are.</div>
        )}
      </div>
    </div>
  );
}
