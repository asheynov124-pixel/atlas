import { LlmError } from './types.js';
import { aiName } from './providers.js';
import { HttpError } from '../util.js';

/** What went wrong with a call, worked out once so every screen and the auto-switch agree. */
export type Trouble = 'no_key' | 'refused' | 'no_credit' | 'unknown_model' | 'busy' | 'offline' | 'too_long' | 'declined' | 'month_limit' | 'job_limit' | 'other';

export function troubleOf(e: unknown): Trouble {
  if (!(e instanceof LlmError)) return 'other';
  if (e.code === 'month_limit' || e.code === 'job_limit' || e.code === 'no_key') return e.code;
  if (e.provider === 'atlas') return 'other';
  const m = e.message;
  if (
    e.status === 402 ||
    /insufficient_quota|billing_hard_limit/.test(e.code ?? '') ||
    // Google uses the "current quota" wording for ordinary per-minute limits, so it only counts for OpenAI.
    (e.provider === 'openai' && /exceeded your current quota/i.test(m)) ||
    /credit balance|used all available credits|out of credits?|any credits|no credits|credits (are|have been) (depleted|exhausted)|hard limit has been reached/i.test(m)
  )
    return 'no_credit';
  if (e.code === 'model_not_found' || e.status === 404 || /\bmodel\b.{0,120}(not found|does not exist|not supported|no longer available)/i.test(m)) return 'unknown_model';
  if (e.status === 401 || (e.status === 400 && /api key (not valid|expired)|(incorrect|invalid) api key/i.test(m)) || (e.status === 403 && /\bkey\b|permission|credential/i.test(m))) return 'refused';
  if (e.status === 451) return 'declined';
  if (e.status === 413 || /context.{0,10}(length|window)|too many tokens|prompt is too long/i.test(m)) return 'too_long';
  if (e.status === 429 || e.status === 408 || (e.status ?? 0) >= 500) return 'busy';
  if (!e.status) return 'offline';
  return 'other';
}

/** True when a spending limit stopped the work, which means "pause", not "this AI failed". */
export function isLimit(e: unknown) {
  const t = troubleOf(e);
  return t === 'month_limit' || t === 'job_limit';
}

/**
 * One or two plain sentences for the owner. Never repeats the company's own error text, which
 * can be technical or include part of a key.
 */
export function plainError(e: unknown): string {
  if (e instanceof HttpError) return e.message;
  if ((e as Error)?.name === 'AbortError' || (e as Error)?.constructor?.name === 'APIUserAbortError') return 'Stopped.';
  if (!(e instanceof LlmError)) return 'Something went wrong. Please try again.';
  const who = aiName(e.provider);
  switch (troubleOf(e)) {
    case 'month_limit':
    case 'job_limit':
      return e.message;
    case 'no_key':
      return `${who} has no key yet. Add one in Settings.`;
    case 'refused':
      return `${who} refused your key. Paste a new one in Settings.`;
    case 'no_credit':
      return `Your ${who} account is out of credit. Add credit on its website, then try again.`;
    case 'unknown_model':
      return `${who} no longer offers the version that was picked. Choose another one in Settings.`;
    case 'busy':
      return `${who} is busy right now. Try again in a few minutes.`;
    case 'offline':
      return `Couldn't reach ${who}. Try again in a few minutes.`;
    case 'too_long':
      return `That was too much for ${who} to read at once. Try something shorter.`;
    case 'declined':
      return 'The AI declined this request. Try wording it differently.';
    default:
      return e.provider === 'atlas' || e.provider === 'model' ? 'Something went wrong. Please try again.' : `${who} couldn't do this. Please try again.`;
  }
}
