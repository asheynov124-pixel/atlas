import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { averageRate, CASE_FIELDS, CASE_LABELS, CASES, failing, FIELDS, holdsBackOffer, HOME_FIELDS, leaveOut, moveIn, rentReceived, usd } from '../../../server/house/maths';
import type { Answer, CaseName, CaseNumbers, HouseJob, LabelKey, Labels, Numbers, PlainField } from '../../../server/house/types';
import { Button, Card, cx } from '../ui';
import { Choice, NumberRow } from './Inputs';
import { VerdictMark } from './Verdict';
import { leftWords, REASON_NAMES } from './words';

/** Brings a number into view, opening the group it is folded away in. */
export function showNumber(key: string) {
  const el = document.getElementById(`n-${key}`);
  const group = el?.closest('details');
  if (group) group.open = true;
  el?.scrollIntoView({ block: 'center' });
}

/**
 * Every number behind the answer. Each change is worked out here on the phone at once, with no AI
 * and no cost, and nothing is saved until they tap Save.
 */
export function ChangeNumbers({ job, n, labels, answer, dirty, saving, onChange, onLeaveOut, onSure, onSave, onReset }: { job: HouseJob; n: Numbers; labels: Labels; answer: Answer; dirty: boolean; saving: boolean; onChange: (n: Numbers) => void; onLeaveOut: (n: Numbers, gone: number) => void; onSure: (key: LabelKey) => void; onSave: () => void; onReset: () => void }) {
  const [year, setYear] = useState<CaseName>('bad');
  const { verdict, results } = answer;
  const set = (k: PlainField) => (v: number) => onChange({ ...n, [k]: v });
  const row = (k: PlainField, slide?: [number, number, number?], note?: ReactNode) => <NumberRow key={k} id={`n-${k}`} rule={FIELDS[k]} value={n[k]} from={labels[k]} onChange={set(k)} onSure={() => onSure(k)} slide={slide} note={note} />;

  const breaks = failing(n, n.price);
  const offer = results.highestOffer;
  const whole = (v: number) => Math.round(v / 5000) * 5000;
  const prices: [number, number, number] = [whole(Math.min(n.asking * 0.6, offer || Infinity)), whole(n.asking * 1.15), 1000];
  const mostRent = Math.ceil((Math.max(...job.numbers!.homes.map((h) => h.rent), 2000) * 1.5) / 500) * 500;
  const average = averageRate(job.records);
  const onRecord = job.records?.tax.state === 'found' ? job.records.tax.value.homes : null;
  const left = results.rented.expected.left;

  return (
    <Card>
      <div id="change" className="scroll-mt-2 px-4 pt-4 sm:px-5">
        <h2 className="font-semibold">Change the numbers</h2>
        <p className="mt-0.5 text-sm text-mute">The answer changes as you do. It costs nothing, and nothing is saved until you tap Save.</p>
      </div>
      {/* Stays in sight while they scroll through the numbers, so they can see what each one does. */}
      <div className="sticky top-0 z-10 mt-3 border-y border-line bg-panel px-4 py-2.5 sm:px-5" aria-live="polite">
        <div className="flex items-center gap-2.5">
          <VerdictMark kind={verdict.kind} className="size-7" />
          <div className="min-w-0 flex-1 text-sm leading-snug">
            <div className="font-semibold">{verdict.title}</div>
            <div className="text-mute">
              {!!offer && (verdict.kind === 'walk' || verdict.kind === 'cant_say') && !holdsBackOffer(verdict.kind, offer, n.asking) && <span className="block">Highest offer {usd(offer)}</span>}
              At {usd(n.price)}: <span className={cx('tabular-nums', Math.round(left) < 0 ? 'text-bad' : 'text-ink')}>{leftWords(left)}</span> a month
            </div>
          </div>
        </div>
        {dirty && (
          <div className="mt-2.5 flex gap-2">
            <Button variant="primary" size="lg" className="flex-1 sm:flex-none" loading={saving} onClick={onSave}>
              Save
            </Button>
            <Button size="lg" className="flex-1 sm:flex-none" disabled={saving} onClick={onReset}>
              Put them back
            </Button>
          </div>
        )}
      </div>

      <div className="divide-y divide-line px-4 sm:px-5">
        <NumberRow id="n-price" rule={FIELDS.price} value={n.price} onChange={set('price')} slide={prices} note={breaks.length ? `At this price it doesn’t fit ${breaks.map((r) => REASON_NAMES[r]).join(' or ')}.` : `At this price it fits all three of your rules.`}>
          <div className="mt-1 flex flex-wrap gap-2">
            {[
              { name: 'Asking', v: n.asking },
              { name: 'Highest offer', v: offer },
            ].map(
              ({ name, v }) =>
                !!v && (
                  <button key={name} type="button" aria-pressed={n.price === v} onClick={() => set('price')(v)} className={cx('min-h-11 rounded-xl border px-3 text-sm transition', n.price === v ? 'border-accent bg-accent/10' : 'border-line bg-panel2 hover:border-faint')}>
                    {name} <span className="font-medium tabular-nums">{usd(v)}</span>
                  </button>
                ),
            )}
          </div>
        </NumberRow>
        {n.homes.map((h, i) => (
          <NumberRow
            key={i}
            id={`n-rent:${i}`}
            rule={HOME_FIELDS.rent}
            name={`Rent for home ${i + 1}${h.beds === null ? '' : h.beds === 0 ? ' (studio)' : ` (${h.beds} bed)`}`}
            value={Math.round(rentReceived(h, n.utilitiesYouPayPct))}
            from={labels[`rent:${i}`]}
            slide={[0, mostRent]}
            onSure={() => onSure(`rent:${i}`)}
            // What they type is what the tenant pays them, so it no longer covers heat and electricity.
            onChange={(rent) => onChange({ ...n, homes: n.homes.map((x, j) => (j === i ? { ...x, rent, includesUtilities: false } : x)) })}
            note={h.includesUtilities && n.utilitiesYouPayPct < 100 && !labels[`rent:${i}`]?.guess ? `The government rent figure is ${usd(h.rent)} with heat and electricity. About ${usd(h.rent - rentReceived(h, n.utilitiesYouPayPct))} comes off because the tenant pays for those. A real lease may be higher or lower.` : undefined}
          >
            {n.homes.length > 2 && onRecord !== null && onRecord < n.homes.length && (
              <button type="button" onClick={() => onLeaveOut(leaveOut(n, labels, i, job.records).numbers, i)} className="min-h-11 text-sm font-medium text-accent">
                Leave this home out
              </button>
            )}
          </NumberRow>
        ))}
        {row('downPct', [0, 100])}
      </div>

      <div className="border-t border-line">
        <Group title="You: cash, target, living there">
          {row('cash', [0, whole(Math.max(job.numbers!.cash, results.cash.total) * 1.5)])}
          {row('wantMonthly', [0, 2000])}
          <div className="py-3">
            <div className="pb-2 text-sm font-medium">Which home will you live in?</div>
            <Choice label="Which home will you live in?" value={n.livingIn} onChange={(to) => onChange(moveIn(n, labels, to, average).numbers)} options={[{ value: null as number | null, label: 'None' }, ...n.homes.map((_, i) => ({ value: i as number | null, label: `${i + 1}` }))]} />
            <p className="mt-1.5 text-xs text-mute">Lenders usually ask for less down, and charge a little less, when you live there.</p>
          </div>
        </Group>
        <Group title="The mortgage">
          {row('ratePct', [2, 12])}
          {row('minDownPct')}
          {row('years')}
          {row('mortgageInsurancePct')}
        </Group>
        <Group title="Taxes and running costs">
          {row('taxes', [0, Math.max(20_000, whole(job.numbers!.taxes * 2))])}
          {(['insurance', 'floodInsurance', 'waterSewer', 'commonUtilities', 'repairs', 'managerPct'] as const).map((k) => row(k))}
          <div className="py-3" id="n-utilitiesYouPayPct">
            <div className="pb-2 text-sm font-medium">Tenants’ heat and electricity</div>
            <Choice
              label="Who pays for the tenants’ heat and electricity"
              value={n.utilitiesYouPayPct}
              onChange={set('utilitiesYouPayPct')}
              options={[
                { value: 0, label: 'They pay' },
                { value: 50, label: 'You pay heat' },
                { value: 100, label: 'You pay all' },
              ]}
            />
            {labels.utilitiesYouPayPct?.note && <p className="mt-1.5 text-xs text-mute">{labels.utilitiesYouPayPct.note}</p>}
          </div>
          {n.homes.map((h, i) => (
            <NumberRow key={i} rule={HOME_FIELDS.utilities} name={`Heat and electricity, home ${i + 1}`} value={h.utilities} from={labels[`utilities:${i}`]} onChange={(utilities) => onChange({ ...n, homes: n.homes.map((x, j) => (j === i ? { ...x, utilities } : x)) })} />
          ))}
        </Group>
        <Group title="Buying it">
          {row('asking')}
          {(['buyingCostsPct', 'repairsFirst', 'cushionMonths', 'salesCap'] as const).map((k) => row(k))}
        </Group>
        <Group title="When things go wrong">
          <div className="py-3">
            <Choice label="Which kind of year" value={year} onChange={setYear} options={CASES.map((c) => ({ value: c, label: CASE_LABELS[c] }))} />
          </div>
          {(Object.keys(CASE_FIELDS) as (keyof CaseNumbers)[]).map((k) => (
            <NumberRow key={k} rule={CASE_FIELDS[k]} value={n.cases[year][k]} from={labels[`case:${year}`]} onChange={(v) => onChange({ ...n, cases: { ...n.cases, [year]: { ...n.cases[year], [k]: v } } })} />
          ))}
        </Group>
      </div>
    </Card>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line last:border-0">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-medium sm:px-5">
        {title} <ChevronDown className="size-4 text-mute transition group-open:rotate-180" />
      </summary>
      <div className="divide-y divide-line border-t border-line px-4 sm:px-5">{children}</div>
    </details>
  );
}
