import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { niceDate, niceMonth, usd } from '../../../server/house/maths';
import { AMOUNT, MARKET, type Odds, type Prices, type TradeJob } from '../../../server/trade/types';
import { NumberBox } from '../house/Inputs';
import { Card, cx } from '../ui';
import { bandRows, CASE_WORDS, CASES, moved, movedUsd, mostToPutIn, pct, price, shareWords, type BandRow } from './words';

const box = 'min-w-0 p-4 [overflow-wrap:anywhere] sm:p-5';

/** What this stock really did to people who bought it before and got out the same way. */
export function LossCard({ job, odds }: { job: TradeJob; odds: Odds }) {
  const { stop } = job.exit;
  // Only worth explaining when it sold clearly lower than they asked for.
  const jumped = stop !== null && !!odds.stop && job.prices?.state === 'found' && odds.stop.worst < (stop / job.prices.value.close - 1) * 100 - 1;
  return (
    <Card className={box}>
      <h2 className="font-semibold">What you could lose</h2>
      <p className="mt-0.5 text-sm text-mute">
        If you had bought {usd(job.amount)} of it on a past day (a “start”) and got out the same way. These are estimates, worked out from real prices and not by an AI.
      </p>
      {odds.thin && (
        <p className="mt-3 flex gap-2.5 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-3 text-sm">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
          <span className="min-w-0">
            <b className="font-semibold">Short history.</b> {odds.thin}
          </span>
        </p>
      )}
      <dl className="mt-4 grid gap-2 lg:grid-cols-3">
        {CASES.map((c) => {
          const r = odds.results[c];
          return (
            <div key={c} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 rounded-xl border border-line bg-panel2 px-4 py-3 lg:block">
              <dt className="font-medium">
                {CASE_WORDS[c].name}
                <span className="mt-0.5 block text-xs font-normal text-mute lg:hidden">{rule(c, odds)}</span>
              </dt>
              <dd className="text-right lg:text-left">
                <span className={cx('block text-xl font-bold tabular-nums tracking-tight lg:mt-1 lg:text-2xl', r < 0 && 'text-bad')}>{movedUsd(job.amount, r)}</span>
                <span className="block text-sm tabular-nums">{moved(r)}</span>
                <span className="mt-1.5 hidden text-xs text-mute lg:block">{rule(c, odds)}</span>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-4 text-sm">
        It lost money in <b className="font-semibold">{shareWords(odds.losingPct)}</b> of past starts. The middle result was {moved(odds.middle)}.{' '}
        {/* That fund has only itself to be compared with. */}
        {job.stock.symbol === MARKET ? null : odds.market ? `For a fund of the 500 biggest US companies (the S&P 500) over the same days it was ${moved(odds.market.middle)}, and the fund did better ${shareWords(odds.market.betterPct)} of the time.` : 'It couldn’t be compared with the S&P 500.'}
      </p>
      {odds.stop && (
        <p className="mt-2 text-sm">
          Your “sell if it falls to” price would have been hit in {shareWords(odds.stop.hitPct)} of starts.{odds.stop.hitPct > 0 && ` The worst of those sales came out ${moved(odds.stop.worst)}${jumped ? ', because a price can jump past yours overnight' : ''}.`}
        </p>
      )}
      <Bands odds={odds} />
      {job.prices?.state === 'found' && <Falls prices={job.prices.value} />}
      <p className="mt-4 text-xs text-mute">
        {odds.starts.toLocaleString('en-US')} buying days from {niceDate(odds.from)} to {niceDate(odds.to)}, each held up to {odds.days.toLocaleString('en-US')} trading days, with dividends counted. They overlap, so they aren’t separate tests. The past can’t show the worst that could still happen.
      </p>
    </Card>
  );
}

const rule = (c: (typeof CASES)[number], odds: Odds) => (c === 'worst' ? `${CASE_WORDS[c].rule} Bought on ${niceDate(odds.worstStart)}.` : CASE_WORDS[c].rule);

const SIDES: Record<BandRow['side'], { name: string; bar: string }> = {
  lost: { name: 'Lost money', bar: 'bg-bad' },
  even: { name: 'About even', bar: 'bg-faint' },
  made: { name: 'Made money', bar: 'bg-mute' },
};

/** How many starts ended where. Every bar has its range and share beside it, so it reads without the picture. */
function Bands({ odds }: { odds: Odds }) {
  const rows = bandRows(odds.bands);
  const widest = Math.max(...rows.map((r) => r.share), 1);
  return (
    <figure className="mt-5">
      <figcaption className="text-sm font-medium">Where past starts ended up</figcaption>
      <div className="mt-2 space-y-3">
        {(['lost', 'even', 'made'] as const).map((side) => {
          const mine = rows.filter((r) => r.side === side);
          return (
            mine.length > 0 && (
              <div key={side}>
                <div className="text-xs font-medium text-mute">{SIDES[side].name}</div>
                <ul>
                  {mine.map((r) => (
                    <li key={r.label} className="grid grid-cols-[7.5rem_minmax(0,1fr)_4.25rem] items-center gap-2 py-0.5 text-sm tabular-nums">
                      <span>{r.label}</span>
                      <span aria-hidden className="border-l border-line">
                        {r.share > 0 && <span className={cx('block h-3.5 min-w-0.5 rounded-r', SIDES[side].bar)} style={{ width: `${(r.share / widest) * 100}%` }} />}
                      </span>
                      <span className="text-right">{shareWords(r.share)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          );
        })}
      </div>
    </figure>
  );
}

function Falls({ prices }: { prices: Prices }) {
  if (!prices.falls.length) return null;
  return (
    <div className="mt-5">
      <h3 className="text-sm font-medium">Its deepest falls so far</h3>
      <ul className="mt-1 divide-y divide-line text-sm">
        {prices.falls.map((f) => (
          <li key={f.from} className="flex justify-between gap-3 py-2">
            <span className="text-mute">
              {[...new Set([niceMonth(f.from), niceMonth(f.to)])].join(' to ')}
            </span>
            <span className="shrink-0 font-medium tabular-nums">Down {pct(f.pct)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-sm text-mute">
        In the past year it closed between {price(prices.yearLow)} and {price(prices.yearHigh)}.
      </p>
    </div>
  );
}

/** Free sums on the page: whether the very bad case stays bearable. It never names more than they planned to put in. Nothing is sent or saved. */
export function MostCard({ odds, amount }: { odds: Odds; amount: number }) {
  const [canLose, setCanLose] = useState<number | null>(null);
  const bad = odds.results.very_bad;
  const most = canLose === null ? null : mostToPutIn(canLose, bad);
  const worse = `That is an estimate from past prices. One start in fifty did worse${odds.thin ? ', and this history is short' : ''}.`;
  return (
    <Card className={box}>
      <label htmlFor="can-lose" className="font-semibold">
        The most I could stand to lose
      </label>
      <p className="mt-0.5 text-sm text-mute">It checks that against the very bad case. It’s free, and nothing is saved or sent.</p>
      <NumberBox id="can-lose" className="mt-3 sm:w-60" value={canLose} rule={{ ...AMOUNT, unit: '$' }} onChange={setCanLose} />
      <div aria-live="polite">
        {canLose !== null &&
          (most === null ? (
            <p className="mt-3 text-sm">Its very bad case hardly lost anything, so it can’t set a limit. That doesn’t make it safe.</p>
          ) : most < 1 ? (
            <p className="mt-3 text-sm">That is too little to put anything in.</p>
          ) : most >= amount ? (
            <p className="mt-3 text-sm">
              The very bad case, {moved(bad)}, would lose about {usd((amount * -bad) / 100)} of your {usd(amount)}. {worse}
            </p>
          ) : (
            <>
              <p className="mt-4 text-sm text-mute">Put in no more than</p>
              <p className="mt-1 text-3xl font-bold leading-none tracking-tight tabular-nums">{usd(most)}</p>
              <p className="mt-3 text-sm">
                The very bad case, {moved(bad)}, would then lose about {usd(Math.min(canLose, (most * -bad) / 100))}. You were going to put in {usd(amount)}, which is {usd(amount - most)} more than that.
              </p>
              <p className="mt-1.5 text-sm text-mute">{worse}</p>
            </>
          ))}
      </div>
    </Card>
  );
}
