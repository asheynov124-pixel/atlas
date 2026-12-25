import { AsyncLocalStorage } from 'node:async_hooks';
import { budgetRemaining, monthLimit } from './budget.js';
import { LlmError } from './types.js';

/**
 * A spending cap for one job. Everything started inside `withPurse` pays from it: each AI call,
 * including every step of an agent loop and calls made side by side, sets aside the most it
 * could cost before it starts and hands back what it didn't use.
 *
 * Unlike the agent loop's own budget, 0 here means "nothing left", never "no limit".
 *
 * Every call, in a job or not, sets money aside from what is left of the month in the same way.
 */
export interface Purse {
  limitUsd: number;
  spentUsd: number;
  reservedUsd: number;
  /**
   * Two pieces of work share this purse at once. A call that can't get all it asked for then waits for money the other
   * one has only set aside, instead of stopping or being cut short over money that is about to come back.
   */
  shared?: boolean;
  /** Told when such a wait begins and ends, in the context of the work that waits. */
  onWait?: (waiting: boolean) => void;
  /** Called after each paid call so the job can save its running total. */
  onSpend?: (spentUsd: number) => void;
}

const store = new AsyncLocalStorage<Purse>();

/** Long enough for a whole file and the thinking before it. With money for one full-length reply but not two, both sides get this instead of taking turns. */
const ROOMY_OUTPUT_TOKENS = 32_000;

/** Shorter replies than this aren't worth paying for, so the job pauses instead. */
const MIN_OUTPUT_TOKENS = 1000;

export function newPurse(limitUsd: number, spentUsd = 0, onSpend?: (spentUsd: number) => void): Purse {
  if (!(Number.isFinite(limitUsd) && limitUsd >= 0 && Number.isFinite(spentUsd) && spentUsd >= 0)) throw new Error('A job needs a spending limit in dollars.');
  return { limitUsd, spentUsd, reservedUsd: 0, onSpend };
}

export function withPurse<T>(purse: Purse, fn: () => Promise<T>): Promise<T> {
  return store.run(purse, fn);
}

export const currentPurse = () => store.getStore();

export interface Hold {
  /** The reply length the money left can cover, at most what was asked for. */
  maxTokens: number;
  settle(costUsd: number): void;
}

/** Set aside for the month by every call under way. */
let monthReserved = 0;

/** Calls waiting for money to come back to their purse. */
const waiting = new Map<Purse, Set<() => void>>();

function moneyBack(purse: Purse, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const queue = waiting.get(purse) ?? new Set();
    waiting.set(purse, queue);
    const go = () => {
      queue.delete(go);
      if (!queue.size) waiting.delete(purse);
      signal?.removeEventListener('abort', go);
      resolve();
    };
    queue.add(go);
    signal?.addEventListener('abort', go, { once: true });
  });
}

function wake(purse: Purse) {
  for (const go of [...(waiting.get(purse) ?? [])]) go();
}

/** From now on only one piece of work uses this purse, so nothing in it is kept back for another. */
export function stopSharing(purse: Purse) {
  purse.shared = false;
  wake(purse);
}

/** `reserve`, except that in a shared purse it waits while the other piece of work holds money this call needs. */
export async function reserveInTurn(purse: Purse | undefined, price: [number, number], inputTokens: number, maxTokens: number, thinkingTokens = 0, signal?: AbortSignal): Promise<Hold> {
  let waited = false;
  let tokens = maxTokens;
  try {
    while (purse?.shared) {
      signal?.throwIfAborted();
      const cost = (n: number) => ((inputTokens * price[0] + (thinkingTokens + n) * price[1]) / 1e6) * (1 - 1e-9);
      const left = Math.min(purse.limitUsd - purse.spentUsd - purse.reservedUsd, (budgetRemaining() ?? Infinity) - monthReserved);
      tokens = 2 * cost(maxTokens) <= left ? maxTokens : Math.min(maxTokens, ROOMY_OUTPUT_TOKENS);
      if (cost(tokens) <= left || !(purse.reservedUsd > 0)) break;
      if (!waited) purse.onWait?.(true);
      waited = true;
      await moneyBack(purse, signal);
    }
  } finally {
    if (waited) purse?.onWait?.(false);
  }
  signal?.throwIfAborted();
  // The other one may have finished meanwhile, and then there is nobody to leave anything for.
  return reserve(purse, price, inputTokens, purse?.shared ? tokens : maxTokens, thinkingTokens);
}

/** Set money aside for one call, or throw when the job's or the month's limit is reached. `price` is USD per 1M tokens in/out. `thinkingTokens` is for companies that bill thinking on top of the reply length. */
export function reserve(purse: Purse | undefined, price: [number, number], inputTokens: number, maxTokens: number, thinkingTokens = 0): Hold {
  const input = (inputTokens * price[0] + thinkingTokens * price[1]) / 1e6;
  /** The reply length this much money covers, or 0 when it is too short to be worth paying for. */
  const affords = (left: number) => {
    const tokens = left <= 0 || input > left ? 0 : price[1] > 0 ? Math.min(maxTokens, Math.floor(((left - input) * 1e6) / price[1])) : maxTokens;
    return tokens < Math.min(MIN_OUTPUT_TOKENS, maxTokens) ? 0 : tokens;
  };
  const job = purse ? affords(purse.limitUsd - purse.spentUsd - purse.reservedUsd) : maxTokens;
  if (purse && !job) {
    const usd = Number.isInteger(purse.limitUsd) ? String(purse.limitUsd) : purse.limitUsd.toFixed(2);
    throw new LlmError(`This job has reached its $${usd} spending limit. Raise the limit to carry on.`, 'atlas', 402, false, 'job_limit');
  }
  const free = !price[0] && !price[1];
  const month = free ? maxTokens : affords((budgetRemaining() ?? Infinity) - monthReserved);
  if (!month) throw monthLimit(false);
  const granted = Math.min(job, month);
  const held = input + (granted * price[1]) / 1e6;
  if (purse) purse.reservedUsd += held;
  monthReserved += held;
  let open = true;
  return {
    maxTokens: granted,
    settle(costUsd) {
      if (!open) return;
      open = false;
      monthReserved = Math.max(0, monthReserved - held);
      if (!purse) return;
      purse.reservedUsd = Math.max(0, purse.reservedUsd - held);
      // Float sums can leave a crumb behind, which nobody would ever hand back.
      if (purse.reservedUsd < 1e-9) purse.reservedUsd = 0;
      if (costUsd > 0) purse.spentUsd += costUsd;
      // Before anything that could fail, or the other one would wait for ever.
      wake(purse);
      if (costUsd > 0) purse.onSpend?.(purse.spentUsd);
    },
  };
}
