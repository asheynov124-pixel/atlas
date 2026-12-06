import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/index.js';
import { hashPassword, verifyPassword } from '../server/auth.js';
import { Store } from '../server/store.js';
import { forgetModels } from '../server/providers.js';
import { startFakeChat, startFakeResponses, startFakeAnthropic, tempDir, waitFor } from './helpers.js';

async function start(t) {
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Not JSON (static files).
    }
    return { status: res.status, json, text, headers: res.headers };
  };
  const login = () => call('POST', '/api/login', { password: app.auth.firstRunPassword });
  return { app, base, dir, call, login, cookie: () => cookie, setCookie: (c) => (cookie = c) };
}

test('passwords are stored as salted hashes', () => {
  const stored = hashPassword('correct horse');
  assert.match(stored, /^scrypt\$/);
  assert.notEqual(stored, hashPassword('correct horse'));
  assert.equal(verifyPassword('correct horse', stored), true);
  assert.equal(verifyPassword('wrong horse', stored), false);
});

test('first run creates a random password and stores only its hash', async (t) => {
  const { app, dir } = await start(t);
  assert.match(app.auth.firstRunPassword, /^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/);
  await waitFor(() => fs.existsSync(path.join(dir, 'config.json')));
  const config = fs.readFileSync(path.join(dir, 'config.json'), 'utf8');
  assert.doesNotMatch(config, new RegExp(app.auth.firstRunPassword));
  assert.equal(fs.statSync(path.join(dir, 'initial-password.txt')).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(dir, 'config.json')).mode & 0o777, 0o600);
});

test('everything but sign-in requires a session', async (t) => {
  const { call, login } = await start(t);
  assert.deepEqual((await call('GET', '/api/me')).json, { authed: false });
  for (const [method, url] of [
    ['GET', '/api/providers'],
    ['GET', '/api/conversations'],
    ['GET', '/api/search?q=anything'],
    ['GET', '/api/usage'],
    ['GET', '/api/library'],
    ['GET', '/api/settings'],
    ['GET', '/api/audit'],
    ['GET', '/api/terminals'],
    ['POST', '/api/terminals'],
    ['GET', '/api/models'],
  ]) {
    assert.equal((await call(method, url, method === 'POST' ? {} : undefined)).status, 401, `${method} ${url}`);
  }
  assert.equal((await call('POST', '/api/login', { password: 'wrong' })).status, 401);
  const ok = await login();
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await call('GET', '/api/me')).json.authed, true);
  assert.equal((await call('POST', '/api/logout', {})).status, 200);
  assert.equal((await call('GET', '/api/settings')).status, 401);
});

test('repeated wrong passwords are locked out', async (t) => {
  const { app, call } = await start(t);
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/login', { password: `guess-${i}` })).status, 401);
  const locked = await call('POST', '/api/login', { password: app.auth.firstRunPassword });
  assert.equal(locked.status, 429);
  assert.match(locked.json.error, /Too many attempts/);
});

test('requests from another site, or not sent as JSON, are refused', async (t) => {
  const { call, login } = await start(t);
  await login();
  const cross = await call('POST', '/api/conversations', { kind: 'chat' }, { origin: 'https://evil.example' });
  assert.equal(cross.status, 403);
  const form = await call('POST', '/api/settings', undefined, { 'content-type': 'application/x-www-form-urlencoded' });
  assert.ok([404, 415].includes(form.status));
  const notJson = await fetch(`${(await start(t)).base}/api/login`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"password":"x"}' });
  assert.equal(notJson.status, 415);
});

test('static pages carry a strict content policy and cannot be framed', async (t) => {
  const { call } = await start(t);
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.text, /<title>Switchboard<\/title>/);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal((await call('GET', '/../server/index.js')).status, 404);
  assert.equal((await call('GET', '/%2e%2e/package.json')).status, 404);
});

test('connections: keys are saved but never sent back to the browser', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, dir } = await start(t);
  await login();

  const missingKey = await call('POST', '/api/providers', { preset: 'xai' });
  const missingAddress = await call('POST', '/api/providers', { preset: 'custom', type: 'chat', apiKey: 'sk-secret-1234' });
  assert.equal(missingAddress.status, 400);
  assert.match(missingAddress.json.error, /base address.*usually ending in \/v1.*Service list/);
  assert.equal(missingKey.status, 400);

  const created = await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'My Server', baseUrl: fake.url, apiKey: 'sk-secret-1234' });
  assert.equal(created.status, 200);
  assert.deepEqual(created.json.test, { ok: true, count: 2, error: null });
  const id = created.json.provider.id;
  t.after(() => forgetModels(id));
  assert.equal(created.json.provider.hasKey, true);
  assert.equal(created.json.provider.keyTail, '1234');
  assert.doesNotMatch(JSON.stringify(created.json), /sk-secret/);

  const listed = await call('GET', '/api/providers');
  assert.doesNotMatch(listed.text, /sk-secret/);
  assert.ok(listed.json.presets.some((p) => p.key === 'xai' && p.type === 'responses'));

  const models = await call('GET', '/api/models');
  assert.deepEqual(models.json.groups[0].models.map((m) => m.id), ['fake-large', 'fake-small']);
  assert.doesNotMatch(models.text, /sk-secret/);

  await waitFor(() => fs.readFileSync(path.join(dir, 'config.json'), 'utf8').includes('sk-secret-1234'));

  assert.equal((await call('PATCH', `/api/providers/${id}`, { name: 'Renamed' })).json.provider.name, 'Renamed');
  assert.equal((await call('PATCH', `/api/providers/${id}`, { baseUrl: 'ftp://nope' })).status, 400);
  assert.equal((await call('DELETE', `/api/providers/${id}`)).status, 200);
  assert.equal((await call('GET', '/api/providers')).json.providers.length, 0);
});

test('a full chat over HTTP: send, live event stream with resume, approval, stored result', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { app, call, login, base, cookie, dir } = await start(t);
  await login();
  await call('PATCH', '/api/settings', { terminal: { cwd: dir, shell: '/bin/sh' } });
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', baseUrl: fake.url })).json.provider;
  t.after(() => forgetModels(provider.id));

  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: { providerId: provider.id, id: 'fake-small' }, terminal: true } })).json.conversation;
  const sent = await call('POST', `/api/conversations/${conv.id}/send`, { text: 'run: echo over-http' });
  assert.equal(sent.status, 200);

  // Read the stream until the approval request, then drop the connection.
  const readEvents = async (after, until) => {
    const res = await fetch(`${base}/api/runs/${sent.json.runId}/events`, { headers: { cookie: cookie(), ...(after ? { 'last-event-id': String(after) } : {}) } });
    assert.equal(res.status, 200);
    const events = [];
    let buffer = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        if (block.startsWith(':')) continue;
        const event = { id: Number(/^id: (\d+)/m.exec(block)[1]), type: /^event: (.+)/m.exec(block)[1], data: JSON.parse(/^data: (.+)/m.exec(block)[1]) };
        events.push(event);
        if (event.type === until) return events;
      }
    }
    return events;
  };
  const firstPart = await readEvents(0, 'approval_request');
  const approval = firstPart.at(-1);
  assert.equal(approval.data.command, 'echo over-http');

  assert.equal((await call('GET', `/api/conversations/${conv.id}`)).json.activeRunId, sent.json.runId);
  assert.equal((await call('POST', `/api/approvals/${approval.data.approvalId}`, { decision: 'approve' })).status, 200);
  assert.equal((await call('POST', `/api/approvals/${approval.data.approvalId}`, { decision: 'approve' })).status, 404);

  // Reconnect where the first connection left off: no gaps, no repeats.
  const rest = await readEvents(approval.id, 'done');
  assert.equal(rest[0].id, approval.id + 1);
  assert.equal(rest.at(-1).type, 'done');
  assert.ok(rest.some((e) => e.type === 'tool_message'));

  const stored = (await call('GET', `/api/conversations/${conv.id}`)).json;
  assert.equal(stored.activeRunId, null);
  assert.deepEqual(stored.conversation.messages.map((m) => m.role), ['user', 'assistant', 'tool', 'assistant']);
  assert.match(stored.conversation.messages[2].results[0].output, /over-http/);
  assert.equal((await call('GET', '/api/audit')).json.entries.some((e) => e.kind === 'ai_command' && e.decision === 'approved'), true);
  assert.equal((await call('DELETE', `/api/conversations/${conv.id}`)).status, 200);
  assert.equal((await call('GET', `/api/conversations/${conv.id}`)).status, 404);
  assert.equal(app.store.listConversations().length, 0);
});

test('the terminal socket needs a session and this site\'s origin, then gives a working shell', async (t) => {
  const { call, login, base, cookie, dir } = await start(t);
  await login();
  await call('PATCH', '/api/settings', { terminal: { cwd: dir, shell: '/bin/sh' } });
  const created = await call('POST', '/api/terminals', { cols: 80, rows: 24 });
  assert.equal(created.status, 200);
  const id = created.json.session.id;
  const wsUrl = `${base.replace('http', 'ws')}/ws/term?id=${id}`;

  const attempt = (headers) =>
    new Promise((resolve) => {
      const ws = new WebSocket(wsUrl, { headers });
      // Collect from the start: the first frame can arrive with the handshake.
      const seen = [];
      ws.on('message', (raw) => seen.push(JSON.parse(raw.toString())));
      ws.on('open', () => resolve({ ws, text: () => seen.filter((m) => m.t === 'o' || m.t === 's').map((m) => m.d).join('') }));
      ws.on('unexpected-response', (_req, res) => resolve({ status: res.statusCode }));
      ws.on('error', (err) => resolve({ error: err.message }));
    });

  assert.equal((await attempt({ origin: base })).status, 401, 'no cookie');
  assert.equal((await attempt({ cookie: cookie() })).status, 403, 'no origin');
  assert.equal((await attempt({ cookie: cookie(), origin: 'https://evil.example' })).status, 403, 'foreign origin');

  const first = await attempt({ cookie: cookie(), origin: base });
  assert.ok(first.ws, 'authenticated same-origin socket opens');
  first.ws.send(JSON.stringify({ t: 'r', c: 100, r: 30 }));
  first.ws.send(JSON.stringify({ t: 'i', d: 'echo "sum=$((20+22))"\r' }));
  await waitFor(() => first.text().includes('sum=42'), { timeout: 10_000 });
  first.ws.close();

  // The session outlives the browser tab and replays its screen on return.
  const again = await attempt({ cookie: cookie(), origin: base });
  await waitFor(() => again.text().includes('sum=42'));
  again.ws.close();

  assert.equal((await call('DELETE', `/api/terminals/${id}`)).status, 200);
  assert.equal((await call('GET', '/api/terminals')).json.sessions.length, 0);
});

test('changing the password signs other browsers out and removes the first-run file', async (t) => {
  const { app, call, login, dir, cookie, setCookie } = await start(t);
  await login();
  const otherBrowser = cookie();
  await login();
  assert.equal((await call('POST', '/api/password', { current: 'wrong', next: 'a-long-new-password' })).status, 400);
  assert.equal((await call('POST', '/api/password', { current: app.auth.firstRunPassword, next: 'short' })).status, 400);
  assert.equal((await call('POST', '/api/password', { current: app.auth.firstRunPassword, next: 'a-long-new-password' })).status, 200);
  assert.equal(fs.existsSync(path.join(dir, 'initial-password.txt')), false);
  assert.equal((await call('GET', '/api/settings')).status, 200, 'this browser stays signed in');
  setCookie(otherBrowser);
  assert.equal((await call('GET', '/api/settings')).status, 401, 'the other browser is signed out');
  assert.equal((await call('POST', '/api/login', { password: 'a-long-new-password' })).status, 200);
});

test('settings are validated and survive a restart', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  await store.updateSettings({ instructions: 'Cite New Jersey authority.', claudeFallback: false, terminal: { timeoutSec: 999999, aiEnabled: 'yes', bogus: 1 }, unknown: true });
  assert.equal(store.settings.terminal.timeoutSec, 3600);
  assert.equal(store.settings.terminal.aiEnabled, true, 'wrong type ignored');
  assert.equal(store.settings.unknown, undefined);
  const reopened = new Store(dir);
  assert.equal(reopened.settings.instructions, 'Cite New Jersey authority.');
  assert.equal(reopened.settings.claudeFallback, false);
});

test('search finds conversations by title, message text and document text', async (t) => {
  const { call, login, app } = await start(t);
  await login();
  const model = { providerId: 'p_none', id: 'm' };
  const make = async (kind, title, messages, doc) => {
    const conv = app.store.createConversation({ kind, title, settings: {}, messages: messages.map((content, i) => ({ id: `m_${i}`, role: i % 2 ? 'assistant' : 'user', content, model })), ...(doc ? { doc: { text: doc, version: 1, history: [] } } : {}) });
    await app.store.saveConversation(conv);
    return conv.id;
  };
  const lease = await make('chat', 'Router setup', ['Is the guest network clause in the manual right?', 'On this router, guest network clauses are presumably accurate.']);
  const brief = await make('cowrite', 'Trip notes', ['Tighten section two.'], 'The ferry timetable changes anew each season.');
  await make('chat', 'Dinner', ['What should I cook?', 'Risotto.']);

  const find = async (q) => (await call('GET', `/api/search?q=${encodeURIComponent(q)}`)).json.results;
  const clause = await find('guest CLAUSE');
  assert.deepEqual(clause.map((r) => r.id), [lease]);
  assert.match(clause[0].snippet, /guest network clause/);
  assert.equal(clause[0].matches, 2);
  assert.equal(clause[0].title, 'Router setup');
  assert.ok(!('messages' in clause[0]), 'results carry an excerpt, not the conversation');

  assert.deepEqual((await find('ferry timetable')).map((r) => r.id), [brief], 'document text is searched');
  assert.deepEqual((await find('dinner')).map((r) => r.id).length, 1, 'titles are searched');
  assert.deepEqual((await find('router presumably')).map((r) => r.id), [lease], 'words may be spread across title and messages');
  assert.deepEqual(await find('zeppelin'), []);
  assert.deepEqual(await find('a'), [], 'one letter is too little to search for');
});

test('saved prompts and personas: stored, validated, and a persona is copied into the chat that uses it', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, app } = await start(t);
  await login();
  assert.deepEqual((await call('GET', '/api/library')).json.entries, []);
  assert.equal((await call('POST', '/api/library', { kind: 'persona', name: '', text: 'x' })).status, 400);
  assert.equal((await call('POST', '/api/library', { kind: 'spell', name: 'n', text: 'x' })).status, 400);

  const persona = (await call('POST', '/api/library', { kind: 'persona', name: 'Skeptical reader', text: 'You are a skeptical reviewer.' })).json.entry;
  const prompt = (await call('POST', '/api/library', { kind: 'prompt', name: 'Case brief', text: 'Brief this case:' })).json.entry;
  assert.deepEqual((await call('GET', '/api/library')).json.entries.map((e) => [e.kind, e.name]), [['persona', 'Skeptical reader'], ['prompt', 'Case brief']]);

  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', baseUrl: fake.url })).json.provider;
  const model = { providerId: provider.id, id: 'fake-small' };
  assert.equal((await call('POST', '/api/conversations', { kind: 'chat', settings: { model }, personaId: prompt.id })).status, 400, 'a prompt is not a persona');
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model }, personaId: persona.id })).json.conversation;
  assert.deepEqual(conv.persona, { name: 'Skeptical reader', text: 'You are a skeptical reviewer.' });

  // Editing or removing the saved persona leaves the conversation's copy alone.
  assert.equal((await call('PATCH', `/api/library/${persona.id}`, { text: 'You are a kindly reviewer.' })).json.entry.text, 'You are a kindly reviewer.');
  await call('POST', `/api/conversations/${conv.id}/send`, { text: 'hello' });
  while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
  const system = fake.requests.at(-1).body.messages[0];
  assert.equal(system.role, 'system');
  assert.match(system.content, /given you a role, "Skeptical reader":\nYou are a skeptical reviewer\./);

  assert.equal((await call('DELETE', `/api/library/${persona.id}`)).status, 200);
  assert.equal((await call('GET', '/api/library')).json.entries.length, 1);
  await app.store.flush();
  const restarted = new Store(app.store.dir);
  assert.equal(restarted.config.library[0].name, 'Case brief');
});

test('usage: every reply is counted per model, and cost follows the prices entered', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, app } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: { providerId: provider.id, id: 'fake-small' } } })).json.conversation;
  for (const text of ['one', 'two']) {
    await call('POST', `/api/conversations/${conv.id}/send`, { text });
    while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
  }
  const stored = (await app.store.getConversation(conv.id)).messages.filter((m) => m.role === 'assistant');
  const expectIn = stored.reduce((n, m) => n + m.usage.input, 0);
  const expectOut = stored.reduce((n, m) => n + m.usage.output, 0);
  assert.ok(expectIn > 0 && expectOut > 0, 'the stand-in server reports token counts');

  let usage = (await call('GET', '/api/usage?days=7')).json;
  assert.equal(usage.models.length, 1);
  assert.deepEqual([usage.models[0].model, usage.models[0].provider, usage.models[0].replies, usage.models[0].input, usage.models[0].output], ['fake-small', 'Fake', 2, expectIn, expectOut]);
  assert.equal(usage.models[0].cost, null, 'no price entered yet');
  assert.equal(usage.totals.unpriced, 1);
  assert.equal(usage.byDay.length, 1);

  assert.equal((await call('PATCH', '/api/usage/prices', { key: usage.models[0].key, input: -1, output: 2 })).status, 400);
  assert.equal((await call('PATCH', '/api/usage/prices', { key: usage.models[0].key, input: 3, output: 15 })).status, 200);
  usage = (await call('GET', '/api/usage')).json;
  const expected = (expectIn * 3 + expectOut * 15) / 1_000_000;
  assert.ok(Math.abs(usage.models[0].cost - expected) < 1e-12);
  assert.ok(Math.abs(usage.totals.cost - expected) < 1e-12);
  assert.equal(usage.totals.unpriced, 0);

  await call('PATCH', '/api/usage/prices', { key: usage.models[0].key, input: null, output: null });
  assert.equal((await call('GET', '/api/usage')).json.models[0].cost, null);
});

test('round table: a seat that has spoken cannot be removed, one that has not can', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, app } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  const seat = (name) => ({ name, role: '', model: { providerId: provider.id, id: 'fake-small' } });
  const conv = (await call('POST', '/api/conversations', { kind: 'debate', settings: { rounds: 1, speakers: { a: seat('One'), b: seat('Two'), c: seat('Three') } } })).json.conversation;
  assert.deepEqual(Object.keys(conv.settings.speakers), ['a', 'b', 'c']);
  await call('POST', `/api/conversations/${conv.id}/send`, { text: 'Begin.' });
  while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));

  const refused = await call('PATCH', `/api/conversations/${conv.id}`, { settings: { speakers: { c: null } } });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /Three has already spoken/);

  const added = await call('PATCH', `/api/conversations/${conv.id}`, { settings: { speakers: { d: seat('Four') } } });
  assert.deepEqual(Object.keys(added.json.conversation.settings.speakers), ['a', 'b', 'c', 'd']);
  const removed = await call('PATCH', `/api/conversations/${conv.id}`, { settings: { speakers: { d: null } } });
  assert.deepEqual(Object.keys(removed.json.conversation.settings.speakers), ['a', 'b', 'c']);
});

// The smallest files that pass for each type: only the first bytes are checked.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not really pixels')]).toString('base64');
const PDF = Buffer.from('%PDF-1.4\n% a stand-in document\n').toString('base64');
const b64 = (text) => Buffer.from(text).toString('base64');

test('attachments: images and PDFs reach each API style in its own form; text files are folded into the message', async (t) => {
  const chat = await startFakeChat();
  const responses = await startFakeResponses();
  const claude = await startFakeAnthropic();
  t.after(() => Promise.all([chat.close(), responses.close(), claude.close()]));
  const { call, login, app } = await start(t);
  await login();
  const add = async (type, fake, extra = {}) => (await call('POST', '/api/providers', { preset: 'custom', type, name: type, baseUrl: fake.url, ...extra })).json.provider;
  const providers = { chat: await add('chat', chat), responses: await add('responses', responses), anthropic: await add('anthropic', claude, { apiKey: 'sk-test' }) };
  const attachments = [
    { name: 'chart.png', type: 'image/png', data: PNG },
    { name: 'report.pdf', type: 'application/pdf', data: PDF },
    { name: 'notes.md', type: 'text/markdown', data: b64('# Notes\nRemember the milk.') },
  ];
  const sendTo = async (provider, model) => {
    const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: { providerId: provider.id, id: model } } })).json.conversation;
    const sent = await call('POST', `/api/conversations/${conv.id}/send`, { text: 'What is in these?', attachments });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
    return app.store.getConversation(conv.id);
  };
  const expectedText = '<file name="notes.md">\n# Notes\nRemember the milk.\n</file>\n\nWhat is in these?';

  // Chat completions: text part, image_url part, file part.
  const viaChat = await sendTo(providers.chat, 'fake-small');
  const chatUser = chat.requests.filter((r) => r.method === 'POST').at(-1).body.messages.find((m) => m.role === 'user');
  assert.deepEqual(chatUser.content.map((p) => p.type), ['text', 'image_url', 'file']);
  assert.equal(chatUser.content[0].text, expectedText);
  assert.equal(chatUser.content[1].image_url.url, `data:image/png;base64,${PNG}`);
  assert.deepEqual(chatUser.content[2].file, { filename: 'report.pdf', file_data: `data:application/pdf;base64,${PDF}` });

  // What is stored is small: names and sizes, never the bytes.
  const stored = viaChat.messages[0];
  assert.deepEqual(stored.attachments.map((a) => [a.name, a.kind]), [['chart.png', 'image'], ['report.pdf', 'pdf'], ['notes.md', 'text']]);
  assert.ok(!JSON.stringify(viaChat).includes(PNG));
  assert.equal(viaChat.messages.at(-1).error, undefined);

  // Responses API: input_text, input_image, input_file.
  await sendTo(providers.responses, 'grok-test');
  const respUser = responses.requests.filter((r) => r.method === 'POST').at(-1).body.input.find((m) => m.role === 'user');
  assert.deepEqual(respUser.content.map((p) => p.type), ['input_text', 'input_image', 'input_file']);
  assert.equal(respUser.content[1].image_url, `data:image/png;base64,${PNG}`);
  assert.equal(respUser.content[2].filename, 'report.pdf');

  // Claude: image and document blocks first, then the text.
  await sendTo(providers.anthropic, 'claude-test-1');
  const claudeUser = claude.requests.filter((r) => r.method === 'POST').at(-1).body.messages[0];
  assert.deepEqual(claudeUser.content.map((b) => b.type), ['image', 'document', 'text']);
  assert.deepEqual(claudeUser.content[0].source, { type: 'base64', media_type: 'image/png', data: PNG });
  assert.equal(claudeUser.content[1].source.media_type, 'application/pdf');
  assert.equal(claudeUser.content[2].text, expectedText);

  // The picture is served back as a picture; the PDF only as a download.
  const [image, pdf] = stored.attachments;
  const got = await call('GET', `/api/conversations/${viaChat.id}/files/${image.id}`);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.match(got.headers.get('content-security-policy'), /sandbox/);
  const gotPdf = await call('GET', `/api/conversations/${viaChat.id}/files/${pdf.id}`);
  assert.equal(gotPdf.headers.get('content-type'), 'application/octet-stream');
  assert.match(gotPdf.headers.get('content-disposition'), /^attachment/);
  assert.equal((await call('GET', `/api/conversations/${viaChat.id}/files/f_nothere`)).status, 404);

  // Deleting the conversation deletes its files.
  await call('DELETE', `/api/conversations/${viaChat.id}`);
  assert.equal(await app.store.readFile(viaChat.id, image.id), null);
});

test('attachments: a service that refuses files gets the message again without them, and the reply says so', async (t) => {
  const picky = await startFakeChat({ reject: (body) => (body.messages.some((m) => Array.isArray(m.content)) ? { status: 400, message: 'image input is not supported' } : null) });
  t.after(picky.close);
  const { call, login, app } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Picky', baseUrl: picky.url })).json.provider;
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: { providerId: provider.id, id: 'fake-small' } } })).json.conversation;
  await call('POST', `/api/conversations/${conv.id}/send`, { text: 'Describe it.', attachments: [{ name: 'photo.png', type: 'image/png', data: PNG }] });
  while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
  const reply = (await app.store.getConversation(conv.id)).messages.at(-1);
  assert.equal(reply.error, undefined);
  assert.match(reply.notice, /sent again without the attached images and PDFs/);
  const second = picky.requests.filter((r) => r.method === 'POST').at(-1).body.messages.find((m) => m.role === 'user');
  assert.equal(second.content, '[An attached image, "photo.png", could not be sent to this model.]\n\nDescribe it.');
});

test('attachments: files that are not images, PDFs or text are refused, as are too many or too large', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  const model = { providerId: provider.id, id: 'fake-small' };
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model } })).json.conversation;
  const send = (attachments, id = conv.id) => call('POST', `/api/conversations/${id}/send`, { text: 'x', attachments });

  const program = await send([{ name: 'setup.exe', type: 'application/octet-stream', data: Buffer.from([0x4d, 0x5a, 0, 0, 1, 2, 3]).toString('base64') }]);
  assert.equal(program.status, 400);
  assert.match(program.json.error, /not a kind of file/);
  // A program renamed to look like text is still refused: its bytes give it away.
  assert.equal((await send([{ name: 'notes.txt', type: 'text/plain', data: Buffer.from([0x4d, 0x5a, 0, 0, 1]).toString('base64') }])).status, 400);
  assert.equal((await send([{ name: 'a.txt', data: 'not base64 !!' }])).status, 400);
  assert.equal((await send(Array.from({ length: 9 }, (_, i) => ({ name: `${i}.txt`, data: b64('hi') })))).status, 400);
  assert.equal((await send([{ name: 'big.txt', data: b64('x'.repeat(500_001)) }])).status, 413);

  // A message can be files alone; the first file names the conversation.
  const only = await call('POST', `/api/conversations/${conv.id}/send`, { text: '', attachments: [{ name: 'data.csv', data: b64('a,b\n1,2') }] });
  assert.equal(only.status, 200);

  const table = (await call('POST', '/api/conversations', { kind: 'debate', settings: { speakers: { a: { name: 'A', model }, b: { name: 'B', model } } } })).json.conversation;
  assert.equal((await send([{ name: 'a.txt', data: b64('hi') }], table.id)).status, 400);
});

test('a connection to Meta can switch between its two API styles; other connections cannot', async (t) => {
  const { call, login } = await start(t);
  await login();
  const muse = (await call('POST', '/api/providers', { preset: 'meta', apiKey: 'LLM_1_test' })).json.provider;
  assert.deepEqual([muse.type, muse.otherStyle], ['responses', 'chat']);
  const simpler = (await call('PATCH', `/api/providers/${muse.id}`, { type: 'chat' })).json.provider;
  assert.deepEqual([simpler.type, simpler.otherStyle, simpler.hasKey], ['chat', 'responses', true]);

  // One added by hand as "Other", pointed at Meta's address, can be upgraded in place.
  const byHand = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Muse', baseUrl: 'https://api.meta.ai/v1', apiKey: 'LLM_2_test' })).json.provider;
  assert.equal(byHand.otherStyle, 'responses');
  assert.equal((await call('PATCH', `/api/providers/${byHand.id}`, { type: 'responses' })).json.provider.type, 'responses');
  assert.equal((await call('PATCH', `/api/providers/${byHand.id}`, { type: 'anthropic' })).status, 400);

  const other = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Other', baseUrl: 'https://api.example.com/v1' })).json.provider;
  assert.equal(other.otherStyle, null);
  assert.equal((await call('PATCH', `/api/providers/${other.id}`, { type: 'responses' })).status, 400);
});

test('retry, edit and versions: each keeps what it replaced, and any version can be brought back', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, app } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  const model = (id) => ({ providerId: provider.id, id });
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: model('fake-small'), web: false } })).json.conversation;
  const settle = async () => {
    while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
    return (await call('GET', `/api/conversations/${conv.id}`)).json.conversation;
  };
  const texts = (c) => c.messages.map((m) => m.content);

  await call('POST', `/api/conversations/${conv.id}/send`, { text: 'first question' });
  await settle();
  await call('POST', `/api/conversations/${conv.id}/send`, { text: 'second question' });
  let now = await settle();
  assert.equal(now.messages.length, 4);
  assert.deepEqual(now.versions, {});
  const [q1, a1, q2] = now.messages;

  // Retry with another model: a second version of the last reply.
  const retried = await call('POST', `/api/conversations/${conv.id}/retry`, { model: model('fake-large') });
  assert.equal(retried.status, 200);
  assert.equal(retried.json.conversation.messages.length, 3, 'the old reply is set aside at once');
  now = await settle();
  assert.match(now.messages[3].content, /fake-large\] You said: second question/);
  assert.deepEqual(now.versions, { [q2.id]: { count: 2, active: 1 } });
  assert.equal(now.settings.model.id, 'fake-large');
  assert.equal(now.alts, undefined, 'the other versions stay on the server');
  // The model was asked the same thing, without its own first attempt in view.
  const asked = fake.requests.filter((r) => r.method === 'POST').at(-1).body.messages;
  assert.deepEqual(asked.map((m) => m.role), ['system', 'user', 'assistant', 'user']);

  // Back to the first version, and forward again.
  let swapped = (await call('POST', `/api/conversations/${conv.id}/version`, { after: q2.id, index: 0 })).json.conversation;
  assert.match(swapped.messages[3].content, /fake-small\] You said: second question/);
  assert.equal(swapped.versions[q2.id].active, 0);
  swapped = (await call('POST', `/api/conversations/${conv.id}/version`, { after: q2.id, index: 1 })).json.conversation;
  assert.match(swapped.messages[3].content, /fake-large/);
  assert.equal((await call('POST', `/api/conversations/${conv.id}/version`, { after: q2.id, index: 5 })).status, 404);

  // Edit the first message: everything from it on becomes a version.
  const edited = await call('POST', `/api/conversations/${conv.id}/edit`, { messageId: q1.id, text: 'a better first question' });
  assert.equal(edited.status, 200);
  now = await settle();
  assert.deepEqual(texts(now).map((x) => x.replace(/^\[[^\]]+\] /, '')), ['a better first question', 'You said: a better first question']);
  assert.deepEqual(now.versions, { root: { count: 2, active: 1 } }, 'the later fork is not showing, so it is not offered');

  // The original conversation, with its own fork, is all still there.
  const back = (await call('POST', `/api/conversations/${conv.id}/version`, { after: 'root', index: 0 })).json.conversation;
  assert.deepEqual([back.messages[0].content, back.messages[1].id, back.messages.length], ['first question', a1.id, 4]);
  assert.deepEqual(back.versions, { root: { count: 2, active: 0 }, [q2.id]: { count: 2, active: 1 } });

  assert.equal((await call('POST', `/api/conversations/${conv.id}/edit`, { messageId: a1.id, text: 'x' })).status, 404, 'only your own messages can be edited');
  assert.equal((await call('POST', `/api/conversations/${conv.id}/edit`, { messageId: q1.id, text: '  ' })).status, 400);
  const duet = (await call('POST', '/api/conversations', { kind: 'compare', settings: { lanes: { a: { model: model('fake-small') }, b: { model: model('fake-large') } } } })).json.conversation;
  assert.equal((await call('POST', `/api/conversations/${duet.id}/retry`, {})).status, 400);
});

test('search service settings: a key of the wrong shape is caught when it is saved, and the key is never sent to the browser', async (t) => {
  const { call, login } = await start(t);
  await login();
  const wrong = await call('PATCH', '/api/web', { engine: 'tavily', apiKey: 'BSA-this-is-some-other-services-key' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.json.error, /does not look like a Tavily key: theirs start with tvly-/);
  // A model service's key filled into the search box (phones do this) is named for what it is.
  const added = await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'My Server', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'ABC_1234567890_model_key' });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  for (const engine of ['tavily', 'brave']) {
    const twin = await call('PATCH', '/api/web', { engine, apiKey: 'ABC_1234567890_model_key' });
    assert.equal(twin.status, 400);
    assert.match(twin.json.error, /That is the key saved for My Server, not a search key/);
  }
  const saved = await call('PATCH', '/api/web', { engine: 'tavily', apiKey: ' tvly-dev-abc123xyz ' });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.json.engine, saved.json.hasKey, saved.json.keyTail], ['tavily', true, '3xyz']);
  assert.ok(!JSON.stringify(saved.json).includes('tvly-dev-abc123xyz'));
  assert.ok(!JSON.stringify((await call('GET', '/api/settings')).json).includes('tvly-'));
  // Changing service drops the old service's key.
  assert.equal((await call('PATCH', '/api/web', { engine: 'brave' })).json.hasKey, false);
  assert.equal((await call('PATCH', '/api/web', { engine: 'searxng' })).status, 400, 'a search server needs an address');
});

test('duet record: a session keeps its recipe, cast and turns; an outcome can be written, and later sessions are briefed on it', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, app } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  const model = { providerId: provider.id, id: 'fake-small' };
  const seat = (name) => ({ name, role: 'Speak briefly.', model });
  const run = async (conv, text) => {
    await call('POST', `/api/conversations/${conv.id}/send`, { text });
    while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
  };
  const first = (await call('POST', '/api/conversations', { kind: 'debate', recipe: 'Pre-mortem', settings: { rounds: 1, speakers: { a: seat('Historian'), b: seat('Fixer') } } })).json.conversation;
  assert.equal((await call('POST', `/api/conversations/${first.id}/outcome`, {})).status, 400, 'nothing to sum up before anyone has spoken');
  await run(first, 'Will the launch slip?');

  const written = await call('POST', `/api/conversations/${first.id}/outcome`, {});
  assert.equal(written.status, 200, JSON.stringify(written.json));
  assert.ok(written.json.conversation.outcome.text.length > 0);
  const asked = fake.requests.at(-1).body;
  assert.match(JSON.stringify(asked), /Settled: what was decided/);
  assert.match(JSON.stringify(asked), /\[Historian\]/);

  const listed = (await call('GET', '/api/conversations')).json.conversations.find((c) => c.id === first.id);
  assert.equal(listed.recipe, 'Pre-mortem');
  assert.equal(listed.turns, 2);
  assert.deepEqual(listed.cast.map((c) => c.name), ['Historian', 'Fixer']);
  assert.equal(listed.done, false);
  assert.ok(listed.outcome.text);

  assert.equal((await call('PATCH', `/api/conversations/${first.id}`, { done: true, outcome: 'Settled: ship in May.\nOpen: Nothing\nNext: book the room.' })).status, 200);
  const after = (await call('GET', '/api/conversations')).json.conversations.find((c) => c.id === first.id);
  assert.deepEqual([after.done, after.outcome.by], [true, 'you']);

  // A later session is told what the earlier one concluded, until that is switched off.
  const second = (await call('POST', '/api/conversations', { kind: 'compare', settings: { lanes: { a: { model }, b: { model } } } })).json.conversation;
  await run(second, 'What next?');
  assert.match(JSON.stringify(fake.requests.at(-1).body), /earlier-session[^]*ship in May/);
  assert.equal((await call('PATCH', '/api/settings', { duet: { recall: false } })).json.duet.recall, false);
  await run(second, 'And then?');
  assert.doesNotMatch(JSON.stringify(fake.requests.at(-1).body), /earlier-session/);

  // A plain chat has no outcome.
  const chat = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model } })).json.conversation;
  assert.equal((await call('POST', `/api/conversations/${chat.id}/outcome`, {})).status, 400);
});

test('channels: conversations are filed in them, follow their instructions, and can search their files; Make keeps what a model hands over', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { call, login, app } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  const model = { providerId: provider.id, id: 'fake-small' };
  const run = async (conv, text) => {
    await call('POST', `/api/conversations/${conv.id}/send`, { text });
    while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
  };
  const lastSystem = () => JSON.stringify(fake.requests.at(-1).body.messages[0]);
  const lastTools = () => (fake.requests.at(-1).body.tools || []).map((tool) => tool.function.name);

  assert.equal((await call('POST', '/api/channels', { name: '   ' })).status, 400);
  const channel = (await call('POST', '/api/channels', { name: 'garden', group: 'Home', instructions: 'Answer in metric units.' })).json.channel;
  assert.deepEqual([channel.name, channel.group, channel.conversations], ['garden', 'Home', 0]);

  // A picture is refused; a text file is kept as text.
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');
  assert.equal((await call('POST', `/api/channels/${channel.id}/files`, { files: [{ name: 'photo.png', type: 'image/png', data: png }] })).status, 400);
  const notes = 'Tomatoes want full sun.\n\nThe quince tree by the north wall was planted in 2019 and fruits in October.';
  const added = await call('POST', `/api/channels/${channel.id}/files`, { files: [{ name: 'notes.txt', type: 'text/plain', data: Buffer.from(notes).toString('base64') }] });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.equal(added.json.channel.files[0].name, 'notes.txt');

  const inside = (await call('POST', '/api/conversations', { kind: 'chat', channelId: channel.id, settings: { model, web: false } })).json.conversation;
  assert.equal((await call('POST', '/api/conversations', { kind: 'chat', channelId: 'j_nope', settings: { model } })).status, 400);
  await run(inside, 'lookup: quince planted');
  assert.deepEqual(lastTools(), ['list_channel_files', 'search_channel_files', 'read_channel_file', 'make_file']);
  assert.match(lastSystem(), /channel \\"garden\\"/);
  assert.match(lastSystem(), /Answer in metric units/);
  const stored = (await call('GET', `/api/conversations/${inside.id}`)).json.conversation;
  const result = stored.messages.find((m) => m.role === 'tool').results[0];
  assert.match(result.output, /planted in 2019/);
  assert.match(result.output, /file="notes.txt"/);
  assert.equal((await call('GET', '/api/channels')).json.channels[0].conversations, 1);

  // Outside the channel, a chat hears nothing of it.
  const outside = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model, web: false } })).json.conversation;
  await run(outside, 'hello');
  assert.doesNotMatch(lastSystem(), /garden/);
  assert.deepEqual(lastTools(), ['make_file']);

  // A model hands over a file; it is listed, readable and deletable.
  await run(outside, 'make: plan.md | # Plan\\n\\nPlant in May.');
  const items = (await call('GET', '/api/made')).json.items;
  assert.deepEqual(items.map((i) => [i.name, i.ext, i.convId]), [['plan.md', 'md', outside.id]]);
  assert.equal((await call('GET', `/api/made/${items[0].id}`)).json.text, '# Plan\n\nPlant in May.');
  await run(outside, 'make: tool.exe | binary');
  assert.equal((await call('GET', '/api/made')).json.items.length, 1, 'only text files are kept');

  // Moving a conversation in and out, then deleting the channel, keeps the conversation.
  assert.equal((await call('PATCH', `/api/conversations/${outside.id}`, { channelId: channel.id })).status, 200);
  assert.equal((await call('GET', '/api/channels')).json.channels[0].conversations, 2);
  assert.equal((await call('DELETE', `/api/channels/${channel.id}/files/${added.json.channel.files[0].id}`)).json.channel.files.length, 0);
  assert.equal((await call('DELETE', `/api/channels/${channel.id}`)).status, 200);
  assert.equal((await call('GET', `/api/conversations/${inside.id}`)).json.conversation.channelId, undefined);
  assert.equal((await call('DELETE', `/api/made/${items[0].id}`)).status, 200);
  assert.equal((await call('GET', '/api/made')).json.items.length, 0);
});

test('a reply can be followed over a socket: same events, same resume, same door checks', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { app, call, login, base, cookie } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', baseUrl: fake.url })).json.provider;
  t.after(() => forgetModels(provider.id));
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: { providerId: provider.id, id: 'fake-small' }, web: false } })).json.conversation;
  const { runId } = (await call('POST', `/api/conversations/${conv.id}/send`, { text: 'hello there' })).json;
  const url = (after = 0) => `${base.replace('http', 'ws')}/ws/run?id=${runId}&after=${after}`;
  const follow = (after, headers) =>
    new Promise((resolve) => {
      const ws = new WebSocket(url(after), { headers });
      const events = [];
      ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
      ws.on('close', () => resolve({ events }));
      ws.on('unexpected-response', (_req, res) => resolve({ status: res.statusCode }));
      ws.on('error', () => {});
    });
  assert.equal((await follow(0, { origin: base })).status, 401, 'no cookie');
  assert.equal((await follow(0, { cookie: cookie(), origin: 'https://evil.example' })).status, 403, 'foreign origin');

  const { events } = await follow(0, { cookie: cookie(), origin: base });
  assert.deepEqual(events.map((e) => e.id), events.map((_, i) => i + 1), 'numbered with no gaps');
  assert.equal(events[0].type, 'user_message');
  assert.ok(events.filter((e) => e.type === 'delta').length > 1, 'text arrives in pieces');
  assert.equal(events.at(-1).type, 'done');
  while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));

  // Rejoining part-way replays only what came after.
  const tail = await follow(3, { cookie: cookie(), origin: base });
  assert.equal(tail.events[0].id, 4);
  assert.equal(tail.events.at(-1).type, 'done');
  assert.equal((await new Promise((resolve) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws/run?id=r_nope`, { headers: { cookie: cookie(), origin: base } });
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('error', () => {});
  })), 404);
});

test('defaults by type of work: each kind starts with its own model and thinking level, and helpers have theirs', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { app, call, login } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', name: 'Fake', baseUrl: fake.url })).json.provider;
  t.after(() => forgetModels(provider.id));
  const small = { providerId: provider.id, id: 'fake-small' };
  const large = { providerId: provider.id, id: 'fake-large' };

  const saved = await call('PATCH', '/api/settings', { defaults: { chat: { model: large, effort: 'high' }, helper: { model: small }, bogus: { model: small }, cowrite: { effort: 'enormous' } } });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.json.defaults.chat.model.id, saved.json.defaults.chat.effort], ['fake-large', 'high']);
  assert.equal(saved.json.defaults.bogus, undefined, 'unknown kinds of work are dropped');
  assert.equal(saved.json.defaults.cowrite.effort, null, 'unknown levels are dropped');
  // One field can change without touching its neighbour.
  assert.equal((await call('PATCH', '/api/settings', { defaults: { chat: { effort: 'max' } } })).json.defaults.chat.model.id, 'fake-large');
  assert.equal((await call('GET', '/api/models')).json.defaults.chat.effort, 'max');

  // A chat started without saying which model gets the chat default; one that says keeps its own.
  const plain = (await call('POST', '/api/conversations', { kind: 'chat', settings: {} })).json.conversation;
  assert.deepEqual([plain.settings.model.id, plain.settings.effort], ['fake-large', 'max']);
  const chosen = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: small, effort: null } })).json.conversation;
  assert.deepEqual([chosen.settings.model.id, chosen.settings.effort], ['fake-small', null]);

  // The helper model writes the record of a Duet session.
  const duet = (await call('POST', '/api/conversations', { kind: 'compare', settings: { lanes: { a: { model: large }, b: { model: large } } } })).json.conversation;
  await call('POST', `/api/conversations/${duet.id}/send`, { text: 'hello' });
  while (app.runs.activeFor(duet.id)) await new Promise((r) => setTimeout(r, 10));
  assert.equal((await call('POST', `/api/conversations/${duet.id}/outcome`, {})).status, 200);
  assert.equal(fake.requests.at(-1).body.model, 'fake-small');

  // Removing the connection clears choices that pointed at it.
  await call('DELETE', `/api/providers/${provider.id}`);
  assert.equal((await call('GET', '/api/settings')).json.defaults?.chat.model ?? (await call('GET', '/api/me')).json.settings.defaults.chat.model, null);
});

test('a made web page is served for preview sealed in a sandbox with no network; other files are not served raw', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const { app, call, login } = await start(t);
  await login();
  const provider = (await call('POST', '/api/providers', { preset: 'custom', type: 'chat', baseUrl: fake.url })).json.provider;
  t.after(() => forgetModels(provider.id));
  const conv = (await call('POST', '/api/conversations', { kind: 'chat', settings: { model: { providerId: provider.id, id: 'fake-small' }, web: false } })).json.conversation;
  const run = async (text) => {
    await call('POST', `/api/conversations/${conv.id}/send`, { text });
    while (app.runs.activeFor(conv.id)) await new Promise((r) => setTimeout(r, 10));
  };
  await run('make: page.html | <h1>Hi</h1><script>document.title=1</script>');
  await run('make: notes.md | # Notes');
  const items = (await call('GET', '/api/made')).json.items;
  const page = items.find((i) => i.ext === 'html');
  assert.match(page.preview, /<h1>Hi/);
  const raw = await call('GET', `/api/made/${page.id}/raw`);
  assert.equal(raw.status, 200);
  assert.match(raw.headers.get('content-type'), /text\/html/);
  const csp = raw.headers.get('content-security-policy');
  assert.match(csp, /sandbox allow-scripts;/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'self'/);
  assert.equal(raw.headers.get('x-frame-options'), null);
  assert.equal((await call('GET', `/api/made/${items.find((i) => i.ext === 'md').id}/raw`)).status, 400);
});
