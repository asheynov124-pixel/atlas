import { niceDate, usd } from '../../../server/house/maths';
import { judgesOf } from '../../../server/trade/maths';
import { AMOUNT, HOLD_DAYS, REASON_CHARS, STEPS, type AnswerKind, type CaseName, type Exit, type JobStatus, type Odds, type Point, type Scorecard, type ScoreResult, type Step, type Stock, type TradeJob, type TradeSummary, type Verdict } from '../../../server/trade/types';

type Tone = 'default' | 'good' | 'warn' | 'bad' | 'accent';

export const TRADE_STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  working: { label: 'Working', tone: 'accent' },
  paused: { label: 'Paused', tone: 'warn' },
  stopped: { label: 'Stopped', tone: 'default' },
  failed: { label: 'Didn’t finish', tone: 'bad' },
  ready: { label: 'Ready', tone: 'good' },
};
export const ANSWER_WORD: Record<AnswerKind, string> = { killed: 'Killed', survived: 'Survived', cant_tell: 'Can’t tell' };
export const VERDICT_WORD: Record<Verdict, string> = { true: 'True', false: 'False', cant_tell: 'Can’t tell' };
export const WEIGHT_WORD: Record<NonNullable<Point['weight']>, { label: string; tone: Tone }> = {
  breaks: { label: 'Enough alone to not buy', tone: 'bad' },
  worry: { label: 'A real worry', tone: 'warn' },
  small: { label: 'Small', tone: 'default' },
};
export const CASES: CaseName[] = ['bad', 'very_bad', 'worst'];

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

// ——— the list and the Home button ———

/** The trade they would most want to know about, or undefined when there is none under way or finished. */
export function tradeToShow(trades: TradeSummary[]): TradeSummary | undefined {
  const rank = (t: TradeSummary) => (t.status === 'paused' ? 0 : t.due ? 1 : t.status === 'working' ? 2 : 3);
  return trades.filter((t) => t.status !== 'stopped' && t.status !== 'failed').sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt)[0];
}
/** One line for the Home button. */
export const tradeLine = (t: TradeSummary) => `${t.due ? 'Time to look again' : t.status === 'ready' && t.answer ? ANSWER_WORD[t.answer.kind] : TRADE_STATUS[t.status].label}: ${t.stock.name}`;

/** Paused ones first because they need something, then the ones under way, then the newest. */
export function inOrder(trades: TradeSummary[]): TradeSummary[] {
  const rank = (t: TradeSummary) => (t.status === 'paused' ? 0 : t.status === 'working' ? 1 : 2);
  return [...trades].sort((a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt);
}

// ——— numbers in words ———

/** A share price, with its cents. */
export const price = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The size of a percentage, without its sign: "4.2%", "31%". */
export const pct = (n: number) => `${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) < 9.95 ? 1 : 0 })}%`;
const flat = (n: number) => Math.abs(n) < 0.05;
/** "up 4.2%" or "down 31%", so the sign is never the only clue. */
export const moved = (n: number) => (flat(n) ? 'no change' : `${n < 0 ? 'down' : 'up'} ${pct(n)}`);
/** The same in dollars: "$1,400 lost". */
export function movedUsd(amount: number, percent: number): string {
  const by = (amount * percent) / 100;
  return Math.round(by) === 0 ? 'About even' : `${usd(Math.abs(by))} ${by < 0 ? 'lost' : 'gained'}`;
}
/** How far a price is from another: "12% below". */
export const apart = (to: number, from: number) => `${pct((to / from - 1) * 100)} ${to < from ? 'below' : 'above'}`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "$5,000 would now be $5,400." */
export const wouldBe = (amount: number, r: ScoreResult, over: boolean) => `${usd(amount)} would ${over ? 'have become' : 'now be'} ${usd(amount * (1 + r.pct / 100))}.`;
export const besideMarket = (r: ScoreResult) => (r.marketPct === null ? '' : `An S&P 500 fund: ${moved(r.marketPct)}.`);

/** What the stock did since, for one trade in the list. */
export function sinceWords(t: Pick<TradeSummary, 'score' | 'amount' | 'status'>): string {
  const s = t.score;
  if (!s) return 'Its prices couldn’t be looked up, so it can’t be scored.';
  const say = (r: ScoreResult) => [`${wouldBe(t.amount, r, !!s.end)}`, besideMarket(r)].filter(Boolean).join(' ');
  if (s.end) return `Over: ${moved(s.end.result.pct)}. ${say(s.end.result)}`;
  if (s.latest) return `${cap(moved(s.latest.pct))} since. ${say(s.latest)}`;
  return s.checks[0] ? `Too soon to say. The first look is on ${niceDate(s.checks[0].date)}.` : 'Too soon to say.';
}

/** Whether the answer turned out right, in words that say what happened. */
export function rightWords(kind: AnswerKind, right: boolean | null): string {
  if (kind === 'cant_tell') return 'Nothing to mark, because the answer was “can’t tell”.';
  if (right === null) return 'Nothing to mark, because the market never opened before your last day.';
  if (kind === 'killed') return right ? 'Right to kill it: it lost money.' : 'Wrong to kill it: it didn’t lose money.';
  return right ? 'Right to let it survive: it made money.' : 'Wrong to let it survive: it didn’t make money.';
}

const overAll = (c: Scorecard) => c.killed.over + c.survived.over + c.cantTell.over;
/** The scorecard as rows, or null until a trade is over. */
export function cardRows(c: Scorecard): { kind: AnswerKind; said: string; usd: number }[] | null {
  if (!overAll(c)) return null;
  const rows: { kind: AnswerKind; over: number; said: string; usd: number }[] = [
    { kind: 'killed', over: c.killed.over, said: `${c.killed.lostMoney} of ${c.killed.over} lost money`, usd: c.killed.usd },
    { kind: 'survived', over: c.survived.over, said: `${c.survived.madeMoney} of ${c.survived.over} made money`, usd: c.survived.usd },
    { kind: 'cant_tell', over: c.cantTell.over, said: `${count(c.cantTell.over, 'trade')}, not marked`, usd: c.cantTell.usd },
  ];
  return rows.filter((r) => r.over > 0);
}
export function cardNote(c: Scorecard): string {
  const n = overAll(c);
  return n < 30 ? `That is only ${count(n, 'finished trade')}. A handful proves little, because luck decides most of it.` : `That is ${n} finished trades. What happened before doesn’t tell you what the next one will do.`;
}

// ——— the form ———

/** Months from today, or a day they pick. */
export type Hold = '1' | '3' | '6' | '12' | 'date';
export const HOLDS: { value: Hold; label: string }[] = [
  { value: '1', label: '1 month' },
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: '1 year' },
  { value: 'date', label: 'A date' },
];

/** What is typed so far. The length is kept rather than the day, so a draft from yesterday still means 3 months from today. */
export interface Draft {
  stock: Stock | null;
  amount: number | null;
  reason: string;
  hold: Hold | null;
  date: string;
  stop: number | null;
  target: number | null;
  limitUsd: number;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Today by the clock the market and the server go by, US Eastern, wherever they are. */
export function marketDay(ms = Date.now()): Date {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  return new Date(part.year, part.month - 1, part.day);
}
export const daysOn = (days: number, now = marketDay()) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
/** The last day, or '' until one is chosen. Jan 31 plus a month is the end of February. */
export function exitDay(d: Pick<Draft, 'hold' | 'date'>, now = marketDay()): string {
  if (!d.hold) return '';
  if (d.hold === 'date') return d.date;
  const month = now.getMonth() + Number(d.hold);
  const last = new Date(now.getFullYear(), month + 1, 0).getDate();
  return iso(new Date(now.getFullYear(), month, Math.min(now.getDate(), last)));
}

/** What still has to be filled in, and what can't be right. `close` is null when it couldn't be looked up. */
export function checkDraft(d: Draft, close: number | null, now = marketDay()): { needs: string[]; day: string; stop: string; target: string } {
  const day = exitDay(d, now);
  const outside = d.hold === 'date' && !!day && (day < daysOn(HOLD_DAYS.min, now) || day > daysOn(HOLD_DAYS.max, now));
  return {
    needs: [!d.stock && 'the stock', !d.amount && 'how much', d.reason.trim().length < REASON_CHARS.min && 'why you like it', !day && 'when you’d get out'].filter((x) => x !== false),
    day: outside ? 'Pick a day after today and within five years.' : '',
    stop: d.stop !== null && close !== null && d.stop >= close ? `This has to be below the last close, ${price(close)}.` : '',
    target: d.target !== null && close !== null && d.target <= close ? `This has to be above the last close, ${price(close)}.` : '',
  };
}

/** An earlier trade as a filled-in form. An exit day that has passed is left for them to choose again. */
export function draftFrom(t: Pick<TradeJob, 'stock' | 'amount' | 'reason' | 'exit' | 'limitUsd'>, now = marketDay()): Draft {
  const ahead = t.exit.date >= daysOn(HOLD_DAYS.min, now);
  return { stock: t.stock, amount: t.amount, reason: t.reason, hold: ahead ? 'date' : null, date: ahead ? t.exit.date : '', stop: t.exit.stop, target: t.exit.target, limitUsd: t.limitUsd };
}

/** "Out by Mar 24, 2027, or sooner if it falls to $120.00 or reaches $200.00" */
export function exitWords(e: Exit): string {
  const early = [e.stop !== null && `falls to ${price(e.stop)}`, e.target !== null && `reaches ${price(e.target)}`].filter(Boolean).join(' or ');
  return `Out by ${niceDate(e.date)}${early && `, or sooner if it ${early}`}`;
}

// ——— the page for one trade ———

export const isOver = (job: Pick<TradeJob, 'done'>) => job.done.includes('ready');

export interface StoryLine {
  step: Step;
  state: 'done' | 'now' | 'next';
  text: string;
}

/** The job told as a story: what happened, what is happening, and what comes next. */
export function storyOf(job: TradeJob): StoryLine[] {
  return STEPS.map((step) => {
    const state = job.done.includes(step) ? 'done' : job.step === step ? 'now' : 'next';
    return { step, state, text: say(job, step, state) };
  });
}

function say(job: TradeJob, step: Step, state: StoryLine['state']): string {
  const pick = (done: string, now: string, next: string) => (state === 'done' ? done : state === 'now' && job.status === 'working' ? now : next);
  switch (step) {
    case 'look': {
      const failed = [job.prices?.state === 'couldnt' && 'its past prices', job.papers?.state === 'couldnt' && 'the company’s papers'].filter((x) => x !== false);
      const what = job.stock.kind === 'fund' ? 'its past prices' : 'its past prices and the company’s papers';
      return pick(failed.length ? `Couldn’t look up ${and(failed)}` : `Looked up ${what}`, `Looking up ${what}`, `Look up ${what}`);
    }
    case 'claims':
      return pick(`Split your reasons into ${count(job.claims.length, 'claim')}`, 'Splitting your reasons into claims', 'Split your reasons into claims');
    case 'check': {
      const n = (v: Verdict) => job.claims.filter((c) => c.verdict === v).length;
      const found = [n('true') && `${n('true')} true`, n('false') && `${n('false')} false`, n('cant_tell') && `${n('cant_tell')} can’t tell`].filter((x) => typeof x === 'string');
      return pick(found.length ? `Checked each claim: ${found.join(', ')}` : 'No claims to check', 'Checking each claim against company papers and news', 'Check each claim against company papers and news');
    }
    case 'sums':
      return pick(job.odds ? `Worked out what you could lose, from ${count(job.odds.starts, 'past start')}` : 'Couldn’t work out what you could lose', 'Working out what you could lose', 'Work out what you could lose');
    case 'argue': {
      const by = job.cases.filter((c) => !c.couldnt).map((c) => c.by);
      return pick(by.length ? `${and(by)} argued that it loses money` : 'No AI could argue against it', 'Two rival AIs are each arguing that it loses money', 'Two rival AIs each argue that it loses money');
    }
    case 'judge': {
      const points = job.cases.flatMap((c) => c.points);
      return pick(job.judge ? `${and(judgesOf(job.judge).map((x) => x.by))} kept ${points.filter((p) => p.kept).length} of ${count(points.length, 'point')}` : 'Nobody could judge the points', 'Another AI is throwing out points with nothing behind them', 'Another AI throws out points with nothing behind them');
    }
    case 'ready':
      return pick('Finished', 'Getting the answer ready', 'You get the answer');
  }
}

/** A judge that also argued, said plainly. Null when every ruling is a separate opinion. */
export function sameJudge(judge: TradeJob['judge']): string | null {
  const all = judgesOf(judge);
  const both = all.filter((x) => !x.independent).map((x) => x.by);
  if (!both.length) return null;
  return both.length < all.length ? `${and(both)} also argued, so its rulings aren’t a separate opinion.` : `${and(both)} also argued, because no other AI was free. So this isn’t a separate opinion.`;
}

/** Everything that couldn't be looked up or done. "Looked and found nothing" isn't one of these. */
export function gapsIn(job: Pick<TradeJob, 'prices' | 'papers' | 'news' | 'cases' | 'judge' | 'done'>): { what: string; why: string }[] {
  const looked = ([['Its past prices', job.prices], ['The company’s papers', job.papers], ['Recent news', job.news]] as const).flatMap(([what, l]) => (l?.state === 'couldnt' ? [{ what, why: l.why }] : []));
  const rivals = job.cases.flatMap((c) => (c.couldnt ? [{ what: `${c.by}’s case against it`, why: c.couldnt }] : []));
  const judge = job.done.includes('judge') && !job.judge ? [{ what: 'A judge for the points', why: 'No AI was able to weigh them, so none of them counted.' }] : [];
  return [...looked, ...rivals, ...judge];
}

export const CASE_WORDS: Record<CaseName, { name: string; rule: string }> = {
  bad: { name: 'Bad', rule: 'One start in ten did worse than this.' },
  very_bad: { name: 'Very bad', rule: 'One start in fifty did worse than this.' },
  worst: { name: 'Worst', rule: 'The worst there was.' },
};

export interface BandRow {
  side: 'lost' | 'even' | 'made';
  label: string;
  /** Percent of all the starts. */
  share: number;
}
/** The bands of past results as rows of a picture, each one readable without it. */
export function bandRows(bands: Odds['bands']): BandRow[] {
  const all = bands.reduce((n, b) => n + b.count, 0) || 1;
  const size = (n: number) => pct(n).slice(0, -1);
  return bands.map(({ from, to, count: n }) => {
    const share = (n / all) * 100;
    if (to !== null && to <= 0) return { side: 'lost', label: from === null ? `More than ${pct(to)}` : `${size(to)} to ${pct(from)}`, share };
    if (from !== null && from >= 0) return { side: 'made', label: to === null ? `More than ${pct(from)}` : `${size(from)} to ${pct(to)}`, share };
    return { side: 'even', label: `${from === null ? 'Any loss' : `Down ${pct(from)}`} to ${to === null ? 'any gain' : `up ${pct(to)}`}`, share };
  });
}
/** A share of past starts. "100%" and "0%" are only for all of them and none. */
export const shareWords = (n: number) => (n > 0 && n < 1 ? 'under 1%' : n > 99 && n < 100 ? 'over 99%' : `${Math.round(n)}%`);

/** The most to put in so that the very bad case loses no more than `canLose`. Null when that case hardly lost anything, because then it sets no limit. */
export function mostToPutIn(canLose: number, veryBad: number): number | null {
  return veryBad > -1 ? null : Math.min(AMOUNT.max, Math.floor((canLose * 100) / -veryBad + 1e-6));
}

/** Only ordinary web addresses are ever made into links. */
export const webLink = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : undefined);
/** What the SEC's own names for papers mean. */
export const formWords = (form: string) => (/^(10-K|20-F|40-F)/.test(form) ? 'Yearly report' : /^10-Q/.test(form) ? 'Quarterly report' : `Report (${form})`);
