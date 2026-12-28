import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { PracticeResponse } from '../../../server/arcade/types';
import type { Side } from '../../../server/factory/types';
import { DrawnPhone, Rain } from './art';
import { practiceLines, type Kind } from './ideas';
import { beep, calm, tune, WIN } from './sound';
import { Legs, Pit, Stage } from './Stage';
import { useArcade } from './state';

const LEGS = ['Plan', 'Look', 'Build', 'Test', 'Fix'];
const DOING = ['Planning', 'Choosing the look', 'Building', 'Testing', 'Fixing'];
interface Run extends PracticeResponse {
  side: Side;
  chips: number;
  kind: Kind;
  names: Record<Side, string>;
}

/** Pretend from start to finish, and it says so. */
export function Practice() {
  const run = useLocation().state as Run | null;
  if (!run) return <Navigate to="/arcade/race" replace />;
  return <PracticeRun run={run} />;
}

function PracticeRun({ run }: { run: Run }) {
  const nav = useNavigate();
  const { refresh } = useArcade();
  const [at, setAt] = useState<Record<Side, number>>({ a: 0, b: 0 });
  const [over, setOver] = useState(false);
  const [cheers, setCheers] = useState(0);
  const tempo = useRef({ a: Math.random() * 6, b: Math.random() * 6, t: 0 });
  const started = at.a > 0;

  useEffect(() => {
    if (over) return;
    if (!started) tune([330, 330, 330, 660]);
    const t = window.setTimeout(
      () => {
        const x = tempo.current;
        x.t++;
        const step = (s: Side) => 0.012 + (Math.sin(x.t / 4 + x[s]) + 1) * 0.012 + Math.random() * 0.012;
        const loser: Side = run.winner === 'a' ? 'b' : 'a';
        const w = Math.min(1, at[run.winner] + step(run.winner) + (at[loser] > 0.8 && at[loser] > at[run.winner] ? 0.03 : 0));
        const l = Math.min(0.985, at[loser] + step(loser));
        setAt({ [run.winner]: w, [loser]: l } as Record<Side, number>);
        beep(180 + Math.max(w, l) * 420, 0.04, 'square', 0.02);
        if (w >= 1) {
          setOver(true);
          tune(run.winner === run.side || !run.chips ? WIN : [392, 330]);
          refresh();
        }
      },
      started ? (calm() ? 150 : 420) : 1100,
    );
    return () => window.clearTimeout(t);
  }, [at, over, started, run, refresh]);

  const gap = at.a - at.b;
  const lead: Side = gap >= 0 ? 'a' : 'b';
  const call = over
    ? `${run.names[run.winner]} wins! ${!run.chips ? '' : run.paid ? `You get ${run.paid} chips.` : 'Not your car this time.'}`
    : !started
      ? 'Three, two, one…'
      : Math.abs(gap) < 0.02
        ? 'Neck and neck!'
        : Math.max(at.a, at.b) > 0.8
          ? 'Last stretch!'
          : `${run.names[lead]} is in front`;
  const line = (s: Side) => {
    if (over) return s === run.winner ? 'Done! What a race.' : 'So close. Good race!';
    if (!started) return 'Reading your idea.';
    const leg = Math.min(4, Math.floor(at[s] * 5));
    return practiceLines(run.kind, s === 'a' ? 0 : 1)[leg][at[s] * 5 - leg > 0.5 ? 1 : 0];
  };
  return (
    <>
      {(over || cheers > 0) && <Rain key={over ? 'over' : cheers} n={over ? 40 : 6} />}
      <Stage at={at} moving={{ a: started && !over, b: started && !over }} call={call} winner={over ? run.winner : undefined} />
      <div className="wrap">
        <Legs at={at} legs={LEGS} />
        {over ? (
          <>
            <button type="button" className="act" onClick={() => nav('/arcade/race')}>
              Race again
            </button>
            <p className="note text-center">
              That was practice, so there is nothing to keep.{' '}
              <Link to="/arcade" className="tap font-bold underline">
                Spin for a new idea
              </Link>
            </p>
          </>
        ) : (
          <button
            type="button"
            className="cheer"
            onClick={() => {
              setCheers((n) => n + 1);
              beep(400 + (cheers % 6) * 70, 0.06);
            }}
          >
            {['Cheer for ' + run.names[run.side], 'Louder!', 'They heard you!', 'Go go go!'][cheers ? 1 + (cheers % 3) : 0]}
          </button>
        )}
        <div className="pits">
          {(['a', 'b'] as const).map((s) => (
            <Pit key={s} side={s} name={run.names[s]} note={over ? (s === run.winner ? 'Winner' : '2nd') : !started ? (s === run.side ? 'Your pick' : '') : (s === lead ? '1st' : '2nd')} thought={line(s)} foot={over ? 'Pretend app' : DOING[Math.min(4, Math.floor(at[s] * 5))]}>
              <DrawnPhone kind={run.kind} side={s} progress={at[s]} />
            </Pit>
          ))}
        </div>
      </div>
    </>
  );
}
