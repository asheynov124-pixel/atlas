import OpenAI from 'openai';
import { LlmError } from './types.js';

/**
 * OpenAI (and those who copy its API) can accept a call and then send the refusal as an event
 * inside the reply. That has no HTTP status, so the status is worked out from what it says.
 */
export function statusOf(error: { type?: unknown; code?: unknown } | null | undefined): number {
  const said = `${error?.type ?? ''} ${error?.code ?? ''}`;
  if (/rate_limit|insufficient_quota|tokens_exceeded/.test(said)) return 429;
  if (/authentication|invalid_api_key/.test(said)) return 401;
  if (/not_found/.test(said)) return 404;
  if (/invalid|context_length|unsupported|policy/.test(said)) return 400;
  return 500;
}

export function openaiError(err: InstanceType<typeof OpenAI.APIError>, providerId: string): LlmError {
  const inside = err.error as any;
  // No status and nothing said means the connection itself failed.
  const status = err.status ?? (inside ? statusOf(inside) : 0);
  return new LlmError(`${providerId}: ${err.message}`, providerId, status, status === 429 || status >= 500, err.code == null ? undefined : String(err.code));
}
