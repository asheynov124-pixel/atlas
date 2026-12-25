// Ordinary deep research. Perplexity's Agent API retrieves pages at effort
// high, or xhigh when the question asks for an exhaustive pass. Claude Opus
// 5.5 writes the memo. A quotation that is not in the fetched page is dropped.
// Statista, PitchBook, and CB Insights stay on Perplexity Computer: this
// module does not call them and does not reimplement them.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import { newId, isId } from './store.js';
import { HttpError } from './engine.js';
import { listModels, rejectPrivateServiceUrl, anthropicClientFor, hostedServiceFetch, usageFromAnthropic } from './providers.js';
import { SpendCeilingError, estimateUsd, reserveUsd, textTokens } from './spend.js';

export const OPUS_ID = 'claude-opus-5-5';
export const PAGE_LIMIT = 8;
const MEMO_TOKENS = 32_000;
const PAGE_CHARS = 12_000;
// Perplexity names its charge with the result. These stand in until then, and
// for a search that was paid for and never came back. They are guesses, on
// the high side.
const AGENT_USD = { high: 2, xhigh: 5 };

const COMPUTER_DATABASES = [
  { id: 'statista', label: 'Statista', pattern: /\bstatista\b/i },
  { id: 'pitchbook', label: 'PitchBook', pattern: /\bpitchbook\b/i },
  { id: 'cbinsights', label: 'CB Insights', pattern: /\bcb\s*insights\b/i },
];

const AGENT_INSTRUCTIONS =
  'Fetch the pages you rely on. Ordinary web pages are in scope. Do not use Statista, PitchBook, or CB Insights; those databases are not on this call.';

const MEMO_SYSTEM = [
  'You write a research memo from the fetched pages in the user message. Those pages are the only source you may use.',
  'Each sentence is one claim. A sentence that states a fact carries the citations that support that sentence: the pageId you were given, and a quotation copied from that page.',
  'The quotation must appear in that page. Put each citation on the sentence it supports. Do not gather citations into a footnote or a source list.',
  'If a sentence needs no source, give it an empty citations list. If the pages do not support a claim, leave the claim out.',
  'Do not cite Statista, PitchBook, or CB Insights. Do not add facts from memory.',
].join(' ');

const MEMO_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    sentences: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', description: 'One sentence, with no footnote markers.' },
          citations: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                pageId: { type: 'string', description: 'The pageId of the fetched page, exactly as given.' },
                quote: { type: 'string', description: 'Exact words from that page that support this sentence.' },
              },
              required: ['pageId', 'quote'],
            },
          },
        },
        required: ['text', 'citations'],
      },
    },
  },
  required: ['sentences'],
};

const PERPLEXITY_MISSING =
  'Ordinary research needs a Perplexity connection. Under Connections, choose Other, set the address to https://api.perplexity.ai, and paste an API key. Perplexity Computer stays separate: it is the path for Statista, PitchBook, and CB Insights.';
const CLAUDE_MISSING = 'The memo is written by Claude Opus 5.5. Add a Claude connection under Connections.';

const active = new Map();
const retired = new Set();

// ---------------------------------------------------------------- quote check
// Ported from litigation-suite/src/model.ts. The suite stays its own app;
// only this check is copied. A quotation matches when each piece, split on
// ellipses and bracketed alterations, appears in the source in order.

export const squash = (s) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9]+/g, ' ').trim();

export function quoteAppears(quote, source) {
  const src = squash(source);
  const parts = String(quote).split(/\.\s?\.\s?\.\s?\.?|…|\[[^\]]*\]/).map(squash).filter((p) => p.length > 0);
  if (!parts.length) return false;
  let from = 0;
  for (const p of parts) {
    const at = src.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}

// ---------------------------------------------------------------- routing

export function researchEffort(question) {
  const q = String(question || '');
  if (/\bxhigh\b/i.test(q) || /\bexhaustive\b/i.test(q)) return 'xhigh';
  return 'high';
}

export function researchRoute(question) {
  const databases = COMPUTER_DATABASES.filter((d) => d.pattern.test(String(question || '')));
  if (databases.length) return { path: 'computer', databases, effort: null };
  return { path: 'agent', databases: [], effort: researchEffort(question) };
}

export function computerNote(databases) {
  const labels = databases.map((d) => d.label);
  const list = labels.join(', ');
  const verb = labels.length === 1 ? 'is' : 'are';
  return `${list} ${verb} not part of ordinary research. Perplexity Computer is the path for Statista, PitchBook, and CB Insights, and this thread does not call those databases. Ask the rest of the question on its own if you still want a memo.`;
}

export function cleanQuestion(value) {
  const question = String(value || '').trim();
  if (!question) throw new HttpError(400, 'Ask a question first.');
  if (question.length > 8000) throw new HttpError(400, 'That question is too long.');
  return question;
}

export function findPerplexity(providers) {
  const matches = (providers || []).filter((p) => {
    const preset = String(p.preset || '').toLowerCase();
    const name = String(p.name || '').toLowerCase();
    const base = String(p.baseUrl || '').toLowerCase();
    return preset === 'perplexity' || name === 'perplexity' || base.includes('api.perplexity.ai');
  });
  return matches.find((p) => p.apiKey) || matches[0] || null;
}

export function findClaude(providers) {
  const list = (providers || []).filter((p) => p.preset === 'anthropic' || p.type === 'anthropic');
  return list.find((p) => p.preset === 'anthropic') || list[0] || null;
}

export function chooseOpus(models) {
  const ids = (models || []).map((m) => m.id).filter(Boolean);
  if (ids.includes(OPUS_ID)) return OPUS_ID;
  return ids.find((id) => id.startsWith(`${OPUS_ID}-`) || id.startsWith(`${OPUS_ID}@`)) || OPUS_ID;
}

// ---------------------------------------------------------------- agent request

export function agentOrigin(baseUrl) {
  const text = String(baseUrl || 'https://api.perplexity.ai').trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('The Perplexity address is not a URL. Use https://api.perplexity.ai.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('The Perplexity address must start with https://.');
  return url.origin;
}

export function agentRequest(question, effort) {
  if (effort !== 'high' && effort !== 'xhigh') throw new Error('Ordinary research runs at effort high, or xhigh for an exhaustive pass.');
  return {
    effort,
    background: true,
    input: question,
    instructions: AGENT_INSTRUCTIONS,
    tools: [{ type: 'web_search' }, { type: 'fetch_url', max_urls: PAGE_LIMIT }],
  };
}

function providerMessage(body, status) {
  const detail = body?.error?.message || body?.error || body?.message || '';
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail || '');
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  return clean || `Perplexity returned HTTP ${status} with no explanation.`;
}

async function readJsonResponse(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 500) };
  }
}

function settled(response) {
  const status = response?.status;
  if (!status && Array.isArray(response?.output)) return 'completed';
  return status || '';
}

function delay(ms, signal) {
  if (signal?.aborted) {
    const err = new Error('The run was stopped.');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('The run was stopped.');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Perplexity's own figure. With token counts and no figure, the high price for
// a model that is not listed. With neither, undefined: the stand-in stays.
function agentCharge(usage) {
  const total = Number(usage?.cost?.total_cost);
  if (Number.isFinite(total) && total > 0) return total;
  return estimateUsd('', { input: usage?.input_tokens, output: usage?.output_tokens }) || undefined;
}

export async function callAgent({ apiKey, baseUrl, question, effort, signal, onBilled, fetchImpl = globalThis.fetch, sleep = delay }) {
  const origin = agentOrigin(baseUrl);
  const pin = await rejectPrivateServiceUrl(origin);
  const send = pin ? hostedServiceFetch : fetchImpl;
  const res = await send(`${origin}/v1/agent`, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(agentRequest(question, effort)),
    signal,
  });
  if (res.ok) onBilled?.();
  let current = await readJsonResponse(res);
  if (!res.ok) throw Object.assign(new Error(providerMessage(current, res.status)), { status: res.status });
  const deadline = Date.now() + (effort === 'xhigh' ? 20 * 60_000 : 12 * 60_000);
  const { id } = current;
  let wait = 2000;
  while (settled(current) === 'queued' || settled(current) === 'in_progress') {
    if (!id) throw new Error('Perplexity did not return a response id to check.');
    if (Date.now() > deadline) throw new Error(`Perplexity was still working when the time limit ran out. (Response id: ${id})`);
    await sleep(wait, signal);
    wait = 2000;
    // The search goes on, and is paid for, whether or not one check gets
    // through. A lost connection or a busy answer means asking again.
    let poll;
    let body;
    try {
      poll = await send(`${origin}/v1/responses/${encodeURIComponent(id)}`, {
        headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
        signal,
      });
      body = await readJsonResponse(poll);
    } catch (err) {
      if (signal?.aborted) throw err;
      continue;
    }
    if (poll.ok) current = body;
    else if (poll.status === 429) wait = 10_000;
    else if (poll.status !== 408 && poll.status < 500) throw new Error(providerMessage(body, poll.status));
  }
  onBilled?.(agentCharge(current.usage));
  const status = settled(current);
  if (status === 'failed' || status === 'cancelled' || status === 'incomplete') {
    throw new Error(current.error?.message || `Perplexity ${status} this research.`);
  }
  return current;
}

// ---------------------------------------------------------------- pages

export function canonicalUrl(raw) {
  try {
    const url = new URL(raw);
    url.hash = '';
    if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
    let href = url.href;
    if (href.endsWith('/') && url.pathname !== '/') href = href.slice(0, -1);
    return href;
  } catch {
    return '';
  }
}

export function pagesFromAgent(output) {
  const pages = new Map();
  const touch = (url, title) => {
    const key = canonicalUrl(url);
    if (!key.startsWith('https:')) return null;
    let page = pages.get(key);
    if (!page) {
      page = { url: key, title: title || key, fetched: '', snippet: '' };
      pages.set(key, page);
    } else if (title && (page.title === page.url || !page.title)) {
      page.title = title;
    }
    return page;
  };
  const join = (left, right) => {
    const piece = String(right || '').trim();
    if (!piece) return left;
    return left.includes(piece) ? left : `${left}\n${piece}`.trim();
  };
  for (const item of output || []) {
    if (item?.type === 'search_results') {
      for (const result of item.results || []) {
        const page = touch(result.url, result.title);
        if (page) page.snippet = join(page.snippet, result.snippet);
      }
    } else if (item?.type === 'fetch_url_results') {
      for (const content of item.contents || []) {
        const page = touch(content.url, content.title);
        if (page) page.fetched = join(page.fetched, content.snippet);
      }
    }
  }
  return [...pages.values()];
}

export function isPrivateAddress(address) {
  const ip = String(address || '').toLowerCase().split('%')[0];
  const version = net.isIP(ip);
  if (version === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      return net.isIP(mapped) === 4 ? isPrivateAddress(mapped) : true;
    }
    const head = Number.parseInt(ip.split(':')[0] || '0', 16);
    if (head >= 0xfc00 && head <= 0xfdff) return true;
    if (head >= 0xfe80 && head <= 0xfebf) return true;
    if (head >= 0xff00) return true;
    return false;
  }
  return true;
}

export async function vetUrl(raw, lookup = dns.lookup) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('That page address is not a URL.');
  }
  if (url.protocol !== 'https:') throw new Error('Only public https pages are fetched.');
  if (url.username || url.password) throw new Error('That page address is not public.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('That page address is not public.');
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error('That page address is not public.');
    return { href: url.href, address: host, family: net.isIP(host) };
  }
  let records;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('That page address did not resolve.');
  }
  const list = (Array.isArray(records) ? records : [records]).map((record) => {
    const address = typeof record === 'string' ? record : record?.address;
    return { address, family: record?.family || net.isIP(address) };
  });
  if (!list.length || list.some((record) => isPrivateAddress(record.address))) throw new Error('That page address is not public.');
  return { href: url.href, address: list[0].address, family: list[0].family === 6 ? 6 : 4 };
}

// The connection uses this lookup and no other, so a later answer for the same
// name cannot move the socket onto a private or metadata address.
function pinLookup(address, family) {
  const pinnedFamily = family === 6 ? 6 : 4;
  return function lookupPinned(_hostname, options, callback) {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    if (options?.all) callback(null, [{ address, family: pinnedFamily }]);
    else callback(null, address, pinnedFamily);
  };
}

function readNode(res, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).subarray(0, limit));
    };
    const fail = (err) => {
      if (settled) return;
      if (size > 0) finish();
      else {
        settled = true;
        reject(err);
      }
    };
    res.on('error', fail);
    res.on('end', finish);
    res.on('close', finish);
    res.on('data', (chunk) => {
      if (settled || size >= limit) return;
      const buf = Buffer.from(chunk);
      const room = limit - size;
      chunks.push(buf.subarray(0, room));
      size += Math.min(buf.length, room);
      if (size >= limit) {
        // destroy() with no error emits close, not end, so settle before that.
        finish();
        res.destroy?.();
      }
    });
  });
}

function requestPinned(vetted, { signal, headers }) {
  if (isPrivateAddress(vetted.address)) return Promise.reject(new Error('That page address is not public.'));
  const url = new URL(vetted.href);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname,
      servername: url.hostname,
      port: url.port || 443,
      method: 'GET',
      path: `${url.pathname}${url.search}`,
      headers,
      lookup: pinLookup(vetted.address, vetted.family),
      signal,
    }, (res) => {
      resolve({
        status: res.statusCode || 0,
        header(name) {
          const value = res.headers?.[String(name).toLowerCase()];
          if (Array.isArray(value)) return value[0] ?? null;
          return value ?? null;
        },
        read: (limit) => readNode(res, limit),
        dump() {
          res.on('error', () => {});
          res.resume?.();
        },
      });
    });
    req.on('error', reject);
    req.end();
  });
}

export function htmlToText(html) {
  const stripped = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const decoded = stripped
    .replace(/&#(\d+);/g, (_, n) => charOf(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => charOf(Number.parseInt(n, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
  return decoded.replace(/\s+/g, ' ').trim().slice(0, 80_000);
}

function charOf(n) {
  if (!Number.isFinite(n) || n < 0 || n > 0x10ffff) return ' ';
  if (n < 32 && n !== 9 && n !== 10) return ' ';
  return String.fromCodePoint(n);
}

const PAGE_HEADERS = { accept: 'text/html, text/plain;q=0.9', 'user-agent': 'SwitchboardResearch/0.1' };

function stopped() {
  const err = new Error('The run was stopped.');
  err.name = 'AbortError';
  return err;
}

export async function fetchPublicPage(pageUrl, { signal, lookup } = {}) {
  let current = await vetUrl(pageUrl, lookup);
  for (let hop = 0; hop < 3; hop++) {
    if (signal?.aborted) throw stopped();
    const hopSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000);
    const res = await requestPinned(current, { signal: hopSignal, headers: PAGE_HEADERS });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.header('location');
      res.dump();
      if (!loc) return '';
      try {
        current = await vetUrl(new URL(loc, current.href).href, lookup);
      } catch {
        return '';
      }
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      res.dump();
      return '';
    }
    const type = res.header('content-type') || '';
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
      res.dump();
      return '';
    }
    const text = new TextDecoder().decode(await res.read(1_000_000));
    return /html/i.test(type) ? htmlToText(text) : text.replace(/\s+/g, ' ').trim().slice(0, 80_000);
  }
  return '';
}

export async function fetchPages(candidates, { signal, fetchPage } = {}) {
  const picked = [];
  for (const page of candidates || []) {
    if (picked.length >= PAGE_LIMIT) break;
    if (!page?.url?.startsWith('https:')) continue;
    picked.push(page);
  }
  const out = [];
  for (const page of picked) {
    if (signal?.aborted) throw stopped();
    let body = '';
    if (fetchPage) {
      try {
        body = String((await fetchPage(page.url, { signal })) || '');
      } catch (err) {
        if (signal?.aborted) throw err?.name === 'AbortError' ? err : stopped();
        body = '';
      }
    }
    if (signal?.aborted) throw stopped();
    const ours = body.trim();
    const fromTool = String(page.fetched || '').trim();
    // A short fetch is often a block page. Keep it when it is real text, and
    // fall back to the page Perplexity fetched when our copy is thinner.
    const fetched = ours.length >= 80 || (ours && ours.length >= fromTool.length) ? ours : fromTool;
    if (!fetched) continue;
    out.push({ url: page.url, title: page.title || page.url, fetched });
  }
  return out.map((page, i) => ({ ...page, id: `p${i + 1}` }));
}

// ---------------------------------------------------------------- memo

export function memoRequest({ model, question, pages }) {
  const packet = pages
    .map((page) => `### pageId=${page.id}\n${page.title}\n${page.url}\n${page.fetched.slice(0, PAGE_CHARS)}`)
    .join('\n\n');
  return {
    model,
    max_tokens: MEMO_TOKENS,
    thinking: { type: 'adaptive' },
    system: MEMO_SYSTEM,
    messages: [{ role: 'user', content: `QUESTION: ${question}\n\nFETCHED PAGES\n\n${packet}` }],
    output_config: { format: { type: 'json_schema', schema: MEMO_SCHEMA } },
  };
}

export function draftFromMessage(message) {
  if (message?.parsed_output && typeof message.parsed_output === 'object') return message.parsed_output;
  const text = (message?.content || [])
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  if (!text) throw new Error('Claude did not return a memo.');
  try {
    const draft = JSON.parse(text);
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('not an object');
    return draft;
  } catch {
    throw new Error('Claude did not return a memo.');
  }
}

// `onUsage` hears the token counts as they stand, from the first event on, so
// a memo that is stopped or declined is still counted.
export async function writeMemo({ provider, model, question, pages, signal, models = [], onUsage }) {
  const params = memoRequest({ model, question, pages });
  const info = models.find((item) => item.id === model);
  if (provider.baseUrl && !info?.adaptive) delete params.thinking;
  // Streamed, because the SDK refuses a long reply over a single response.
  const stream = (await anthropicClientFor(provider)).messages.stream(params, { signal });
  let usage = {};
  let written = 0;
  for await (const event of stream) {
    if (event.type === 'message_start') usage = usageFromAnthropic(event.message.usage);
    else if (event.type === 'content_block_delta') written += (event.delta.text || event.delta.thinking || '').length;
    onUsage?.({ ...usage, output: Math.max(usage.output || 0, Math.ceil(written / 3)) });
  }
  const message = await stream.finalMessage();
  onUsage?.(usageFromAnthropic(message.usage));
  if (message.stop_reason === 'max_tokens') throw new Error('The memo reached the length limit before it was finished. Ask a narrower question.');
  if (message.stop_reason === 'refusal') throw new Error('Claude declined to write this memo.');
  return { ...draftFromMessage(message), model: message.model || model };
}

export function verifyMemo(draft, pages) {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const byUrl = new Map(pages.map((page) => [canonicalUrl(page.url), page]));
  let dropped = 0;
  const sentences = [];
  for (const sentence of Array.isArray(draft?.sentences) ? draft.sentences : []) {
    const text = String(sentence?.text || '').replace(/\s*\[p\d+\]/g, '').trim();
    if (!text) continue;
    const raw = Array.isArray(sentence?.citations) ? sentence.citations : [];
    const citations = [];
    for (const citation of raw) {
      const page = byId.get(citation?.pageId) || byUrl.get(canonicalUrl(citation?.url));
      const quote = String(citation?.quote || '').trim();
      if (!page?.fetched || !quoteAppears(quote, page.fetched)) {
        dropped += 1;
        continue;
      }
      citations.push({ pageId: page.id, url: page.url, title: page.title || page.url, quote });
    }
    if (raw.length && !citations.length) continue;
    sentences.push({ text, citations });
  }
  return { sentences, dropped };
}

export function droppedLine(count) {
  const noun = count === 1 ? 'quotation' : 'quotations';
  if (!count) return '0 quotations dropped. Each quotation above was matched against the fetched page.';
  return `${count} ${noun} dropped, because those words were not in the fetched page.`;
}

export function memoText(turn) {
  if (turn.path === 'computer') return `Question\n${turn.question}\n\n${turn.note}`;
  if (!turn.memo) return `Question\n${turn.question}`;
  const memo = turn.memo;
  const lines = ['Question', turn.question, '', 'Memo', ''];
  for (const sentence of memo.sentences || []) {
    lines.push(sentence.text);
    for (const citation of sentence.citations || []) {
      lines.push(`  ${citation.title}`);
      lines.push(`  ${citation.url}`);
      lines.push(`  "${citation.quote}"`);
    }
    lines.push('');
  }
  lines.push(droppedLine(memo.dropped || 0));
  const pages = memo.pagesRead || 0;
  lines.push(`Fetched ${pages} ${pages === 1 ? 'page' : 'pages'} at effort ${turn.effort}. Claude Opus 5.5 wrote the memo.`);
  return lines.join('\n');
}

export async function conductResearch(question, hooks = {}) {
  const decision = researchRoute(question);
  if (decision.path === 'computer') {
    return {
      path: 'computer',
      effort: null,
      databases: decision.databases.map((d) => d.id),
      note: computerNote(decision.databases),
      memo: null,
    };
  }
  if (typeof hooks.retrieve !== 'function' || typeof hooks.write !== 'function') {
    throw new Error('Research is missing its retrieval or its writer.');
  }
  const retrieved = await hooks.retrieve(question, decision.effort, hooks.signal);
  if (hooks.signal?.aborted) throw stopped();
  const pages = await fetchPages(pagesFromAgent(retrieved?.output), { signal: hooks.signal, fetchPage: hooks.fetchPage });
  if (hooks.signal?.aborted) throw stopped();
  const draft = pages.length ? await hooks.write({ question, pages, effort: decision.effort, signal: hooks.signal }) : { sentences: [] };
  const checked = verifyMemo(draft, pages);
  return {
    path: 'agent',
    effort: decision.effort,
    databases: [],
    note: '',
    memo: {
      sentences: checked.sentences,
      dropped: checked.dropped,
      pagesRead: pages.length,
      model: draft.model || OPUS_ID,
    },
  };
}

// ---------------------------------------------------------------- threads

function researchDir(store) {
  const dir = path.join(store.dir, 'research');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function readDisk(store, id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(store.dir, 'research', `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

function saveThread(store, thread) {
  researchDir(store);
  return store.write(path.join('research', `${thread.id}.json`), thread);
}

export function publicThread(thread) {
  return {
    id: thread.id,
    title: thread.title || '',
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    status: thread.status,
    progress: thread.progress || '',
    error: thread.error || '',
    pendingQuestion: thread.pendingQuestion || '',
    turns: (thread.turns || []).map((turn) => ({
      id: turn.id,
      question: turn.question,
      at: turn.at,
      path: turn.path,
      effort: turn.effort,
      databases: turn.databases || [],
      note: turn.note || '',
      memo: turn.memo
        ? {
            sentences: turn.memo.sentences || [],
            dropped: turn.memo.dropped || 0,
            pagesRead: turn.memo.pagesRead || 0,
            model: turn.memo.model || '',
          }
        : null,
    })),
  };
}

function summary(thread) {
  return { id: thread.id, title: thread.title || '', updatedAt: thread.updatedAt, status: thread.status };
}

export function getThread(store, id) {
  if (!isId(id)) return null;
  const live = active.get(id)?.thread;
  if (live) return live;
  const thread = readDisk(store, id);
  if (thread?.status === 'running') {
    thread.status = 'error';
    thread.progress = '';
    thread.pendingQuestion = '';
    thread.error = 'This research stopped when Switchboard restarted.';
    saveThread(store, thread);
  }
  return thread;
}

export function listThreads(store) {
  const dir = path.join(store.dir, 'research');
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    names = [];
  }
  const seen = new Set();
  const out = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const id = name.slice(0, -5);
    if (!isId(id)) continue;
    const thread = getThread(store, id);
    if (!thread) continue;
    seen.add(id);
    out.push(summary(thread));
  }
  for (const [id, job] of active) {
    if (!seen.has(id)) out.push(summary(job.thread));
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

function blankThread(question) {
  const now = Date.now();
  return {
    id: newId('r'),
    title: question.replace(/\s+/g, ' ').slice(0, 80),
    createdAt: now,
    updatedAt: now,
    status: 'running',
    progress: 'Starting…',
    error: '',
    pendingQuestion: question,
    turns: [],
  };
}

async function settle(store, thread) {
  if (retired.has(thread.id)) {
    active.delete(thread.id);
    return;
  }
  // Stay in `active` until the finished thread is on disk. A poll in between
  // must read this object, not the running copy, or it would save a restart
  // error over the memo.
  thread.pendingQuestion = '';
  thread.progress = thread.status === 'running' ? '' : thread.progress;
  if (thread.status === 'running') thread.status = 'done';
  thread.updatedAt = Date.now();
  try {
    await saveThread(store, thread);
  } catch (err) {
    console.error(`[research] could not save ${thread.id}: ${err.message}`);
  } finally {
    // A failed save must not leave the finished turn in `active`, or a follow-up
    // is refused for the life of the process. The poll race stays closed because
    // this runs only after the write has settled.
    active.delete(thread.id);
  }
}

// Holds the price of both steps before either starts, so the owner is never
// charged for the search and then refused the memo.
function holdResearch(spend, question, effort) {
  if (!spend) return null;
  const inputTokens = textTokens(question) + textTokens(MEMO_SYSTEM) + Math.ceil((PAGE_LIMIT * PAGE_CHARS) / 3);
  const memoUsd = reserveUsd(OPUS_ID, { inputTokens, maxOutputTokens: MEMO_TOKENS });
  try {
    return { searchUsd: AGENT_USD[effort], search: spend.beginCall({ usd: AGENT_USD[effort] }), memoUsd, memo: spend.hold({ usd: memoUsd }) };
  } catch (err) {
    if (err instanceof SpendCeilingError) throw new HttpError(429, err.message);
    throw err;
  }
}

async function runAgentTurn(store, thread, question, signal, hooks = {}, held = null) {
  const { spend } = hooks;
  // Without a ledger the step just runs.
  const paid = (job, work) => (held ? spend.job({ ...job, signal }, work) : work(() => {}));
  const decision = researchRoute(question);
  thread.progress = `Retrieving sources at effort ${decision.effort}…`;
  const result = await conductResearch(question, {
    signal,
    retrieve: hooks.retrieve || ((q, effort, sig) => {
      const perplexity = findPerplexity(store.config.providers);
      return paid({ usd: held?.searchUsd, hold: held?.search, model: 'perplexity-agent', provider: perplexity.name }, (onBilled) =>
        callAgent({ apiKey: perplexity.apiKey, baseUrl: perplexity.baseUrl, question: q, effort, signal: sig, onBilled }));
    }),
    fetchPage: hooks.fetchPage || ((url, opts) => fetchPublicPage(url, opts)),
    write: hooks.write || (async ({ question: q, pages, signal: sig }) => {
      thread.progress = 'Writing the memo…';
      const claude = findClaude(store.config.providers);
      const listed = await listModels(claude).catch(() => ({ models: [] }));
      const models = listed.models || [];
      const model = chooseOpus(models);
      return paid({ usd: held?.memoUsd, hold: held?.memo, model, provider: claude.name }, (charge) =>
        writeMemo({ provider: claude, model, question: q, pages, signal: sig, models, onUsage: (usage) => charge(estimateUsd(model, usage)) }));
    }),
  });
  thread.turns.push({
    id: newId('t'),
    question,
    at: Date.now(),
    path: 'agent',
    effort: result.effort,
    databases: [],
    note: '',
    memo: result.memo,
  });
  thread.status = 'done';
  thread.error = '';
  thread.progress = '';
}

export async function startResearch(store, threadId, rawQuestion, hooks = {}) {
  const question = cleanQuestion(rawQuestion);
  const decision = researchRoute(question);
  let thread = threadId ? getThread(store, threadId) : null;
  if (threadId && !thread) throw new HttpError(404, 'That research thread no longer exists.');
  if (thread && active.has(thread.id)) throw new HttpError(409, 'Wait for the current research to finish.');
  if (decision.path === 'computer') {
    if (!thread) thread = blankThread(question);
    else thread.updatedAt = Date.now();
    thread.pendingQuestion = '';
    thread.progress = '';
    thread.error = '';
    thread.status = 'done';
    if (!thread.title) thread.title = question.replace(/\s+/g, ' ').slice(0, 80);
    thread.turns.push({
      id: newId('t'),
      question,
      at: Date.now(),
      path: 'computer',
      effort: null,
      databases: decision.databases.map((d) => d.id),
      note: computerNote(decision.databases),
      memo: null,
    });
    await saveThread(store, thread);
    store.appendAudit({ kind: 'research', path: 'computer' });
    return thread;
  }
  if (typeof hooks.retrieve !== 'function') {
    const perplexity = findPerplexity(store.config.providers);
    if (!perplexity?.apiKey) throw new HttpError(400, PERPLEXITY_MISSING);
    if (!findClaude(store.config.providers)) throw new HttpError(400, CLAUDE_MISSING);
  }
  const held = holdResearch(hooks.spend, question, decision.effort);
  if (!thread) thread = blankThread(question);
  else {
    thread.status = 'running';
    thread.error = '';
    thread.progress = 'Starting…';
    thread.pendingQuestion = question;
    thread.updatedAt = Date.now();
  }
  const controller = new AbortController();
  const job = { controller, thread, done: null };
  active.set(thread.id, job);
  job.done = runAgentTurn(store, thread, question, controller.signal, hooks, held)
    .catch((err) => {
      const stopped = controller.signal.aborted || err?.name === 'AbortError';
      thread.turns.push({
        id: newId('t'),
        question,
        at: Date.now(),
        path: 'agent',
        effort: researchEffort(question),
        databases: [],
        note: '',
        memo: null,
      });
      thread.status = 'error';
      thread.progress = '';
      thread.pendingQuestion = '';
      thread.error = stopped ? 'You stopped this research.' : String(err?.message || err).replace(/\s+/g, ' ').slice(0, 500);
    })
    .finally(() => {
      // Whichever step never ran.
      if (held) for (const id of [held.search, held.memo]) hooks.spend.release(id);
      return settle(store, thread);
    });
  await saveThread(store, thread);
  store.appendAudit({ kind: 'research', path: 'agent', effort: decision.effort });
  return thread;
}

export function stopResearch(id) {
  const job = active.get(id);
  if (!job) return false;
  job.controller.abort();
  return true;
}

export async function deleteThread(store, id) {
  if (!isId(id)) return false;
  const job = active.get(id);
  const file = path.join(store.dir, 'research', `${id}.json`);
  const existed = Boolean(job) || fs.existsSync(file);
  retired.add(id);
  job?.controller.abort();
  try {
    await job?.done;
  } catch {
    // The turn records its own outcome.
  }
  active.delete(id);
  await fsp.rm(file, { force: true });
  return existed;
}

export function mountResearch(route, { store, spend }) {
  route('GET', '/api/research', () => ({ threads: listThreads(store) }));

  route('POST', '/api/research', async (c) => {
    const body = await c.body();
    const thread = await startResearch(store, null, body.question, { spend });
    return { thread: publicThread(thread) };
  });

  route('GET', '/api/research/:id', (c) => {
    const thread = getThread(store, c.params.id);
    if (!thread) throw new HttpError(404, 'That research thread no longer exists.');
    return { thread: publicThread(thread) };
  });

  route('POST', '/api/research/:id/stop', (c) => {
    if (!getThread(store, c.params.id)) throw new HttpError(404, 'That research thread no longer exists.');
    stopResearch(c.params.id);
    return { ok: true };
  });

  route('DELETE', '/api/research/:id', async (c) => {
    const ok = await deleteThread(store, c.params.id);
    if (!ok) throw new HttpError(404, 'That research thread no longer exists.');
    return { ok: true };
  });

  route('POST', '/api/research/:id', async (c) => {
    const body = await c.body();
    const thread = await startResearch(store, c.params.id, body.question, { spend });
    return { thread: publicThread(thread) };
  });
}
