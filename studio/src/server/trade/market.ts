import { etDate, etTime } from '../duel/figures.js';
import { safeFetch } from '../research/fetch.js';
import { HttpError } from '../util.js';
import type { Bar } from './maths.js';
import type { Looked, Stock } from './types.js';

/**
 * Daily prices, from Yahoo's free service. No AI and no key. What the owner wants to put in is
 * never part of a request.
 */

/** Every address this workflow looks things up at, how it waits, and what time it is. Swapped by tests only. */
export const sources = {
  yahoo: 'https://query1.finance.yahoo.com',
  sec: 'https://www.sec.gov',
  secData: 'https://data.sec.gov',
  wikidata: 'https://query.wikidata.org/sparql',
  retryMs: 1500,
  /** The SEC asks for only a few calls a second. */
  secGapMs: 300,
  now: () => Date.now(),
};

export const found = <T>(value: T): Looked<T> => ({ state: 'found', value, at: sources.now() });
export const nothing = <T>(why: string): Looked<T> => ({ state: 'nothing', why, at: sources.now() });
export const couldnt = <T>(why: string): Looked<T> => ({ state: 'couldnt', why, at: sources.now() });

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const over = () => (clearTimeout(t), signal.removeEventListener('abort', over), done());
    const t = setTimeout(over, ms);
    signal.addEventListener('abort', over);
  });

/** One look-up, tried three times. Any failure ends as "couldn't look", never as "nothing there". */
export async function look<T>(name: string, why: string, signal: AbortSignal, fn: () => Promise<Looked<T>>): Promise<Looked<T>> {
  for (let i = 1; ; i++) {
    signal.throwIfAborted();
    try {
      return await fn();
    } catch (e) {
      signal.throwIfAborted();
      if (i === 3) {
        // Only which source it was and what went wrong.
        console.error(`[trade] ${name}:`, (e as Error).message.slice(0, 120));
        return couldnt(why);
      }
      await pause(sources.retryMs * i, signal);
    }
  }
}

/** The reply's words, or null when it says there is no such thing. */
export async function getText(url: string, signal: AbortSignal, accept = 'application/json'): Promise<string | null> {
  const res = await safeFetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), timeoutMs: 25_000, headers: { accept, 'user-agent': 'AtlasStudio/1.0' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.text();
}

const words = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
const KINDS: Record<string, Stock['kind']> = { EQUITY: 'stock', ETF: 'fund' };
const exchangeName = (v: unknown) => words(v).replace(/^Nasdaq\w*$/i, 'NASDAQ').replace(/^NYSE ?Arca$/i, 'NYSE Arca');

export interface History {
  stock: Stock;
  /** Finished trading days only, oldest first. */
  bars: Bar[];
}

const CANT_CHECK = 'This isn’t a US-listed stock or fund that can be checked.';

/** Today's price is still moving until the market closes at 4 pm Eastern, plus a little for it to be written down. */
const isFinished = (day: string, now: number) => day < etDate(now) || (day === etDate(now) && now >= etTime(day, 16, 20));

export async function history(symbol: string, signal: AbortSignal, range = '10y'): Promise<Looked<History>> {
  return look<History>('prices', 'The price service didn’t answer.', signal, async () => {
    const text = await getText(`${sources.yahoo}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&events=div%2Csplit`, signal);
    if (text === null) return nothing('No prices were found for it.');
    const r = JSON.parse(text)?.chart?.result?.[0];
    const { meta, timestamp } = r ?? {};
    if (!meta) throw new Error('unexpected reply');
    const kind = KINDS[meta.instrumentType];
    if (!kind || meta.currency !== 'USD') return nothing(CANT_CHECK);
    const close = r.indicators?.quote?.[0]?.close ?? [];
    const adj = r.indicators?.adjclose?.[0]?.adjclose ?? [];
    const now = sources.now();
    // By date, because the last day can be there twice: once as a day and once as the latest price.
    const byDay = new Map<string, Bar>();
    (Array.isArray(timestamp) ? timestamp : []).forEach((t: unknown, i: number) => {
      if (typeof t !== 'number' || !(close[i] > 0) || !(adj[i] > 0)) return;
      const date = etDate(t * 1000);
      if (isFinished(date, now)) byDay.set(date, { date, close: close[i], adj: adj[i] });
    });
    const bars = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (!bars.length) return nothing('It has no finished trading days yet.');
    const sym = words(meta.symbol) || symbol;
    return found({ stock: { symbol: sym, name: words(meta.longName) || words(meta.shortName) || sym, kind, exchange: exchangeName(meta.fullExchangeName) }, bars });
  });
}

const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,9}$/;

/** "brk.b" as Yahoo writes it. A dot there means a foreign exchange, except before a share class. */
export function tidySymbol(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase().replace(/^\$/, '').replace(/\.([A-C])$/, '-$1') : '';
  if (!SYMBOL.test(s)) throw new HttpError(400, 'Choose a stock from the list.');
  return s;
}

/** The stock and its last closing price. */
export async function quote(raw: unknown): Promise<{ stock: Stock; date: string; close: number }> {
  const h = await history(tidySymbol(raw), AbortSignal.timeout(40_000), '1mo').catch(() => couldnt<History>('It took too long.'));
  if (h.state === 'couldnt') throw new HttpError(502, 'Prices couldn’t be looked up right now, so nothing was started or spent. Try again in a few minutes.');
  if (h.state === 'nothing') throw new HttpError(404, h.why);
  const { date, close } = h.value.bars.at(-1)!;
  return { stock: h.value.stock, date, close };
}

async function yahooSearch(q: string, signal: AbortSignal): Promise<any> {
  const text = await getText(`${sources.yahoo}/v1/finance/search?${new URLSearchParams({ q, quotesCount: '8', newsCount: '8' })}`, signal);
  return text === null ? {} : JSON.parse(text);
}

/** US-listed stocks and funds that fit what they typed. */
export async function findStocks(raw: string): Promise<Stock[]> {
  const q = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!q) return [];
  // It finds nothing useful for "BRK.B", only for "BRK-B".
  const asked = /^[a-z]{1,5}\.[a-z]$/i.test(q) ? q.replace('.', '-') : q;
  const signal = AbortSignal.timeout(20_000);
  const r = await look<Stock[]>('stock search', 'It didn’t answer.', signal, async () => {
    const { quotes } = await yahooSearch(asked, signal);
    const stocks = (Array.isArray(quotes) ? quotes : []).flatMap((x: any): Stock[] => {
      const symbol = words(x?.symbol).toUpperCase();
      const kind = KINDS[x?.quoteType];
      // Foreign listings end in a dot and the exchange's letters.
      return kind && SYMBOL.test(symbol) && !symbol.includes('.') ? [{ symbol, name: words(x.longname) || words(x.shortname) || symbol, kind, exchange: exchangeName(x.exchDisp || x.exchange) }] : [];
    });
    return found(stocks);
  }).catch(() => couldnt<Stock[]>('It took too long.'));
  if (r.state !== 'found') throw new HttpError(502, 'The stock search didn’t answer. Try again in a moment.');
  return r.value;
}

export interface Headline {
  title: string;
  url: string;
  publisher: string;
  date: string | null;
}

/** Yahoo's news list. The articles can't be opened from here, so these are headlines and nothing more. */
export async function headlines(symbol: string, signal: AbortSignal): Promise<Headline[]> {
  const r = await look<Headline[]>('headlines', 'It didn’t answer.', signal, async () => {
    const { news } = await yahooSearch(symbol, signal);
    return found(
      (Array.isArray(news) ? news : []).flatMap((n: any): Headline[] =>
        words(n?.title) && /^https?:\/\//.test(n.link) ? [{ title: words(n.title), url: String(n.link), publisher: words(n.publisher) || 'Yahoo Finance', date: typeof n.providerPublishTime === 'number' ? etDate(n.providerPublishTime * 1000) : null }] : [],
      ),
    );
  });
  return r.state === 'found' ? r.value : [];
}
