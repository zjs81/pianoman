import type { Level } from '../music/levels';
import type { NavRequest } from './nav';
import type { ActivityKind, LogState } from './practiceLog';
import type { Progress } from './progress';

/**
 * Today's practice plan, following a ~30-minute adult-beginner session:
 *   cold check (yesterday's passage, no warm-up) → warm-up 3 → ear + rhythm 5 →
 *   sight-read 7 → song repair 12 → journal 3.
 * The week has a rhythm too: Saturday is a reading test and a recorded performance;
 * Sunday is light (play for fun). A short-session option halves everything.
 * The minute targets are sensible starting rules, not research results: adjust freely.
 */

export interface PlanItem {
  id: string;
  kind: ActivityKind | 'journal';
  /** the part of the session this belongs to */
  section: 'Check' | 'Warm-up' | 'Ear & rhythm' | 'Reading' | 'Repair' | 'Perform' | 'Reflect' | 'First lesson';
  title: string;
  detail: string;
  nav: Omit<NavRequest, 'id'>;
  goal: number;
  done: number;
  unit: 'rounds' | 'minutes' | 'check';
  /** rough minutes this part takes */
  minutes: number;
}

export interface PlanInput {
  progress: Progress;
  log: LogState;
  today: string; // YYYY-MM-DD
  readingLevels: Level[]; // all note-reading levels (both tracks)
  rhythmLevels: { id: number; title: string }[];
  echoLevels?: { id: number; title: string }[];
  readStages?: { id: number; title: string }[];
  /** a short (~15 minute) session */
  short?: boolean;
  /** 0 = Sunday … 6 = Saturday; defaults to today's weekday */
  weekday?: number;
}

const stars = (p: Progress, id: number) => p.levels[id]?.stars ?? 0;

/** First level in the list that's unlocked (previous has 2★) and not yet 3★; null if all done. */
export function nextLevel<T extends { id: number }>(list: T[], p: Progress): T | null {
  for (let i = 0; i < list.length; i++) {
    const unlocked = i === 0 || stars(p, list[i - 1].id) >= 2;
    if (!unlocked) return list[i - 1] ?? null; // keep working on the one that unlocks it
    if (stars(p, list[i].id) < 3) return list[i];
  }
  return null;
}

/** Whole days from a to b (YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);
}

/** Was the last song practised on an earlier day, and not yet cold-checked today? */
export function coldCheckDue(log: LogState, today: string): boolean {
  const s = log.lastSong;
  if (!s) return false;
  const before = log.sessions.some((x) => x.kind === 'song' && x.ref === s.id && x.date < today);
  return before;
}

export function buildPlan(input: PlanInput): PlanItem[] {
  const { progress, log, today, readingLevels, rhythmLevels, echoLevels = [], readStages = [], short = false } = input;
  const weekday = input.weekday ?? new Date(`${today}T12:00:00`).getDay();
  const sessions = log.sessions.filter((s) => s.date === today);
  const rounds = (kind: ActivityKind, pred: (s: (typeof sessions)[number]) => boolean = () => true) =>
    sessions.filter((s) => s.kind === kind && pred(s)).length;
  const minutes = (kind: ActivityKind) => (log.days[today]?.byKind[kind] ?? 0) / 60000;
  const k = short ? 0.5 : 1;
  const items: PlanItem[] = [];
  const journalDone = log.journal?.[today] ? 1 : 0;

  // ---- day one: make music straight away, then read, then add a bass note
  if (!log.onboarded) {
    items.push(
      {
        id: 'first-echo',
        kind: 'ear',
        section: 'First lesson',
        title: 'Echo the start of Ode to Joy',
        detail: 'Right hand thumb on middle C. Listen to four notes (E E F G) and play them back with fingers 3-3-4-5.',
        nav: { tab: 'ear', firstLesson: true },
        goal: 1,
        done: rounds('ear'),
        unit: 'rounds',
        minutes: 3,
      },
      {
        id: 'first-read',
        kind: 'reading',
        section: 'First lesson',
        title: 'Read your first notes',
        detail: 'See a note on the staff, find it on the keys. It starts with just C, D and E above middle C.',
        nav: { tab: 'read', levelId: readingLevels[0]?.id ?? 1 },
        goal: 1,
        done: rounds('reading'),
        unit: 'rounds',
        minutes: 4,
      },
      {
        id: 'first-bass',
        kind: 'free',
        section: 'First lesson',
        title: 'Add a held bass note',
        detail: 'In Free Play, turn on Chord mode and hold C-E-G with your right hand: a low C joins in. Try F-A-C and G-B-D too.',
        nav: { tab: 'free' },
        goal: 2,
        done: minutes('free'),
        unit: 'minutes',
        minutes: 3,
      },
    );
    return items;
  }

  // ---- cold check first: yesterday's bars, once, before any warm-up
  if (coldCheckDue(log, today) && log.lastSong) {
    const s = log.lastSong;
    items.push({
      id: `cold-${s.id}`,
      kind: 'song',
      section: 'Check',
      title: `Cold check: ${s.title}, bars ${s.from}–${s.to}`,
      detail: 'One performance run before you warm up. It shows how well yesterday stuck: that is your real progress.',
      nav: { tab: 'songs', songId: s.id, songView: 'sheet', cold: true },
      goal: 1,
      done: rounds('song', (x) => !!x.cold && x.ref === s.id),
      unit: 'rounds',
      minutes: 2,
    });
  }

  items.push({
    id: 'warmup',
    kind: 'free',
    section: 'Warm-up',
    title: 'Warm up',
    detail: 'Five-finger patterns: C D E F G F E D C, each hand alone, slowly and evenly, then hands together. Relax your shoulders.',
    nav: { tab: 'free' },
    goal: short ? 2 : 3,
    done: minutes('free'),
    unit: 'minutes',
    minutes: short ? 2 : 3,
  });

  // hands copying each other lately → a short independence drill as part of the warm-up
  const noticed = log.mirrorNoticed;
  if (noticed && daysBetween(noticed.date, today) <= 7) {
    items.push({
      id: 'coord',
      kind: 'coord',
      section: 'Warm-up',
      title: 'Hand independence drill',
      detail: `Your hands were copying each other${noticed.song ? ` in ${noticed.song}` : ''}. A few minutes of mirror → parallel → one-hand-still practice, a few days in a row, trains them apart.`,
      nav: { tab: 'touch', coord: true },
      goal: 1,
      done: rounds('coord'),
      unit: 'rounds',
      minutes: 3,
    });
  }

  const sunday = weekday === 0;
  const saturday = weekday === 6;

  // ---- ear + rhythm
  const echo = nextLevel(echoLevels, progress);
  if (echo) {
    items.push({
      id: `ear-${echo.id}`,
      kind: 'ear',
      section: 'Ear & rhythm',
      title: `Ear: ${echo.title}`,
      detail: 'Hear a short phrase, sing it in your head, play it back.',
      nav: { tab: 'ear', echoLevelId: echo.id },
      goal: short ? 2 : 3,
      done: rounds('ear'),
      unit: 'rounds',
      minutes: 2.5 * k,
    });
  }
  const rhythm = nextLevel(rhythmLevels, progress);
  if (rhythm && !sunday) {
    items.push({
      id: `rhythm-${rhythm.id}`,
      kind: 'rhythm',
      section: 'Ear & rhythm',
      title: `Rhythm: ${rhythm.title}`,
      detail: 'Count out loud with the clicks. Steady beats matter more than speed.',
      nav: { tab: 'rhythm', rhythmLevelId: rhythm.id },
      goal: short ? 1 : 2,
      done: rounds('rhythm'),
      unit: 'rounds',
      minutes: 2.5 * k,
    });
  }

  // ---- reading: real sight-reading (keep going), plus note naming / octaves until fluent
  if (!sunday) {
    const stage = readStages.find((s) => s.id === log.readStage) ?? readStages[0];
    if (stage) {
      items.push({
        id: saturday ? 'read-test' : `sightread-${stage.id}`,
        kind: 'sightread',
        section: 'Reading',
        title: saturday ? `Weekly reading test: ${stage.title}` : `Sight-read: ${stage.title}`,
        detail: saturday
          ? 'Three brand-new passages, first try each, no stopping. This is the honest measure of your reading.'
          : 'New music each time: look it over, count in, then keep going whatever happens.',
        nav: saturday ? { tab: 'sightread', weeklyTest: true } : { tab: 'sightread' },
        goal: short ? 1 : 3,
        done: rounds('sightread'),
        unit: 'rounds',
        minutes: 5 * k,
      });
    }
    const note = nextLevel(readingLevels.filter((l) => (l.track ?? 'reading') === 'reading'), progress);
    const octave = nextLevel(readingLevels.filter((l) => l.track === 'octave'), progress);
    const drill = note ?? octave;
    if (drill && !short) {
      items.push({
        id: `notes-${drill.id}`,
        kind: drill.track === 'octave' ? 'octave' : 'reading',
        section: 'Reading',
        title: `${drill.track === 'octave' ? 'Find the octave' : 'Note names'}: ${drill.title}`,
        detail: 'A quick drill so note names become instant. Look one note ahead.',
        nav: { tab: 'read', levelId: drill.id },
        goal: 1,
        done: rounds(drill.track === 'octave' ? 'octave' : 'reading'),
        unit: 'rounds',
        minutes: 2,
      });
    }
  }

  // ---- song: repair (most of the session), Saturday performance, Sunday for fun
  if (log.lastSong) {
    const s = log.lastSong;
    items.push({
      id: `song-${s.id}`,
      kind: 'song',
      section: 'Repair',
      title: sunday ? `Play for fun: ${s.title}` : `Repair: ${s.title}, bars ${s.from}–${s.to}`,
      detail: sunday
        ? 'No fixing today: play what you know, at a comfortable speed, and enjoy it.'
        : 'Play it through once in Repair, then press "Fix it" on the trouble spots. Finish with a Performance run at the ladder speed.',
      nav: { tab: 'songs', songId: s.id, songView: 'sheet' },
      goal: Math.round((sunday ? 8 : 12) * k),
      done: minutes('song'),
      unit: 'minutes',
      minutes: Math.round((sunday ? 8 : 12) * k),
    });
    if (saturday) {
      items.push({
        id: `perform-${s.id}`,
        kind: 'song',
        section: 'Perform',
        title: 'Record a performance',
        detail: 'Press ● Rec (top bar), play the passage once in Performance mode as if someone is listening, then listen back with 🎧.',
        nav: { tab: 'songs', songId: s.id, songView: 'sheet' },
        goal: 1,
        done: rounds('song', (x) => x.mode === 'performance' && !x.cold),
        unit: 'rounds',
        minutes: 3,
      });
    }
  } else {
    items.push({
      id: 'song-new',
      kind: 'song',
      section: 'Repair',
      title: 'Start a song',
      detail: 'Pick one in Songs (Ode to Joy is a great first). Do a First read, then practise 4 bars right hand only in Repair.',
      nav: { tab: 'songs' },
      goal: Math.round(10 * k),
      done: minutes('song'),
      unit: 'minutes',
      minutes: Math.round(10 * k),
    });
  }

  items.push({
    id: 'journal',
    kind: 'journal',
    section: 'Reflect',
    title: 'Quick log',
    detail: 'What gave you trouble, what will you cold-check tomorrow, and how did your hands feel?',
    nav: { tab: 'today' },
    goal: 1,
    done: journalDone,
    unit: 'check',
    minutes: short ? 1 : 2,
  });
  return items;
}

export const itemComplete = (i: PlanItem) => i.done >= i.goal - 1e-6;
