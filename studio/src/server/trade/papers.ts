import { niceDate } from '../house/maths.js';
import { etDate } from '../duel/figures.js';
import { fetchPage } from '../research/fetch.js';
import { found, getText, look, nothing, sources } from './market.js';
import { addDays, bigUsd, daysBetween, pct } from './maths.js';
import type { Flag, Looked, Papers, Source, Stock } from './types.js';

/**
 * The company's own papers at the SEC: what it had to announce, its last yearly and quarterly
 * reports, and the figures in them. Free, no key and no AI. Asked for one after another, with a
 * short wait, as the SEC wants.
 */

/** Something that was read, before it has a number. */
export type Paper = Omit<Source, 'id'> & { text: string };

/** Older than this and it says nothing about the company now. */
const STALE_DAYS = 550;
const FLAG_DAYS = 365;
/** How much later than last year results can come and still be the ones that are due. */
const LATE_DAYS = 21;

let last: Promise<unknown> = Promise.resolve();
/** One call at a time, whoever is asking. */
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const mine = last.then(fn);
  last = mine.catch(() => {}).then(() => new Promise((r) => setTimeout(r, sources.secGapMs)));
  return mine;
}
const getSec = (url: string, signal: AbortSignal, accept?: string) => inTurn(() => getText(url, signal, accept));

// ——— which company ———

const sameTicker = (a: unknown, b: string) => typeof a === 'string' && a.toUpperCase().replace(/[^A-Z0-9]/g, '') === b.replace(/[^A-Z0-9]/g, '');

async function cikFromSec(symbol: string, signal: AbortSignal): Promise<string | null> {
  const text = await getSec(`${sources.sec}/cgi-bin/browse-edgar?${new URLSearchParams({ action: 'getcompany', CIK: symbol, type: '10-K', count: '10', output: 'atom' })}`, signal, 'application/atom+xml');
  return text?.match(/<cik>\s*(\d{1,10})\s*<\/cik>/i)?.[1] ?? null;
}

async function cikFromWikidata(symbol: string, signal: AbortSignal): Promise<string | null> {
  const query = `SELECT ?cik WHERE { ?c p:P414 ?s . ?s pq:P249 "${symbol.replace(/[^A-Z0-9.-]/g, '')}" . ?c wdt:P5531 ?cik } LIMIT 1`;
  const text = await getText(`${sources.wikidata}?${new URLSearchParams({ query, format: 'json' })}`, signal);
  return text === null ? null : (String(JSON.parse(text).results?.bindings?.[0]?.cik?.value ?? '').match(/^\d{1,10}$/)?.[0] ?? null);
}

interface Filing {
  form: string;
  date: string;
  items: string[];
  url: string;
}
interface Company {
  cik: string;
  name: string;
  /** A bank or insurer: money moving in and out is its trade, so "cash made by the business" says nothing. */
  bank: boolean;
  /** Newest first. */
  filings: Filing[];
}

const DAY = /^\d{4}-\d\d-\d\d$/;

async function company(cik: string, symbol: string, signal: AbortSignal): Promise<Company | null> {
  const text = await getSec(`${sources.secData}/submissions/CIK${cik.padStart(10, '0')}.json`, signal);
  if (text === null) return null;
  const j = JSON.parse(text);
  // The number has to lead back to the same ticker, or this could be another company's papers.
  if (!Array.isArray(j.tickers) || !j.tickers.some((t: unknown) => sameTicker(t, symbol))) return null;
  const r = j.filings?.recent;
  if (!Array.isArray(r?.form)) throw new Error('unexpected reply');
  const folder = `${sources.sec}/Archives/edgar/data/${Number(cik)}`;
  const filings = r.form.flatMap((form: unknown, i: number): Filing[] => {
    const [date, accn, doc] = [r.filingDate?.[i], r.accessionNumber?.[i], r.primaryDocument?.[i]];
    if (typeof form !== 'string' || !DAY.test(date) || !/^[\d-]+$/.test(accn)) return [];
    return [{ form, date, items: String(r.items?.[i] ?? '').split(',').map((s) => s.trim()), url: `${folder}/${accn.replaceAll('-', '')}/${typeof doc === 'string' ? encodeURI(doc) : ''}` }];
  });
  return { cik, name: String(j.name ?? symbol).slice(0, 120), bank: /^6[0-4]/.test(String(j.sic)), filings: filings.sort((a: Filing, b: Filing) => b.date.localeCompare(a.date)) };
}

/** The SEC's own ticker search, then Wikidata's list, each checked against the company's papers. */
async function findCompany(symbol: string, signal: AbortSignal): Promise<Looked<Company>> {
  const why = 'The SEC’s papers couldn’t be looked up.';
  let missed: Looked<Company> | null = null;
  for (const [name, find] of [['sec', cikFromSec], ['wikidata', cikFromWikidata]] as const) {
    const r = await look<Company>(name, why, signal, async () => {
      const cik = await find(symbol, signal);
      const c = cik && (await company(cik, symbol, signal));
      return c ? found(c) : nothing('No papers at the SEC could be matched to it for certain.');
    });
    if (r.state === 'found') return r;
    // One place not answering and the other not knowing it isn't "no papers".
    if (r.state === 'couldnt' || !missed) missed = r;
  }
  return missed!;
}

// ——— what it had to announce ———

/** The SEC's own codes for what an 8-K announces. */
const ITEMS: Record<string, Pick<Flag, 'text' | 'serious'>> = {
  '1.03': { text: 'It said it is in bankruptcy.', serious: true },
  '2.04': { text: 'It said something happened that can make it pay back a debt early.', serious: true },
  '2.06': { text: 'It said something it owns is worth much less than its accounts showed.', serious: true },
  '3.01': { text: 'It was told it may lose its place on its stock exchange, or it is moving.', serious: true },
  '4.01': { text: 'It changed the firm that checks its accounts.', serious: false },
  '4.02': { text: 'It said its past accounts can’t be relied on.', serious: true },
  '5.02': { text: 'Someone senior left or joined.', serious: false },
};
const LATE = { text: 'It was late with its accounts.', serious: true };
const SELLING = { text: 'It filed papers that let it sell new shares or debt. New shares make each old one a smaller slice.', serious: false };
const FORMS: Record<string, Pick<Flag, 'text' | 'serious'>> = { 'NT 10-K': LATE, 'NT 10-Q': LATE, '424B5': SELLING, 'S-3': SELLING, 'S-3ASR': SELLING };

/** The newest of each kind from the last year, read from the papers' type codes. */
export function flagsOf(filings: Filing[], today: string): Flag[] {
  const flags = new Map<string, Flag>();
  for (const f of filings) {
    if (f.date < addDays(today, -FLAG_DAYS)) continue;
    for (const k of f.form === '8-K' ? f.items.map((i) => ITEMS[i]) : [FORMS[f.form]]) if (k && !flags.has(k.text)) flags.set(k.text, { date: f.date, url: f.url, ...k });
  }
  return [...flags.values()];
}

/** Estimate: a year after it reported last year. The results announcement (8-K item 2.02) comes before the full report. */
export function nextReportOf(filings: Filing[], today: string): string | null {
  const announced = filings.filter((f) => f.form === '8-K' && f.items.includes('2.02')).map((f) => f.date);
  const past = announced.length ? announced : filings.filter((f) => f.form === '10-K' || f.form === '10-Q').map((f) => f.date);
  const latest = past.sort().at(-1);
  if (!latest) return null;
  // 364 days keeps the same day of the week. Reports are about 90 days apart, so one due within 45 days of the last is that same one.
  const next = past.map((d) => addDays(d, 364)).find((d) => d > addDays(today, -LATE_DAYS) && d > addDays(latest, 45));
  // Past that day with nothing announced since: it is due any day.
  return next ? (next > today ? next : addDays(today, 1)) : null;
}

// ——— the figures in its accounts ———

interface Row {
  start?: string;
  end: string;
  val: number;
  accn: string;
  form: string;
  filed: string;
}
const length = (r: Row) => (r.start ? daysBetween(r.start, r.end) + 1 : 0);

interface Figure {
  name: string;
  unit: 'USD' | 'shares';
  /** Companies use different labels for the same thing, and change them. On the same date the first one wins, so a total comes before a part of it. */
  tags: string[];
}
const CASH_MADE = 'Cash made by the business';
const FIGURES: Figure[] = [
  { name: 'Revenue', unit: 'USD', tags: ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'RevenuesNetOfInterestExpense', 'SalesRevenueNet'] },
  { name: 'Profit', unit: 'USD', tags: ['NetIncomeLoss', 'ProfitLoss'] },
  { name: CASH_MADE, unit: 'USD', tags: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'] },
  { name: 'Cash in the bank', unit: 'USD', tags: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'] },
  { name: 'Long-term debt', unit: 'USD', tags: ['LongTermDebt', 'LongTermDebtNoncurrent', 'ConvertibleNotesPayableNoncurrent'] },
  { name: 'Number of shares', unit: 'shares', tags: ['WeightedAverageNumberOfSharesOutstandingBasic', 'WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'WeightedAverageNumberOfDilutedSharesOutstanding'] },
];

/** Each period once, as last filed, because later reports can correct earlier ones. */
function rowsOf(facts: any, tag: string, unit: string): Row[] {
  const rows = new Map<string, Row>();
  for (const r of facts?.['us-gaap']?.[tag]?.units?.[unit] ?? []) {
    if (!/^10-[KQ]/.test(r?.form) || typeof r.val !== 'number' || !DAY.test(r.end) || !DAY.test(r.filed) || !/^[\d-]+$/.test(r.accn) || (r.start !== undefined && !DAY.test(r.start))) continue;
    const key = `${r.start ?? ''} ${r.end}`;
    if (!rows.has(key) || rows.get(key)!.filed <= r.filed) rows.set(key, r);
  }
  return [...rows.values()];
}

const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;
/** The same stretch or day, a year earlier. Told apart by the dates alone: the reports' own year and quarter labels are about the report. */
const yearBefore = (r: Row, rows: Row[]) => rows.find((x) => near(daysBetween(x.end, r.end), 365, 10) && near(length(x), length(r), 10));

function periodName(r: Row): string {
  const months = Math.round(length(r) / 30.44);
  return months === 0 ? `on ${niceDate(r.end)}` : months === 12 ? `in the year to ${niceDate(r.end)}` : `in the ${{ 3: 'three', 6: 'six', 9: 'nine' }[months] ?? months} months to ${niceDate(r.end)}`;
}

function say(f: Figure, now: Row, before: Row | undefined): string {
  const show = (n: number) => (f.unit === 'USD' ? bigUsd(n) : bigUsd(n).replace('$', ''));
  const what = f.name === 'Profit' && now.val < 0 ? 'It lost money: profit' : f.name;
  const start = `${what} ${periodName(now)}: ${show(now.val)}`;
  // A share count is only compared inside one report, because a split changes how older ones are counted.
  if (!before || (f.unit === 'shares' && before.accn !== now.accn)) return `${start}.`;
  const than = `${show(before.val)} a year earlier`;
  // A percentage means nothing when one side is a loss or next to nothing.
  const change = (now.val / before.val - 1) * 100;
  if (before.val <= 0 || now.val < 0 || change > 1000) return `${start}, compared with ${than}.`;
  return Math.abs(change) < 0.05 ? `${start}, the same as ${than}.` : `${start}, ${change < 0 ? 'down' : 'up'} ${pct(change)} from ${than}.`;
}

/** Every figure as one plain sentence, with a link to the report it is in. All changes are worked out here, never by an AI. */
export function accountsOf(facts: any, cik: string, today: string, bank = false): Paper[] {
  return FIGURES.filter((f) => !bank || f.name !== CASH_MADE).flatMap((f): Paper[] => {
    const newest = (rows: Row[]) => rows.reduce<Row | undefined>((a, b) => (!a || b.end > a.end ? b : a), undefined);
    const rows = f.tags.map((t) => rowsOf(facts, t, f.unit)).reduce((a, b) => ((newest(b)?.end ?? '') > (newest(a)?.end ?? '') ? b : a), []);
    const recent = rows.filter((r) => r.end >= addDays(today, -STALE_DAYS));
    const year = newest(recent.filter((r) => near(length(r), 365, 15)));
    const later = recent.filter((r) => r.start && r.end > (year?.end ?? ''));
    const end = newest(later)?.end;
    // Three months where the report has them, or else the year so far.
    const part = later.filter((r) => r.end === end).sort((a, b) => Number(near(length(b), 91, 10)) - Number(near(length(a), 91, 10)) || length(b) - length(a))[0];
    return [newest(recent.filter((r) => !r.start)), part, year].flatMap((r): Paper[] =>
      r ? [{ kind: 'accounts', title: `${f.name} ${periodName(r)}`, url: `${sources.sec}/Archives/edgar/data/${Number(cik)}/${r.accn.replaceAll('-', '')}/`, publisher: `SEC filing (${r.form})`, date: r.filed, weak: false, text: say(f, r, yearBefore(r, rows)) }] : [],
    );
  });
}

// ——— all of it ———

const REPORTS: [RegExp, string][] = [[/^10-K(T|405)?$/, 'yearly'], [/^10-QT?$/, 'quarterly']];

/**
 * Everything the SEC has that this uses. Each paper is handed over as soon as it has been read,
 * so two long ones are never held at once. `notes` says what couldn't be opened.
 */
export async function lookUpPapers(stock: Stock, signal: AbortSignal, keep: (p: Paper) => void): Promise<{ papers: Looked<Papers>; notes: string[] }> {
  if (stock.kind === 'fund') return { papers: nothing('Funds don’t file company accounts, so there were none to check.'), notes: [] };
  const c = await findCompany(stock.symbol, signal);
  if (c.state !== 'found') return { papers: c, notes: [] };
  const { cik, name, bank, filings } = c.value;
  const today = etDate(sources.now());
  const recent = filings.filter((f) => f.date >= addDays(today, -STALE_DAYS));
  const latest = REPORTS.flatMap(([form, words]) => {
    const f = recent.find((x) => form.test(x.form));
    return f ? [{ ...f, words }] : [];
  });
  if (!latest.length) {
    const foreign = recent.some((f) => /^(20-F|40-F|6-K)/.test(f.form));
    return { papers: nothing(foreign ? 'This is a foreign company. It files different papers from US ones, which this can’t read yet.' : 'It hasn’t filed a yearly or quarterly report at the SEC lately.'), notes: [] };
  }

  const notes: string[] = [];
  const read = async (f: Filing, title: string) => {
    const page = await inTurn(() => fetchPage(f.url, signal)).catch(() => null);
    signal.throwIfAborted();
    if (!page?.text.trim()) return false;
    keep({ kind: 'filing', title, url: f.url, publisher: 'SEC filing', date: f.date, weak: false, text: page.text });
    return true;
  };
  const facts = await look<any>('accounts', 'Its accounts figures couldn’t be looked up.', signal, async () => {
    const text = await getSec(`${sources.secData}/api/xbrl/companyfacts/CIK${cik.padStart(10, '0')}.json`, signal);
    return text === null ? nothing('The SEC has no list of figures from its accounts.') : found(accountsOf(JSON.parse(text).facts, cik, today, bank));
  });
  if (facts.state === 'found') facts.value.forEach(keep);
  else notes.push(facts.why);

  const reports: Papers['reports'] = [];
  for (const f of latest) {
    if (await read(f, `${stock.name}: ${f.words} report (${f.form})`)) reports.push({ form: f.form, date: f.date, url: f.url });
    else notes.push(`Its last ${f.words} report couldn’t be opened.`);
  }
  const flags = flagsOf(filings, today);
  // The words behind anything serious, so an argument can quote the company and not just a type code.
  for (const flag of flags.filter((f) => f.serious).slice(0, 3)) {
    const f = filings.find((x) => x.url === flag.url)!;
    await read(f, `${stock.name}: announcement (${f.form})`);
  }
  return { papers: found({ company: name, flags, reports, nextReport: nextReportOf(filings, today) }), notes };
}

