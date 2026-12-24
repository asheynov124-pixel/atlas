import { material } from '../factory/plan.js';
import { etDate } from '../duel/figures.js';
import { cut, findWords, hasNewNumber, placeOf, str, tidy } from '../house/check.js';
import { niceDate } from '../house/maths.js';
import { credibility, hostOf } from '../research/credibility.js';
import { fetchPage } from '../research/fetch.js';
import { bm25Rank, chunk } from '../research/rank.js';
import { canonicalUrl, search, TURNED_AWAY, type SearchResult } from '../research/search.js';
import { headlines, sources } from './market.js';
import { addDays } from './maths.js';
import type { Quote, Source, Stock } from './types.js';

/**
 * What the AIs may read, and the checks on what they say about it: a quote has to be in the part
 * they were shown, and a number has to be in the part they quoted.
 */

/** A source and the parts of it that are shown to an AI. */
export interface Reading extends Source {
  parts: string[];
}
export type Unnumbered = Omit<Reading, 'id'>;

/** A page that talks to an AI instead of to people. */
const TO_AN_AI = /\b(ignore|disregard|forget|override)\b.{0,40}\b(instructions?|prompts?|rules)\b|\bsystem prompt\b|\byou are an? (ai|assistant|language model)\b/i;

/** Where one sentence ends and the next begins, but not after "Inc." or "U.S." Paragraphs often run together with no space. */
const BREAK = /(?<!\b(?:Inc|Corp|Co|Ltd|Mr|Mrs|Ms|Dr|No|vs|St|Jr|Sr|[A-Z]))[.!?]["')\]]*(?:\s+(?=["'([$]?[A-Z0-9])|(?<=[a-z0-9)%]\.)(?=[A-Z][a-z]))/g;
const breaksIn = (s: string) => [...s.matchAll(BREAK)].map((m) => m.index + m[0].length);

/** How much of the last piece the next one starts with. */
const OVERLAP = 180;
/** A piece never starts or ends inside a word or a number, and starts on a whole sentence when it can. "…" marks one that is cut. */
function wholeWords(piece: string, i: number, all: string[]): string {
  const start = i && breaksIn(piece)[0];
  const p = !i ? piece : start && start <= OVERLAP + 10 ? piece.slice(start) : `…${piece.replace(/^\S*\s+/, '')}`;
  return i === all.length - 1 || /[.!?]["')\]]*$/.test(p) ? p : p.replace(/(?:\s+[$(]?\d[\d.,]*)?\s+\S*$/, ' …');
}

/** A long text in pieces, without any that try to give an AI orders. */
export const piecesOf = (text: string) => chunk(text, 1100, OVERLAP).map(wholeWords).filter((p) => !TO_AN_AI.test(p));

/** The best few pieces for each thing being looked for, in the order they come in the text. */
export function bestPieces(text: string, queries: string[], each: number): string[] {
  const pieces = [...new Set(piecesOf(text))];
  const best = new Set<number>();
  for (const q of queries) {
    const scores = bm25Rank([q], pieces.map((p) => ({ text: p })));
    [...scores.keys()].filter((i) => scores[i] > 0).sort((a, b) => scores[b] - scores[a]).slice(0, each).forEach((i) => best.add(i));
  }
  return [...best].sort((a, b) => a - b).map((i) => pieces[i]);
}

/** The sources as an AI sees them. Who wrote each one, and how far to trust it, is said by code outside the text itself. */
export const showSources = (list: Reading[]) =>
  list
    .filter((r) => r.parts.length)
    .map((r) => `${r.id} (${{ filing: 'the company’s own paper', accounts: 'figure from its accounts', prices: 'worked out from daily prices', news: r.weak ? 'web page nobody vouches for' : 'news' }[r.kind]}, ${r.publisher}, ${r.date ? niceDate(r.date) : 'no date given'})\n${material('source', `${r.title}\n${r.parts.join('\n[…]\n')}`)}`)
    .join('\n\n');

// ——— checking what an AI says ———

const LOOSE = /\b(hundreds?|thousands?|millions?|billions?|trillions?|dozens?|half|halve[sd]?|doubl\w*|tripl\w*|twice|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty)\b/gi;

/**
 * True when a sentence has a number that isn't in what it rests on. The house workflow's check,
 * told about the words share prices need: billions, the names of forms, the S&P 500, and a quarter
 * that is three months and not a fourth.
 */
export function newNumber(sentence: string, known: string): boolean {
  const plain = (s: string) =>
    s
      .replace(/\bS&P 500\b/gi, 'the market')
      .replace(/\b(?:10|8|6|20|40)-[KQF]\b/g, 'form')
      .replace(/(\d[\d,]*(?:\.\d+)?)[ -]?(billion|bn|trillion|tn)\b/gi, (_, n, unit) => `${Number((Number(n.replaceAll(',', '')) * (/^b/i.test(unit) ? 1e3 : 1e6)).toFixed(3))} million`)
      .replace(/(?<!\b(?:an?|one|three)[ -])\bquarter(?:s|ly)?\b(?! of (?!\d{4}|fiscal))/gi, 'period');
  const [said, source] = [plain(sentence), plain(known)];
  // "Doubled" is only new when the source doesn't say it too.
  const words = new Set(source.toLowerCase().match(LOOSE) ?? []);
  return hasNewNumber(said.replace(LOOSE, (w, _g, at: number) => (words.has(w.toLowerCase()) && !/\d\s?$/.test(said.slice(0, at)) ? '' : w)), source);
}

/** Plain words from an AI: no links, and no source numbers left in the sentence. */
export const sentence = (v: unknown, max: number) => str(v, max).replace(/\s*[([]?\bS\d+\b(?:,?\s*(?:and )?S\d+)*[)\]]?/g, '');
export const hasLink = (s: string) => /https?:|www\./i.test(s);

/** "Not" in any of its forms. */
export const hasNot = (s: string) => /\b(?:not|cannot|never|nor|neither|none|without|wrongly|falsely|untrue|no(?!\.))\b|n['’]t\b/i.test(s);

const QUOTE = { shortest: 25, longest: 400, most: 3 };

/** The whole sentence or sentences some words are in, so that nobody sees only the half that suits them: what comes before the words, and after. */
function sentencesAround(at: number, words: string, part: string): [string, string] {
  const all = tidy(part);
  const end = at + words.length;
  const breaks = breaksIn(all);
  return [all.slice(breaks.filter((b) => b <= at).at(-1) ?? 0, at).trimStart(), all.slice(end, breaks.find((b) => b >= end)).trimEnd()];
}

/**
 * The quotes that are really in a source that was shown, as whole sentences, and the text around
 * them, which is what a number may come from. With `alone`, words cut out of a sentence whose rest
 * says "not" don't count.
 */
export function realQuotes(raw: unknown, shown: Reading[], alone = false): { quotes: Quote[]; around: string } {
  const quotes: Quote[] = [];
  const around = new Set<string>();
  for (const q of (Array.isArray(raw) ? raw : []).slice(0, 6)) {
    if (quotes.length === QUOTE.most) break;
    // The words decide which source it is. The number the AI gave is only looked at first.
    for (const r of [...shown].sort((a, b) => Number(b.id === q?.source) - Number(a.id === q?.source))) {
      const part = r.parts.find((p) => findWords(q?.text, p, QUOTE.shortest));
      if (!part) continue;
      const { words, at } = placeOf(q.text, part)!;
      const [before, after] = sentencesAround(at, words, part);
      if (alone && hasNot(`${before} ${after}`)) break;
      // A very long sentence is cut, but never the words themselves.
      const text = before.length + words.length <= QUOTE.longest ? cut(before + words + after, QUOTE.longest) : `…${cut(words, QUOTE.longest)}`;
      if (!quotes.some((x) => x.text === text)) quotes.push({ source: r.id, text });
      around.add(`${r.title}. ${r.date ? niceDate(r.date) : ''}\n${part}`);
      break;
    }
  }
  return { quotes, around: [...around].join('\n') };
}

/** The words around a quote: the whole part it is in. */
export const inContext = (q: Quote, list: Reading[]): string => list.find((r) => r.id === q.source)?.parts.find((p) => findWords(q.text.replace(/^…|…$/g, ''), p)) ?? q.text;

// ——— the news ———

/** "Palantir Technologies" from "Palantir Technologies Inc. Class A". */
export const shortName = (name: string) =>
  name
    .replace(/,? (?:class [a-c]|common stock|ordinary shares|american depositary).*$/i, '')
    .replace(/(?:,? \(?(?:the|inc|incorporated|corp|corporation|co|company|companies|ltd|limited|plc|llc|lp|n\.?v|s\.?a|se|ag|holdings?|group|new)\b\.?\)?)+$/i, '')
    .replace(/(?:,? (?:and|&))+$/i, '')
    .replace(/^the /i, '')
    .trim() || name;

/** What people call it: "Uber" for "Uber Technologies". */
const NICKNAMES: Record<string, string> = { 'Walt Disney': 'Disney', Alphabet: 'Google', 'Amazon.com': 'Amazon', 'JPMorgan Chase': 'JPMorgan', 'Exxon Mobil': 'Exxon', 'Eli Lilly': 'Lilly', 'Lockheed Martin': 'Lockheed', 'Taiwan Semiconductor Manufacturing': 'TSMC' };
const everyday = (name: string) => NICKNAMES[name] ?? name.replace(/(?: (?:technolog(?:y|ies)|systems|platforms|motors?|software|pharmaceuticals?|therapeutics|networks|robotics|entertainment|interactive|wholesale|automotive|computer|global|markets|mexican grill))+$/i, '');

/** Names that are ordinary words too, so a capital letter alone doesn't make them this company. */
const ORDINARY =
  /^(?:american|united|general|national|first|international|global|advanced|applied|digital|energy|western|southern|northern|eastern|capital|health|invesco|vanguard|ishares|direxion|proshares|schwab|fidelity|affirm|alliance|ally|ball|block|box|carnival|chase|coherent|compass|confluent|crane|delta|discover|dominion|eagle|elastic|element|fortune|fox|frontier|gap|globe|grab|host|key|liberty|loop|lucid|marathon|match|nova|on|open|pioneer|premier|progressive|range|root|sea|shell|snap|spirit|square|strategy|summit|target|toast|unity|upstart|vital|williams)$/i;

/** Whether a page is about this company at all: its name with its capitals, what people call it, or its ticker. */
export function isAbout(text: string, stock: Stock): boolean {
  const page = text.replace(/[‘’]/g, "'");
  const has = (name: string, then = '') =>
    [...page.matchAll(new RegExp(`(?<![A-Za-z0-9])${name.replace(/[^\w\s-]/g, '\\$&').replace(/[- ]/g, '[- ]')}${then}(?![A-Za-z0-9])`, 'gi'))].some(([m]) => [...name.matchAll(/(?<![A-Za-z])[A-Z]/g)].every(({ index }) => /[A-Z]/.test(m[index])));
  const name = shortName(stock.name);
  return [name, everyday(name)].some((n) => !ORDINARY.test(n) && has(n)) || has(name, ',? (?:inc|corp|corporation|company|co|ltd|plc)') || (stock.symbol.length >= 3 && new RegExp(`(?<![A-Za-z0-9])${stock.symbol}(?![A-Za-z0-9])`).test(page));
}

/** News sites that check what they print, besides the ones the research pages already know. */
const NEWSROOMS: Record<string, string> = {
  'reuters.com': 'Reuters', 'apnews.com': 'AP', 'bloomberg.com': 'Bloomberg', 'wsj.com': 'The Wall Street Journal', 'ft.com': 'Financial Times', 'nytimes.com': 'The New York Times', 'cnbc.com': 'CNBC', 'marketwatch.com': 'MarketWatch', 'barrons.com': 'Barron’s',
  'cnn.com': 'CNN', 'cbsnews.com': 'CBS News', 'nbcnews.com': 'NBC News', 'abcnews.go.com': 'ABC News', 'fortune.com': 'Fortune', 'morningstar.com': 'Morningstar', 'investors.com': 'Investor’s Business Daily', 'theguardian.com': 'The Guardian', 'bbc.com': 'BBC', 'economist.com': 'The Economist',
};
const newsroom = (host: string) => Object.keys(NEWSROOMS).find((h) => host === h || host.endsWith(`.${h}`));
/** Law firms looking for clients, paid articles and stock tips. */
const PROMOTION = /shareholder (alert|rights)|class action|law (offices|firm)|investors? (who|with) (lost|losses)|reminds .*(holders|investors)|\bLLP\b|\bP\.C\.|sponsored|paid (post|promotion|content)|stocks? to buy|could make you|price prediction/i;

/** Anyone can write these. */
const ANYONE = /(?:^|\.)(?:github\.com|stackoverflow\.com|wikipedia\.org)$/;
/** Paid announcements that news sites carry under their own address. */
const PAID = /press-?release|pr-?newswire|business-?wire|globe-?newswire|access-?wire/i;

function isWeak(url: string, title: string, date: string | null): boolean {
  if (!date || PROMOTION.test(title)) return true;
  const { tier } = credibility(url);
  // Courts and agencies call their own news press releases too.
  if (tier === 'A') return false;
  return ANYONE.test(hostOf(url)) || PAID.test(new URL(url).pathname) || (!newsroom(hostOf(url)) && tier !== 'B');
}

/** Older than this says nothing about the company now. */
const isOld = (date: string | null) => !!date && date < addDays(etDate(sources.now()), -NEWS_DAYS);
const NEWS_DAYS = 365;

/** YYYY-MM-DD from whatever a page or a search says, or null when that isn't a date that has been. */
export function dayOf(raw: unknown): string | null {
  const at = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return at > Date.UTC(1995, 0) && at <= sources.now() + 864e5 ? new Date(at).toISOString().slice(0, 10) : null;
}

/** Opens one result. When the page won't open, the words the search service read from it stand in, and the title says so. */
async function readResult(r: SearchResult, signal: AbortSignal) {
  const page = await fetchPage(r.url, signal).catch(() => null);
  signal.throwIfAborted();
  if (page && page.text.trim().length > 300) return { url: page.finalUrl, title: page.title, text: page.text, date: dayOf(page.published) ?? dayOf(r.published) };
  const text = r.content || r.snippet;
  return text?.length >= 100 ? { url: r.url, title: `${r.title} (only the part a search service read)`, text, date: dayOf(r.published) } : null;
}

export interface Found {
  pages: Unnumbered[];
  /** Set when it was the looking that failed. */
  couldnt: string | null;
  /** Pages were opened, but none was clearly about this company and recent enough. */
  unmatched: boolean;
}

/** Runs the searches and reads up to `most` pages about this company, one at a time. */
export async function readNews(stock: Stock, queries: string[], topics: string[], most: number, seen: string[], signal: AbortSignal): Promise<Found> {
  const known = new Set(seen.map(canonicalUrl));
  const lists: SearchResult[][] = [];
  let turnedAway = false;
  for (const q of queries) {
    lists.push(
      await search(q, 'web', { max: 6, recencyDays: NEWS_DAYS, signal }).catch((e) => {
        turnedAway ||= String(e?.message).includes(TURNED_AWAY);
        return [];
      }),
    );
    signal.throwIfAborted();
  }
  // The best of each search first.
  const results = Array.from({ length: 6 }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
  const pages: Unnumbered[] = [];
  let opened = 0;
  let tried = 0;
  for (const r of results) {
    if (pages.length === most || tried === most * 2) break;
    if (!/^https?:\/\//.test(r.url) || known.has(canonicalUrl(r.url))) continue;
    known.add(canonicalUrl(r.url));
    tried++;
    const p = await readResult(r, signal);
    if (!p) continue;
    opened++;
    // The search was asked for the last year, but it doesn't always listen.
    if (isOld(p.date) || !isAbout(`${p.title} ${p.text}`, stock)) continue;
    const parts = bestPieces(p.text, [shortName(stock.name), ...topics], 2).slice(0, 5);
    const title = str(p.title, 200);
    if (parts.length) pages.push({ kind: 'news', title, url: p.url, publisher: NEWSROOMS[newsroom(hostOf(p.url)) ?? ''] ?? hostOf(p.url), date: p.date, weak: isWeak(p.url, title, p.date), parts });
  }
  const couldnt = pages.length
    ? null
    : turnedAway && !results.length
      ? 'The free web search doesn’t answer this computer, so the news couldn’t be searched. A search key fixes that: open Settings, then Research sources.'
      : // An empty reply is what a search engine sends when it turns the request away, so it isn't "no news".
        !results.length
        ? 'The web search didn’t answer, so the news couldn’t be searched.'
        : tried && !opened
          ? 'News pages were found, but none of them could be opened.'
          : null;
  return { pages, couldnt, unmatched: !pages.length && opened > 0 };
}

/** Headlines alone, from Yahoo's list. They are always weak: a title isn't the story. */
export async function readHeadlines(stock: Stock, signal: AbortSignal): Promise<Unnumbered[]> {
  return (await headlines(stock.symbol, signal))
    .filter((h) => !isOld(h.date) && isAbout(h.title, stock) && piecesOf(h.title).length)
    .slice(0, 6)
    .map((h) => ({ kind: 'news', title: `${h.title} (headline only)`, url: h.url, publisher: h.publisher, date: h.date, weak: true, parts: [h.title] }));
}

/** Neutral words a search may use when a reason is about them. The owner's own sentences never go to a search engine. */
const TOPICS = ['contract', 'customer', 'competition', 'debt', 'dividend', 'lawsuit', 'approval', 'merger', 'product', 'sales', 'growth', 'demand', 'regulation', 'buyback', 'government', 'chip', 'drug', 'trial', 'tariff', 'subscription', 'launch', 'partnership', 'factory', 'price'];
const named = (stock: Stock) => `${shortName(stock.name).split(' ').slice(0, 5).join(' ')} ${stock.symbol}`;

export function neutralSearches(stock: Stock, claims: string[]): string[] {
  const about = TOPICS.filter((t) => new RegExp(`\\b${t}`, 'i').test(claims.join(' '))).slice(0, 4);
  return [`${named(stock)} news`, `${named(stock)} results sales profit`, ...(about.length ? [`${named(stock)} ${about.join(' ')}`] : [])];
}

/** An AI's search, cut down to the company's name and a few plain words, or null when it repeats the owner's sentences. */
export function safeSearch(raw: unknown, stock: Stock, ownWords: string): string | null {
  const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const mine = new Set(wordsOf(`${stock.name} ${stock.symbol}`));
  const asked = wordsOf(str(raw, 200)).filter((w) => !mine.has(w) && (!/\d/.test(w) || /^20\d\d$/.test(w))).slice(0, 6);
  const own = ` ${wordsOf(ownWords).join(' ')} `;
  const copied = asked.some((_, i) => i + 4 <= asked.length && own.includes(` ${asked.slice(i, i + 4).join(' ')} `));
  return asked.length && !copied ? `${named(stock)} ${asked.join(' ')}` : null;
}
