import type { ChatRequest, Msg, ProviderAdapter, StreamEvent, Usage, AdapterContext } from './types.js';
import { LlmError, textOf } from './types.js';
import { aiName, allProviders, companyOf, getProvider, parseModelRef, priceFor, type ProviderPreset } from './providers.js';
import { anthropicAdapter } from './anthropic.js';
import { openaiResponsesAdapter } from './openai-responses.js';
import { openaiChatAdapter } from './openai-chat.js';
import { mockAdapter } from './mock.js';
import { getSecret } from '../secrets.js';
import { getSettings, updateSettings } from '../settings.js';
import { assertBudget, recordUsage } from './budget.js';
import { plainError, troubleOf } from './errors.js';
import { forgetUnknownModels, healthOf, isUnknownModel, noteFailure, noteUnknownModel, noteWorks } from './health.js';
import { currentPurse, reserveInTurn } from './purse.js';
import { chosenModel, modelFor, otherCompany, otherModel, resolveModel, usableProviders } from './switch.js';
import { HttpError, extractJson, sleep } from '../util.js';

export * from './types.js';
export { monthSpend, budgetStatus } from './budget.js';
export { isLimit, plainError, troubleOf } from './errors.js';
export { healthOf } from './health.js';
export { newPurse, stopSharing, withPurse, type Purse } from './purse.js';
export { chosenModel, modelFor, otherCompany, resolveModel, resolveVerifier, switchNote, usableProviders } from './switch.js';
export { aiName, companyOf } from './providers.js';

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

/** Used when a paid model has no listed price, so its spend still counts towards the monthly limit. */
const UNKNOWN_PRICE: [number, number] = [5, 25];

function runsLocally(providerId: string) {
  try {
    const host = new URL(getProvider(providerId)?.baseURL ?? '').hostname;
    return host === 'localhost' || host === '[::1]' || host.startsWith('127.');
  } catch {
    return false;
  }
}

const listPrice = (provider: string, model: string): [number, number] => priceFor(provider, model) ?? (runsLocally(provider) ? [0, 0] : UNKNOWN_PRICE);

/** USD per 1M tokens in and out, for the model a reference like "openai:gpt-5.2" names. */
export function pricePer(ref: string): [number, number] {
  const { provider, model } = parseModelRef(ref);
  return listPrice(provider, model);
}

export function costOf(provider: string, model: string, u: Usage): number | null {
  if (u.costUsd != null) return u.costUsd;
  if (!priceFor(provider, model) && runsLocally(provider)) return null;
  const price = listPrice(provider, model);
  const cached = u.cacheReadTokens ?? 0;
  const write = u.cacheWriteTokens ?? 0;
  const fresh = Math.max(0, u.inputTokens - cached - write);
  return (fresh * price[0] + cached * price[0] * 0.1 + write * price[0] * 1.25 + u.outputTokens * price[1]) / 1e6;
}

const requestChars = (req: ChatRequest) => (req.system?.length ?? 0) + JSON.stringify([req.messages, req.tools ?? []], (k, v) => (k === 'data' || k === 'raw' ? undefined : v)).length;

/** The company's own words go to the server's log only, without the key: screens get plain English (errors.ts). */
function logFailure(ref: string, e: LlmError, key?: string) {
  const said = String(e.message).replaceAll(key || '\0', '[key]').replace(/\b(sk|xai|AIza)[\w*-]{6,}/g, '[key]').replace(/\s+/g, ' ').slice(0, 300);
  console.error(`[ai] ${ref} failed: ${[e.status, e.code, said].filter(Boolean).join(' ')}`);
}

/** Faster than any of these AIs writes or thinks. */
const MAX_TOKENS_PER_SECOND = 200;

/**
 * Grok's reply limit leaves its thinking out, so that has to be set aside as well. One check in a real
 * race was allowed 16,000 tokens and used 40,477, which took the race past its limit.
 */
const extraThinking = (providerId: string, req: ChatRequest) => (providerId !== 'xai' ? 0 : req.effort === 'low' ? 16_000 : 48_000);

/**
 * What a reply probably used when the company never said: it was cut off, or came without figures.
 * AIs bill for thinking they don't show, so time spent counts as well as the letters that arrived.
 */
function estimateUsage(req: ChatRequest, outChars: number, startedAt: number, maxTokens: number): Usage {
  const thinking = Math.min(maxTokens, Math.ceil(((Date.now() - startedAt) / 1000) * MAX_TOKENS_PER_SECOND));
  return { inputTokens: Math.ceil(requestChars(req) / 4), outputTokens: Math.max(Math.ceil(outChars / 4), thinking), costUsd: null };
}

/** Deliberately on the high side (code runs to ~3 characters a token): used to set money aside, not to bill. */
const requestTokens = (req: ChatRequest) => Math.ceil(requestChars(req) / 3) + 1500 * req.messages.reduce((n, m) => n + m.parts.filter((p) => p.type === 'image').length, 0);

/**
 * Stream one model turn. Retries transient failures (rate limits, overloads, dropped streams)
 * with backoff — but only before any output has been yielded, so callers never see duplicates.
 * Under the same rule it moves once to another company when the key is refused or out of credit,
 * and once to another listed model when the company doesn't know the name.
 */
export async function* stream(req: ChatRequest): AsyncGenerator<StreamEvent> {
  // Read once: later steps of a generator run in whichever job asked for the next piece.
  const purse = currentPurse();
  const mayChange = getSettings().autoSwitch;
  let ref = req.exact ? chosenModel(req.model) : resolveModel(req.model);
  if (req.exact === 'company' && mayChange && isUnknownModel(ref)) ref = otherModel(ref) ?? ref;
  let movedCompany = false;
  let movedModel = false;
  let attempt = 0;
  for (;;) {
    req.signal?.throwIfAborted();
    const { provider: pid, model } = parseModelRef(ref);
    const provider = getProvider(pid);
    if (!provider) throw new LlmError(`Unknown provider "${pid}"`, pid, 400);
    const adapter = ADAPTERS[provider.kind];
    const ctx = ctxFor(provider);
    assertBudget();
    const hold = await reserveInTurn(purse, listPrice(pid, model), requestTokens(req), req.maxTokens ?? (provider.kind === 'openai-chat' ? 16000 : 32000), extraThinking(pid, req), req.signal);

    const startedAt = Date.now();
    let opened = false;
    let yielded = false;
    let recorded = false;
    let outChars = 0;
    try {
      if (healthOf(pid) === 'missing') throw new LlmError(`Add a key for ${provider.label} in Settings.`, pid, 401, false, 'no_key');
      for await (const ev of adapter.stream({ ...req, maxTokens: hold.maxTokens }, model, ctx)) {
        if (ev.type === 'open') {
          opened = true;
          continue;
        }
        if (ev.type === 'done') {
          if (ev.usage.missing) ev.usage = estimateUsage(req, outChars, startedAt, hold.maxTokens + extraThinking(pid, req));
          const cost = costOf(pid, model, ev.usage);
          ev.usage.costUsd = cost;
          ev.ref = ref;
          recorded = true;
          hold.settle(cost ?? 0);
          noteWorks(pid, ctx.apiKey);
          recordUsage({ provider: pid, model, inputTokens: ev.usage.inputTokens, outputTokens: ev.usage.outputTokens, cost, source: req.source });
        } else if ('delta' in ev) outChars += ev.delta.length;
        yielded = true;
        yield ev;
      }
      return;
    } catch (err) {
      const e = err as LlmError;
      if (req.signal?.aborted) throw err;
      const trouble = troubleOf(e);
      noteFailure(pid, e, ctx.apiKey);
      logFailure(ref, e, ctx.apiKey);
      if (trouble === 'unknown_model') noteUnknownModel(ref);
      if (!yielded && mayChange) {
        const next =
          trouble === 'unknown_model' && !movedModel && req.exact !== 'model'
            ? otherModel(ref)
            : (trouble === 'refused' || trouble === 'no_credit' || trouble === 'no_key') && !movedCompany && !req.exact
              ? otherCompany(ref)
              : null;
        if (next) {
          if (trouble === 'unknown_model') movedModel = true;
          else movedCompany = true;
          ref = next;
          attempt = 0;
          continue;
        }
      }
      if (trouble === 'no_credit') throw err;
      if (!yielded && e instanceof LlmError && e.retryable && attempt < 3) {
        attempt++;
        await sleep(1000 * 2 ** attempt + Math.random() * 500);
        continue;
      }
      throw err;
    } finally {
      // Stopped or dropped part-way: the company still bills it, even if nothing had been shown yet.
      if ((opened || yielded || req.signal?.aborted) && !recorded) {
        const usage = estimateUsage(req, outChars, startedAt, hold.maxTokens + extraThinking(pid, req));
        const cost = costOf(pid, model, usage);
        hold.settle(cost ?? 0);
        recordUsage({ provider: pid, model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cost, source: req.source });
      }
      hold.settle(0);
    }
  }
}

export interface CompleteResult {
  message: Msg;
  text: string;
  usage: Usage;
  stop: string;
  model: string;
  /** "provider:model" that really answered, after any switching. */
  ref: string;
}

export async function complete(req: ChatRequest, onEvent?: (ev: StreamEvent) => void): Promise<CompleteResult> {
  for await (const ev of stream(req)) {
    onEvent?.(ev);
    if (ev.type === 'done') {
      if (ev.stop === 'refusal') throw new LlmError(ev.refusal ?? 'The model declined this request.', 'model', 451);
      return { message: ev.message, text: textOf(ev.message), usage: ev.usage, stop: ev.stop, model: ev.model, ref: ev.ref! };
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
    health: healthOf(p.id),
    models: p.models,
  }));
}

export async function refreshModels(providerId: string): Promise<string[]> {
  const p = getProvider(providerId);
  if (!p) throw new Error('Unknown provider');
  const adapter = ADAPTERS[p.kind];
  if (!adapter.listModels) return [];
  let ids: string[];
  try {
    ids = (await adapter.listModels(ctxFor(p))).map((m) => m.id);
  } catch (e: any) {
    throw new Error(plainError(new LlmError(String(e?.message ?? e), providerId, e?.status, false, e?.code)));
  }
  forgetUnknownModels(providerId);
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
      exact: 'company',
    });
    return { ok: true, message: r.text.trim().slice(0, 80) || '(empty reply)', model: r.ref.slice(p.id.length + 1) };
  } catch (e) {
    return { ok: false, message: plainError(e), model };
  }
}

export interface Rivals {
  /** Two builders from different companies, as "provider:model". */
  a: string;
  b: string;
  /** Who tests each version: a third company, or the other builder when only two companies work. */
  testerOf: { a: string; b: string };
  /** True when the tester built neither version. */
  independent: boolean;
}

/** The coding AI behind every key, in the order races take them. */
function raceOrder(): string[] {
  const order = ['openai', 'google', 'xai', 'anthropic'];
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  // Array.sort is stable, so pretend companies stay last.
  return usableProviders().sort((x, y) => rank(x) - rank(y)).map((pid) => modelFor(pid, 'coding')).filter((m): m is string => !!m);
}

/** Who will probably race, before any key has been tried. Null when there aren't two companies. */
export function likelyRacers(): [string, string] | null {
  const [a, ...rest] = raceOrder();
  const b = rest.find((m) => companyOf(m) !== companyOf(a));
  return b ? [a, b] : null;
}

/**
 * Two builders from different companies plus a tester, from keys that really work. A key that
 * hasn't been used yet is tried first with a tiny question, so a dead one is never picked.
 */
export async function pickRivals(): Promise<Rivals> {
  assertBudget();
  const s = getSettings().models;
  const found: string[] = [];
  for (const m of raceOrder()) {
    if (found.length === 3) break;
    const pid = parseModelRef(m).provider;
    if (found.some((f) => companyOf(f) === companyOf(m))) continue;
    if (healthOf(pid) === 'works' || (await testProvider(pid)).ok) found.push(m);
  }
  if (found.length < 2)
    throw new HttpError(400, `This needs two AI companies with working keys. ${found.length ? `Only ${aiName(found[0])} works right now.` : 'None are working right now.'} Add or fix a key in Settings.`);
  // Honour the owner's own picks where they belong to the company doing the job.
  const pick = (ref: string, saved: string, want: 'coding' | 'strong') => {
    const pid = parseModelRef(ref).provider;
    return saved.startsWith(`${pid}:`) && resolveModel(saved) === saved ? saved : modelFor(pid, want)!;
  };
  const [a, b, third] = found;
  return {
    a: pick(a, s.build, 'coding'),
    b: pick(b, s.build, 'coding'),
    testerOf: { a: pick(third ?? b, s.verifier, 'strong'), b: pick(third ?? a, s.verifier, 'strong') },
    independent: !!third,
  };
}
