// Model connections. Three wire formats cover every provider:
//   anthropic  - Claude, through the official Anthropic SDK
//   responses  - the OpenAI-style Responses API (OpenAI, xAI)
//   chat       - OpenAI-style chat completions (Gemini, OpenRouter, Ollama, most others)
//
// Each adapter is an async generator that yields
//   { type: 'text' | 'thinking' | 'notice', text }
// and finishes with one
//   { type: 'done', message: { text, thinking, toolCalls, raw, stop, usage, servedBy, refusal } }
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';

export const PRESETS = [
  { key: 'anthropic', label: 'Claude (Anthropic)', type: 'anthropic', baseUrl: '', needsKey: false,
    keyHint: 'Leave blank to use this computer\'s Anthropic sign-in (ant auth login) or ANTHROPIC_API_KEY.' },
  { key: 'xai', label: 'Grok (xAI)', type: 'responses', baseUrl: 'https://api.x.ai/v1', needsKey: true },
  { key: 'openai', label: 'OpenAI', type: 'responses', baseUrl: 'https://api.openai.com/v1', needsKey: true },
  { key: 'gemini', label: 'Gemini (Google)', type: 'chat', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true },
  // Meta recommends its Responses API: it is the only one that lets Muse keep
  // its reasoning from one step of a task to the next (see sealedReasoning).
  { key: 'meta', label: 'Muse (Meta)', type: 'responses', baseUrl: 'https://api.meta.ai/v1', needsKey: true,
    keyHint: 'Create a key at dev.meta.ai: Model API dashboard, API keys tab. It starts with LLM_ and is shown only once.' },
  { key: 'openrouter', label: 'OpenRouter', type: 'chat', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true },
  { key: 'groq', label: 'Groq', type: 'chat', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true },
  { key: 'mistral', label: 'Mistral', type: 'chat', baseUrl: 'https://api.mistral.ai/v1', needsKey: true },
  { key: 'deepseek', label: 'DeepSeek', type: 'chat', baseUrl: 'https://api.deepseek.com/v1', needsKey: true },
  { key: 'together', label: 'Together AI', type: 'chat', baseUrl: 'https://api.together.xyz/v1', needsKey: true },
  { key: 'ollama', label: 'Ollama (models on this computer)', type: 'chat', baseUrl: 'http://localhost:11434/v1', needsKey: false },
  { key: 'lmstudio', label: 'LM Studio (models on this computer)', type: 'chat', baseUrl: 'http://localhost:1234/v1', needsKey: false },
  { key: 'custom', label: 'Other (any compatible API)', type: 'chat', baseUrl: '', needsKey: false, custom: true,
    keyHint: 'Paste the key the service gave you, or leave blank if it needs none.' },
];

export const PROVIDER_TYPES = ['anthropic', 'responses', 'chat'];

// Claude models for which a declined request is re-run on another Claude
// model inside the same call (Anthropic's server-side fallback).
const FALLBACK_MODELS = /^claude-(fable-5(-[12])?|opus-5(-5)?|sonnet-5-5)$/;

// Ids that list alongside chat models but cannot hold a conversation.
const NOT_CHAT = /(embed|whisper|tts|dall-e|moderation|transcri|realtime|audio|image|imagen|veo|rerank|aqa|guard|sora|speech|video|babbage|davinci-00|^sam-\d)/i;

export class ProviderError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

// ---------------------------------------------------------------- HTTP

// A plain node:http(s) request. Unlike fetch it has no idle timeout, which
// matters for reasoning models that stay silent for minutes mid-stream.
function request(urlString, { method = 'GET', headers = {}, body, signal, timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      reject(new ProviderError(`"${urlString}" is not a valid address.`));
      return;
    }
    const lib = url.protocol === 'http:' ? http : https;
    const req = lib.request(url, { method, headers, signal }, (res) => resolve(res));
    if (timeoutMs) req.setTimeout(timeoutMs, () => req.destroy(new ProviderError(`${url.host} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`)));
    req.on('error', (err) => {
      if (signal?.aborted || err instanceof ProviderError) reject(err);
      else reject(new ProviderError(`Could not reach ${url.host} (${err.code || err.message}).`));
    });
    if (body) req.write(body);
    req.end();
  });
}

async function readBody(res, limit = 4_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res) {
    size += chunk.length;
    if (size > limit) throw new ProviderError('The provider sent an unexpectedly large reply.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function errorMessageFrom(text, status) {
  let detail = text.trim();
  try {
    const json = JSON.parse(text);
    const first = Array.isArray(json) ? json[0] : json;
    detail = first?.error?.message || first?.error || first?.message || first?.detail || detail;
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
  } catch {
    // Not JSON: fall through with the raw text.
  }
  detail = detail.replace(/\s+/g, ' ').slice(0, 600);
  return detail || `The provider returned HTTP ${status} with no explanation.`;
}

function joinUrl(base, pathname) {
  return base.replace(/\/+$/, '') + pathname;
}

function authHeaders(provider) {
  return provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {};
}

async function postStream(provider, pathname, body, signal) {
  const res = await request(joinUrl(provider.baseUrl, pathname), {
    method: 'POST',
    headers: { ...authHeaders(provider), 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new ProviderError(errorMessageFrom(await readBody(res), res.statusCode), res.statusCode);
  }
  return res;
}

// Server-sent events from a response stream: yields { event, data }.
export async function* sseEvents(stream) {
  const decoder = new TextDecoder();
  let buffer = '';
  const parse = (block) => {
    let event = '';
    const data = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    return data.length ? { event, data: data.join('\n') } : null;
  };
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let match;
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const parsed = parse(buffer.slice(0, match.index));
      buffer = buffer.slice(match.index + match[0].length);
      if (parsed) yield parsed;
    }
  }
  const parsed = parse(buffer);
  if (parsed) yield parsed;
}

// ---------------------------------------------------------------- models

function anthropicClient(provider) {
  const options = {};
  if (provider.apiKey) options.apiKey = provider.apiKey;
  if (provider.baseUrl) options.baseURL = provider.baseUrl;
  // With no key the SDK resolves credentials itself: ANTHROPIC_API_KEY,
  // ANTHROPIC_AUTH_TOKEN, or the profile saved by `ant auth login`.
  return new Anthropic(options);
}

const modelCache = new Map();
const MODEL_TTL_MS = 10 * 60_000;

async function fetchModels(provider) {
  if (provider.type === 'anthropic') {
    const client = anthropicClient(provider);
    const out = [];
    for await (const m of client.models.list()) {
      const caps = m.capabilities || {};
      out.push({
        id: m.id,
        label: m.display_name || m.id,
        maxOutput: m.max_tokens || null,
        adaptive: Boolean(caps.thinking?.types?.adaptive?.supported),
        effort: ['low', 'medium', 'high', 'xhigh', 'max'].filter((level) => caps.effort?.[level]?.supported),
      });
    }
    return out;
  }
  const res = await request(joinUrl(provider.baseUrl, '/models'), { headers: authHeaders(provider), timeoutMs: 20_000 });
  const text = await readBody(res);
  if (res.statusCode < 200 || res.statusCode >= 300) throw new ProviderError(errorMessageFrom(text, res.statusCode), res.statusCode);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProviderError('The provider\'s model list was not valid JSON. Check the base address.');
  }
  const list = Array.isArray(json) ? json : json.data || json.models || [];
  return list
    .map((m) => {
      const id = String(m.id || m.name || '').replace(/^models\//, '');
      return { id, label: typeof m.display_name === 'string' ? m.display_name : typeof m.name === 'string' && m.name !== m.id ? m.name.replace(/^models\//, '') : id };
    })
    .filter((m) => m.id && !NOT_CHAT.test(m.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function listModels(provider, { refresh = false } = {}) {
  const cached = modelCache.get(provider.id);
  if (cached && !refresh && Date.now() - cached.at < MODEL_TTL_MS) return cached;
  let entry;
  try {
    entry = { at: Date.now(), models: await fetchModels(provider), error: null };
  } catch (err) {
    entry = { at: Date.now(), models: cached?.models || [], error: friendlyError(err) };
  }
  for (const id of provider.extraModels || []) {
    if (!entry.models.some((m) => m.id === id)) entry.models.push({ id, label: id, manual: true });
  }
  modelCache.set(provider.id, entry);
  return entry;
}

export function forgetModels(providerId) {
  modelCache.delete(providerId);
}

export function modelInfo(provider, modelId) {
  return modelCache.get(provider.id)?.models.find((m) => m.id === modelId) || null;
}

// ---------------------------------------------------------------- errors

export function friendlyError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'Anthropic rejected the credentials. Check the API key in Connections, or sign in again on this computer.';
  if (err instanceof Anthropic.PermissionDeniedError) return `Anthropic refused access: ${err.message}`;
  if (err instanceof Anthropic.NotFoundError) return 'Anthropic does not recognise that model. Refresh the model list in Connections.';
  if (err instanceof Anthropic.RateLimitError) return 'Anthropic\'s rate limit was reached. Wait a moment and try again.';
  if (err instanceof Anthropic.BadRequestError) return `Anthropic rejected the request: ${err.message}`;
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic. Check this computer\'s internet connection.';
  if (err instanceof Anthropic.APIError) return `Anthropic returned an error${err.status ? ` (${err.status})` : ''}: ${err.message}`;
  // The SDK found no key and no saved sign-in before it sent anything.
  if (err instanceof Anthropic.AnthropicError && /authentication method/i.test(err.message)) {
    return 'No Anthropic credentials were found on this computer. Paste an API key into this connection, or run "ant auth login" in the Terminal tab and press Test again.';
  }
  if (err instanceof ProviderError) {
    if (err.status === 401 || err.status === 403) return `The provider rejected the API key (${err.status}). ${err.message}`;
    if (err.status === 404) return `The provider could not find that model or address (404). ${err.message}`;
    if (err.status === 429) return `The provider's rate limit or quota was reached (429). ${err.message}`;
    if (err.status) return `The provider returned an error (${err.status}): ${err.message}`;
    return err.message;
  }
  return err?.message || String(err);
}

function isBadRequest(err) {
  return err instanceof Anthropic.BadRequestError || (err instanceof ProviderError && (err.status === 400 || err.status === 422));
}

// ---------------------------------------------------------------- shared helpers

function parseToolInput(argsText) {
  if (argsText && typeof argsText === 'object') return { input: argsText, invalid: false };
  const text = String(argsText || '').trim();
  if (!text) return { input: {}, invalid: false };
  try {
    const input = JSON.parse(text);
    return input && typeof input === 'object' && !Array.isArray(input) ? { input, invalid: false } : { input: {}, invalid: true, rawInput: text };
  } catch {
    return { input: {}, invalid: true, rawInput: text };
  }
}

function newCallId() {
  return `call_${crypto.randomBytes(8).toString('hex')}`;
}

// Anthropic only accepts tool ids made of letters, digits, _ and -.
function safeId(id) {
  return String(id || 'call').replace(/[^a-zA-Z0-9_-]/g, '_');
}

// ---------------------------------------------------------------- Anthropic

// When a fallback model takes over mid-reply, only the text written before
// the switch may be sent back in later requests; the fallback marker itself
// stays where it was.
function sanitizeFallbackBlocks(blocks) {
  let last = -1;
  blocks.forEach((b, i) => {
    if (b.type === 'fallback') last = i;
  });
  if (last === -1) return { blocks, firstLive: 0 };
  const kept = blocks.filter((b, i) => i >= last || b.type === 'text' || b.type === 'fallback');
  return { blocks: kept, firstLive: kept.findIndex((b) => b.type === 'fallback' && b === blocks[last]) + 1 };
}

// ---------------------------------------------------------------- attached files

// Splits a user message into its text (with any attached text files folded
// in) and its images and PDFs. With `drop`, those are replaced by a line
// saying they were left out.
function userParts(m, drop = false) {
  const texts = [];
  const binary = [];
  for (const f of m.files || []) {
    if (f.kind === 'text') texts.push(`<file name="${f.name}">\n${f.text}\n</file>`);
    else if (drop) texts.push(`[An attached ${f.kind === 'pdf' ? 'PDF' : 'image'}, "${f.name}", could not be sent to this model.]`);
    else binary.push(f);
  }
  if (m.content) texts.push(m.content);
  return { text: texts.join('\n\n'), binary };
}

const dataUrl = (f) => `data:${f.type};base64,${f.data}`;

export function toAnthropicMessages(messages, { plain = false, dropFiles = false } = {}) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const { text, binary } = userParts(m, dropFiles);
      if (binary.length) {
        const content = binary.map((f) =>
          f.kind === 'pdf'
            ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data }, title: f.name }
            : { type: 'image', source: { type: 'base64', media_type: f.type, data: f.data } },
        );
        if (text) content.push({ type: 'text', text });
        out.push({ role: 'user', content });
      } else if (text) out.push({ role: 'user', content: text });
    } else if (m.role === 'assistant') {
      let blocks;
      if (!plain && m.raw?.kind === 'anthropic' && Array.isArray(m.raw.blocks) && m.raw.blocks.length) {
        // Replay Claude's own blocks untouched: thinking blocks are signed and
        // the API rejects them if anything around them was edited.
        blocks = m.raw.blocks;
      } else {
        blocks = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const call of m.toolCalls || []) blocks.push({ type: 'tool_use', id: safeId(call.id), name: call.name, input: call.input ?? {} });
      }
      if (blocks.length) out.push({ role: 'assistant', content: blocks });
    } else if (m.role === 'tool') {
      out.push({
        role: 'user',
        content: m.results.map((r) => ({
          type: 'tool_result',
          tool_use_id: safeId(r.callId),
          content: r.output || '(no output)',
          ...(r.isError ? { is_error: true } : {}),
        })),
      });
    }
  }
  return out;
}

async function* streamAnthropic(req, compat) {
  const { provider, model, system, messages, tools, effort, signal, settings } = req;
  const info = modelInfo(provider, model);
  const client = anthropicClient(provider);
  // Newer request fields are only sent to Anthropic's own API; a gateway in
  // front of it may reject them.
  const direct = !provider.baseUrl && !compat;

  const params = {
    model,
    max_tokens: Math.min(64000, info?.maxOutput || (compat ? 8192 : 64000)),
    // Claude itself accepts files; a look-alike service behind a base address may not.
    messages: toAnthropicMessages(messages, { plain: compat, dropFiles: compat && Boolean(provider.baseUrl) }),
  };
  if (system) params.system = system;
  if (tools?.length) {
    params.tools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.input_schema,
      ...(direct ? { eager_input_streaming: true } : {}),
    }));
  }
  if (info?.adaptive) params.thinking = { type: 'adaptive', display: 'summarized' };
  if (effort && info?.effort?.includes(effort)) params.output_config = { effort };
  if (direct) params.cache_control = { type: 'ephemeral' };

  const useFallback = direct && settings?.claudeFallback !== false && FALLBACK_MODELS.test(model);
  const stream = useFallback
    ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
    : client.messages.stream(params, { signal });

  let thinking = '';
  for await (const event of stream) {
    if (event.type === 'content_block_delta') {
      if (event.delta.type === 'text_delta') yield { type: 'text', text: event.delta.text };
      else if (event.delta.type === 'thinking_delta' && event.delta.thinking) {
        thinking += event.delta.thinking;
        yield { type: 'thinking', text: event.delta.thinking };
      }
    } else if (event.type === 'content_block_start' && event.content_block.type === 'fallback') {
      const from = event.content_block.from?.model;
      const to = event.content_block.to?.model;
      yield { type: 'notice', text: `${from || 'The selected model'} declined this request, so ${to || 'a fallback Claude model'} answered instead.` };
    }
  }
  const message = await stream.finalMessage();

  const { blocks, firstLive } = sanitizeFallbackBlocks(message.content);
  const live = blocks.slice(firstLive);
  const text = live.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const refused = message.stop_reason === 'refusal';
  const truncated = message.stop_reason === 'max_tokens';
  const toolBlocks = live.filter((b) => b.type === 'tool_use');
  // A refusal or a cut-off reply can leave a half-written tool call behind;
  // those must never run, so they are not offered for execution or replayed.
  const runTools = !refused && !truncated;
  const toolCalls = runTools
    ? toolBlocks.map((b) => {
        const ok = b.input && typeof b.input === 'object' && !Array.isArray(b.input);
        return { id: b.id, name: b.name, input: ok ? b.input : {}, invalid: !ok, ...(ok ? {} : { rawInput: JSON.stringify(b.input) }) };
      })
    : [];

  yield {
    type: 'done',
    message: {
      text,
      thinking,
      toolCalls,
      raw: { kind: 'anthropic', blocks: runTools ? blocks : blocks.filter((b) => b.type !== 'tool_use') },
      stop: refused ? 'refusal' : truncated ? 'max_tokens' : toolCalls.length ? 'tool' : 'end',
      truncatedToolCall: truncated && toolBlocks.length > 0,
      refusal: refused ? { category: message.stop_details?.category || null, explanation: message.stop_details?.explanation || null } : null,
      usage: { input: message.usage?.input_tokens ?? null, output: message.usage?.output_tokens ?? null },
      servedBy: message.model && message.model !== model ? message.model : null,
    },
  };
}

// ---------------------------------------------------------------- chat completions

export function toChatMessages(messages, system, provider, compat) {
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      const { text, binary } = userParts(m, compat);
      if (binary.length) {
        out.push({
          role: 'user',
          content: [
            ...(text ? [{ type: 'text', text }] : []),
            ...binary.map((f) => (f.kind === 'pdf' ? { type: 'file', file: { filename: f.name, file_data: dataUrl(f) } } : { type: 'image_url', image_url: { url: dataUrl(f) } })),
          ],
        });
      } else if (text) out.push({ role: 'user', content: text });
    } else if (m.role === 'assistant') {
      const calls = m.toolCalls || [];
      if (!m.content && !calls.length) continue;
      const msg = { role: 'assistant', content: m.content || null };
      if (calls.length) {
        // Some providers (Gemini) attach signed extras to each tool call and
        // require them back unchanged, so reuse the original objects for the
        // provider that issued them.
        const sameProvider = !compat && m.raw?.kind === 'chat' && m.raw.providerId === provider.id;
        msg.tool_calls = calls.map((call, i) => {
          const original = sameProvider ? m.raw.toolCalls?.[i] : null;
          return {
            ...(original?.extra_content ? { extra_content: original.extra_content } : {}),
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
          };
        });
      }
      out.push(msg);
    } else if (m.role === 'tool') {
      for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.callId, content: r.output || '(no output)' });
    }
  }
  return out;
}

function deltaText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('');
  return '';
}

async function* streamChat(req, compat) {
  const { provider, model, system, messages, tools, signal } = req;
  const body = { model, messages: toChatMessages(messages, system, provider, compat), stream: true };
  if (!compat) body.stream_options = { include_usage: true };
  if (tools?.length) {
    body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  }
  const res = await postStream(provider, '/chat/completions', body, signal);

  let text = '';
  let thinking = '';
  let finish = null;
  let usage = { input: null, output: null };
  const calls = [];
  for await (const { data } of sseEvents(res)) {
    if (data === '[DONE]') break;
    let chunk;
    try {
      chunk = JSON.parse(data);
    } catch {
      continue;
    }
    if (chunk.error) throw new ProviderError(errorMessageFrom(JSON.stringify(chunk), 0), Number(chunk.error.code) || 0);
    if (chunk.usage) usage = { input: chunk.usage.prompt_tokens ?? null, output: chunk.usage.completion_tokens ?? null };
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta || {};
    const piece = deltaText(delta.content);
    if (piece) {
      text += piece;
      yield { type: 'text', text: piece };
    }
    const reasoning = deltaText(delta.reasoning_content ?? delta.reasoning);
    if (reasoning) {
      thinking += reasoning;
      yield { type: 'thinking', text: reasoning };
    }
    for (const tc of delta.tool_calls || []) {
      // Standard streams number each call with `index`; Gemini omits it and
      // sends whole calls, each with its own id.
      let slot;
      if (typeof tc.index === 'number') slot = calls[tc.index] ||= { id: '', name: '', args: '' };
      else if (tc.id && calls.some((c) => c && c.id === tc.id)) slot = calls.find((c) => c && c.id === tc.id);
      else if (tc.id || !calls.length) calls.push((slot = { id: '', name: '', args: '' }));
      else slot = calls[calls.length - 1];
      if (tc.id && !slot.id) slot.id = tc.id;
      if (tc.function?.name && !slot.name) slot.name = tc.function.name;
      if (typeof tc.function?.arguments === 'string') slot.args += tc.function.arguments;
      else if (tc.function?.arguments && typeof tc.function.arguments === 'object') slot.args = JSON.stringify(tc.function.arguments);
      if (tc.extra_content) slot.extra_content = { ...slot.extra_content, ...tc.extra_content };
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }

  const truncated = finish === 'length';
  const present = calls.filter((c) => c && c.name);
  const toolCalls = truncated
    ? []
    : present.map((c) => ({ id: c.id || newCallId(), name: c.name, ...parseToolInput(c.args) }));
  yield {
    type: 'done',
    message: {
      text,
      thinking,
      toolCalls,
      raw: toolCalls.length ? { kind: 'chat', providerId: provider.id, toolCalls: present.map((c) => ({ extra_content: c.extra_content })) } : null,
      stop: finish === 'content_filter' ? 'refusal' : truncated ? 'max_tokens' : toolCalls.length ? 'tool' : 'end',
      truncatedToolCall: truncated && present.length > 0,
      refusal: finish === 'content_filter' ? { category: 'content_filter', explanation: null } : null,
      usage,
      servedBy: null,
    },
  };
}

// ---------------------------------------------------------------- Responses API

// Meta's Responses API returns the model's reasoning sealed (encrypted) and
// expects it handed back on the next step, so the model does not start its
// thinking from scratch after every tool result. It also checks the shape of
// a replayed conversation strictly. True for the Muse preset and for any
// connection pointed at Meta's address.
export function sealedReasoning(provider) {
  if (provider?.type !== 'responses') return false;
  if (provider.preset === 'meta') return true;
  try {
    return /(^|\.)meta\.ai$/i.test(new URL(provider.baseUrl).hostname);
  } catch {
    return false;
  }
}

// The parts of a finished response worth sending back next time: sealed
// reasoning, the model's text with any phase label, and its tool calls.
// Returns null when there is nothing sealed or labelled to keep.
function sealedItems(output) {
  const items = [];
  let worthKeeping = false;
  for (const item of output || []) {
    if (item.type === 'reasoning') {
      if (typeof item.encrypted_content !== 'string' || !item.encrypted_content) continue;
      items.push({ type: 'reasoning', summary: Array.isArray(item.summary) ? item.summary : [], encrypted_content: item.encrypted_content });
      worthKeeping = true;
    } else if (item.type === 'message') {
      const content = (item.content || []).filter((part) => part.type === 'output_text' && typeof part.text === 'string' && part.text).map((part) => ({ type: 'output_text', text: part.text }));
      if (!content.length) continue;
      items.push({ type: 'message', role: 'assistant', content, ...(typeof item.phase === 'string' ? { phase: item.phase } : {}) });
      if (item.phase) worthKeeping = true;
    } else if (item.type === 'function_call') {
      items.push({ type: 'function_call', call_id: item.call_id || item.id, name: item.name, arguments: typeof item.arguments === 'string' ? item.arguments : JSON.stringify(item.arguments ?? {}) });
    }
  }
  return worthKeeping ? items : null;
}

// Whether stored items still describe the turn as this app recorded it: the
// same tool calls, no more and no fewer. If not, they are not replayed.
function sealedItemsFit(m) {
  const items = m.raw?.items;
  if (!Array.isArray(items) || !items.length) return false;
  const stored = items.filter((i) => i.type === 'function_call').map((i) => i.call_id).sort().join(' ');
  const recorded = (m.toolCalls || []).map((c) => c.id).sort().join(' ');
  if (stored !== recorded) return false;
  // Sealed reasoning must be followed by a reply or a tool call.
  return items.at(-1).type !== 'reasoning';
}

export function toResponsesInput(messages, system, compat = false, provider = null) {
  const sealed = sealedReasoning(provider);
  const input = [];
  // Sent as a message rather than `instructions`, which not every provider
  // of this API accepts.
  if (system) input.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      const { text, binary } = userParts(m, compat);
      if (binary.length) {
        input.push({
          role: 'user',
          content: [
            ...(text ? [{ type: 'input_text', text }] : []),
            ...binary.map((f) => (f.kind === 'pdf' ? { type: 'input_file', filename: f.name, file_data: dataUrl(f) } : { type: 'input_image', image_url: dataUrl(f) })),
          ],
        });
      } else if (text) input.push({ role: 'user', content: text });
    } else if (m.role === 'assistant') {
      const calls = m.toolCalls || [];
      if (sealed && !compat && m.raw?.kind === 'responses' && m.raw.providerId === provider.id && sealedItemsFit(m)) {
        // This service's own turn goes back exactly as it came.
        input.push(...structuredClone(m.raw.items));
        continue;
      }
      if (m.content && sealed && calls.length) {
        // Text before a tool call must be labelled as commentary, or Meta
        // refuses the request. In the plainest form it is left out instead.
        if (!compat) input.push({ type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: m.content }] });
      } else if (m.content) input.push({ role: 'assistant', content: m.content });
      for (const call of calls) {
        input.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: JSON.stringify(call.input ?? {}) });
      }
    } else if (m.role === 'tool') {
      for (const r of m.results) input.push({ type: 'function_call_output', call_id: r.callId, output: r.output || '(no output)' });
    }
  }
  return input;
}

async function* streamResponses(req, compat) {
  const { provider, model, system, messages, tools, signal } = req;
  // store:false keeps the conversation off the provider's servers; the full
  // history is sent with every request instead.
  const body = { model, input: toResponsesInput(messages, system, compat, provider), stream: true, store: false };
  const sealed = sealedReasoning(provider) && !compat;
  if (sealed) {
    // Ask for the reasoning in sealed form, and for a readable summary to show.
    body.include = ['reasoning.encrypted_content'];
    body.reasoning = { summary: 'auto' };
  }
  if (tools?.length) {
    body.tools = tools.map((t) => ({
      type: 'function',
      name: t.name,
      description: t.description,
      parameters: t.input_schema,
      ...(compat ? {} : { strict: false }),
    }));
  }
  const res = await postStream(provider, '/responses', body, signal);

  let text = '';
  let thinking = '';
  let final = null;
  let incomplete = null;
  const calls = [];
  const addCall = (item) => {
    const id = item.call_id || item.id;
    if (!calls.some((c) => c.id === id)) calls.push({ id, name: item.name, args: item.arguments });
  };
  for await (const { event, data } of sseEvents(res)) {
    if (data === '[DONE]') break;
    let ev;
    try {
      ev = JSON.parse(data);
    } catch {
      continue;
    }
    switch (ev.type || event) {
      case 'response.output_text.delta':
      case 'response.refusal.delta':
        if (typeof ev.delta === 'string' && ev.delta) {
          text += ev.delta;
          yield { type: 'text', text: ev.delta };
        }
        break;
      case 'response.reasoning_summary_text.delta':
      case 'response.reasoning_text.delta':
        if (typeof ev.delta === 'string' && ev.delta) {
          thinking += ev.delta;
          yield { type: 'thinking', text: ev.delta };
        }
        break;
      case 'response.output_item.done':
        if (ev.item?.type === 'function_call') addCall(ev.item);
        break;
      case 'response.completed':
        final = ev.response || {};
        break;
      case 'response.incomplete':
        final = ev.response || {};
        incomplete = final.incomplete_details?.reason || 'incomplete';
        break;
      case 'response.failed':
        throw new ProviderError(ev.response?.error?.message || 'The provider reported that the response failed.');
      case 'error':
        throw new ProviderError(ev.message || ev.error?.message || 'The provider reported an error mid-stream.');
      default:
        break;
    }
  }

  // Belt and braces: if the stream carried no deltas, read the final object.
  for (const item of final?.output || []) {
    if (item.type === 'function_call') addCall(item);
    else if (item.type === 'message' && !text) {
      for (const part of item.content || []) {
        if (typeof part.text === 'string') text += part.text;
        else if (typeof part.refusal === 'string') text += part.refusal;
      }
      if (text) yield { type: 'text', text };
    }
  }

  const truncated = incomplete === 'max_output_tokens';
  const refused = incomplete === 'content_filter';
  const toolCalls = truncated || refused ? [] : calls.filter((c) => c.name).map((c) => ({ id: c.id || newCallId(), name: c.name, ...parseToolInput(c.args) }));
  const items = sealed && !truncated && !refused ? sealedItems(final?.output) : null;
  yield {
    type: 'done',
    message: {
      text,
      thinking,
      toolCalls,
      raw: items ? { kind: 'responses', providerId: provider.id, items } : null,
      stop: refused ? 'refusal' : truncated ? 'max_tokens' : toolCalls.length ? 'tool' : 'end',
      truncatedToolCall: truncated && calls.length > 0,
      refusal: refused ? { category: 'content_filter', explanation: null } : null,
      usage: { input: final?.usage?.input_tokens ?? null, output: final?.usage?.output_tokens ?? null },
      servedBy: null,
    },
  };
}

// ---------------------------------------------------------------- entry point

const ADAPTERS = { anthropic: streamAnthropic, chat: streamChat, responses: streamResponses };

// Streams one model reply. If the provider rejects the request outright
// (HTTP 400) before sending anything, it is retried once in a plainer form:
// no optional request fields and no provider-specific history replay. That
// keeps a conversation usable after a model switch or an edited system prompt.
export async function* streamModel(req) {
  const adapter = ADAPTERS[req.provider.type];
  if (!adapter) throw new ProviderError(`Unknown connection type "${req.provider.type}".`);
  let started = false;
  try {
    for await (const ev of adapter(req, false)) {
      started = true;
      yield ev;
    }
  } catch (err) {
    if (started || req.signal?.aborted || !isBadRequest(err)) throw err;
    console.warn(`[providers] ${req.provider.name}/${req.model} rejected the request (${err.message}); retrying in compatibility form`);
    // Tells the caller that provider-specific history (signed thinking
    // blocks and the like) no longer replays and can be dropped.
    yield { type: 'compat', withoutFiles: !(req.provider.type === 'anthropic' && !req.provider.baseUrl) };
    if (!sealedReasoning(req.provider)) return yield* adapter(req, true);
    // Meta's strict API has a looser sibling. If even the plain form is
    // refused, the reply comes through chat completions rather than not at all.
    let again = false;
    try {
      for await (const ev of adapter(req, true)) {
        again = true;
        yield ev;
      }
    } catch (err2) {
      if (again || req.signal?.aborted || !isBadRequest(err2)) throw err2;
      console.warn(`[providers] ${req.provider.name}/${req.model} refused the plain form too (${err2.message}); using chat completions`);
      yield { type: 'notice', text: `This reply came through the service's simpler API style, because the richer one refused the request (${err2.message}). The model's reasoning is not carried between steps this way.` };
      yield* streamChat(req, true);
    }
  }
}
