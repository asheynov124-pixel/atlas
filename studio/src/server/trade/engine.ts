import { etDate } from '../duel/figures.js';
import { steady } from '../factory/engine.js';
import { cancelRun, startRun, type RunHandle } from '../hub.js';
import { aiName, companyOf, completeJson, isLimit, LlmError, newPurse, otherCompany, plainError, resolveModel, troubleOf, withPurse, type Effort } from '../llm/index.js';
import { assertBudget } from '../llm/budget.js';
import { canonicalUrl } from '../research/search.js';
import { getSettings } from '../settings.js';
import { HttpError } from '../util.js';
import { ARGUE_SYSTEM, argueRequest, checkChangesIt, checkPoints, checkRulings, JUDGE_SYSTEM, judgeRequest, MAX_SEARCHES, SEARCH_SYSTEM, searchRequest } from './argue.js';
import { CHECK_SYSTEM, checkClaims, checkRequest, checkVerdicts, inPaperWords, leaveUnchecked, SPLIT_SYSTEM, splitRequest, withoutAmount } from './claims.js';
import { bestPieces, neutralSearches, readHeadlines, readNews, safeSearch, type Reading, type Unnumbered } from './evidence.js';
import { couldnt, found, history, nothing, quote, sources } from './market.js';
import { addDays, answerOf, cantCarryOn, daysBetween, isStale, newScore, oddsOf, oddsWords, pricesOf, priceWords, scorecardOf } from './maths.js';
import { lookUpPapers } from './papers.js';
import { createJob, deleteEvents, deleteFiles, deleteJob, forgetJobs, getJob, listJobs, readFile, saveFile, saveJob, UNREAD, type Job, type Rival } from './store.js';
import { AMOUNT, HOLD_DAYS, LIMIT_USD, MARKET, MAX_INTERRUPTIONS, REASON_CHARS, STEPS, type Exit, type ListTradesResponse, type Point, type Step, type TradeEvent, type TradeJob, type TradeSummary } from './types.js';

/**
 * "Kill my trade": prices and company papers → split the reasons into claims → check each one →
 * what could be lost → two rivals argue against it → a third judges → ready.
 *
 * It runs detached from any page and is saved after every step. The AIs only read, quote and
 * argue; every sum, the answer and the score are worked out by code in ./maths.ts. It never
 * places a trade, and the amount they give is never sent anywhere.
 */

interface Work {
  job: Job;
  run: RunHandle;
  signal: AbortSignal;
}

const working = new Map<string, { run: RunHandle; finished: Promise<void> }>();
const today = () => etDate(sources.now());

function tell(w: Work, message?: string) {
  if (message) w.job.message = message;
  noteSources(w.job);
  saveJob(w.job);
  w.run.emit({ type: 'job', step: w.job.step, message: w.job.message } satisfies TradeEvent);
}

function launch(job: Job, message?: string) {
  const run = startRun('trade', { refId: job.id, title: 'Kill my trade' });
  const w: Work = { job, run, signal: run.signal };
  Object.assign(job, { status: 'working', runId: run.id, pausedBy: null });
  // Old prices beside today's news would give an answer about a trade nobody can make any more.
  if (isStale(job, sources.now())) Object.assign(job, structuredClone(UNREAD));
  tell(w, message);
  const finished = work(w)
    .then(
      () => run.finish({ status: job.status }),
      (e) => stopWith(w, e),
    )
    .catch((e) => {
      console.error('[trade] could not wind down', job.id, (e as Error)?.name);
      run.fail(new Error('Something went wrong.'));
    })
    .finally(() => working.delete(job.id));
  working.set(job.id, { run, finished });
}

async function work(w: Work) {
  const { job } = w;
  const purse = newPurse(job.limitUsd, job.spentUsd, (spent) => {
    w.run.addCost(spent - job.spentUsd);
    job.spentUsd = spent;
    saveJob(job);
    w.run.emit({ type: 'spend', spentUsd: spent } satisfies TradeEvent);
  });
  await withPurse(purse, async () => {
    for (const step of STEPS) {
      if (job.done.includes(step)) continue;
      w.signal.throwIfAborted();
      job.step = step;
      await RUN[step](w);
      w.signal.throwIfAborted();
      job.done.push(step);
      job.interruptions = 0;
      if (step === 'ready') Object.assign(job, { status: 'ready', step: null });
      tell(w);
    }
  });
}

const RUN: Record<Step, (w: Work) => Promise<void> | void> = { look, claims, check, sums, argue, judge, ready };

const STOPPED = 'Stopped. Everything finished so far is kept.';
const NEW_CHECK = 'Start a new check with a new last day or new prices.';

/** Puts the job to rest after anything that cut the work short. */
function stopWith(w: Work, e: unknown) {
  const { job, run } = w;
  if (w.signal.aborted) Object.assign(job, { status: 'stopped', message: STOPPED });
  else if (isLimit(e)) {
    const month = troubleOf(e) === 'month_limit';
    job.pausedBy = month ? 'month' : 'job';
    job.status = 'paused';
    job.message = month
      ? `${plainError(e)} Everything finished so far is kept.`
      : `Paused before going over its $${job.limitUsd.toFixed(Number.isInteger(job.limitUsd) ? 0 : 2)} limit. About $${job.spentUsd.toFixed(2)} is spent (estimate), and the next step could cost more than what is left. Everything finished so far is kept.`;
  } else {
    // The companies' own error text can hold part of a key, so only our own mistakes are logged in full.
    if (!(e instanceof LlmError) && !(e instanceof HttpError)) console.error('[trade]', job.id, e);
    Object.assign(job, { status: 'failed', message: plainError(e) });
  }
  tell(w);
  if (job.status === 'failed') run.fail(new Error(job.message));
  else run.finish({ status: job.status });
}

// ——— asking an AI ———

interface AskFor {
  system: string;
  text: string;
  maxTokens: number;
  effort: Effort;
  /** Nobody from another company may step in for this one. */
  exact?: 'company';
}

/** One question to one AI, and which AI really answered. */
async function askOne(w: Work, model: string, q: AskFor): Promise<{ data: any; ref: string }> {
  let ref = model;
  const { data } = await steady(w.signal, 'The AI’s answer couldn’t be read. Please try again.', () =>
    completeJson({ model, system: q.system, messages: [{ role: 'user', parts: [{ type: 'text', text: q.text }] }], maxTokens: q.maxTokens, effort: q.effort, exact: q.exact, signal: w.signal, source: 'trade' }, (ev) => {
      if (ev.type === 'done' && ev.ref) ref = ev.ref;
    }),
  );
  return { data, ref };
}

/** Their own choice first, then one from another company if they allow that. A spending limit or Stop ends it at once. */
async function askReader(w: Work, q: AskFor) {
  const first = resolveModel('research');
  try {
    return await askOne(w, first, q);
  } catch (e) {
    const next = getSettings().autoSwitch && !isLimit(e) ? otherCompany(first) : null;
    if (w.signal.aborted || !next) throw e;
    tell(w, `${aiName(first)} couldn’t do this, so ${aiName(next)} is doing it instead.`);
    return askOne(w, next, q);
  }
}

// ——— what has been read ———

/** Puts something in the library under the next number, or adds to it when that page is there already. */
function keep(job: Job, r: Unnumbered): string {
  const { library } = job.hidden;
  const same = r.kind === 'news' ? library.find((x) => x.kind === 'news' && canonicalUrl(x.url!) === canonicalUrl(r.url!)) : undefined;
  if (same) {
    same.parts = [...new Set([...same.parts, ...r.parts])];
    return same.id;
  }
  const id = `S${library.length + 1}`;
  library.push({ id, ...r });
  return id;
}

/** Adds the parts of the long papers that are about these things, one paper at a time. */
function openPapers(job: Job, about: string[], each: number) {
  for (const r of job.hidden.library) {
    const text = r.kind === 'filing' ? readFile(job.id, r.id) : null;
    if (text) r.parts = [...new Set([...r.parts, ...bestPieces(text, about, each)])];
  }
}

/** Only what a quote on the page leads back to. */
function noteSources(job: Job) {
  const { library } = job.hidden;
  if (!library.length) return;
  const used = new Set([...job.claims, ...job.cases.flatMap((c) => c.points)].flatMap((x) => x.quotes.map((q) => q.source)));
  job.sources = library.filter((r) => used.has(r.id)).map(({ parts: _, ...s }) => s);
}

// ——— 1: prices, papers and accounts ———

async function look(w: Work) {
  const { job, signal } = w;
  // Free, so after a restart it simply starts over.
  Object.assign(job.hidden, { library: [], notes: [] });
  deleteFiles(job.id);
  tell(w, 'Looking up its prices.');
  const h = await history(job.stock.symbol, signal);
  job.prices = h.state === 'found' ? { ...h, value: pricesOf(h.value.bars) } : h;
  if (h.state === 'found' && job.prices.state === 'found') {
    const over = cantCarryOn(job, today());
    if (over) throw new HttpError(400, `${over} ${NEW_CHECK}`);
    saveFile(job.id, 'prices', JSON.stringify(h.value.bars));
    // There is nothing to compare that fund with but itself.
    const m = job.stock.symbol === MARKET ? null : await history(MARKET, signal);
    if (m?.state === 'found') saveFile(job.id, 'market', JSON.stringify(m.value.bars));
    else if (m) job.hidden.notes.push('The S&P 500 fund’s prices couldn’t be looked up, so there is nothing to compare with.');
    keep(job, { kind: 'prices', title: `${job.stock.symbol}: daily prices`, url: `https://finance.yahoo.com/quote/${encodeURIComponent(job.stock.symbol)}/history/`, publisher: 'Yahoo Finance, worked out by code', date: job.prices.value.date, weak: false, parts: [priceWords(job.prices.value)] });
  }
  tell(w, job.stock.kind === 'fund' ? undefined : 'Reading the company’s own papers.');
  const { papers, notes } = await lookUpPapers(job.stock, signal, ({ text, ...p }) => {
    const long = p.kind === 'filing';
    const id = keep(job, { ...p, parts: long ? [] : [text] });
    if (long) saveFile(job.id, id, text);
  });
  job.papers = papers;
  job.hidden.notes.push(...notes);
}

// ——— 2: split the reasons into claims ———

async function claims(w: Work) {
  const { job } = w;
  tell(w, 'Splitting your reasons into claims.');
  const reason = withoutAmount(job.reason, job.amount);
  const { data, ref } = await askReader(w, { system: SPLIT_SYSTEM, text: splitRequest(job.stock, reason), maxTokens: 8000, effort: 'low' });
  job.claims = checkClaims(data, reason);
  job.hidden.reader = ref;
}

// ——— 3: check each one ———

async function check(w: Work) {
  const { job, signal } = w;
  const { stock, hidden } = job;
  const facts = job.claims.filter((c) => c.kind === 'fact').map((c) => inPaperWords(c.text));
  if (!hidden.newsRead) {
    tell(w, 'Reading recent news.');
    const { pages, couldnt: why, unmatched } = await readNews(stock, neutralSearches(stock, job.claims.map((c) => c.text)), facts, 6, [], signal);
    const titles = await readHeadlines(stock, signal);
    const only = titles.length ? ' Only headlines were seen, and a headline can’t settle anything.' : '';
    job.news = pages.length ? found(pages.length) : why ? couldnt(why + only) : nothing(`${unmatched ? 'News pages were found, but none was both recent and clearly about this company.' : 'No recent news page about it was found.'}${only}`);
    for (const p of [...pages, ...titles]) keep(job, p);
    hidden.newsRead = true;
    saveJob(job);
  }
  if (!facts.length) return;
  tell(w, 'Checking each claim against what was read.');
  openPapers(job, facts, 2);
  const shown = hidden.library.filter((r) => r.parts.length);
  if (!shown.length) {
    job.claims = leaveUnchecked(job.claims, 'There was nothing to check this against.');
    return;
  }
  try {
    const { data, ref } = await askReader(w, { system: CHECK_SYSTEM, text: checkRequest(stock, today(), job.claims.filter((c) => c.kind === 'fact'), shown), maxTokens: 12_000, effort: 'medium' });
    job.claims = checkVerdicts(data, job.claims, shown);
    hidden.reader = ref;
  } catch (e) {
    // The rest can still find a reason not to buy.
    if (signal.aborted || isLimit(e)) throw e;
    job.claims = leaveUnchecked(job.claims, 'No AI could check this.');
  }
}

// ——— 4: what could be lost ———

function sums(w: Work) {
  const { job } = w;
  tell(w, 'Working out what could be lost.');
  const bars = readFile(job.id, 'prices');
  if (job.prices?.state !== 'found' || !bars) return;
  const market = readFile(job.id, 'market');
  job.odds = oddsOf(JSON.parse(bars), market && JSON.parse(market), job.prices.value, job.exit);
  const prices = job.hidden.library.find((r) => r.kind === 'prices');
  if (prices && job.odds) prices.parts = [priceWords(job.prices.value), oddsWords(job.odds)];
}

// ——— 5: two rivals argue against it ———

/** What the long papers are searched for, whatever the claims are. */
const RISKS = [
  'substantial doubt about ability to continue as a going concern need additional funding',
  'history of net losses may not achieve or maintain profitability',
  'a small number of customers account for a significant portion of revenue loss of customer',
  'dilution issue additional shares stock-based compensation stockholders',
  'indebtedness repay notes covenants interest liquidity',
  'legal proceedings lawsuit investigation regulatory',
  'competitors intense competition lower prices market share',
  'revenue decreased declined slower growth compared to prior year',
];

/** Two companies that didn't check the claims. The one that did only argues when there aren't enough others, and the page says so. */
function pickRivals(reader: string): Rival[] {
  const verifier = resolveModel('verifier');
  const first = companyOf(verifier) === companyOf(reader) ? otherCompany(reader, { want: 'strong' }) : verifier;
  const second = first && otherCompany(reader, { want: 'strong', avoid: [companyOf(first)] });
  return [first, second ?? reader].filter((ref) => ref !== null).map((ref, i) => ({ ref, side: 'AB'[i], searched: null, finds: [] }));
}

async function argue(w: Work) {
  const { job } = w;
  const { hidden } = job;
  if (!hidden.rivals.length) {
    openPapers(job, RISKS, 1);
    hidden.rivals = pickRivals(hidden.reader ?? resolveModel('research'));
  }
  const names = hidden.rivals.map((r) => aiName(r.ref));
  tell(w, `${names.join(' and ')} ${names.length > 1 ? 'are each' : 'is'} building the case against it.`);
  const own = new Set(hidden.rivals.flatMap((r) => r.finds));
  const shared = hidden.library.filter((r) => r.parts.length && !own.has(r.id));
  // Both are waited for, so one that hits a limit never leaves the other spending unseen.
  const results = await Promise.allSettled(hidden.rivals.map((r) => argueOne(w, r, shared, names)));
  w.signal.throwIfAborted();
  for (const r of results) if (r.status === 'rejected') throw r.reason;
}

/** One side: choose searches, let code do them, then argue. Saved after each part, so a restart doesn't pay twice. */
async function argueOne(w: Work, rival: Rival, shared: Reading[], names: string[]) {
  const { job, signal } = w;
  const { stock, hidden } = job;
  const by = aiName(rival.ref);
  if (job.cases.some((c) => c.by === by)) return;
  let points: Point[] = [];
  let thrownOut = 0;
  let trouble: string | null = null;
  try {
    if (!rival.asked) {
      const asked = await askOne(w, rival.ref, { system: SEARCH_SYSTEM, text: searchRequest(stock, job.claims), maxTokens: 4000, effort: 'low', exact: 'company' }).catch((e) => {
        // An answer that can't be read only costs it its searches.
        if (e instanceof HttpError) return null;
        throw e;
      });
      const own = `${job.reason} ${job.claims.map((c) => c.text).join(' ')}`;
      const raw = Array.isArray(asked?.data?.searches) ? asked.data.searches : [];
      rival.asked = [...new Set(raw.slice(0, MAX_SEARCHES).map((q: unknown) => safeSearch(q, stock, own)))].filter((q): q is string => !!q);
      saveJob(job);
    }
    if (!rival.searched) {
      const searches = rival.asked;
      const { pages } = searches.length ? await readNews(stock, searches, searches, 4, shared.map((r) => r.url ?? ''), signal) : { pages: [] };
      rival.finds = pages.map((p) => keep(job, p));
      rival.searched = searches;
      saveJob(job);
    }
    const shown = [...shared, ...hidden.library.filter((r) => rival.finds.includes(r.id))];
    let problem: string | null = null;
    // A second try when everything had to be thrown out.
    for (let i = 0; i < 2 && !points.length && shown.length; i++) {
      const { data } = await askOne(w, rival.ref, { system: ARGUE_SYSTEM, text: argueRequest(stock, today(), job.exit, job.claims, shown, problem), maxTokens: 10_000, effort: 'medium', exact: 'company' });
      const got = checkPoints(data, rival.side, job.claims, shown);
      points = got.points;
      thrownOut += got.thrownOut;
      problem = 'None of the points in your last answer had a quote that is really in the sources, with only the numbers in it. Copy quotes exactly.';
    }
  } catch (e) {
    if (signal.aborted || isLimit(e)) throw e;
    trouble = `${by} couldn’t argue against it. ${plainError(e)}`;
  }
  if (!points.length) trouble ??= thrownOut ? `Everything ${by} said was thrown out, because it wasn’t really in a source.` : `${by} didn’t come up with a point.`;
  job.cases.push({ by, searched: rival.searched ?? [], points, thrownOut, couldnt: trouble });
  job.cases.sort((a, b) => names.indexOf(a.by) - names.indexOf(b.by));
  tell(w);
}

// ——— 6: a third one judges ———

async function judge(w: Work) {
  const { job } = w;
  const { library, rivals } = job.hidden;
  const points = () => job.cases.flatMap((c) => c.points);
  if (!points().length) return;
  const reader = job.hidden.reader ?? resolveModel('research');
  const arguing = rivals.map((r) => companyOf(r.ref));
  const others = [reader, otherCompany(reader, { want: 'strong', avoid: arguing })].filter((m) => m !== null && !arguing.includes(companyOf(m))) as string[];
  // Someone who also argued only judges when nobody else can, and the page says so.
  const models = [...others, ...rivals.map((r) => r.ref).reverse()];
  // Whoever ruled on some of them before a pause goes on with the rest.
  const before = models.findIndex((m) => aiName(m) === job.judge?.by.split(' and ').at(-1));
  if (before > 0) models.unshift(...models.splice(before, 1));
  for (const model of models) {
    tell(w, `${aiName(model)} is judging each point.`);
    let helped = false;
    try {
      // A second try for any point it left out.
      for (let i = 0; i < 2; i++) {
        const open = points().filter((p) => p.kept === null);
        if (!open.length) break;
        const text = judgeRequest(job.stock, today(), job.exit, job.claims, open, library);
        const { data } = await askOne(w, model, { system: JUDGE_SYSTEM, text, maxTokens: 10_000, effort: 'medium', exact: 'company' });
        const ruled = checkRulings(data, open, library);
        for (const c of job.cases) c.points = c.points.map((p) => ruled.find((r) => r.id === p.id) ?? p);
        job.hidden.suggested ??= checkChangesIt(data, text);
        if (ruled.some((p) => p.kept !== null)) {
          const by = aiName(model);
          const separate = !arguing.includes(companyOf(model));
          job.judge = job.judge && !job.judge.by.split(' and ').includes(by) ? { by: `${job.judge.by} and ${by}`, independent: job.judge.independent && separate } : job.judge ?? { by, independent: separate };
          helped = true;
        }
        saveJob(job);
      }
    } catch (e) {
      // Its rulings so far are saved, so with a higher limit it goes on with the rest.
      if (w.signal.aborted || isLimit(e)) throw e;
    }
    if (helped || points().every((p) => p.kept !== null)) return;
  }
}

// ——— 7: ready ———

function ready({ job }: Work) {
  noteSources(job);
  job.answer = answerOf({ ...job, suggested: job.hidden.suggested, notes: job.hidden.notes, today: today() });
  job.score = job.prices?.state === 'found' ? newScore(today(), job.exit, job.prices.value) : null;
  job.message = 'Finished.';
  // Everything shown is in the job itself, so the long papers and prices can go.
  job.hidden = { library: [], rivals: [], suggested: null, notes: [] };
  deleteFiles(job.id);
}

// ——— what the endpoints call ———

const view = ({ hidden: _, ...job }: Job): TradeJob => job;

function assertOn() {
  if (!getSettings().workflows.enabled) throw new HttpError(403, 'Workflows are switched off in Settings.');
}

/** Says so straight away, instead of starting work that pauses at once. */
function assertMonth() {
  try {
    assertBudget();
  } catch (e) {
    throw new HttpError(402, plainError(e));
  }
}

const isNumber = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function readLimit(v: unknown): number {
  if (!isNumber(v, LIMIT_USD.min, LIMIT_USD.max)) throw new HttpError(400, `Choose a spending limit from $${LIMIT_USD.min} to $${LIMIT_USD.max}.`);
  return Math.round(v * 100) / 100;
}

/** Not February 31. */
const isDay = (s: string) => !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;

function readExit(raw: any): Exit {
  const date = typeof raw?.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(raw.date) && isDay(raw.date) ? raw.date : null;
  if (!date || !isNumber(daysBetween(today(), date), HOLD_DAYS.min, HOLD_DAYS.max)) throw new HttpError(400, 'Choose the last day you’d hold it: from tomorrow to five years from now.');
  const price = (v: unknown, name: string) => {
    if (v === null || v === undefined) return null;
    if (!isNumber(v, 0.0001, 10_000_000)) throw new HttpError(400, `The ${name} has to be a price in dollars.`);
    return v;
  };
  return { date, stop: price(raw.stop, 'price to sell at a loss'), target: price(raw.target, 'price to sell at a gain') };
}

export async function startJob(body: any): Promise<string> {
  assertOn();
  const { amount } = body ?? {};
  if (!isNumber(amount, AMOUNT.min, AMOUNT.max)) throw new HttpError(400, `The amount has to be from $${AMOUNT.min} to $${AMOUNT.max.toLocaleString('en-US')}.`);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < REASON_CHARS.min) throw new HttpError(400, 'Say why you like it, in a sentence or two.');
  if (reason.length > REASON_CHARS.max) throw new HttpError(400, `That is too long. Keep your reasons under ${REASON_CHARS.max.toLocaleString('en-US')} letters.`);
  const exit = readExit(body.exit);
  const limitUsd = body.limitUsd == null ? LIMIT_USD.default : readLimit(body.limitUsd);
  assertMonth();
  const { stock, close } = await quote(body.symbol);
  if (exit.stop !== null && exit.stop >= close) throw new HttpError(400, `The price to sell at a loss has to be below the last price, $${close.toFixed(2)}.`);
  if (exit.target !== null && exit.target <= close) throw new HttpError(400, `The price to sell at a gain has to be above the last price, $${close.toFixed(2)}.`);
  // That can take a while, and either of these can have changed meanwhile.
  assertOn();
  assertMonth();
  // The same trade sent twice, by a reload while it was waiting, is one check.
  const same = listJobs().find((j) => j.status === 'working' && working.has(j.id) && j.stock.symbol === stock.symbol && j.amount === amount && j.reason === reason && JSON.stringify(j.exit) === JSON.stringify(exit));
  if (same) return same.id;
  const before = typeof body.againOf === 'string' ? listJobs().find((j) => j.id === body.againOf) : undefined;
  const job = createJob({ stock, amount, reason, exit, limitUsd, againOf: before?.stock.symbol === stock.symbol ? before.id : null });
  launch(job);
  return job.id;
}

export function overview(): ListTradesResponse {
  const jobs = listJobs();
  const now = today();
  const again = new Set(jobs.map((j) => j.againOf));
  const trades = jobs.map(({ id, stock, amount, exit, status, message, runId, spentUsd, limitUsd, score, answer: a, createdAt, updatedAt }): TradeSummary => ({
    id, stock, amount, exit, status, message, runId, spentUsd, limitUsd, score, createdAt, updatedAt,
    answer: a && { kind: a.kind, title: a.title, lookAgain: a.lookAgain },
    due: !!a && a.lookAgain.date <= now && !score?.end && exit.date >= now && !again.has(id),
  }));
  return { trades, card: scorecardOf(trades) };
}

export const readJob = (id: string) => view(getJob(id));

/** Stops the work and waits for it to wind down, but never keeps them waiting long. */
export async function stopJob(id: string): Promise<TradeJob> {
  const job = getJob(id);
  const live = working.get(id);
  if (live) {
    live.run.emit({ type: 'job', step: job.step, message: 'Stopping.' } satisfies TradeEvent);
    cancelRun(live.run.id);
    await Promise.race([live.finished, new Promise((r) => setTimeout(r, 8000).unref())]);
  } else if (job.status === 'working' || job.status === 'paused') {
    Object.assign(job, { status: 'stopped', message: STOPPED });
    saveJob(job);
  }
  return view(job);
}

export function continueJob(id: string, body: any): TradeJob {
  assertOn();
  const job = getJob(id);
  const limit = body?.limitUsd == null ? null : readLimit(body.limitUsd);
  if (job.status === 'ready') throw new HttpError(409, 'This one is already finished.');
  if (job.status === 'working') throw new HttpError(409, 'It is already working.');
  // Stop was pressed a moment ago and the last call hasn't let go yet.
  if (working.has(id)) throw new HttpError(409, 'It is still stopping. Try again in a moment.');
  const over = cantCarryOn(job, today());
  if (over) throw new HttpError(400, `${over} ${NEW_CHECK}`);
  assertMonth();
  if (job.pausedBy === 'job' && (limit ?? 0) <= job.limitUsd) throw new HttpError(400, job.limitUsd >= LIMIT_USD.max ? `This has reached $${LIMIT_USD.max}, the most one check can spend.` : 'Choose a higher limit to carry on.');
  if (limit !== null) job.limitUsd = Math.max(limit, job.limitUsd);
  job.interruptions = 0;
  launch(job, 'Carrying on.');
  return view(job);
}

export async function removeJob(id: string) {
  const live = working.get(id);
  await stopJob(id);
  deleteJob(id);
  // A call that wouldn't let go in time still has a last word to say.
  if (live && working.has(id)) void live.finished.then(() => deleteEvents(live.run.id));
}

/** Called once when the server starts: carry on with checks a restart cut off, from their last finished step. */
export function resumeTradeJobs() {
  forgetJobs();
  for (const { id } of listJobs().filter((j) => j.status === 'working').reverse()) {
    const job = getJob(id);
    job.interruptions++;
    const over = cantCarryOn(job, today());
    if (getSettings().workflows.enabled && job.interruptions < MAX_INTERRUPTIONS && !over) launch(job, 'Carrying on after a restart.');
    else {
      const why = over ? `${over} So this has stopped.` : job.interruptions >= MAX_INTERRUPTIONS ? `This was cut off ${job.interruptions} times at the same step, so it has stopped.` : 'Workflows are switched off in Settings, so this has stopped.';
      Object.assign(job, { status: 'stopped', message: `${why} Everything finished so far is kept.` });
      saveJob(job);
    }
  }
}
