import { CostHint } from '../components/CostHint';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Factory as FactoryIcon, Swords } from 'lucide-react';
import { LIMIT_USD, type JobKind, type JobSummary, type ListJobsResponse, type StartJobResponse } from '../../server/factory/types';
import { api, money, timeAgo } from '../lib/api';
import { useShared } from '../lib/store';
import { Badge, Button, EmptyState, PageHeader, Select, Spinner, toast } from '../components/ui';
import { jobBadge } from '../components/factory/words';

const COPY = {
  factory: {
    title: 'App factory',
    subtitle: 'Two AIs race to build your app. You pick the winner.',
    label: 'What should the app do?',
    placeholder: 'One sentence is enough',
    examples: ['A habit tracker that shows my streaks on a calendar', 'Split a restaurant bill between friends, with the tip', 'A packing list for trips, sorted by bag'],
    steps: ['Your sentence becomes one clear plan with a checklist.', 'Two AIs from different companies each build their own version.', 'Another AI checks both by reading how they are made. While your race page is open, each one also gets a real test at iPhone size there.', 'The problems go back to be fixed.', 'You try both here and pick the winner.', 'Tap “Finish it” on the winner, and one AI fixes what is left while another tries to break it.'],
    empty: 'Apps you start here will be listed below.',
  },
  clone: {
    title: 'Clone and beat',
    subtitle: 'Name an app you like. Get your own version that fixes what people hate about it.',
    label: 'Which app do you want to beat?',
    placeholder: 'The app’s name',
    examples: ['MyFitnessPal', 'Todoist', 'Splitwise'],
    steps: ['It reads the app’s reviews and finds what people complain about.', 'It plans a new app, with its own name and look, that fixes those things.', 'Two AIs from different companies each build it. Another AI checks both by reading how they are made, and the problems go back to be fixed.', 'While your race page is open, each one also gets a real test at iPhone size there.', 'You try both here and pick the winner.', 'Tap “Finish it” on the winner, and one AI fixes what is left while another tries to break it.'],
    empty: 'Apps you set out to beat will be listed below.',
  },
} as const;
const ICON = { factory: FactoryIcon, clone: Swords };
const LIMITS = [1, 3, 5, 10, 15, 25].filter((n) => n >= LIMIT_USD.min && n <= LIMIT_USD.max);

export default function Factory() {
  const [params] = useSearchParams();
  const kind: JobKind = params.get('kind') === 'clone' ? 'clone' : 'factory';
  // A fresh form for each kind, so a sentence never ends up as an app name.
  return <FactoryHome key={kind} kind={kind} />;
}

function FactoryHome({ kind }: { kind: JobKind }) {
  const nav = useNavigate();
  const { settings } = useShared();
  const [ask, setAsk] = useState('');
  const [limit, setLimit] = useState<number>(LIMIT_USD.default);
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const copy = COPY[kind];
  const Icon = ICON[kind];
  const off = settings && !settings.workflows?.enabled;

  const load = useCallback(() => {
    setFailed(false);
    api
      .get<ListJobsResponse>('/factory')
      .then((r) => setJobs(r.jobs.filter((j) => j.kind === kind)))
      .catch(() => setFailed(true));
  }, [kind]);
  useEffect(load, [load]);

  // Anything still going, or waiting for him, comes before the form.
  const first = jobs?.some((j) => ['working', 'waiting', 'paused', 'ready'].includes(j.status));

  const start = async () => {
    const text = ask.trim();
    if (!text) return box.current?.focus();
    setBusy(true);
    try {
      const r = await api.post<StartJobResponse>('/factory', { kind, ask: text, limitUsd: limit });
      nav(`/factory/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };

  const races = (
    <section className={first ? 'mb-8' : 'mt-8'}>
      <h2 className="mb-2 font-semibold">Your races</h2>
      {failed ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-mute">
          The list couldn’t be loaded.
          <Button size="lg" onClick={load}>
            Try again
          </Button>
        </div>
      ) : !jobs ? (
        <Spinner />
      ) : !jobs.length ? (
        <p className="text-sm text-mute">{copy.empty}</p>
      ) : (
        <ul className="space-y-2">
          {jobs.map((j) => (
            <li key={j.id}>
              <Link to={`/factory/${j.id}`} className="flex min-h-11 items-center gap-3 rounded-xl border border-line bg-panel px-4 py-3 transition hover:border-faint">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{j.name ?? j.ask}</span>
                  {j.name && <span className="block truncate text-xs text-mute">{j.ask}</span>}
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mute">
                    <Badge tone={jobBadge(j.status, j.finishState).tone}>{jobBadge(j.status, j.finishState).label}</Badge>
                    {timeAgo(j.updatedAt)} · {money(j.spentUsd + (j.finishUsd ?? 0))} (estimate)
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-mute" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={copy.title} subtitle={copy.subtitle} icon={<Icon className="size-5" />} />

      {first && races}

      {off ? (
        <EmptyState title="Switched off" action={<Link to="/settings" className="tap font-medium text-accent">Open Settings</Link>}>
          Workflows are switched off in Settings. Turn them on to start a new one.
        </EmptyState>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
          className="rounded-2xl border border-line bg-panel p-4 shadow-[0_20px_60px_-30px_var(--c-accent)] focus-within:border-accent/50"
        >
          <label htmlFor="ask" className="text-sm font-medium">
            {copy.label}
          </label>
          <textarea
            id="ask"
            ref={box}
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (kind === 'clone' || e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                start();
              }
            }}
            rows={kind === 'clone' ? 1 : 3}
            maxLength={kind === 'clone' ? 120 : 2000}
            placeholder={copy.placeholder}
            className="mt-1 min-h-11 w-full resize-none bg-transparent py-2 text-base leading-relaxed outline-none placeholder:text-mute"
          />
          <div className="mt-1 text-xs text-mute">Or tap an example</div>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {copy.examples.map((x) => (
              <button key={x} type="button" onClick={() => setAsk(x)} className="min-h-11 rounded-xl border border-line bg-panel2 px-3 py-2 text-left text-sm transition hover:border-faint">
                {x}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-sm">
              Stop spending at
              <Select className="h-11" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {LIMITS.map((n) => (
                  <option key={n} value={n}>
                    ${n}
                  </option>
                ))}
              </Select>
            </label>
            <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!ask.trim()} className="w-full sm:w-auto">
              Start the race
            </Button>
          </div>
          <CostHint className="mt-3" what="race" limit={limit} />
        </form>
      )}

      <ol className="mt-6 grid gap-2 sm:grid-cols-2">
        {copy.steps.map((s, i) => (
          <li key={s} className="flex gap-3 text-sm text-mute">
            <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line text-xs font-medium text-ink">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-mute">You can close the page while it works. Every finished step is saved.</p>

      {!first && races}
    </div>
  );
}
