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
}

export function monthSpend(): number {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return get<{ c: number }>('SELECT COALESCE(SUM(cost), 0) AS c FROM usage WHERE ts >= ?', start)?.c ?? 0;
}

export function budgetStatus(): BudgetStatus {
  const { monthlyBudgetOn: on, monthlyBudgetUsd: usd } = getSettings();
  // Round to a hundredth of a cent so float sums like 49.99 + 0.01 land on the limit.
  const spent = Math.round(monthSpend() * 1e4) / 1e4;
  const now = new Date();
  return {
    on,
    usd,
    spent,
    state: !on ? 'off' : spent >= usd ? 'paused' : spent >= usd * 0.8 ? 'near' : 'ok',
    resetsAt: new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime(),
  };
}

export function assertBudget() {
  const b = budgetStatus();
  if (b.state !== 'paused') return;
  const day = new Date(b.resetsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const usd = Number.isInteger(b.usd) ? String(b.usd) : b.usd.toFixed(2);
  throw new LlmError(`Monthly spending limit of $${usd} reached. AI work is paused until ${day}, or until you raise the limit in Settings.`, 'atlas', 402);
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
