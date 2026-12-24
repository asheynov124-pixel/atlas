import type { ReactNode } from 'react';
import { AlertTriangle, ArrowDown, Check, X } from 'lucide-react';
import { holdsBackOffer, knownAbout, REASONS, usd } from '../../../server/house/maths';
import type { Answer, Caution, HouseJob, LabelKey, LimitReason, Numbers, VerdictKind } from '../../../server/house/types';
import { cx } from '../ui';
import { sourceOf } from './words';

const LOOK: Record<VerdictKind, { icon?: typeof Check; box: string; mark: string }> = {
  yes: { icon: Check, box: 'border-good/40 bg-good/10', mark: 'bg-good' },
  only_if: { icon: ArrowDown, box: 'border-warn/40 bg-warn/10', mark: 'bg-warn' },
  walk: { icon: X, box: 'border-bad/40 bg-bad/10', mark: 'bg-bad' },
  cant_say: { box: 'border-line bg-panel', mark: 'bg-mute' },
};

export function VerdictMark({ kind, className }: { kind: VerdictKind; className?: string }) {
  const { icon: Icon, mark } = LOOK[kind];
  return (
    <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full font-bold text-bg', mark, className)}>
      {Icon ? <Icon className="size-3/5" strokeWidth={3} /> : '?'}
    </span>
  );
}

/** The answer. It comes first and it is the biggest thing on the page. */
export function VerdictCard({ answer: { verdict, results }, job, n, onShow, children }: { answer: Answer; job: HouseJob; n: Numbers; onShow: (key: LabelKey) => void; children: ReactNode }) {
  const { highestOffer: offer } = results;
  const unsure = verdict.kind === 'cant_say';
  const over = offer ? offer - n.asking : 0;
  const under = offer && offer < n.asking ? Math.round((1 - offer / n.asking) * 100) : 0;
  return (
    <section aria-label="The answer" className={cx('rounded-2xl border p-5 transition duration-500 motion-reduce:transition-none sm:p-7 starting:translate-y-2 starting:opacity-0', LOOK[verdict.kind].box)}>
      <div className="flex items-start gap-3.5 sm:gap-5">
        <VerdictMark kind={verdict.kind} className="size-12 text-3xl sm:size-16 sm:text-4xl" />
        <h2 className="min-w-0 self-center text-[28px] font-bold leading-tight tracking-tight sm:text-4xl">{verdict.title}</h2>
      </div>
      <p className="mt-4 leading-relaxed">{verdict.why}</p>
      {verdict.cautions.length > 0 && <Cautions cautions={verdict.cautions} onShow={onShow} />}
      {n.asking > 0 && holdsBackOffer(verdict.kind, offer, n.asking) && (
        <div className="mt-5 border-t border-line pt-5">
          <div className="text-3xl font-bold leading-none tracking-tight">No top price yet</div>
          <p className="mt-3">They’re asking {usd(n.asking)}. Settle what’s above before you offer anything.</p>
        </div>
      )}
      {n.asking > 0 && !holdsBackOffer(verdict.kind, offer, n.asking) && (
        <div className="mt-5 border-t border-line pt-5">
          <div className="text-sm text-mute">{unsure ? 'Highest price to offer, if these numbers are right' : over > 0 ? 'Never pay more than' : 'Highest price to offer'}</div>
          <div className={cx('mt-1.5 font-bold leading-none tracking-tight', unsure ? 'text-3xl' : 'text-5xl sm:text-6xl', !offer && 'text-3xl sm:text-3xl')}>{offer === null ? 'No limit found' : offer ? usd(offer) : 'No price works'}</div>
          {over > 0 && !unsure && (
            <p className="mt-3 font-medium">
              That is {usd(over)} more than they’re asking. It is the most this house can carry, not what to offer. Start at or below {usd(n.asking)}.
            </p>
          )}
          <div className="mt-2 text-sm text-mute">
            They’re asking <span className="font-medium text-ink">{usd(n.asking)}</span> ({sourceOf(job.labels, ['asking'])})
            {under > 0 && `, so that is ${under}% less`}. The offer is an estimate from the numbers below.
          </div>
          <LimitBars answer={{ verdict, results }} job={job} n={n} />
        </div>
      )}
      {children}
    </section>
  );
}

/** Each guess and failed look-up behind the answer, with a way to put it right. */
function Cautions({ cautions, onShow }: { cautions: Caution[]; onShow: (key: LabelKey) => void }) {
  return (
    <div className="mt-4 rounded-xl border border-warn/40 bg-panel px-4 pb-2 pt-3">
      <h3 className="text-sm font-semibold">Before you rely on this</h3>
      <ul className="mt-1 divide-y divide-line text-sm">
        {cautions.map(({ text, field }) => (
          <li key={text} className="flex gap-2.5 py-2">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              {text}
              {field && (
                <button type="button" onClick={() => onShow(field)} className="block min-h-11 text-left font-medium text-accent">
                  Put in your own number
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The most each of the three rules allows. The shortest bar sets the highest offer. */
function LimitBars({ answer: { results }, job, n }: { answer: Answer; job: HouseJob; n: Numbers }) {
  const { limits, setBy } = results;
  const { sales, salesUpTo } = knownAbout({ ...job, numbers: n });
  const name: Record<LimitReason, string> = {
    profit: n.wantMonthly ? `To have ${usd(n.wantMonthly)} left a month` : 'To break even each month',
    cash: job.labels.cash?.guess ? `With ${usd(n.cash)} in cash (our example)` : `With your ${usd(n.cash)} in cash`,
    sales: salesUpTo ? `What nearby sales up to ${salesUpTo} support` : 'What nearby sales support',
  };
  // A rule that allows far more than they're asking just runs off the end.
  const top = n.asking * 1.35;
  const at = (v: number) => `${Math.min(100, (v / top) * 100)}%`;
  return (
    <figure className="mt-5">
      <figcaption className="text-sm font-medium">What sets it</figcaption>
      <ul className="mt-2.5 space-y-3">
        {REASONS.map((r) => {
          const v = limits[r];
          return (
            <li key={r}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span>
                  {name[r]} {r === setBy && <b className="font-semibold">(this one decides)</b>}
                </span>
                <span className="ml-auto font-medium tabular-nums">{v === null ? (r !== 'sales' ? 'No limit' : sales === 'couldnt' ? 'Couldn’t look' : 'Too few to say') : v ? `up to ${usd(v)}` : 'No price works'}</span>
              </div>
              <div aria-hidden className="relative mt-1.5 h-2.5 rounded-full bg-line">
                {v !== null && <div className={cx('h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none', r === setBy ? 'bg-accent' : 'bg-mute')} style={{ width: at(v) }} />}
                <div className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-ink" style={{ left: at(n.asking) }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-2.5 text-xs text-mute">The upright line is the asking price. A bar that stops short of it means they’re asking too much for that rule.</p>
    </figure>
  );
}
