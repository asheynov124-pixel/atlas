import { useState } from 'react';
import { CASE_LABELS, CASES, usd } from '../../../server/house/maths';
import type { CaseName, Labels, LabelKey, Numbers, Results } from '../../../server/house/types';
import { Card, cx } from '../ui';
import { Choice, From } from './Inputs';
import { caseWords, moneyOut, sourceOf } from './words';

/** One month, money in against money out, for an ordinary year, a bad one and the worst. */
export function MonthCard({ n, labels, results }: { n: Numbers; labels: Labels; results: Results }) {
  const [name, setName] = useState<CaseName>('expected');
  const [living, setLiving] = useState(n.livingIn !== null);
  const months = (living && results.living) || results.rented;
  const m = months[name];
  const rents = n.homes.flatMap((_, i): LabelKey[] => (months === results.living && i === n.livingIn ? [] : [`rent:${i}`]));
  const out = moneyOut(m, labels, n, name);
  const widest = Math.max(m.rent, ...out.map((r) => r.amount), 1);
  const wrong = caseWords(n.cases[name]);
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="font-semibold">Each month</h2>
      <p className="text-sm text-mute">If you pay {usd(n.price)}, in the first year.</p>
      {results.living && (
        <div className="mt-3">
          <Choice
            label="Who lives there"
            value={living}
            onChange={setLiving}
            options={[
              { value: false, label: 'Every home rented' },
              { value: true, label: 'While you live there' },
            ]}
          />
        </div>
      )}
      <div role="group" aria-label="Which kind of year" className="mt-3 grid grid-cols-3 gap-2">
        {CASES.map((c) => {
          const left = months[c].left;
          return (
            <button key={c} type="button" aria-pressed={c === name} onClick={() => setName(c)} className={cx('min-w-0 rounded-xl border px-2 py-2.5 text-left transition sm:px-3', c === name ? 'border-accent bg-accent/10' : 'border-line bg-panel2 hover:border-faint')}>
              <span className="block text-xs text-mute">{CASE_LABELS[c]}</span>
              <span className={cx('mt-0.5 block text-lg font-semibold leading-tight tabular-nums', Math.round(left) < 0 && 'text-bad')}>{usd(Math.abs(left))}</span>
              <span className="block text-xs">{Math.round(left) < 0 ? 'short' : 'left over'}</span>
            </button>
          );
        })}
      </div>
      {wrong && (
        <p className="mt-3 text-sm text-mute">
          <span className="text-ink">{CASE_LABELS[name]}:</span> {wrong}.
        </p>
      )}

      <div className="mt-4 space-y-3">
        <Line label="Rent, if everyone pays" amount={m.rent} source={sourceOf(labels, rents)} share={m.rent / widest} money="in" />
        <div className="border-t border-line pt-3 text-xs font-medium text-mute">Going out</div>
        {out.map((r) => (
          <Line key={r.label} {...r} share={r.amount / widest} money="out" />
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3 font-semibold">
          <span>{Math.round(m.left) < 0 ? 'You add each month' : 'Left over each month'}</span>
          <span className={cx('text-lg tabular-nums', Math.round(m.left) < 0 && 'text-bad')}>{usd(Math.abs(m.left))}</span>
        </div>
      </div>
      <ul className="mt-3 space-y-1 text-sm text-mute">
        {m.rentCanFallPct !== null && <li>{m.rentCanFallPct >= 1 ? `Rents could fall about ${Math.floor(m.rentCanFallPct)}% more before it loses money.` : m.rentCanFallPct >= 0 ? 'Any drop in the rents would mean a loss.' : `Rents would have to be about ${Math.ceil(-m.rentCanFallPct)}% higher to break even.`}</li>}
        {m.yearlyReturnPct !== null && <li>{m.yearlyReturnPct >= 0 ? `That is about ${m.yearlyReturnPct.toFixed(1)}% a year on the cash you spend buying it.` : `That loses about ${(-m.yearlyReturnPct).toFixed(1)}% a year of the cash you spend buying it.`}</li>}
        {months === results.living && <li>Your own heat and electricity aren’t counted, because you pay those wherever you live.</li>}
        <li>Rent rises are never counted.</li>
      </ul>
    </Card>
  );
}

function Line({ label, amount, source, share, money }: { label: string; amount: number; source: string; share: number; money: 'in' | 'out' }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0">
          {label} <From>{source}</From>
        </span>
        <span className="font-medium tabular-nums">{usd(amount)}</span>
      </div>
      <div aria-hidden className="mt-1.5 h-1.5 rounded-full bg-line">
        <div className={cx('h-full rounded-full', money === 'in' ? 'bg-accent' : 'bg-mute')} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

/** What they need in the bank on the day they buy. */
export function CashCard({ n, labels, results }: { n: Numbers; labels: Labels; results: Results }) {
  const c = results.cash;
  const spare = n.cash - c.total;
  const work = labels.repairsFirst?.source === 'you typed';
  const rows: [string, number, string][] = [
    [`Down payment, ${Number(results.downPct.toFixed(3))}% of the price`, c.down, sourceOf(labels, [n.minDownPct > n.downPct ? 'minDownPct' : 'downPct'])],
    ['Buying costs', c.buyingCosts, sourceOf(labels, ['buyingCostsPct'])],
    // Shown at $0 too, so it is plain that nothing was counted.
    [`Work needed straight away${c.repairsFirst || work ? '' : ': nothing counted'}`, c.repairsFirst, sourceOf(labels, ['repairsFirst'])],
  ];
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="font-semibold">Cash needed on day one</h2>
      <div className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{usd(c.total)}</div>
      <p className={cx('mt-1 text-sm', spare < -0.5 && 'text-bad')}>{spare < -0.5 ? `${usd(-spare)} more than the ${usd(n.cash)} you have.` : `You have ${usd(n.cash)}, so ${usd(spare)} is to spare.`}</p>
      <dl className="mt-4 space-y-2.5 text-sm">
        {rows
          .filter(([label, amount]) => amount > 0 || label.startsWith('Work'))
          .map(([label, amount, source]) => (
            <Row key={label} label={label} amount={amount} source={source} />
          ))}
        {c.cushion > 0 && <Row label={`Kept in the bank: ${n.cushionMonths} ${n.cushionMonths === 1 ? 'month' : 'months'} of bills`} amount={c.cushion} source={sourceOf(labels, ['cushionMonths'])} />}
      </dl>
      <p className="mt-3 text-xs text-mute">
        {n.minDownPct > n.downPct && `You put ${n.downPct}% down, but lenders usually want ${n.minDownPct}%, so that is used. `}
        {c.cushion > 0 && 'The money kept in the bank is still yours. Lenders often ask to see it.'}
      </p>
      {results.loan > 0 && <p className="mt-1 text-xs text-mute">The mortgage would be {usd(results.loan)} at {n.ratePct}% for {n.years} years.</p>}
    </Card>
  );
}

function Row({ label, amount, source }: { label: string; amount: number; source: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="min-w-0">
        {label} <From>{source}</From>
      </dt>
      <dd className="font-medium tabular-nums">{usd(amount)}</dd>
    </div>
  );
}

