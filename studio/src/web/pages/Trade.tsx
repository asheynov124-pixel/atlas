import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Skull } from 'lucide-react';
import { niceDate, usd } from '../../server/house/maths';
import type { ListTradesResponse, TradeEvent, TradeResponse, TradeSummary } from '../../server/trade/types';
import { api, timeAgo } from '../lib/api';
import { useShared } from '../lib/store';
import { useRun } from '../lib/useRun';
import { Badge, Button, EmptyState, PageHeader, Spinner } from '../components/ui';
import { AnswerMark } from '../components/trade/Answer';
import { TradeForm } from '../components/trade/Form';
import { ScorecardCard } from '../components/trade/Score';
import { ANSWER_WORD, draftFrom, inOrder, rightWords, sinceWords, TRADE_STATUS, type Draft } from '../components/trade/words';

const SHOWN = 6;
const STEPS = [
  'It looks up the stock’s past prices and the company’s own papers.',
  'It splits your reasons into claims and checks each one: true, false or can’t tell.',
  'It works out what you could lose from how far this stock has really fallen before.',
  'Two rival AIs each argue that it loses money.',
  'Another AI throws out any point with nothing behind it.',
  'You get one answer: killed, survived or can’t tell. Later it shows what the stock really did.',
];

export default function Trade() {
  const again = useSearchParams()[0].get('again');
  const { settings } = useShared();
  const [data, setData] = useState<ListTradesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const off = settings && !settings.workflows?.enabled;

  const load = useCallback(() => {
    setFailed(false);
    api.get<ListTradesResponse>('/trade').then(setData, () => setFailed(true));
  }, []);
  useEffect(() => {
    load();
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);

  const due = data?.trades.filter((t) => t.due) ?? [];
  const rest = inOrder(data?.trades.filter((t) => !t.due) ?? []);
  const shown = all ? rest : rest.slice(0, SHOWN);
  // Anything under way or already answered comes before the form, unless they came here to fill it in.
  const first = !!data?.trades.length && !again;
  const saved = (
    <div className={first ? 'mb-8 space-y-6' : 'mt-8 space-y-6'}>
      {due.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Time to look again</h2>
          <List trades={due} load={load} />
        </section>
      )}
      {(rest.length > 0 || !due.length) && (
        <section>
          <h2 className="mb-2 font-semibold">Your trades</h2>
          {failed && !data ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-mute">
              Your trades couldn’t be loaded.
              <Button size="lg" onClick={load}>
                Try again
              </Button>
            </div>
          ) : !data ? (
            <Spinner />
          ) : !rest.length ? (
            <p className="text-sm text-mute">Trades you check are kept here, with what the stock did afterwards.</p>
          ) : (
            <>
              <List trades={shown} load={load} />
              {rest.length > shown.length && (
                <Button size="lg" variant="ghost" className="mt-1" onClick={() => setAll(true)}>
                  Show all {rest.length}
                </Button>
              )}
            </>
          )}
        </section>
      )}
      {data && <ScorecardCard card={data.card} />}
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Kill my trade" subtitle="It tries to talk you out of buying a stock before any money goes in." icon={<Skull className="size-5" />} />

      {first && !off && (
        <Button size="lg" className="mb-6 w-full sm:w-auto" icon={<Skull className="size-4" />} onClick={() => document.getElementById('check')?.scrollIntoView({ block: 'start' })}>
          Check another trade
        </Button>
      )}
      {first && saved}

      {off ? (
        <EmptyState title="Switched off" action={<Link to="/settings" className="inline-flex min-h-11 items-center font-medium text-accent">Open Settings</Link>}>
          Workflows are switched off in Settings. Turn them on to check a new trade.
        </EmptyState>
      ) : again ? (
        <Again key={again} id={again} />
      ) : (
        <TradeForm key="new" />
      )}

      <ol className="mt-6 grid gap-2 sm:grid-cols-2">
        {STEPS.map((s, i) => (
          <li key={s} className="flex gap-3 text-sm text-mute">
            <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line text-xs font-medium text-ink">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-mute">You can close the page while it works. Every finished step is saved. It’s a check on your thinking, not financial advice.</p>

      {!first && saved}
    </div>
  );
}

/** The form, filled in from an earlier check of the same stock. */
function Again({ id }: { id: string }) {
  const [got, setGot] = useState<{ draft: Draft; from: string } | null>(null);
  const [trouble, setTrouble] = useState('');
  const load = useCallback(() => {
    setTrouble('');
    api.get<TradeResponse>(`/trade/${encodeURIComponent(id)}`).then(
      ({ trade }) => setGot({ draft: draftFrom(trade), from: new Date(trade.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) }),
      (e) => setTrouble((e as Error).message),
    );
  }, [id]);
  useEffect(load, [load]);
  const fresh = (
    <Link to="/trade" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">
      Check a different stock
    </Link>
  );
  if (trouble)
    return (
      <EmptyState title="The earlier check couldn’t be opened" action={<div className="flex flex-wrap items-center justify-center gap-4"><Button size="lg" onClick={load}>Try again</Button>{fresh}</div>}>
        {trouble}
      </EmptyState>
    );
  if (!got) return <Spinner />;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
        <p className="text-sm">Filled in from your check on {got.from}. Change anything that is different now.</p>
        {fresh}
      </div>
      <TradeForm again={{ id, draft: got.draft }} />
    </>
  );
}

/** What a working trade is doing right now, and `onEnd` when it comes to rest. */
function Doing({ trade, onEnd }: { trade: TradeSummary; onEnd: () => void }) {
  const run = useRun(trade.runId);
  const over = run.status !== 'idle' && run.status !== 'running';
  useEffect(() => {
    if (over) onEnd();
  }, [over, onEnd]);
  const last = run.events.findLast((e) => e.type === 'job') as Extract<TradeEvent, { type: 'job' }> | undefined;
  return last?.message ?? trade.message;
}

function List({ trades, load }: { trades: TradeSummary[]; load: () => void }) {
  // A browser only keeps a few connections open, and the page needs some for itself.
  const live = trades.filter((t) => t.status === 'working').slice(0, 3);
  return (
    <ul className="space-y-2">
      {trades.map((t) => {
        const a = t.status === 'ready' ? t.answer : null;
        return (
          <li key={t.id} className="overflow-hidden rounded-xl border border-line bg-panel transition hover:border-faint">
            <Link to={`/trade/${t.id}`} className="block px-4 py-3">
              <span className="flex items-start gap-3">
                {a && <AnswerMark kind={a.kind} className="mt-0.5 size-9 text-xl" />}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block font-medium">
                    {a && `${ANSWER_WORD[a.kind]}: `}
                    {t.stock.name}
                  </span>
                  <span className="mt-0.5 block text-sm text-mute">
                    {t.stock.symbol} · {usd(t.amount)} · out by {niceDate(t.exit.date)}
                  </span>
                </span>
                <ArrowRight aria-hidden className="mt-1 size-4 shrink-0 text-mute" />
              </span>
              {a ? (
                <span className="mt-2.5 block border-t border-line pt-2.5 text-sm">
                  {sinceWords(t)}
                  {t.score?.end && t.score.end.right !== null && <b className="mt-0.5 block font-semibold">{rightWords(a.kind, t.score.end.right)}</b>}
                </span>
              ) : (
                <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-mute">
                  <Badge tone={TRADE_STATUS[t.status].tone}>{TRADE_STATUS[t.status].label}</Badge>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{live.includes(t) ? <Doing trade={t} onEnd={load} /> : t.message}</span>
                </span>
              )}
              <span className="mt-1.5 block text-xs text-mute">{a ? 'Checked' : 'Started'} {timeAgo(t.createdAt)}</span>
            </Link>
            {t.due && (
              <Link to={`/trade?again=${t.id}`} className="flex min-h-11 items-center gap-2 border-t border-line px-4 text-sm font-medium text-accent">
                Check it again
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
