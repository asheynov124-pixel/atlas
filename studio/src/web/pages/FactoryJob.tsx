import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, ExternalLink, Hammer, Play, Square, Trash2 } from 'lucide-react';
import { canFinish, canPick, isCutShort, isFinishing, LIMIT_USD, type ContinueJobRequest, type FactoryEvent, type FactoryJob as Job, type JobResponse, type Side } from '../../server/factory/types';
import { api, ApiError, dollars, money, timeAgo } from '../lib/api';
import { useSpendLimit } from '../lib/store';
import { useRun, type RunEvent } from '../lib/useRun';
import { Badge, Button, Card, cx, EmptyState, Modal, Select, Spinner, Textarea, toast } from '../components/ui';
import { FinishOutcome, FinishProgress, FinishReport, StartFinish, usePublicLink } from '../components/factory/Finish';
import { finishLeads, finishState, lastFinish } from '../components/factory/finishing';
import { TryMode } from '../components/factory/Phone';
import { useProbe } from '../components/factory/probe';
import { Story } from '../components/factory/Story';
import { AppChooser, StudyPanel } from '../components/factory/Study';
import { Watch } from '../components/factory/Watch';
import { VersionCard, VersionReport } from '../components/factory/Versions';
import { isOver, jobBadge, letter, other } from '../components/factory/words';

export default function FactoryJob() {
  const { id } = useParams();
  const [job, setJob] = useState<Job | null>(null);
  const [problem, setProblem] = useState<{ text: string; gone: boolean } | null>(null);

  // Replies can arrive out of order; never go back to an older copy.
  const take = useCallback((j: Job) => setJob((cur) => (cur && cur.id === j.id && cur.updatedAt > j.updatedAt ? cur : j)), []);
  const load = useCallback(
    () =>
      api
        .get<JobResponse>(`/factory/${id}`)
        .then((r) => {
          take(r.job);
          setProblem(null);
        })
        .catch((e) => setProblem({ text: (e as Error).message, gone: e instanceof ApiError && e.status === 404 })),
    [id, take],
  );
  useEffect(() => {
    load();
    // Phones drop the connection in the background, so catch up when he comes back.
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  if (job && job.id === id) return <JobView key={job.id} job={job} load={load} take={take} />;
  if (!problem)
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  return (
    <EmptyState
      title={problem.gone ? 'This one isn’t here any more' : 'This page couldn’t be loaded'}
      action={
        problem.gone ? (
          <Link to="/factory" className="tap font-medium text-accent">
            Back to App factory
          </Link>
        ) : (
          <Button size="lg" onClick={load}>
            Try again
          </Button>
        )
      }
    >
      {problem.gone ? 'It may have been removed from the list.' : problem.text}
    </EmptyState>
  );
}

function JobView({ job, load, take }: { job: Job; load: () => Promise<void>; take: (j: Job) => void }) {
  const nav = useNavigate();
  const [latest, setLatest] = useState<Partial<Record<Side, string>>>({});
  // Each run counts its own money, so what one run said never shows under the next.
  const [spent, setSpent] = useState<{ runId: string | null; usd: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [trying, setTrying] = useState<Side | null>(null);
  const [removing, setRemoving] = useState(false);
  const working = job.status === 'working';
  const now = useRef<HTMLDivElement>(null);

  // Progress arrives as events; each burst of them refreshes the job once.
  const timer = useRef<number | undefined>(undefined);
  const refresh = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(load, 300);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Once it is over, the same run is read back, so how it was built can still be watched.
  const run = useRun(job.runId, (ev: RunEvent) => {
    const e = ev as FactoryEvent | { type: 'end' };
    if (!working) return;
    if (e.type === 'detail') setLatest((l) => ({ ...l, [e.side]: e.message }));
    else if (e.type === 'spend') setSpent({ runId: job.runId, usd: e.spentUsd });
    else if (e.type === 'job' || e.type === 'end') {
      setLatest({});
      refresh();
    }
  });
  // The stream has ended but the job still says it is working: the server is starting up again.
  useEffect(() => {
    if (!working || run.status === 'running' || run.status === 'idle') return;
    const t = window.setTimeout(load, 2000);
    return () => window.clearTimeout(t);
  }, [working, run.status, load]);

  const act = async (name: string, path: string, body?: unknown) => {
    setBusy(name);
    try {
      take((await api.post<JobResponse>(`/factory/${job.id}/${path}`, body)).job);
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      load();
      return false;
    } finally {
      setBusy(null);
    }
  };
  const carryOn = (body: ContinueJobRequest = {}) => act('continue', 'continue', body);
  const pick = async (side: Side) => {
    if (!(await act(`pick:${side}`, 'pick', { side }))) return;
    setTrying(null);
    // What to do with the winner is at the top, and he may have picked from further down.
    now.current?.scrollIntoView({ block: 'center' });
  };
  const finish = async (limitUsd: number) => {
    if (await act('finish', 'finish', { limitUsd })) now.current?.scrollIntoView({ block: 'center' });
  };
  const remove = async () => {
    setBusy('remove');
    try {
      await api.del(`/factory/${job.id}`);
      nav(job.kind === 'clone' ? '/factory?kind=clone' : '/factory');
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(null);
    }
  };

  // Never more than two live apps at once: the small ones close while he tries one full screen.
  const live = trying === null;
  const probes = { a: useProbe(job, 'a', live, take), b: useProbe(job, 'b', live, take) };
  const over = isOver(job);
  const started = (s: Side) => job.sides[s].status !== 'waiting' && job.sides[s].status !== 'building';
  const status = jobBadge(job.status, finishState(job));
  const finishing = isFinishing(job);
  const publicUrl = usePublicLink(job.picked && job.sides[job.picked].projectId);
  const liveSpent = working && spent?.runId === job.runId ? spent!.usd : 0;
  // How the last run ended says it better than the same sentence twice.
  const told = !working && lastFinish(job)?.summary === job.message;
  // The story leads while it is unfolding, and steps back once there is something to try.
  const story = (
    <Section title={over ? 'How it was made' : 'The story so far'} open={!over}>
      <Story job={job} latest={latest} />
    </Section>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to={job.kind === 'clone' ? '/factory?kind=clone' : '/factory'} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-mute hover:text-ink">
        <ArrowLeft className="size-4" /> {job.kind === 'clone' ? 'Clone and beat' : 'App factory'}
      </Link>

      <header>
        <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{job.brief?.name ?? job.ask}</h1>
        {job.brief && <p className="mt-1 text-sm text-mute [overflow-wrap:anywhere]">{job.kind === 'clone' ? `Made to beat ${job.study?.app?.name ?? job.ask}` : job.ask}</p>}
      </header>

      <Card className={cx('p-4', working && 'border-accent/50')}>
        <div ref={now} className="flex items-start gap-3">
          <div className="min-w-0 flex-1" role="status">
            <Badge tone={status.tone}>{status.label}</Badge>
            {!told && <p className="mt-2 [overflow-wrap:anywhere]">{job.question?.text ?? job.message}</p>}
            {working && !finishing && <p className="mt-1 text-xs text-mute">{!over && `Started ${timeAgo(job.createdAt)}. `}You can close this page. It keeps going.</p>}
          </div>
          {working && (
            <Button size="lg" variant="outline" loading={busy === 'stop'} icon={<Square className="size-3.5" />} onClick={() => act('stop', 'stop')}>
              Stop
            </Button>
          )}
        </div>
        {finishing && <FinishProgress job={job} latest={latest[job.finish!.side] ?? null} published={!!publicUrl} />}
        <NextMove job={job} busy={!!busy} onContinue={carryOn} />
        {job.status === 'paused' && over && (
          <Button size="lg" className="mt-3 w-full sm:w-auto" loading={busy === 'stop'} onClick={() => act('stop', 'stop')}>
            Forget this change
          </Button>
        )}
        {job.status === 'picked' && job.picked && (
          <Winner job={job} side={job.picked} busy={busy} publicUrl={publicUrl} onOpen={() => setTrying(job.picked)} onFinish={finish} onChange={(ask) => act('change', 'change', { side: job.picked, ask })} />
        )}
        {finishing ? <Spend spent={Math.max(liveSpent, job.finish!.spentUsd)} limit={job.finish!.limitUsd} /> : <Spend spent={Math.max(liveSpent, job.spentUsd)} limit={job.limitUsd} race={!!job.finish} paused={job.status === 'paused'} />}
      </Card>

      {working && <Watch job={job} items={run.items} />}

      <FinishReport job={job} />

      {job.brief && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
          {(['a', 'b'] as const).map((s) => (
            <VersionCard key={s} job={job} side={s} probe={probes[s]} live={live} busy={busy === `pick:${s}`} canPick={canPick(job, s)} onTry={() => setTrying(s)} onPick={() => pick(s)} />
          ))}
        </div>
      )}

      {!working && <Watch job={job} items={run.items} />}

      {!over && story}

      {(started('a') || started('b')) && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {(['a', 'b'] as const).filter(started).map((s) => (
            <VersionReport key={s} job={job} side={s} probe={probes[s]} />
          ))}
        </div>
      )}

      <StudyPanel job={job} busy={!!busy} onContinue={carryOn} />

      {over && story}
      {job.brief && <Plan job={job} />}

      {!working && (
        <Button size="lg" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setRemoving(true)}>
          Remove from the list
        </Button>
      )}

      {trying && <TryMode job={job} side={trying} onSide={setTrying} onClose={() => setTrying(null)} onPick={pick} canPick={canPick(job, trying)} />}
      <Modal
        open={removing}
        onClose={() => setRemoving(false)}
        title="Remove this from the list?"
        footer={
          <>
            <Button size="lg" onClick={() => setRemoving(false)}>
              Keep it
            </Button>
            <Button size="lg" variant="danger" loading={busy === 'remove'} onClick={remove}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm">The results and this page go away. Any apps that were built stay in Build.</p>
      </Modal>
    </div>
  );
}

/** The one thing he can do when the job is not working on its own. */
function NextMove(props: { job: Job; busy: boolean; onContinue: (b?: ContinueJobRequest) => void }) {
  const { job } = props;
  const pickable = isCutShort(job) && (canPick(job, 'a') || canPick(job, 'b'));
  return (
    <>
      <Move {...props} />
      {pickable && <p className="mt-3 text-sm text-mute">Or pick a version below as it is, without spending any more.</p>}
    </>
  );
}

function Move({ job, busy, onContinue }: { job: Job; busy: boolean; onContinue: (b?: ContinueJobRequest) => void }) {
  const month = useSpendLimit(job.status);
  const raises = [5, 10, 15, 20, 25].filter((n) => n > job.limitUsd && n <= LIMIT_USD.max);
  const [choice, setChoice] = useState<number | null>(null);
  const to = choice && raises.includes(choice) ? choice : raises[0];

  if (job.status === 'waiting')
    return (
      <div className="mt-4 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          {job.question?.kind === 'no_reviews' && (
            <Button variant="primary" size="lg" disabled={busy} onClick={() => onContinue()}>
              Try reading them again
            </Button>
          )}
          <Button variant={job.question?.kind === 'no_reviews' ? 'outline' : 'primary'} size="lg" disabled={busy} onClick={() => onContinue({ skipStudy: true })}>
            Carry on without reviews
          </Button>
        </div>
        <div>
          <h2 className="mb-2 text-sm font-medium">{job.question?.kind === 'wrong_app' ? 'Which app did you mean?' : 'Or try a different app'}</h2>
          <AppChooser job={job} busy={busy} onContinue={onContinue} />
        </div>
      </div>
    );
  if (job.status === 'stopped' || job.status === 'failed')
    return (
      <Button variant="primary" size="lg" disabled={busy} icon={<Play className="size-4" />} className="mt-4 w-full sm:w-auto" onClick={() => onContinue()}>
        {job.status === 'failed' ? 'Try again' : 'Carry on'}
      </Button>
    );
  if (job.status !== 'paused') return null;
  if (job.pausedBy === 'month') {
    const room = !!month && (!month.on || month.usd - month.spent >= 1);
    const change = 'inline-flex min-h-11 items-center justify-center text-sm font-medium';
    return (
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {room && (
          <Button variant="primary" size="lg" disabled={busy} icon={<Play className="size-4" />} onClick={() => onContinue()}>
            Carry on
          </Button>
        )}
        <Link to="/settings#spend" className={cx(change, room ? 'text-accent' : 'grad-bg w-full rounded-lg px-5 text-white sm:w-auto')}>
          Change the monthly limit
        </Link>
      </div>
    );
  }
  if (!to) return <p className="mt-3 text-sm text-mute">This is the highest limit for one race. What was built so far is kept in Build.</p>;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-sm">
        Raise the limit to
        <Select className="h-11" value={to} onChange={(e) => setChoice(Number(e.target.value))}>
          {raises.map((n) => (
            <option key={n} value={n}>
              ${n}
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

interface WinnerProps {
  job: Job;
  side: Side;
  busy: string | null;
  publicUrl: string | null;
  onOpen: () => void;
  onFinish: (limitUsd: number) => void;
  onChange: (ask: string) => Promise<boolean>;
}

function Winner({ job, side, busy, publicUrl, onOpen, onFinish, onChange }: WinnerProps) {
  const [ask, setAsk] = useState('');
  const v = job.sides[side];
  // While there is something to fix that comes first, and once there isn't, using the app does.
  const leads = canFinish(job) && finishLeads(job, side);
  const start = canFinish(job) && <StartFinish job={job} side={side} leads={leads} busy={busy === 'finish'} published={!!publicUrl} onStart={onFinish} />;
  return (
    <div className="mt-4 space-y-4">
      <FinishOutcome job={job} />
      {leads && start}
      <div className="flex flex-col gap-2 sm:flex-row">
        {v.opens && (
          <Button variant={leads ? 'outline' : 'primary'} size="lg" icon={<Play className="size-4" />} onClick={onOpen}>
            Open your app
          </Button>
        )}
        <Link to={`/build/${v.projectId}?tab=test`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-5 text-[15px] font-medium hover:border-faint">
          Test every button
        </Link>
        <Link to={`/build/${v.projectId}?view=app`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-5 text-[15px] font-medium hover:border-faint">
          <Hammer className="size-4" /> Open in Builder
        </Link>
      </div>
      {publicUrl ? (
        <div className="text-sm text-mute">
          <p>It is published. To put it on your iPhone, open its public link in Safari and add it to your Home Screen. Anyone with the link can open it, and sees changes as they are made.</p>
          <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent">
            Open its public link <ExternalLink className="size-4" />
          </a>
        </div>
      ) : (
        <p className="text-sm text-mute">To put it on your iPhone, open it in Builder and tap the globe at the top to publish it. Then open its link in Safari and add it to your Home Screen. Anyone with the link can open it.</p>
      )}
      {!leads && start}
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (ask.trim() && (await onChange(ask.trim()))) setAsk('');
        }}
      >
        <label className="block text-sm font-medium">
          Ask for changes
          <Textarea className="mt-1.5 font-normal" rows={2} maxLength={2000} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Make the buttons bigger and add a dark look" />
        </label>
        <Button type="submit" size="lg" loading={busy === 'change'} disabled={!ask.trim()} className="w-full sm:w-auto">
          Send to {v.builderName || 'the builder'}
        </Button>
      </form>
      {job.sides[other(side)].projectId && (
        <p className="text-xs text-mute">
          Version {letter(other(side))} is kept too. You can find it in Build.
          {job.finish && job.finish.side !== side && ` “Finish it” was used on version ${letter(job.finish.side)}, so none of those fixes are in this one.`}
        </p>
      )}
    </div>
  );
}

/** `race` once "Finish it" has its own spending, so the two are never mistaken for each other. */
function Spend({ spent, limit, race, paused }: { spent: number; limit: number; race?: boolean; paused?: boolean }) {
  return (
    <div className="mt-4">
      <div className="flex justify-between gap-3 text-xs text-mute">
        <span>
          {race ? 'The race spent' : 'Spent'} <span className="font-medium text-ink">{money(spent)}</span> (estimate)
        </span>
        <span>{race ? `Its limit was ${dollars(limit)}` : `Stops at ${dollars(limit)}`}</span>
      </div>
      <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
        <div className={cx('h-full rounded-full', paused ? 'bg-warn' : 'bg-accent')} style={{ width: `${Math.min(100, (spent / limit) * 100)}%` }} />
      </div>
    </div>
  );
}

function Section({ title, open, children }: { title: string; open: boolean; children: React.ReactNode }) {
  return (
    <Card>
      <details className="group" open={open}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold">
          {title} <ChevronDown className="size-4 text-mute transition group-open:rotate-180" />
        </summary>
        <div className="px-1 pb-3">{children}</div>
      </details>
    </Card>
  );
}

function Plan({ job }: { job: Job }) {
  const b = job.brief!;
  return (
    <Section title="The plan both builders got" open={false}>
      <div className="space-y-4 px-3 text-sm [overflow-wrap:anywhere]">
        <p>{b.summary}</p>
        <div>
          <h3 className="font-medium">Screens</h3>
          <ul className="mt-1 space-y-1 text-mute">
            {b.screens.map((s) => (
              <li key={s.name}>
                <span className="text-ink">{s.name}</span>: {s.purpose}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-medium">Must have</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-mute">
            {b.mustHaves.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}
