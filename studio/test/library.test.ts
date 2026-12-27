import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-library-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'on';
process.env.ATLAS_PASSCODE = 'a long passcode';
const { ensureDirs } = await import('../src/server/config.ts');
ensureDirs();
const { run } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { library } = await import('../src/server/library.ts');
const { createProject, deleteProject } = await import('../src/server/builder/projects.ts');
const { createJob } = await import('../src/server/factory/store.ts');
const { pick, filtersFor, monthTop } = await import('../src/web/components/made/words.ts');
const { readDollars } = await import('../src/web/lib/api.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let n = 0;
const spend = (kind: string, ref: string | null, cost: number, title = '', at = Date.now()) =>
  run("INSERT INTO runs (id, kind, ref_id, status, title, input, cost, started_at) VALUES (?, ?, ?, 'done', ?, 'null', ?, ?)", `run${++n}`, kind, ref, title, cost, at);
const LAST_YEAR = Date.now() - 400 * 864e5;

test('every dollar is on something: apps, races, tests and things since deleted', () => {
  const p = createProject('Blank Slate');
  run("INSERT INTO project_messages (id, project_id, role, mode, content, created_at) VALUES ('m1', ?, 'user', 'plan', 'An app that finds open source projects', 1), ('m2', ?, 'user', 'build', 'Make it blue', 2)", p.id, p.id);
  spend('build', p.id, 10, 'one');
  spend('build', p.id, 5, 'two', LAST_YEAR);
  spend('test', p.id, 1);
  const race = createJob('clone', 'Some app', 5);
  const raced = createProject('Pagewell (Claude)');
  race.sides.a.projectId = raced.id;
  run('UPDATE factory_jobs SET data = ? WHERE id = ?', JSON.stringify(race), race.id);
  spend('factory', race.id, 4);
  spend('eval', 'suite1', 2);
  spend('eval', 'run9', 0.5);
  const gone = createProject('Old one');
  spend('build', gone.id, 3, 'Make a calendar');
  deleteProject(gone.id);
  spend('research', null, 0.001);

  const { items } = library();
  const by = (k: string) => items.find((m) => m.kind === k && (k !== 'app' || m.projectId === p.id))!;
  assert.equal(by('app').spentUsd, 16);
  assert.equal(by('app').monthUsd, 11);
  assert.equal(by('app').detail, 'An app that finds open source projects');
  assert.equal(by('app').to, `/build/${p.id}?view=app`);
  assert.equal(by('race').spentUsd, 4);
  assert.equal(by('race').what, 'Clone and beat');
  assert.equal(by('lab').spentUsd, 2.5);
  assert.deepEqual([by('gone').spentUsd, by('gone').to, by('gone').detail, by('gone').name], [3, null, 'An app you deleted.', 'Make a calendar']);
  const fromRace = items.find((m) => m.projectId === raced.id)!;
  assert.match(fromRace.detail!, /^From your Some app race/);
  assert.deepEqual([fromRace.spentUsd, fromRace.inRace, by('app').inRace], [0, true, false]);
  assert.equal(items.reduce((t, m) => t + m.spentUsd, 0), 25.5);
  assert.equal(new Set(items.map((m) => m.key)).size, items.length);
});

test('the page: search looks in what was asked for, not only the name, and the dearest comes first', () => {
  const { items } = library();
  assert.deepEqual(pick(items, 'all', 'new', 'open SOURCE').map((m) => m.name), ['Blank Slate']);
  assert.equal(pick(items, 'all', 'cost', '')[0].name, 'Blank Slate');
  assert.ok(pick(items, 'other', 'new', '').every((m) => m.kind === 'lab' || m.kind === 'gone'));
  assert.deepEqual(filtersFor(items).map((f) => f.id), ['all', 'app', 'race', 'other']);
  const top = monthTop(items, 2);
  assert.deepEqual(top.items.map((m) => m.monthUsd), [11, 4]);
  assert.deepEqual(top.rest, { count: 2, usd: 5.5 });
});

test('the limit box: an empty or half-typed box is never read as $0', () => {
  assert.deepEqual(['', ' ', '0', '-5', 'abc', '1.2.3', '$', '.'].map(readDollars), Array(8).fill(null));
  assert.deepEqual(['75', '$1,000', ' 99.50 ', '100.', '.5'].map(readDollars), [75, 1000, 99.5, 100, 0.5]);
});

test('only Atlas’s own sign-in check sends you to the passcode page', async () => {
  const out = await app.request('/api/library');
  assert.equal(out.status, 401);
  assert.equal(out.headers.get('x-atlas-signed-out'), '1');
  const login = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-atlas': '1' }, body: JSON.stringify({ passcode: 'a long passcode' }) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await app.request('/api/library', { headers: { cookie } })).status, 200);
  // Inside Atlas, a refusal that isn't about signing in keeps its number but not the mark.
  const wrong = await app.request('/api/account/passcode', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-atlas': '1' }, body: JSON.stringify({ current: 'nope', next: 'another one' }) });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('x-atlas-signed-out'), null);
});

test('money spent in work a restart cut off is still on the list', async () => {
  const { startRun } = await import('../src/server/hub.ts');
  const p = createProject('Cut off');
  startRun('build', { refId: p.id, title: 'x' }).addCost(3);
  const job = createJob('factory', 'Half done', 20);
  Object.assign(job, { spentUsd: 12, hidden: { ...job.hidden, finishUsd: 0.5 } });
  run('UPDATE factory_jobs SET data = ? WHERE id = ?', JSON.stringify(job), job.id);
  const at = (id: string) => library().items.find((m) => m.key.endsWith(id))!;
  assert.deepEqual([at(p.id).spentUsd, at(p.id).monthUsd], [3, 3]);
  assert.deepEqual([at(job.id).spentUsd, at(job.id).monthUsd], [12.5, 12.5]);
});
