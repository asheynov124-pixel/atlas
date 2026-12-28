import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RaceBet } from '../../../server/arcade/types';
import { canPick, isCutShort, isFinishing, type FactoryJob, type Side } from '../../../server/factory/types';
import { api, dollars, money } from '../../lib/api';
import type { TimelineItem } from '../../lib/useRun';
import { MiniPhone, TryMode } from '../factory/Phone';
import { useProbe } from '../factory/probe';
import { useJob, useLive } from '../factory/useJob';
import { doingNow, stepsOf, type Moment } from '../factory/watching';
import { isBusy, isOver } from '../factory/words';
import { Spinner } from '../ui';
import { Rain } from './art';
import { FlipCard } from './Cards';
import { JACKPOT, tune, WIN } from './sound';
import { Legs, Pit, Stage } from './Stage';
import { useArcade } from './state';
import { callOf, chipsText, headline, LEGS, placeOf, statusOf, thoughtOf, whyText } from './track';

const SIDES = ['a', 'b'] as const;

export function LiveRace() {
  const { id } = useParams();
  const { job, problem, load, take } = useJob(id);
  if (job) return <Race key={job.id} job={job} load={load} take={take} />;
  if (!problem)
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  return (
    <div className="wrap">
      <h1 className="title">{problem.gone ? 'This race isn’t here any more' : 'This race couldn’t be loaded'}</h1>
      <p className="mt-2">{problem.gone ? 'It may have been removed from the list.' : problem.text}</p>
      {problem.gone ? (
        <Link to="/arcade/race" className="act">
          Back to the garage
        </Link>
      ) : (
        <button type="button" className="act" onClick={load}>
          Try again
        </button>
      )}
    </div>
  );
}

function Race({ job, load, take }: { job: FactoryJob; load: () => Promise<void>; take: (j: FactoryJob) => void }) {
  const { run, act, busy, spentNow } = useLive(job, load, take);
  const { refresh } = useArcade();
  const [bet, setBet] = useState<RaceBet | null>(null);
  const [trying, setTrying] = useState<Side | null>(null);
  /** They picked it here and now, so the card is still face down. */
  const [fresh, setFresh] = useState(false);
  const over = isOver(job);
  useEffect(() => {
    let gone = false;
    api.get<RaceBet>(`/arcade/race/${job.id}`).then((b) => !gone && setBet(b), () => {});
    // The chips they put on it have just left, or have just come back.
    void refresh();
    return () => {
      gone = true;
    };
  }, [job.id, over, refresh]);

  // Never more than two live apps at once, as on the race's own page.
  const live = trying === null && !job.picked;
  const probes = { a: useProbe(job, 'a', live, take), b: useProbe(job, 'b', live, take) };
  const keep = async (side: Side) => {
    if (!(await act(`pick:${side}`, 'pick', { side }))) return;
    setTrying(null);
    setFresh(true);
    void refresh();
  };
  const phone = (s: Side, items: Moment[]) => {
    const v = job.sides[s];
    const opens = v.opens === true && !!v.projectId;
    return (
      <MiniPhone src={opens && live ? probes[s].src : null} frameKey={probes[s].frameKey} frame={probes[s].frame} title={`${v.builderName || 'this'} version`} onOpen={opens ? () => setTrying(s) : undefined}>
        <Typing busy={isBusy(job, s)} last={items.at(-1)} failed={v.status === 'failed'} />
      </MiniPhone>
    );
  };

  return (
    <>
      {job.picked ? <Won job={job} side={job.picked} fresh={fresh} /> : over ? <Finish job={job} bet={bet} busy={busy} phone={phone} onTry={setTrying} onKeep={keep} /> : <Track job={job} bet={bet} items={run.items} busy={busy} spent={Math.max(spentNow, job.spentUsd)} phone={phone} act={act} />}
      {trying && <TryMode job={job} side={trying} onSide={setTrying} onClose={() => setTrying(null)} onPick={keep} canPick={canPick(job, trying)} />}
    </>
  );
}

type Phone = (s: Side, items: Moment[]) => React.ReactNode;

function Track({ job, bet, items, busy, spent, phone, act }: { job: FactoryJob; bet: RaceBet | null; items: TimelineItem[]; busy: string | null; spent: number; phone: Phone; act: (name: string, path: string, body?: unknown) => Promise<boolean> }) {
  const working = job.status === 'working';
  const steps = { a: stepsOf(items, 'a'), b: stepsOf(items, 'b') };
  const at = { a: placeOf(job, 'a', steps.a), b: placeOf(job, 'b', steps.b) };
  const name = (s: Side) => job.sides[s].builderName || (s === 'a' ? 'Orange car' : 'Blue car');
  const lead = at.a === at.b ? null : at.a > at.b ? 'a' : 'b';
  const pickable = isCutShort(job) && (canPick(job, 'a') || canPick(job, 'b'));
  return (
    <>
      <Stage at={at} moving={{ a: working && (isBusy(job, 'a') || !job.done.includes('brief')), b: working && (isBusy(job, 'b') || !job.done.includes('brief')) }} call={callOf(job, at)} />
      <div className="wrap">
        <Legs at={at} legs={LEGS} />
        {!working && (
          <div className="flag" role="status">
            <h1>{job.status === 'paused' ? 'Pit stop' : job.status === 'waiting' ? 'It has a question' : 'The race has stopped'}</h1>
            <p>{job.question?.text ?? job.message}</p>
            {(job.status === 'stopped' || job.status === 'failed') && (
              <button type="button" className="act" disabled={!!busy} onClick={() => act('continue', 'continue')}>
                {job.status === 'failed' ? 'Try again' : 'Carry on'}
              </button>
            )}
            {(job.status === 'paused' || job.status === 'waiting' || pickable) && (
              <Link to={`/factory/${job.id}`} className="act">
                {job.status === 'paused' ? 'Raise the limit or pick one' : job.status === 'waiting' ? 'Answer it' : 'Pick one as it is'}
              </Link>
            )}
          </div>
        )}
        <div className="pits">
          {SIDES.map((s) => (
            <Pit key={s} side={s} name={name(s)} note={lead ? (lead === s ? '1st' : '2nd') : bet?.side === s ? 'Your pick' : ''} thought={thoughtOf(job, s, steps[s])} foot={isBusy(job, s) && steps[s].length && job.sides[s].status !== 'testing' ? doingNow(steps[s]) : statusOf(job, s)}>
              {phone(s, steps[s])}
            </Pit>
          ))}
        </div>
        <div className="till">
          <p className="flex justify-between gap-3">
            <span>
              Real money spent: <b>{money(spent)}</b> (estimate)
            </span>
            <span>Stops at {dollars(job.limitUsd)}</span>
          </p>
          <div aria-hidden>
            <i style={{ width: `${Math.min(100, (spent / job.limitUsd) * 100)}%` }} />
          </div>
          {working && <p className="mt-2">A real race takes a while. You can leave, and it keeps going.</p>}
          <div className="mt-1 flex flex-wrap items-center gap-x-5">
            <Link to={`/factory/${job.id}`} className="tap font-bold underline">
              See every step
            </Link>
            {working && (
              <button type="button" className="tap font-bold underline" disabled={!!busy} onClick={() => act('stop', 'stop')}>
                {busy === 'stop' ? 'Stopping' : 'Stop the race'}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** What the phone shows before there is an app in it: the code going in. */
function Typing({ busy, last, failed }: { busy: boolean; last?: Moment; failed: boolean }) {
  const code = last?.kind === 'writing' ? last.code : last?.kind === 'did' ? last.code : undefined;
  return (
    <div className="typing">
      {code && busy ? <pre>{code.slice(-420)}</pre> : <p>{failed ? 'This one broke down' : busy ? 'Taking shape' : 'Nothing to show yet'}</p>}
    </div>
  );
}

function Finish({ job, bet, busy, phone, onTry, onKeep }: { job: FactoryJob; bet: RaceBet | null; busy: string | null; phone: Phone; onTry: (s: Side) => void; onKeep: (s: Side) => void }) {
  const r = bet?.result;
  const winner = r?.winner === 'a' || r?.winner === 'b' ? r.winner : null;
  const known = !!r;
  useEffect(() => {
    if (known) tune(WIN);
  }, [known]);
  const at = { a: winner === 'b' ? 0.95 : 1, b: winner === 'a' ? 0.95 : 1 };
  return (
    <>
      {winner && <Rain />}
      <Stage at={at} moving={{ a: false, b: false }} call={r ? headline(r) : 'Checking the photo finish'} winner={winner} />
      <div className="wrap">
        {r && (
          <p className="mt-4 text-center">
            {whyText(r)} <b>{chipsText(bet!)}</b>
          </p>
        )}
        <h1 className="title text-center">Which one do you keep?</h1>
        <p className="mt-1 text-center">The checks decide the race. The app is your choice.</p>
        <div className="pits">
          {SIDES.map((s) => {
            const v = job.sides[s];
            const score = r?.[s];
            return (
              <Pit key={s} side={s} name={v.builderName} note={winner === s ? 'Winner' : ''} thought={v.status === 'failed' ? v.error ?? 'It didn’t work out.' : score ? `${score.passed} of ${score.of} checks passed, ${score.serious ? `${score.serious} serious problem${score.serious === 1 ? '' : 's'}` : 'nothing serious wrong'}.` : (v.verdict ?? '')} foot={v.direction.split(':')[0]}>
                {phone(s, [])}
                {v.opens && (
                  <button type="button" className="small" onClick={() => onTry(s)}>
                    Try it
                  </button>
                )}
                {canPick(job, s) && (
                  <button type="button" className="small gold" disabled={!!busy} onClick={() => onKeep(s)}>
                    {busy === `pick:${s}` ? 'Keeping it' : 'Keep this one'}
                  </button>
                )}
              </Pit>
            );
          })}
        </div>
        <p className="note text-center">
          <Link to={`/factory/${job.id}`} className="tap font-bold underline">
            See every check
          </Link>
        </p>
      </div>
    </>
  );
}

function Won({ job, side, fresh }: { job: FactoryJob; side: Side; fresh: boolean }) {
  const { data, failed, refresh } = useArcade();
  const [open, setOpen] = useState(!fresh);
  const v = job.sides[side];
  const card = data?.cards.find((c) => c.projectId === v.projectId);
  if (!card)
    return (
      <div className="wrap text-center">
        {data && !failed ? <p className="mt-10">This app isn’t in Atlas any more.</p> : failed ? <button type="button" className="act" onClick={refresh}>Try again</button> : <div className="grid place-items-center py-20"><Spinner /></div>}
      </div>
    );
  const jackpot = card.metal === 'gold';
  return (
    <div className="wrap text-center">
      {open && fresh && <Rain coins={jackpot} n={jackpot ? 50 : 16} />}
      <h1 className="title">{open ? (jackpot ? 'Jackpot!' : card.name) : 'Your app is ready'}</h1>
      <p className="mt-1">{open ? job.ask : 'Tap the card to see what you won.'}</p>
      <FlipCard
        card={card}
        live={v.opens === true && !isFinishing(job)}
        open={open}
        onOpen={() => {
          setOpen(true);
          tune(jackpot ? JACKPOT : [440, 554, 659]);
        }}
      />
      {open && (
        <>
          <p className="mt-4" role="status">
            {job.status === 'working' ? 'An AI is working on it right now.' : `${card.line}. ${card.next}`}
          </p>
          <Link to={`/build/${v.projectId}?view=app`} className="act">
            Open your app
          </Link>
          {card.metal !== 'gold' && (
            <Link to={`/factory/${job.id}`} className="act white">
              {job.status === 'working' ? 'Watch the fixes' : 'Finish it to turn it gold'}
            </Link>
          )}
          <p className="note">
            <Link to="/arcade/shelf" className="tap font-bold underline">
              See it on your shelf
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
