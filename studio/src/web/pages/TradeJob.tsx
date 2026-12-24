import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { usd } from '../../server/house/maths';
import { cantCarryOn, isStale } from '../../server/trade/maths';
import { FRESH_DAYS, LIMIT_USD, type ContinueTradeRequest, type TradeEvent, type TradeJob as Job, type TradeResponse } from '../../server/trade/types';
import { api, ApiError, dollars, money, timeAgo } from '../lib/api';
import { useSpendLimit } from '../lib/store';
import { useRun, type RunEvent } from '../lib/useRun';
import { Badge, Button, Card, cx, EmptyState, Modal, Select, Spinner, toast } from '../components/ui';
import { Fold } from '../components/house/Findings';
import { AnswerCard } from '../components/trade/Answer';
import { CasesCard, ClaimsCard, GapsCard, PapersCard } from '../components/trade/Findings';
import { LossCard, MostCard } from '../components/trade/Loss';
import { ScoreCard } from '../components/trade/Score';
import { Story } from '../components/trade/Story';
import { daysOn, exitWords, isOver, TRADE_STATUS } from '../components/trade/words';

export default function TradeJob() {
  const { id } = useParams();
  const [job, setJob] = useState<Job | null>(null);
  const [problem, setProblem] = useState<{ text: string; gone: boolean } | null>(null);

  // Replies can arrive out of order; never go back to an older copy.
  const take = useCallback((j: Job) => setJob((cur) => (cur && cur.id === j.id && cur.updatedAt > j.updatedAt ? cur : j)), []);
  const load = useCallback(
    () =>
      api
        .get<TradeResponse>(`/trade/${id}`)
        .then((r) => {
          take(r.trade);
          setProblem(null);
        })
        .catch((e) => setProblem({ text: (e as Error).message, gone: e instanceof ApiError && e.status === 404 })),
    [id, take],
  );
  useEffect(() => {
    load();
    // Phones drop the connection in the background, so catch up when they come back.
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  if (job && job.id === id) return <TradeView key={job.id} job={job} load={load} take={take} />;
  if (!problem)
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  return (
    <EmptyState
      title={problem.gone ? 'This trade isn’t here any more' : 'This page couldn’t be loaded'}
      action={
        problem.gone ? (
          <Link to="/trade" className="inline-flex min-h-11 items-center font-medium text-accent">
            Back to your trades
          </Link>
        ) : (
          <Button size="lg" onClick={load}>
            Try again
          </Button>
        )
      }
    >
      {problem.gone ? 'It may have been deleted.' : problem.text}
    </EmptyState>
  );
}

function TradeView({ job, load, take }: { job: Job; load: () => Promise<void>; take: (j: Job) => void }) {
  const nav = useNavigate();
  const [spent, setSpent] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const working = job.status === 'working';

  // Progress arrives as events; each burst of them refreshes the job once.
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = useRun(working ? job.runId : null, (ev: RunEvent) => {
    const e = ev as TradeEvent | { type: 'end' };
    if (e.type === 'spend') setSpent(e.spentUsd);
    else if (e.type === 'job' || e.type === 'end') {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(load, 300);
    }
  });
  // The stream has ended but the job still says it is working: the server is starting up again.
  useEffect(() => {
    if (!working || run.status === 'running' || run.status === 'idle') return;
    const t = window.setTimeout(load, 2000);
    return () => window.clearTimeout(t);
  }, [working, run.status, load]);

  const attempt = async (name: string, what: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await what();
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      load();
      return false;
    } finally {
      setBusy(null);
    }
  };
  const post = (name: string, body?: unknown) => attempt(name, async () => take((await api.post<TradeResponse>(`/trade/${job.id}/${name}`, body)).trade));
  const carryOn = (body: ContinueTradeRequest = {}) => post('continue', body);
  const remove = async () => {
    if (await attempt('remove', () => api.del(`/trade/${job.id}`))) nav('/trade');
  };

  const { stock, odds, answer, score } = job;
  const over = isOver(job);
  const status = TRADE_STATUS[job.status];
  // What really happened is what they come back for, so once there is any of it, it follows the answer.
  const happened = !!(score?.end || score?.latest);
  const since = score && <ScoreCard job={job} />;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to="/trade" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-mute hover:text-ink">
        <ArrowLeft className="size-4" /> Your trades
      </Link>

      <header>
        <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
          {stock.name} <span className="font-normal text-mute">{stock.symbol}</span>
        </h1>
        <p className="mt-1 text-sm text-mute">
          {usd(job.amount)}
          {stock.kind === 'fund' && ' in a fund'}. {exitWords(job.exit)}.
        </p>
      </header>

      {/* Once it is finished the answer leads, and there is nothing left to do here. */}
      {job.status !== 'ready' && (
        <Card className={cx('p-4 sm:p-5', working && 'border-accent/50')}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1" role="status">
              <Badge tone={status.tone}>{status.label}</Badge>
              <p className="mt-2 [overflow-wrap:anywhere]">{job.message}</p>
              {working && <p className="mt-1 text-xs text-mute">Started {timeAgo(job.createdAt)}. You can close this page. It keeps going.</p>}
            </div>
            {working && (
              <Button size="lg" variant="outline" loading={busy === 'stop'} icon={<Square className="size-3.5" />} onClick={() => post('stop')}>
                Stop
              </Button>
            )}
          </div>
          <NextMove job={job} busy={!!busy} onContinue={carryOn} />
          <Spend job={job} spent={Math.max(spent, job.spentUsd)} />
        </Card>
      )}

      {!over && (
        <Fold title="The story so far" open>
          <Story job={job} />
        </Fold>
      )}

      {answer && (
        <AnswerCard answer={answer}>
          <AgainLink id={job.id} />
        </AnswerCard>
      )}

      {happened && since}
      {odds && <LossCard job={job} odds={odds} />}
      {/* A sum about how much to put in has no place under "Killed". */}
      {odds && answer && answer.kind !== 'killed' && <MostCard odds={odds} amount={job.amount} />}
      <CasesCard job={job} />
      <ClaimsCard job={job} />
      <PapersCard job={job} />
      <GapsCard job={job} />
      {!happened && since}
      <Fold title="What you wrote">
        <p className="whitespace-pre-wrap text-sm">{job.reason}</p>
      </Fold>
      {over && (
        <Fold title="How it was worked out">
          <Story job={job} />
        </Fold>
      )}

      <p className="text-xs text-mute">
        {job.status === 'ready' && `This check cost ${money(job.spentUsd)} (estimate). `}
        This never places a trade. It’s a check on your thinking, not financial advice.
      </p>
      {!working && (
        <Button size="lg" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setRemoving(true)}>
          Delete this trade
        </Button>
      )}
      <Modal
        open={removing}
        onClose={() => setRemoving(false)}
        title="Delete this trade?"
        footer={
          <>
            <Button size="lg" onClick={() => setRemoving(false)}>
              Keep it
            </Button>
            <Button size="lg" variant="danger" loading={busy === 'remove'} onClick={remove}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm">The answer and its score go away for good, and it no longer counts in how the answers have done.</p>
      </Modal>
    </div>
  );
}

const AgainLink = ({ id }: { id: string }) => (
  <Link to={`/trade?again=${id}`} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-panel2 px-5 text-[15px] font-medium transition hover:border-faint sm:w-auto">
    <RotateCcw aria-hidden className="size-4" /> Check it again
  </Link>
);

interface MoveProps {
  job: Job;
  busy: boolean;
  onContinue: (b?: ContinueTradeRequest) => void;
}
/** The one thing they can do when it isn't working on its own. */
function NextMove(props: MoveProps) {
  const { job } = props;
  if (job.status === 'working') return null;
  const over = cantCarryOn(job, daysOn(0));
  if (over)
    return (
      <>
        {!job.message.includes(over) && <p className="mt-2">{over} It can’t be carried on, but you can check it again.</p>}
        <AgainLink id={job.id} />
      </>
    );
  return (
    <>
      {isStale(job, Date.now()) && <p className="mt-2 text-sm">What it looked up is more than {FRESH_DAYS} days old, so carrying on starts it over. What is already spent still counts towards the limit.</p>}
      <CarryOn {...props} />
    </>
  );
}

function CarryOn({ job, busy, onContinue }: MoveProps) {
  const month = useSpendLimit(job.status);
  const raises = [1, 2, 3, 5, 10].filter((n) => n > job.limitUsd && n <= LIMIT_USD.max);
  const [choice, setChoice] = useState<number | null>(null);
  const to = choice && raises.includes(choice) ? choice : raises[0];

  if (job.status === 'stopped' || job.status === 'failed')
    return (
      <Button variant="primary" size="lg" disabled={busy} icon={<Play className="size-4" />} className="mt-4 w-full sm:w-auto" onClick={() => onContinue()}>
        {job.status === 'failed' ? 'Try again' : 'Carry on'}
      </Button>
    );
  if (job.status !== 'paused') return null;
  if (job.pausedBy === 'month') {
    const room = !!month && (!month.on || month.usd - month.spent >= 0.25);
    return (
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {room && (
          <Button variant="primary" size="lg" disabled={busy} icon={<Play className="size-4" />} onClick={() => onContinue()}>
            Carry on
          </Button>
        )}
        <Link to="/settings#spend" className={cx('inline-flex min-h-11 items-center justify-center text-sm font-medium', room ? 'text-accent' : 'grad-bg w-full rounded-lg px-5 text-white sm:w-auto')}>
          Change the monthly limit
        </Link>
      </div>
    );
  }
  if (!to) return <p className="mt-3 text-sm text-mute">This is the highest limit for one trade. What it found so far is kept.</p>;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-sm">
        Raise the limit to
        <Select className="h-11" value={to} onChange={(e) => setChoice(Number(e.target.value))}>
          {raises.map((n) => (
            <option key={n} value={n}>
              {dollars(n)}
            </option>
          ))}
        </Select>
      </label>
      <Button variant="primary" size="lg" disabled={busy} icon={<Play className="size-4" />} onClick={() => onContinue({ limitUsd: to })}>
        Raise and carry on
      </Button>
    </div>
  );
}

function Spend({ job, spent }: { job: Job; spent: number }) {
  return (
    <div className="mt-4">
      <div className="flex justify-between gap-3 text-xs text-mute">
        <span>
          Spent <span className="font-medium text-ink">{money(spent)}</span> (estimate)
        </span>
        <span>Stops at {dollars(job.limitUsd)}</span>
      </div>
      <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
        <div className={cx('h-full rounded-full', job.status === 'paused' ? 'bg-warn' : 'bg-accent')} style={{ width: `${Math.min(100, (spent / job.limitUsd) * 100)}%` }} />
      </div>
    </div>
  );
}
