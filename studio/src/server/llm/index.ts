import type { ChatRequest, Msg, ProviderAdapter, StreamEvent, Usage, AdapterContext } from './types.js';
import { LlmError, textOf } from './types.js';
import { allProviders, getProvider, parseModelRef, priceFor, type ProviderPreset } from './providers.js';
import { anthropicAdapter } from './anthropic.js';
import { openaiResponsesAdapter } from './openai-responses.js';
import { openaiChatAdapter } from './openai-chat.js';
import { mockAdapter } from './mock.js';
import { getSecret } from '../secrets.js';
import { getSettings, updateSettings } from '../settings.js';
import { get, run } from '../db.js';
import { extractJson, sleep } from '../util.js';

export * from './types.js';

const ADAPTERS: Record<string, ProviderAdapter> = {
  anthropic: anthropicAdapter,
  'openai-responses': openaiResponsesAdapter,
  'openai-chat': openaiChatAdapter,
  mock: mockAdapter,
};

function ctxFor(p: ProviderPreset): AdapterContext {
  return { providerId: p.id, apiKey: p.keyName ? getSecret(p.keyName) : undefined, baseURL: p.baseURL, headers: p.headers };
}

export function isConfigured(p: ProviderPreset) {
  if (p.kind === 'mock') return true;
  if (!p.keyName) return true; // local endpoints (Ollama)
  return !!getSecret(p.keyName);
}

/** Resolve a role ("build", "fast"…) or a literal "provider:model" to a model ref. */
export function resolveModel(roleOrRef: string | undefined, fallbackRole: keyof ReturnType<typeof getSettings>['models'] = 'default'): string {
  const s = getSettings();
  if (roleOrRef && roleOrRef.includes(':')) return roleOrRef;
  if (roleOrRef && (s.models as any)[roleOrRef]) return (s.models as any)[roleOrRef];
  return s.models[fallbackRole];
}

export function costOf(provider: string, model: string, u: Usage): number | null {
  if (u.costUsd != null) return u.costUsd;
  const price = priceFor(provider, model);
  if (!price) return null;
  const cached = u.cacheReadTokens ?? 0;
  const write = u.cacheWriteTokens ?? 0;
  const fresh = Math.max(0, u.inputTokens - cached - write);
  return (fresh * price[0] + cached * price[0] * 0.1 + write * price[0] * 1.25 + u.outputTokens * price[1]) / 1e6;
}

export function monthSpend(): number {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  return get<{ c: number }>('SELECT COALESCE(SUM(cost), 0) AS c FROM usage WHERE ts >= ?', start.getTime())?.c ?? 0;
}

function checkBudget() {
  const cap = getSettings().monthlyBudgetUsd;
  if (cap > 0 && monthSpend() >= cap) {
    throw new LlmError(`Monthly budget of $${cap.toFixed(2)} reached. Raise it in Settings.`, 'atlas', 402);
  }
}

/**
 * Stream one model turn. Retries transient failures (rate limits, overloads, dropped streams)
 * with backoff — but only before any output has been yielded, so callers never see duplicates.
 */
export async function* stream(req: ChatRequest): AsyncGenerator<StreamEvent> {
  const ref = resolveModel(req.model);
  const { provider: pid, model } = parseModelRef(ref);
  const provider = getProvider(pid);
  if (!provider) throw new LlmError(`Unknown provider "${pid}"`, pid, 400);
  const adapter = ADAPTERS[provider.kind];
  checkBudget();

  let attempt = 0;
  for (;;) {
    let yielded = false;
    try {
      for await (const ev of adapter.stream(req, model, ctxFor(provider))) {
        if (ev.type === 'done') {
          const cost = costOf(pid, model, ev.usage);
          ev.usage.costUsd = cost;
          run(
            'INSERT INTO usage (ts, provider, model, input_tokens, output_tokens, cost, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
            Date.now(),
            pid,
            model,
            ev.usage.inputTokens,
            ev.usage.outputTokens,
            cost ?? 0,
            req.source ?? null,
          );
        }
        yielded = true;
        yield ev;
      }
      return;
    } catch (err) {
      const e = err as LlmError;
      if (req.signal?.aborted) throw err;
      if (!yielded && e instanceof LlmError && e.retryable && attempt < 3) {
        attempt++;
        await sleep(1000 * 2 ** attempt + Math.random() * 500);
        continue;
      }
      throw err;
    }
  }
}

export interface CompleteResult {
  message: Msg;
  text: string;
  usage: Usage;
  stop: string;
  model: string;
}

export async function complete(req: ChatRequest, onEvent?: (ev: StreamEvent) => void): Promise<CompleteResult> {
  for await (const ev of stream(req)) {
    onEvent?.(ev);
    if (ev.type === 'done') {
      if (ev.stop === 'refusal') throw new LlmError(ev.refusal ?? 'The model declined this request.', 'model', 451);
      return { message: ev.message, text: textOf(ev.message), usage: ev.usage, stop: ev.stop, model: ev.model };
    }
  }
  throw new LlmError('Stream ended without a result', 'atlas', 500);
}

/** Ask for JSON and parse it; one corrective retry if the model returns malformed JSON. */
export async function completeJson<T = any>(req: Omit<ChatRequest, 'json'>, onEvent?: (ev: StreamEvent) => void): Promise<{ data: T; usage: Usage }> {
  const r = await complete({ ...req, json: true }, onEvent);
  try {
    return { data: extractJson<T>(r.text), usage: r.usage };
  } catch {
    const retry = await complete({
      ...req,
      json: true,
      messages: [
        ...req.messages,
        r.message,
        { role: 'user', parts: [{ type: 'text', text: 'That was not valid JSON. Reply again with only the JSON value.' }] },
      ],
    });
    return { data: extractJson<T>(retry.text), usage: { ...retry.usage, costUsd: (retry.usage.costUsd ?? 0) + (r.usage.costUsd ?? 0) } };
  }
}

export function providerStatus() {
  return allProviders().map((p) => ({
    id: p.id,
    label: p.label,
    family: p.family,
    kind: p.kind,
    blurb: p.blurb,
    keyName: p.keyName,
    keyUrl: p.keyUrl,
    baseURL: p.baseURL,
    configured: isConfigured(p),
    models: p.models,
  }));
}

export async function refreshModels(providerId: string): Promise<string[]> {
  const p = getProvider(providerId);
  if (!p) throw new Error('Unknown provider');
  const adapter = ADAPTERS[p.kind];
  if (!adapter.listModels) return [];
  const models = await adapter.listModels(ctxFor(p));
  const ids = models.map((m) => m.id);
  updateSettings({ modelLists: { ...getSettings().modelLists, [providerId]: ids } });
  return ids;
}

/** Quick connectivity check used by the Settings page "Test" button. */
export async function testProvider(providerId: string): Promise<{ ok: boolean; message: string; model?: string }> {
  const p = getProvider(providerId);
  if (!p) return { ok: false, message: 'Unknown provider' };
  const model = p.models[0]?.id;
  if (!model) return { ok: false, message: 'No models listed' };
  try {
    const r = await complete({
      model: `${p.id}:${model}`,
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'Reply with the single word: ready' }] }],
      maxTokens: 2000,
      effort: 'low',
      source: 'settings-test',
    });
    return { ok: true, message: r.text.trim().slice(0, 80) || '(empty reply)', model };
  } catch (e) {
    return { ok: false, message: (e as Error).message, model };
  }
}
