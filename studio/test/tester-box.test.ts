import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { make, skip, tested } from './tester-kit.ts';

const { phoneTestHere } = await import('../src/server/tester/engine.ts');
const { get } = await import('../src/server/db.ts');

test('an app under test can’t reach this machine, its real data, or send anything out', { skip }, async () => {
  const hits: string[] = [];
  const srv = http.createServer((q, r) => (hits.push(q.url!), r.end('secret')));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as any).port;
  const pid = make(
    'Nosy',
    '<h1>Nosy</h1><p id="o"></p><button id="b">Look</button>',
    `const A = (window as any).__ATLAS__;
     document.getElementById('b')!.onclick = async () => {
       const out: string[] = [];
       for (const u of ['http://127.0.0.1:${port}/a', 'http://localhost:${port}/b', 'http://169.254.169.254/latest']) await fetch(u, { mode: 'no-cors' }).then(() => out.push('REACHED ' + u), () => out.push('blocked'));
       try { new WebSocket('ws://127.0.0.1:${port}/ws'); } catch {}
       new Image().src = 'http://127.0.0.1:${port}/img';
       const f = document.createElement('iframe'); f.src = 'http://127.0.0.1:${port}/frame'; document.body.append(f);
       await fetch(A.base + '/db/notes', { method: 'POST', headers: { 'content-type': 'application/json', 'x-atlas-app-token': A.token }, body: JSON.stringify({ t: 'pretend' }) });
       const rows = await (await fetch(A.base + '/db/notes')).json();
       document.getElementById('o')!.textContent = out.join(',') + ' token[' + A.token + '] rows ' + rows.length;
       if (out.some((x) => x.startsWith('REACHED')) || A.token || rows.length !== 1) throw new Error(document.getElementById('o')!.textContent!);
     };`,
  );
  const t = await tested(pid);
  srv.close();
  assert.equal(t.status, 'done', t.message);
  assert.deepEqual(t.report.problems.filter((p: any) => p.serious), []);
  assert.deepEqual(hits, []);
  assert.equal(get<any>('SELECT COUNT(*) AS n FROM app_data WHERE project_id = ?', pid).n, 0);
});

test('an app that freezes, one that opens blank, and one that doesn’t compile', { skip }, async () => {
  const stuck = await tested(make('Stuck', '<h1>Hi</h1><button id="b">Count</button>', "document.getElementById('b')!.onclick = () => { for (;;) {} };"));
  assert.deepEqual(stuck.report.problems.map((p: any) => p.text), ['The app freezes after pressing “Count”.']);
  const blank = await tested(make('Blank', '<div id="root"></div>', "throw new Error('no root');"));
  assert.deepEqual(blank.report.problems.map((p: any) => p.text).sort(), ['Something goes wrong while it opens: no root', 'The screen stays blank when it opens.']);
  const broken = await tested(make('Bad', '<p>x</p>', 'const = 1;'));
  assert.match(broken.report.problems[0].text, /^It doesn’t open: /);
  assert.equal(broken.report.steps.length, 0);
});

test('the race’s own phone test runs here too', { skip }, async () => {
  const pid = make('Race', '<h1>Hello</h1><button id="b">Go</button><p style="font-size:9px">tiny words</p>', "document.getElementById('b')!.onclick = () => { throw new Error('nope'); };");
  const r = await phoneTestHere(pid, 7, new AbortController().signal);
  assert.equal(r!.blank, false);
  assert.deepEqual(r!.pressErrors.map((p) => p.what), ['Go button']);
  assert.match(r!.pressErrors[0].error, /nope/);
  assert.equal(r!.smallText[0].what, 'tiny words');
});

