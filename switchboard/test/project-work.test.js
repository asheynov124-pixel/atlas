// What threads of one project share: the memory they all rewrite, and the
// library their replies are filed in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, tempDir, waitFor } from './helpers.js';

async function setup(t, { hold } = {}) {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5'], hold });
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  const provider = { id: 'p_claude0000', name: 'Claude', preset: 'custom', type: 'anthropic', baseUrl: fake.url, apiKey: 'test-key', extraModels: [] };
  app.store.config.providers.push(provider);
  await app.store.saveConfig();
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, text, json: text ? JSON.parse(text) : null };
  };
  t.after(() => forgetModels(provider.id));
  t.after(fake.close);
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await call('POST', '/api/login', { password: app.auth.firstRunPassword });
  const made = await call('POST', '/api/projects', { title: 'Hearing', instructions: '' });
  assert.equal(made.status, 200, made.text);
  return { app, fake, call, project: app.projects.get(made.json.project.id) };
}

function lastResult(conv) {
  return conv.messages.filter((message) => message.role === 'tool').at(-1).results[0];
}

test('two threads shown the same memory cannot overwrite each other', async (t) => {
  const gates = [];
  let holding = true;
  const { app, call, project } = await setup(t, {
    hold: () => (holding ? new Promise((resolve) => gates.push(resolve)) : undefined),
  });
  await call('PATCH', `/api/projects/${project.id}`, { memory: 'BASE' });
  const first = await app.projects.addThread(project, { title: 'First', brief: 'memory: BASE. FACT-A' });
  const second = await app.projects.addThread(project, { title: 'Second', brief: 'memory: BASE. FACT-B' });
  await waitFor(() => gates.length === 2);
  holding = false;
  const [runA, runB] = [app.runs.get(first.runId), app.runs.get(second.runId)];
  gates[0]();
  await waitFor(() => project.memory !== 'BASE');
  const kept = project.memory;
  gates[1]();
  await waitFor(() => runA.done && runB.done);

  assert.equal(project.memory, kept, 'the second thread had not seen the first one\'s change');
  const results = [first, second].map((entry) => lastResult(entry.conversation));
  assert.equal(results.filter((result) => result.isError).length, 1);
  const refused = results.find((result) => result.isError);
  assert.ok(refused.output.includes(kept), 'the refusal carries the newer memory to merge into');

  // Having been shown it, that thread can send the merged text.
  const loser = results[0].isError ? first : second;
  const again = await app.engine.send(loser.conversation, { text: 'memory: BASE. FACT-A. FACT-B' });
  await waitFor(() => again.done);
  assert.equal(project.memory, 'BASE. FACT-A. FACT-B');
});

test('one thread can update the memory twice in a row', async (t) => {
  const { app, project } = await setup(t);
  const { conversation, runId } = await app.projects.addThread(project, { title: 'First', brief: 'memory: ONE' });
  await waitFor(() => app.runs.get(runId).done);
  assert.equal(project.memory, 'ONE');
  const second = await app.projects.runTool(conversation, null, { id: 't_1', name: 'update_project_memory', input: { memory: 'TWO' } });
  const third = await app.projects.runTool(conversation, null, { id: 't_2', name: 'update_project_memory', input: { memory: 'THREE' } });
  assert.equal(second.isError, false);
  assert.equal(third.isError, false);
  assert.equal(project.memory, 'THREE');
});

test('a page that loaded an older memory cannot save over a newer one, and can after reading it', async (t) => {
  const { app, call, project } = await setup(t);
  await call('PATCH', `/api/projects/${project.id}`, { memory: 'BASE' });
  const page = (await call('GET', `/api/projects/${project.id}`)).json.project;
  assert.equal(page.memory, 'BASE');
  await app.projects.update(project, { memory: 'BASE. FROM A THREAD' });

  const stale = await call('PATCH', `/api/projects/${project.id}`, { memory: 'BASE. FROM THE PAGE', memoryRevision: page.memoryRevision });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(project.memory, 'BASE. FROM A THREAD');

  // A file added to the library is not a memory change.
  const now = (await call('GET', `/api/projects/${project.id}`)).json.project;
  await app.projects.addFile(project, { name: 'notes.md', text: 'one' });
  const merged = await call('PATCH', `/api/projects/${project.id}`, { memory: 'BOTH', memoryRevision: now.memoryRevision });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(project.memory, 'BOTH');
  // Instructions do not need the memory's number.
  assert.equal((await call('PATCH', `/api/projects/${project.id}`, { instructions: 'Keep it short.' })).status, 200);
});

test('a good reply that cannot be filed is finished, and says it was not filed', async (t) => {
  const { app, project } = await setup(t);
  for (let i = 0; i < 200; i += 1) project.library.push({ id: `f_full${String(i).padStart(8, '0')}`, name: `n${i}.md`, kind: 'file', bytes: 1, addedAt: 1, sourceThreadId: null });
  const { conversation, runId } = await app.projects.addThread(project, { title: 'Brief', brief: 'Say hello.' });
  await waitFor(() => app.runs.get(runId).done);
  const task = app.tasks.forRun(runId);
  assert.equal(conversation.messages.at(-1).stop, 'end');
  assert.equal(task.status, 'finished');
  assert.match(task.summary, /not (saved|filed)/i);
  assert.match(task.summary, /library is full/i);
  assert.equal(task.fileId, null);
});
