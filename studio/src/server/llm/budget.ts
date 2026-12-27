import { get, run } from '../db.js';
import { getSettings } from '../settings.js';
import { LlmError } from './types.js';

/**
 * The monthly spending limit. Every paid path — model calls and the Claude Code / Codex
 * engines — calls `assertBudget()` before starting and `recordUsage()` when it's done.
 */
export interface BudgetStatus {
  on: boolean;
  usd: number;
  spent: number;
  /** `near` from 80% of the limit; `paused` once it's reached. */
  state: 'off' | 'ok' | 'near' | 'paused';
  /** When the count starts again (first of next month, local time). */
  resetsAt: number;
  /** The same day in words, so every screen shows one date whatever time zone the phone is in. */
  resetsOn: string;
}

export function monthStart(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

export function monthSpend(): number {
  return get<{ c: number }>('SELECT COALESCE(SUM(cost), 0) AS c FROM usage WHERE ts >= ?', monthStart())?.c ?? 0;
}

export function budgetStatus(): BudgetStatus {
  const { monthlyBudgetOn: on, monthlyBudgetUsd: usd } = getSettings();
  // Round to a hundredth of a cent so float sums like 49.99 + 0.01 land on the limit.
  const spent = Math.round(monthSpend() * 1e4) / 1e4;
  const now = new Date();
  const resets = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return {
    on,
    usd,
    spent,
    state: !on ? 'off' : spent >= usd ? 'paused' : spent >= usd * 0.8 ? 'near' : 'ok',
    resetsAt: resets.getTime(),
    resetsOn: resets.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }),
  };
}

export function assertBudget() {
  if (budgetStatus().state === 'paused') throw monthLimit();
}

/** `reached` is false when a little is left, but not enough for the next piece of work. */
export function monthLimit(reached = true) {
  const { usd, resetsOn } = budgetStatus();
  const limit = `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`;
  return new LlmError(
    `${reached ? `Monthly spending limit of ${limit} reached.` : `Too little is left of your ${limit} monthly spending limit for the next step.`} AI work is paused until ${resetsOn}, or until you raise the limit in Settings.`,
    'atlas', 402, false, 'month_limit',
  );
}

/** Dollars left this month, or undefined when the limit is off. */
export function budgetRemaining(): number | undefined {
  const b = budgetStatus();
  return b.on ? Math.max(0, b.usd - b.spent) : undefined;
}

export function recordUsage(u: { provider: string; model: string; inputTokens: number; outputTokens: number; cost: number | null; source?: string }) {
  run(
    'INSERT INTO usage (ts, provider, model, input_tokens, output_tokens, cost, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
    Date.now(),
    u.provider,
    u.model,
    u.inputTokens,
    u.outputTokens,
    u.cost ?? 0,
    u.source ?? null,
  );
}
