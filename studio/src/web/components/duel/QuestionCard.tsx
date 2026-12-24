import { ChevronDown } from 'lucide-react';
import { showValue, PLAYER_NAMES, type Answer, type Question, type Week } from '../../../server/duel/types';
import { Badge, Card, cx } from '../ui';
import { ChanceSlider } from './ChanceSlider';

export const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const moment = (ms: number) => new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const points = (n: number) => n.toFixed(1);
/** Monthly figures are dated the 1st, which would read as a day. */
const period = (q: Question, date: string) => (q.history.every((h) => h.date.endsWith('-01')) ? new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : day(date));

/** The recent figures as one line. The dashed line is the number to beat; the table below has every figure. */
function Trend({ q }: { q: Question }) {
  const values = q.history.map((h) => h.value);
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * 100;
  const y = (v: number) => 90 - ((v - lo) / span) * 80;
  const first = q.history[0];
  const last = q.history.at(-1)!;
  return (
    <figure className="mt-3">
      <div className="relative h-16">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label={`${q.title} from ${showValue(q, first.value)} in ${period(q, first.date)} to ${showValue(q, last.value)} in ${period(q, last.date)}`}>
          <line x1="0" x2="100" y1={y(q.threshold)} y2={y(q.threshold)} stroke="var(--c-faint)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="var(--c-accent)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-panel" style={{ left: '100%', top: `${y(last.value)}%` }} />
      </div>
      <figcaption className="mt-1 flex justify-between gap-2 text-xs text-mute">
        <span>{period(q, first.date)}</span>
        <span>dashed line: number to beat</span>
        <span>{period(q, last.date)}</span>
      </figcaption>
    </figure>
  );
}

function AnswerRow({ a, best }: { a: Answer; best: boolean }) {
  return (
    <li className="py-2">
      <div className="flex items-center gap-3 text-sm">
        <span className={cx('w-16 shrink-0', a.player === 'you' && 'font-semibold')}>{PLAYER_NAMES[a.player]}</span>
        <span className="h-2 min-w-0 flex-1 rounded-full bg-line" aria-hidden>
          <span className={cx('block h-2 rounded-full', a.player === 'you' ? 'bg-accent' : 'bg-mute')} style={{ width: `${a.chance}%` }} />
        </span>
        <span className="w-10 shrink-0 text-right font-medium tabular-nums">{a.chance}%</span>
        {a.pointsOff !== null && <span className="w-20 shrink-0 text-right text-xs tabular-nums text-mute">{points(a.pointsOff)} off{best && <b className="block text-ink">closest</b>}</span>}
      </div>
      {a.reason && <p className="mt-1 text-xs text-mute">{a.reason}</p>}
    </li>
  );
}

export function QuestionCard({ q, n, week, value, onChange }: { q: Question; n: number; week: Week; value: number | null; onChange?: (v: number | null) => void }) {
  const shown = q.answers.filter((a) => a.chance !== null);
  const best = Math.min(...shown.map((a) => a.pointsOff ?? Infinity));
  const missing = (['you', 'openai', 'google', 'xai'] as const).filter((p) => !q.answers.some((a) => a.player === p));
  return (
    <Card className="min-w-0 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-mute">
          {n}. {q.title}
        </span>
        {q.cancelled ? <Badge tone="warn">Cancelled</Badge> : q.result ? <Badge tone="accent">Answer: {q.result.yes ? 'Yes' : 'No'}</Badge> : week.status === 'waiting' && <Badge>Waiting for the figure</Badge>}
      </div>
      <h3 className="mt-1.5 font-semibold leading-snug">{q.ask}</h3>
      {q.result && (
        <p className="mt-2 text-sm">
          It came in at <b>{showValue(q, q.result.value)}</b>
          {q.result.value === q.threshold && ', exactly the same, which counts as no'}. <span className="text-mute">Official figure, seen {moment(q.result.seenAt)}.</span>
          {q.result.corrected && <span className="text-mute"> Atlas looked late, so this may include a small later correction.</span>}
        </p>
      )}
      {q.cancelled && <p className="mt-2 text-sm">{q.cancelled}</p>}
      <p className="mt-2 text-sm text-mute">
        {q.about} {q.result ? 'The number to beat' : 'Latest'}: <span className="text-ink">{showValue(q, q.threshold)}</span> for {q.lastWhen}. The same number again counts as no.
      </p>
      {!q.result && !q.cancelled && <Trend q={q} />}
      {onChange && !q.cancelled && (
        <div className="mt-4 border-t border-line pt-4">
          <ChanceSlider value={value} onChange={onChange} label={q.ask} />
        </div>
      )}
      {shown.length > 0 && !q.cancelled && (
        <div className="mt-3 border-t border-line pt-1">
          <p className="pt-2 text-xs text-mute">Chance of “yes” each player gave</p>
          <ul className="divide-y divide-line">
            {shown.map((a) => (
              <AnswerRow key={a.player} a={a} best={a.pointsOff !== null && a.pointsOff === best} />
            ))}
          </ul>
          {missing.length > 0 && <p className="pb-1 text-xs text-mute">No answer from {missing.map((p) => (p === 'you' ? 'you' : PLAYER_NAMES[p])).join(' or ')}, so not scored.</p>}
        </div>
      )}
      <details className="group mt-2 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-mute hover:text-ink">
          <ChevronDown className="size-4 transition group-open:rotate-180" /> Recent figures and source
        </summary>
        <p className="text-xs text-mute">
          {week.status === 'open' || week.status === 'asking' ? 'The AIs were shown exactly these.' : 'Everyone was shown these.'} {!q.result && !q.cancelled && `The result is expected around ${moment(q.dueAt)} (estimate).`}
        </p>
        <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs tabular-nums">
          {[...q.history].reverse().map((h) => (
            <li key={h.date} className="flex justify-between gap-2">
              <span className="text-mute">{period(q, h.date)}</span>
              <span>{showValue(q, h.value)}</span>
            </li>
          ))}
        </ul>
        <a href={q.sourceUrl} target="_blank" rel="noreferrer" className="tap inline-flex min-h-11 items-center text-xs text-accent underline underline-offset-2">
          St. Louis Fed, where the figures come from
        </a>
      </details>
    </Card>
  );
}
