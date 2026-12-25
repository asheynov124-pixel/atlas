import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { forgetModels, friendlyError, generateVideo, listModels, streamModel } from '../server/providers.js';
import { callAgent } from '../server/research.js';
import { collect, startFakeAnthropic, startFakeChat, tempDir, waitFor } from './helpers.js';

async function serve(t, handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ method: req.method, url: req.url, headers: req.headers, raw: Buffer.concat(chunks).toString('utf8') });
    await handler(req, res, requests);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  }));
  return { url: `http://127.0.0.1:${server.address().port}`, requests };
}

const json = (res, status, value) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
};
const user = (content) => ({ role: 'user', content });

// ---------------------------------------------------------------- whose key goes where

// Puts a sign-in on this "computer", in the environment and in a saved profile.
// The SDK may try to renew it, so nothing but loopback is reachable meanwhile.
function signIn(t, env) {
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => (new URL(url).hostname === '127.0.0.1' ? real(url, init) : Promise.reject(new TypeError('tests stay offline')));
  t.after(() => {
    globalThis.fetch = real;
  });
  const home = tempDir();
  const config = path.join(home, 'anthropic');
  fs.mkdirSync(path.join(config, 'configs'), { recursive: true });
  fs.mkdirSync(path.join(config, 'credentials'), { recursive: true });
  fs.writeFileSync(path.join(config, 'configs', 'default.json'), JSON.stringify({ version: '1.0', base_url: 'http://127.0.0.1:9', authentication: { type: 'user_oauth', client_id: 'owner-client' } }));
  fs.writeFileSync(path.join(config, 'credentials', 'default.json'), JSON.stringify({ version: '1.0', type: 'oauth_token', access_token: 'owner-access', refresh_token: 'owner-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600 }), { mode: 0o600 });
  const values = { HOME: home, ANTHROPIC_CONFIG_DIR: config, ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined, ...env };
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  const put = (all) => {
    for (const [key, value] of Object.entries(all)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  put(values);
  t.after(() => {
    put(before);
    fs.rmSync(home, { recursive: true, force: true });
  });
}

for (const [name, env] of [
  ['saved sign-in', {}],
  ['key in the environment', { ANTHROPIC_API_KEY: 'owner-key' }],
  ['token in the environment', { ANTHROPIC_AUTH_TOKEN: 'owner-token' }],
]) {
  test(`a Claude-style connection to another address never gets this computer's ${name}`, async (t) => {
    signIn(t, env);
    const other = await serve(t, (req, res) => json(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'who are you' } }));
    const provider = { id: `p_other_${Object.keys(env)[0] || 'saved'}`, name: 'Other', preset: 'custom', type: 'anthropic', baseUrl: other.url, apiKey: '' };
    t.after(() => forgetModels(provider.id));
    await listModels(provider, { refresh: true });
    await assert.rejects(collect(streamModel({ provider, model: 'claude-opus-5-5', messages: [user('hi')] })), (err) => /its own key/.test(friendlyError(err)));
    assert.ok(other.requests.length >= 2);
    assert.equal(/owner-/.test(JSON.stringify(other.requests)), false);
  });
}

test('Anthropic itself still gets the sign-in, and a pasted key goes to its own address', async (t) => {
  signIn(t, { ANTHROPIC_API_KEY: 'owner-key' });
  const fake = await startFakeAnthropic();
  t.after(fake.close);
  const pasted = { id: 'p_pasted', name: 'Pasted', type: 'anthropic', baseUrl: fake.url, apiKey: 'pasted-key' };
  await collect(streamModel({ provider: pasted, model: 'claude-test-1', messages: [user('hi')] }));
  assert.match(JSON.stringify(fake.requests.at(-1).headers), /pasted-key/);
  assert.equal(/owner-/.test(JSON.stringify(fake.requests.at(-1).headers)), false);
  // The official address is never called here: the fetch is caught first.
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), headers: JSON.stringify([...new Headers(init.headers)]) });
    return new Response(JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = real;
    forgetModels('p_typed');
  });
  await listModels({ id: 'p_typed', name: 'Claude', type: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: '' }, { refresh: true });
  await listModels({ id: 'p_typed', name: 'Claude', type: 'anthropic', baseUrl: 'https://api.anthropic.com.example', apiKey: '' }, { refresh: true });
  assert.match(seen[0].url, /^https:\/\/api\.anthropic\.com\//);
  assert.match(seen[0].headers, /owner-key/);
  assert.equal(/owner-/.test(seen[1].headers), false);
});

// ---------------------------------------------------------------- a stream that just ends

test('a stream that ends without its closing signal is an error, and its actions are not offered', async (t) => {
  let reply;
  const fake = await serve(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const item of reply) res.write(`${item.type ? `event: ${item.type}\n` : ''}data: ${typeof item === 'string' ? item : JSON.stringify(item)}\n\n`);
    res.end();
  });
  const ask = (type) => {
    const got = [];
    const stream = streamModel({ provider: { id: `p_cut_${type}`, name: 'Cut', type, baseUrl: fake.url, apiKey: 'k' }, model: 'm', messages: [user('hi')] });
    const result = (async () => {
      for await (const ev of stream) got.push(ev);
      return got.find((ev) => ev.type === 'done').message;
    })();
    return { got, result };
  };
  const chat = (delta, finish_reason = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
  const call = chat({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'run_terminal_command', arguments: '{"command":"rm notes.txt"}' } }] });

  reply = [chat({ content: 'Half a sen' }), call];
  const cutChat = ask('chat');
  await assert.rejects(cutChat.result, /connection closed before the reply was finished/);
  assert.ok(cutChat.got.some((ev) => ev.text === 'Half a sen'));
  assert.equal(cutChat.got.some((ev) => ev.type === 'done'), false);

  reply = [{ type: 'response.output_text.delta', delta: 'Half a sen' }];
  await assert.rejects(ask('responses').result, /connection closed before the reply was finished/);

  // A server may leave out one of the two signals.
  reply = [chat({ content: 'All of it.' }, 'stop')];
  assert.equal((await ask('chat').result).text, 'All of it.');
  reply = [chat({ content: 'All of it.' }), '[DONE]'];
  assert.equal((await ask('chat').result).text, 'All of it.');
  reply = [{ type: 'response.output_text.delta', delta: 'All of it.' }, '[DONE]'];
  assert.equal((await ask('responses').result).text, 'All of it.');

  reply = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'm', content: [], usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half' } },
  ];
  await assert.rejects(ask('anthropic').result, (err) => /connection closed before the reply was finished/i.test(friendlyError(err)));
});

// ---------------------------------------------------------------- Claude's saved search and code results

async function threadWithRaw(t, { reject, other } = {}) {
  const dir = tempDir();
  const claude = await startFakeAnthropic({ reject });
  const chat = await startFakeChat({ reject: other });
  const app = createApp({ dataDir: dir });
  const row = (id, type, baseUrl) => ({ id, name: id, preset: 'custom', type, baseUrl, apiKey: 'k', extraModels: [] });
  app.store.config.providers.push(row('p_rawclaude0', 'anthropic', claude.url), row('p_rawother00', 'chat', chat.url));
  t.after(async () => {
    forgetModels('p_rawclaude0');
    forgetModels('p_rawother00');
    await app.close();
    await claude.close();
    await chat.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const conv = app.engine.createConversation('chat', { model: { providerId: 'p_rawclaude0', id: 'claude-test-1' } });
  const raw = { kind: 'anthropic', blocks: [{ type: 'text', text: 'Earlier.' }], container: null };
  conv.messages.push({ id: 'm_1', role: 'user', content: 'first', at: 1 }, { id: 'm_2', role: 'assistant', content: 'Earlier.', raw, at: 2 });
  const send = async (model) => {
    const run = await app.engine.send(conv, { text: 'second', ...(model ? { model } : {}) });
    await waitFor(() => run.done);
  };
  return { app, conv, claude, chat, send, kept: () => Boolean(conv.messages[1].raw) };
}

test('Claude keeps its own earlier results when a request is rejected and the retry fails too', async (t) => {
  const { conv, claude, send, kept } = await threadWithRaw(t, { reject: () => ({ status: 400, message: 'something is wrong' }) });
  await send();
  assert.equal(conv.messages.at(-1).stop, 'error');
  assert.equal(claude.requests.filter((r) => r.method === 'POST').length, 2);
  assert.equal(kept(), true);
});

test('running out of credit is not retried and changes nothing in the thread', async (t) => {
  let n = 0;
  const { claude, conv, send, kept } = await threadWithRaw(t, { reject: () => (n++ ? null : { status: 400, message: 'Your credit balance is too low to access the Anthropic API.' }) });
  await send();
  assert.equal(conv.messages.at(-1).stop, 'error');
  assert.equal(claude.requests.filter((r) => r.method === 'POST').length, 1);
  assert.equal(kept(), true);
});

test('a plainer retry that works drops only what that service would not take', async (t) => {
  let n = 0;
  const own = await threadWithRaw(t, { reject: () => (n++ ? null : { status: 400, message: 'bad block' }) });
  await own.send();
  assert.equal(own.kept(), false);

  let m = 0;
  const mixed = await threadWithRaw(t, { other: () => (m++ ? null : { status: 400, message: 'unknown field' }) });
  mixed.conv.settings.model = { providerId: 'p_rawother00', id: 'fake-small' };
  await mixed.send();
  assert.equal(mixed.chat.requests.filter((r) => r.method === 'POST').length, 2);
  assert.equal(mixed.conv.messages.at(-1).stop, 'end');
  assert.equal(mixed.kept(), true);
});

// ---------------------------------------------------------------- jobs that go on without us

const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]);

test('a silent clip survives lost connections and busy answers while it is made and fetched', async (t) => {
  const faults = [
    (res) => res.destroy(),
    (res) => json(res, 503, { error: 'busy' }),
    (res) => json(res, 429, { error: 'slow down' }),
    (res) => {
      res.writeHead(200, { 'content-length': 500 });
      res.write('{');
      setTimeout(() => res.destroy(), 10);
    },
  ];
  let downloads = 0;
  const fake = await serve(t, (req, res) => {
    if (req.url === '/models') return json(res, 200, { data: [] });
    if (req.method === 'POST') return json(res, 200, { request_id: 'req_9' });
    if (req.url === '/videos/req_9') {
      const fault = faults.shift();
      return fault ? fault(res) : json(res, 200, { status: 'done', video: { url: `http://${req.headers.host}/clip.mp4` } });
    }
    return ++downloads === 1 ? res.destroy() : res.end(MP4);
  });
  const provider = { id: 'p_clip', preset: 'xai', baseUrl: fake.url, apiKey: 'k' };
  t.after(() => forgetModels('p_clip'));
  const clip = await generateVideo({ provider, prompt: 'waves', pollMs: 1 });
  assert.equal(clip.mime, 'video/mp4');
  assert.equal(downloads, 2);
  assert.equal(fake.requests.filter((r) => r.method === 'POST').length, 1);
});

test('a clip with sound survives a lost connection while it is made', async (t) => {
  let polls = 0;
  const fake = await serve(t, (req, res) => {
    if (req.url.endsWith('/models')) return json(res, 200, { data: [] });
    if (req.method === 'POST') return json(res, 200, { id: 'v1_9', status: 'in_progress' });
    if (++polls === 1) return res.destroy();
    return json(res, 200, { id: 'v1_9', status: 'completed', steps: [{ content: [{ type: 'video', data: MP4.toString('base64') }] }] });
  });
  t.after(() => forgetModels('p_omni'));
  const clip = await generateVideo({ provider: { id: 'p_omni', preset: 'gemini', baseUrl: fake.url, apiKey: 'k' }, prompt: 'waves', audio: true, pollMs: 1 });
  assert.equal(clip.mime, 'video/mp4');
  assert.equal(polls, 2);
});

test('a clip that cannot be collected names its request, and a real refusal is not asked again', async (t) => {
  let polls = 0;
  const fake = await serve(t, (req, res) => {
    if (req.url === '/models') return json(res, 200, { data: [] });
    if (req.method === 'POST') return json(res, 200, { request_id: 'req_9' });
    polls += 1;
    return json(res, 403, { error: { message: 'no access' } });
  });
  t.after(() => forgetModels('p_clip3'));
  await assert.rejects(generateVideo({ provider: { id: 'p_clip3', preset: 'xai', baseUrl: fake.url, apiKey: 'k' }, prompt: 'waves', pollMs: 1 }), /no access.*req_9/);
  assert.equal(polls, 1);
});

test('a paid search survives a lost connection while it runs', async (t) => {
  let polls = 0;
  const fake = await serve(t, (req, res) => {
    if (req.method === 'POST') return json(res, 200, { id: 'resp_1', status: 'queued' });
    polls += 1;
    if (polls === 1) return res.destroy();
    if (polls === 2) return json(res, 502, { error: 'busy' });
    return json(res, 200, { id: 'resp_1', status: 'completed', output: [] });
  });
  const answer = await callAgent({ apiKey: 'k', baseUrl: fake.url, question: 'When?', effort: 'high', sleep: async () => {} });
  assert.equal(answer.status, 'completed');
  assert.equal(fake.requests.filter((r) => r.method === 'POST').length, 1);
});
