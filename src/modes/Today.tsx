import { useEffect, useMemo, useState } from 'react';
import { ECHO_LEVELS } from '../music/echo';
import { READ_STAGES, gateStatus } from '../music/sightread';
import { LEVELS, levelsIn } from '../music/levels';
import { RHYTHM_LEVELS } from '../music/rhythm';
import { KEYBOARD_HIGH, KEYBOARD_LOW, isBlack, noteName, whiteIndex, whiteKeyCount } from '../music/pitch';
import { navigate } from '../state/nav';
import { buildPlan, itemComplete } from '../state/plan';
import { coldChecks, dateKey, independenceShare, masteryOf, minutesByDay, saveJournal, setDailyGoal, setOnboarded, streak, useLog, type Comfort, type JournalEntry } from '../state/practiceLog';
import { useProgress } from '../state/progress';
import './today.css';

/**
 * Today: a suggested practice session built from your progress, your daily goal and streak,
 * and how you're improving (practice time, notes mastered, reading speed, timing).
 */

// chart colours (validated on the dark surface): one series = blue; mastery = one-hue blue ramp
const BAR = '#338ced';
const RAMP = ['#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#b6d5f8'];
const UNPRACTISED = '#2a2d45';

const fmtDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
};

// ---------------------------------------------------------------- practice minutes bar chart

function MinutesChart({ goal }: { goal: number }) {
  useLog();
  const data = minutesByDay(14);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 560;
  const H = 190;
  const pad = { l: 34, r: 12, t: 14, b: 28 };
  const max = Math.max(goal * 1.25, ...data.map((d) => d.minutes), 5);
  const step = max > 60 ? 30 : max > 30 ? 15 : max > 12 ? 10 : 5;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const slot = plotW / data.length;
  const bw = Math.max(6, slot - 6); // ≥2px gap between bars
  const y = (v: number) => pad.t + plotH - (v / max) * plotH;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <h3>Practice time, last 14 days</h3>
        <button className="link-btn" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show as table'}</button>
      </div>
      {table ? (
        <table className="data-table">
          <thead><tr><th>Day</th><th>Minutes</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.date}><td>{fmtDay(d.date)}</td><td>{d.minutes.toFixed(1)}</td></tr>)}</tbody>
        </table>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Minutes practised per day for the last 14 days">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="grid" />
              <text x={pad.l - 6} y={y(v) + 4} className="axis" textAnchor="end">{v}</text>
            </g>
          ))}
          {/* daily goal reference line */}
          <line x1={pad.l} x2={W - pad.r} y1={y(goal)} y2={y(goal)} className="goal-line" />
          <text x={W - pad.r} y={y(goal) - 5} className="axis goal-label" textAnchor="end">goal {goal} min</text>
          {data.map((d, i) => {
            const x = pad.l + i * slot + (slot - bw) / 2;
            const h = Math.max(0, y(0) - y(d.minutes));
            const r = Math.min(4, h / 2, bw / 2);
            return (
              <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                {/* hit target bigger than the mark */}
                <rect x={pad.l + i * slot} y={pad.t} width={slot} height={plotH} fill="transparent" />
                {h > 0 && (
                  <path
                    d={`M${x},${y(0)} V${y(d.minutes) + r} Q${x},${y(d.minutes)} ${x + r},${y(d.minutes)} H${x + bw - r} Q${x + bw},${y(d.minutes)} ${x + bw},${y(d.minutes) + r} V${y(0)} Z`}
                    fill={BAR}
                    opacity={hover === null || hover === i ? 1 : 0.55}
                  />
                )}
                {(i % 2 === 1 || i === data.length - 1) && (
                  <text x={x + bw / 2} y={H - 9} className="axis" textAnchor="middle">
                    {i === data.length - 1 ? 'today' : fmtDay(d.date).split(' ')[1]}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} className="baseline" />
        </svg>
      )}
      {!table && hover !== null && (
        <div className="tooltip" style={{ left: `${((pad.l + hover * slot + slot / 2) / W) * 100}%` }}>
          <b>{fmtDay(data[hover].date)}</b>
          <span>{data[hover].minutes < 0.05 ? 'no practice' : `${data[hover].minutes.toFixed(1)} min`}</span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- note mastery keyboard heatmap

function MasteryMap() {
  const log = useLog();
  const p = useProgress();
  const [hover, setHover] = useState<number | null>(null);
  const whites = whiteKeyCount(KEYBOARD_LOW, KEYBOARD_HIGH);
  const W = 720;
  const ww = W / whites;
  const WH = 70;
  const BH = 44;
  const fill = (m: number) => {
    const tried = (log.mastery[m]?.length ?? 0) > 0;
    if (!tried) return UNPRACTISED;
    return RAMP[Math.min(RAMP.length - 1, Math.round(masteryOf(m, log) * (RAMP.length - 1)))];
  };
  const keys: number[] = [];
  for (let n = KEYBOARD_LOW; n <= KEYBOARD_HIGH; n++) keys.push(n);
  const x = (n: number) => (isBlack(n) ? (whiteIndex(n, KEYBOARD_LOW) + 1) * ww - ww * 0.3 : whiteIndex(n, KEYBOARD_LOW) * ww);
  const mastered = keys.filter((n) => (log.mastery[n]?.length ?? 0) >= 5 && masteryOf(n, log) >= 0.85).length;
  const stat = hover !== null ? p.notes[hover] : undefined;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <h3>Notes you know: {mastered} mastered</h3>
      </div>
      <svg viewBox={`0 0 ${W} ${WH + 2}`} className="chart" role="img" aria-label={`Keyboard coloured by how well you know each note; ${mastered} notes mastered`}>
        {[false, true].map((blackLayer) =>
          keys.filter((n) => isBlack(n) === blackLayer).map((n) => (
            <rect
              key={n}
              x={x(n) + 1}
              y={1}
              width={(blackLayer ? ww * 0.6 : ww) - 2}
              height={blackLayer ? BH : WH}
              rx={3}
              fill={fill(n)}
              stroke={hover === n ? '#ffffff' : '#0b0e22'}
              strokeWidth={hover === n ? 2 : 1}
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover(null)}
            />
          )),
        )}
        {keys.filter((n) => n % 12 === 0).map((n) => (
          <text key={`c${n}`} x={x(n) + ww / 2} y={WH - 6} className="axis" textAnchor="middle">{noteName(n)}</text>
        ))}
      </svg>
      <div className="legend">
        <span className="swatch" style={{ background: UNPRACTISED }} /> not practised yet
        <span className="ramp" style={{ background: `linear-gradient(90deg, ${RAMP[0]}, ${RAMP[RAMP.length - 1]})` }} /> learning → mastered
      </div>
      <div className="hover-line">
        {hover !== null ? (
          <>
            <b>{noteName(hover)}</b>{' '}
            {(log.mastery[hover]?.length ?? 0) === 0
              ? 'not practised yet'
              : `${Math.round(masteryOf(hover, log) * 100)}% recent accuracy${stat ? ` · ${(stat.totalMs / stat.seen / 1000).toFixed(1)}s average · seen ${stat.seen}×` : ''}`}
          </>
        ) : (
          'Hover a key for details. Mastered notes lose their hints until you miss them.'
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- end-of-session log

function Journal({ date }: { date: string }) {
  const log = useLog();
  const saved = log.journal?.[date];
  const [e, setE] = useState<JournalEntry>(saved ?? {});
  const [editing, setEditing] = useState(!saved);
  useEffect(() => {
    if (saved) setE(saved);
  }, [saved]);
  if (!editing && saved)
    return (
      <div className="journal saved">
        <b>Today's log ✓</b>
        {saved.trouble && <span>Trouble: {saved.trouble}</span>}
        {saved.tomorrow && <span>Cold-check tomorrow: {saved.tomorrow}</span>}
        {saved.comfort && <span>Hands felt: {saved.comfort}</span>}
        <button className="link-btn" onClick={() => setEditing(true)}>Edit</button>
      </div>
    );
  return (
    <form
      className="journal"
      onSubmit={(ev) => {
        ev.preventDefault();
        saveJournal(date, e);
        setEditing(false);
      }}
    >
      <label>What gave you trouble today?<input value={e.trouble ?? ''} onChange={(x) => setE({ ...e, trouble: x.target.value })} placeholder="e.g. the jump in bar 6" /></label>
      <label>What helped?<input value={e.strategy ?? ''} onChange={(x) => setE({ ...e, strategy: x.target.value })} placeholder="e.g. left hand alone, slowly" /></label>
      <label>What will you cold-check tomorrow?<input value={e.tomorrow ?? ''} onChange={(x) => setE({ ...e, tomorrow: x.target.value })} placeholder="e.g. bars 5–8 hands together" /></label>
      <div className="comfort">
        How did your hands, wrists and shoulders feel?
        {(['relaxed', 'some tension', 'discomfort'] as Comfort[]).map((c) => (
          <button type="button" key={c} className={e.comfort === c ? 'sel' : ''} onClick={() => setE({ ...e, comfort: c })}>{c}</button>
        ))}
      </div>
      {e.comfort === 'discomfort' && (
        <p className="warn">Pain is a signal to stop, not to push through. Rest, play shorter sessions, check your posture (✋ Hands), and if it continues, see a teacher or a health professional.</p>
      )}
      <button className="primary-btn" type="submit">Save log</button>
    </form>
  );
}

// ---------------------------------------------------------------- the screen

export function Today() {
  const log = useLog();
  const progress = useProgress();
  const today = dateKey();
  const [short, setShort] = useState(() => localStorage.getItem('pianoman.short') === '1');
  useEffect(() => localStorage.setItem('pianoman.short', short ? '1' : '0'), [short]);
  const plan = useMemo(
    () => buildPlan({ progress, log, today, readingLevels: LEVELS, rhythmLevels: RHYTHM_LEVELS, echoLevels: ECHO_LEVELS, readStages: READ_STAGES, short }),
    [progress, log, today, short],
  );
  const planMinutes = Math.round(plan.reduce((a, i) => a + i.minutes, 0));
  // finish the first lesson once its three parts are done
  useEffect(() => {
    if (!log.onboarded && plan.length && plan.every((i) => i.section === 'First lesson' && itemComplete(i))) setOnboarded();
  }, [plan, log.onboarded]);

  // research-style measures: cold accuracy, reading readiness, ear, independence, comfort
  const colds = coldChecks(8);
  const coldAcc = colds.length ? colds.reduce((a, s) => a + (s.accuracy ?? 0), 0) / colds.length : null;
  const stage = READ_STAGES.find((x) => x.id === log.readStage) ?? READ_STAGES[0];
  const gate = gateStatus(log.readPasses?.[stage.id] ?? []);
  const indep = independenceShare(7);
  const comforts = Object.entries(log.journal ?? {}).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 7).map(([, j]) => j.comfort).filter(Boolean);
  const minutesToday = (log.days[today]?.ms ?? 0) / 60000;
  const goal = log.dailyGoalMin;
  const st = streak();
  const pct = Math.min(1, minutesToday / goal);

  // reading: slowest and most-missed notes (enough attempts to mean something)
  const noteRows = Object.entries(progress.notes)
    .map(([m, s]) => ({ m: +m, avg: s.totalMs / s.seen, miss: 1 - s.firstTry / s.seen, seen: s.seen }))
    .filter((r) => r.seen >= 3);
  const slowest = [...noteRows].sort((a, b) => b.avg - a.avg).slice(0, 5);
  const missed = [...noteRows].filter((r) => r.miss > 0).sort((a, b) => b.miss - a.miss).slice(0, 5);

  // timing: recent rhythm / play-in-time rounds
  const timing = log.sessions.filter((s) => (s.kind === 'rhythm' || s.kind === 'song') && s.meanDelta !== undefined).slice(-8);
  const tAcc = timing.length ? timing.reduce((a, s) => a + (s.accuracy ?? 0), 0) / timing.length : null;
  const tDelta = timing.length ? timing.reduce((a, s) => a + (s.meanDelta ?? 0), 0) / timing.length : null;

  const starsIn = (ids: number[]) => ids.reduce((a, id) => a + (progress.levels[id]?.stars ?? 0), 0);
  const tracks = [
    { name: 'Note reading', ids: levelsIn('reading').map((l) => l.id) },
    { name: 'Find the octave', ids: levelsIn('octave').map((l) => l.id) },
    { name: 'Rhythm', ids: RHYTHM_LEVELS.map((l) => l.id) },
  ];

  return (
    <div className="today">
      <div className="today-top">
        <div className="stat-tile goal-tile">
          <svg viewBox="0 0 80 80" className="ring" aria-hidden>
            <circle cx="40" cy="40" r="32" className="ring-bg" />
            <circle cx="40" cy="40" r="32" className="ring-fg" strokeDasharray={`${pct * 201} 201`} transform="rotate(-90 40 40)" />
          </svg>
          <div>
            <div className="big">{Math.floor(minutesToday)}<small> / {goal} min</small></div>
            <div className="label">practised today</div>
            <div className="goal-ctl">
              goal
              <button onClick={() => setDailyGoal(goal - 5)}>−</button>
              <button onClick={() => setDailyGoal(goal + 5)}>+</button>
            </div>
          </div>
        </div>
        <div className="stat-tile">
          <div className="big">{st.current}<small> day{st.current === 1 ? '' : 's'}</small></div>
          <div className="label">streak 🔥 · best {st.best}</div>
        </div>
        <div className="stat-tile">
          <div className="big">{tAcc === null ? '–' : `${Math.round(tAcc * 100)}%`}</div>
          <div className="label">
            timing accuracy
            {tDelta !== null && <> · {Math.abs(tDelta) < 40 ? 'on the beat' : Math.abs(tDelta) <= 90 ? `a little ${tDelta < 0 ? 'ahead' : 'behind'} (~${Math.round(Math.abs(tDelta))} ms)` : tDelta < 0 ? `rushing (~${Math.round(-tDelta)} ms)` : `dragging (~${Math.round(tDelta)} ms)`}</>}
          </div>
        </div>
        <div className="stat-tile">
          <div className="big">{tracks.reduce((a, t) => a + starsIn(t.ids), 0)}<small> ★</small></div>
          <div className="label">{tracks.map((t) => `${t.name} ${starsIn(t.ids)}/${t.ids.length * 3}`).join(' · ')}</div>
        </div>
      </div>
      <div className="today-top second">
        <div className="stat-tile" title="Your first performance run of yesterday's passage, before warming up. The best sign of real learning.">
          <div className="big">{coldAcc === null ? '–' : `${Math.round(coldAcc * 100)}%`}</div>
          <div className="label">cold-check accuracy{colds.length ? ` · last ${colds.length}` : ' · none yet'}</div>
        </div>
        <div className="stat-tile" title="Move up a sight-reading stage after 3 clean first reads on 2 different days">
          <div className="big">{gate.qualifying}<small>/3</small></div>
          <div className="label">clean first reads · {stage.title}{gate.ready ? ' · ready to move up!' : ''}</div>
        </div>
        <div className="stat-tile">
          <div className="big">{log.echoBest ?? 0}<small> notes</small></div>
          <div className="label">longest phrase played back by ear</div>
        </div>
        <div className="stat-tile" title="Share of notes played this week with no glowing keys or finger numbers showing">
          <div className="big">{indep === null ? '–' : `${Math.round(indep * 100)}%`}</div>
          <div className="label">played without hints (7 days)</div>
        </div>
        <div className="stat-tile">
          <div className="big comfort-dots">{comforts.length ? comforts.map((c, i) => <span key={i} className={`dot ${c === 'relaxed' ? 'ok' : c === 'some tension' ? 'mid' : 'bad'}`} title={c} />) : '–'}</div>
          <div className="label">how your hands felt (recent logs)</div>
        </div>
      </div>

      <div className="today-grid">
        <section className="plan">
          <div className="plan-head">
            <h2>{log.onboarded ? "Today's practice" : 'Your first lesson'}</h2>
            {log.onboarded && (
              <div className="seg small">
                <button className={!short ? 'sel' : ''} onClick={() => setShort(false)}>Full</button>
                <button className={short ? 'sel' : ''} onClick={() => setShort(true)}>Short</button>
              </div>
            )}
          </div>
          <p className="sub">
            About {planMinutes} minutes, in this order.{' '}
            {new Date(`${today}T12:00:00`).getDay() === 6 ? 'Saturday: reading test and a recorded performance. ' : new Date(`${today}T12:00:00`).getDay() === 0 ? 'Sunday: a light day. ' : ''}
            Short, regular sessions beat long ones. Take a break if anything aches.
          </p>
          <ol>
            {plan.map((item, idx) => {
              const done = itemComplete(item);
              const newSection = idx === 0 || plan[idx - 1].section !== item.section;
              if (item.kind === 'journal')
                return (
                  <li key={item.id} className={`journal-item${done ? ' done' : ''}`}>
                    {newSection && <span className="section">{item.section}</span>}
                    <span className="check">{done ? '✓' : ''}</span>
                    <div className="plan-body">
                      <b>{item.title}</b>
                      <Journal date={today} />
                    </div>
                  </li>
                );
              return (
                <li key={item.id} className={done ? 'done' : ''}>
                  {newSection && <span className="section">{item.section}</span>}
                  <span className="check">{done ? '✓' : ''}</span>
                  <div className="plan-body">
                    <b>{item.title}</b>
                    <p>{item.detail}</p>
                    <span className="plan-progress">
                      {item.unit === 'check'
                        ? ''
                        : item.unit === 'minutes'
                        ? `${Math.min(item.goal, Math.floor(item.done))} / ${item.goal} min`
                        : `${Math.min(item.goal, item.done)} / ${item.goal} round${item.goal === 1 ? '' : 's'}`}
                    </span>
                  </div>
                  <button className={done ? 'ghost-btn' : 'primary-btn'} onClick={() => navigate(item.nav)}>
                    {done ? 'Again' : 'Start'}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="stats">
          <MinutesChart goal={goal} />
          <MasteryMap />
          <div className="chart-card note-lists">
            <div>
              <h3>Slowest to read</h3>
              {slowest.length ? slowest.map((r) => <div key={r.m}><b>{noteName(r.m)}</b> {(r.avg / 1000).toFixed(1)}s</div>) : <p className="sub">Play a few rounds of Sight Reading first.</p>}
            </div>
            <div>
              <h3>Most missed</h3>
              {missed.length ? missed.map((r) => <div key={r.m}><b>{noteName(r.m)}</b> {Math.round(r.miss * 100)}% missed</div>) : <p className="sub">Nothing yet. Nice!</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
