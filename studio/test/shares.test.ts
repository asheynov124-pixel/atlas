import { test, before, after, mock as clock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-shares-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'on';
process.env.ATLAS_PASSCODE = 'a long passcode';
const { ensureDirs } = await import('../src/server/config.ts');
ensureDirs();
const { get, run } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { runtimeToken } = await import('../src/server/auth.ts');
const { createProject, deleteProject, projectDir, updateProject } = await import('../src/server/builder/projects.ts');
const { newPasscode, AI_PER_DAY, GUEST_BYTES } = await import('../src/server/builder/shares.ts');

const DAY = 864e5;
let owner = '';
before(async () => {
  updateSettings({ models: { build: 'mock:mock-1', plan: 'mock:mock-1', fast: 'mock:mock-1', default: 'mock:mock-1' } as any });
  const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode: 'a long passcode' }) });
  owner = r.headers.get('set-cookie')!.split(';')[0];
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const mine = (method: string, url: string, body?: unknown) => app.request(url, { method, headers: { cookie: owner, 'x-atlas': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const share = async (pid: string, more: object = {}) => {
  const r = await mine('POST', `/api/projects/${pid}/shares`, { name: 'Mum', passcode: 'maple-otter-42', endsAt: Date.now() + 7 * DAY, ...more });
  assert.equal(r.status, 200, await r.clone().text());
  return r.json() as any;
};
const knock = (p: string, passcode: string, headers: Record<string, string> = {}) => app.request(p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ passcode }) });
/** Unlocks a link as a guest would, and opens the app. */
const enter = async (s: any) => {
  const r = await knock(s.path, s.passcode);
  assert.equal(r.status, 303);
  const cookie = r.headers.get('set-cookie')!.split(';')[0], at = r.headers.get('location')!;
  const page = await app.request(at, { headers: { cookie } });
  const html = await page.text();
  const boot = JSON.parse(html.match(/window\.__ATLAS__ = (\{.*?\});/)![1]);
  return { cookie, at, page, html, token: boot.token as string, set: r.headers.get('set-cookie')! };
};
const asApp = (pid: string, token: string, method: string, url: string, body?: unknown) => app.request(`/api/app-runtime/${pid}${url}`, { method, headers: { 'x-atlas-app-token': token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

test('the link asks for the passcode, and shows nothing of the app before it', async () => {
  const p = createProject('Dinner Planner');
  const s = await share(p.id);
  const door = await app.request(s.path);
  const html = await door.text();
  assert.equal(door.status, 200);
  assert.match(html, /Dinner Planner/);
  assert.doesNotMatch(html, /__ATLAS__|<script/);
  assert.match(door.headers.get('content-security-policy')!, /default-src 'none'.*frame-ancestors 'none'/);
  assert.equal(door.headers.get('referrer-policy'), 'no-referrer');
  assert.match(door.headers.get('x-robots-tag')!, /noindex/);

  const no = await knock(s.path, 'maple-otter-43');
  assert.equal(no.status, 401);
  assert.equal(no.headers.get('set-cookie'), null);
  assert.match(await no.text(), /isn’t the passcode/);

  const g = await enter(s);
  assert.match(g.page.headers.get('content-security-policy')!, /^sandbox /);
  assert.match(g.set, /HttpOnly/);
  assert.match(g.set, new RegExp(`Path=${s.path}`));
  assert.ok(!g.html.includes(runtimeToken(p.id)), 'never the project’s own token');
  assert.ok(!g.html.includes('maple-otter-42'));
  assert.equal((await (await mine('GET', `/api/projects/${p.id}/shares`)).json()).shares[0].opens, 1);
  // Phones like to add capitals and spaces.
  assert.equal((await knock(s.path, ' Maple-Otter-42 ')).status, 303);
});

test('an address copied from the browser still asks the next person, but its pictures load', async () => {
  const p = createProject('Pictures');
  fs.mkdirSync(path.join(projectDir(p.id), 'public'), { recursive: true });
  fs.writeFileSync(path.join(projectDir(p.id), 'public/logo.svg'), '<svg/>');
  const s = await share(p.id);
  const g = await enter(s);
  const copied = await app.request(g.at);
  assert.equal(copied.status, 302);
  assert.equal(copied.headers.get('location'), s.path);
  assert.equal((await app.request(`${g.at}logo.svg`)).status, 200);
  assert.equal((await app.request(`${s.path}wrong-key/logo.svg`)).status, 404);
  assert.equal((await app.request(`${g.at}src/App.tsx`)).status, 404);
  // The right cookie with a made-up key gets nowhere either.
  assert.equal((await app.request(`${s.path}wrong-key/`, { headers: { cookie: g.cookie } })).status, 302);
});

test('one guest’s cookie and pass open nothing else', async () => {
  const p = createProject('One'), q = createProject('Two');
  const a = await share(p.id), b = await share(p.id, { name: 'Dad', passcode: 'cedar-comet-11' }), other = await share(q.id);
  const g = await enter(a);
  for (const s of [b, other]) assert.equal((await app.request(s.path, { headers: { cookie: g.cookie } })).status, 200, 'still the door');
  assert.equal((await asApp(q.id, g.token, 'GET', '/db/items')).status, 401);
  assert.equal((await asApp(p.id, g.token.replace(a.id, b.id), 'GET', '/db/items')).status, 401);
  assert.equal((await app.request('/api/projects', { headers: { cookie: g.cookie } })).status, 401);
  assert.equal((await app.request(`/preview/${p.id}/`, { headers: { cookie: g.cookie } })).status, 401);
  assert.equal((await app.request(`/api/projects/${p.id}/shares`)).status, 401);
  // The door, files and app passes are different things.
  const door = g.cookie.split('=')[1], key = g.at.split('/')[3];
  for (const x of [door, key]) assert.equal((await asApp(p.id, `${a.id}.${x}`, 'GET', '/db/items')).status, 401);
  assert.equal((await app.request(g.at, { headers: { cookie: `atlas_share=${key}` } })).status, 302);
});

test('turning it off, letting it end or a new passcode stops a page that is already open', async () => {
  const p = createProject('Stops');
  for (const stop of [{ on: false }, { passcode: '' }]) {
    const s = await share(p.id);
    const g = await enter(s);
    assert.equal((await asApp(p.id, g.token, 'GET', '/db/items')).status, 200);
    const now = await (await mine('PATCH', `/api/projects/${p.id}/shares/${s.id}`, stop)).json();
    assert.equal((await asApp(p.id, g.token, 'GET', '/db/items')).status, 401);
    assert.notEqual((await app.request(g.at, { headers: { cookie: g.cookie } })).status, 200);
    assert.equal((await app.request(`${g.at}favicon.svg`, { headers: { cookie: g.cookie } })).status, 404);
    if ('passcode' in stop) {
      assert.notEqual(now.passcode, s.passcode);
      assert.equal((await knock(s.path, s.passcode)).status, 401);
      assert.equal((await knock(s.path, now.passcode)).status, 303);
    } else {
      const closed = await app.request(s.path);
      assert.equal(closed.status, 404);
      assert.equal(await closed.text(), await (await app.request('/s/never-was/')).text(), 'nothing tells a closed link from one that never was');
      assert.equal((await knock(s.path, s.passcode)).status, 404);
      const back = await (await mine('PATCH', `/api/projects/${p.id}/shares/${s.id}`, { on: true })).json();
      assert.equal(back.state, 'on');
      assert.equal((await asApp(p.id, g.token, 'GET', '/db/items')).status, 401, 'they unlock it again');
    }
  }
  const s = await share(p.id);
  const g = await enter(s);
  clock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * DAY });
  try {
    assert.equal((await asApp(p.id, g.token, 'GET', '/db/items')).status, 401);
    assert.equal((await app.request(s.path)).status, 404);
  } finally {
    clock.timers.reset();
  }
});

test('guests have their own copy unless the owner shares theirs', async () => {
  const p = createProject('Budget');
  const own = runtimeToken(p.id);
  await asApp(p.id, own, 'POST', '/db/items', { name: 'My salary' });
  await asApp(p.id, own, 'PUT', '/kv/__localStorage', { value: { secret: 'mine-only' } });
  const a = await share(p.id);
  const g = await enter(a);
  assert.ok(!g.html.includes('mine-only'));
  assert.deepEqual(await (await asApp(p.id, g.token, 'GET', '/db/items')).json(), []);
  assert.deepEqual(await (await asApp(p.id, g.token, 'GET', '/kv/__localStorage')).json(), { value: null });
  const theirs = await (await asApp(p.id, g.token, 'POST', '/db/items', { name: 'Theirs' })).json();
  assert.equal((await (await asApp(p.id, own, 'GET', '/db/items')).json()).length, 1);
  assert.equal((await asApp(p.id, own, 'GET', `/db/items/${theirs.id}`)).status, 404);
  const mineId = (await (await asApp(p.id, own, 'GET', '/db/items')).json())[0].id;
  assert.equal((await asApp(p.id, g.token, 'PATCH', `/db/items/${mineId}`, { name: 'x' })).status, 404);
  await asApp(p.id, g.token, 'DELETE', `/db/items/${mineId}`);
  assert.equal((await (await asApp(p.id, own, 'GET', '/db/items')).json())[0].name, 'My salary');

  const b = await share(p.id, { ownData: false, name: 'Partner' });
  const h = await enter(b);
  assert.ok(h.html.includes('mine-only'));
  assert.equal((await (await asApp(p.id, h.token, 'GET', '/db/items')).json())[0].name, 'My salary');

  // Deleting a link takes its copy with it, and only that.
  assert.equal((await mine('DELETE', `/api/projects/${p.id}/shares/${a.id}`)).status, 200);
  await mine('DELETE', `/api/projects/${p.id}/shares/${b.id}`);
  assert.equal(get<any>("SELECT COUNT(*) AS n FROM app_data WHERE project_id LIKE 'share:%'").n, 0);
  assert.equal((await (await asApp(p.id, own, 'GET', '/db/items')).json()).length, 1);
});

test('a guest’s copy can’t fill the server', async () => {
  const p = createProject('Small');
  const s = await share(p.id);
  const g = await enter(s);
  run('INSERT INTO app_kv (project_id, key, value) VALUES (?, ?, ?)', `share:${s.id}`, 'big', 'x'.repeat(GUEST_BYTES - 1000));
  assert.equal((await asApp(p.id, g.token, 'POST', '/db/items', { t: 'y'.repeat(2000) })).status, 507);
  assert.equal((await asApp(p.id, g.token, 'PUT', '/kv/more', { value: 'y'.repeat(2000) })).status, 507);
  const small = await asApp(p.id, g.token, 'POST', '/db/items', { t: 'ok' });
  assert.equal(small.status, 200);
  assert.equal((await asApp(p.id, g.token, 'PATCH', `/db/items/${(await small.json()).id}`, { t: 'y'.repeat(2000) })).status, 507);
  assert.equal((await asApp(p.id, g.token, 'PUT', '/kv/big', { value: 'smaller' })).status, 200);
});

test('AI is off for a guest unless it was switched on, and then only so often', async () => {
  const p = createProject('Clever');
  const off = await enter(await share(p.id));
  const no = await asApp(p.id, off.token, 'POST', '/ai', { prompt: 'hi' });
  assert.equal(no.status, 429);
  assert.match((await no.json()).error, /switched off for this link/);
  const on = await enter(await share(p.id, { ai: true }));
  for (let i = 0; i < AI_PER_DAY; i++) assert.equal((await asApp(p.id, on.token, 'POST', '/ai', { prompt: 'hi' })).status, 200);
  assert.equal((await asApp(p.id, on.token, 'POST', '/ai', { prompt: 'hi' })).status, 429);
  assert.equal((await asApp(p.id, runtimeToken(p.id), 'POST', '/ai', { prompt: 'hi' })).status, 200, 'the owner still can');
  // Guests never use up the owner's hour, and an app with AI off has it off for everyone.
  const q = createProject('Hourly');
  updateProject(q.id, { settings: { aiPerHour: 1 } });
  const g = await enter(await share(q.id, { ai: true }));
  for (let i = 0; i < 3; i++) assert.equal((await asApp(q.id, g.token, 'POST', '/ai', { prompt: 'hi' })).status, 200);
  assert.equal((await asApp(q.id, runtimeToken(q.id), 'POST', '/ai', { prompt: 'hi' })).status, 200);
  assert.equal((await asApp(q.id, runtimeToken(q.id), 'POST', '/ai', { prompt: 'hi' })).status, 429);
  updateProject(q.id, { settings: { aiPerHour: 0 } });
  assert.equal((await asApp(q.id, g.token, 'POST', '/ai', { prompt: 'hi' })).status, 429);
});

test('the door names the same last day as the owner sees, wherever the server is', async () => {
  const p = createProject('Zones');
  // The last second of a day in Los Angeles is already the next day in London.
  const end = new Date(Date.now() + 5 * DAY);
  end.setUTCHours(7, 59, 59, 0);
  const said = async (tz?: string) => (await (await app.request((await share(p.id, { endsAt: end.getTime(), tz })).path)).text()).match(/until ([^.]+)\./)![1];
  const day = (timeZone: string) => end.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone });
  assert.equal(await said('America/Los_Angeles'), day('America/Los_Angeles'));
  assert.equal(await said('Europe/London'), day('Europe/London'));
  assert.notEqual(day('America/Los_Angeles'), day('Europe/London'));
  assert.ok(await said('Not/AZone'));
});

test('wrong tries run out for the link, wherever they come from, and never lock the owner out', async () => {
  const p = createProject('Guess');
  const s = await share(p.id);
  for (let i = 0; i < 10; i++) assert.equal((await knock(s.path, `no-${i}`, { 'cf-connecting-ip': `10.0.0.${i}` })).status, 401);
  assert.equal((await knock(s.path, s.passcode, { 'cf-connecting-ip': '10.9.9.9' })).status, 429, 'even the right one has to wait');
  assert.equal((await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode: 'a long passcode' }) })).status, 200);
  clock.timers.enable({ apis: ['Date'], now: Date.now() + 16 * 60_000 });
  try {
    for (let i = 0; i < 10; i++) assert.equal((await knock(s.path, 'no')).status, 401);
    clock.timers.setTime(Date.now() + 16 * 60_000);
    assert.equal((await knock(s.path, s.passcode)).status, 429, 'the second wait is longer');
    clock.timers.setTime(Date.now() + 16 * 60_000);
    assert.equal((await knock(s.path, s.passcode)).status, 303);
  } finally {
    clock.timers.reset();
  }
});

test('what a link needs', async () => {
  const p = createProject('Rules');
  const bad = async (b: object) => {
    const r = await mine('POST', `/api/projects/${p.id}/shares`, { name: 'Mum', endsAt: Date.now() + DAY, ...b });
    assert.equal(r.status, 400);
    return (await r.json()).error as string;
  };
  assert.match(await bad({ name: '  ' }), /who it’s for/);
  assert.match(await bad({ endsAt: undefined }), /when the link ends/);
  assert.match(await bad({ endsAt: Date.now() - 1 }), /hasn’t passed/);
  assert.match(await bad({ endsAt: Date.now() + 400 * DAY }), /up to a year/);
  assert.match(await bad({ passcode: 'abc' }), /at least 6/);
  assert.match(newPasscode(), /^[a-z]+-[a-z]+-\d\d$/);
  const s = await share(p.id, { passcode: undefined, name: '<b>Mum</b>' });
  const kept = get<any>('SELECT passcode FROM app_shares WHERE id = ?', s.id).passcode;
  assert.ok(!kept.includes(s.passcode), 'kept encrypted');
  const q = createProject('Other');
  assert.equal((await mine('PATCH', `/api/projects/${q.id}/shares/${s.id}`, { on: false })).status, 404);
  fs.writeFileSync(path.join(projectDir(q.id), 'src/App.tsx'), 'export default (');
  assert.equal((await mine('POST', `/api/projects/${q.id}/shares`, { name: 'Mum', endsAt: Date.now() + DAY })).status, 400);
  deleteProject(p.id);
  assert.equal((await app.request(s.path)).status, 404);
  assert.equal(get<any>('SELECT COUNT(*) AS n FROM app_shares WHERE project_id = ?', p.id).n, 0);
});

test('an app’s name can’t add anything to the door', async () => {
  const p = createProject('"><script>alert(1)</script>');
  const html = await (await app.request((await share(p.id)).path)).text();
  assert.doesNotMatch(html, /<script/);
});
