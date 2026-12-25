// Model connections. Three wire formats cover every provider:
//   anthropic  - Claude, through the official Anthropic SDK
//   responses  - the OpenAI-style Responses API (OpenAI, xAI)
//   chat       - OpenAI-style chat completions (Gemini, OpenRouter, Ollama, most others)
//
// Each adapter is an async generator that yields
//   { type: 'text' | 'thinking' | 'notice', text }
//   { type: 'server_tool', call }   Anthropic-run tools on the Claude thread
//   { type: 'started', usage, sentChars }   the provider took the request
//   { type: 'tool_input', text }    arguments of a tool call as they are written
// and finishes with one
//   { type: 'done', message: { text, thinking, toolCalls, serverTools, raw, stop, usage, servedBy, refusal } }
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { Readable } from 'node:stream';
import Anthropic from '@anthropic-ai/sdk';

export const PRESETS = [
  { key: 'anthropic', label: 'Claude (Anthropic)', type: 'anthropic', baseUrl: '', needsKey: false,
    keyHint: 'Leave blank to use this computer\'s Anthropic sign-in (ant auth login) or ANTHROPIC_API_KEY.' },
  { key: 'xai', label: 'Grok (xAI)', type: 'responses', baseUrl: 'https://api.x.ai/v1', needsKey: true },
  { key: 'openai', label: 'OpenAI', type: 'responses', baseUrl: 'https://api.openai.com/v1', needsKey: true },
  { key: 'gemini', label: 'Gemini (Google)', type: 'chat', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true },
  // Meta's API also offers a Responses endpoint, but it rejects replayed tool
  // turns unless each one is tagged the way Meta's own clients tag them. Chat
  // completions takes the plain history this app keeps.
  { key: 'meta', label: 'Muse (Meta)', type: 'chat', baseUrl: 'https://api.meta.ai/v1', needsKey: true,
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
// Image and video ids stay out of the chat list. generateImage, editImage and
// generateVideo call them on their own endpoints. Sora stays matched here, and
// nothing in this file calls OpenAI's retired video API.
const NOT_CHAT = /(embed|whisper|tts|dall-e|moderation|transcri|realtime|audio|image|imagen|veo|rerank|aqa|guard|sora|speech|video|omni|babbage|davinci-00|^sam-\d)/i;

// Defaults, used when a provider's live list has not caught up. A listed id,
// including a dated snapshot of the same model, wins over these.
export const IMAGE_FAST = 'gpt-image-2.6-flare';
export const IMAGE_DETAIL = 'gpt-image-2.6-sunburst';
export const VIDEO_MODEL = 'grok-imagine-video-1.5';
export const VIDEO_AUDIO_MODEL = 'gemini-omni-1.2-flash';

export class ProviderError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

// True when a failed call cost nothing: the provider turned it down, or it
// never got the request. A connection lost after that may still be billed.
export function neverRan(err) {
  if (typeof err?.sent === 'boolean') return !err.sent;
  if (err?.status >= 400) return true;
  if (err?.name === 'AbortError' || err instanceof Anthropic.APIUserAbortError) return false;
  if (err instanceof Anthropic.APIConnectionError || (err instanceof TypeError && err.cause)) {
    for (let cause = err; cause; cause = cause.cause) {
      if (cause instanceof ProviderError) return !cause.sent;
      if (UNREACHED.test(cause.code || '')) return true;
    }
    return false;
  }
  return true;
}

const UNREACHED = /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|CERT_|ERR_TLS_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_)/;

// A lost connection or a busy server. Asking again can still get the answer.
function isPassing(err) {
  if (err instanceof ProviderError) return Boolean(err.network) || err.status === 408 || err.status === 429 || err.status >= 500;
  return Boolean(err?.code);
}

// Ollama or LM Studio on this computer. Those replies cost nothing, except
// from a model such as gpt-oss:120b-cloud that runs somewhere else.
export function isLocalService(provider, model) {
  if (provider?.preset !== 'ollama' && provider?.preset !== 'lmstudio') return false;
  if (/[:-]cloud$/i.test(model || '')) return false;
  try {
    const host = addressFromHostname(new URL(provider.baseUrl).hostname);
    return isLocalHostname(host) || host === '::1' || /^127\./.test(host);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- HTTP

// A plain node:http(s) request. Unlike fetch it has no idle timeout, which
// matters for reasoning models that stay silent for minutes mid-stream.
// On the published host the socket is pinned to the address just checked.
async function request(urlString, { method = 'GET', headers = {}, body, signal, timeoutMs } = {}) {
  const pin = await rejectPrivateServiceUrl(urlString);
  return nodeRequest(urlString, { method, headers, body, signal, timeoutMs, pin });
}

function nodeRequest(urlString, { method = 'GET', headers, body, signal, timeoutMs, pin } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      reject(new ProviderError(`"${urlString}" is not a valid address.`));
      return;
    }
    const lib = url.protocol === 'http:' ? http : https;
    const options = { method, headers: plainHeaders(headers), signal };
    if (pin) options.lookup = pinLookup(pin.address, pin.family);
    if (pin && url.protocol === 'https:') {
      const name = addressFromHostname(url.hostname);
      // SNI is a hostname. Node rejects an IP literal here, and an address
      // does not need a server name. The lookup above still pins the socket.
      if (name && !net.isIP(name)) options.servername = name;
    }
    let sent = false;
    const req = lib.request(url, options, (res) => resolve(res));
    req.on('finish', () => {
      sent = true;
    });
    if (timeoutMs) req.setTimeout(timeoutMs, () => req.destroy(new ProviderError(`${url.host} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`)));
    req.on('error', (err) => {
      const failure = signal?.aborted || err instanceof ProviderError ? err : new ProviderError(`Could not reach ${url.host} (${err.code || err.message}).`);
      failure.sent = sent;
      failure.network = !signal?.aborted;
      reject(failure);
    });
    if (body != null && body !== '') req.write(body);
    req.end();
  });
}

// The socket uses this answer and no later one. A name that changes its mind
// cannot move the connection onto a private or link-local address.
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

function plainHeaders(headers) {
  if (!headers) return undefined;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const out = {};
    headers.forEach((value, key) => {
      out[key] = out[key] === undefined ? value : `${out[key]}, ${value}`;
    });
    return out;
  }
  return headers;
}

function webResponse(res) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(res.headers)) {
    if (Array.isArray(value)) for (const item of value) headers.append(key, item);
    else if (value != null) headers.append(key, String(value));
  }
  return new Response(Readable.toWeb(res), { status: res.statusCode || 0, headers });
}

// Fetch for the published host. Each hop is pinned to the address that passed
// the check. A redirect onto a private or link-local address is refused.
export function hostedServiceFetch(url, init, deps) {
  return followService(url, init, { redirects: 0, lookup: deps?.lookup || dns.lookup });
}

async function followService(urlString, init = {}, { redirects, lookup }) {
  if (redirects > 3) throw new ProviderError('That service address redirected too many times.');
  const current = String(urlString);
  const pin = await rejectPrivateServiceUrl(current, { hosted: true, lookup });
  if (!pin) throw new ProviderError('That service address is not a valid URL.');
  const res = await nodeRequest(current, {
    method: init.method || 'GET',
    headers: init.headers,
    body: init.body,
    signal: init.signal,
    pin,
  });
  if (res.statusCode >= 300 && res.statusCode < 400) {
    const loc = Array.isArray(res.headers.location) ? res.headers.location[0] : res.headers.location;
    res.resume();
    if (!loc) throw new ProviderError('That service address redirected to an unsupported address.');
    let next;
    try {
      next = new URL(loc, current);
    } catch {
      throw new ProviderError('That service address redirected to an unsupported address.');
    }
    if (next.protocol !== 'http:' && next.protocol !== 'https:') {
      throw new ProviderError('That service address redirected to an unsupported address.');
    }
    await rejectPrivateServiceUrl(next.href, { hosted: true, lookup });
    const from = new URL(current);
    const headers = new Headers(init.headers || {});
    // Same rule as a media download: the key stays on this host only, and
    // never rides an HTTPS response down to HTTP.
    if (next.host !== from.host || (from.protocol === 'https:' && next.protocol === 'http:')) {
      headers.delete('authorization');
      headers.delete('x-api-key');
    }
    const rewrite = res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 303;
    return followService(next.href, {
      ...init,
      headers,
      method: rewrite ? 'GET' : (init.method || 'GET'),
      body: rewrite ? undefined : init.body,
    }, { redirects: redirects + 1, lookup });
  }
  return webResponse(res);
}

async function readBuffer(res, limit = 4_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res) {
    size += chunk.length;
    if (size > limit) {
      res.destroy();
      throw new ProviderError('The provider sent an unexpectedly large reply.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readBody(res, limit = 4_000_000) {
  return (await readBuffer(res, limit)).toString('utf8');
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

// Anthropic's own API: no address, or its address typed out.
export function isAnthropicAddress(baseUrl) {
  if (!baseUrl) return true;
  try {
    return new URL(baseUrl).origin === 'https://api.anthropic.com';
  } catch {
    return false;
  }
}

function anthropicClient(provider) {
  const options = {};
  // With no key the SDK resolves credentials itself: ANTHROPIC_API_KEY,
  // ANTHROPIC_AUTH_TOKEN, or the profile saved by `ant auth login`. Those are
  // for Anthropic alone. Any other address gets a stand-in, which is also
  // enough for a local server that needs no key.
  if (provider.apiKey) options.apiKey = provider.apiKey;
  else if (!isAnthropicAddress(provider.baseUrl)) options.apiKey = 'no-key';
  if (provider.baseUrl) options.baseURL = provider.baseUrl;
  // The published host pins DNS and checks every redirect. A Mac does not.
  if (process.env.CURSOR_APP_ID) options.fetch = hostedServiceFetch;
  return new Anthropic(options);
}

export async function anthropicClientFor(provider) {
  if (provider.baseUrl) await rejectPrivateServiceUrl(provider.baseUrl);
  return anthropicClient(provider);
}

const modelCache = new Map();
const MODEL_TTL_MS = 10 * 60_000;

async function openAnthropic(provider) {
  return anthropicClientFor(provider);
}

async function fetchModels(provider) {
  if (provider.type === 'anthropic') {
    const client = await openAnthropic(provider);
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
    .filter((m) => m.id)
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function listModels(provider, { refresh = false } = {}) {
  const cached = modelCache.get(provider.id);
  if (cached && !refresh && Date.now() - cached.at < MODEL_TTL_MS) return cached;
  let entry;
  try {
    const catalog = await fetchModels(provider);
    entry = { at: Date.now(), catalog, models: catalog.filter((m) => !NOT_CHAT.test(m.id)), error: null };
  } catch (err) {
    entry = { at: Date.now(), catalog: cached?.catalog || [], models: cached?.models || [], error: friendlyError(err) };
  }
  for (const id of provider.extraModels || []) {
    if (!entry.catalog.some((m) => m.id === id)) entry.catalog.push({ id, label: id, manual: true });
    // A hand-typed image or video id is still not a chat model.
    if (!NOT_CHAT.test(id) && !entry.models.some((m) => m.id === id)) entry.models.push({ id, label: id, manual: true });
  }
  entry.models.sort((a, b) => a.id.localeCompare(b.id));
  entry.catalog.sort((a, b) => a.id.localeCompare(b.id));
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
  if (err instanceof Anthropic.AuthenticationError) return 'The service rejected the credentials. Check the API key in Connections. If this connection uses this computer\'s Anthropic sign-in, sign in again. A connection with its own address needs its own key.';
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
  if (err instanceof Anthropic.AnthropicError && /ended without/i.test(err.message)) return CUT_OFF;
  if (err instanceof ProviderError) {
    if (err.status === 401 || err.status === 403) return `The provider rejected the API key (${err.status}). ${err.message}`;
    if (err.status === 404) return `The provider could not find that model or address (404). ${err.message}`;
    if (err.status === 429) return `The provider's rate limit or quota was reached (429). ${err.message}`;
    if (err.status) return `The provider returned an error (${err.status}): ${err.message}`;
    return err.message;
  }
  return err?.message || String(err);
}

const CUT_OFF = 'The connection closed before the reply was finished.';

// No credit left also comes back as a 400. A plainer request cannot fix that.
const OUT_OF_CREDIT = /credit balance|insufficient[_ ](quota|credits?|funds|balance)|plans? (&|and) billing/i;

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

// Tools Anthropic runs itself. Code execution at this version also reads and
// writes files (those calls come back as text_editor_code_execution). Files
// the run produces are read back through the SDK's Files API.
export const ANTHROPIC_NATIVE_TOOLS = [
  { type: 'web_search_20260318', name: 'web_search' },
  { type: 'code_execution_20260521', name: 'code_execution' },
];

const SERVER_RESULT = {
  web_search_tool_result: true,
  code_execution_tool_result: true,
  bash_code_execution_tool_result: true,
  text_editor_code_execution_tool_result: true,
};

const OUTPUT_CAP = 20_000;

function clip(value) {
  const text = String(value ?? '');
  return text.length > OUTPUT_CAP ? `${text.slice(0, OUTPUT_CAP)}\n…` : text;
}

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function fileRefs(content) {
  const rows = Array.isArray(content?.content) ? content.content : [];
  return rows.filter((row) => row?.file_id).map((row) => ({ id: row.file_id }));
}

function describeServerResult(block) {
  const content = block.content;
  if (!content || typeof content !== 'object' || content.error_code || String(content.type || '').endsWith('_error')) {
    const code = content?.error_code || 'error';
    return { output: content?.error_message ? `${code}: ${content.error_message}` : String(code), isError: true, files: [] };
  }
  if (block.type === 'web_search_tool_result') {
    const rows = Array.isArray(content) ? content : [];
    const lines = rows.map((row) => [row.title, row.url].filter(Boolean).join(' — ')).filter(Boolean);
    return { output: lines.join('\n') || 'No results.', isError: false, files: [] };
  }
  if (block.type === 'code_execution_tool_result' || block.type === 'bash_code_execution_tool_result') {
    const files = fileRefs(content);
    const lines = [content.stdout, content.stderr, typeof content.return_code === 'number' ? `[exit code ${content.return_code}]` : ''].filter((line) => line && String(line).trim());
    const encrypted = content.type === 'encrypted_code_execution_result';
    const output = lines.join('\n').trim() || (encrypted ? 'Ran. The output is stored with Anthropic.' : files.length ? 'Produced a file.' : 'No output.');
    return { output: clip(output), isError: typeof content.return_code === 'number' && content.return_code !== 0, files };
  }
  if (content.type === 'text_editor_code_execution_view_result') return { output: clip(content.content || ''), isError: false, files: [] };
  if (content.type === 'text_editor_code_execution_create_result') return { output: content.is_file_update ? 'Updated the file.' : 'Created the file.', isError: false, files: [] };
  if (content.type === 'text_editor_code_execution_str_replace_result') return { output: 'Edited the file.', isError: false, files: [] };
  return { output: '', isError: false, files: [] };
}

function serverCallsFromBlocks(blocks) {
  const calls = [];
  const byId = new Map();
  for (const block of blocks || []) {
    if (block.type === 'server_tool_use') {
      const call = { id: block.id, name: block.name, input: plainObject(block.input), output: '', isError: false, files: [], pending: true };
      calls.push(call);
      if (block.id) byId.set(block.id, call);
    } else if (SERVER_RESULT[block.type]) {
      const call = byId.get(block.tool_use_id);
      if (!call) continue;
      Object.assign(call, describeServerResult(block), { pending: false });
    }
  }
  return calls;
}

const TEXT_FILE = /^(text\/|application\/(json|xml|javascript|yaml|x-yaml)|application\/.*\+json)/i;

async function attachFileDetails(client, calls, signal) {
  const seen = new Set();
  for (const call of calls) {
    for (const file of call.files || []) {
      if (!file.id || seen.has(file.id)) continue;
      seen.add(file.id);
      try {
        const meta = await client.files.retrieveMetadata(file.id, { signal });
        file.filename = meta.filename;
        file.mimeType = meta.mime_type;
        file.sizeBytes = meta.size_bytes;
        if (meta.downloadable !== false && TEXT_FILE.test(meta.mime_type || '') && (meta.size_bytes == null || meta.size_bytes <= 100_000)) {
          const response = await client.files.download(file.id, { signal });
          file.preview = (await response.text()).slice(0, 8000);
        }
      } catch {
        // The call is still shown. A file Anthropic will not hand back does not fail the reply.
      }
    }
  }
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

export function toAnthropicMessages(messages, { plain = false } = {}) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') {
      if (m.content) out.push({ role: 'user', content: m.content });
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

// input_tokens leaves out cache creation and cache reads. Those are billed
// on their own, so they have to travel with the usage the ledger prices.
export function usageFromAnthropic(usage) {
  const raw = usage || {};
  const created = finiteTokens(raw.cache_creation_input_tokens);
  const five = finiteTokens(raw.cache_creation?.ephemeral_5m_input_tokens);
  const hour = finiteTokens(raw.cache_creation?.ephemeral_1h_input_tokens);
  let cacheWrite5m = five;
  let cacheWrite1h = hour;
  if (cacheWrite5m == null && cacheWrite1h == null) cacheWrite5m = created;
  else if (created != null) {
    const split = (cacheWrite5m || 0) + (cacheWrite1h || 0);
    if (created > split) cacheWrite5m = (cacheWrite5m || 0) + (created - split);
  }
  const out = {
    input: raw.input_tokens ?? null,
    output: raw.output_tokens ?? null,
  };
  if (cacheWrite5m != null) out.cacheWrite5m = cacheWrite5m;
  if (cacheWrite1h != null) out.cacheWrite1h = cacheWrite1h;
  const cacheRead = finiteTokens(raw.cache_read_input_tokens);
  if (cacheRead != null) out.cacheRead = cacheRead;
  return out;
}

function withoutNulls(value) {
  return Object.fromEntries(Object.entries(value || {}).filter(([, v]) => v != null));
}

function finiteTokens(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function* streamAnthropic(req, compat) {
  const { provider, model, system, messages, tools, effort, signal, settings } = req;
  const info = modelInfo(provider, model);
  const client = await openAnthropic(provider);
  // Newer request fields are only sent to Anthropic's own API; a gateway in
  // front of it may reject them.
  const direct = !provider.baseUrl && !compat;

  const params = {
    model,
    max_tokens: Math.min(64000, info?.maxOutput || (compat ? 8192 : 64000)),
    messages: toAnthropicMessages(messages, { plain: compat }),
  };
  if (system) params.system = system;
  const clientTools = (tools || []).map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema,
    ...(direct ? { eager_input_streaming: true } : {}),
  }));
  // Native tools stay off the compatibility retry, which exists for gateways
  // that reject fields they do not know. Worker models never set the flag.
  const native = req.nativeTools && !compat ? ANTHROPIC_NATIVE_TOOLS : [];
  if (clientTools.length || native.length) params.tools = [...clientTools, ...native];
  // Opus 5.5 is the home voice, so adaptive thinking is requested even when the
  // model list has not reported the capability yet.
  if (info?.adaptive || model === 'claude-opus-5-5') params.thinking = { type: 'adaptive', display: 'summarized' };
  if (effort && info?.effort?.includes(effort)) params.output_config = { effort };
  if (direct) params.cache_control = { type: 'ephemeral' };
  if (native.length) {
    const prior = [...messages].reverse().find((m) => m.raw?.kind === 'anthropic' && m.raw.container);
    if (prior) params.container = prior.raw.container;
  }

  let started = false;
  try {
    yield* consumeAnthropic(client, params, { model, direct, settings, signal, compat });
  } catch (err) {
    // An expired code-execution container should not throw away the thread.
    if (started || !params.container || !isBadRequest(err) || !/container/i.test(err.message || '')) throw err;
    delete params.container;
    yield* consumeAnthropic(client, params, { model, direct, settings, signal, compat });
  }

  async function* consumeAnthropic(anthropic, body, ctx) {
    const useFallback = ctx.direct && ctx.settings?.claudeFallback !== false && FALLBACK_MODELS.test(ctx.model);
    const stream = useFallback
      ? anthropic.beta.messages.stream({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal: ctx.signal })
      : anthropic.messages.stream(body, { signal: ctx.signal });

    let thinking = '';
    const open = new Map();
    let counts = {};
    for await (const event of stream) {
      started = true;
      if (event.type === 'message_start' || event.type === 'message_delta') {
        // Counts are running totals. The last ones sent stand.
        counts = { ...counts, ...withoutNulls(event.message?.usage || event.usage) };
        yield { type: 'started', usage: usageFromAnthropic(counts) };
      } else if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') yield { type: 'text', text: event.delta.text };
        else if (event.delta.type === 'thinking_delta' && event.delta.thinking) {
          thinking += event.delta.thinking;
          yield { type: 'thinking', text: event.delta.thinking };
        } else if (event.delta.type === 'input_json_delta') {
          if (open.has(event.index)) open.get(event.index).json += event.delta.partial_json || '';
          if (event.delta.partial_json) yield { type: 'tool_input', text: event.delta.partial_json };
        }
      } else if (event.type === 'content_block_start' && event.content_block.type === 'server_tool_use') {
        open.set(event.index, { id: event.content_block.id, name: event.content_block.name, json: '' });
      } else if (event.type === 'content_block_stop' && open.has(event.index)) {
        const startedCall = open.get(event.index);
        open.delete(event.index);
        let input = {};
        try {
          input = plainObject(JSON.parse(startedCall.json || '{}'));
        } catch {
          input = {};
        }
        yield { type: 'server_tool', call: { id: startedCall.id, name: startedCall.name, input, output: '', isError: false, files: [], pending: true } };
      } else if (event.type === 'content_block_start' && SERVER_RESULT[event.content_block.type]) {
        yield { type: 'server_tool', call: { id: event.content_block.tool_use_id, name: '', input: {}, pending: false, ...describeServerResult(event.content_block) } };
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
    const paused = message.stop_reason === 'pause_turn';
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
    let serverTools = serverCallsFromBlocks(live);
    if (!runTools) serverTools = serverTools.filter((call) => !call.pending);
    if (serverTools.some((call) => call.files?.length)) await attachFileDetails(anthropic, serverTools, ctx.signal);

    yield {
      type: 'done',
      message: {
        text,
        thinking,
        toolCalls,
        serverTools,
        raw: {
          kind: 'anthropic',
          blocks: runTools ? blocks : blocks.filter((b) => b.type !== 'tool_use'),
          container: message.container?.id || null,
        },
        stop: refused ? 'refusal' : truncated ? 'max_tokens' : toolCalls.length ? 'tool' : paused ? 'pause' : 'end',
        truncatedToolCall: truncated && toolBlocks.length > 0,
        refusal: refused ? { category: message.stop_details?.category || null, explanation: message.stop_details?.explanation || null } : null,
        usage: usageFromAnthropic(message.usage),
        servedBy: message.model && message.model !== ctx.model ? message.model : null,
      },
    };
  }
}

// ---------------------------------------------------------------- chat completions

export function toChatMessages(messages, system, provider, compat) {
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      if (m.content) out.push({ role: 'user', content: m.content });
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
  yield { type: 'started', sentChars: JSON.stringify(body).length };

  let text = '';
  let thinking = '';
  let finish = null;
  let closed = false;
  let usage = { input: null, output: null };
  const calls = [];
  for await (const { data } of sseEvents(res)) {
    if (data === '[DONE]') {
      closed = true;
      break;
    }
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
      const had = slot.args.length;
      if (typeof tc.function?.arguments === 'string') slot.args += tc.function.arguments;
      else if (tc.function?.arguments && typeof tc.function.arguments === 'object') slot.args = JSON.stringify(tc.function.arguments);
      if (slot.args.length > had) yield { type: 'tool_input', text: slot.args.slice(had) };
      if (tc.extra_content) slot.extra_content = { ...slot.extra_content, ...tc.extra_content };
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }

  // Some servers leave out one of the two, never both. Without either, this is
  // part of a reply, and an action in it may be half written.
  if (!finish && !closed) throw new ProviderError(CUT_OFF);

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

export function toResponsesInput(messages, system) {
  const input = [];
  // Sent as a message rather than `instructions`, which not every provider
  // of this API accepts.
  if (system) input.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      if (m.content) input.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      if (m.content) input.push({ role: 'assistant', content: m.content });
      for (const call of m.toolCalls || []) {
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
  const body = { model, input: toResponsesInput(messages, system), stream: true, store: false };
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
  yield { type: 'started', sentChars: JSON.stringify(body).length };

  let closed = false;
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
    if (data === '[DONE]') {
      closed = true;
      break;
    }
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
      case 'response.function_call_arguments.delta':
        if (typeof ev.delta === 'string' && ev.delta) yield { type: 'tool_input', text: ev.delta };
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

  if (!final && !closed) throw new ProviderError(CUT_OFF);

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
  yield {
    type: 'done',
    message: {
      text,
      thinking,
      toolCalls,
      raw: null,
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
      if (ev.type !== 'started') started = true;
      yield ev;
    }
  } catch (err) {
    if (started || req.signal?.aborted || !isBadRequest(err) || OUT_OF_CREDIT.test(err.message)) throw err;
    console.warn(`[providers] ${req.provider.name}/${req.model} rejected the request (${err.message}); retrying in compatibility form`);
    // Tells the caller that provider-specific history (signed thinking
    // blocks and the like) no longer replays and can be dropped.
    yield { type: 'compat' };
    yield* adapter(req, true);
  }
}

// ---------------------------------------------------------------- images and video

const IMAGE_JSON_LIMIT = 40_000_000;
const MEDIA_FILE_LIMIT = 80_000_000;
const MEDIA_WAIT_MS = 10 * 60_000;
// How xAI counts what a request cost.
const TICKS_PER_USD = 10_000_000_000;
const IMAGE_SIZES = new Set(['auto', '1024x1024', '1536x1024', '1024x1536']);

// A dated snapshot is the pinned id plus a calendar suffix, such as
// grok-imagine-video-1.5-2026-12-01. A sibling name (…-lite) is a different model.
const DATED_SNAPSHOT = /^[-.](?:\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|\d{8})(?:[-.][A-Za-z0-9]+)*$/;

// The live list wins: an exact listed id, otherwise a dated snapshot of that
// same model. The default is used when the list has neither.
export function pinListedModel(ids, preferred) {
  const list = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  if (list.includes(preferred)) return preferred;
  const snapshots = list.filter((id) => id.startsWith(preferred) && DATED_SNAPSHOT.test(id.slice(preferred.length)));
  if (snapshots.length) return snapshots.sort().at(-1);
  return preferred;
}

function retiredVideo(provider, model) {
  return /sora/i.test(model || '') || provider?.preset === 'openai' || /api\.openai\.com/i.test(provider?.baseUrl || '');
}

async function listedIds(provider) {
  const entry = await listModels(provider);
  return (entry.catalog || []).map((m) => m.id);
}

function cleanSize(size) {
  if (!size) return 'auto';
  const text = String(size).trim();
  if (IMAGE_SIZES.has(text)) return text;
  const match = /^(\d+)x(\d+)$/.exec(text);
  if (match) {
    const width = Number(match[1]);
    const height = Number(match[2]);
    const ratio = width / height;
    if (width % 16 === 0 && height % 16 === 0 && width >= 256 && height >= 256 && width <= 3840 && height <= 3840 && ratio >= 1 / 3 && ratio <= 3) return text;
  }
  throw new ProviderError('That image size is not supported. Use auto, 1024x1024, 1536x1024, or 1024x1536.');
}

function cleanDuration(value, { min, max, fallback }) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < min || n > max) throw new ProviderError(`Duration must be a whole number of seconds from ${min} to ${max}.`);
  return n;
}

function cleanAspect(value) {
  const text = value ? String(value).trim() : '16:9';
  if (text === '16:9' || text === '9:16') return text;
  throw new ProviderError('Aspect ratio must be 16:9 or 9:16.');
}

function sniffMedia(bytes, fallback) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (bytes.length >= 6 && (bytes.toString('ascii', 0, 6) === 'GIF87a' || bytes.toString('ascii', 0, 6) === 'GIF89a')) return { ext: 'gif', mime: 'image/gif' };
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return { ext: 'mp4', mime: 'video/mp4' };
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return { ext: 'webm', mime: 'video/webm' };
  return fallback;
}

async function parseJsonResponse(res, limit, onAccepted) {
  const accepted = res.statusCode >= 200 && res.statusCode < 300;
  if (accepted) onAccepted?.();
  const text = await readBody(res, limit);
  if (!accepted) throw new ProviderError(errorMessageFrom(text, res.statusCode), res.statusCode);
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('The provider returned something that was not JSON.');
  }
}

async function postJson(provider, pathname, body, signal, { limit = IMAGE_JSON_LIMIT, headers = {}, timeoutMs, onAccepted } = {}) {
  const res = await request(joinUrl(provider.baseUrl, pathname), {
    method: 'POST',
    headers: { ...authHeaders(provider), 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
    timeoutMs,
  });
  return parseJsonResponse(res, limit, onAccepted);
}

async function getJson(provider, pathname, signal, { timeoutMs = 30_000 } = {}) {
  const res = await request(joinUrl(provider.baseUrl, pathname), {
    headers: { ...authHeaders(provider), accept: 'application/json' },
    signal,
    timeoutMs,
  });
  return parseJsonResponse(res, 1_000_000);
}

function imageBytes(json) {
  const b64 = json?.data?.[0]?.b64_json;
  if (typeof b64 !== 'string' || !b64) throw new ProviderError('The image API returned no image.');
  const bytes = Buffer.from(b64, 'base64');
  if (!bytes.length) throw new ProviderError('The image API returned an empty image.');
  const kind = sniffMedia(bytes, { ext: 'png', mime: 'image/png' });
  if (!kind.mime.startsWith('image/')) throw new ProviderError('The image API returned a file that is not an image.');
  return { bytes, ...kind };
}

function requirePrompt(prompt) {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (!text) throw new ProviderError('An image or video needs a prompt.');
  if (text.length > 32_000) throw new ProviderError('That prompt is too long.');
  return text;
}

// Fast images use Flare. Detail uses Sunburst. Both are OpenAI image endpoints,
// not chat, and not the retired video API.
//
// `onBilled` is called once the service has taken a paid job, and again with
// { usage } or { usd } when it says what the job cost.
export async function generateImage({ provider, prompt, detail = false, size, signal, onBilled } = {}) {
  if (!provider?.baseUrl) throw new ProviderError('Add an OpenAI connection to generate images.');
  const text = requirePrompt(prompt);
  const preferred = detail ? IMAGE_DETAIL : IMAGE_FAST;
  const model = pinListedModel(await listedIds(provider), preferred);
  const json = await postJson(
    provider,
    '/images/generations',
    { model, prompt: text, size: cleanSize(size), quality: detail ? 'high' : 'auto', output_format: 'png', n: 1 },
    signal,
    { timeoutMs: MEDIA_WAIT_MS, onAccepted: () => onBilled?.({}) },
  );
  onBilled?.({ usage: json?.usage });
  return { model, ...imageBytes(json) };
}

function multipartBody(fields, files) {
  const boundary = `----switchboard${crypto.randomBytes(16).toString('hex')}`;
  const chunks = [];
  const line = (value) => chunks.push(Buffer.from(value, 'utf8'));
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    line(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  }
  for (const file of files) {
    if (!file?.bytes?.length) continue;
    line(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.type}\r\n\r\n`);
    chunks.push(file.bytes);
    line('\r\n');
  }
  line(`--${boundary}--\r\n`);
  return { boundary, body: Buffer.concat(chunks) };
}

// Markup-guided edits, and any edit that asks for detail, use Sunburst.
// A markup file is a transparent PNG the same size as the image. It is not a mask.
export async function editImage({ provider, prompt, image, markup, detail = false, size, signal, onBilled } = {}) {
  if (!provider?.baseUrl) throw new ProviderError('Add an OpenAI connection to edit images.');
  const text = requirePrompt(prompt);
  if (!image?.bytes?.length) throw new ProviderError('That image is not in this workspace.');
  const guided = Boolean(markup?.bytes?.length);
  const model = pinListedModel(await listedIds(provider), detail || guided ? IMAGE_DETAIL : IMAGE_FAST);
  const { boundary, body } = multipartBody(
    { model, prompt: text, size: cleanSize(size), quality: detail || guided ? 'high' : 'auto', output_format: 'png', n: '1' },
    [
      { name: 'image', filename: 'image.png', type: image.mime || 'image/png', bytes: image.bytes },
      guided ? { name: 'markup', filename: 'markup.png', type: markup.mime || 'image/png', bytes: markup.bytes } : null,
    ],
  );
  const res = await request(joinUrl(provider.baseUrl, '/images/edits'), {
    method: 'POST',
    headers: {
      ...authHeaders(provider),
      'content-type': `multipart/form-data; boundary=${boundary}`,
      accept: 'application/json',
      'content-length': String(body.length),
    },
    body,
    signal,
    timeoutMs: MEDIA_WAIT_MS,
  });
  const json = await parseJsonResponse(res, IMAGE_JSON_LIMIT, () => onBilled?.({}));
  onBilled?.({ usage: json?.usage });
  return { model, ...imageBytes(json) };
}

function sleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(new ProviderError('Stopped.'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ProviderError('Stopped.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function addressFromHostname(hostname) {
  let host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  const zone = host.indexOf('%');
  return zone === -1 ? host : host.slice(0, zone);
}

function expandIPv6(ip) {
  const lower = ip.toLowerCase();
  if (lower.includes('.')) return null;
  const halves = lower.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array(missing).fill('0'), ...tail];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{0,4}$/.test(group))) return null;
  return groups.map((group) => (group ? Number.parseInt(group, 16) : 0));
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  // Same ranges the research page fetcher refuses: this-host, RFC1918,
  // loopback, link-local, CGNAT (100.64/10), and multicast and above (224/4).
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

// Private, loopback, and link-local addresses, including the IPv6 forms of each.
function isPrivateAddress(ip) {
  const bare = addressFromHostname(ip);
  const mappedDots = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDots) return isPrivateIpv4(mappedDots[1]);
  if (net.isIP(bare) === 4) return isPrivateIpv4(bare);
  if (net.isIP(bare) !== 6) return false;
  const groups = expandIPv6(bare);
  if (!groups) return true;
  if (groups.every((n) => n === 0) || (groups.slice(0, 7).every((n) => n === 0) && groups[7] === 1)) return true;
  if (groups.slice(0, 5).every((n) => n === 0) && groups[5] === 0xffff) {
    const v4 = `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
    return isPrivateIpv4(v4);
  }
  const first = groups[0];
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xff00) === 0xff00) return true;
  return false;
}

function isLocalHostname(hostname) {
  const host = addressFromHostname(hostname);
  return host === 'localhost' || host.endsWith('.localhost');
}

async function assertPublicDownloadHost(hostname, lookup) {
  await resolvePublicHost(hostname, lookup);
}

// The address the socket will use. Every answer has to be public. The first
// public answer is the one the connection is pinned to.
async function resolvePublicHost(hostname, lookup) {
  const host = addressFromHostname(hostname);
  if (!host || isLocalHostname(host)) throw new ProviderError('The file address redirected to a private address.');
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new ProviderError('The file address redirected to a private address.');
    return { address: host, family: net.isIP(host) === 6 ? 6 : 4 };
  }
  let records;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new ProviderError('The file address redirected to a host that could not be resolved.');
  }
  const list = (Array.isArray(records) ? records : [records]).map((record) => {
    const address = typeof record === 'string' ? record : record?.address;
    const family = record?.family === 6 || net.isIP(address) === 6 ? 6 : 4;
    return { address, family };
  });
  if (!list.length || list.some((record) => !record.address || isPrivateAddress(record.address))) {
    throw new ProviderError('The file address redirected to a private address.');
  }
  return list[0];
}

// A custom service address on the published host. Private, loopback,
// link-local, CGNAT, and multicast targets are refused, including a name
// that resolves to one. The returned address is what the socket must use.
// A Mac or a local test has no CURSOR_APP_ID, so Ollama and LM Studio stay.
export async function rejectPrivateServiceUrl(urlString, { hosted = Boolean(process.env.CURSOR_APP_ID), lookup = dns.lookup } = {}) {
  if (!hosted || !urlString) return null;
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new ProviderError('That service address is not a valid URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ProviderError('That service address must start with https:// or http://.');
  }
  try {
    return await resolvePublicHost(url.hostname, lookup);
  } catch (err) {
    if (/private address/.test(err.message)) throw new ProviderError('That service address is on a private or link-local network.');
    if (/could not be resolved/.test(err.message)) throw new ProviderError('That service address could not be resolved.');
    throw err;
  }
}

// Where a video file redirect may go, and whether the provider API key may
// travel with it. The key stays only on the same host and the same or a
// stronger scheme. A private, loopback, or link-local target is refused.
export async function prepareMediaRedirect(fromUrl, location, { lookup = dns.lookup } = {}) {
  if (typeof location !== 'string' || !location.trim()) throw new ProviderError('The file address redirected to an unsupported address.');
  let from;
  let next;
  try {
    from = new URL(fromUrl);
    next = new URL(location, from);
  } catch {
    throw new ProviderError('The video file address was not valid.');
  }
  if (next.protocol !== 'http:' && next.protocol !== 'https:') {
    throw new ProviderError('The file address redirected to an unsupported address.');
  }
  await assertPublicDownloadHost(next.hostname, lookup);
  const downgrade = from.protocol === 'https:' && next.protocol === 'http:';
  return { url: next.href, forwardHeaders: next.host === from.host && !downgrade };
}

async function downloadBytes(urlString, signal, { headers = {}, limit = MEDIA_FILE_LIMIT, redirects = 0 } = {}) {
  if (redirects > 3) throw new ProviderError('The file address redirected too many times.');
  const res = await request(urlString, { headers, signal, timeoutMs: MEDIA_WAIT_MS });
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    res.resume();
    const next = await prepareMediaRedirect(urlString, res.headers.location);
    return downloadBytes(next.url, signal, { headers: next.forwardHeaders ? headers : {}, limit, redirects: redirects + 1 });
  }
  const bytes = await readBuffer(res, limit);
  if (res.statusCode < 200 || res.statusCode >= 300) throw new ProviderError(errorMessageFrom(bytes.toString('utf8'), res.statusCode), res.statusCode);
  return bytes;
}

// The clip is made and paid for by now, so a lost connection gets two more
// tries. A refused address or an oversized file does not.
async function downloadClip(urlString, signal, options, pollMs) {
  for (let tries = 1; ; tries += 1) {
    try {
      return await downloadBytes(urlString, signal, options);
    } catch (err) {
      if (signal?.aborted || tries === 3 || !isPassing(err)) throw err;
      await sleep(pollMs * tries, signal);
    }
  }
}

// Asks for a running job's status until `finished` says it is over. The job
// goes on without us, so a failed question is asked again until the deadline.
async function pollJob(ask, finished, { signal, pollMs, onStatus }) {
  const deadline = Date.now() + MEDIA_WAIT_MS;
  for (;;) {
    if (signal?.aborted) throw new ProviderError('Stopped.');
    let wait = pollMs;
    let lost = null;
    let json = null;
    try {
      json = await ask();
    } catch (err) {
      if (signal?.aborted || !isPassing(err)) throw err;
      lost = err;
      if (err.status === 429) wait = pollMs * 5;
    }
    if (json && finished(json)) return json;
    if (Date.now() > deadline) throw lost || new ProviderError('The video was not ready within 10 minutes.');
    onStatus?.(json?.status || 'pending');
    await sleep(wait, signal);
  }
}

// The job's id is how the owner can still find a clip we could not collect.
async function withJobId(id, signal, work) {
  try {
    return await work();
  } catch (err) {
    if (!signal?.aborted && err?.message) err.message = `${err.message.replace(/\.?$/, '.')} (Request id: ${id})`;
    throw err;
  }
}

function videoFrom(bytes) {
  if (!bytes?.length) throw new ProviderError('The video API returned an empty file.');
  return { bytes, ...sniffMedia(bytes, { ext: 'mp4', mime: 'video/mp4' }) };
}

// xAI Imagine: submit, poll, then save the file from the temporary URL.
async function generateImagineVideo({ provider, prompt, duration, aspectRatio, signal, onStatus, onBilled, pollMs }) {
  if (retiredVideo(provider)) throw new ProviderError('OpenAI\'s video API is retired. Video uses xAI, or Gemini Omni when the clip needs generated audio.');
  const model = pinListedModel(await listedIds(provider), VIDEO_MODEL);
  if (retiredVideo(provider, model) || /sora/i.test(model)) {
    throw new ProviderError('OpenAI\'s video API is retired. Video uses xAI, or Gemini Omni when the clip needs generated audio.');
  }
  const started = await postJson(
    provider,
    '/videos/generations',
    {
      model,
      prompt,
      duration: cleanDuration(duration, { min: 1, max: 15, fallback: 8 }),
      aspect_ratio: cleanAspect(aspectRatio),
      resolution: '720p',
    },
    signal,
    { timeoutMs: 60_000, onAccepted: () => onBilled?.({}) },
  );
  const requestId = started?.request_id;
  if (!requestId || typeof requestId !== 'string') throw new ProviderError('The video API did not return a request to poll.');
  onStatus?.('pending');
  return withJobId(requestId, signal, async () => {
    const over = (json) => ['done', 'failed', 'expired'].includes(json?.status);
    const status = await pollJob(() => getJson(provider, `/videos/${encodeURIComponent(requestId)}`, signal), over, { signal, pollMs, onStatus });
    const ticks = status.usage?.cost_in_usd_ticks;
    if (Number.isFinite(ticks)) onBilled?.({ usd: ticks / TICKS_PER_USD });
    if (status.status !== 'done') throw new ProviderError(status.error?.message || status.error || 'Video generation failed.');
    const url = status.video?.url;
    if (!url || typeof url !== 'string') throw new ProviderError('The video finished without a file address.');
    let headers = {};
    try {
      if (new URL(url).host === new URL(provider.baseUrl).host) headers = authHeaders(provider);
    } catch {
      throw new ProviderError('The video file address was not valid.');
    }
    onStatus?.('done');
    return { model: status.model || model, duration: status.video?.duration ?? null, ...videoFrom(await downloadClip(url, signal, { headers }, pollMs)) };
  });
}

function videoPart(json) {
  for (const step of json?.steps || []) {
    for (const part of step?.content || []) {
      if (part?.type === 'video' && (part.data || part.uri)) return part;
    }
  }
  return null;
}

function interactionsUrl(provider) {
  return `${provider.baseUrl.replace(/\/+$/, '').replace(/\/openai$/, '')}/interactions`;
}

// Gemini Omni is only for a clip that needs generated audio. The result is a
// video file with that audio, not a separate soundtrack.
async function generateOmniVideo({ provider, prompt, duration, aspectRatio, signal, onStatus, onBilled, pollMs }) {
  if (!provider?.baseUrl) throw new ProviderError('Add a Gemini connection to generate a clip with audio.');
  const model = pinListedModel(await listedIds(provider), VIDEO_AUDIO_MODEL);
  const seconds = cleanDuration(duration, { min: 3, max: 15, fallback: 8 });
  const body = {
    model,
    input: prompt,
    response_format: { type: 'video', aspect_ratio: cleanAspect(aspectRatio), duration: `${seconds}s`, resolution: '720p' },
  };
  const headers = provider.apiKey ? { 'x-goog-api-key': provider.apiKey } : {};
  onStatus?.('pending');
  let json = await postInteraction(provider, body, signal, headers, () => onBilled?.({}));
  const id = json?.id;
  const collect = async () => {
    if (!videoPart(json) && id && json.status && json.status !== 'completed') {
      json = await pollInteraction(provider, id, signal, { headers, pollMs, onStatus });
    }
    return omniFile(provider, json, model, signal, headers, pollMs);
  };
  return id ? withJobId(id, signal, collect) : collect();
}

async function postInteraction(provider, body, signal, headers, onAccepted) {
  const res = await request(interactionsUrl(provider), {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal,
    timeoutMs: MEDIA_WAIT_MS,
  });
  return parseJsonResponse(res, MEDIA_FILE_LIMIT, onAccepted);
}

async function pollInteraction(provider, id, signal, { headers, pollMs, onStatus }) {
  const ask = async () => {
    const res = await request(`${interactionsUrl(provider)}/${encodeURIComponent(id)}`, {
      headers: { ...headers, accept: 'application/json' },
      signal,
      timeoutMs: 30_000,
    });
    return parseJsonResponse(res, MEDIA_FILE_LIMIT);
  };
  const over = (json) => Boolean(videoPart(json)) || ['completed', 'failed', 'cancelled', 'canceled'].includes(json?.status);
  const json = await pollJob(ask, over, { signal, pollMs, onStatus });
  if (json.status !== 'completed' && !videoPart(json)) throw new ProviderError('Video generation failed.');
  return json;
}

async function omniFile(provider, json, model, signal, headers, pollMs) {
  const part = videoPart(json);
  if (!part) throw new ProviderError('Gemini did not return a video.');
  if (part.data) return { model: json.model || model, duration: null, ...videoFrom(Buffer.from(part.data, 'base64')) };
  let downloadHeaders = {};
  try {
    const fileUrl = new URL(part.uri);
    const apiHost = new URL(interactionsUrl(provider)).host;
    if (fileUrl.host === apiHost) downloadHeaders = headers;
  } catch {
    throw new ProviderError('The video file address was not valid.');
  }
  return { model: json.model || model, duration: null, ...videoFrom(await downloadClip(part.uri, signal, { headers: downloadHeaders }, pollMs)) };
}

// Silent clips use xAI. Audio clips use Gemini Omni. OpenAI video is not an option.
export async function generateVideo({ provider, prompt, audio = false, duration, aspectRatio, signal, onStatus, onBilled, pollMs = 2000 } = {}) {
  const text = requirePrompt(prompt);
  const wait = Number.isFinite(pollMs) && pollMs >= 0 ? pollMs : 2000;
  if (audio) return generateOmniVideo({ provider, prompt: text, duration, aspectRatio, signal, onStatus, onBilled, pollMs: wait });
  return generateImagineVideo({ provider, prompt: text, duration, aspectRatio, signal, onStatus, onBilled, pollMs: wait });
}
