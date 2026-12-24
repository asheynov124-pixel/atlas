/**
 * The shared contract for "Kill my trade": the saved job, what the pages show, and the JSON each
 * endpoint takes and returns. Types and limits only, so the web app can import it.
 *
 * It tries to talk the owner out of buying a stock before any money goes in. The AIs only split up
 * the reasons, read sources and argue. Every sum, the answer and the score are worked out by code.
 * It never places a trade. The amount they give is never sent to an AI or a search engine.
 */

/** The fund everything is compared with: it follows the S&P 500. */
export const MARKET = 'SPY';

// ——— where something came from ———

/** 'filing': the company's own papers at the SEC. 'accounts': figures taken from those papers. 'prices': worked out by code from daily prices. */
export type SourceKind = 'filing' | 'accounts' | 'prices' | 'news';

/** One thing that was really read. Every quote and every point leads back to one of these. */
export interface Source {
  /** "S1", "S2"… as the AIs were shown it. */
  id: string;
  kind: SourceKind;
  title: string;
  /** Null only when there is no page to open. */
  url: string | null;
  /** E.g. "SEC filing", "Reuters". */
  publisher: string;
  /** YYYY-MM-DD, or null when the page doesn't say. */
  date: string | null;
  /** A forum, a promotion, a page with no date or a site nobody vouches for. It can back up a point but never decide the answer alone. */
  weak: boolean;
}

/** Whole sentences, confirmed by code to be in that source. */
export interface Quote {
  source: string;
  text: string;
}

/** One lookup. "Couldn't look" and "nothing there" are different answers and are never mixed up. */
export type Looked<T> =
  | { state: 'found'; value: T; at: number }
  /** `why` is one plain sentence, e.g. "Funds don't file company accounts." */
  | { state: 'nothing'; why: string; at: number }
  | { state: 'couldnt'; why: string; at: number };

// ——— what they give ———

export const LIMIT_USD = { default: 2, min: 1, max: 10 } as const;
/** After this many interruptions of the same step, the job stops and says so. */
export const MAX_INTERRUPTIONS = 3;
/** Carried on later than this, a check starts over, because its prices, papers and news are out of date. */
export const FRESH_DAYS = 3;
export const AMOUNT = { min: 1, max: 100_000_000 } as const;
export const REASON_CHARS = { min: 10, max: 4000 } as const;
/** How far off the last day can be, in days from today. */
export const HOLD_DAYS = { min: 1, max: 1826 } as const;

/** When they'd get out: the last day, and earlier if a closing price reaches either of these. */
export interface Exit {
  /** YYYY-MM-DD */
  date: string;
  /** Dollars a share. Below today's price. */
  stop: number | null;
  /** Dollars a share. Above today's price. */
  target: number | null;
}

export interface Stock {
  /** As Yahoo writes it, e.g. "BRK-B". */
  symbol: string;
  name: string;
  kind: 'stock' | 'fund';
  /** E.g. "NASDAQ". */
  exchange: string;
}

// ——— the job ———

/** The job is saved after every step, and a restart carries on from the first unfinished one. */
export type Step =
  /** Prices, company papers and accounts. No AI. */
  | 'look'
  /** An AI splits the reasons into claims. */
  | 'claims'
  /** Each claim is checked against papers and news. */
  | 'check'
  /** Code works out what could be lost. */
  | 'sums'
  /** Two rival AIs each look for evidence and argue that this loses money. */
  | 'argue'
  /** A third throws out what isn't backed up. */
  | 'judge'
  | 'ready';
export const STEPS: Step[] = ['look', 'claims', 'check', 'sums', 'argue', 'judge', 'ready'];

export type JobStatus =
  | 'working'
  /** At the job's spending limit or the monthly one. Finished work is kept. */
  | 'paused'
  /** They pressed Stop. "Carry on" picks up where it left off. */
  | 'stopped'
  | 'failed'
  | 'ready';

/** Who judged, e.g. "ChatGPT". `independent` is false when it also argued, because too few companies have a working key. */
export interface Judge {
  by: string;
  independent: boolean;
}

export interface TradeJob {
  id: string;
  stock: Stock;
  /** Dollars. */
  amount: number;
  reason: string;
  exit: Exit;
  status: JobStatus;
  /** The step under way or next, and the ones already finished. */
  step: Step | null;
  done: Step[];
  /** One plain sentence about what is happening or what happened. */
  message: string;
  /** The live or latest run: progress comes from /api/runs/:id/events. */
  runId: string | null;
  interruptions: number;
  limitUsd: number;
  pausedBy: 'job' | 'month' | null;
  /** Estimate. */
  spentUsd: number;
  prices: Looked<Prices> | null;
  /** The company's papers at the SEC. */
  papers: Looked<Papers> | null;
  /** Whether the news could be searched. `value` is how many pages were read. */
  news: Looked<number> | null;
  /** Only the sources that something shown on the page rests on. */
  sources: Source[];
  claims: Claim[];
  odds: Odds | null;
  cases: RivalCase[];
  /** Who judged. `also` is whoever ruled on the rest when the first couldn't go on after a pause. */
  judge: (Judge & { also?: Judge[] }) | null;
  /** Null until 'ready'. Worked out by code. */
  answer: Answer | null;
  /** Null until 'ready', or when there are no prices to follow. */
  score: Score | null;
  /** The earlier check this one looks at again, if any. */
  againOf: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Prices {
  /** The last finished trading day, YYYY-MM-DD, and its closing price. The stop and target are held against this. */
  date: string;
  close: number;
  /** First day of the history used. */
  from: string;
  /** Percent, dividends counted. Null when the stock is too new. */
  pastYearPct: number | null;
  yearHigh: number;
  yearLow: number;
  /** Its deepest falls from a high, deepest first, up to three that don't overlap. `pct` is below zero, e.g. -45. */
  falls: { from: string; to: string; pct: number }[];
}

export interface Papers {
  /** As the SEC has it. */
  company: string;
  /** Things the company had to announce that a buyer would want to know, newest first. Read from the papers' own type codes, not by an AI. */
  flags: Flag[];
  /** The last yearly and quarterly reports that were read. */
  reports: { form: string; date: string; url: string }[];
  /** Estimate, from when it reported last year. */
  nextReport: string | null;
}
export interface Flag {
  /** YYYY-MM-DD */
  date: string;
  /** One plain sentence, e.g. "It said its past accounts can't be relied on." */
  text: string;
  url: string;
  serious: boolean;
}

// ——— the claims ———

export type Verdict = 'true' | 'false' | 'cant_tell';
export const MAX_CLAIMS = 6;

export interface Claim {
  id: string;
  /** One plain sentence. */
  text: string;
  /** The owner's own words it came from, confirmed by code. */
  from: string;
  /** 'forecast': about the future, so nobody can check it yet. 'opinion': a feeling. Both are always "can't tell". */
  kind: 'fact' | 'forecast' | 'opinion';
  /** The trade rests on it: if this is false the reason is gone. */
  key: boolean;
  /** Null until checked. */
  verdict: Verdict | null;
  /** One or two plain sentences. */
  why: string;
  /** Never empty for 'true' or 'false'. */
  quotes: Quote[];
}

// ——— what could be lost ———

export type CaseName = 'bad' | 'very_bad' | 'worst';
/**
 * What would have happened to someone who bought on each past day and followed the same exit
 * (last day, stop, target), at closing prices with dividends counted.
 */
export interface Odds {
  /** Starting days counted, and the first and last of them. They overlap, so they aren't separate tests. */
  starts: number;
  from: string;
  to: string;
  /** Trading days held at most. */
  days: number;
  /**
   * Percent gained or lost. 'bad' is the result one start in ten did worse than, 'very_bad' one
   * in fifty, 'worst' the worst there was. Can be above zero.
   */
  results: Record<CaseName, number>;
  /** The day someone would have bought for the worst one. */
  worstStart: string;
  middle: number;
  /** Share of starts that lost money, in percent. */
  losingPct: number;
  /** The same starts and days in a fund that follows the S&P 500, and the share of starts where that did better. Null when it couldn't be looked up. */
  market: { middle: number; betterPct: number } | null;
  /** For a picture: how many starts ended in each band of results, in order. `to` is null for the last one, `from` for the first. */
  bands: { from: number | null; to: number | null; count: number }[];
  /** With a stop: how often it would have sold, and the worst it sold at, below the stop because prices jump overnight. `worst` is percent from the buying price, to set beside the stop's own. */
  stop: { hitPct: number; worst: number } | null;
  /** The history is too short to say much: under two years, or under four separate stretches as long as this trade. */
  thin: string | null;
}

// ——— the case against ———

export interface RivalCase {
  /** The company, e.g. "Gemini". */
  by: string;
  /** What it searched for. */
  searched: string[];
  /** Strongest first. */
  points: Point[];
  /** Points code threw out before the judge saw them: no source, words that weren't there, or numbers from nowhere. */
  thrownOut: number;
  /** Set when this AI couldn't do it. One plain sentence. */
  couldnt: string | null;
}
export interface Point {
  id: string;
  /** One or two plain sentences. */
  text: string;
  /** Never empty. */
  quotes: Quote[];
  /** Null until judged. */
  kept: boolean | null;
  /** How much it matters if kept: enough alone to not buy, a real worry, or small. */
  weight: 'breaks' | 'worry' | 'small' | null;
  /** The judge's reason, one plain sentence. */
  ruling: string | null;
  /** The claim it goes against, if any. */
  against: string | null;
}

// ——— the answer ———

export type AnswerKind = 'killed' | 'survived' | 'cant_tell';
export interface Answer {
  kind: AnswerKind;
  /** "Killed", "Survived" or "Can't tell", with a few words more. */
  title: string;
  /** One to three plain sentences. */
  why: string;
  /** The one fact that would change it. */
  changesIt: string;
  /** YYYY-MM-DD and why that day, e.g. "About when the next results come out (estimate)." */
  lookAgain: { date: string; why: string };
  /** What it couldn't look up or had to guess. */
  cautions: string[];
}

// ——— the score ———

export interface Score {
  /** The day the answer was given. */
  from: string;
  /**
   * Where it counts from: the first closing price on or after that day, so that nothing the AIs could
   * already have read about counts. Null until there is one.
   */
  start: { date: string; close: number } | null;
  /** Each fixed look, oldest first: a week, a month, three months, and the end. `result` is null until that day has passed. */
  checks: { label: string; date: string; result: ScoreResult | null }[];
  /** The latest closing price, before or at the end. */
  latest: (ScoreResult & { date: string }) | null;
  /** Set once the trade would be over. */
  end: { how: 'date' | 'stop' | 'target'; date: string; result: ScoreResult; /** Killed and it lost money, or survived and it made money. Null for "can't tell", or when the market never opened in between. */ right: boolean | null } | null;
  /** When prices were last looked up, and why the last try failed. */
  lookedAt: number | null;
  trouble: string | null;
}
export interface ScoreResult {
  /** Percent gained or lost since the start, dividends counted. */
  pct: number;
  /** The S&P 500 fund over the same days. */
  marketPct: number | null;
}

/** All finished trades together. */
export interface Scorecard {
  killed: { over: number; lostMoney: number; /** What the killed ones would have made or lost, in dollars. */ usd: number };
  survived: { over: number; madeMoney: number; usd: number };
  cantTell: { over: number; usd: number };
  /** Still being followed. */
  open: number;
}

// ——— events and endpoints, all under /api/trade ———

/** What a job's run sends on /api/runs/:id/events, besides the usual 'end'. */
export type TradeEvent =
  /** The job changed: fetch GET /:id again. */
  | { type: 'job'; step: Step | null; message: string }
  /** Estimate. */
  | { type: 'spend'; spentUsd: number };

export interface TradeSummary extends Pick<TradeJob, 'id' | 'stock' | 'amount' | 'exit' | 'status' | 'message' | 'runId' | 'spentUsd' | 'limitUsd' | 'score' | 'createdAt' | 'updatedAt'> {
  answer: Pick<Answer, 'kind' | 'title' | 'lookAgain'> | null;
  /** The look-again day has come, the trade isn't over, and it hasn't been checked again since. */
  due: boolean;
}

/** GET / */
export interface ListTradesResponse {
  trades: TradeSummary[];
  card: Scorecard;
}
/** GET /find?q=pal. Free, no AI. US-listed stocks and funds only. */
export interface FindResponse {
  stocks: Stock[];
}
/** GET /quote/:symbol. The last closing price, so a stop or target can be checked while typing. 404 when it isn't one we can check. */
export interface QuoteResponse {
  stock: Stock;
  date: string;
  close: number;
}
/** POST / */
export interface StartTradeRequest {
  symbol: string;
  amount: number;
  reason: string;
  exit: Exit;
  limitUsd?: number;
  againOf?: string;
}
export interface StartTradeResponse {
  id: string;
}
/** POST /:id/continue: "Carry on" or a higher limit. */
export interface ContinueTradeRequest {
  limitUsd?: number;
}
/** GET /:id, POST /:id/stop and POST /:id/continue. DELETE /:id returns { ok: true }. */
export interface TradeResponse {
  trade: TradeJob;
}
