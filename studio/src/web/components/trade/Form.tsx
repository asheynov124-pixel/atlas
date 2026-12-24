import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { niceDate } from '../../../server/house/maths';
import { AMOUNT, HOLD_DAYS, LIMIT_USD, REASON_CHARS, type FindResponse, type QuoteResponse, type StartTradeRequest, type StartTradeResponse, type Stock } from '../../../server/trade/types';
import { api, ApiError, dollars } from '../../lib/api';
import { NumberBox } from '../house/Inputs';
import { Button, cx, Input, Select, Spinner, Textarea, toast } from '../ui';
import { apart, checkDraft, daysOn, exitDay, HOLDS, price, type Draft } from './words';

const LIMITS = [1, 2, 3, 5, 10];
const EMPTY: Draft = { stock: null, amount: null, reason: '', hold: null, date: '', stop: null, target: null, limitUsd: LIMIT_USD.default };

/** What they have typed, kept until this tab is closed so that leaving the page or a reload doesn't lose it. */
const draftKey = (againOf?: string) => `trade-draft${againOf ? `-${againOf}` : ''}`;
function keptDraft(againOf?: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey(againOf)) ?? 'null') as Draft | null;
  } catch {
    return null;
  }
}
function keepDraft(draft: Draft | null, againOf?: string) {
  try {
    if (draft) sessionStorage.setItem(draftKey(againOf), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(againOf));
  } catch {
    /* Private browsing can refuse, and then it is only kept while the page is open. */
  }
}

/** The trade they are thinking about. `again` is an earlier check to start from, on the same stock. */
export function TradeForm({ again }: { again?: { id: string; draft: Draft } }) {
  const nav = useNavigate();
  const [d, setDraft] = useState<Draft>(() => ({ ...EMPTY, ...(keptDraft(again?.id) ?? again?.draft) }));
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<Draft>) => setDraft((cur) => ({ ...cur, ...part }));
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current) keepDraft(d, again?.id);
  }, [d, again?.id]);
  const { quote, trouble, unknown, retry } = useQuote(d.stock?.symbol);
  const close = quote?.close ?? null;
  const { needs, ...wrong } = checkDraft(d, close);
  const day = exitDay(d);

  const start = async () => {
    setBusy(true);
    try {
      const body: StartTradeRequest = { symbol: d.stock!.symbol, amount: d.amount!, reason: d.reason.trim(), exit: { date: day, stop: d.stop, target: d.target }, limitUsd: d.limitUsd, againOf: again?.id };
      const r = await api.post<StartTradeResponse>('/trade', body);
      sent.current = true;
      keepDraft(null, again?.id);
      nav(`/trade/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };

  return (
    <form
      id="check"
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
      className="scroll-mt-4 space-y-5 rounded-2xl border border-line bg-panel p-4 shadow-[0_20px_60px_-30px_var(--c-accent)] sm:p-5"
    >
      {d.stock ? (
        <div>
          <Name>The stock</Name>
          <div className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-panel2 py-2 pl-4 pr-2">
            <span className="min-w-0 flex-1 py-1 [overflow-wrap:anywhere]">
              <span className="block font-medium">{d.stock.name}</span>
              <span className="block text-sm text-mute">
                {d.stock.symbol} · {d.stock.exchange}
                {d.stock.kind === 'fund' && ' · a fund'}
              </span>
            </span>
            {/* A second look is at the same stock. */}
            {!again && (
              <Button type="button" size="lg" variant="ghost" className="px-3" onClick={() => set({ stock: null, stop: null, target: null })}>
                Change
              </Button>
            )}
          </div>
          <p className="mt-1.5 text-sm text-mute" role="status">
            {quote ? (
              <>
                Last closed at <span className="font-medium text-ink">{price(quote.close)}</span> on {niceDate(quote.date)}.
              </>
            ) : (
              trouble || 'Looking up its last price…'
            )}
          </p>
          {trouble && !unknown && (
            <Button type="button" size="lg" className="mt-1" onClick={retry}>
              Try again
            </Button>
          )}
        </div>
      ) : (
        <StockBox onPick={(stock) => set({ stock })} />
      )}

      <label className="block">
        <Name>How much you’d put in</Name>
        <NumberBox className="sm:w-60" value={d.amount} rule={{ ...AMOUNT, unit: '$' }} onChange={(amount) => set({ amount })} />
      </label>

      <label className="block">
        <Name>Why you like it</Name>
        <Textarea className="min-h-36 text-base leading-relaxed" rows={5} maxLength={REASON_CHARS.max} value={d.reason} onChange={(e) => set({ reason: e.target.value })} aria-describedby="reason-hint" />
        <span id="reason-hint" className="mt-1 block text-sm text-mute">
          {d.reason.length >= REASON_CHARS.max ? `That is the most it can take (${REASON_CHARS.max.toLocaleString('en-US')} letters).` : 'Give real reasons that can be checked, like “sales grew 30% last year”.'}
        </span>
      </label>

      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-sm font-medium">When you’d get out</legend>
        <div className="flex flex-wrap gap-2">
          {HOLDS.map((h) => (
            <button key={h.value} type="button" aria-pressed={d.hold === h.value} onClick={() => set({ hold: h.value })} className={cx('min-h-11 grow rounded-lg border px-3.5 text-sm font-medium transition sm:grow-0', d.hold === h.value ? 'border-accent bg-accent/10 text-ink' : 'border-line bg-panel2 text-mute hover:text-ink')}>
              {h.label}
            </button>
          ))}
        </div>
        {d.hold === 'date' && <Input type="date" aria-label="The last day" className="mt-2 h-11 text-base sm:w-60" min={daysOn(HOLD_DAYS.min)} max={daysOn(HOLD_DAYS.max)} value={d.date} onChange={(e) => set({ date: e.target.value })} />}
        {wrong.day ? <Wrong>{wrong.day}</Wrong> : day && <p className="mt-1.5 text-sm text-mute">Out by {niceDate(day)} at the latest.</p>}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <PriceBox name="Sell if it falls to" value={d.stop} close={close} wrong={wrong.stop} onChange={(stop) => set({ stop })} />
          <PriceBox name="Sell if it reaches" value={d.target} close={close} wrong={wrong.target} onChange={(target) => set({ target })} />
        </div>
      </fieldset>

      <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-center gap-2 text-sm">
          Stop spending at
          <Select className="h-11" value={d.limitUsd} onChange={(e) => set({ limitUsd: Number(e.target.value) })}>
            {[...new Set([...LIMITS, d.limitUsd])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                {dollars(n)}
              </option>
            ))}
          </Select>
        </label>
        <Button type="submit" variant="primary" size="lg" loading={busy} disabled={needs.length > 0 || unknown || !!(wrong.day || wrong.stop || wrong.target)} className="w-full sm:w-auto">
          Try to kill it
        </Button>
      </div>
      <p className="text-xs text-mute">
        {needs.length > 0 && <span className="mb-1 block text-ink">Still needed: {needs.join(', ')}.</span>}
        Your reasons go to the AI companies, so leave out how much you’d put in. The amount box is never sent. This never places a trade.
      </p>
    </form>
  );
}

const Name = ({ children }: { children: ReactNode }) => <span className="mb-1.5 block text-sm font-medium">{children}</span>;
const Wrong = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-1.5 text-sm text-bad">
    {children}
  </p>
);

/** An optional share price, with how far that is from the last close. */
function PriceBox({ name, value, close, wrong, onChange }: { name: string; value: number | null; close: number | null; wrong: string; onChange: (v: number | null) => void }) {
  return (
    <div className="min-w-0">
      <label className="block">
        <span className="mb-1.5 block text-sm">
          {name} <span className="text-mute">(optional)</span>
        </span>
        <NumberBox value={value} rule={{ min: 0.01, max: 10_000_000, unit: '$' }} cents invalid={!!wrong} onChange={onChange} />
      </label>
      {wrong ? <Wrong>{wrong}</Wrong> : <p className="mt-1.5 text-sm text-mute">{value !== null && close !== null ? `${apart(value, close)} the last close.` : 'A price for one share.'}</p>}
    </div>
  );
}

/** The last closing price of the stock they picked. */
function useQuote(symbol?: string) {
  const [got, setGot] = useState<{ symbol: string; quote?: QuoteResponse; trouble?: string; unknown?: boolean } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!symbol) return;
    let old = false;
    setGot(null);
    api.get<QuoteResponse>(`/trade/quote/${encodeURIComponent(symbol)}`).then(
      (quote) => !old && setGot({ symbol, quote }),
      (e) => !old && setGot({ symbol, unknown: e instanceof ApiError && e.status === 404, trouble: (e as Error).message }),
    );
    return () => {
      old = true;
    };
  }, [symbol, tries]);
  const now = got?.symbol === symbol ? got : null;
  return { quote: now?.quote, trouble: now?.trouble, unknown: !!now?.unknown, retry: () => setTries((n) => n + 1) };
}

/** Type a name or ticker, wait a moment, and pick from what matches. */
function StockBox({ onPick }: { onPick: (s: Stock) => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [got, setGot] = useState<{ q: string; stocks: Stock[]; trouble?: string } | null>(null);
  const [at, setAt] = useState(0);
  const q = text.trim();
  useEffect(() => {
    if (!q) return setGot(null);
    let old = false;
    const show = (stocks: Stock[], trouble?: string) => {
      if (old) return;
      setGot({ q, stocks, trouble });
      setAt(0);
    };
    const t = window.setTimeout(() => api.get<FindResponse>(`/trade/find?q=${encodeURIComponent(q)}`).then((r) => show(r.stocks), (e) => show([], (e as Error).message)), 300);
    return () => {
      old = true;
      window.clearTimeout(t);
    };
  }, [q]);
  const stocks = q ? (got?.stocks ?? []) : [];
  const waiting = !!q && got?.q !== q;
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!stocks.length) return;
      e.preventDefault();
      setAt((at + (e.key === 'ArrowDown' ? 1 : stocks.length - 1)) % stocks.length);
    } else if (e.key === 'Enter') {
      // Never sends the form from here, and never picks from an older search.
      e.preventDefault();
      if (!waiting && stocks[at]) onPick(stocks[at]);
    } else if (e.key === 'Escape') setText('');
  };
  return (
    <div>
      <label className="block">
        <Name>The stock</Name>
        <span className="relative block">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mute" />
          <Input
            className="h-11 pl-9 pr-9 text-base"
            role="combobox"
            aria-expanded={stocks.length > 0}
            aria-controls={`${id}-list`}
            aria-activedescendant={stocks.length ? `${id}-${at}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={60}
            placeholder="A name or ticker, like AAPL"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={key}
          />
          {waiting && <Spinner className="absolute right-3 top-1/2 -mt-2" />}
        </span>
      </label>
      <ul id={`${id}-list`} role="listbox" aria-label="Matching stocks" className={cx(stocks.length > 0 && 'mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line')}>
        {stocks.map((s, i) => (
          <li key={s.symbol} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={() => onPick(s)} className={cx('flex min-h-12 cursor-pointer items-center gap-3 px-3.5 py-2 text-sm hover:bg-panel2', i === at && 'bg-panel2')}>
            <span className="w-14 shrink-0 font-semibold">{s.symbol}</span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{s.name}</span>
            <span className="shrink-0 text-xs text-mute">{s.kind === 'fund' ? 'Fund' : s.exchange}</span>
          </li>
        ))}
      </ul>
      <p role="status" className={cx('text-sm text-mute', !waiting && got && !stocks.length && 'mt-1.5')}>
        {!waiting && got && !stocks.length && (got.trouble ?? `No US stock or fund matches “${got.q}”. Try the full company name.`)}
      </p>
    </div>
  );
}
