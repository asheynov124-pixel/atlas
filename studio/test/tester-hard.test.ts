import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { call, make, skip, tested } from './tester-kit.ts';

/** Apps that would once have crashed the tester, hung it, or got out of its box. */
const { phoneTestHere } = await import('../src/server/tester/engine.ts');
const { MOST, pretendBackend } = await import('../src/server/tester/browser.ts');
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
const latest = async (pid: string) => (await call('GET', `/tests/app/${pid}`)).body.tests[0];
const texts = (t: any) => t.report.problems.map((p: any) => p.text);

test('links and buttons that open a new tab', { skip }, async () => {
  const t = await tested(make('Tabs', '<h1>Hi</h1><a href="https://example.com" target="_blank">Docs</a><a href="https://example.com/2" target="_blank" rel="noopener">More</a><a href="/help" target="_blank">Help</a><button id="b">Open</button>', "document.getElementById('b')!.onclick = () => { window.open('https://example.com/3'); };"));
  assert.equal(t.status, 'done', t.message);
  assert.equal(t.report.pressed, 4);
  assert.deepEqual(texts(t), ['Pressing “Help” goes to a page that doesn’t exist (/help).']);
});

test('an app that locks up while a box is being filled in is named, and doesn’t hold up the next test', { skip }, async () => {
  const t = await tested(make('Typing', '<h1>Hi</h1><input id="a" placeholder="Name"><input placeholder="Town"><button>Go</button>', "document.getElementById('a')!.oninput = () => { for (;;) {} };"));
  assert.deepEqual(texts(t), ['The app freezes after filling in Name.']);
});

test('Stop works while waiting in line and while the browser starts, and never reads as an all-clear', { skip }, async () => {
  const slow = make('Slow', '<h1>Hi</h1>' + Array.from({ length: 30 }, (_, i) => `<button>B${i}</button>`).join(''), '');
  await call('POST', `/tests/app/${slow}`);
  const stop = new AbortController();
  const at = Date.now();
  const queued = phoneTestHere(slow, 1, stop.signal);
  setTimeout(() => stop.abort(), 300);
  await assert.rejects(queued);
  assert.ok(Date.now() - at < 1500, `took ${Date.now() - at} ms`);
  await call('POST', `/tests/${(await latest(slow)).id}/stop`);
  await nap(100);
  assert.equal((await latest(slow)).status, 'stopped');

  const other = make('Quick', '<h1>Hi</h1><button>Go</button>', '');
  await call('POST', `/tests/app/${other}`);
  await nap(50);
  await call('POST', `/tests/${(await latest(other)).id}/stop`);
  await nap(200);
  const t = await latest(other);
  assert.deepEqual([t.status, t.message], ['stopped', 'You stopped this test.']);
  // And the line has moved on.
  assert.equal((await phoneTestHere(other, 1, new AbortController().signal))!.pressed, 1);
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('atlas-browser-')), []);
});

test('an app that an AI starts changing while its test waits is not tested half-made', { skip }, async () => {
  const { safeBuilds } = await import('../src/server/builder/agent.ts');
  const first = make('First', '<h1>Hi</h1><button>Go</button>', ''), second = make('Second', '<h1>Hi</h1><button>Go</button>', '');
  await call('POST', `/tests/app/${first}`);
  await call('POST', `/tests/app/${second}`);
  safeBuilds.add(second);
  while ((await latest(second)).status === 'working') await nap(200);
  safeBuilds.delete(second);
  const t = await latest(second);
  assert.equal(t.status, 'failed');
  assert.match(t.message, /An AI started changing this app/);
});

test('nothing gets out by way of video calling either, and the app still thinks it is online', { skip }, async () => {
  const hits: string[] = [];
  const own = Object.values(os.networkInterfaces()).flat().find((a) => a!.family === 'IPv4' && !a!.internal)?.address;
  const udp = dgram.createSocket('udp4').on('message', (m) => hits.push(m.toString('hex').slice(0, 8)));
  await new Promise<void>((r) => udp.bind(0, '0.0.0.0', () => r()));
  const port = udp.address().port;
  const urls = ['127.0.0.1', own].filter(Boolean).map((h) => `stun:${h}:${port}`);
  const t = await tested(make('Calls', '<h1>Hi</h1><button id="b">Call</button>', `document.getElementById('b')!.onclick = async () => { if (!navigator.onLine) throw new Error('offline'); const p = new RTCPeerConnection({ iceServers: [{ urls: ${JSON.stringify(urls)} }] }); p.createDataChannel('x'); await p.setLocalDescription(await p.createOffer()); await new Promise((r) => setTimeout(r, 1200)); document.body.append('done'); };`));
  udp.close();
  assert.deepEqual(texts(t), []);
  assert.deepEqual(hits, []);
});

test('a greedy app is cut off: big files a few at a time, and pretend storage that fills up', { skip }, async (c) => {
  let now = 0;
  let most = 0;
  let served = 0;
  const srv = http.createServer((_q, r) => {
    most = Math.max(most, ++now);
    r.setHeader('content-type', 'application/octet-stream');
    setTimeout(() => (r.end(Buffer.alloc(11_000_000)), served++, now--), 60);
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const SELF = (srv.address() as any).port;
  const saved = { ...process.env };
  for (const k of ['NODE_USE_ENV_PROXY', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];
  process.env.ATLAS_ALLOW_PRIVATE_FETCH = '1';
  c.after(() => (srv.close(), Object.assign(process.env, saved), delete process.env.ATLAS_ALLOW_PRIVATE_FETCH));
  const t = await tested(make('Greedy', '<h1>Hi</h1><button id="b">Load</button>', `document.getElementById('b')!.onclick = async () => { const r = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => fetch('http://127.0.0.1:${SELF}/' + i).then((x) => x.arrayBuffer()))); document.body.append(String(r.filter((x) => x.status === 'fulfilled').length)); };`));
  assert.equal(t.status, 'done', t.message);
  assert.ok(most <= MOST.atOnce, `${most} at once`);
  assert.ok(served <= 10, `${served} served`);
  const b = pretendBackend();
  const put = () => b('PUT', ['kv', 'x'], new URLSearchParams(), { value: 1 }, 3_000_000).status;
  assert.deepEqual([put(), put()], [200, 413]);
});

test('a library whose name leads back here is refused, even if the answer changes after the check', { skip }, async (c) => {
  const hits: string[] = [];
  const srv = net.createServer((c2) => (hits.push('reached'), c2.destroy()));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const saved = { ...process.env };
  for (const k of ['NODE_USE_ENV_PROXY', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];
  // The check is told a public address, and the connection is told this machine's.
  const p = c.mock.method(dns.promises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  const l = c.mock.method(dns, 'lookup', (_h: string, _o: any, cb: any) => cb(null, [{ address: '127.0.0.1', family: 4 }]));
  c.after(() => (srv.close(), Object.assign(process.env, saved)));
  const t = await tested(make('Rebind', '<h1>Hi</h1><button id="b">Look</button>', `document.getElementById('b')!.onclick = async () => { document.body.append(await fetch('https://changes.test:${(srv.address() as any).port}/x').then((r) => r.text(), () => 'blocked')); };`));
  assert.equal(t.status, 'done');
  assert.ok(p.mock.callCount() > 0 && l.mock.callCount() > 0);
  assert.deepEqual(hits, []);
});
