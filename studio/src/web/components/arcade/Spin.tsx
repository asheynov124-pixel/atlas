import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CostHint } from '../CostHint';
import { cx } from '../ui';
import { Icon } from './art';
import { REELS, spin, type Kind, type Stops } from './ideas';
import { beep, calm } from './sound';
import { landed, useMachine } from './state';

type Cell = { text: string; kind?: Kind };
interface Roll {
  cells: Cell[];
  ms: number;
}

export function Spin() {
  const nav = useNavigate();
  const [m, setM] = useMachine();
  const [rolls, setRolls] = useState<(Roll | null)[]>([null, null, null]);
  const [down, setDown] = useState(false);
  const timers = useRef<number[]>([]);
  const ticket = useRef<HTMLDivElement>(null);
  const rolling = rolls.some(Boolean);
  const stuck = m.held.every(Boolean);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));

  const pull = () => {
    if (rolling) return;
    if (stuck) return beep(160, 0.2);
    beep(220, 0.12);
    setDown(true);
    later(380, () => setDown(false));
    const to: Stops = spin(m.at, m.held);
    if (calm()) return setM((x) => landed(x, to));
    const next = REELS.map((reel, i): Roll | null => {
      if (m.held[i]) return null;
      const between = Array.from({ length: 12 + i * 6 }, () => reel[Math.floor(Math.random() * reel.length)]);
      return { cells: [reel[m.at[i]], ...between, reel[to[i]]], ms: 1100 + i * 550 };
    });
    setRolls(next);
    const last = Math.max(...next.map((r) => r?.ms ?? 0));
    for (let t = 90; t < last; t += 90) later(t, () => beep(300 + Math.random() * 80, 0.03, 'square', 0.015));
    next.forEach((r, i) => r && later(r.ms, () => beep(520 + i * 130, 0.14, 'triangle', 0.1)));
    later(last + 60, () => {
      setM((x) => landed(x, to));
      setRolls([null, null, null]);
      later(60, () => ticket.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
    });
  };

  return (
    <div className="wrap">
      <div className="mach">
        <div className="sign">
          <span className="bulbs" />
          <span className="bulbs" />
          <h1>What will you make?</h1>
          <p>Spins are always free.</p>
        </div>
        <div className="cab">
          <div className="reels">
            {REELS.map((reel, i) => (
              <div key={i} className="row">
                <Reel roll={rolls[i]} still={reel[m.at[i]]} />
                <button
                  type="button"
                  className="hold"
                  aria-pressed={m.held[i]}
                  aria-label={`${m.held[i] ? 'Let go of' : 'Hold'} “${reel[m.at[i]].text}”`}
                  disabled={rolling}
                  onClick={() => {
                    beep(m.held[i] ? 440 : 660);
                    setM((x) => ({ ...x, held: x.held.map((h, k) => (k === i ? !h : h)) }));
                  }}
                >
                  {m.held[i] ? 'Held' : 'Hold'}
                </button>
              </div>
            ))}
          </div>
          <button type="button" className={cx('lever', down && 'down')} aria-label="Pull the lever" onClick={pull}>
            <i />
          </button>
        </div>
        <button type="button" className="act red" onClick={pull} disabled={rolling || stuck}>
          {stuck ? 'Let one go to spin' : m.idea ? 'Spin again' : 'Spin'}
        </button>
      </div>
      <div ref={ticket} className="scroll-mb-6" aria-live="polite">
        {m.idea && !rolling && (
          <>
            <div className="ticket">
              <Icon kind={m.idea.kind} />
              <p className="idea">{m.idea.text}.</p>
            </div>
            <button type="button" className="act" onClick={() => nav('/arcade/race')}>
              Take it to the races
            </button>
            <CostHint className="on-red mt-3 text-center" what="race" label="A real race" />
          </>
        )}
      </div>
    </div>
  );
}

function Reel({ roll, still }: { roll: Roll | null; still: Cell }) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    if (!roll || !el) return;
    const move = el.animate([{ transform: 'none' }, { transform: `translateY(-${((roll.cells.length - 1) / roll.cells.length) * 100}%)` }], { duration: roll.ms, easing: 'cubic-bezier(.15,.6,.25,1.02)', fill: 'forwards' });
    return () => move.cancel();
  }, [roll]);
  return (
    <div className="win">
      <div ref={strip} aria-hidden={!!roll}>
        {(roll?.cells ?? [still]).map((c, i) => (
          <div key={i} className="cell">
            {c.kind && <Icon kind={c.kind} />}
            <span>{c.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
