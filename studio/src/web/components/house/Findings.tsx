import { useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, Copy, ExternalLink } from 'lucide-react';
import { nearbySales, usd } from '../../../server/house/maths';
import type { Fact, HouseJob, LabelKey, Looked, Numbers } from '../../../server/house/types';
import { Badge, Button, Card, cx, toast } from '../ui';
import { From } from './Inputs';
import { gapsIn, howOld, niceDate, niceDay } from './words';

const Title = ({ children, note }: { children: ReactNode; note?: ReactNode }) => (
  <>
    <h2 className="font-semibold">{children}</h2>
    {note && <p className="mt-0.5 text-sm text-mute">{note}</p>}
  </>
);
const box = 'min-w-0 p-4 [overflow-wrap:anywhere] sm:p-5';

/** What the listing and the records disagree about. */
export function Mismatches({ job }: { job: HouseJob }) {
  if (!job.mismatches.length) return null;
  return (
    <Card className={cx(box, job.mismatches.some((m) => m.serious) && 'border-warn/50')}>
      <div id="mismatches" className="scroll-mt-4">
        <Title>What doesn’t add up</Title>
      </div>
      <ul className="mt-3 space-y-3 text-sm">
        {[...job.mismatches]
          .sort((a, b) => Number(b.serious) - Number(a.serious))
          .map((m) => (
            <li key={m.text} className="flex gap-2.5">
              <AlertTriangle aria-hidden className={cx('mt-0.5 size-4 shrink-0', m.serious ? 'text-warn' : 'text-mute')} />
              <span>
                {m.serious && <b className="font-semibold">Important: </b>}
                {m.text}
              </span>
            </li>
          ))}
      </ul>
    </Card>
  );
}

export function SalesCard({ job, n }: { job: HouseJob; n: Numbers }) {
  const [all, setAll] = useState(false);
  const looked = job.records?.sales;
  if (looked?.state !== 'found') return looked?.state === 'nothing' ? <Card className={box}><Title>Nearby sales</Title><p className="mt-2 text-sm">Looked, and found no sales of two-to-four-family houses close by.</p></Card> : null;
  const view = nearbySales(looked.value, n.homes.length);
  if (!view.sales.length) return null;
  const newest = view.sales[0].date;
  const old = howOld(newest);
  const shown = all ? view.sales : view.sales.slice(0, 5);
  return (
    <Card className={box}>
      <Title>Nearby sales</Title>
      <p className="mt-1.5 text-sm">
        <b className="font-semibold">These aren’t today’s prices.</b> The public records run behind. The newest sale here was on {niceDate(newest)}
        {old && `, ${old}`}.
      </p>
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {shown.map((s) => (
          <li key={s.date + s.address + s.price} className="flex items-start justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block font-medium">{niceDate(s.date)}</span>
              <span className="block text-xs text-mute">
                {[`${s.homes} homes`, s.address, s.yearBuilt && `built ${s.yearBuilt}`].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className={cx('block font-medium tabular-nums', s.odd && 'text-mute')}>{usd(s.price)}</span>
              {!s.counted && <span className="block text-xs text-mute">{s.odd ? `${s.odd}, not counted` : s.homes !== n.homes.length ? 'Other size, not counted' : 'Not counted'}</span>}
            </span>
          </li>
        ))}
      </ul>
      {view.sales.length > shown.length && (
        <Button size="lg" variant="ghost" className="mt-1" onClick={() => setAll(true)}>
          Show all {view.sales.length}
        </Button>
      )}
      <p className="mt-3 text-sm text-mute">
        {view.words} A price far from the others may be a sale between relatives, so it is left out. <From>tax record</From>
      </p>
    </Card>
  );
}

export function RulesCard({ job }: { job: HouseJob }) {
  const r = job.rules;
  if (!r) return null;
  return (
    <Card className={box}>
      <Title>The town’s rent rules</Title>
      {r.limited === 'unknown' && <p className="mt-2 font-medium">{r.couldnt ? `Couldn’t look up ${r.town}’s rent rules` : `It isn’t clear whether ${r.town} limits rent rises`}</p>}
      <p className="mt-2 text-sm">{[r.couldnt, r.summary].filter(Boolean).join(' ')}</p>
      {r.quotes.map((q) => (
        <figure key={q.url + q.text} className="mt-3 border-l-2 border-accent pl-3 text-sm">
          <blockquote>“{q.text}”</blockquote>
          <figcaption className="text-xs text-mute">
            <a href={/^https?:/.test(q.url) ? q.url : undefined} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-accent underline underline-offset-2">
              {q.title || 'The page it came from'} <ExternalLink aria-hidden className="size-3.5 shrink-0" />
            </a>
            <span className="block">Read on {niceDay(q.readAt)}.</span>
          </figcaption>
        </figure>
      ))}
      <p className="mt-3 text-sm text-mute">This isn’t legal advice. The sums here never count on raising a rent.</p>
    </Card>
  );
}

export function AgainstCard({ job }: { job: HouseJob }) {
  const a = job.against;
  if (!a?.reasons.length) return null;
  return (
    <Card className={box}>
      <Title note={a.independent ? `${a.by} was told to argue against it. It had nothing to do with reading the listing.` : `${a.by} was told to argue against it. It also read the listing, because no other AI was free, so this isn’t a second opinion.`}>Reasons not to buy</Title>
      {!!job.numbersAt && job.numbersAt > a.at && <p className="mt-2 text-sm text-warn">Written before you changed the numbers, so some figures may differ.</p>}
      <ol className="mt-3 space-y-4">
        {a.reasons.map((r, i) => (
          <li key={r.text} className="flex gap-3">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-bad/10 text-sm font-semibold text-bad">{i + 1}</span>
            <div className="min-w-0 pt-0.5">
              <p>{r.text}</p>
              <p className="mt-1 text-xs text-mute">Based on: {r.basedOn}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function QuestionsCard({ job }: { job: HouseJob }) {
  const a = job.against;
  if (!a || (!a.questions.length && !a.inspect.length)) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(a.questions.map((q, i) => `${i + 1}. ${q}`).join('\n'));
      toast('Copied. Nothing was sent.', 'good');
    } catch {
      toast('Your browser didn’t allow copying.', 'bad');
    }
  };
  return (
    <Card className={cx(box, 'grid gap-6 md:grid-cols-2')}>
      {a.questions.length > 0 && (
        <div>
          <Title>Ask the seller</Title>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
            {a.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
          <Button size="lg" className="mt-3" icon={<Copy className="size-4" />} onClick={copy}>
            Copy the questions
          </Button>
        </div>
      )}
      {a.inspect.length > 0 && (
        <div>
          <Title>Have the inspector look at</Title>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
            {a.inspect.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Lookups that failed, and what the sums use in their place. Never says "nothing found". */
export function GapsCard({ job, n, onShow }: { job: HouseJob; n: Numbers | null; onShow: (key: LabelKey) => void }) {
  const gaps = gapsIn(job, n);
  if (!gaps.length) return null;
  return (
    <Card className={box}>
      <div id="gaps" className="scroll-mt-4">
        <Title note="These lookups didn’t work, so nobody knows what they would have said.">What couldn’t be looked up</Title>
      </div>
      <ul className="mt-2 divide-y divide-line text-sm">
        {gaps.map((g) => (
          <li key={g.what} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{g.what}</span>
              <Badge tone="warn">Couldn’t look</Badge>
            </div>
            <p className="mt-1 text-mute">
              {g.why} {g.instead}
            </p>
            {g.field && n && (
              <button type="button" onClick={() => onShow(g.field!)} className="min-h-11 font-medium text-accent">
                Put in your own number
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Fold({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <Card>
      <details className="group" open={open}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold sm:px-5">
          {title} <ChevronDown className="size-4 text-mute transition group-open:rotate-180" />
        </summary>
        <div className="px-4 pb-4 [overflow-wrap:anywhere] sm:px-5">{children}</div>
      </details>
    </Card>
  );
}

type Item = [name: string, value: ReactNode, more?: ReactNode];
const Items = ({ items }: { items: Item[] }) => (
  <dl className="divide-y divide-line text-sm">
    {items.map(([name, value, more], i) => (
      <div key={name + i} className="py-2.5 sm:flex sm:gap-4">
        <dt className="text-mute sm:w-44 sm:shrink-0">{name}</dt>
        <dd className="min-w-0">
          {value}
          {more && <span className="block text-xs text-mute">{more}</span>}
        </dd>
      </div>
    ))}
  </dl>
);

/** Everything the listing said, with its own words beside each part. */
export function ListingFold({ job }: { job: HouseJob }) {
  const f = job.facts;
  if (!f) return null;
  const from = (x: Fact<unknown> | null) => (!x ? null : x.source === 'you typed' ? 'you typed' : x.fromPicture ? 'read from your picture' : x.quote ? `“${x.quote}”` : 'listing');
  const item = <T,>(name: string, x: Fact<T> | null, show: (v: T) => ReactNode = String): Item => [name, x ? show(x.value) : 'Not said', from(x)];
  return (
    <Fold title="What the listing said">
      <Items
        items={[
          item('Address', f.address),
          item('Asking price', f.price, usd),
          ...f.units.map((u, i): Item => [
            `Home ${i + 1}`,
            [u.beds ? `${u.beds.value} bed` : 'Bedrooms not said', u.rent ? `${usd(u.rent.value)} a month${u.rentKind === 'hoped' ? ' hoped for' : ''}` : 'no rent given', u.vacant && 'empty', u.lease?.value].filter(Boolean).join(', '),
            [...new Set([from(u.beds), from(u.rent)].filter(Boolean))].join(' · '),
          ]),
          item('Heat and electricity', f.utilities, (v) => ({ tenants: 'The tenants pay', heat: 'The owner pays for heat', all: 'The owner pays for both' })[v]),
          item('Property tax', f.taxes, (v) => `${usd(v)} a year`),
          item('Built', f.yearBuilt),
          ...f.condition.map((c, i): Item => [i ? '' : 'Condition', c.value, c.quote === c.value ? 'listing' : from(c)]),
        ]}
      />
    </Fold>
  );
}

/** Each official lookup: what it said, that nothing was there, or that it couldn't look. */
export function RecordsFold({ job }: { job: HouseJob }) {
  const r = job.records;
  if (!r) return null;
  const item = <T,>(name: string, x: Looked<T>, show: (v: T) => ReactNode, more: (v: T) => ReactNode): Item =>
    x.state === 'found' ? [name, show(x.value), <>{more(x.value)} Looked up {niceDay(x.at)}.</>] : x.state === 'nothing' ? [name, x.why ?? 'Looked, and nothing was there', `Looked up ${niceDay(x.at)}.`] : [name, 'Couldn’t look', x.why];
  return (
    <Fold title="What the official records said">
      <Items
        items={[
          item('Address', r.place, (p) => p.address, () => 'From the Census Bureau.'),
          item(
            'Tax record',
            r.tax,
            (t) => [t.homes ? `${t.homes} homes` : 'Doesn’t say how many homes', t.yearBuilt && `built ${t.yearBuilt}`, t.taxes && `${usd(t.taxes)} on the latest tax bill`, t.lot && `lot ${t.lot}`].filter(Boolean).join(', '),
            (t) => <>{t.lastSale ? `Last sold on ${niceDate(t.lastSale.date)} for ${usd(t.lastSale.price)}. ` : 'No past sale price on record. '}{t.assessed ? `The town values it at ${usd(t.assessed)} for tax, which isn’t a price. ` : ''}These records run behind, so ask for the current bill. {t.address}, {t.town}.</>,
          ),
          item('Nearby sales', r.sales, (s) => `${s.length} found`, () => 'From the tax records.'),
          item('Government rent figure', r.rents, (f) => f.byBeds.slice(1).map((v, i) => `${i + 1} bed ${usd(v)}`).join(', '), (f) => `A month for ZIP ${f.zip}, with heat and electricity. A real lease may be higher or lower.`),
          item('Flood risk', r.flood, (f) => (f.highRisk ? 'High risk' : 'Not high risk'), (f) => `${f.text} Zone ${f.zone} on the government flood map.`),
          item('Mortgage rate', r.rate, (x) => `${x.pct}% on average`, (x) => `The 30-year average on ${niceDate(x.date)}, a government figure.`),
        ]}
      />
    </Fold>
  );
}
