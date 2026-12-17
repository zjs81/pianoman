// Touch: dynamics, balance and articulation exercises plus their analysis.
// Pure logic: no DOM, no React, no audio. Velocities are 0..1, times are ms.

export type TouchKind = 'soft-loud' | 'crescendo' | 'diminuendo' | 'balance' | 'legato' | 'staccato' | 'phrase';

export interface TouchNote {
  midi: number;
  time: number; // beats, quarter = 1
  dur: number; // beats
  hand: 'L' | 'R';
  target?: 'soft' | 'loud';
}

export interface TouchTask {
  id: string;
  kind: TouchKind;
  title: string;
  blurb: string;
  howTo: string;
  notes: TouchNote[];
  bpm: number;
}

export interface PlayedTouch { midi: number; on: number; off: number | null; velocity: number }

export interface TouchResult {
  score: number;
  passed: boolean;
  feedback: string[];
  perNote: { midi: number; velocity: number | null; legatoGapMs?: number; heldRatio?: number; ok: boolean }[];
  flatVelocity: boolean;
}

/** All thresholds in one place so the UI can show targets (e.g. guide lines on the velocity graph). */
export const TOUCH_THRESHOLDS = {
  softMax: 0.45,
  loudMin: 0.62,
  softLoudGap: 0.15,
  trendTau: 0.6,
  trendChange: 0.2,
  trendDipAllowance: 0.05,
  balanceGap: 0.12,
  balanceNoteGap: 0.06,
  legatoMaxGapMs: 60,
  legatoMaxOverlapMs: 120,
  staccatoMaxHeld: 0.6,
  phrasePeakFrom: 0.25,
  phrasePeakTo: 0.75,
  phraseRise: 0.1,
  phraseFall: 0.1,
  flatStd: 0.02,
  flatMinNotes: 4,
  minMatched: 0.75,
  minOkFraction: 0.75,
} as const;

const T = TOUCH_THRESHOLDS;

// ---------------------------------------------------------------------------
// Tasks (C position: RH C4..G4 = 60..67, LH C3..G3 = 48..55)
// ---------------------------------------------------------------------------

const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67;
const C3 = 48, E3 = 52, G3 = 55;

function line(midis: number[], hand: 'L' | 'R' = 'R', start = 0, dur = 1): TouchNote[] {
  return midis.map((midi, i) => ({ midi, time: start + i * dur, dur, hand }));
}

const FIVE_UP_DOWN = [C4, D4, E4, F4, G4, F4, E4, D4, C4];

export const TOUCH_TASKS: TouchTask[] = [
  {
    id: 'echo-loud-soft',
    kind: 'soft-loud',
    title: 'Loud, then an echo',
    blurb: 'Play C-D-E-F-G loud, then the same five notes again as a soft echo.',
    howTo:
      'For loud, let more arm weight drop into the keys from a little above. For soft, start with your fingertips resting on the key surface and press with relaxed arm weight only.',
    notes: [
      ...line([C4, D4, E4, F4, G4]).map((n) => ({ ...n, target: 'loud' as const })),
      ...line([C4, D4, E4, F4, G4], 'R', 6).map((n) => ({ ...n, target: 'soft' as const })),
    ],
    bpm: 80,
  },
  {
    id: 'staccato-steps',
    kind: 'staccato',
    title: 'Bouncy staccato',
    blurb: 'Up and down the five-finger position with short, detached notes.',
    howTo:
      'Let each finger spring off the key as soon as it sounds, like touching a hot stove. Keep the wrist loose; the bounce comes from a small, light motion.',
    notes: line(FIVE_UP_DOWN),
    bpm: 90,
  },
  {
    id: 'legato-steps',
    kind: 'legato',
    title: 'Smooth legato',
    blurb: 'The same five-finger walk, but every note joined to the next with no gap.',
    howTo:
      'Keep each key down until the next finger has pressed its key, then let the first one rise, like walking: one foot lifts as the other lands.',
    notes: line(FIVE_UP_DOWN),
    bpm: 72,
  },
  {
    id: 'crescendo-climb',
    kind: 'crescendo',
    title: 'Crescendo climb',
    blurb: 'Start very soft and get gradually louder on every note as you climb from C to G.',
    howTo:
      'Begin from the key surface with almost no weight, then add a little more arm weight on each note. Save the loudest for the top G.',
    notes: line([C4, C4, D4, D4, E4, E4, F4, F4, G4]),
    bpm: 80,
  },
  {
    id: 'diminuendo-descent',
    kind: 'diminuendo',
    title: 'Diminuendo descent',
    blurb: 'Start strong on G and fade a little on every note down to a whisper on C.',
    howTo:
      'Start with a firm drop of arm weight, then take a little weight away on each note, staying closer to the key surface as you go down.',
    notes: line([G4, G4, F4, F4, E4, E4, D4, D4, C4]),
    bpm: 80,
  },
  {
    id: 'balance-mary',
    kind: 'balance',
    title: 'Melody over accompaniment',
    blurb: 'Right hand sings the tune; left hand holds quiet bass notes underneath.',
    howTo:
      'Lean your arm weight toward the right-hand fingertips so the melody sings. Keep the left hand light, pressing from the key surface.',
    notes: ([
      ...line([E4, D4, C4, D4, E4, E4]),
      { midi: E4, time: 6, dur: 2, hand: 'R' },
      { midi: C3, time: 0, dur: 2, hand: 'L' },
      { midi: G3, time: 2, dur: 2, hand: 'L' },
      { midi: C3, time: 4, dur: 2, hand: 'L' },
      { midi: E3, time: 6, dur: 2, hand: 'L' },
    ] as TouchNote[]).sort((a, b) => a.time - b.time || a.midi - b.midi),
    bpm: 72,
  },
  {
    id: 'phrase-ode',
    kind: 'phrase',
    title: 'Shape a phrase',
    blurb: 'Ode to Joy: grow louder toward the middle of the phrase, then relax softer to the end.',
    howTo:
      'Think of the phrase as one long breath: add weight gradually toward the middle, then let the arm get lighter so the last notes settle softly.',
    notes: [
      ...line([E4, E4, F4, G4, G4, F4, E4, D4, C4, C4, D4, E4]),
      { midi: E4, time: 12, dur: 1.5, hand: 'R' },
      { midi: D4, time: 13.5, dur: 0.5, hand: 'R' },
      { midi: D4, time: 14, dur: 2, hand: 'R' },
    ],
    bpm: 84,
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const pct = (v: number) => `${Math.round(v * 100)}%`;
const pts = (v: number) => `${Math.round(v * 100)}`;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function std(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}

/** Kendall tau-a of values against their order: +1 strictly rising, -1 strictly falling. */
export function kendallTau(xs: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) s += Math.sign(xs[j] - xs[i]);
  return s / ((n * (n - 1)) / 2);
}

const CHORD_WINDOW_MS = 50;

/**
 * Align played notes to expected notes by pitch, in order (a longest common subsequence),
 * so missing and extra notes are tolerated. Timing only breaks ties between equally good
 * alignments (e.g. which of two repeated E's was skipped). Returns, for each expected
 * index, the played note or null.
 */
function matchNotes(
  expected: TouchNote[],
  played: PlayedTouch[],
  mpb: number,
  t0?: number,
): { match: (PlayedTouch | null)[]; extra: number } {
  const eIdx = expected.map((_, i) => i).sort((a, b) => expected[a].time - expected[b].time || expected[a].midi - expected[b].midi);
  // Sort played by onset; notes struck together (within a small window) are ordered by pitch like the score.
  const byOn = [...played].sort((a, b) => a.on - b.on);
  const ps: PlayedTouch[] = [];
  for (let i = 0; i < byOn.length; ) {
    let j = i + 1;
    while (j < byOn.length && byOn[j].on - byOn[i].on <= CHORD_WINDOW_MS) j++;
    ps.push(...byOn.slice(i, j).sort((a, b) => a.midi - b.midi));
    i = j;
  }
  const n = eIdx.length, m = ps.length;
  if (!n || !m) return { match: new Array(expected.length).fill(null), extra: m };
  const origin = t0 ?? ps[0].on - expected[eIdx[0]].time * mpb;
  const window = 4 * mpb;
  // Each match is worth 1; timing error costs < 1/(n+1) per pair so it never outweighs a match.
  const pairCost = (i: number, j: number) =>
    Math.min(Math.abs(ps[j].on - origin - expected[eIdx[i]].time * mpb), window) / window / (n + 1);
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const take = (i: number, j: number) =>
    expected[eIdx[i]].midi === ps[j].midi ? dp[i + 1][j + 1] + 1 - pairCost(i, j) : -Infinity;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i][j] = Math.max(take(i, j), dp[i + 1][j], dp[i][j + 1]);
  const match: (PlayedTouch | null)[] = new Array(expected.length).fill(null);
  let i = 0, j = 0, matched = 0;
  while (i < n && j < m) {
    if (dp[i][j] === take(i, j)) {
      match[eIdx[i]] = ps[j];
      matched++;
      i++;
      j++;
    } else if (dp[i][j] === dp[i + 1][j]) i++;
    else j++;
  }
  return { match, extra: m - matched };
}

/** Index of the next note in the same hand that starts strictly later, or -1. */
function nextInHand(notes: TouchNote[], i: number): number {
  let best = -1;
  for (let k = 0; k < notes.length; k++) {
    if (k === i || notes[k].hand !== notes[i].hand || notes[k].time <= notes[i].time) continue;
    if (best < 0 || notes[k].time < notes[best].time) best = k;
  }
  return best;
}

type PerNote = TouchResult['perNote'][number];

interface KindOutcome {
  metric: number; // 0..1 how close the main measurement is to the target
  passed: boolean;
  messages: string[];
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export function analyzeTouch(task: TouchTask, played: PlayedTouch[], t0?: number, msPerBeat?: number): TouchResult {
  const mpb = msPerBeat && msPerBeat > 0 ? msPerBeat : 60000 / task.bpm;
  // Ignore stray notes well before the attempt started (if we know when that was).
  const usable = t0 === undefined ? played : played.filter((p) => p.on >= t0 - mpb);
  const notes = task.notes;
  const { match, extra } = matchNotes(notes, usable, mpb, t0);
  const vel = (i: number) => (match[i] ? match[i]!.velocity : null);
  const perNote: PerNote[] = notes.map((n, i) => ({ midi: n.midi, velocity: vel(i), ok: match[i] !== null }));
  const matchedCount = match.filter(Boolean).length;
  const matchedFrac = notes.length ? matchedCount / notes.length : 0;
  const missing = notes.length - matchedCount;

  const allVel = usable.map((p) => p.velocity);
  const flatVelocity = allVel.length >= T.flatMinNotes && std(allVel) < T.flatStd;
  const dynamicKind = task.kind !== 'legato' && task.kind !== 'staccato';

  if (matchedCount === 0) {
    return {
      score: 0,
      passed: false,
      flatVelocity,
      perNote,
      feedback: [
        usable.length === 0
          ? 'No notes came through. Check that the keyboard is connected, then play the passage after the model.'
          : `None of the notes matched the passage (it starts on ${noteName(notes[0]?.midi ?? 60)}). Check your hand position and try again.`,
      ],
    };
  }

  let outcome: KindOutcome;
  switch (task.kind) {
    case 'soft-loud': outcome = softLoud(notes, perNote); break;
    case 'crescendo': outcome = trend(notes, perNote, 1); break;
    case 'diminuendo': outcome = trend(notes, perNote, -1); break;
    case 'balance': outcome = balance(notes, perNote); break;
    case 'legato': outcome = legato(notes, perNote, match); break;
    case 'staccato': outcome = staccato(notes, perNote, match, mpb); break;
    case 'phrase': outcome = phrase(notes, perNote); break;
  }

  const okFrac = notes.length ? perNote.filter((p) => p.ok).length / notes.length : 0;
  let score = clamp01(0.5 * okFrac + 0.5 * outcome.metric * matchedFrac);
  let passed = outcome.passed && matchedFrac >= T.minMatched;

  const feedback: string[] = [];
  if (flatVelocity) {
    const msg = `Every note came in at about ${pct(mean(allVel))}, so your keyboard's touch response is probably switched off. On Casio keyboards look for a "Touch" button or a Touch Response setting and turn it on.`;
    if (dynamicKind) {
      passed = false;
      score = Math.min(score, 0.3);
      feedback.push(msg);
    } else {
      outcome.messages.push(msg);
    }
  }
  if (missing > 0) {
    const m = `${missing} of ${notes.length} notes were missing or different keys, so they count as zero.`;
    // Missing notes matter most when they are why it failed.
    if (matchedFrac < T.minMatched) feedback.push(m);
    else outcome.messages.push(m);
  } else if (extra > 2) {
    outcome.messages.push(`There were ${extra} extra notes. That's fine, but try one clean run-through.`);
  }
  feedback.push(...outcome.messages);
  if (passed && feedback.length < 3) feedback.push('Now listen back to the sound itself: does it match what you meant?');

  return { score, passed, feedback: feedback.slice(0, 3), perNote, flatVelocity };
}

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
function noteName(midi: number): string {
  return `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function softLoud(notes: TouchNote[], perNote: PerNote[]): KindOutcome {
  const soft: number[] = [], loud: number[] = [];
  notes.forEach((n, i) => {
    const v = perNote[i].velocity;
    if (v === null || !n.target) return;
    if (n.target === 'soft') { soft.push(v); perNote[i].ok = v <= T.softMax; }
    else { loud.push(v); perNote[i].ok = v >= T.loudMin; }
  });
  if (!soft.length || !loud.length) {
    return { metric: 0, passed: false, messages: [`I need both the ${soft.length ? 'loud' : 'soft'} and the ${soft.length ? 'soft' : 'loud'} notes to compare them. Play the whole passage.`] };
  }
  const aS = mean(soft), aL = mean(loud), gap = aL - aS;
  const softOk = aS <= T.softMax, loudOk = aL >= T.loudMin, gapOk = gap >= T.softLoudGap;
  const targeted = notes.filter((n) => n.target);
  const okFrac = perNote.filter((p, i) => notes[i].target && p.ok).length / targeted.length;
  const passed = softOk && loudOk && gapOk && okFrac >= T.minOkFraction;
  const messages: string[] = [];
  if (passed) {
    messages.push(`Clear contrast: loud notes avg ${pct(aL)}, soft ones avg ${pct(aS)}, a ${pts(gap)}-point difference.`);
  } else {
    if (softOk) messages.push(`Your soft notes were good (avg ${pct(aS)}).`);
    else messages.push(`The soft notes were too strong: avg ${pct(aS)}, aim for ${pct(T.softMax)} or less. Start from the key surface with a relaxed arm.`);
    if (loudOk) messages.push(`Your loud notes were good (avg ${pct(aL)}).`);
    else messages.push(`The loud ones need more weight: avg ${pct(aL)}, aim for ${pct(T.loudMin)}+.`);
    if (softOk && loudOk && !gapOk) messages.push(`Make the difference bigger: ${pts(gap)} points now, aim for ${pts(T.softLoudGap)}+.`);
    else if (softOk && loudOk) messages.push(`A few notes slipped out of their zone; keep each group consistent.`);
  }
  return { metric: clamp01(Math.max(0, gap) / T.softLoudGap) * (softOk ? 1 : 0.7) * (loudOk ? 1 : 0.7), passed, messages };
}

function trend(notes: TouchNote[], perNote: PerNote[], sign: 1 | -1): KindOutcome {
  const word = sign > 0 ? 'crescendo' : 'diminuendo';
  const vs: number[] = [];
  const idx: number[] = [];
  perNote.forEach((p, i) => { if (p.velocity !== null) { vs.push(p.velocity); idx.push(i); } });
  if (vs.length < 3) return { metric: 0, passed: false, messages: [`Too few notes to hear a ${word}. Play the whole passage.`] };
  const tau = kendallTau(vs) * sign;
  const third = Math.max(1, Math.round(vs.length / 3));
  const startAvg = mean(vs.slice(0, third)), endAvg = mean(vs.slice(-third));
  const change = (endAvg - startAvg) * sign;
  // Per note: allow small local dips against the direction.
  for (let k = 1; k < vs.length; k++) perNote[idx[k]].ok = (vs[k] - vs[k - 1]) * sign >= -T.trendDipAllowance;
  const passed = tau >= T.trendTau && change >= T.trendChange;
  const messages: string[] = [];
  const dir = sign > 0 ? 'louder' : 'softer';
  if (passed) {
    messages.push(`A real ${word}: from avg ${pct(startAvg)} to ${pct(endAvg)}, getting ${dir} steadily.`);
  } else {
    if (change < T.trendChange) {
      messages.push(
        change <= 0
          ? `The notes didn't get ${dir} overall (${pct(startAvg)} at the start, ${pct(endAvg)} at the end).`
          : `You went from ${pct(startAvg)} to ${pct(endAvg)}: aim for at least ${pts(T.trendChange)} points of change.`,
      );
      messages.push(sign > 0 ? 'Start softer than feels natural so there is room to grow.' : 'Start stronger so there is room to fade.');
    }
    if (tau < T.trendTau) {
      const dips = idx.filter((i, k) => k > 0 && !perNote[i].ok).map((i) => i + 1);
      messages.push(
        dips.length
          ? `The ${word} wasn't steady: note${dips.length > 1 ? 's' : ''} ${dips.slice(0, 4).join(', ')} went the wrong way. Change the weight a little on every note.`
          : `Make every note a little ${dir} than the one before.`,
      );
    }
  }
  return { metric: 0.5 * clamp01(tau / T.trendTau) + 0.5 * clamp01(change / T.trendChange), passed, messages };
}

function balance(notes: TouchNote[], perNote: PerNote[]): KindOutcome {
  const overlaps = (a: TouchNote, b: TouchNote) => a.time < b.time + b.dur && b.time < a.time + a.dur;
  const diffs: number[] = [];
  const rhAll: number[] = [], lhAll: number[] = [];
  notes.forEach((n, i) => {
    const v = perNote[i].velocity;
    if (v === null) return;
    (n.hand === 'R' ? rhAll : lhAll).push(v);
  });
  notes.forEach((n, i) => {
    const v = perNote[i].velocity;
    if (v === null || n.hand !== 'R') return;
    const lh = notes
      .map((m, k) => ({ m, v: perNote[k].velocity }))
      .filter((x) => x.m.hand === 'L' && x.v !== null && overlaps(n, x.m))
      .map((x) => x.v as number);
    if (!lh.length) return;
    const d = v - mean(lh);
    diffs.push(d);
    perNote[i].ok = d >= T.balanceNoteGap;
  });
  const rhAvg = mean(rhAll);
  notes.forEach((n, i) => {
    const v = perNote[i].velocity;
    if (v !== null && n.hand === 'L') perNote[i].ok = rhAll.length > 0 && v <= rhAvg - T.balanceNoteGap;
  });
  if (!diffs.length) {
    return { metric: 0, passed: false, messages: ['Play both hands together so the melody and accompaniment overlap.'] };
  }
  const gap = mean(diffs);
  const lhAvg = mean(lhAll);
  const passed = gap >= T.balanceGap;
  const messages: string[] = [];
  if (passed) {
    messages.push(`The melody sang out: right hand avg ${pct(rhAvg)} over the left hand's ${pct(lhAvg)}.`);
  } else if (gap <= 0) {
    messages.push(`The accompaniment covered the melody: left hand avg ${pct(lhAvg)}, right hand ${pct(rhAvg)}.`);
    messages.push(`Aim for the melody at least ${pts(T.balanceGap)} points louder. Keep the left hand light, near the key surface.`);
  } else {
    messages.push(`The melody was only ${pts(gap)} points louder than the accompaniment (right ${pct(rhAvg)}, left ${pct(lhAvg)}); aim for ${pts(T.balanceGap)}+.`);
    messages.push('Lean more weight into the right-hand fingertips and keep the left hand lighter.');
  }
  return { metric: clamp01(gap / T.balanceGap), passed, messages };
}

function legato(notes: TouchNote[], perNote: PerNote[], match: (PlayedTouch | null)[]): KindOutcome {
  let measured = 0, good = 0;
  const gaps: number[] = [], overlaps: number[] = [];
  notes.forEach((_, i) => {
    const p = match[i];
    if (!p) return;
    const nx = nextInHand(notes, i);
    if (nx < 0) return; // last note in this hand: nothing to connect to
    const q = match[nx];
    if (!q) return;
    // Positive = silence between notes, negative = overlap. A key still held counts as overlapping.
    const gap = p.off === null ? -Infinity : q.on - p.off;
    const ok = gap <= T.legatoMaxGapMs && gap >= -T.legatoMaxOverlapMs;
    perNote[i].legatoGapMs = Number.isFinite(gap) ? Math.round(gap) : undefined;
    perNote[i].ok = ok;
    measured++;
    if (ok) good++;
    else if (gap > 0) gaps.push(gap);
    else overlaps.push(gap);
  });
  if (!measured) return { metric: 0, passed: false, messages: ['Play the passage through so I can hear how the notes connect.'] };
  const frac = good / measured;
  const passed = frac >= 0.8;
  const messages: string[] = [];
  if (passed) {
    messages.push(`Smooth: ${good} of ${measured} joins were connected.`);
  } else {
    if (gaps.length) {
      messages.push(`${gaps.length} of ${measured} joins had a gap (avg ${Math.round(mean(gaps))} ms of silence). Keep each key down until the next one is pressed.`);
    }
    if (overlaps.length) {
      messages.push(`${overlaps.length} join${overlaps.length > 1 ? 's' : ''} overlapped too long, blurring the notes. Let the old key rise as the new one goes down.`);
    }
  }
  return { metric: frac, passed, messages };
}

function staccato(notes: TouchNote[], perNote: PerNote[], match: (PlayedTouch | null)[], mpb: number): KindOutcome {
  let measured = 0, good = 0;
  const ratios: number[] = [];
  notes.forEach((n, i) => {
    const p = match[i];
    if (!p) return;
    const nx = nextInHand(notes, i);
    let span: number;
    if (nx < 0) span = n.dur * mpb;
    else if (match[nx]) span = match[nx]!.on - p.on;
    else span = (notes[nx].time - n.time) * mpb;
    if (span <= 0) span = n.dur * mpb;
    const ratio = p.off === null ? Infinity : (p.off - p.on) / span;
    perNote[i].heldRatio = Number.isFinite(ratio) ? Math.round(ratio * 100) / 100 : undefined;
    const ok = ratio < T.staccatoMaxHeld;
    perNote[i].ok = ok;
    measured++;
    if (ok) good++;
    else ratios.push(Number.isFinite(ratio) ? ratio : 1);
  });
  if (!measured) return { metric: 0, passed: false, messages: ['Play the passage through so I can hear how short the notes are.'] };
  const frac = good / measured;
  const passed = frac >= 0.8;
  const messages: string[] = [];
  if (passed) {
    messages.push(`Nice and crisp: ${good} of ${measured} notes were short and detached.`);
  } else {
    messages.push(
      `${measured - good} of ${measured} notes were held too long (about ${pct(Math.min(1, mean(ratios)))} of the beat). Aim for under ${pct(T.staccatoMaxHeld)}.`,
    );
    messages.push('Let the finger spring off the key right after it sounds.');
  }
  return { metric: frac, passed, messages };
}

function phrase(notes: TouchNote[], perNote: PerNote[]): KindOutcome {
  const vs: number[] = [], idx: number[] = [];
  perNote.forEach((p, i) => { if (p.velocity !== null) { vs.push(p.velocity); idx.push(i); } });
  if (vs.length < 5) return { metric: 0, passed: false, messages: ['Play the whole phrase so I can hear its shape.'] };
  // Smooth with a 3-note moving average so one stray note doesn't move the peak.
  const sm = vs.map((_, k) => mean(vs.slice(Math.max(0, k - 1), k + 2)));
  let peakK = 0;
  for (let k = 1; k < sm.length; k++) if (sm[k] > sm[peakK]) peakK = k;
  const total = notes.length - 1 || 1;
  const pos = idx[peakK] / total;
  const peakVal = sm[peakK];
  const startAvg = mean(vs.slice(0, 2)), endAvg = mean(vs.slice(-2));
  const rise = peakVal - startAvg, fall = peakVal - endAvg;
  const peakOk = pos >= T.phrasePeakFrom && pos <= T.phrasePeakTo;
  const riseOk = rise >= T.phraseRise, fallOk = fall >= T.phraseFall;
  // Per note: rising (with a small allowance) up to the peak, falling after it.
  const pivot = peakOk ? peakK : Math.round((vs.length - 1) / 2);
  for (let k = 1; k < vs.length; k++) {
    const d = vs[k] - vs[k - 1];
    perNote[idx[k]].ok = k <= pivot ? d >= -T.trendDipAllowance : d <= T.trendDipAllowance;
  }
  const passed = peakOk && riseOk && fallOk;
  const messages: string[] = [];
  const where = pos < T.phrasePeakFrom ? 'near the start' : pos > T.phrasePeakTo ? 'near the end' : 'in the middle';
  if (passed) {
    messages.push(`Lovely shape: from ${pct(startAvg)} up to ${pct(peakVal)} in the middle, then down to ${pct(endAvg)}.`);
  } else {
    if (!peakOk) messages.push(`Your loudest point came ${where} (note ${idx[peakK] + 1} of ${notes.length}). Aim for the middle of the phrase.`);
    if (!riseOk) messages.push(`Grow more toward the middle: you rose only ${pts(Math.max(0, rise))} points (from ${pct(startAvg)}); aim for ${pts(T.phraseRise)}+.`);
    if (!fallOk) messages.push(`Let the end relax: the last notes were ${pct(endAvg)}, only ${pts(Math.max(0, fall))} points below the peak; aim for ${pts(T.phraseFall)}+ softer.`);
  }
  const metric = (peakOk ? 1 / 3 : 0) + clamp01(rise / T.phraseRise) / 3 + clamp01(fall / T.phraseFall) / 3;
  return { metric, passed, messages };
}
