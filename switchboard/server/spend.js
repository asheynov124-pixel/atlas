// Daily API spend. A call reserves its upper bound before it is sent, so
// overlapping chats, tasks, and a check cannot all pass a ceiling that only
// one of them would fit under. The reservation is replaced by the real cost
// when the call finishes, or by an estimate when the service gave no counts
// or the call was cut short. Only a call the service turned down, or never
// received, is free. Prices for Claude are list prices. Anything not listed
// uses a high fallback so an unlisted model cannot hide under the ceiling.
//
// Prompt-cache tokens are billed apart from input_tokens. A 5-minute cache
// write is 1.25× the input price, a 1-hour write is 2×, and a cache read is
// 0.1×. This server asks for the 5-minute cache.
import fs from 'node:fs';
import path from 'node:path';
import { isLocalService, neverRan } from './providers.js';

export const DEFAULT_DAILY_USD = 25;

// Dollars per million tokens, in and out. Every model is listed by its own
// id: a new or older sibling can cost several times as much.
const PRICES = {
  'claude-fable-5': [10, 50],
  'claude-fable-5-1': [10, 50],
  'claude-fable-5-2': [8, 40],
  'claude-mythos-5': [10, 50],
  'claude-mythos-5-1': [10, 50],
  'claude-mythos-5-2': [8, 40],
  'claude-opus-4-5': [5, 25],
  'claude-opus-4-6': [5, 25],
  'claude-opus-4-7': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-opus-5': [5, 25],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5-6': [4, 20],
  'claude-sonnet-4-5': [3, 15],
  'claude-sonnet-4-6': [3, 15],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5-6': [2, 10],
  'claude-haiku-4-5': [1, 5],
  'claude-haiku-5-5': [0.1, 0.5],
};
// Models that cost more once the prompt passes a size, in tokens.
const LONG_PROMPT = { 'claude-haiku-5-5': { over: 100_000, price: [0.5, 2.5] } };
// The same model under a dated name: -20251001 or @20251001.
const DATED = /[-@]\d{8}$/;
const FALLBACK = [15, 75];
const KEEP_DAYS = 14;
const CACHE_WRITE_5M = 1.25;
const CACHE_WRITE_1H = 2;
const CACHE_READ = 0.1;
// The same output cap the Anthropic adapter sends. The reservation uses it
// because the real output length is not known until the call returns.
export const RESERVE_OUTPUT_TOKENS = 64000;

// Images are billed by token: text in, picture in, picture out. The service
// reports the counts with the picture. The rest are for the reservation, and
// for a picture that was paid for and never arrived. With the quality left to
// the service it may pick the dearest one, so that is what is assumed.
const IMAGE_PRICE = { text: 5, imageIn: 8, out: 30 };
const IMAGE_OUT_PER_MEGAPIXEL = { detail: 1_800, auto: 7_100 };
const IMAGE_IN_TOKENS = 6_500;
// Dollars per second of video at 720p. xAI's own charge replaces the estimate
// when it sends one.
const VIDEO_PER_SECOND = { silent: 0.14, audio: 0.07 };
const VIDEO_SECONDS = 8;

export class SpendCeilingError extends Error {
  constructor(ceiling) {
    super(`Today's API spend has reached the ceiling ($${ceiling.toFixed(2)}). This request was not sent. You can raise the ceiling in Settings.`);
    this.name = 'SpendCeilingError';
    this.ceiling = ceiling;
  }
}

export function priceFor(model, promptTokens = 0) {
  const id = String(model || '').replace(DATED, '');
  if (!Object.hasOwn(PRICES, id)) return FALLBACK;
  const long = LONG_PROMPT[id];
  return long && promptTokens > long.over ? long.price : PRICES[id];
}

export function estimateUsd(model, usage) {
  const input = number(usage?.input);
  const output = number(usage?.output);
  let write5 = number(usage?.cacheWrite5m);
  const write1h = number(usage?.cacheWrite1h);
  if (!write5 && !write1h) write5 = number(usage?.cacheCreation);
  const read = number(usage?.cacheRead);
  const [inputPrice, outputPrice] = priceFor(model, input + write5 + write1h + read);
  return (
    input * inputPrice +
    output * outputPrice +
    write5 * inputPrice * CACHE_WRITE_5M +
    write1h * inputPrice * CACHE_WRITE_1H +
    read * inputPrice * CACHE_READ
  ) / 1_000_000;
}

// Characters stand in for tokens in the reservation, and for any count the
// provider did not send. Its own counts win whenever there are some.
export function textTokens(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return Math.ceil((text || '').length / 3);
}

export function reserveUsd(model, { inputTokens = 0, maxOutputTokens = RESERVE_OUTPUT_TOKENS } = {}) {
  const [inputPrice, outputPrice] = priceFor(model, number(inputTokens));
  const write = String(model || '').includes('claude') ? CACHE_WRITE_5M : 1;
  return (number(inputTokens) * inputPrice * write + number(maxOutputTokens) * outputPrice) / 1_000_000;
}

// What a picture cost by the service's own counts, or undefined without them.
export function imageUsageUsd(usage) {
  if (!number(usage?.output_tokens)) return undefined;
  const text = number(usage.input_tokens_details?.text_tokens);
  const picture = Math.max(number(usage.input_tokens) - text, number(usage.input_tokens_details?.image_tokens));
  return (text * IMAGE_PRICE.text + picture * IMAGE_PRICE.imageIn + number(usage.output_tokens) * IMAGE_PRICE.out) / 1_000_000;
}

export function imageEstimateUsd({ prompt = '', detail = false, size, images = 0 } = {}) {
  const [, width, height] = /^(\d+)x(\d+)$/.exec(String(size || '').trim()) || [0, 1536, 1024];
  const megapixels = Math.min(Math.max(Number(width) * Number(height), 1_048_576), 8_294_400) / 1_048_576;
  return imageUsageUsd({
    input_tokens: textTokens(prompt) + images * IMAGE_IN_TOKENS,
    input_tokens_details: { text_tokens: textTokens(prompt) },
    output_tokens: Math.ceil(megapixels * IMAGE_OUT_PER_MEGAPIXEL[detail ? 'detail' : 'auto']),
  });
}

export function videoEstimateUsd({ audio = false, duration } = {}) {
  const seconds = Number(duration) >= 1 && Number(duration) <= 15 ? Number(duration) : VIDEO_SECONDS;
  return seconds * VIDEO_PER_SECOND[audio ? 'audio' : 'silent'];
}

// What came back for one reply. A count the service left out is estimated from
// the text itself.
function replyUsage({ early, done, sent, received }) {
  const input = done?.input ?? early?.input;
  const usage = { ...early, ...done, input: input ?? sent };
  if (done?.output == null) usage.output = Math.max(number(early?.output), textTokens(received));
  return usage;
}

export function timeZoneOf(settings) {
  const zone = settings?.timezone;
  if (typeof zone === 'string' && zone && validTimeZone(zone)) return zone;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function validTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function dayKey(at, timeZone) {
  return calendarDay(at, timeZone);
}

function calendarDay(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(at));
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export class SpendLedger {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.data = { days: {} };
    this.holds = new Map();
    this.#holdSeq = 1;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(store.dir, 'spend.json'), 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.days && typeof parsed.days === 'object') this.data = parsed;
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[spend] could not read the ledger:', err.message);
    }
  }

  ceiling() {
    const value = this.store.settings?.spend?.dailyUsd;
    return typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_DAILY_USD;
  }

  zone() {
    return timeZoneOf(this.store.settings);
  }

  dayKey(at = this.now()) {
    return calendarDay(at, this.zone());
  }

  todayUsd(at = this.now()) {
    return number(this.data.days[this.dayKey(at)]?.usd) + this.#heldUsd(at);
  }

  blocked(at = this.now()) {
    return cents(this.todayUsd(at)) >= cents(this.ceiling());
  }

  assertRoom(at = this.now()) {
    if (this.blocked(at)) throw new SpendCeilingError(this.ceiling());
  }

  // Holds the most this call can cost, synchronously, before the request is
  // sent. A second call sees it even if the first has not written the ledger.
  // `usd` is for work that is not priced by the token.
  beginCall({ at = this.now(), ...call } = {}) {
    this.assertRoom(at);
    return this.hold({ at, ...call });
  }

  // A hold without the check, for the later step of a job already let through.
  hold({ model, inputTokens = 0, maxOutputTokens = RESERVE_OUTPUT_TOKENS, usd, at = this.now() } = {}) {
    const id = this.#holdSeq++;
    this.holds.set(id, { usd: usd ?? reserveUsd(model, { inputTokens, maxOutputTokens }), at });
    return id;
  }

  // Runs one streamed reply: `request` is what streamModel takes, and every
  // event is passed on. However the reply ends, its cost is in the ledger
  // before the caller's loop is over.
  async *meter(streamModel, request, { now = this.now } = {}) {
    const { provider, model, system, messages, tools, signal } = request;
    const free = isLocalService(provider, model);
    let sent = textTokens({ system, messages, tools });
    const hold = this.beginCall({ model, inputTokens: sent, at: now(), ...(free ? { usd: 0 } : {}) });
    const live = !signal?.aborted;
    let early = null;
    let done = null;
    let received = '';
    let ran = false;
    try {
      for await (const ev of streamModel(request)) {
        if (ev.type === 'started') {
          ran = true;
          if (ev.usage) early = ev.usage;
          if (ev.sentChars) sent = Math.ceil(ev.sentChars / 3);
        } else if (ev.type === 'text' || ev.type === 'thinking' || ev.type === 'tool_input') {
          ran = true;
          received += ev.text;
        } else if (ev.type === 'done') {
          ran = true;
          done = ev.message;
          received ||= done.text || '';
        }
        yield ev;
      }
    } catch (err) {
      // An error sent in place of the reply is still a refusal. A stop while
      // waiting is not: the service has the request and may be working on it.
      if (!received && !early && err?.status >= 400) ran = false;
      else if (!ran) ran = live && !neverRan(err);
      throw err;
    } finally {
      if (!ran) this.release(hold);
      else {
        await this.#settleQuietly(hold, {
          model: done?.servedBy || model,
          provider: provider?.name,
          usage: replyUsage({ early, done: done?.usage, sent, received }),
          at: now(),
          ...(free ? { usd: 0 } : {}),
        });
      }
    }
  }

  // Runs one paid job with a price of its own. `work` gets a function to call
  // once the job is accepted, with the real charge if the service named one.
  // From then on the job counts, even if it is stopped or its file is lost.
  async job({ usd, model, provider, signal, hold = this.beginCall({ usd }) }, work) {
    const live = !signal?.aborted;
    let cost = null;
    try {
      const result = await work((charge) => {
        cost = charge ?? cost ?? usd;
      });
      cost ??= usd;
      return result;
    } catch (err) {
      if (cost == null && live && !neverRan(err)) cost = usd;
      throw err;
    } finally {
      if (cost == null) this.release(hold);
      else await this.#settleQuietly(hold, { model, provider, usd: cost });
    }
  }

  release(id) {
    this.holds.delete(id);
  }

  async settle(id, args) {
    this.release(id);
    return this.record(args);
  }

  // The amount is already counted in memory. A disk that will not take it
  // must not cost the owner the reply as well.
  async #settleQuietly(id, args) {
    try {
      await this.settle(id, args);
    } catch (err) {
      console.error('[spend]', err.message);
    }
  }

  summary(at = this.now()) {
    const key = this.dayKey(at);
    const bucket = this.data.days[key];
    return {
      day: key,
      usd: roundUsd(number(bucket?.usd)),
      calls: bucket?.calls || 0,
      ceiling: this.ceiling(),
      timezone: this.zone(),
    };
  }

  async record({ model, provider, usage, usd = estimateUsd(model, usage), at = this.now() } = {}) {
    const key = this.dayKey(at);
    const bucket = this.data.days[key] || { usd: 0, calls: 0 };
    bucket.usd = roundUsd(number(bucket.usd) + number(usd));
    bucket.calls = (bucket.calls || 0) + 1;
    if (provider) bucket.lastProvider = String(provider).slice(0, 80);
    if (model) bucket.lastModel = String(model).slice(0, 120);
    this.data.days[key] = bucket;
    this.#prune(at);
    await this.store.write('spend.json', this.data);
    return this.summary(at);
  }

  #heldUsd(at) {
    const key = this.dayKey(at);
    let usd = 0;
    for (const hold of this.holds.values()) {
      if (this.dayKey(hold.at) === key) usd += number(hold.usd);
    }
    return usd;
  }

  #holdSeq = 1;

  #prune(at) {
    const keys = Object.keys(this.data.days).sort();
    const keep = new Set();
    for (let age = 0; age < KEEP_DAYS; age += 1) keep.add(calendarDay(at - age * 24 * 60 * 60 * 1000, this.zone()));
    for (const key of keys) {
      if (!keep.has(key)) delete this.data.days[key];
    }
  }
}

function number(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function cents(usd) {
  return Math.round((Number(usd) || 0) * 100);
}

function roundUsd(usd) {
  return Math.round(usd * 1_000_000) / 1_000_000;
}
