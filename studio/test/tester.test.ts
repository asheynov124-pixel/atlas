import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { call, dir, make, skip, tested } from './tester-kit.ts';

const { deleteProject } = await import('../src/server/builder/projects.ts');
const { summary } = await import('../src/server/tester/drive.ts');
const { pretendBackend, browserPath } = await import('../src/server/tester/browser.ts');
const { endCutOffTests, shotsDir } = await import('../src/server/tester/store.ts');
const { run } = await import('../src/server/db.ts');

test('a broken app: each planted fault is found once, and named by the button that causes it', { skip }, async () => {
  const pid = make(
    'Broken',
    `<h1>Notes</h1><input id="t" placeholder="New note"><button id="add">Add</button><ul id="l"></ul>
     <button id="boom">Export</button><button id="dead">Share</button><a href="/about">About</a>
     <button id="open">Settings</button><div id="m" hidden style="position:fixed;inset:0;background:#fff"><button id="inner">Turn on</button><button id="close">Close</button></div>
     <div style="position:relative"><button id="under">Hidden one</button><div style="position:absolute;inset:0;background:#eee">cover</div></div>
     <img src="logo.png"><button id="wipe">Delete everything</button>`,
    `const $ = (id: string) => document.getElementById(id)!;
     $('add').onclick = () => { const li = document.createElement('li'); li.textContent = ($('t') as HTMLInputElement).value; if (!li.textContent) throw new Error('empty note'); $('l').append(li); };
     $('boom').onclick = () => { throw new Error('no exporter'); };
     $('open').onclick = () => { $('m').hidden = false; };
     $('close').onclick = () => { $('m').hidden = true; };
     $('inner').onclick = async () => { $('inner').textContent = 'On'; await Promise.reject(new Error('settings lost')); };
     $('wipe').onclick = () => { if (confirm('Sure?')) document.body.innerHTML = ''; };`,
  );
  const t = await tested(pid);
  assert.equal(t.status, 'done', t.message);
  const found = t.report.problems.map((p: any) => `${p.serious ? '!' : '-'} ${p.text}`).sort();
  assert.deepEqual(found, [
    '! Pressing “About” goes to a page that doesn’t exist (/about).',
    '! Pressing “Export” goes wrong: no exporter',
    '! Pressing “Turn on” goes wrong: settings lost',
    '! The screen goes blank after pressing “Delete everything”.',
    '- It asks for a file that isn’t there: logo.png',
    '- Pressing “Share” doesn’t seem to do anything.',
  ].sort());
  const did = t.report.steps.map((s: any) => s.did);
  assert.ok(did.some((d: string) => d === 'Filled in New note, then pressed “Add”'), did.join('\n'));
  // Inside the window that opened first, then out of it, then on; and what deletes comes last.
  const at = (x: string) => did.findIndex((d: string) => d.includes(`“${x}”`));
  assert.ok(at('Settings') < at('Turn on') && at('Turn on') < at('Close') && at('Close') < at('Delete everything'));
  assert.deepEqual(t.report.left, ['Hidden one']);
  assert.match(t.report.summary, /^Pressed \d+ buttons and filled in 1 box\. 4 things are broken, and 2 smaller things to look at\. It didn’t get to 1 button\.$/);
  const shot = await call('GET', `/tests/${t.id}/shots/1`);
  assert.deepEqual([...new Uint8Array(shot.body).slice(0, 2)], [0xff, 0xd8]);
  assert.equal((await call('GET', `/tests/${t.id}/shots/..%2f..%2fatlas.db`)).status, 404);
  // A change afterwards marks the test as out of date, and deleting the app takes its pictures too.
  fs.appendFileSync(path.join(dir, 'workspaces/projects', pid, 'src/main.ts'), '\n// changed');
  assert.equal((await call('GET', `/tests/app/${pid}`)).body.tests[0].outOfDate, true);
  assert.ok(fs.existsSync(shotsDir(t.id)));
  deleteProject(pid);
  assert.ok(!fs.existsSync(shotsDir(t.id)));
});

test('without a browser it says how to get one, and nothing starts', async () => {
  const pid = make('Any', '<p>x</p>', '');
  const had = process.env.ATLAS_CHROMIUM;
  process.env.ATLAS_CHROMIUM = 'off';
  assert.equal(browserPath(), null);
  const r = await call('POST', `/tests/app/${pid}`);
  assert.equal(r.status, 503);
  assert.match((await call('GET', `/tests/app/${pid}`)).body.unavailable, /install-browser/);
  process.env.ATLAS_CHROMIUM = had;
  // A restart in the middle of a test ends it, rather than leaving it "working" for good.
  run('INSERT INTO app_tests (id, project_id, data, created_at) VALUES (?, ?, ?, 1)', 'tst_x', pid, JSON.stringify({ id: 'tst_x', projectId: pid, status: 'working', message: '', report: null, print: '', createdAt: 1, endedAt: null }));
  endCutOffTests();
  assert.match((await call('GET', `/tests/app/${pid}`)).body.tests[0].message, /restarted/);
});

test('words and pretend storage', () => {
  assert.equal(summary({ pressed: 1, filled: 0, problems: [], left: [] }), 'Pressed 1 button. Nothing broke.');
  assert.equal(summary({ pressed: 3, filled: 2, problems: [{ text: 'x', serious: true }], left: [] }), 'Pressed 3 buttons and filled in 2 boxes. 1 thing is broken.');
  const b = pretendBackend();
  const q = new URLSearchParams();
  const row = JSON.parse(b('POST', ['db', 'n'], q, { a: 1 }).body);
  assert.equal(JSON.parse(b('PATCH', ['db', 'n', row.id], q, { a: 2, id: 'no' }).body).id, row.id);
  assert.equal(JSON.parse(b('GET', ['db', 'n'], new URLSearchParams({ where: '{"a":2}' }), {}).body).length, 1);
  b('DELETE', ['db', 'n', row.id], q, {});
  assert.deepEqual(JSON.parse(b('GET', ['db', 'n'], q, {}).body), []);
  // It says no to what the real storage says no to.
  const big = 'x'.repeat(256_001);
  const id = JSON.parse(b('POST', ['db', 'n'], q, { a: 1 }).body).id;
  assert.deepEqual([b('POST', ['db', 'my notes'], q, {}), b('POST', ['db', 'n'], q, { big }), b('PATCH', ['db', 'n', id], q, { big }), b('PUT', ['kv', 'k'.repeat(129)], q, { value: 1 }), b('PUT', ['kv', 'k'], q, { value: 'x'.repeat(1_000_001) }), b('PUT', ['kv', 'k'], q, { value: big })].map((r) => r.status), [400, 413, 413, 400, 413, 200]);
});

test('the Test tab: what is ticked is what the builder is asked to fix, with the step it happened in', async () => {
  const { badge, firstChoice, fixRequest } = await import('../src/web/components/tester/words.ts');
  const r = { steps: [{ n: 3, did: 'Pressed “Export”', shot: true }], problems: [{ text: 'A', serious: true, step: 3 }, { text: 'B', serious: false }], pressed: 1, filled: 0, left: [], summary: '' };
  assert.deepEqual([...firstChoice(r)], ['A']);
  assert.deepEqual([...firstChoice({ ...r, problems: [r.problems[1]] })], ['B']);
  const ask = fixRequest(r, new Set(['A']));
  assert.match(ask, /- A \(Step 3: Pressed “Export”\)$/);
  assert.doesNotMatch(ask, /- B/);
  const t = { status: 'done', report: r } as any;
  assert.deepEqual([badge(t).tone, badge({ ...t, status: 'failed' }).tone, badge({ ...t, report: { ...r, problems: [] } }).tone], ['bad', 'warn', 'good']);
});
