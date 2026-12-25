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
import { Auth, clientIp, isSecureRequest, sameOrigin, signInDoor } from './auth.js';
import { PRESETS, PROVIDER_TYPES, listModels, forgetModels, rejectPrivateServiceUrl } from './providers.js';
import { RunRegistry } from './runs.js';
import { TerminalManager } from './terminal.js';
import { Engine, HttpError, publicConversation, cleanSettings, resolveHomeVoice, documentState } from './engine.js';
import { isWorkspaceMediaSrc } from '../public/js/media-src.js';
import { ProjectStore } from './projects.js';
import { TaskStore } from './tasks.js';
import { SpendLedger } from './spend.js';
import { Scheduler } from './scheduler.js';
import { BotStore } from './bots.js';
import { Dispatch } from './dispatch.js';
import { mountResearch } from './research.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const MAX_BODY = 3_000_000;
const NEEDS_BASE_ADDRESS =
  'This needs the service\'s base address: the web address its API documentation gives, usually ending in /v1 (for example https://api.example.com/v1). If the service is in the Service list, choose it there and the address is filled in for you.';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

export function createApp({ dataDir, dispatchDeps, hosted = Boolean(process.env.CURSOR_APP_ID) } = {}) {
  const store = new Store(dataDir);
  const auth = new Auth(store);
  const runs = new RunRegistry();
  const terminal = new TerminalManager(store);
  const projects = new ProjectStore(store);
  const tasks = new TaskStore(store);
  const spend = new SpendLedger(store);
  const bots = new BotStore(store);
  const dispatch = new Dispatch(store, { runs, spend, ...dispatchDeps });
  const engine = new Engine({ store, runs, terminal, projects, tasks, spend, bots, dispatch });
  const scheduler = new Scheduler({ store, engine, tasks, projects, spend, bots });
  projects.attach({ engine, runs });
  tasks.attach({ engine, runs, projects });
  bots.attach({ runs, scheduler, tasks });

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

  async function readJson(req) {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Requests must be sent as JSON.');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new HttpError(413, 'That request is too large.');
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
    };
  }

  async function acceptedBaseUrl(value, fallback = '') {
    const baseUrl = cleanBaseUrl(value) || fallback;
    if (!baseUrl) return '';
    try {
      await rejectPrivateServiceUrl(baseUrl, { hosted });
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    return baseUrl;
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
      const door = signInDoor(c.req);
      const refuseIfLocked = () => {
        const wait = auth.throttle(ip, door);
        if (wait) throw new HttpError(429, `Too many attempts. Try again in ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`}.`);
      };
      refuseIfLocked();
      const { password } = await c.body();
      // Asked again now that the guess is here: the lock may have started
      // while the body was on its way. Nothing may wait between this and the
      // recorded result, or guesses could pass the lock side by side.
      refuseIfLocked();
      if (!auth.checkPassword(password)) {
        auth.recordFailure(ip, door);
        store.appendAudit({ kind: 'login_failed', ip });
        throw new HttpError(401, 'That password is not correct.');
      }
      auth.recordSuccess(ip, door);
      c.res.setHeader('Set-Cookie', auth.cookieHeader(auth.createSession(), isSecureRequest(c.req)));
      store.appendAudit({ kind: 'login', ip });
      return { authed: true, ...info() };
    },
    { open: true },
  );

  // Terminals and reply streams outlive the request that opened them, so each
  // one is listed with the session it was opened under.
  const openStreams = new Set();

  function endSignedOutStreams() {
    for (const stream of [...openStreams]) if (!auth.sessionStands(stream.key)) stream.end();
  }

  // Once the answer has gone, so that this browser has its new cookie before
  // its own terminal reconnects.
  const endSignedOutAfter = (res) => res.once('close', endSignedOutStreams);

  // A session can also simply reach its age limit.
  const streamSweep = setInterval(endSignedOutStreams, 60_000);
  streamSweep.unref();

  route('POST', '/api/logout', async (c) => {
    endSignedOutAfter(c.res);
    await auth.destroySession(c.session.key);
    c.res.setHeader('Set-Cookie', auth.clearCookieHeader());
    return { ok: true };
  });

  route('POST', '/api/logout-all', async (c) => {
    endSignedOutAfter(c.res);
    await auth.destroyAllSessions();
    c.res.setHeader('Set-Cookie', auth.clearCookieHeader());
    return { ok: true };
  });

  route('POST', '/api/password', async (c) => {
    const { current, next } = await c.body();
    endSignedOutAfter(c.res);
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

  route('GET', '/api/spend', () => ({
    ...spend.summary(),
    morningHour: store.settings.schedule.morningHour,
    everyHours: store.settings.schedule.everyHours,
    lastCheckAt: scheduler.state.lastCheckAt,
    nextCheckAt: scheduler.nextCheckAt(),
    lastCheckError: scheduler.state.lastError?.message || '',
  }));

  route('PATCH', '/api/settings', async (c) => {
    await store.updateSettings(await c.body());
    return store.settings;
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
    const baseUrl = await acceptedBaseUrl(body.baseUrl, preset.baseUrl);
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
      const baseUrl = await acceptedBaseUrl(body.baseUrl);
      if (!baseUrl && provider.type !== 'anthropic') throw new HttpError(400, NEEDS_BASE_ADDRESS);
      provider.baseUrl = baseUrl;
    }
    if (body.clearKey) provider.apiKey = '';
    else if (typeof body.apiKey === 'string' && body.apiKey.trim()) provider.apiKey = cleanKey(body.apiKey);
    if (body.extraModels !== undefined) provider.extraModels = cleanExtraModels(body.extraModels);
    await store.saveConfig();
    forgetModels(provider.id);
    return { provider: publicProvider(provider) };
  });

  route('DELETE', '/api/providers/:id', async (c) => {
    const provider = providerOr404(c.params.id);
    store.config.providers = store.config.providers.filter((p) => p !== provider);
    if (store.settings.defaultModel?.providerId === provider.id) store.config.settings.defaultModel = null;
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
    return { groups, defaultModel: store.settings.defaultModel };
  });

  // ---------------------------------------------------------------- conversations

  route('GET', '/api/conversations', () => ({
    conversations: store.listConversations().map((m) => ({ ...m, busy: Boolean(runs.activeFor(m.id)) })),
  }));

  route('POST', '/api/conversations', async (c) => {
    const body = await c.body();
    const kind = typeof body.kind === 'string' ? body.kind : 'chat';
    const settings = body.settings && typeof body.settings === 'object' ? { ...body.settings } : {};
    // The home conversation does not ask the browser to pick a model.
    if (settings.voice === 'claude' && (kind === 'chat' || kind === 'cowrite')) {
      delete settings.voice;
      settings.model = await resolveHomeVoice(store);
    }
    return { conversation: publicConversation(engine.createConversation(kind, settings)) };
  });

  route('GET', '/api/conversations/:id', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const body = { conversation: publicConversation(conv), activeRunId: runs.activeFor(conv.id)?.id || null };
    const project = projects.linkFor(conv);
    if (project) body.project = project;
    return body;
  });

  route('PATCH', '/api/conversations/:id', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const body = await c.body();
    if (typeof body.title === 'string') {
      conv.title = body.title.trim().slice(0, conv.botId ? 80 : 120);
      if (conv.botId) await bots.syncName(conv.botId, conv.title);
    }
    if (body.settings !== undefined) {
      if (runs.activeFor(conv.id)) throw new HttpError(409, 'Wait for the current reply to finish before changing this.');
      const settings = conv.botId ? { ...body.settings, terminal: false } : body.settings;
      conv.settings = cleanSettings(conv.kind, settings, conv.settings);
    }
    await store.saveConversation(conv, { touch: false });
    return { conversation: publicConversation(conv) };
  });

  route('DELETE', '/api/conversations/:id', async (c) => {
    const conv = await conversationOr404(c.params.id);
    await bots.dropConversation(conv);
    await projects.onConversationDeleted(conv);
    runs.activeFor(conv.id)?.stop();
    await store.deleteConversation(conv.id);
    return { ok: true };
  });

  route('POST', '/api/conversations/:id/send', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const run = await engine.send(conv, await c.body());
    return { runId: run.id };
  });

  route('POST', '/api/conversations/:id/fork', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const fork = await engine.forkLane(conv, (await c.body()).lane);
    return { conversation: publicConversation(fork) };
  });

  const saveDocument = (keep) => async (c) => {
    const conv = await conversationOr404(c.params.id);
    const body = await c.body();
    await engine.editDocument(conv, body.text, { version: body.version, replace: body.replace === true, keep });
    return documentState(conv);
  };
  route('PATCH', '/api/conversations/:id/doc', saveDocument(false));
  // The same save by POST: the only method a browser can use for the
  // last-moment save it sends as a page closes. Nobody is left to see it
  // refused, so text that cannot be saved is kept as a file.
  route('POST', '/api/conversations/:id/doc', saveDocument(true));

  route('POST', '/api/conversations/:id/doc/undo', async (c) => {
    const conv = await conversationOr404(c.params.id);
    const body = c.req.headers['content-type'] ? await c.body() : {};
    await engine.undoDocument(conv, { version: body.version });
    return documentState(conv);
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
    const stream = { key: c.session.key, end: () => close() };
    openStreams.add(stream);
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 20_000);
    const close = () => {
      if (closed) return;
      closed = true;
      openStreams.delete(stream);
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
    // The browser going away ends this stream only. The run keeps going in
    // this process, which the Mac service keeps up after the window closes.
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
    // Refused here, before the request is taken off the list, so the card can
    // still be answered.
    if (decision === 'approve' && typeof body.command === 'string' && runs.approvals.has(c.params.id)) {
      if (!body.command.trim()) throw new HttpError(400, 'The text is empty, so there is nothing to approve. Write it again, or decline.');
      if (body.command.length > 20_000) throw new HttpError(400, 'That is too long to approve. Keep it under 20,000 characters.');
    }
    const ok = runs.resolveApproval(c.params.id, {
      decision,
      command: typeof body.command === 'string' ? body.command : undefined,
      note: typeof body.note === 'string' ? body.note.slice(0, 500) : undefined,
    });
    if (!ok) throw new HttpError(404, 'That request was already answered.');
    return { ok: true };
  });

  route('GET', '/api/audit', async () => ({ entries: await store.readAudit(300) }));

  // ---------------------------------------------------------------- projects

  async function projectOr404(id) {
    const project = projects.get(id);
    if (!project) throw new HttpError(404, 'That project no longer exists.');
    return project;
  }

  route('GET', '/api/projects', () => ({ projects: projects.list() }));

  route('POST', '/api/projects', async (c) => {
    const project = await projects.create(await c.body());
    return { project: (await projects.view(project.id)).project };
  });

  route('GET', '/api/projects/:id', async (c) => {
    await projectOr404(c.params.id);
    return projects.view(c.params.id);
  });

  route('PATCH', '/api/projects/:id', async (c) => {
    const project = await projects.update(await projectOr404(c.params.id), await c.body());
    return projects.view(project.id);
  });

  route('DELETE', '/api/projects/:id', async (c) => {
    const project = await projectOr404(c.params.id);
    await tasks.dropProject(project.id);
    await projects.delete(project);
    return { ok: true };
  });

  // ---------------------------------------------------------------- tasks
  // Work that keeps going on this computer after the browser closes.

  route('GET', '/api/tasks', () => ({ tasks: tasks.list() }));

  route('POST', '/api/tasks', async (c) => {
    const body = await c.body();
    const task = await tasks.start({ projectId: body.projectId, title: body.title, brief: body.brief });
    return { task: tasks.present(task) };
  });

  route('POST', '/api/tasks/:id/stop', (c) => {
    if (!tasks.stop(c.params.id)) throw new HttpError(404, 'That task is no longer listed.');
    return { ok: true };
  });

  // ---------------------------------------------------------------- bots
  // One job each, on this same computer. Routines are scheduled tasks.

  function botOr404(id) {
    const bot = bots.get(id);
    if (!bot) throw new HttpError(404, 'That bot no longer exists.');
    return bot;
  }

  route('GET', '/api/bots', () => ({ bots: bots.list().map((bot) => bots.present(bot)), about: bots.about() }));

  route('POST', '/api/bots', async (c) => {
    const bot = await bots.create(await c.body());
    store.appendAudit({ kind: 'bot_added', name: bot.name });
    return { bot: bots.present(bot) };
  });

  route('GET', '/api/bots/:id', (c) => ({ bot: bots.present(botOr404(c.params.id)), about: bots.about() }));

  route('PATCH', '/api/bots/:id', async (c) => {
    const bot = await bots.update(botOr404(c.params.id), await c.body());
    return { bot: bots.present(bot) };
  });

  route('DELETE', '/api/bots/:id', async (c) => {
    const bot = botOr404(c.params.id);
    const name = bot.name;
    await bots.delete(bot);
    store.appendAudit({ kind: 'bot_removed', name });
    return { ok: true };
  });

  route('POST', '/api/bots/:id/log', async (c) => {
    const bot = botOr404(c.params.id);
    const line = await bots.remember(bot, (await c.body()).text);
    if (!line) throw new HttpError(400, 'Write a line to remember.');
    return { bot: bots.present(bot) };
  });

  route('DELETE', '/api/bots/:id/log/:entryId', async (c) => {
    const bot = botOr404(c.params.id);
    if (!(await bots.forget(bot, c.params.entryId))) throw new HttpError(404, 'That line is no longer in the log.');
    return { bot: bots.present(bot) };
  });

  route('POST', '/api/bots/:id/routines', async (c) => {
    const bot = botOr404(c.params.id);
    await bots.addRoutine(bot, await c.body());
    return { bot: bots.present(bot) };
  });

  route('PATCH', '/api/bots/:id/routines/:routineId', async (c) => {
    const bot = botOr404(c.params.id);
    const routine = await bots.updateRoutine(bot, c.params.routineId, await c.body());
    if (!routine) throw new HttpError(404, 'That routine is no longer on this bot.');
    return { bot: bots.present(bot) };
  });

  route('DELETE', '/api/bots/:id/routines/:routineId', async (c) => {
    const bot = botOr404(c.params.id);
    if (!(await bots.removeRoutine(bot, c.params.routineId))) throw new HttpError(404, 'That routine is no longer on this bot.');
    return { bot: bots.present(bot) };
  });

  route('POST', '/api/projects/:id/threads', async (c) => {
    const started = await projects.addThread(await projectOr404(c.params.id), await c.body());
    return { thread: { id: started.conversation.id, title: started.conversation.title || '', runId: started.runId } };
  });

  route('PATCH', '/api/projects/:id/threads/:threadId', async (c) => {
    const project = await projectOr404(c.params.id);
    await projects.setThreadStatus(project, c.params.threadId, await c.body());
    return projects.view(project.id);
  });

  route('POST', '/api/projects/:id/library', async (c) => {
    const body = await c.body();
    const file = await projects.addFile(await projectOr404(c.params.id), { name: body.name, text: body.text, kind: body.kind });
    return { file };
  });

  route('GET', '/api/projects/:id/library/:fileId', async (c) => {
    const found = await projects.readFile(await projectOr404(c.params.id), c.params.fileId);
    if (!found) throw new HttpError(404, 'That file is no longer in the library.');
    return found;
  });

  route('DELETE', '/api/projects/:id/library/:fileId', async (c) => {
    const ok = await projects.deleteFile(await projectOr404(c.params.id), c.params.fileId);
    if (!ok) throw new HttpError(404, 'That file is no longer in the library.');
    return { ok: true };
  });

  mountResearch(route, { store, spend });

  // ---------------------------------------------------------------- dispatch

  route('GET', '/api/projects/:id/dispatches', async (c) => {
    await projectOr404(c.params.id);
    return { dispatches: dispatch.list(c.params.id) };
  });

  route('POST', '/api/projects/:id/dispatches', async (c) => {
    const project = await projectOr404(c.params.id);
    const body = await c.body();
    const conversationId = typeof body.conversationId === 'string' ? body.conversationId : project.coordinatorId;
    const conv = await store.getConversation(conversationId);
    if (!conv || conv.projectId !== project.id) throw new HttpError(404, 'That conversation is not in this project.');
    const outcome = await dispatch.openForSession(conv, { worker: body.worker, task: body.task, hosted });
    if (outcome.status === 400 || outcome.status === 409) throw new HttpError(outcome.status, outcome.output);
    return { dispatch: outcome.record, output: outcome.output };
  });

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

  // Files this process saved from an image or video call. The name is an id
  // plus an extension, so a model cannot point the browser at anything else.
  async function serveMedia(req, res, pathname) {
    if (!isWorkspaceMediaSrc(pathname)) return false;
    const name = path.basename(pathname);
    const file = path.join(store.dir, 'media', name);
    if (path.dirname(file) !== path.join(store.dir, 'media')) return false;
    let stat;
    try {
      stat = await fsp.stat(file);
    } catch {
      return false;
    }
    if (!stat.isFile()) return false;
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    // Safari and iOS will not play or seek a video marked no-store. private
    // keeps the file out of shared caches; the session still gates the route.
    // Pictures stay uncached.
    const cache = type.startsWith('video/') ? 'private' : 'private, no-store';
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      const start = match ? Number(match[1]) : NaN;
      const end = match && match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (!match || start >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return true;
      }
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': cache,
      });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(file, { start, end }).pipe(res);
      return true;
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).pipe(res);
    return true;
  }

  // The address a request asks for, or null when it is not one. Anyone can
  // send anything here, before any sign-in check.
  function requestUrl(req) {
    try {
      return new URL(req.url, 'http://localhost');
    } catch {
      return null;
    }
  }

  async function handle(req, res) {
    securityHeaders(req, res);
    const url = requestUrl(req);
    if (!url) return sendJson(res, 400, { error: 'That address is not valid.' });
    const pathname = url.pathname;

    if (pathname.startsWith('/media/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
      if (!auth.sessionFromRequest(req)) return sendJson(res, 401, { error: 'Please sign in.' });
      if (await serveMedia(req, res, pathname)) return undefined;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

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
      const body = async () => {
        parsed ??= await readJson(req);
        // A body can arrive long after the sign-in check above.
        if (!r.open && !auth.sessionStands(session.key)) throw new HttpError(401, 'Please sign in.');
        return parsed;
      };
      const ctx = { req, res, session, params: match.groups || {}, query: url.searchParams, body };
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
    const url = requestUrl(req);
    if (!url) return refuse('400 Bad Request');
    if (url.pathname !== '/ws/term') return refuse('404 Not Found');
    // Browsers do not apply the same-site cookie rule to WebSockets the way
    // they do to fetch, so the Origin check here is what stops another site
    // from opening a terminal.
    if (!sameOrigin(req, { required: true })) return refuse('403 Forbidden');
    const signedIn = auth.sessionFromRequest(req);
    if (!signedIn) return refuse('401 Unauthorized');
    const session = terminal.get(url.searchParams.get('id'));
    if (!session) return refuse('404 Not Found');
    return wss.handleUpgrade(req, socket, head, (ws) => {
      const stream = { key: signedIn.key, end: () => ws.terminate() };
      openStreams.add(stream);
      ws.on('close', () => openStreams.delete(stream));
      terminal.attach(ws, session, () => auth.sessionStands(signedIn.key));
    });
  });

  async function close() {
    engine.closing = true;
    scheduler.stop();
    clearInterval(streamSweep);
    const stopped = Promise.all([terminal.closeAll(), dispatch.close()]);
    for (const ws of wss.clients) ws.terminate();
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    // What those programs' ends add to the log and the records is saved too.
    await stopped;
    await new Promise(setImmediate);
    await store.flush();
  }

  return { server, store, auth, runs, terminal, engine, projects, tasks, spend, scheduler, bots, dispatch, close };
}

// ---------------------------------------------------------------- start

// Loopback unless this process is the published copy. The Mac service sets
// HOST itself, and a local `npm start` stays on this machine only. The
// published host connects on the port it assigns, so that process must
// accept connections from outside the loopback interface.
function listenHost() {
  if (process.env.HOST) return process.env.HOST;
  if (process.env.CURSOR_APP_ID) return '0.0.0.0';
  return '127.0.0.1';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = listenHost();
  const port = Number(process.env.PORT) || 4747;
  const app = createApp();

  process.on('unhandledRejection', (err) => console.error('[unhandled]', err));

  app.server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is Switchboard already running?` : err.message);
    process.exit(1);
  });

  app.server.listen(port, host, () => {
    app.scheduler.start().catch((err) => console.error('[scheduler]', err.message || err));
    const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
    console.log(`\nSwitchboard ${VERSION} is running.`);
    console.log(`  Open:      http://${shown}:${port}`);
    console.log(`  Data:      ${app.store.dir}`);
    if (app.auth.firstRunPassword) {
      console.log(`  Password:  saved in ${app.auth.initialPasswordFile}`);
      console.log('             Change it in Settings; that file is then erased.');
    } else if (app.auth.managedByEnv) {
      console.log('  Password:  set by SWITCHBOARD_PASSWORD');
    }
    console.log('');
  });

  const shutdown = () => {
    app.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
