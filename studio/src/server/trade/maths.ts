import { niceDate, usd } from '../house/maths.js';
import { FRESH_DAYS, type Answer, type CaseName, type Exit, type Judge, type Odds, type Point, type Prices, type Score, type Scorecard, type ScoreResult, type TradeJob, type TradeSummary } from './types.js';

/**
 * Every sum behind "Kill my trade", the answer and the score. Pure code with no AI in it, so the
 * page and the tests can use the same file as the server.
 *
 * A stop or target is reached by the closing price itself, as it would be in real life. What was
 * made or lost counts dividends as well. Both already allow for share splits.
 */

/** One finished trading day. */
export interface Bar {
  /** YYYY-MM-DD */
  date: string;
  /** The closing price, with later splits allowed for. */
  close: number;
  /** The same with dividends counted too: only ever compared with another day's. */
  adj: number;
}

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

const round = (n: number) => Math.round(n * 100) / 100 || 0;
const gain = (from: Bar, to: Bar) => (to.adj / from.adj - 1) * 100;
/** Sums on prices are out by a hair, and 90 out of 100 has to count as reaching 90%. */
const HAIR = 1e-9;

/** The last trading day up to this date. Null when prices stop more than a week before it, so an old price never stands in for a new one. */
export function closeOn(bars: Bar[], date: string): Bar | null {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date <= date) lo = mid + 1;
    else hi = mid;
  }
  const bar = bars[lo - 1];
  return bar && daysBetween(bar.date, date) <= 7 ? bar : null;
}

/** Trading days after one date, up to another: weekdays, less the nine or ten a year the market is closed. */
export function tradingDays(from: string, to: string): number {
  let weekdays = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (new Date(d).getUTCDay() % 6) weekdays++;
  return Math.max(1, Math.round((weekdays * 252) / 261));
}

// ——— carrying on with a check that was cut short ———

/** Why it can't be carried on at all, or null. It then needs a new last day or new prices from them. */
export function cantCarryOn({ exit, prices }: Pick<TradeJob, 'exit' | 'prices'>, today: string): string | null {
  if (exit.date <= today) return 'The last day you gave has passed.';
  if (prices?.state !== 'found') return null;
  if (exit.stop !== null && prices.value.close <= exit.stop) return 'It has already fallen to the price you’d sell at.';
  return exit.target !== null && prices.value.close >= exit.target ? 'It has already reached the price you’d sell at.' : null;
}

/** What was looked up is too old to go on with, so it has to start over. */
export const isStale = ({ prices }: Pick<TradeJob, 'prices'>, now: number) => !!prices && now - prices.at > FRESH_DAYS * 864e5;

// ——— what the price has done ———

/** From each high to the lowest point before the price got back there, so no two overlap. */
function fallsOf(bars: Bar[]): Prices['falls'] {
  const falls: Prices['falls'] = [];
  let [high, low] = [bars[0], bars[0]];
  const note = () => low !== high && falls.push({ from: high.date, to: low.date, pct: round(gain(high, low)) });
  for (const b of bars) {
    if (b.adj >= high.adj) {
      note();
      high = low = b;
    } else if (b.adj < low.adj) low = b;
  }
  note();
  return falls.filter((f) => f.pct < 0).sort((a, b) => a.pct - b.pct).slice(0, 3);
}

export function pricesOf(bars: Bar[]): Prices {
  const last = bars.at(-1)!;
  const yearAgo = addDays(last.date, -365);
  const then = closeOn(bars, yearAgo);
  const year = bars.filter((b) => b.date >= yearAgo).map((b) => b.close);
  return { date: last.date, close: last.close, from: bars[0].date, pastYearPct: then && round(gain(then, last)), yearHigh: Math.max(...year), yearLow: Math.min(...year), falls: fallsOf(bars) };
}

// ——— what could be lost ———

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];

/**
 * Up to eight bands with round edges. Zero is always an edge, so losses and gains never share one.
 * Each side has its own size: a stock that once went up tenfold would squash every loss into one band.
 */
function bandsOf(sorted: number[]): Odds['bands'] {
  const step = (usual: number) => STEPS.find((s) => s * 3 >= usual) ?? STEPS.at(-1)!;
  const [down, up] = [step(-sorted[Math.floor(sorted.length / 50)]), step(sorted[Math.floor(sorted.length * 0.95)])];
  const edges = [-3 * down, -2 * down, -down, 0, up, 2 * up, 3 * up].filter((e) => e === 0 || (e > sorted[0] && e <= sorted.at(-1)!));
  return [null, ...edges].map((from, i) => {
    const to = edges[i] ?? null;
    return { from, to, count: sorted.filter((r) => (from === null || r >= from) && (to === null || r < to)).length };
  });
}

const middleOf = (sorted: number[]) => (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;

/**
 * Buys on every past day and follows the same plan. A start whose last day hasn't come yet is left
 * out altogether: counting only the ones a stop or target had already ended would tilt the result.
 * Null when there isn't one whole stretch as long as this trade.
 */
export function oddsOf(bars: Bar[], market: Bar[] | null, prices: Pick<Prices, 'date' | 'close'>, exit: Exit): Odds | null {
  const days = tradingDays(prices.date, exit.date);
  const count = bars.length - days;
  if (count < 1) return null;
  const stopAt = exit.stop === null ? null : exit.stop / prices.close;
  const targetAt = exit.target === null ? null : exit.target / prices.close;

  const starts = bars.slice(0, count).map((start, i) => {
    let end = i + days;
    let stopped = false;
    for (let j = i + 1; j <= i + days; j++) {
      const price = bars[j].close / start.close;
      stopped = stopAt !== null && price <= stopAt + HAIR;
      if (stopped || (targetAt !== null && price >= targetAt - HAIR)) {
        end = j;
        break;
      }
    }
    const [a, b] = [market && closeOn(market, start.date), market && closeOn(market, bars[end].date)];
    return { date: start.date, pct: gain(start, bars[end]), soldAt: stopped ? (bars[end].close / start.close - 1) * 100 : null, market: a && b && gain(a, b) };
  });

  const sorted = starts.map((s) => s.pct).sort((a, b) => a - b);
  const results: Record<CaseName, number> = { bad: round(sorted[Math.floor(count / 10)]), very_bad: round(sorted[Math.floor(count / 50)]), worst: round(sorted[0]) };
  const marketPcts = starts.map((s) => s.market).filter((m) => m !== null);
  const soldAt = starts.map((s) => s.soldAt).filter((s) => s !== null);
  const share = (n: number) => round((n / count) * 100);
  const years = daysBetween(bars[0].date, bars.at(-1)!.date) / 365.25;
  const stretches = Math.floor(bars.length / days);
  return {
    starts: count,
    from: starts[0].date,
    to: starts.at(-1)!.date,
    days,
    results,
    worstStart: starts.find((s) => s.pct === sorted[0])!.date,
    middle: round(middleOf(sorted)),
    losingPct: share(starts.filter((s) => s.pct < 0).length),
    // Only for all of the same days, or it would compare different things.
    market: marketPcts.length === count ? { middle: round(middleOf(marketPcts.sort((a, b) => a - b))), betterPct: share(starts.filter((s) => s.market! > s.pct).length) } : null,
    bands: bandsOf(sorted.map(round)),
    stop: stopAt === null ? null : { hitPct: share(soldAt.length), worst: round(Math.min((stopAt - 1) * 100, ...soldAt)) },
    thin:
      years < 2
        ? 'There are under two years of prices, which is too short to say much.'
        : stretches < 4
          ? `There ${stretches === 1 ? 'is only one separate stretch' : `are only ${stretches} separate stretches`} of prices as long as this trade, which is too few to say much.`
          : null,
  };
}

// ——— the answer ———

/** "38%" or "0.4%": enough to read, never more exact than it is. */
export const pct = (n: number) => `${Math.abs(n) < 10 ? Math.round(Math.abs(n) * 10) / 10 : Math.round(Math.abs(n))}%`;
/** A share of past starts. "100%" and "0%" are only for all of them and none. */
export const shareOf = (n: number) => (n > 0 && n < 1 ? 'under 1%' : n > 99 && n < 100 ? 'over 99%' : pct(n));

/** The earliest of these that is still to come. */
export function lookAgainOn(exit: Pick<Exit, 'date'>, nextReport: string | null, today: string): Answer['lookAgain'] {
  return [
    { date: nextReport ? addDays(nextReport, 1) : '', why: 'The day after its next results are due (estimate, from when it reported last year).' },
    { date: exit.date, why: 'The last day you gave for getting out.' },
    { date: addDays(today, 30), why: 'About a month from now.' },
  ]
    .filter((d) => d.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}

export interface AnswerInput extends Pick<TradeJob, 'claims' | 'cases' | 'judge' | 'odds' | 'prices' | 'papers' | 'news' | 'exit' | 'sources'> {
  /** The judge's one fact, already checked. */
  suggested: string | null;
  /** Anything else the owner should know about how it was looked up. */
  notes: string[];
  /** YYYY-MM-DD */
  today: string;
}

const bare = (s: string) => s.replace(/[.\s]+$/, '');
const ended = (s: string) => (/[.!?…]["”)]?$/.test(s) ? s : `${s}.`);

/** The answer rules. No AI decides any of this. */
export function answerOf(j: AnswerInput): Answer {
  // A weak source can back something up but never decides alone.
  const strong = (x: Pick<Point, 'quotes'>) => x.quotes.some((q) => j.sources.some((s) => s.id === q.source && !s.weak));
  const main = j.claims.filter((c) => c.key);
  const untrue = main.filter((c) => c.verdict === 'false' && strong(c));
  const proven = main.filter((c) => c.kind === 'fact' && c.verdict === 'true' && strong(c));
  const breaking = j.cases.flatMap((c) => c.points).filter((p) => p.kept && p.weight === 'breaks');
  const breaks = breaking.filter(strong);
  const argued = j.cases.filter((c) => c.points.length);
  const noPrices = j.prices?.state === 'couldnt';

  const missing = [
    !proven.length && { title: 'no main reason could be confirmed', why: 'None of the facts this trade rests on could be confirmed.' },
    !argued.length && { title: 'nobody could argue against it', why: 'No AI could make a case against it from real sources, so it hasn’t been tested.' },
    argued.length > 0 && !j.judge && { title: 'nobody could judge it', why: 'No AI could judge the case against it.' },
    noPrices && { title: 'its prices couldn’t be looked up', why: 'The price service didn’t answer, so what could be lost isn’t known. Check it again in a few minutes.' },
    !j.odds && !noPrices && { title: 'too few past prices', why: 'There aren’t enough past prices to work out what could be lost.' },
  ].filter((m) => m !== false);

  let answer: Pick<Answer, 'kind' | 'title' | 'why' | 'changesIt'>;
  // The same words quoted by both rivals are one reason, not two.
  const used = new Set<string>();
  const reasons = [...untrue, ...breaks].filter((x) => x.quotes.filter((q) => !used.has(q.text) && used.add(q.text)).length);
  const others = reasons.length - 1;
  const more = others > 0 ? ` ${others === 1 ? 'There is another reason' : `There are ${others} more reasons`} like that below.` : '';
  if (untrue.length) answer = { kind: 'killed', title: 'Killed: a main reason isn’t true', why: `This trade rests on this: “${bare(untrue[0].text)}”. ${ended(untrue[0].why)}${more}`, changesIt: `A newer company paper that shows this is true after all: “${untrue[0].text}”` };
  else if (breaks.length) answer = { kind: 'killed', title: 'Killed: one point is enough not to buy', why: `${ended(breaks[0].text)}${more}`, changesIt: `A newer source that shows this no longer holds: “${breaks[0].text}”` };
  else if (missing.length) {
    const open = main.find((c) => c.kind === 'fact' && c.verdict !== 'true');
    answer = { kind: 'cant_tell', title: `Can’t tell: ${missing[0].title}`, why: missing.map((m) => m.why).join(' '), changesIt: open ? `A company paper or solid news report that shows whether this is true: “${open.text}”` : !proven.length ? 'One main reason that is a fact somebody can check, not a hope or a feeling.' : 'A full check, once what was missing can be looked up.' };
  } else
    answer = {
      kind: 'survived',
      title: 'Survived, which isn’t the same as “buy”',
      why: `${proven.length === 1 ? 'A main reason' : `${proven.length} main reasons`} checked out, and no point against it was both backed up and enough on its own. That only means this check didn’t find a reason to stop.`,
      changesIt: `If this stopped being true: “${proven[0].text}”`,
    };

  // The judge isn't told the answer, so what it suggests can be one more thing against a trade that is already killed.
  const changesIt = (answer.kind === 'survived' ? j.suggested : null) ?? answer.changesIt;
  const lookAgain = answer.kind === 'cant_tell' && noPrices ? { date: addDays(j.today, 1), why: 'Its prices couldn’t be looked up this time. You can try sooner than this.' } : lookAgainOn(j.exit, j.papers?.state === 'found' ? j.papers.value.nextReport : null, j.today);
  return { ...answer, changesIt, lookAgain, cautions: cautionsOf(j, answer.kind, breaking.filter((p) => !strong(p))) };
}

/** Everyone who ruled on a point, in the order they did. */
export const judgesOf = (judge: TradeJob['judge']): Judge[] => (judge ? [judge, ...(judge.also ?? [])] : []);

function cautionsOf({ odds: o, exit, prices, ...j }: AnswerInput, kind: Answer['kind'], weakBreaks: Point[]): string[] {
  const start = prices?.state === 'found' ? prices.value.close : null;
  const stopPct = exit.stop !== null && start ? (exit.stop / start - 1) * 100 : null;
  const unjudged = j.judge ? j.cases.flatMap((c) => c.points).filter((p) => p.kept === null).length : 0;
  return [
    ...(j.papers?.state === 'found' ? j.papers.value.flags : []).filter((f) => f.serious).map((f) => `${f.text} (${niceDate(f.date)})`),
    o && `Buying on each past day with the same plan lost money ${shareOf(o.losingPct)} of the time.${o.market && o.market.betterPct > 50 ? ` A fund that follows the S&P 500 did better ${shareOf(o.market.betterPct)} of the time.` : ''}`,
    o?.stop && stopPct !== null && o.stop.worst < stopPct - 1 && `Your “sell if it falls to” price isn’t a promise. In the past it would have sold as far as ${pct(o.stop.worst)} down, not ${pct(stopPct)}, because prices jump overnight.`,
    o?.thin,
    ...weakBreaks.map((p) => `This would be enough not to buy, but only a weak source says it: ${p.text}`),
    kind === 'survived' && j.claims.some((c) => c.key && c.verdict !== 'true') && 'Not every main reason could be confirmed.',
    ...[prices, j.papers, j.news].map((x) => x && x.state !== 'found' && x.why),
    ...j.notes,
    ...j.cases.map((c) => c.couldnt),
    j.cases.length === 1 && 'Only one AI argued against it, because no other company has a working key.',
    ...judgesOf(j.judge).filter((x) => !x.independent).map((x) => `${x.by} both argued and judged, because too few AI companies ${judgesOf(j.judge).length > 1 ? 'could do it' : 'have a working key'}.`),
    unjudged > 0 && `${unjudged === 1 ? 'One point' : `${unjudged} points`} against it couldn’t be judged.`,
  ].filter((s) => typeof s === 'string');
}

// ——— the score ———

/** The fixed looks, none of them past the end. It counts from the answer, never from before it. */
export function newScore(from: string, exit: Pick<Exit, 'date'>, prices: Pick<Prices, 'date' | 'close'>): Score {
  const fixed = [['A week', 7], ['A month', 30], ['Three months', 91]] as const;
  const checks = fixed.map(([label, n]) => ({ label, date: addDays(from, n) })).filter((c) => c.date < exit.date);
  return { from, start: prices.date >= from ? { date: prices.date, close: prices.close } : null, checks: [...checks, { label: 'The end', date: exit.date }].map((c) => ({ ...c, result: null })), latest: null, end: null, lookedAt: null, trouble: null };
}

/** Whether there is still something to look up. */
export const isFollowed = (s: Score) => !s.end || s.checks.some((c) => !c.result);

type Followed = { exit: Exit; score: Score; answer: Pick<Answer, 'kind'>; /** The day the stop and target were set by. */ prices: Pick<Prices, 'date' | 'close'> };

/**
 * The score with today's prices in it. A result, once there, never changes. Null when the prices don't
 * reach back to the start. Without a market, which is for the S&P 500 fund itself, nothing is compared.
 */
export function follow({ exit, score, answer, prices }: Followed, bars: Bar[], market: Bar[] | null): Pick<Score, 'start' | 'checks' | 'latest' | 'end'> | null {
  const [set, last] = [closeOn(bars, prices.date), bars.at(-1)];
  if (!set || !last) return null;
  const first = bars.find((b) => b.date >= (score.start?.date ?? score.from));
  // Nothing has closed since the answer.
  if (!first) return daysBetween(last.date, score.from) <= 7 ? { start: null, checks: score.checks, latest: null, end: null } : null;
  const marketFirst = market && closeOn(market, first.date);
  if (daysBetween(score.from, first.date) > 7 || (market && !marketFirst)) return null;
  // As a share of the price they were set by, so a split since then changes nothing.
  const price = (b: Bar) => (b.close / set.close) * prices.close;
  const resultOn = (day: Bar): ScoreResult => {
    const b = day.date < first.date ? first : day;
    const m = market && closeOn(market, b.date);
    return { pct: round(gain(first, b)), marketPct: m && marketFirst && round(gain(marketFirst, m)) };
  };
  const checks = score.checks.map((c) => {
    const bar = !c.result && last.date >= c.date ? closeOn(bars, c.date) : null;
    return bar ? { ...c, result: resultOn(bar) } : c;
  });

  let { end } = score;
  if (!end) {
    const held = bars.filter((b) => b.date > first.date && b.date <= exit.date);
    const isStop = (b: Bar) => exit.stop !== null && price(b) <= exit.stop + HAIR;
    const hit = held.find((b) => isStop(b) || (exit.target !== null && price(b) >= exit.target - HAIR));
    const over = hit ?? (last.date >= exit.date ? (held.at(-1) ?? first) : null);
    if (over) {
      const result = resultOn(over);
      end = { how: !hit ? 'date' : isStop(hit) ? 'stop' : 'target', date: over.date, result, right: answer.kind === 'cant_tell' || over === first ? null : answer.kind === 'killed' ? result.pct < 0 : result.pct > 0 };
    }
  }
  const latest = end ? { ...end.result, date: end.date } : last.date > first.date ? { ...resultOn(last), date: last.date } : null;
  return { start: score.start ?? { date: first.date, close: price(first) }, checks, latest, end };
}

export function scorecardOf(trades: Pick<TradeSummary, 'answer' | 'score' | 'amount'>[]): Scorecard {
  // One that ended before the market opened again never went up or down, so it says nothing.
  const over = (kind: Answer['kind']) => trades.flatMap((t) => (t.answer?.kind === kind && t.score?.end && t.score.end.date !== t.score.start?.date ? [{ pct: t.score.end.result.pct, usd: (t.amount * t.score.end.result.pct) / 100 }] : []));
  const total = (list: { usd: number }[]) => round(list.reduce((n, t) => n + t.usd, 0));
  const [killed, survived, cantTell] = [over('killed'), over('survived'), over('cant_tell')];
  return {
    killed: { over: killed.length, lostMoney: killed.filter((t) => t.pct < 0).length, usd: total(killed) },
    survived: { over: survived.length, madeMoney: survived.filter((t) => t.pct > 0).length, usd: total(survived) },
    cantTell: { over: cantTell.length, usd: total(cantTell) },
    open: trades.filter((t) => t.score && !t.score.end).length,
  };
}

// ——— the same results in words, for the AIs to read and quote ———

const upOrDown = (n: number) => `${n < 0 ? 'down' : 'up'} ${pct(n)}`;

export function priceWords(p: Prices): string {
  return [
    `The last closing price was $${p.close.toFixed(2)} on ${niceDate(p.date)}.`,
    p.pastYearPct !== null && `Over the past year it is ${upOrDown(p.pastYearPct)}, dividends counted.`,
    `Its highest closing price in the past year was $${p.yearHigh.toFixed(2)} and its lowest was $${p.yearLow.toFixed(2)}.`,
    ...p.falls.map((f) => `It fell ${pct(f.pct)} between ${niceDate(f.from)} and ${niceDate(f.to)}.`),
  ].filter(Boolean).join('\n');
}

export function oddsWords(o: Odds): string {
  return [
    `Buying on each of ${o.starts.toLocaleString('en-US')} past days and following the same plan lost money ${shareOf(o.losingPct)} of the time.`,
    `The middle result was ${upOrDown(o.middle)}.`,
    `One start in ten ended worse than ${upOrDown(o.results.bad)}.`,
    `The worst one ended ${upOrDown(o.results.worst)}.`,
    o.market && `A fund that follows the S&P 500 did better ${shareOf(o.market.betterPct)} of the time.`,
  ].filter(Boolean).join('\n');
}

/** "$3.12 billion", "-$45 million" or "$812,000". */
export function bigUsd(n: number): string {
  const size = Math.abs(n);
  const short = (x: number) => String(x >= 100 ? Math.round(x) : Number(x.toPrecision(3)));
  return size >= 999.5e6 ? `${n < 0 ? '-' : ''}$${short(size / 1e9)} billion` : size >= 1e6 ? `${n < 0 ? '-' : ''}$${short(size / 1e6)} million` : usd(n);
}
