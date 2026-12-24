import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Play, SlidersHorizontal, Square, Trash2 } from 'lucide-react';
import { answerOf, relabel, usd } from '../../server/house/maths';
import { LIMIT_USD, type ContinueHouseRequest, type HouseEvent, type HouseJob as Job, type HouseResponse, type LabelKey, type Numbers, type SaveNumbersRequest } from '../../server/house/types';
import { api, ApiError, dollars, download, money, timeAgo } from '../lib/api';
import { useSpendLimit } from '../lib/store';
import { useRun, type RunEvent } from '../lib/useRun';
import { Badge, Button, Card, cx, EmptyState, Modal, Select, Spinner, toast } from '../components/ui';
import { Ask } from '../components/house/Ask';
import { ChangeNumbers, showNumber } from '../components/house/Change';
import { AgainstCard, Fold, GapsCard, ListingFold, Mismatches, QuestionsCard, RecordsFold, RulesCard, SalesCard } from '../components/house/Findings';
import { CashCard, MonthCard } from '../components/house/Money';
import { Story } from '../components/house/Story';
import { VerdictCard } from '../components/house/Verdict';
import { gapsIn, homesInDoubt, HOUSE_STATUS, isOver } from '../components/house/words';

export default function HouseJob() {
  const { id } = useParams();
  const [job, setJob] = useState<Job | null>(null);
  const [problem, setProblem] = useState<{ text: string; gone: boolean } | null>(null);

  // Replies can arrive out of order; never go back to an older copy.
  const take = useCallback((j: Job) => setJob((cur) => (cur && cur.id === j.id && cur.updatedAt > j.updatedAt ? cur : j)), []);
  const load = useCallback(
    () =>
      api
        .get<HouseResponse>(`/house/${id}`)
        .then((r) => {
          take(r.house);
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

  if (job && job.id === id) return <HouseView key={job.id} job={job} load={load} take={take} />;
  if (!problem)
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  return (
    <EmptyState
      title={problem.gone ? 'This house isn’t here any more' : 'This page couldn’t be loaded'}
      action={
        problem.gone ? (
          <Link to="/house" className="tap font-medium text-accent">
            Back to your houses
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

/** Numbers they have changed and not saved, kept until this tab is closed so that leaving the page or a reload doesn't lose them. */
interface Draft {
  numbers: Numbers;
  /** Ones they left alone and said are right. */
  confirmed: LabelKey[];
  /** The saved homes they left out, by their saved place. */
  left?: number[];
  /** Which saved numbers it was made from. */
  from: number | null;
}
const draftKey = (id: string) => `house-draft-${id}`;
function keptDraft(job: Job): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(job.id)) ?? 'null') as Draft | null;
    return d && job.numbers && d.from === job.numbersAt ? d : null;
  } catch {
    return null;
  }
}

function keepDraft(id: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(id), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(id));
  } catch {
    /* Private browsing can refuse, and then it is only kept while the page is open. */
  }
}

function HouseView({ job, load, take }: { job: Job; load: () => Promise<void>; take: (j: Job) => void }) {
  const nav = useNavigate();
  const [spent, setSpent] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [draft, setDraft] = useState(() => keptDraft(job));
  useEffect(() => keepDraft(job.id, draft), [draft, job.id]);
  const working = job.status === 'working';

  // Progress arrives as events; each burst of them refreshes the job once.
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = useRun(working ? job.runId : null, (ev: RunEvent) => {
    const e = ev as HouseEvent | { type: 'end' };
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
  const post = (name: string, body?: unknown) => attempt(name, async () => take((await api.post<HouseResponse>(`/house/${job.id}/${name}`, body)).house));
  const carryOn = (body: ContinueHouseRequest = {}) => post('continue', body);
  const save = (name: string, body: SaveNumbersRequest) => attempt(name, async () => take((await api.put<HouseResponse>(`/house/${job.id}/numbers`, body)).house));
  const remove = async () => {
    if (await attempt('remove', () => api.del(`/house/${job.id}`))) {
      keepDraft(job.id, null);
      nav('/house');
    }
  };

  const n = draft?.numbers ?? job.numbers;
  const labels = useMemo(() => (draft && job.numbers ? relabel({ ...job, numbers: job.numbers }, draft.numbers, draft.confirmed, draft.left) : job.labels), [job, draft]);
  const answer = useMemo(() => answerOf({ ...job, numbers: n, labels }), [job, n, labels]);
  const dirty = !!draft && (draft.confirmed.length > 0 || JSON.stringify(draft.numbers) !== JSON.stringify(job.numbers));
  const change = (numbers: Numbers, sure?: LabelKey, gone?: number) => {
    // Leaving a home out renumbers the others, so what they said about "home 2" no longer points at it.
    const kept = (draft?.confirmed ?? []).filter((k) => numbers.homes.length === n!.homes.length || !k.startsWith('rent:'));
    const left = draft?.left ?? [];
    const still = job.numbers!.homes.map((_, i) => i).filter((i) => !left.includes(i));
    setDraft({ numbers, confirmed: [...kept, ...(sure ? [sure] : [])], left: gone === undefined ? left : [...left, still[gone]], from: job.numbersAt });
  };
  const serious = job.mismatches.filter((m) => m.serious).length;
  const over = isOver(job);
  const status = HOUSE_STATUS[job.status];
  // With one legal home left it wouldn't be a two-family any more.
  const extra = n ? homesInDoubt(job, n) !== null : false;
  const gaps = gapsIn(job, n).length;
  const address = job.facts?.address?.value;
  const about = [job.facts?.units.length && `${job.facts.units.length} homes`, n && `asking ${usd(n.asking)}`, job.records?.tax.state === 'found' && job.records.tax.value.yearBuilt && `built ${job.records.tax.value.yearBuilt}`].filter(Boolean).join(' · ');
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to="/house" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-mute hover:text-ink">
        <ArrowLeft className="size-4" /> Your houses
      </Link>

      <header>
        <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{address ?? 'New listing'}</h1>
        {about && <p className="mt-1 text-sm text-mute">{about}</p>}
      </header>

      {/* Once it is finished the answer leads, and there is nothing left to do here. */}
      {job.status !== 'ready' && (
        <Card className={cx('p-4 sm:p-5', working && 'border-accent/50')}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1" role="status">
              <Badge tone={status.tone}>{status.label}</Badge>
              <p className="mt-2 [overflow-wrap:anywhere]">{job.question?.text ?? job.message}</p>
              {working && <p className="mt-1 text-xs text-mute">Started {timeAgo(job.createdAt)}. You can close this page. It keeps going.</p>}
            </div>
            {working && (
              <Button size="lg" variant="outline" loading={busy === 'stop'} icon={<Square className="size-3.5" />} onClick={() => post('stop')}>
                Stop
              </Button>
            )}
          </div>
          {job.status === 'waiting' ? <Ask key={job.updatedAt} job={job} busy={!!busy} onAnswer={carryOn} /> : <NextMove job={job} busy={!!busy} onContinue={carryOn} />}
          <Spend job={job} spent={Math.max(spent, job.spentUsd)} />
        </Card>
      )}

      {!over && (
        <Fold title="The story so far" open>
          <div className="-mx-3">
            <Story job={job} />
          </div>
        </Fold>
      )}

      {n && answer && (
        <>
          <VerdictCard answer={answer} job={{ ...job, labels }} n={n} onShow={showNumber}>
            {answer.verdict.asksTown && (
              <div className="mt-5 rounded-xl border border-warn/40 bg-panel p-4">
                <p className="text-sm">
                  {extra && n.homes.length === 2 ? 'If only one home is legal, this isn’t a two-family, and these sums don’t fit it. Walk away, or look at it as a one-family house. If the town says both are legal, tap here.' : extra ? 'Once the town has told you, tap one.' : 'Once the town has told you, tap here.'} {dirty && 'Save or put back your other changes first.'}
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Button size="lg" disabled={dirty} loading={busy === 'homes'} onClick={() => save('homes', { numbers: job.numbers!, homesConfirmed: true })}>
                    {n.homes.length === 2 ? 'Both' : `All ${n.homes.length}`} homes are legal
                  </Button>
                  {extra && n.homes.length > 2 && (
                    <Button size="lg" onClick={() => showNumber('rent:0')}>
                      Leave one out
                    </Button>
                  )}
                </div>
              </div>
            )}
            {dirty && <p className="mt-4 text-sm font-medium">This uses numbers you’ve changed and not saved yet.</p>}
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <Button variant="primary" size="lg" loading={busy === 'sheet'} icon={<Download className="size-4" />} onClick={() => attempt('sheet', () => download(`/house/${job.id}/sheet`, 'House numbers.xlsx', 'POST', dirty ? { numbers: n, confirmed: draft.confirmed, left: draft.left } : {}))}>
                Download the spreadsheet
              </Button>
              <Button size="lg" icon={<SlidersHorizontal className="size-4" />} onClick={() => goTo('change')}>
                Change the numbers
              </Button>
            </div>
            {serious > 0 && (
              <button type="button" onClick={() => goTo('mismatches')} className="mt-2 block min-h-11 text-left text-sm font-medium text-accent">
                {serious === 1 ? '1 important thing doesn’t' : `${serious} important things don’t`} add up. See what
              </button>
            )}
            {gaps > 0 && (
              <button type="button" onClick={() => goTo('gaps')} className="mt-2 min-h-11 text-left text-sm font-medium text-accent">
                {gaps === 1 ? '1 thing' : `${gaps} things`} couldn’t be looked up. See what was used instead
              </button>
            )}
          </VerdictCard>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <MonthCard n={n} labels={labels} results={answer.results} />
            <CashCard n={n} labels={labels} results={answer.results} />
          </div>
          <ChangeNumbers job={job} n={n} labels={labels} answer={answer} dirty={dirty} saving={busy === 'save'} onChange={(to) => change(to)} onLeaveOut={(to, gone) => change(to, undefined, gone)} onSure={(key) => change(n, key)} onReset={() => setDraft(null)} onSave={async () => (await save('save', { numbers: n, confirmed: draft?.confirmed, left: draft?.left })) && (setDraft(null), toast('Saved.', 'good'))} />
        </>
      )}

      <Mismatches job={job} />
      {n && <SalesCard job={job} n={n} />}
      <RulesCard job={job} />
      <AgainstCard job={job} />
      <QuestionsCard job={job} />
      <GapsCard job={{ ...job, labels }} n={n} onShow={showNumber} />
      <RecordsFold job={job} />
      <ListingFold job={job} />
      {over && (
        <Fold title="How it was worked out">
          <div className="-mx-3">
            <Story job={job} />
          </div>
        </Fold>
      )}

      <p className="text-xs text-mute">
        {job.status === 'ready' && `Checking this house cost ${money(job.spentUsd)} (estimate). `}
        These are estimates to help you decide, not legal, tax or lending advice. Nothing was sent to the seller, and no offer was made.
      </p>
      {!working && (
        <Button size="lg" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setRemoving(true)}>
          Delete this house
        </Button>
      )}
      <Modal
        open={removing}
        onClose={() => setRemoving(false)}
        title="Delete this house?"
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
        <p className="text-sm">The answer, the numbers and any screenshots go away for good. A spreadsheet you already downloaded stays with you.</p>
      </Modal>
    </div>
  );
}

/** The one thing they can do when it isn't working on its own or asking something. */
function NextMove({ job, busy, onContinue }: { job: Job; busy: boolean; onContinue: (b?: ContinueHouseRequest) => void }) {
  const month = useSpendLimit(job.status);
  const raises = [0.5, 1, 2, 3, 5].filter((n) => n > job.limitUsd && n <= LIMIT_USD.max);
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
  if (!to) return <p className="mt-3 text-sm text-mute">This is the highest limit for one house. What it found so far is kept.</p>;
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
