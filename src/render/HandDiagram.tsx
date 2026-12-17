import type { GuideDiagram, GuideHand } from '../music/levelGuides';
import { isBlack, pitchClassName } from '../music/pitch';
import { parse, toMidi } from '../music/spelling';

const WW = 34;
const WH = 122;
const BW = 22;
const BH = 66;
const HAND_COLOR = { R: '#46d2ff', L: '#ff79c1' };
const INK = '#101327';

function FingerNumber({ x, y, hand, number }: { x: number; y: number; hand: GuideHand; number: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="12" fill={HAND_COLOR[hand]} stroke={INK} strokeWidth="2" />
      <text y="5.5" textAnchor="middle" fontSize="16" fontWeight="900" fill={INK}>{number}</text>
    </g>
  );
}

// Seen from the player's side. Mirror the outline, keeping the numbers upright.
const tips = [[-67, 77], [-34, 23], [0, 14], [34, 24], [67, 45]];
function HandShape({ hand, active }: { hand: GuideHand; active: number[] }) {
  const dir = hand === 'R' ? 1 : -1;
  return (
    <g strokeLinejoin="round">
      <g transform={`scale(${dir} 1)`} stroke={HAND_COLOR[hand]}>
        <path
          d="M-28 147 C-30 125 -58 113 -77 85 C-88 68 -70 57 -58 67
             L-40 84 Q-36 87 -38 78 L-47 26 C-50 7 -24 3 -21 21
             L-17 61 Q-15 68 -13 61 L-13 15 C-13 -2 12 -3 13 14 L13 60 Q15 68 17 60
             L21 23 C24 5 49 9 47 27 L42 67 Q43 74 46 68 L55 41
             C62 24 85 33 79 51 L65 104 C61 119 48 127 47 147 Z"
          fill={hand === 'R' ? '#174767' : '#652c54'} strokeWidth="2.5"
        />
        <path d="M-37 86 Q-26 91 -23 100 M-27 136 Q8 140 47 136" fill="none" opacity=".45" strokeWidth="2" strokeLinecap="round" />
      </g>
      {active.map((number) => {
        const [x, y] = tips[number - 1];
        return <FingerNumber key={number} x={dir * x} y={y} hand={hand} number={number} />;
      })}
      <text x={dir * 12} y="112" fill="#fff" textAnchor="middle" fontSize="14" fontWeight="800">
        {hand === 'R' ? 'Right hand' : 'Left hand'}
      </text>
    </g>
  );
}

export function HandDiagram({ d, range = [] }: { d: GuideDiagram; range?: number[] }) {
  const fingers = (d.fingers ?? []).map((f) => ({ ...f, midi: toMidi(parse(f.note)) }));
  const marks = (d.marks ?? []).map((m) => ({ ...m, midi: toMidi(parse(m.note)) })).sort((a, b) => a.midi - b.midi);
  const hands = (['L', 'R'] as const).filter((h) => fingers.some((f) => f.hand === h));
  const top = marks.length ? 46 : 2;
  const all = [...fingers, ...marks].map((m) => m.midi);
  let low = Math.min(...all, ...range) - 2;
  let high = Math.max(...all, ...range) + 2;
  while (isBlack(low)) low--;
  while (isBlack(high)) high++;

  const notes = Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const whites = notes.filter((n) => !isBlack(n));
  const center = (n: number) => isBlack(n) ? (whites.indexOf(n - 1) + 1) * WW : (whites.indexOf(n) + 0.5) * WW;
  const width = whites.length * WW;
  const bottom = top + WH;
  const description = fingers.map((f) => `${f.hand === 'R' ? 'Right' : 'Left'} finger ${f.finger} on ${f.note}`);
  return (
    <figure className="hand-diagram">
      <div className="hand-keys">
        <svg style={{ minWidth: whites.length * 22 }} viewBox={`-3 0 ${width + 6} ${bottom + (hands.length ? 164 : 8)}`} role="img"
          aria-label={[d.label, ...description, ...marks.map((m) => m.text)].join('. ')}>
          {whites.map((n) => {
            const hand = fingers.find((f) => f.midi === n)?.hand;
            const marked = marks.some((m) => m.midi === n);
            const fill = hand === 'R' ? '#d1f4ff' : hand === 'L' ? '#ffdaef' : marked ? '#ffe6ad' : '#f4f5fb';
            return (
              <g key={n} transform={`translate(${center(n)} ${top})`}>
                <rect x={-WW / 2} y="4" width={WW} height={WH} rx="4" fill={hand ? HAND_COLOR[hand] : '#939ab5'} stroke={INK} />
                <rect x={-WW / 2} width={WW} height={WH} rx="4" fill={fill} stroke={INK} strokeWidth="1.5" />
                <text y={WH - 8} textAnchor="middle" fontSize="14" fontWeight="800" fill={hand || marked ? INK : '#59607b'}>
                  {pitchClassName(n)}
                </text>
                {n === 60 && <circle cx="-10" cy={WH - 13} r="3.6" fill="#ffaf29" stroke="#995400" />}
              </g>
            );
          })}
          {notes.filter(isBlack).map((n) => (
            <g key={n} transform={`translate(${center(n)} ${top})`}>
              <rect x={-BW / 2} width={BW} height={BH} rx="3" fill={marks.some((m) => m.midi === n) ? '#ffb13c' : '#212538'} stroke="#070915" strokeWidth="2" />
              <path d="M-7 60 H7" stroke="white" opacity=".26" strokeWidth="3" strokeLinecap="round" />
            </g>
          ))}
          {fingers.map((f) => (
            <FingerNumber key={f.midi} x={center(f.midi)} y={top + (isBlack(f.midi) ? BH - 17 : WH - 38)} hand={f.hand} number={f.finger} />
          ))}
          {marks.map((m, i) => {
            const y = i % 2 ? 34 : 15;
            return (
              <g key={m.midi} transform={`translate(${center(m.midi)} 0)`} fill="#ffca66">
                <text y={y} textAnchor="middle" fontSize="14" fontWeight="800">{m.text}</text>
                <path d={`M0 ${y + 4} V${top}`} stroke="#ffca66" strokeWidth="2" />
              </g>
            );
          })}
          {hands.map((hand) => {
            const assigned = fingers.filter((f) => f.hand === hand);
            const xs = assigned.map((f) => center(f.midi));
            const x = Math.max(82, Math.min(width - 82, (Math.min(...xs) + Math.max(...xs)) / 2));
            return (
              <g key={hand} transform={`translate(${x} ${bottom + 12})`}>
                <HandShape hand={hand} active={assigned.map((f) => f.finger)} />
              </g>
            );
          })}
        </svg>
      </div>
      {d.label && <figcaption>{d.label}</figcaption>}
    </figure>
  );
}

function PostureExample({ correct }: { correct: boolean }) {
  const color = correct ? '#65efba' : '#ff8397';
  const label = correct ? 'Level wrist' : 'Dropped wrist';
  const caption = correct ? 'Curve your fingers and play on the tips.' : 'Avoid resting flat fingers on the keys.';
  return (
    <figure>
      <strong style={{ color }}><span aria-hidden>{correct ? '✓' : '✕'}</span> {label}</strong>
      <svg viewBox="0 0 200 104" role="img" aria-label={correct ? 'Rounded hand touching the key with a fingertip' : 'Bent wrist with fingers lying flat'}>
        <rect x="92" y="84" width="102" height="15" rx="4" fill="#929ab8" />
        <rect x="92" y="84" width="102" height="11" rx="3" fill="#f4f5fb" />
        <path d="M6 40 H94" stroke={color} strokeDasharray="4 4" strokeWidth="1.5" />
        {correct && <circle cx="125" cy="61" r="21" stroke={color} strokeDasharray="4 4" strokeWidth="1.5" fill="#65efba12" />}
        <g stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
          <path fill={correct ? '#174b48' : '#612d46'} d={correct
            ? 'M8 22 L68 27 Q81 28 97 19 Q124 4 144 15 L165 33 Q170 37 171 45 L175 74 Q175 84 167 84 Q160 84 159 76 L153 49 L133 35 Q110 33 93 47 L114 62 Q122 71 111 76 Q105 79 96 73 L73 57 Q66 52 56 53 L8 58 Z'
            : 'M8 25 L66 64 Q73 68 88 63 Q106 55 130 61 L179 69 Q192 72 185 81 Q183 84 174 84 L119 84 Q110 85 98 94 Q82 103 61 94 L8 64 Z'} />
          <path d={correct ? 'M93 47 Q88 43 83 44 M153 49 L160 46 M162 71 L168 70' : 'M119 84 L101 83 M148 66 L147 73 M169 76 L178 77'} fill="none" opacity=".65" />
          <path d={correct ? 'M13 40 H72' : 'M69 42 V77 M63 71 L69 77 L75 71'} strokeDasharray={correct ? '5 5' : undefined} fill="none" />
          <path d={correct ? 'M162 84 H172' : 'M129 84 H180'} strokeWidth="4" />
        </g>
      </svg>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export function HandPosture() {
  return (
    <div className="hand-posture">
      <PostureExample correct />
      <PostureExample correct={false} />
    </div>
  );
}
