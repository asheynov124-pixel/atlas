import type { ReactNode } from 'react';

/*
 * One small drawing per workflow, drawn from what it does. Colours come from .scene in styles.css:
 * four shades of one hue, and --hot, which only ever marks the answer. They never move.
 */
const field = 'var(--field)';
const back = 'var(--back)';
const mid = 'var(--mid)';
const pale = 'var(--pale)';
const hot = 'var(--hot)';

function Scene({ hue, w, h, children }: { hue: number; w: number; h: number; children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="scene block h-auto w-full rounded-[1.25rem]" style={{ '--h': hue } as React.CSSProperties} aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <rect width={w} height={h} fill={field} />
      {children}
    </svg>
  );
}

/** An app on the belt, with more of it built at each stage. */
function Part({ x, y, stage, won }: { x: number; y: number; stage: 1 | 2 | 3 | 4; won?: boolean }) {
  const body = won ? hot : stage > 2 ? pale : mid;
  const ink = won ? field : stage > 2 ? mid : back;
  return (
    <g transform={`translate(${x} ${y})`}>
      {stage > 1 ? <rect width="32" height="46" rx="6" fill={body} /> : <rect x="1.5" y="1.5" width="29" height="43" rx="5" stroke={mid} strokeWidth="3" strokeDasharray="4 6" />}
      {stage > 1 && <rect x="6" y="7" width="20" height="4" rx="2" fill={ink} />}
      {stage > 2 && <rect x="6" y="16" width="20" height="11" rx="3" fill={ink} />}
      {stage > 3 && !won && <path d="M8 33h16M8 39h9" stroke={ink} strokeWidth="3" />}
      {won && <path d="m10.5 35.5 4 4 7.5-7.5" stroke={ink} strokeWidth="3.5" />}
    </g>
  );
}

/** Two builds race out of the same factory; the third AI looks both over. */
export function FactoryScene() {
  const lane = (y: number, parts: ReactNode) => (
    <g>
      {parts}
      <path d={`M400 ${y}H66a5.5 5.5 0 0 0 0 11h334Z`} fill={mid} />
      {Array.from({ length: 18 }, (_, i) => (
        <circle key={i} cx={96 + i * 17} cy={y + 5.5} r="2" fill={field} />
      ))}
    </g>
  );
  return (
    <Scene hue={285} w={400} h={168}>
      <path d="M322 20 249 168h146Z" fill={back} opacity=".55" />
      <path d="M0 168V44l26-20v20l27-20v20l27-20v144Z" fill={back} />
      <path d="M56 74V52a10 10 0 0 1 10-10h14v32ZM56 146v-22a10 10 0 0 1 10-10h14v32Z" fill={field} />
      <path d="M12 60h11v13H12ZM30 60h11v13H30ZM12 91h11v13H12ZM30 91h11v13H30ZM12 122h11v13H12ZM30 122h11v13H30Z" fill={mid} />
      {lane(
        74,
        <>
          <Part x={104} y={28} stage={1} />
          <Part x={170} y={28} stage={2} />
          <Part x={236} y={28} stage={3} />
          <Part x={306} y={28} stage={4} />
        </>,
      )}
      {lane(
        146,
        <>
          <Part x={122} y={100} stage={1} />
          <Part x={192} y={100} stage={2} />
          <Part x={262} y={100} stage={3} />
          <Part x={334} y={100} stage={4} won />
        </>,
      )}
      <path d="M322 0v6" stroke={pale} strokeWidth="3" />
      <path d="M308 20a14 14 0 0 1 28 0Z" fill={pale} />
    </Scene>
  );
}

/** The app you named, cracked and missing a piece, and your copy with that piece put right. */
export function CloneScene() {
  return (
    <Scene hue={200} w={180} h={136}>
      <g transform="rotate(-9 60 90)">
        <rect x="18" y="34" width="82" height="130" rx="13" fill={back} />
        <rect x="28" y="46" width="36" height="7" rx="3.5" fill={mid} />
        <rect x="28" y="60" width="62" height="28" rx="7" fill={mid} />
        <path d="m58 32-8 18 12 11-14 16 9 11-7 11" stroke={field} strokeWidth="4" />
        <rect x="29.5" y="99.5" width="59" height="19" rx="7" stroke={mid} strokeWidth="3" strokeDasharray="1 7" />
      </g>
      <rect x="84" y="16" width="84" height="150" rx="14" fill={field} stroke={field} strokeWidth="10" />
      <rect x="84" y="16" width="84" height="150" rx="14" fill={pale} />
      <rect x="95" y="28" width="38" height="7" rx="3.5" fill={mid} />
      <rect x="95" y="43" width="62" height="32" rx="7" fill={mid} />
      <rect x="95" y="85" width="62" height="25" rx="8" fill={hot} />
      <path d="m119 97 5 5 9-10" stroke={field} strokeWidth="4" />
      <path d="M98 123h54" stroke={mid} strokeWidth="5" opacity=".5" />
    </Scene>
  );
}

/** Everyone starts from the same past. The AIs fan out one way, you go another. */
export function DuelScene() {
  return (
    <Scene hue={250} w={180} h={136}>
      <g transform="translate(0 4)">
      <path d="M74 72C102 74 128 90 180 110V38C140 44 106 64 74 72Z" fill={back} />
      <path d="M74 72c26 1 44 10 78 28M74 72c30-2 50 1 84 4M74 72c28-4 46-14 78-20" stroke={mid} strokeWidth="3.5" />
      <circle cx="152" cy="100" r="4.5" fill={mid} />
      <circle cx="158" cy="76" r="4.5" fill={mid} />
      <circle cx="152" cy="52" r="4.5" fill={mid} />
      <path d="M0 94c12-4 14-16 26-14s14 14 26 8 12-14 22-16" stroke={pale} strokeWidth="4" />
      <path d="M74 72c20-6 36-34 70-44" stroke={hot} strokeWidth="5" />
      <circle cx="146" cy="27" r="8" fill={hot} />
      <circle cx="74" cy="72" r="6" fill={pale} stroke={field} strokeWidth="3" />
      </g>
    </Scene>
  );
}

/** A two-family house, solid up to the most you should pay and faint above it. */
export function HouseScene() {
  const door = (x: number) => (
    <g>
      <rect x={x} y="96" width="14" height="28" rx="1.5" fill={field} />
      <circle cx={x + 10.5} cy="111" r="1.3" fill={pale} />
      <path d={`M${x - 4} 124h22`} stroke={mid} strokeWidth="4" />
    </g>
  );
  return (
    <Scene hue={335} w={180} h={136}>
      <g transform="translate(0 -4)">
      <path d="M0 140V88l16-13 16 13v52ZM148 140V84l16-13 16 13v56Z" fill={back} />
      <path d="M106 50V22h12v28ZM36 64l27-32 27 32 27-32 27 32Z" fill={back} />
      <path d="M46.97 51h32.06L90 64l10.97-13h32.06L144 64v3H36v-3Z" fill={mid} />
      <rect x="42" y="67" width="96" height="59" fill={pale} />
      <path d="M50 75h13v13H50ZM69 75h13v13H69ZM98 75h13v13H98ZM117 75h13v13h-13ZM50 99h14v16H50ZM116 99h14v16h-14Z" fill={mid} />
      <path d="M90 68v56" stroke={mid} strokeWidth="1.5" opacity=".6" />
      {door(71)}
      {door(95)}
      <path d="M0 126h180v14H0Z" fill={mid} />
      <path d="M2 49h136" stroke={hot} strokeWidth="4" />
      <path d="m136 49 10-11h22a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5h-22Z" fill={hot} />
      <circle cx="148" cy="49" r="3" fill={field} />
      </g>
    </Scene>
  );
}

/** The order you were about to place, over a falling price, scratched out in pen. */
export function TradeScene() {
  const candles: [x: number, top: number, bottom: number, wickTop: number, wickBottom: number][] = [
    [46, 74, 92, 66, 98],
    [62, 68, 84, 62, 94],
    [78, 82, 102, 76, 108],
    [94, 100, 116, 92, 126],
    [110, 112, 136, 106, 142],
    [126, 134, 154, 126, 160],
  ];
  return (
    <Scene hue={20} w={180} h={136}>
      <g transform="translate(90 68) scale(.74) translate(-90 -98)">
      <g transform="rotate(5 90 98)">
        <path d="M42 20h96a10 10 0 0 1 10 10v22a7 7 0 0 0 0 14v102a10 10 0 0 1-10 10H42a10 10 0 0 1-10-10V66a7 7 0 0 0 0-14V30a10 10 0 0 1 10-10Z" fill={pale} />
        <path d="M46 34h34M46 44h20" stroke={mid} strokeWidth="5" />
        <path d="M44 59h92" stroke={mid} strokeWidth="2" strokeDasharray="0 6" />
        {candles.map(([x, top, bottom, wt, wb]) => (
          <g key={x}>
            <path d={`M${x + 4.5} ${wt}V${wb}`} stroke={mid} strokeWidth="2" />
            <rect x={x} y={top} width="9" height={bottom - top} rx="2" fill={mid} />
          </g>
        ))}
      </g>
      <path d="M20 132C62 112 112 84 154 56C118 88 70 122 38 156C84 138 128 114 164 92" stroke={hot} strokeWidth="8" />
      </g>
    </Scene>
  );
}
