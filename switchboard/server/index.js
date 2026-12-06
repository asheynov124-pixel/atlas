// Switchboard web server: sign-in, the JSON API, live event streams, the
// terminal WebSocket, and the static front end.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Store, newId, isId } from './store.js';
import { Auth, clientIp, isSecureRequest, sameOrigin } from './auth.js';
import { PRESETS, PROVIDER_TYPES, listModels, forgetModels, sealedReasoning } from './providers.js';
import { RunRegistry } from './runs.js';
import { TerminalManager } from './terminal.js';
import { Engine, HttpError, publicConversation, cleanSettings, cleanAttachments } from './engine.js';
import { Projects, ProjectError, publicProject } from './projects.js';
import { Made } from './made.js';
import { ENGINES, webSearch, WebError } from './web.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const MAX_BODY = 3_000_000;
// A message with files: 22 MB of files grows by a third as base64.
const MAX_BODY_WITH_FILES = 32_000_000;
const NEEDS_BASE_ADDRESS =
  'This needs the service\'s base address: the web address its API documentation gives, usually ending in /v1 (for example https://api.example.com/v1). If the service is in the Service list, choose it there and the address is filled in for you.';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

export function createApp({ dataDir } = {}) {
  const store = new Store(dataDir);
  const auth = new Auth(store);
  const runs = new RunRegistry();
  const terminal = new TerminalManager(store);
  const channels = new Projects(store);
  const made = new Made(store);
  const engine = new Engine({ store, runs, terminal, channels, made });

  // ---------------------------------------------------------------- helpers

  const routes = [];
  const route = (method, pattern, handler, { open = false } = {}) => {
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[a-z0-9_]+)')}$`);
    routes.push({ method, re, handler, open });
  };

  function securityHeaders(req, res) {
    const host = /^[\w.\-:[\]]+$/.test(req.headers.host || '') ? req.headers.host : '';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (isSecureRequest(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    // No scripts, images or connections from anywhere but this server, so
    // nothing a model writes can load outside content or send data out.
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; ` +
        `connect-src 'self'${host ? ` ws://${host} wss://${host}` : ''}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`,
    );
  }

  function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  }

  async function readJson(req, limit = MAX_BODY) {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Requests must be sent as JSON.');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new HttpError(413, limit === MAX_BODY ? 'That request is too large.' : 'Those attachments are too large to send in one message. Send fewer or smaller files.');
      chunks.push(chunk);
    }
    if (!size) return {};
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      throw new HttpError(400, 'The request was not valid JSON.');
    }
  }

  async function conversationOr404(id) {
    const conv = await store.getConversation(id);
    if (!conv) throw new HttpError(404, 'That conversation no longer exists.');
    return conv;
  }

  function providerOr404(id) {
    const provider = store.config.providers.find((p) => p.id === id);
    if (!provider) throw new HttpError(404, 'That connection no longer exists.');
    return provider;
  }

  function publicProvider(p) {
    return {
      id: p.id,
      name: p.name,
      preset: p.preset,
      type: p.type,
      baseUrl: p.baseUrl,
      hasKey: Boolean(p.apiKey),
      keyTail: p.apiKey ? p.apiKey.slice(-4) : '',
      extraModels: p.extraModels || [],
      // A connection to Meta can use either of its API styles; this names the
      // one it could switch to.
      otherStyle: reachesMeta(p) ? (p.type === 'chat' ? 'responses' : p.type === 'responses' ? 'chat' : null) : null,
    };
  }

  function reachesMeta(p) {
    return p.preset === 'meta' || sealedReasoning({ ...p, type: 'responses' });
  }

  function cleanBaseUrl(value) {
    const text = String(value || '').trim().replace(/\/+$/, '');
    if (!text) return '';
    let url;
    try {
      url = new URL(text);
    } catch {
      throw new HttpError(400, 'The address must be a full URL, such as https://api.example.com/v1.');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new HttpError(400, 'The address must start with https:// or http://.');
    return text;
  }

  function cleanKey(value) {
    const key = String(value || '').trim();
    if (key.length > 600 || /\s/.test(key)) throw new HttpError(400, 'That does not look like an API key.');
    return key;
  }

  function cleanExtraModels(list) {
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map((m) => String(m).trim()).filter((m) => m && m.length <= 200))].slice(0, 50);
  }

  function info() {
    return {
      version: VERSION,
      host: os.hostname(),
      platform: os.platform(),
      passwordManagedByEnv: auth.managedByEnv,
      usingInitialPassword: !auth.managedByEnv && fs.existsSync(auth.initialPasswordFile),
      settings: store.settings,
      dataDir: store.dir,
    };
  }

  // ---------------------------------------------------------------- session

  route('GET', '/api/health', () => ({ ok: true }), { open: true });

  route('GET', '/api/me', (c) => (c.session ? { authed: true, ...info() } : { authed: false }), { open: true });

  route(
    'POST',
    '/api/login',
    async (c) => {
      const ip = clientIp(c.req);
      const wait = auth.throttle(ip);
      if (wait) throw new HttpError(429, `Too many attempts. Try again in ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`}.`);
      const { password } = await c.body();
      if (!auth.checkPassword(password)) {
        auth.recordFailure(ip);
        store.appendAudit({ kind: 'login_failed', ip });
        throw new HttpError(401, 'That password is not correct.');
      }
      auth.recordSuccess(ip);
      c.res.setHeader('Set-Cookie', auth.cookieHeader(auth.createSession(), isSecureRequest(c.req)));
      store.appendAudit({ kind: 'login', ip });
      return { authed: true, ...info() };
    },
    { open: true },
  );

  route('POST', '/api/logout', async (c) => {
    await auth.destroySession(c.session.key);
    c.res.setHeader('Set-Cookie', auth.clearCookieHeader());
    return { ok: true };
  });

  route('POST', '/api/logout-all', async (c) => {
    await auth.destroyAllSessions();
    c.res.setHeader('Set-Cookie', auth.clearCookieHeader());
    return { ok: true };
  });

  route('POST', '/api/password', async (c) => {
    const { current, next } = await c.body();
    try {
      await auth.changePassword(current, next);
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    // Changing the password signs every browser out; sign this one back in.
    c.res.setHeader('Set-Cookie', auth.cookieHeader(auth.createSession(), isSecureRequest(c.req)));
    store.appendAudit({ kind: 'password_changed', ip: clientIp(c.req) });
    return { ok: true };
  });

  route('GET', '/api/settings', () => store.settings);

  route('PATCH', '/api/settings', async (c) => {
    await store.updateSettings(await c.body());
    return store.settings;
  });

  // ---------------------------------------------------------------- web search service

  const publicWeb = () => {
    const web = store.config.web;
    return { engine: web.engine, endpoint: web.endpoint || '', hasKey: Boolean(web.apiKey), keyTail: web.apiKey ? web.apiKey.slice(-4) : '', engines: ENGINES };
  };

  route('GET', '/api/web', publicWeb);

  route('PATCH', '/api/web', async (c) => {
    const body = await c.body();
    const web = store.config.web;
    if (body.engine !== undefined) {
      if (!ENGINES.some((e) => e.key === body.engine)) throw new HttpError(400, 'Choose a search service from the list.');
      // A key belongs to one service; it is not carried over to another.
      if (body.engine !== web.engine) web.apiKey = '';
      web.engine = body.engine;
    }
    if (body.endpoint !== undefined) {
      const endpoint = String(body.endpoint || '').trim();
      if (endpoint && !/^https?:\/\/[^\s]+$/i.test(endpoint)) throw new HttpError(400, 'The search server address should start with http:// or https://');
      web.endpoint = endpoint.slice(0, 300);
    }
    if (body.clearKey) web.apiKey = '';
    else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      const key = cleanKey(body.apiKey);
      const twin = store.config.providers.find((p) => p.apiKey && p.apiKey === key);
      if (twin) throw new HttpError(400, `That is the key saved for ${twin.name}, not a search key. Your phone or password manager may have filled it in. Paste the key from the search service instead.`);
      const prefix = ENGINES.find((e) => e.key === web.engine).keyPrefix;
      if (prefix && !key.startsWith(prefix)) throw new HttpError(400, `That does not look like a ${ENGINES.find((e) => e.key === web.engine).label} key: theirs start with ${prefix} Copy it again from their API Keys page.`);
      web.apiKey = key;
    }
    if (ENGINES.find((e) => e.key === web.engine).needsEndpoint && !web.endpoint) throw new HttpError(400, 'Enter the address of your search server.');
    await store.saveConfig();
    return publicWeb();
  });

  // Runs one search with the saved service, so the owner can see it work.
  route('POST', '/api/web/test', async () => {
    const web = store.config.web;
    try {
      const results = await webSearch('weather today', { engine: web.engine, apiKey: web.apiKey, endpoint: web.endpoint, count: 3 });
      return results.length ? { ok: true, count: results.length, first: results[0].title } : { ok: false, error: 'The search ran but found nothing.' };
    } catch (err) {
      return { ok: false, error: err instanceof WebError ? err.message : 'The search could not be run.' };
    }
  });

  // ---------------------------------------------------------------- connections

  route('GET', '/api/providers', () => ({
    providers: store.config.providers.map(publicProvider),
    presets: PRESETS,
  }));

  route('POST', '/api/providers', async (c) => {
    const body = await c.body();
    const preset = PRESETS.find((p) => p.key === body.preset);
    if (!preset) throw new HttpError(400, 'Choose which service to connect.');
    const type = preset.custom ? body.type : preset.type;
    if (!PROVIDER_TYPES.includes(type)) throw new HttpError(400, 'Choose how this service talks (its API style).');
    const baseUrl = cleanBaseUrl(body.baseUrl) || preset.baseUrl;
    if (!baseUrl && type !== 'anthropic') throw new HttpError(400, NEEDS_BASE_ADDRESS);
    const apiKey = cleanKey(body.apiKey);
    if (preset.needsKey && !apiKey) throw new HttpError(400, 'This service needs an API key.');
    if (store.config.providers.length >= 40) throw new HttpError(400, 'That is a lot of connections. Remove one first.');
    const provider = {
      id: newId('p'),
      name: String(body.name || '').trim().slice(0, 60) || preset.label.replace(/ \(.*\)$/, ''),
      preset: preset.key,
      type,
      baseUrl,
      apiKey,
      extraModels: cleanExtraModels(body.extraModels),
    };
    store.config.providers.push(provider);
    await store.saveConfig();
    store.appendAudit({ kind: 'connection_added', name: provider.name });
    const test = await listModels(provider, { refresh: true });
    return { provider: publicProvider(provider), test: { ok: !test.error, count: test.models.length, error: test.error } };
  });

  route('PATCH', '/api/providers/:id', async (c) => {
    const provider = providerOr404(c.params.id);
    const body = await c.body();
    if (typeof body.name === 'string' && body.name.trim()) provider.name = body.name.trim().slice(0, 60);
    if (body.baseUrl !== undefined) {
      const baseUrl = cleanBaseUrl(body.baseUrl);
      if (!baseUrl && provider.type !== 'anthropic') throw new HttpError(400, NEEDS_BASE_ADDRESS);
      provider.baseUrl = baseUrl;
    }
    if (body.clearKey) provider.apiKey = '';
    else if (typeof body.apiKey === 'string' && body.apiKey.trim()) provider.apiKey = cleanKey(body.apiKey);
    if (body.extraModels !== undefined) provider.extraModels = cleanExtraModels(body.extraModels);
    if (body.type !== undefined) {
      if (!reachesMeta(provider) || !['chat', 'responses'].includes(body.type) || !['chat', 'responses'].includes(provider.type)) {
        throw new HttpError(400, 'This connection\'s API style is fixed. To use another, add a new connection.');
      }
      provider.type = body.type;
    }
    await store.saveConfig();
    forgetModels(provider.id);
    return { provider: publicProvider(provider) };
  });

  route('DELETE', '/api/providers/:id', async (c) => {
    const provider = providerOr404(c.params.id);
    store.config.providers = store.config.providers.filter((p) => p !== provider);
    if (store.settings.defaultModel?.providerId === provider.id) store.config.settings.defaultModel = null;
    for (const d of Object.values(store.config.settings?.defaults || {})) if (d?.model?.providerId === provider.id) d.model = null;
    await store.saveConfig();
    forgetModels(provider.id);
    store.appendAudit({ kind: 'connection_removed', name: provider.name });
    return { ok: true };
  });

  route('POST', '/api/providers/:id/test', async (c) => {
    const test = await listModels(providerOr404(c.params.id), { refresh: true });
    return { ok: !test.error, count: test.models.length, error: test.error };
  });

  route('GET', '/api/models', async (c) => {
    const refresh = c.query.get('refresh') === '1';
    const groups = await Promise.all(
      store.config.providers.map(async (p) => {
        const result = await listModels(p, { refresh });
        return { provider: { id: p.id, name: p.name, type: p.type, preset: p.preset }, models: result.models, error: result.error };
      }),
    );
    return { groups, defaultModel: store.settings.defaultModel, defaults: store.settings.defaults };
  });

  // ---------------------------------------------------------------- conversations

  route('GET', '/api/conversations', () => ({
    conversations: store.listConversations().map((m) => ({ ...m, busy: Boolean(runs.activeFor(m.id)) })),
  }));

  route('GET', '/api/search', async (c) => {
    const q = (c.query.get('q') || '').trim().slice(0, 200);
    return { query: q, results: q.length < 2 ? [] : await store.searchConversations(q) };
  });

  route('POST', '/api/conversations', async (c) => {
    const body = await c.body();
    return { conversation: publicConversation(engine.createConversation(body.kind, body.settings, { personaId: body.personaId, recipe: body.recipe, channelId: body.channelId })) };
  });

  route('GET', '/api/conversations/:id', async (c) => {
    const conv = await conversationOr404(c.params.id);
    return { conversation: publicConversation(conv), activeRunId: runs.activeFor(conv.id)?.id || null };
  });

  route('PATCH', '/api/conversations/:id', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const body = await c.body();
    if (typeof body.title === 'string') conv.title = body.title.trim().slice(0, 120);
    if (body.channelId !== undefined) {
      if (body.channelId && !channels.get(body.channelId)) throw new HttpError(400, 'That channel no longer exists.');
      if (body.channelId) conv.channelId = body.channelId;
      else delete conv.channelId;
    }
    if (conv.kind !== 'chat') {
      // Only the owner marks a session finished, and may write or clear its outcome by hand.
      if (typeof body.done === 'boolean') conv.done = body.done;
      if (typeof body.outcome === 'string') conv.outcome = body.outcome.trim() ? { text: body.outcome.trim().slice(0, 2000), at: Date.now(), by: 'you' } : null;
    }
    if (body.settings !== undefined) {
      if (runs.activeFor(conv.id)) throw new HttpError(409, 'Wait for the current reply to finish before changing this.');
      const next = cleanSettings(conv.kind, body.settings, conv.settings);
      if (conv.kind === 'debate') {
        // The record must keep saying who said what.
        const gone = Object.keys(conv.settings.speakers).find((k) => !next.speakers[k] && conv.messages.some((m) => m.speaker === k));
        if (gone) throw new HttpError(400, `${conv.settings.speakers[gone].name} has already spoken, so that seat cannot be removed. Start a new round table to change who is at it.`);
      }
      conv.settings = next;
    }
    await store.saveConversation(conv, { touch: false });
    return { conversation: publicConversation(conv) };
  });

  route('DELETE', '/api/conversations/:id', async (c) => {
    const conv = await conversationOr404(c.params.id);
    runs.activeFor(conv.id)?.stop();
    await store.deleteConversation(conv.id);
    return { ok: true };
  });

  route('POST', '/api/conversations/:id/send', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const run = await engine.send(conv, await c.body(MAX_BODY_WITH_FILES));
    return { runId: run.id };
  });

  // ---------------------------------------------------------------- channels

  const channelOr404 = (id) => {
    const channel = channels.get(id);
    if (!channel) throw new HttpError(404, 'That channel no longer exists.');
    return channel;
  };
  const countIn = (id) => store.listConversations().filter((m) => m.channelId === id).length;
  const showChannel = (ch) => publicProject(ch, countIn(ch.id));
  const friendly = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ProjectError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  route('GET', '/api/channels', () => ({ channels: channels.all.map(showChannel) }));

  route('POST', '/api/channels', async (c) => {
    const body = await c.body();
    const channel = await friendly(() => channels.create(body));
    await store.saveConfig();
    return { channel: showChannel(channel) };
  });

  route('PATCH', '/api/channels/:id', async (c) => {
    const channel = channelOr404(c.params.id);
    const body = await c.body();
    await friendly(() => channels.update(channel, body));
    await store.saveConfig();
    return { channel: showChannel(channel) };
  });

  // Deleting a channel keeps its conversations; they go back to Everything.
  route('DELETE', '/api/channels/:id', async (c) => {
    const channel = channelOr404(c.params.id);
    for (const meta of store.listConversations().filter((m) => m.channelId === channel.id)) {
      const conv = await store.getConversation(meta.id);
      if (!conv) continue;
      delete conv.channelId;
      await store.saveConversation(conv, { touch: false });
    }
    await channels.remove(channel);
    await store.saveConfig();
    return { ok: true };
  });

  route('POST', '/api/channels/:id/files', async (c) => {
    const channel = channelOr404(c.params.id);
    const files = cleanAttachments((await c.body(MAX_BODY_WITH_FILES)).files);
    if (!files.length) throw new HttpError(400, 'Choose at least one file.');
    const added = [];
    const refused = [];
    for (const file of files) {
      try {
        added.push(await channels.addFile(channel, file));
      } catch (err) {
        if (!(err instanceof ProjectError)) throw err;
        refused.push(err.message);
      }
    }
    await store.saveConfig();
    if (!added.length) throw new HttpError(400, refused.join(' '));
    return { channel: showChannel(channel), refused };
  });

  route('DELETE', '/api/channels/:id/files/:file', async (c) => {
    const channel = channelOr404(c.params.id);
    if (!(await channels.removeFile(channel, c.params.file))) throw new HttpError(404, 'That file is no longer there.');
    await store.saveConfig();
    return { channel: showChannel(channel) };
  });

  // ---------------------------------------------------------------- made files

  const madeOr404 = (id) => {
    const item = made.get(id);
    if (!item) throw new HttpError(404, 'That file is no longer on the Make page.');
    return item;
  };

  route('GET', '/api/made', async () => ({ items: await made.listed() }));

  // A made web page or drawing, shown live inside a locked frame on the Make
  // page. The sandbox gives it an origin of its own, so it cannot read this
  // app's cookies or pages, and the policy lets it load nothing from the
  // network: it can only run what is written inside the file itself.
  route('GET', '/api/made/:id/raw', async (c) => {
    const item = madeOr404(c.params.id);
    if (item.ext !== 'html' && item.ext !== 'svg') throw new HttpError(400, 'Only web pages and drawings have a live preview.');
    const text = await made.read(item);
    if (text === null) throw new HttpError(404, 'That file is no longer stored.');
    const body = Buffer.from(text, 'utf8');
    c.res.removeHeader('X-Frame-Options');
    c.res.writeHead(200, {
      'Content-Type': item.ext === 'svg' ? 'image/svg+xml; charset=utf-8' : 'text/html; charset=utf-8',
      'Content-Length': body.length,
      'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
      'Cache-Control': 'no-store',
    });
    c.res.end(body);
  });

  // The text of a made file, for showing on the page. It is sent as data and
  // drawn as text there; the download below is what hands over the file.
  route('GET', '/api/made/:id', async (c) => {
    const item = madeOr404(c.params.id);
    const text = await made.read(item);
    if (text === null) throw new HttpError(404, 'That file is no longer stored.');
    return { item, text };
  });

  route('DELETE', '/api/made/:id', async (c) => {
    await made.remove(madeOr404(c.params.id));
    return { ok: true };
  });

  route('POST', '/api/conversations/:id/outcome', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const body = await c.body();
    return { conversation: publicConversation(await engine.writeOutcome(conv, { model: body.model })) };
  });

  route('POST', '/api/conversations/:id/retry', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const run = await engine.retry(conv, await c.body());
    return { runId: run.id, conversation: publicConversation(conv) };
  });

  route('POST', '/api/conversations/:id/edit', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const run = await engine.editMessage(conv, await c.body());
    return { runId: run.id, conversation: publicConversation(conv) };
  });

  route('POST', '/api/conversations/:id/version', async (c) => {
    const conv = await conversationOr404(c.params.id);
    return { conversation: publicConversation(await engine.switchVersion(conv, await c.body())) };
  });

  // A file attached to a message. Only images are shown in the page; anything
  // else is handed over as a download and never run or rendered here.
  route('GET', '/api/conversations/:id/files/:file', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const meta = conv.messages.flatMap((m) => m.attachments || []).find((a) => a.id === c.params.file);
    const buffer = meta && (await store.readFile(conv.id, meta.id));
    if (!buffer) throw new HttpError(404, 'That file is no longer stored.');
    const image = meta.kind === 'image';
    c.res.writeHead(200, {
      'Content-Type': image ? meta.type : 'application/octet-stream',
      'Content-Length': buffer.length,
      'Content-Disposition': `${image ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=86400',
    });
    c.res.end(buffer);
  });

  route('POST', '/api/conversations/:id/fork', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const fork = await engine.forkLane(conv, (await c.body()).lane);
    return { conversation: publicConversation(fork) };
  });

  const saveDocument = async (c) => {
    const conv = await conversationOr404(c.params.id);
    await engine.editDocument(conv, (await c.body()).text);
    return { version: conv.doc.version, canUndo: conv.doc.history.length > 0 };
  };
  route('PATCH', '/api/conversations/:id/doc', saveDocument);
  // The same save by POST: the only method a browser can use for the
  // last-moment save it sends as a page closes.
  route('POST', '/api/conversations/:id/doc', saveDocument);

  route('POST', '/api/conversations/:id/doc/undo', async (c) => {
    const conv = await conversationOr404(c.params.id);
    await engine.undoDocument(conv);
    return { text: conv.doc.text, version: conv.doc.version, canUndo: conv.doc.history.length > 0 };
  });

  // ---------------------------------------------------------------- runs

  route('GET', '/api/runs/:id/events', (c) => {
    const run = runs.get(c.params.id);
    if (!run) throw new HttpError(404, 'That reply has already finished.');
    const { req, res } = c;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const after = Number(req.headers['last-event-id'] || c.query.get('after')) || 0;
    let unsubscribe = () => {};
    let closed = false;
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 20_000);
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    };
    unsubscribe = run.subscribe((event) => {
      if (closed) return;
      res.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
      if (event.type === 'done') setImmediate(close);
    }, after);
    if (run.done) setImmediate(close);
    req.on('close', close);
    return undefined;
  });

  route('POST', '/api/runs/:id/stop', (c) => {
    runs.get(c.params.id)?.stop();
    return { ok: true };
  });

  route('POST', '/api/approvals/:id', async (c) => {
    const body = await c.body();
    const decision = body.decision === 'approve' ? 'approve' : 'deny';
    const ok = runs.resolveApproval(c.params.id, {
      decision,
      command: typeof body.command === 'string' ? body.command.slice(0, 20_000) : undefined,
      note: typeof body.note === 'string' ? body.note.slice(0, 500) : undefined,
    });
    if (!ok) throw new HttpError(404, 'That request was already answered.');
    return { ok: true };
  });

  // ---------------------------------------------------------------- saved prompts and personas

  const cleanEntry = (body, previous = {}) => {
    const kind = body.kind === undefined ? previous.kind : body.kind;
    if (!['prompt', 'persona'].includes(kind)) throw new HttpError(400, 'Say whether this is a prompt or a persona.');
    const name = String(body.name ?? previous.name ?? '').replace(/[\[\]\n]/g, ' ').trim().slice(0, 60);
    const text = String(body.text ?? previous.text ?? '').trim().slice(0, 20_000);
    if (!name) throw new HttpError(400, 'Give it a name.');
    if (!text) throw new HttpError(400, 'Write the text to save.');
    return { kind, name, text };
  };

  route('GET', '/api/library', () => ({ entries: store.config.library }));

  route('POST', '/api/library', async (c) => {
    if (store.config.library.length >= 200) throw new HttpError(400, 'The library is full. Remove an entry first.');
    const entry = { id: newId('l'), ...cleanEntry(await c.body()), createdAt: Date.now() };
    store.config.library.push(entry);
    await store.saveConfig();
    return { entry };
  });

  route('PATCH', '/api/library/:id', async (c) => {
    const entry = store.config.library.find((x) => x.id === c.params.id);
    if (!entry) throw new HttpError(404, 'That entry no longer exists.');
    Object.assign(entry, cleanEntry(await c.body(), entry));
    await store.saveConfig();
    return { entry };
  });

  route('DELETE', '/api/library/:id', async (c) => {
    const before = store.config.library.length;
    store.config.library = store.config.library.filter((x) => x.id !== c.params.id);
    if (store.config.library.length !== before) await store.saveConfig();
    return { ok: true };
  });

  // ---------------------------------------------------------------- usage and cost

  // Totals per model over the last N days, plus a day-by-day series. Cost is
  // worked out from prices the owner entered; models with no price show none.
  route('GET', '/api/usage', async (c) => {
    const days = Math.min(365, Math.max(1, Math.round(Number(c.query.get('days'))) || 30));
    const since = Date.now() - days * 86_400_000;
    const entries = await store.readUsage(since);
    const models = new Map();
    const byDay = new Map();
    const cost = (key, input, output) => {
      const price = store.config.prices[key];
      return price ? (input * price.input + output * price.output) / 1_000_000 : null;
    };
    for (const e of entries) {
      const key = `${e.providerId}/${e.model}`;
      const row = models.get(key) || { key, providerId: e.providerId, provider: e.provider, model: e.model, replies: 0, input: 0, output: 0 };
      row.replies += 1;
      row.input += e.input || 0;
      row.output += e.output || 0;
      row.provider = e.provider;
      models.set(key, row);
      const day = new Date(e.at).toISOString().slice(0, 10);
      const d = byDay.get(day) || { day, input: 0, output: 0, cost: 0 };
      d.input += e.input || 0;
      d.output += e.output || 0;
      d.cost += cost(key, e.input || 0, e.output || 0) || 0;
      byDay.set(day, d);
    }
    const rows = [...models.values()]
      .map((r) => ({ ...r, price: store.config.prices[r.key] || null, cost: cost(r.key, r.input, r.output) }))
      .sort((a, b) => b.input + b.output - (a.input + a.output));
    return {
      days,
      models: rows,
      byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
      totals: {
        replies: rows.reduce((n, r) => n + r.replies, 0),
        input: rows.reduce((n, r) => n + r.input, 0),
        output: rows.reduce((n, r) => n + r.output, 0),
        cost: rows.reduce((n, r) => n + (r.cost || 0), 0),
        unpriced: rows.filter((r) => r.cost === null).length,
      },
    };
  });

  // Sets or clears the price of one model, in dollars per million tokens.
  route('PATCH', '/api/usage/prices', async (c) => {
    const body = await c.body();
    const key = String(body.key || '');
    if (!key.includes('/') || key.length > 300) throw new HttpError(400, 'Say which model the price is for.');
    if (body.input === null && body.output === null) {
      delete store.config.prices[key];
    } else {
      const input = Number(body.input);
      const output = Number(body.output);
      if (![input, output].every((n) => Number.isFinite(n) && n >= 0 && n < 100_000)) throw new HttpError(400, 'Enter each price as a number of dollars per million tokens.');
      store.config.prices[key] = { input, output };
    }
    await store.saveConfig();
    return { ok: true };
  });

  route('GET', '/api/audit', async () => ({ entries: await store.readAudit(300) }));

  // ---------------------------------------------------------------- terminal

  route('GET', '/api/terminals', () => ({ sessions: terminal.list() }));

  route('POST', '/api/terminals', async (c) => {
    const body = await c.body();
    try {
      return { session: (await terminal.create({ cols: body.cols, rows: body.rows })).info() };
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  });

  route('DELETE', '/api/terminals/:id', (c) => {
    terminal.close(c.params.id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- dispatch

  async function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return false;
    let stat;
    try {
      stat = await fsp.stat(file);
    } catch {
      return false;
    }
    if (!stat.isFile()) return false;
    const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', rel.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache');
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304);
      res.end();
      return true;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Length': stat.size });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).pipe(res);
    return true;
  }

  async function handle(req, res) {
    securityHeaders(req, res);
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
      if (await serveStatic(req, res, pathname)) return undefined;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    // Requests that change something must come from this app's own pages.
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
      return sendJson(res, 403, { error: 'That request came from another site and was refused.' });
    }

    for (const r of routes) {
      if (r.method !== req.method) continue;
      const match = r.re.exec(pathname);
      if (!match) continue;
      const session = auth.sessionFromRequest(req);
      if (!r.open && !session) return sendJson(res, 401, { error: 'Please sign in.' });
      let parsed;
      const ctx = { req, res, session, params: match.groups || {}, query: url.searchParams, body: async (limit) => (parsed ??= await readJson(req, limit)) };
      for (const value of Object.values(ctx.params)) {
        if (!isId(value)) return sendJson(res, 404, { error: 'Not found.' });
      }
      const result = await r.handler(ctx);
      if (result !== undefined && !res.headersSent) sendJson(res, 200, result);
      return undefined;
    }
    return sendJson(res, 404, { error: 'Not found.' });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error('[http]', err);
      if (!res.headersSent) sendJson(res, status, { error: status === 500 ? 'Something went wrong on the server. The details are in its log.' : err.message });
      else res.end();
    });
  });
  // Replies stream for as long as a model takes; never time them out.
  server.requestTimeout = 0;
  server.headersTimeout = 30_000;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });
  server.on('upgrade', (req, socket, head) => {
    const refuse = (line) => {
      socket.write(`HTTP/1.1 ${line}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws/term' && url.pathname !== '/ws/run') return refuse('404 Not Found');
    // Browsers do not apply the same-site cookie rule to WebSockets the way
    // they do to fetch, so the Origin check here is what stops another site
    // from opening a terminal or reading a reply.
    if (!sameOrigin(req, { required: true })) return refuse('403 Forbidden');
    if (!auth.sessionFromRequest(req)) return refuse('401 Unauthorized');
    if (url.pathname === '/ws/run') {
      // A reply's events over a socket. Some hosting proxies hold back a
      // plain event stream until it ends, which makes a reply land all at
      // once; they pass socket frames through as they are written.
      const run = runs.get(url.searchParams.get('id'));
      if (!run) return refuse('404 Not Found');
      const after = Number(url.searchParams.get('after')) || 0;
      return wss.handleUpgrade(req, socket, head, (ws) => {
        let unsubscribe = () => {};
        const beat = setInterval(() => ws.readyState === ws.OPEN && ws.ping(), 20_000);
        const end = () => {
          clearInterval(beat);
          unsubscribe();
        };
        ws.on('close', end);
        ws.on('error', end);
        unsubscribe = run.subscribe((event) => {
          if (ws.readyState !== ws.OPEN) return;
          ws.send(JSON.stringify(event));
          if (event.type === 'done') setImmediate(() => ws.close(1000));
        }, after);
      });
    }
    const session = terminal.get(url.searchParams.get('id'));
    if (!session) return refuse('404 Not Found');
    return wss.handleUpgrade(req, socket, head, (ws) => terminal.attach(ws, session));
  });

  async function close() {
    terminal.closeAll();
    for (const ws of wss.clients) ws.terminate();
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    await store.flush();
  }

  return { server, store, auth, runs, terminal, engine, close };
}

// ---------------------------------------------------------------- start

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 4747;
  const app = createApp();

  process.on('unhandledRejection', (err) => console.error('[unhandled]', err));

  app.server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is Switchboard already running?` : err.message);
    process.exit(1);
  });

  app.server.listen(port, host, () => {
    const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
    console.log(`\nSwitchboard ${VERSION} is running.`);
    console.log(`  Open:      http://${shown}:${port}`);
    console.log(`  Data:      ${app.store.dir}`);
    if (app.auth.firstRunPassword) {
      console.log(`  Password:  ${app.auth.firstRunPassword}`);
      console.log(`             (also saved in ${app.auth.initialPasswordFile}; change it in Settings)`);
    } else if (app.auth.managedByEnv) {
      console.log('  Password:  set by SWITCHBOARD_PASSWORD');
    }
    console.log('');
  });

  const shutdown = () => {
    app.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
