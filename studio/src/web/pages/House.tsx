import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, HousePlus } from 'lucide-react';
import { FIELDS, holdsBackOffer, usd } from '../../server/house/maths';
import { LIMIT_USD, YOUR_FIELDS, type HouseSummary, type ListHousesResponse, type Picture, type StartHouseResponse, type YourField, type YourNumbers } from '../../server/house/types';
import { api, dollars, money, timeAgo } from '../lib/api';
import { useShared } from '../lib/store';
import { Badge, Button, cx, EmptyState, PageHeader, Select, Spinner, toast } from '../components/ui';
import { Choice, NumberBox } from '../components/house/Inputs';
import { ListingInput } from '../components/house/ListingInput';
import { compare, HOUSE_STATUS, VERDICT_TONE } from '../components/house/words';

const LIMITS = [0.25, 0.5, 1, 2, 5];
const STEPS = [
  'It reads the listing. If something it needs is missing, it asks you once.',
  'It looks up the tax record, nearby sales, rents, flood risk and today’s mortgage rate.',
  'It reads what the town says about raising rents.',
  'It works out the monthly money, the worst case and the highest price that still works.',
  'An AI from another company argues against buying it.',
  'You get a yes or a no, the highest price to offer, and the spreadsheet.',
];

export default function House() {
  const nav = useNavigate();
  const { settings } = useShared();
  const [houses, setHouses] = useState<HouseSummary[] | null>(null);
  const [you, setYou] = useState<YourNumbers | null>(null);
  const [failed, setFailed] = useState(false);
  const [listing, setListing] = useState('');
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [limit, setLimit] = useState<number>(LIMIT_USD.default);
  const [busy, setBusy] = useState(false);
  const off = settings && !settings.workflows?.enabled;

  const load = useCallback(() => {
    setFailed(false);
    api
      .get<ListHousesResponse>('/house')
      .then((r) => {
        setHouses(r.houses);
        // Never over what they have typed since.
        setYou((cur) => cur ?? r.you);
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    load();
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  const start = async () => {
    if (!you) return;
    setBusy(true);
    try {
      const r = await api.post<StartHouseResponse>('/house', { listing: listing.trim(), pictures, you, limitUsd: limit });
      nav(`/house/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };

  const retry = (
    <div className="flex flex-wrap items-center gap-3 text-sm text-mute">
      Your houses couldn’t be loaded.
      <Button size="lg" onClick={load}>
        Try again
      </Button>
    </div>
  );
  // Anything under way or already answered comes before the form.
  const first = !!houses?.length;
  const saved = (
    <section className={first ? 'mb-8' : 'mt-8'}>
      <h2 className="mb-2 font-semibold">{houses && houses.length > 1 ? 'Your houses, side by side' : 'Your houses'}</h2>
      {failed && !houses ? retry : !houses ? <Spinner /> : !houses.length ? <p className="text-sm text-mute">Houses you check will be compared here.</p> : (
        <>
          <Compare houses={houses} />
          <p className="mt-2 text-xs text-mute">The highest offer and what is left each month are estimates, with every home rented.</p>
        </>
      )}
    </section>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Buy a house or walk away" subtitle="Paste a listing for a two-to-four-family. Get a yes or no, and the highest price to offer." icon={<HousePlus className="size-5" />} />

      {first && !off && (
        <Button size="lg" className="mb-6 w-full sm:w-auto" icon={<HousePlus className="size-4" />} onClick={() => document.getElementById('check')?.scrollIntoView({ block: 'start' })}>
          Check another house
        </Button>
      )}
      {first && saved}

      {off ? (
        <EmptyState title="Switched off" action={<Link to="/settings" className="tap font-medium text-accent">Open Settings</Link>}>
          Workflows are switched off in Settings. Turn them on to check a new house.
        </EmptyState>
      ) : (
        <form
          id="check"
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
          className="scroll-mt-4 rounded-2xl border border-line bg-panel p-4 shadow-[0_20px_60px_-30px_var(--c-accent)]"
        >
          <ListingInput label={first ? 'Check another house' : 'The listing'} text={listing} onText={setListing} pictures={pictures} onPictures={setPictures} />
          {you && <You you={you} onChange={setYou} />}
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-sm">
              Stop spending at
              <Select className="h-11" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {LIMITS.map((n) => (
                  <option key={n} value={n}>
                    {dollars(n)}
                  </option>
                ))}
              </Select>
            </label>
            <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!you || (!listing.trim() && !pictures.length)} className="w-full sm:w-auto">
              Buy or walk away?
            </Button>
          </div>
          <p className="mt-3 text-xs text-mute">The address goes to government websites, and the listing goes to the AI companies. Nothing is sent to the seller or an agent.</p>
        </form>
      )}

      <ol className="mt-6 grid gap-2 sm:grid-cols-2">
        {STEPS.map((s, i) => (
          <li key={s} className="flex gap-3 text-sm text-mute">
            <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line text-xs font-medium text-ink">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-mute">You can close the page while it works. Every finished step is saved.</p>

      {!first && saved}
    </div>
  );
}

/** Their side of the sums, filled in from last time. */
function You({ you, onChange }: { you: YourNumbers; onChange: (y: YourNumbers) => void }) {
  const examples = you.examples ?? [];
  const field = (key: YourField, name: string) => (
    <label className="block min-w-0 text-sm">
      <span className="block pb-1.5">
        {name}
        {examples.includes(key) && <span className="text-mute"> (example)</span>}
      </span>
      <NumberBox value={you[key]} rule={FIELDS[key]} onChange={(v) => v !== null && onChange({ ...you, [key]: v, examples: examples.filter((k) => k !== key) })} />
    </label>
  );
  return (
    <fieldset className="mt-5 min-w-0 border-t border-line pt-4">
      <legend className="float-left mb-3 w-full text-sm font-medium">
        Your numbers <span className="font-normal text-mute">(kept for next time)</span>
      </legend>
      {examples.length > 0 && (
        <p className="clear-both mb-3 text-sm">
          <b className="font-semibold">{examples.length === YOUR_FIELDS.length ? 'These amounts are examples.' : 'The ones marked are still examples.'}</b> Put in your own, because they can decide the answer.
        </p>
      )}
      <div className="clear-both grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <div className="pb-1.5 text-sm">Will you live in one of the homes?</div>
          <Choice
            label="Will you live in one of the homes?"
            value={you.living}
            onChange={(living) => onChange({ ...you, living })}
            options={[
              { value: false, label: 'No, rent them all' },
              { value: true, label: 'Yes, live in one' },
            ]}
          />
        </div>
        {field('cash', 'Cash you can put in')}
        {field('downPct', 'Down payment')}
        {field('wantMonthly', 'Least left over a month')}
      </div>
    </fieldset>
  );
}

/** Each house on the same three columns, so they can be compared by running an eye down the page. */
function Compare({ houses }: { houses: HouseSummary[] }) {
  return (
    <ul className="space-y-2">
      {compare(houses).map((h) => {
        const a = h.answer;
        return (
          <li key={h.id}>
            <Link to={`/house/${h.id}`} className="block rounded-xl border border-line bg-panel px-4 py-3 transition hover:border-faint">
              <span className="flex items-start gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium [overflow-wrap:anywhere]">{h.name ?? 'New listing'}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mute">
                    {a && <Badge tone={VERDICT_TONE[a.kind]}>{a.title}</Badge>}
                    {(h.status !== 'ready' || !a) && <Badge tone={HOUSE_STATUS[h.status].tone}>{HOUSE_STATUS[h.status].label}</Badge>}
                    {timeAgo(h.updatedAt)} · {money(h.spentUsd)} (estimate)
                  </span>
                </span>
                <ArrowRight className="mt-1 size-4 shrink-0 text-mute" />
              </span>
              {a ? (
                <span className="mt-3 grid grid-cols-3 gap-3 border-t border-line pt-3 text-xs text-mute">
                  <Figure name="Asking" value={usd(a.asking)} />
                  <Figure name="Highest offer" value={holdsBackOffer(a.kind, a.highestOffer, a.asking) ? 'Not yet' : a.highestOffer === null ? 'No limit found' : a.highestOffer ? usd(a.highestOffer) : 'None works'} strong={a.kind !== 'cant_say'} />
                  <Figure name="Left each month" value={usd(a.monthly)} bad={a.monthly < 0} more={a.monthlyLiving === null ? undefined : `${usd(a.monthlyLiving)} living there`} />
                  {a.kind === 'cant_say' && <span className="col-span-3 text-sm">Only true if the numbers behind it are right.</span>}
                </span>
              ) : (
                <span className="mt-2 block text-sm text-mute">{h.message}</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Figure({ name, value, more, strong, bad }: { name: string; value: string; more?: string; strong?: boolean; bad?: boolean }) {
  return (
    <span className="min-w-0">
      <span className="block">{name}</span>
      <span className={cx('mt-0.5 block text-sm tabular-nums sm:text-base', strong ? 'font-semibold' : 'font-medium', bad ? 'text-bad' : 'text-ink')}>{value}</span>
      {more && <span className="block tabular-nums">{more}</span>}
    </span>
  );
}
