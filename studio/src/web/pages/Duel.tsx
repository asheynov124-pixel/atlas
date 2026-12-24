import { useEffect, useRef, useState } from 'react';
import { Check, Lock, RefreshCw, Trophy, X } from 'lucide-react';
import { AI_PLAYERS, ENOUGH, LIMIT_CHOICES, PLAYER_NAMES, type DuelResponse, type Week } from '../../server/duel/types';
import { api, dollars, money } from '../lib/api';
import { useRun } from '../lib/useRun';
import { Badge, Button, Card, cx, Dots, PageHeader, Select, Spinner, toast, Toggle } from '../components/ui';
import { day, moment, points, QuestionCard } from '../components/duel/QuestionCard';
import { headline, resultsIn, seasonRows, weekTotals } from '../components/duel/words';

const STATUS: Record<Week['status'], { label: string; tone?: 'good' | 'warn' | 'accent' }> = {
  asking: { label: 'The AIs are answering' },
  open: { label: 'Your turn', tone: 'accent' },
  waiting: { label: 'Waiting for results' },
  scored: { label: 'Finished', tone: 'good' },
  failed: { label: 'Didn’t start', tone: 'warn' },
  skipped: { label: 'Skipped', tone: 'warn' },
};

export default function Duel() {
  const [data, setData] = useState<DuelResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = () =>
    api.get<DuelResponse>('/duel').then(
      (d) => {
        setData(d);
        setError('');
        return d;
      },
      (e) => void setError((e as Error).message),
    );
  const act = async (name: string, path: string, body?: unknown) => {
    setBusy(name);
    try {
      setData(await api.post<DuelResponse>(`/duel${path}`, body));
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      load();
      return false;
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    load().then((d) => {
      // Atlas may have been asleep when a figure came out, so look once on opening.
      if (d && [d.current, ...d.past].some((w) => w && overdue(w))) api.post<DuelResponse>('/duel/check').then(setData, () => {});
    });
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  // One refresh at the moment answers close, which is when the AIs' answers appear.
  const closesAt = data?.current?.status === 'open' ? data.current.locksAt : null;
  useEffect(() => {
    if (!closesAt) return;
    const t = setTimeout(load, Math.max(0, closesAt - Date.now()) + 1000);
    return () => clearTimeout(t);
  }, [closesAt]);

  if (!data) return error ? <Card className="p-5 text-sm">Couldn’t open the duel: {error} <Button size="lg" className="mt-3" onClick={load}>Try again</Button></Card> : <Spinner />;
  const { current: week, past, start } = data;
  const canStart = !week || week.status === 'failed';
  // Results are what he comes back for, so the newest ones lead.
  const latest = past.find(resultsIn);
  const earlier = past.filter((w) => w !== latest);
  const checking = [week, ...past].some((w) => w && overdue(w));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Forecast duel" icon={<Trophy className="size-5" />} subtitle="You against ChatGPT, Gemini and Grok on next week’s official numbers." />

      {latest && (
        <div className="mb-6">
          <PastWeek key={latest.id} week={latest} onChange={load} lead={week?.status === 'open' ? 'closed' : 'open'} />
        </div>
      )}

      {canStart && (
        <Card className="mb-6 p-5">
          <h2 className="font-semibold">{week ? 'This week didn’t start' : 'This week’s duel'}</h2>
          {week ? (
            <div className="mt-1 text-sm">
              <p>None of the AIs could answer. You can try again.</p>
              <Absent week={week} />
            </div>
          ) : (
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-mute">
              <li>The three AIs answer first. Their answers stay hidden.</li>
              <li>You choose your chances and lock them. Then everyone’s answers appear.</li>
              <li>When the official figures come out, Atlas scores everyone.</li>
            </ol>
          )}
          <Button variant="primary" size="lg" className="mt-4 w-full sm:w-auto" disabled={!start.ok} loading={busy === 'start'} onClick={() => act('start', '/start')}>
            {week ? 'Try again' : 'Start this week'}
          </Button>
          <p className="mt-2 text-xs text-mute">{start.why ?? `Costs up to ${dollars(data.limitUsd)} (estimate), and usually less.`}</p>
        </Card>
      )}

      {week && !canStart && <WeekSection key={week.id} week={week} busy={busy === 'lock'} onLock={(chances) => act('lock', `/${week.id}/lock`, { chances })} onChange={load} open />}

      <Season data={data} />

      {(earlier.length > 0 || checking) && (
        <section className="mt-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{earlier.length > 0 && 'Earlier weeks'}</h2>
            {checking && (
              <Button size="lg" icon={<RefreshCw className="size-4" />} loading={busy === 'check'} onClick={() => act('check', '/check').then((ok) => ok && toast('Checked. Anything still waiting isn’t out yet.'))}>
                Check for results
              </Button>
            )}
          </div>
          <div className="space-y-3">
            {earlier.map((w) => (
              <PastWeek key={w.id} week={w} onChange={load} />
            ))}
          </div>
        </section>
      )}

      <Card className="mt-8 p-5">
        <Toggle checked={data.weekly.on} onChange={(on) => act('weekly', '/weekly', { on })} label={<span className="font-medium">Do this every week</span>} />
        <p className="mt-2 text-sm text-mute">
          {data.weekly.on
            ? `On. The next one starts ${data.weekly.nextAt && data.weekly.nextAt > Date.now() ? moment(data.weekly.nextAt) : 'within the hour'}. You then have two days to answer. If Atlas is asleep, it starts when Atlas wakes, as long as there’s time left to answer.`
            : 'Off. Turn it on and a new week starts by itself every Friday at 9 pm Eastern, with two days for you to answer.'}
        </p>
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Most the AIs may cost each week</span>
          <Select className="min-h-11" value={data.limitUsd} onChange={(e) => act('weekly', '/weekly', { limitUsd: Number(e.target.value) })}>
            {[...new Set([...LIMIT_CHOICES, data.limitUsd])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                {dollars(n)}
              </option>
            ))}
          </Select>
        </label>
      </Card>

      <p className="mt-6 text-xs text-mute">For practice and fun. This isn’t advice about betting or investing, and no money is ever at stake.</p>
    </div>
  );
}

const overdue = (w: Week) => (w.status === 'waiting' || w.status === 'open') && w.questions.some((q) => !q.result && !q.cancelled && q.dueAt <= Date.now());

function Absent({ week }: { week: Week }) {
  if (!week.absent.length) return null;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {week.absent.map((a) => (
        <li key={a.player}>
          <b>{PLAYER_NAMES[a.player]} isn’t playing this week.</b> <span className="text-mute">{a.why}</span>
        </li>
      ))}
    </ul>
  );
}

/** Which AIs have locked an answer so far. Never what it was. */
function Asking({ week, onDone }: { week: Week; onDone: () => void }) {
  const run = useRun(week.runId);
  useEffect(() => {
    if (run.status !== 'running' && run.status !== 'idle') onDone();
  }, [run.status]);
  return (
    <Card className="p-5">
      <p className="text-sm">The AIs are answering now. It usually takes a minute or two, and you can leave this page.</p>
      <ul className="mt-3 space-y-2 text-sm">
        {AI_PLAYERS.map((p) => {
          const state = run.events.findLast((e) => e.type === 'player' && e.player === p)?.state;
          return (
            <li key={p} className="flex items-center justify-between">
              <span>{PLAYER_NAMES[p]}</span>
              <span className="inline-flex items-center gap-2 text-mute">
                {state === 'answered' ? <><Check className="size-4 text-good" /> Answer locked</> : state === 'absent' ? <><X className="size-4 text-warn" /> Couldn’t answer</> : <>Thinking <Dots /></>}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const draftKey = (id: string) => `atlas-duel-${id}`;
function readDraft(id: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(draftKey(id)) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function WeekSection({ week, busy, onLock, onChange, open }: { week: Week; busy?: boolean; onLock?: (chances: Record<string, number>) => Promise<boolean>; onChange: () => void; open?: boolean }) {
  const [mine, setMine] = useState<Record<string, number>>(() => (open ? readDraft(week.id) : {}));
  const draft = useRef(mine);
  const choose = (id: string, v: number | null) => {
    const next = { ...draft.current };
    if (v === null) delete next[id];
    else next[id] = v;
    draft.current = next;
    setMine(next);
    try {
      localStorage.setItem(draftKey(week.id), JSON.stringify(next));
    } catch {
      /* private browsing: kept only while the page is open */
    }
  };
  const playing = week.status === 'open';
  const live = week.questions.filter((q) => !q.cancelled);
  const chosen = live.filter((q) => mine[q.id] !== undefined).length;
  const lock = async () => {
    if (!(await onLock!(Object.fromEntries(live.map((q) => [q.id, mine[q.id]]))))) return;
    try {
      localStorage.removeItem(draftKey(week.id));
    } catch {
      /* nothing saved */
    }
    window.scrollTo({ top: 0 });
  };

  return (
    <section>
      {open && (
        <div className="mb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Numbers for the week of {day(week.figuresFrom)}</h2>
            <Badge tone={STATUS[week.status].tone}>{STATUS[week.status].label}</Badge>
          </div>
          {playing && (
            <p className="mt-1 text-sm">
              Answers close <b>{moment(week.locksAt)}</b>.{' '}
              <span className="text-mute">The AIs answered around {moment(week.startedAt)} without looking anything up, so any news since then is your advantage.</span>
            </p>
          )}
        </div>
      )}
      {!playing && week.status !== 'asking' && week.status !== 'skipped' && (
        <p className="mb-3 text-sm text-mute">{week.youLockedAt ? `You locked your answers ${moment(week.youLockedAt)}.` : `Answers closed ${moment(week.locksAt)}. You didn’t answer, so you aren’t scored on this week.`} The AIs cost {money(week.spentUsd)} (estimate).</p>
      )}
      {week.status === 'asking' ? (
        <Asking week={week} onDone={onChange} />
      ) : (
        <>
          <Absent week={week} />
          {week.notes.map((n) => (
            <p key={n} className="mt-2 text-sm text-mute">{n}</p>
          ))}
          <div className="mt-3 space-y-3">
            {week.questions.map((q, i) => (
              <QuestionCard key={q.id} q={q} n={i + 1} week={week} value={mine[q.id] ?? null} onChange={playing ? (v) => choose(q.id, v) : undefined} />
            ))}
          </div>
        </>
      )}
      {playing && live.length > 0 && (
        <Card className="mt-3 p-4">
          <p className="text-sm" aria-live="polite">{chosen < live.length ? `${chosen} of ${live.length} chosen. Pick a chance for every question.` : 'All chosen. Once locked, nobody can change anything, including you.'}</p>
          <Button variant="primary" size="lg" className="mt-3 w-full" icon={<Lock className="size-4" />} disabled={chosen < live.length} loading={busy} onClick={lock}>
            Lock my answers
          </Button>
        </Card>
      )}
    </section>
  );
}

/** `lead` puts how he did in plain words at the top, with the answers open or folded away. */
function PastWeek({ week, onChange, lead }: { week: Week; onChange: () => void; lead?: 'open' | 'closed' }) {
  const [open, setOpen] = useState(lead === 'open');
  const live = week.questions.filter((q) => !q.cancelled);
  const done = live.filter((q) => q.result).length;
  const totals = weekTotals(week);
  const best = totals.filter((t) => t.avg === totals[0]?.avg);
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {lead ? (
            <>
              <div className="text-sm text-mute">Results for the week of {day(week.figuresFrom)}</div>
              <h2 className="mt-1 text-lg font-semibold leading-snug">{headline(week)}</h2>
            </>
          ) : (
            <div className="font-medium">Numbers for the week of {day(week.figuresFrom)}</div>
          )}
          <p className="mt-0.5 text-sm text-mute">
            {week.status === 'skipped' || week.status === 'failed'
              ? week.notes.join(' ') || 'None of the AIs could answer.'
              : !live.length
                ? 'Every question was cancelled.'
                : `${done} of ${live.length} results in.${!lead && week.status === 'scored' && best.length ? ` Closest: ${best.map((b) => PLAYER_NAMES[b.p]).join(' and ')}, ${points(best[0].avg)} points off on average.` : ''}`}
          </p>
        </div>
        <Badge tone={STATUS[week.status].tone}>{STATUS[week.status].label}</Badge>
      </div>
      {week.questions.length > 0 && (
        <Button size="lg" className="mt-3" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'See'} the answers
        </Button>
      )}
      {open && <div className="mt-4"><WeekSection week={week} onChange={onChange} /></div>}
    </Card>
  );
}

function Season({ data }: { data: DuelResponse }) {
  const rows = seasonRows(data);
  return (
    <Card className="mt-8 p-5">
      <h2 className="font-semibold">Season so far</h2>
      <p className="mt-1 text-sm">{data.verdict.text}</p>
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-mute">
            <th className="pb-2 font-medium">Player</th>
            <th className="pb-2 text-right font-medium">Points off (average)</th>
            <th className="pb-2 text-right font-medium">Questions scored</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.player} className={cx('border-t border-line', s.player === 'you' && 'font-semibold')}>
              <td className="py-2.5">{PLAYER_NAMES[s.player]}{data.verdict.state !== 'early' && s.scored < ENOUGH && <span className="block text-xs font-normal text-mute">Not enough questions yet</span>}</td>
              <td className="py-2.5 text-right tabular-nums">{s.average === null ? '—' : points(s.average)}</td>
              <td className="py-2.5 text-right tabular-nums">{s.scored}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-mute">
        Lower is better. 0 is perfect, 100 is certain and wrong, and a coin flip always gets 25. Being sure and right pays off; being sure and wrong costs a lot. So saying what you really think is the best tactic. Each average covers only the questions that player answered.
      </p>
    </Card>
  );
}
