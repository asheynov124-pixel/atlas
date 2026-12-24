import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ScanSearch, Sparkles, Wrench } from 'lucide-react';
import { FINISH, isFinishing, type FactoryJob, type Finish, type Problem, type Side } from '../../../server/factory/types';
import { api, dollars, money, timeAgo } from '../../lib/api';
import { useSpendLimit } from '../../lib/store';
import { Button, Card, cx, Select, Spinner } from '../ui';
import { countText, effortText, isUnchecked, known, lastFinish, leftText, outcome, progressText, roundText, seriousLeft, sortOut, startLabel, startNote, stateWord } from './finishing';

const LIMITS = [1, 3, 5, 10, 15, 25].filter((n) => n >= FINISH.min && n <= FINISH.max);
const TONE = { default: 'text-ink', good: 'text-good', warn: 'text-warn', bad: 'text-bad', accent: 'text-accent' };

/** The public address of a published app, or null. Looked up when the app is shown, never on a timer. */
export function usePublicLink(projectId: string | null): string | null {
  const [link, setLink] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!projectId) return;
    let gone = false;
    api
      .get<{ publicUrl: string | null }>(`/projects/${projectId}`)
      .then((r) => !gone && setLink({ id: projectId, url: r.publicUrl }))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [projectId]);
  return link?.id === projectId ? (link?.url ?? null) : null;
}

/** Starts a run. It leads when there is something to fix, and folds away when opening the app matters more. */
export function StartFinish({ job, side, leads, busy, published, onStart }: { job: FactoryJob; side: Side; leads: boolean; busy: boolean; published: boolean; onStart: (limitUsd: number) => void }) {
  const [limit, setLimit] = useState<number>(FINISH.default);
  const month = useSpendLimit(job.status);
  const label = startLabel(job);
  const note = startNote(job, side);
  const count = known(job, side);
  const body = (
    <>
      {label !== 'Keep going' && <p className="text-sm text-mute">One AI fixes the problems, serious ones first. Then an AI from a different company tries to break it. They take turns until no serious problems are left, or it reaches your limit.</p>}
      {countText(count) && (
        <p className="mt-2 text-sm">
          <span className="text-mute">Known problems: </span>
          <span className="font-medium">{countText(count)}</span>
        </p>
      )}
      {note && <p className="mt-1 text-sm text-mute">{note}</p>}
      {month?.state === 'paused' ? (
        <div className="mt-4 text-sm">
          <p>You’ve reached your {dollars(month.usd)} monthly limit, so it can’t start yet.</p>
          <Link to="/settings#spend" className="tap font-medium text-accent">
            Change the monthly limit
          </Link>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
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
          <Button variant={leads ? 'primary' : 'outline'} size="lg" loading={busy} icon={<Sparkles className="size-4" />} className="w-full sm:w-auto" onClick={() => onStart(limit)}>
            {label}
          </Button>
        </div>
      )}
      {published && <p className="mt-3 text-xs text-mute">This app is published. People with its link see changes as they are made, so it may not open for them now and then while this runs.</p>}
    </>
  );
  if (leads)
    return (
      <section aria-label={label} className="rounded-xl border border-accent/40 bg-accent/5 p-4">
        <h2 className="mb-1 font-semibold">{label}</h2>
        {body}
      </section>
    );
  return (
    <details className="group rounded-xl border border-line px-4">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium">
        {label} <ChevronDown className="size-4 text-mute transition group-open:rotate-180" />
      </summary>
      <div className="pb-4">{body}</div>
    </details>
  );
}

/** What is going on during a run: how many are left, who is doing what, and the story so far. */
export function FinishProgress({ job, latest, published }: { job: FactoryJob; latest: string | null; published: boolean }) {
  const f = job.finish!;
  const more = progressText(f);
  const left = seriousLeft(f.problems) > 0;
  return (
    <div className="mt-4 space-y-4">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-xl font-semibold tracking-tight">{leftText(f)}</p>
          <p className="text-xs text-mute">{roundText(f)}</p>
        </div>
        {left && <Bar problems={f.problems} />}
        {more && <p className="mt-2 text-sm text-mute">{more}</p>}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        <Worker icon={Wrench} job="Fixes it" now="Fixing it now" name={f.fixerName} active={f.step === 'fix' && !f.idle} latest={latest} />
        <Worker icon={ScanSearch} job="Tries to break it" now="Trying to break it now" name={f.checkerName} active={f.step === 'check' && !f.idle} latest={latest} />
      </ul>
      {f.log.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-medium">The story so far</h2>
          <Log log={f.log} />
        </div>
      )}
      {f.problems.length > 0 && (
        <Fold title="All the problems" count={f.problems.length}>
          <Problems list={[...f.problems].sort((a, b) => Number(b.serious) - Number(a.serious))} />
        </Fold>
      )}
      <p className="text-xs text-mute">
        Started {timeAgo(f.startedAt)}. You can close this page. It keeps going. If you keep it open, the app is also tested here at iPhone size between rounds.
        {published && ' People with its public link see changes as they are made, so it may not open for them now and then.'}
      </p>
    </div>
  );
}

/** One piece for each serious problem, so the ones left visibly shrink. The words next to it say the same. */
function Bar({ problems }: { problems: Problem[] }) {
  const { fixed, unsure, changed, left } = sortOut(problems);
  const pieces = [...fixed.map(() => 'bg-good'), ...unsure.map(() => 'bg-warn'), ...changed.map(() => 'bg-accent/60'), ...left.map(() => 'bg-mute/40')];
  return (
    <div aria-hidden className="mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
      {pieces.map((c, i) => (
        <span key={i} className={cx('min-w-0 flex-1', c)} />
      ))}
    </div>
  );
}

function Worker({ icon: Icon, job, now, name, active, latest }: { icon: typeof Wrench; job: string; now: string; name: string; active: boolean; latest: string | null }) {
  return (
    <li className={cx('flex min-w-0 gap-3 rounded-xl border px-3 py-2.5', active ? 'border-accent/40 bg-accent/10' : 'border-line')}>
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center">{active ? <Spinner className="text-accent" /> : <Icon className="size-4 text-mute" />}</span>
      <span className="min-w-0">
        <span className={cx('block text-sm font-medium [overflow-wrap:anywhere]', !active && 'text-mute')}>{name || 'Not chosen yet'}</span>
        <span className="block text-xs text-mute">{active ? now : job}</span>
        {active && latest && <span className="mt-1 block text-xs [overflow-wrap:anywhere]">{latest}</span>}
      </span>
    </li>
  );
}

const SHOWN = 4;

/** The newest few lines, with the earlier ones folded away. */
function Log({ log }: { log: Finish['log'] }) {
  const early = log.slice(0, -SHOWN);
  const lines = (list: Finish['log']) => (
    <ol className="space-y-2">
      {list.map((l, i) => (
        <li key={i} className="flex gap-3 text-sm">
          <span aria-hidden className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-faint" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {l.text} <span className="whitespace-nowrap text-xs text-mute">{timeAgo(l.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
  return (
    <>
      {early.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm text-mute">
            {early.length === 1 ? '1 earlier step' : `${early.length} earlier steps`} <ChevronDown className="size-4 transition group-open:rotate-180" />
          </summary>
          <div className="pb-2">{lines(early)}</div>
        </details>
      )}
      {lines(log.slice(-SHOWN))}
    </>
  );
}

/** How the last run ended, at the top of the winner's card. */
export function FinishOutcome({ job }: { job: FactoryJob }) {
  const f = lastFinish(job);
  if (!f) return null;
  const o = outcome(job, f);
  return (
    <div>
      <h2 className={cx('text-lg font-semibold tracking-tight', TONE[o.tone])}>{o.title}</h2>
      {o.text && <p className="mt-1 text-sm leading-relaxed [overflow-wrap:anywhere]">{o.text}</p>}
      <p className="mt-1.5 text-xs text-mute">
        “Finish it” {effortText(f)} and spent about {money(f.spentUsd)} of its {dollars(f.limitUsd)} limit (estimate).
      </p>
    </div>
  );
}

/** Every problem the last run knew about, by what became of it. */
export function FinishReport({ job }: { job: FactoryJob }) {
  const f = lastFinish(job);
  if (!f || isFinishing(job) || !(f.problems.length || f.log.length)) return null;
  const { fixed, left, unsure, changed, smaller } = sortOut(f.problems);
  const stale = f.stale || isUnchecked(job.sides[f.side]);
  const smallFixed = smaller.filter((p) => p.state === 'fixed').length;
  return (
    <Card className="p-4">
      <h2 className="font-semibold">What became of each problem</h2>
      <p className="mt-0.5 text-xs text-mute">Checked by reading how the app is made, not by using it. Phone-size problems are measured on this page.</p>
      {stale && <p className="mt-3 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-sm">Nobody has checked the app since it last changed, so some of this may be out of date.</p>}
      <div className="mt-4 space-y-5">
        {!f.problems.length && <p className="text-sm text-mute">No problems were found.</p>}
        <Group title={stale ? 'Fixed when it was last checked' : 'Fixed'} tone="text-good" list={fixed} fold />
        <Group title="Still not fixed" tone="text-bad" list={left} />
        <Group title="Try these yourself" tone="text-warn" list={unsure} about="They were worked on, but only using the app can settle them." />
        <Group title="Changed, not checked yet" tone="text-warn" list={changed} about={changed.every((p) => p.from === 'phone') ? 'The app has changed since these were measured. The phone test on this page settles them.' : 'They were worked on, but nobody has checked whether that helped.'} />
      </div>
      <div className="mt-4 divide-y divide-line border-t border-line">
        {smaller.length > 0 && (
          <Fold title="Smaller problems" count={smallFixed ? `${smallFixed} of ${smaller.length} fixed` : smaller.length}>
            <Problems list={smaller} />
          </Fold>
        )}
        {f.log.length > 0 && (
          <Fold title="What happened, step by step">
            <Log log={f.log} />
          </Fold>
        )}
      </div>
    </Card>
  );
}

function Group({ title, tone, list, about, fold }: { title: string; tone: string; list: Problem[]; about?: string; fold?: boolean }) {
  if (!list.length) return null;
  const first = fold && list.length > SHOWN + 1 ? list.slice(0, SHOWN) : list;
  const rest = list.slice(first.length);
  return (
    <section>
      <h3 className={cx('text-sm font-semibold', tone)}>
        {title} <span className="font-normal text-mute">{list.length}</span>
      </h3>
      {about && <p className="mt-0.5 text-xs text-mute">{about}</p>}
      <Notes list={first} />
      {rest.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm text-mute">
            {rest.length} more <ChevronDown className="size-4 transition group-open:rotate-180" />
          </summary>
          <Notes list={rest} />
        </details>
      )}
    </section>
  );
}

const Notes = ({ list }: { list: Problem[] }) => (
  <ul className="mt-2 space-y-3">
    {list.map((p) => (
      <li key={p.id} className="border-l-2 border-line pl-3 text-sm [overflow-wrap:anywhere]">
        {p.text}
        {p.note && <span className="mt-0.5 block text-xs leading-relaxed text-mute">{p.note}</span>}
        {p.state === 'stuck' && <span className="mt-0.5 block text-xs text-mute">Tried {p.tries} times.</span>}
      </li>
    ))}
  </ul>
);

/** One mixed list, where each problem carries its own state. */
const Problems = ({ list }: { list: Problem[] }) => (
  <ul className="space-y-3">
    {list.map((p) => {
      const s = stateWord(p);
      return (
        <li key={p.id} className="text-sm [overflow-wrap:anywhere]">
          {p.text} <span className="whitespace-nowrap text-xs">
            <span className={s.tone}>{s.word}</span>
            {p.serious && p.state !== 'fixed' && <span className="text-mute"> · Serious</span>}
          </span>
          {p.note && <span className="mt-0.5 block text-xs leading-relaxed text-mute">{p.note}</span>}
        </li>
      );
    })}
  </ul>
);

function Fold({ title, count, children }: { title: string; count?: number | string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 text-sm font-medium">
        {title} {count !== undefined && <span className="font-normal text-mute">{count}</span>}
        <ChevronDown className="ml-auto size-4 shrink-0 text-mute transition group-open:rotate-180" />
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  );
}
