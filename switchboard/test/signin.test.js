// Who gets in, who is kept out, and what stays open after a sign-out.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import WebSocket from 'ws';
import { createApp } from '../server/index.js';
import { tempDir, waitFor } from './helpers.js';

const ENV = 'SWITCHBOARD_PASSWORD';

async function boot(t, { dir = tempDir(), password } = {}) {
  const before = process.env[ENV];
  if (password) process.env[ENV] = password;
  else delete process.env[ENV];
  let app;
  try {
    app = createApp({ dataDir: dir });
  } finally {
    if (before === undefined) delete process.env[ENV];
    else process.env[ENV] = before;
  }
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  let open = true;
  const stop = async () => {
    if (open) await app.close();
    open = false;
  };
  t.after(async () => {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, dir, port, base: `http://127.0.0.1:${port}`, stop, secret: password || app.auth.firstRunPassword };
}

async function request(base, method, url, { body, cookie, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get('set-cookie');
  return { status: res.status, json: await res.json().catch(() => null), cookie: set ? set.split(';')[0] : '' };
}

const signIn = (at, password = at.secret, headers) => request(at.base, 'POST', '/api/login', { body: { password }, headers });

// Waits until this many more requests have reached the server.
function countRequests(at) {
  let seen = 0;
  at.app.server.on('request', () => (seen += 1));
  return (n) => waitFor(() => seen >= n);
}

// Sends the headers of a request now and its body when asked to.
function heldRequest(port, url, body, cookie = '') {
  const text = JSON.stringify(body);
  const socket = net.connect(port, '127.0.0.1');
  let seen = '';
  socket.on('data', (d) => (seen += d));
  socket.on('error', () => {});
  socket.write(`POST ${url} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: ${text.length}\r\n${cookie ? `Cookie: ${cookie}\r\n` : ''}Connection: close\r\n\r\n`);
  return async () => {
    socket.write(text);
    await waitFor(() => /^HTTP\/1\.1 \d+/.test(seen));
    socket.destroy();
    return Number(/^HTTP\/1\.1 (\d+)/.exec(seen)[1]);
  };
}

test('a request for something that is not an address is refused and the server stays up', async (t) => {
  const { port, base } = await boot(t);
  for (const target of ['//', 'http://', '//a:b']) {
    for (const upgrade of ['Connection: Upgrade\r\nUpgrade: websocket\r\n', 'Connection: close\r\n']) {
      const answer = await new Promise((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1');
        let seen = '';
        socket.on('data', (d) => (seen += d));
        socket.on('close', () => resolve(seen));
        socket.on('error', reject);
        socket.setTimeout(3000, () => socket.destroy());
        socket.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\n${upgrade}\r\n`);
      });
      assert.match(answer, /^HTTP\/1\.1 400 /, `${target} ${upgrade}`);
    }
  }
  assert.equal((await request(base, 'GET', '/api/health')).status, 200);
});

test('a guess that was opened before the lockout is still held to it', async (t) => {
  const at = await boot(t);
  const arrived = countRequests(at);
  const wrong = heldRequest(at.port, '/api/login', { password: 'held-guess' });
  const right = heldRequest(at.port, '/api/login', { password: at.secret });
  await arrived(2);
  for (let i = 0; i < 5; i++) assert.equal((await signIn(at, `guess-${i}`)).status, 401);
  assert.equal(await wrong(), 429);
  assert.equal(await right(), 429, 'the correct password waits for the lock too');
});

test('a lock on the public address does not lock the private way in', async (t) => {
  const at = await boot(t);
  const visitor = (n) => ({ 'cf-connecting-ip': `203.0.113.${n}` });
  for (let i = 0; i < 5; i++) assert.equal((await signIn(at, `guess-${i}`, visitor(i))).status, 401);
  assert.equal((await signIn(at, at.secret, visitor(99))).status, 429, 'the public lock covers every address');
  assert.equal((await signIn(at)).status, 200, 'on this computer');
  assert.equal((await signIn(at, at.secret, { 'x-forwarded-for': '100.101.102.103' })).status, 200, 'over the private network');
  assert.equal((await signIn(at, at.secret, visitor(98))).status, 429, 'a private sign-in does not open the public door');
});

test('a lock on the private way in holds for every private address', async (t) => {
  const at = await boot(t);
  for (let i = 0; i < 5; i++) await signIn(at, `guess-${i}`, { 'x-forwarded-for': `100.64.0.${i}` });
  assert.equal((await signIn(at)).status, 429);
});

test('a password changed from outside signs every browser out', async (t) => {
  const dir = tempDir();
  const status = async (at, cookie) => (await request(at.base, 'GET', '/api/settings', { cookie })).status;

  const first = await boot(t, { dir, password: 'the first long password' });
  const { cookie } = await signIn(first);
  await first.stop();
  assert.doesNotMatch(fs.readFileSync(`${dir}/config.json`, 'utf8'), /the first long password/);

  const same = await boot(t, { dir, password: 'the first long password' });
  assert.equal(await status(same, cookie), 200, 'an ordinary restart keeps the session');
  await same.stop();

  const second = await boot(t, { dir, password: 'the second long password' });
  assert.equal(await status(second, cookie), 401);
  const next = (await signIn(second)).cookie;
  await second.stop();

  const saved = await boot(t, { dir });
  assert.equal(await status(saved, next), 401, 'the setting was removed');
  const own = (await signIn(saved)).cookie;
  await saved.stop();

  const restarted = await boot(t, { dir });
  assert.equal(await status(restarted, own), 200, 'a saved password keeps its sessions');
  await restarted.stop();

  const third = await boot(t, { dir, password: 'the third long password' });
  assert.equal(await status(third, own), 401, 'the setting was added');
  await third.stop();
});

async function openTerminal(at, cookie) {
  const { id } = (await request(at.base, 'POST', '/api/terminals', { body: {}, cookie })).json.session;
  const connect = async (as) => {
    const ws = new WebSocket(`ws://127.0.0.1:${at.port}/ws/term?id=${id}`, { headers: { cookie: as, origin: at.base } });
    let text = '';
    ws.on('message', (raw) => (text += JSON.parse(raw.toString()).d || ''));
    ws.on('error', () => {});
    await new Promise((resolve) => ws.once('open', resolve));
    return { ws, text: () => text, type: (line) => ws.send(JSON.stringify({ t: 'i', d: `${line}\r` })) };
  };
  return { id, connect };
}

for (const [name, act] of [
  ['changing the password', (at, cookie) => request(at.base, 'POST', '/api/password', { body: { current: at.secret, next: 'a-long-new-password' }, cookie })],
  ['signing out everywhere', (at, cookie) => request(at.base, 'POST', '/api/logout-all', { body: {}, cookie })],
]) {
  test(`${name} closes the terminals and replies other browsers have open`, async (t) => {
    const at = await boot(t);
    await at.app.store.updateSettings({ terminal: { cwd: at.dir, shell: '/bin/sh' } });
    const mine = (await signIn(at)).cookie;
    const other = (await signIn(at)).cookie;
    const terminal = await openTerminal(at, mine);
    const theirs = await terminal.connect(other);
    theirs.type('echo "before=$((40+2))"');
    await waitFor(() => theirs.text().includes('before=42'), { timeout: 10_000 });

    const run = at.app.runs.start('c_someconversation');
    run.emit('delta', { text: 'written before it' });
    t.after(() => at.app.runs.finish(run));
    const stream = await fetch(`${at.base}/api/runs/${run.id}/events`, { headers: { cookie: other } });
    assert.equal(stream.status, 200);
    let ended = false;
    let read = '';
    (async () => {
      for await (const chunk of stream.body) read += Buffer.from(chunk).toString();
      ended = true;
    })().catch(() => (ended = true));

    const arrived = countRequests(at);
    const late = heldRequest(at.port, '/api/terminals', {}, other);
    await arrived(1);

    const done = await act(at, mine);
    assert.equal(done.status, 200);
    if (theirs.ws.readyState === 1) theirs.type(`touch ${at.dir}/after`);
    await waitFor(() => theirs.ws.readyState === 3 && ended);
    run.emit('delta', { text: 'written after the sign-out' });
    assert.equal(await late(), 401, 'a request that was still arriving is refused');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(fs.existsSync(`${at.dir}/after`), false, 'nothing typed after the sign-out runs');
    assert.match(read, /written before/);
    assert.doesNotMatch(read, /written after/);

    // The shell belongs to the owner and is still there to come back to.
    assert.equal(at.app.terminal.list()[0].exited, false);
    assert.equal(at.app.runs.activeFor('c_someconversation'), run);
    if (name === 'changing the password') {
      const back = await terminal.connect(done.cookie);
      await waitFor(() => back.text().includes('before=42'));
      back.ws.close();
    }
  });
}

test('signing out of one browser leaves the others connected', async (t) => {
  const at = await boot(t);
  await at.app.store.updateSettings({ terminal: { cwd: at.dir, shell: '/bin/sh' } });
  const mine = (await signIn(at)).cookie;
  const other = (await signIn(at)).cookie;
  const terminal = await openTerminal(at, mine);
  const here = await terminal.connect(mine);
  const there = await terminal.connect(other);
  assert.equal((await request(at.base, 'POST', '/api/logout', { body: {}, cookie: other })).status, 200);
  await waitFor(() => there.ws.readyState === 3);
  here.type('echo "still=$((40+3))"');
  await waitFor(() => here.text().includes('still=43'), { timeout: 10_000 });
  here.ws.close();
});

test('a terminal stops listening when its session reaches the age limit', async (t) => {
  const at = await boot(t);
  await at.app.store.updateSettings({ terminal: { cwd: at.dir, shell: '/bin/sh' } });
  const { cookie } = await signIn(at);
  const { ws, type } = await (await openTerminal(at, cookie)).connect(cookie);
  for (const session of Object.values(at.app.store.config.sessions)) session.createdAt -= 31 * 86_400_000;
  type(`touch ${at.dir}/after`);
  await waitFor(() => ws.readyState === 3);
  assert.equal(fs.existsSync(`${at.dir}/after`), false);
});
