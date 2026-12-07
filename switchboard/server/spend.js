// Daily API spend. The ceiling is checked before a call is sent, and the
// call that crosses it is the last one that day. Prices for Claude are the
// list prices cached on 3 Nov 2026. Anything else uses a high fallback so an
// unlisted model cannot hide under the ceiling.
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_DAILY_USD = 25;

const PRICES = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};
const FALLBACK = [15, 75];
const KEEP_DAYS = 14;

export class SpendCeilingError extends Error {
  constructor(ceiling) {
    super(`Today's API spend has reached the ceiling ($${ceiling.toFixed(2)}). This request was not sent. You can raise the ceiling in Settings.`);
    this.name = 'SpendCeilingError';
    this.ceiling = ceiling;
  }
}

export function priceFor(model) {
  const id = String(model || '');
  if (PRICES[id]) return PRICES[id];
  if (id.startsWith('claude-opus')) return PRICES['claude-opus-5-5'];
  if (id.startsWith('claude-sonnet')) return PRICES['claude-sonnet-5-5'];
  if (id.startsWith('claude-haiku')) return PRICES['claude-haiku-5-5'];
  return FALLBACK;
}

export function estimateUsd(model, usage) {
  const [inputPrice, outputPrice] = priceFor(model);
  const input = number(usage?.input);
  const output = number(usage?.output);
  return (input * inputPrice + output * outputPrice) / 1_000_000;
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
    return number(this.data.days[this.dayKey(at)]?.usd);
  }

  blocked(at = this.now()) {
    return cents(this.todayUsd(at)) >= cents(this.ceiling());
  }

  assertRoom(at = this.now()) {
    if (this.blocked(at)) throw new SpendCeilingError(this.ceiling());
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

  async record({ model, provider, usage, at = this.now() } = {}) {
    const key = this.dayKey(at);
    const bucket = this.data.days[key] || { usd: 0, calls: 0 };
    const usd = estimateUsd(model, usage);
    bucket.usd = roundUsd(number(bucket.usd) + usd);
    bucket.calls = (bucket.calls || 0) + 1;
    if (provider) bucket.lastProvider = String(provider).slice(0, 80);
    if (model) bucket.lastModel = String(model).slice(0, 120);
    this.data.days[key] = bucket;
    this.#prune(at);
    await this.store.write('spend.json', this.data);
    return this.summary(at);
  }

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
