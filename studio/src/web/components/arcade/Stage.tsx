import type { ReactNode } from 'react';
import type { Side } from '../../../server/factory/types';
import { cx } from '../ui';
import { Car, CROWD } from './art';
import { COLORS } from './track';

/** The track. Each car sits by how far along it is, and by its gap to the other one. */
export function Stage({ at, moving, call, winner }: { at: Record<Side, number>; moving: Record<Side, boolean>; call: string; winner?: Side | null }) {
  const rolling = moving.a || moving.b;
  const front = 0.3 + Math.max(at.a, at.b) * 0.2;
  const left = (s: Side) => (winner === s ? 1 : Math.max(0.02, Math.min(0.94, front + (at[s] - at[s === 'a' ? 'b' : 'a']) * 2.4)));
  return (
    <div className={cx('scene', !rolling && 'halt')}>
      <div className="stand" style={{ backgroundImage: CROWD }} />
      <div className="road" />
      <div className="kerb top-[110px]" />
      <div className="kerb bottom-0" />
      <div className="lines" />
      <div className={cx('gate', winner !== undefined && 'in')} />
      {(['a', 'b'] as const).map((s) => (
        <div key={s} className={cx('racer', `car-${s}`, !moving[s] && 'idle')} style={{ left: `calc((100% - var(--w)) * ${left(s)})` }}>
          <Car side={s} />
          <i className="puff" />
          <i className="puff" />
        </div>
      ))}
      <div className="call" role="status">
        {call}
      </div>
    </div>
  );
}

export function Legs({ at, legs }: { at: Record<Side, number>; legs: readonly string[] }) {
  return (
    <div className="legs" aria-hidden>
      {(['a', 'b'] as const).map((s) => (
        <i key={s} style={{ background: COLORS[s], left: `${at[s] * 100}%` }} />
      ))}
      <div style={{ gridTemplateColumns: `repeat(${legs.length}, 1fr)` }}>
        {legs.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
    </div>
  );
}

/** One side of the pits: who it is, what it is thinking, and the app taking shape. */
export function Pit({ side, name, note, thought, foot, children }: { side: Side; name: string; note: string; thought: string; foot: string; children: ReactNode }) {
  return (
    <section className="pit" style={{ borderColor: COLORS[side] }} aria-label={name}>
      <header>
        <b style={{ color: COLORS[side] }}>{name}</b>
        <span>{note}</span>
      </header>
      <div className="bubble">
        <p>{thought}</p>
      </div>
      {children}
      <footer>{foot}</footer>
    </section>
  );
}
