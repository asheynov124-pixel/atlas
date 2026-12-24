import { etDate } from '../duel/figures.js';
import { getRaw, getSettings, setRaw } from '../settings.js';
import { history, sources } from './market.js';
import { addDays, follow, isFollowed } from './maths.js';
import { getJob, listJobs, saveJob, type Job } from './store.js';
import { MARKET } from './types.js';

/**
 * Keeps score. Now and then it looks up what each stock has really done since its check. Only
 * free price look-ups, never an AI, and nothing at all while workflows are switched off.
 */

const HOUR = 3600_000;
/** Once an hour at most, this many stocks and the S&P 500 fund. */
const MOST = 4;
/** About twice a day for each trade. */
const GAP_MS = 11 * HOUR;
/** When a stock stops trading its prices stop too, so it isn't followed for ever. */
const GIVE_UP_DAYS = 30;
const TRY_AGAIN = 'The last try to look up its price didn’t work. It will be tried again.';

/** Given up only after a look that worked, however late: this may have been switched off for months. */
const givenUp = (j: Job) => etDate(j.score!.lookedAt ?? 0) > addDays(j.exit.date, GIVE_UP_DAYS) && j.score!.trouble !== TRY_AGAIN;
const waiting = (j: Job, now: number) => j.status === 'ready' && !!j.score && isFollowed(j.score) && now - (j.score.lookedAt ?? 0) >= GAP_MS && etDate(now) > j.score.from && !givenUp(j);

async function pass() {
  const now = sources.now();
  if (!getSettings().workflows.enabled || now - getRaw<number>('tradeLookedAt', 0) < HOUR) return;
  // The one looked up longest ago first, and every trade in the same stock together.
  const due = listJobs().filter((j) => waiting(j, now)).sort((a, b) => (a.score!.lookedAt ?? 0) - (b.score!.lookedAt ?? 0));
  if (!due.length) return;
  setRaw('tradeLookedAt', now);
  const signal = AbortSignal.timeout(5 * 60_000);
  const market = await history(MARKET, signal);
  for (const symbol of [...new Set(due.map((j) => j.stock.symbol))].slice(0, MOST)) {
    const h = market.state !== 'found' || symbol === MARKET ? market : await history(symbol, signal);
    for (const { id } of due.filter((j) => j.stock.symbol === symbol)) {
      // Deleted while the prices were coming in.
      if (!listJobs().some((j) => j.id === id)) continue;
      const job = getJob(id);
      const got = h.state === 'found' && market.state === 'found' && job.prices?.state === 'found' ? follow({ exit: job.exit, score: job.score!, answer: job.answer!, prices: job.prices.value }, h.value.bars, symbol === MARKET ? null : market.value.bars) : null;
      job.score = { ...job.score!, ...got, lookedAt: sources.now(), trouble: got ? null : market.state === 'found' && h.state !== 'couldnt' ? 'Its prices can’t be found any more. It may have been bought by another company or taken off its exchange.' : TRY_AGAIN };
      saveJob(job);
    }
  }
}

let ticking: Promise<void> | null = null;
export function tick(): Promise<void> {
  ticking ??= pass().finally(() => (ticking = null));
  return ticking;
}

let timer: NodeJS.Timeout | null = null;
export function startTrades() {
  if (timer) return;
  const go = () => void tick().catch((e) => console.error('[trade] score:', (e as Error).name));
  // Often enough to catch up soon after the machine has slept. Nearly every look finds nothing to do.
  timer = setInterval(go, 10 * 60_000);
  timer.unref();
  go();
}
