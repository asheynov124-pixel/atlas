import { useMemo, type ReactNode } from 'react';
import type { Metal } from '../../../server/arcade/types';
import type { Side } from '../../../server/factory/types';
import { SAMPLE, type Kind } from './ideas';
import { COLORS } from './track';
import { calm } from './sound';

const W = '#fff';
const G = '#ffc400';
const ICONS: Record<Kind, ReactNode> = {
  bowl: <><path d="M14 52h92a46 38 0 0 1-92 0z" fill={W} /><path d="M40 42q-9-11 0-24m20 24q-9-11 0-24m20 24q-9-11 0-24" stroke={G} strokeWidth="7" fill="none" strokeLinecap="round" /></>,
  leaf: <><path d="M60 108V52" stroke={G} strokeWidth="9" strokeLinecap="round" /><path d="M60 76C26 76 14 56 14 32c34 0 46 20 46 44zM60 58c0-28 14-46 48-46 0 30-16 46-48 46z" fill={W} /></>,
  hill: <><path d="M4 104 46 34l24 36 14-18 32 52z" fill={W} /><circle cx="92" cy="26" r="13" fill={G} /></>,
  home: <><path d="M18 106V56l42-36 42 36v50z" fill={W} /><path d="M48 106V74h24v32z" fill={G} /></>,
  note: <><path d="M44 90V26l50-10v62" stroke={W} strokeWidth="10" fill="none" /><ellipse cx="32" cy="92" rx="18" ry="13" fill={G} /><ellipse cx="82" cy="80" rx="18" ry="13" fill={G} /></>,
  paw: <><ellipse cx="60" cy="80" rx="28" ry="23" fill={W} />{[[26, 50], [48, 28], [74, 28], [95, 50]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="12" fill={G} />)}</>,
  jar: <><path d="M30 34h60v60a14 14 0 0 1-14 14H44a14 14 0 0 1-14-14zM26 14h68v14H26z" fill={W} />{[[50, 88], [71, 86], [60, 68]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="11" fill={G} />)}</>,
  moon: <><path d="M78 100A46 46 0 1 1 66 14a38 38 0 0 0 12 86z" fill={W} /><circle cx="92" cy="40" r="7" fill={G} /></>,
  book: <><path d="M58 30Q36 16 10 22v72q26-6 48 8zM62 30q22-14 48-8v72q-26-6-48 8z" fill={W} /><path d="M80 20h16v38l-8-8-8 8z" fill={G} /></>,
  dice: <><rect x="12" y="34" width="66" height="66" rx="14" fill={W} /><rect x="62" y="12" width="48" height="48" rx="11" fill={G} />{[[30, 52], [60, 82], [45, 67]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="7" fill="#22060c" />)}<circle cx="86" cy="36" r="7" fill="#22060c" /></>,
  gift: <><path d="M16 56h88v50H16zM10 34h100v18H10z" fill={W} /><path d="M52 34h16v72H52z" fill={G} /><path d="M58 32C36 34 26 12 42 10c12-1 17 12 18 22 1-10 6-23 18-22 16 2 6 24-16 22z" fill={G} /></>,
  run: <><circle cx="76" cy="20" r="13" fill={G} /><path d="M30 46l24-10 20 12-14 24 18 12-4 26M58 72 44 88H20M74 50l12 12h16" stroke={W} strokeWidth="11" fill="none" strokeLinecap="round" strokeLinejoin="round" /></>,
};
export const Icon = ({ kind }: { kind: Kind }) => (
  <svg viewBox="0 0 120 120" aria-hidden>
    {ICONS[kind]}
  </svg>
);

const DARK = { a: '#c9571a', b: '#2674bd' } as const;
export function Car({ side }: { side: Side }) {
  const wheel = (x: number) => (
    <>
      <circle cx={x} cy="66" r="20" fill="#1b1216" />
      <g className="wheel">
        <circle cx={x} cy="66" r="11" fill="#ddd" />
        <path d={`M${x - 10} 66h20M${x} 56v20`} stroke="#1b1216" strokeWidth="4" />
      </g>
    </>
  );
  return (
    <svg viewBox="0 0 220 90" aria-hidden className="car">
      <ellipse cx="110" cy="85" rx="100" ry="5" fill="#000" opacity=".3" />
      <path d="M4 18h34v9H26l6 24H18L13 27H4z" fill={DARK[side]} />
      <path d="M14 66V46q30-6 58-10l16-12h34l14 14q44 4 76 24 6 4 2 8z" fill={COLORS[side]} />
      <path d="M14 58h200v12H14z" fill={DARK[side]} />
      <path d="M84 40h54l-8-12H94z" fill="#1b1216" />
      <circle cx="108" cy="22" r="15" fill={W} />
      <path d="M108 17h15a15 15 0 0 1-1 12h-14z" fill="#1b1216" />
      <path d="M95 14a15 15 0 0 1 26 0z" fill={COLORS[side]} />
      <circle cx="66" cy="52" r="12" fill={W} />
      <text x="66" y="58" fontWeight="700" fontSize="17" fill="#22060c" textAnchor="middle">
        {side === 'a' ? 1 : 2}
      </text>
      <path d="M150 44q34 4 54 16" stroke={W} strokeWidth="4" fill="none" opacity=".7" />
      {wheel(44)}
      {wheel(176)}
    </svg>
  );
}

/** The grandstand, drawn once and repeated. */
export const CROWD = (() => {
  const skin = ['#ffd9b8', '#c98a5e', '#8a5a3c', '#f2b98c'];
  const shirt = ['#c8102e', '#ffc400', '#0f9d94', '#fff', '#5db4ff', '#ff8a3d'];
  let people = '';
  for (let y = 0; y < 3; y++)
    for (let i = 0; i < 24; i++) {
      const x = i * 20 + (y % 2 ? 10 : 0) + 3;
      const q = i * 7 + y * 5;
      people += `<rect x="${x}" y="${36 + y * 15}" width="14" height="16" rx="5" fill="${shirt[q % 6]}"/><circle cx="${x + 7}" cy="${32 + y * 15}" r="5.5" fill="${skin[q % 4]}"/>`;
      if (q % 9 === 0) people += `<path d="M${x + 14} ${40 + y * 15}V${20 + y * 15}h11l-4 4 4 4h-11" fill="${shirt[(q + 1) % 6]}" stroke="#22060c" stroke-width="1"/>`;
    }
  const posts = [0, 160, 320].map((x) => `<path d="M${x} 14h8v70h-8z" fill="#3b1f2b"/>`).join('');
  const signs = ([['ATLAS', 20, '#c8102e'], ['BUILD IT', 180, '#0f7d76'], ['GO GO GO', 340, '#22060c']] as const).map(([t, x, c]) => `<text x="${x}" y="88" font-family="Arial Black,Arial" font-weight="900" font-size="14" fill="${c}">${t}</text>`).join('');
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="92"><path d="M0 0h480v14H0z" fill="#7a0a1e"/><path d="M0 14h480v6H0z" fill="#ffc400"/><path d="M0 20h480v72H0z" fill="#5a3242"/>${posts}${people}<path d="M0 74h480v18H0z" fill="#fff"/>${signs}</svg>`)}")`;
})();

const AT = [0.1, 0.22, 0.32, 0.42, 0.5, 0.58, 0.68, 0.86];
/** The practice race's pretend app, which appears piece by piece. The two cars arrange it differently. */
export function DrawnPhone({ kind, side, progress }: { kind: Kind; side: Side; progress: number }) {
  const s = SAMPLE[kind];
  const b = side === 'b';
  const part = (i: number, el: ReactNode) => (
    <g key={i} className={progress >= AT[i] ? 'on' : ''}>
      {el}
    </g>
  );
  return (
    <svg className="drawn" viewBox="0 0 140 232" aria-hidden>
      <rect width="140" height="232" rx="22" fill="#3a2c35" />
      <rect x="6" y="6" width="128" height="220" rx="17" fill={W} />
      {part(0, <path d={b ? 'M6 82V23A17 17 0 0 1 23 6h94a17 17 0 0 1 17 17v59q-64 22-128 0z' : 'M6 92V23A17 17 0 0 1 23 6h94a17 17 0 0 1 17 17v69z'} fill={s.color} />)}
      {part(1, <svg x={b ? 11 : 47} y={b ? 30 : 18} width={b ? 34 : 46} height={b ? 34 : 46} viewBox="0 0 120 120">{ICONS[kind]}</svg>)}
      {part(2, <text x={b ? 50 : 70} y={b ? 52 : 82} fontSize={b ? 11.5 : 14} fontWeight="700" fill={W} textAnchor={b ? 'start' : 'middle'}>{s.name}</text>)}
      {s.rows.map((r, i) => {
        const y = 98 + i * 28;
        return part(
          i + 3,
          b ? (
            <>
              <rect x="14" y={y} width="112" height="24" rx="12" fill={s.color} opacity=".16" />
              <text x="24" y={y + 16} fontSize="11" fill="#22060c">{r}</text>
              <circle cx="114" cy={y + 12} r="6" fill={s.color} />
            </>
          ) : (
            <>
              <rect x="14" y={y + 4} width="16" height="16" rx="5" fill={s.color} />
              <text x="37" y={y + 16} fontSize="11" fill="#22060c">{r}</text>
              <path d={`M14 ${y + 26}h112`} stroke="#22060c" opacity=".15" />
            </>
          ),
        );
      })}
      {part(6, <><rect x="14" y="188" width="112" height="28" rx={b ? 14 : 8} fill={s.color} /><text x="70" y="206" fontSize="12" fontWeight="700" fill={W} textAnchor="middle">{s.button}</text></>)}
      {part(7, <><circle cx="122" cy="188" r="11" fill={G} /><path d="m117 188 4 4 6-8" stroke="#22060c" strokeWidth="3" fill="none" /></>)}
    </svg>
  );
}

const PAPER = ['#fff', '#ffc400', '#0f9d94', '#ff8a3d', '#5db4ff'];
/** Coins for a jackpot, paper for a finish. */
export function Rain({ coins, n = 40 }: { coins?: boolean; n?: number }) {
  const bits = useMemo(() => (calm() ? [] : Array.from({ length: n }, (_, i) => ({ left: `${Math.random() * 97}%`, delay: `${Math.random() * 0.9}s`, color: PAPER[i % PAPER.length] }))), [n]);
  return (
    <div className="rain" aria-hidden>
      {bits.map((b, i) => (
        <i key={i} className={coins ? 'coin' : 'paper'} style={{ left: b.left, animationDelay: b.delay, ...(!coins && { background: b.color }) }} />
      ))}
    </div>
  );
}

export const METAL: Record<Metal, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze', plain: 'Not tested' };
