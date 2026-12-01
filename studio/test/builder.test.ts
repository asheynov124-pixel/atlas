import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-builder-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';

const { ensureDirs } = await import('../src/server/config.ts');
const { db } = await import('../src/server/db.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { mock } = await import('../src/server/llm/mock.ts');
const { app } = await import('../src/server/index.ts');
const { projectDir } = await import('../src/server/builder/projects.ts');
const { bundleProject } = await import('../src/server/builder/bundler.ts');
const { runtimeToken } = await import('../src/server/auth.ts');

before(() => {
  ensureDirs(); db();
  updateSettings({ models: { build: 'mock:mock-1', plan: 'mock:mock-1', fast: 'mock:mock-1', default: 'mock:mock-1' } as any, builder: { allowShell: false } as any });
});

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
async function waitRun(runId: string) {
  for (let i = 0; i < 200; i++) {
    const r = await (await app.request(`/api/runs/${runId}`)).json();
    if (r.status !== 'running') return r;
    await new Promise((res) => setTimeout(res, 25));
  }
  throw new Error('run did not finish');
}

test('template bundles with an import map that shares one React', async () => {
  const res = await app.request('/api/projects', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Demo' }) });
  const { id } = await res.json();
  const r = await bundleProject(projectDir(id), { noCache: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.ok(r.tailwind, 'tailwind detected');
  assert.match(r.importMap.imports['react'], /esm\.sh\/react@19/);
  assert.match(r.importMap.imports['lucide-react'], /external=react,react-dom/);
  assert.ok(r.importMap.imports['react/jsx-runtime']);
  assert.ok(r.importMap.imports['react-dom/client']);
  const html = await (await app.request(`/preview/${id}/`)).text();
  assert.match(html, /type="importmap"/);
  assert.match(html, /text\/tailwindcss/);
  const prev = await app.request(`/preview/${id}/`);
  assert.match(prev.headers.get('content-security-policy') ?? '', /sandbox allow-scripts/);
});

test('build turn edits files, self-heals a broken build, checkpoints', async () => {
  const { id } = await (await app.request('/api/projects', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Heal' }) })).json();
  mock.reset();
  mock.push(
    { text: 'Adding a header.', toolCalls: [{ name: 'write_file', input: { path: 'src/App.tsx', content: 'export default function App(){ return <h1 className="p-4">Hi</h1> ' } }] },
    { text: 'Done — added a header.' },
    // self-heal round: the loop sends the compile error back
    (req) => {
      const last = JSON.stringify(req.messages.at(-1));
      assert.match(last, /no longer compiles/);
      return { toolCalls: [{ name: 'write_file', input: { path: 'src/App.tsx', content: 'export default function App(){ return <h1 className="p-4">Hi</h1>; }' } }] };
    },
    { text: 'Fixed the syntax error.' },
  );
  const { runId } = await (await app.request(`/api/projects/${id}/turn`, { method: 'POST', headers: H, body: JSON.stringify({ prompt: 'add a header', mode: 'build' }) })).json();
  const run = await waitRun(runId);
  assert.equal(run.status, 'done', run.error);
  const r = await bundleProject(projectDir(id), { noCache: true });
  assert.ok(r.ok);
  const detail = await (await app.request(`/api/projects/${id}`)).json();
  const last = detail.messages.at(-1);
  assert.equal(last.role, 'assistant');
  assert.ok(last.meta.checkpointId);
  assert.deepEqual(last.meta.files, ['src/App.tsx']);
});

test('plan mode records a plan, approval executes it', async () => {
  const { id } = await (await app.request('/api/projects', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Planned' }) })).json();
  mock.reset();
  mock.push(
    { toolCalls: [{ name: 'propose_plan', input: { title: 'Todo app', summary: 'A todo list.', steps: [{ title: 'Add list' }, { title: 'Add form' }] } }] },
    { text: 'Approve when ready.' },
  );
  let { runId } = await (await app.request(`/api/projects/${id}/turn`, { method: 'POST', headers: H, body: JSON.stringify({ prompt: 'todo app', mode: 'plan' }) })).json();
  await waitRun(runId);
  let detail = await (await app.request(`/api/projects/${id}`)).json();
  const planMsg = detail.messages.find((m: any) => m.meta.plan);
  assert.equal(planMsg.meta.plan.steps.length, 2);
  mock.push(
    { toolCalls: [{ name: 'update_plan_step', input: { index: 0, status: 'done' } }, { name: 'update_plan_step', input: { index: 1, status: 'done' } }] },
    { text: 'Built it.' },
  );
  ({ runId } = await (await app.request(`/api/projects/${id}/turn`, { method: 'POST', headers: H, body: JSON.stringify({ prompt: '', mode: 'build', planMessageId: planMsg.id }) })).json());
  await waitRun(runId);
  detail = await (await app.request(`/api/projects/${id}`)).json();
  const updated = detail.messages.find((m: any) => m.id === planMsg.id);
  assert.deepEqual(updated.meta.plan.steps.map((s: any) => s.status), ['done', 'done']);
  assert.equal(updated.meta.plan.approved, true);
});

test('app runtime: token required, CRUD works, CORS open', async () => {
  const { id } = await (await app.request('/api/projects', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Data' }) })).json();
  const base = `/api/app-runtime/${id}`;
  assert.equal((await app.request(`${base}/db/todos`)).status, 401);
  const T = { 'content-type': 'application/json', 'x-atlas-app-token': runtimeToken(id) };
  const created = await (await app.request(`${base}/db/todos`, { method: 'POST', headers: T, body: JSON.stringify({ title: 'a', done: false }) })).json();
  await app.request(`${base}/db/todos`, { method: 'POST', headers: T, body: JSON.stringify({ title: 'b', done: true }) });
  const open = await (await app.request(`${base}/db/todos?where=${encodeURIComponent('{"done":false}')}`, { headers: T })).json();
  assert.equal(open.length, 1);
  const upd = await (await app.request(`${base}/db/todos/${created.id}`, { method: 'PATCH', headers: T, body: JSON.stringify({ done: true }) })).json();
  assert.equal(upd.done, true);
  const pre = await app.request(`${base}/db/todos`, { method: 'OPTIONS' });
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  // Another project's token is rejected.
  const other = await (await app.request('/api/projects', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Other' }) })).json();
  assert.equal((await app.request(`${base}/db/todos`, { headers: { 'x-atlas-app-token': runtimeToken(other.id) } })).status, 401);
});

test('export zip and publish', async () => {
  const { id } = await (await app.request('/api/projects', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Ship It' }) })).json();
  const zip = await app.request(`/api/projects/${id}/export`);
  const buf = Buffer.from(await zip.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  const pub = await (await app.request(`/api/projects/${id}/publish`, { method: 'POST', headers: H, body: '{}' })).json();
  assert.equal(pub.slug, 'ship-it');
  const page = await app.request(`/apps/ship-it/`);
  assert.equal(page.status, 200);
});
