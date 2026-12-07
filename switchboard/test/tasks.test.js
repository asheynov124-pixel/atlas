import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, tempDir, waitFor } from './helpers.js';

async function setup(t, { hold } = {}) {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5', 'claude-sonnet-5-5'], hold });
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
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, text };
  };
  t.after(() => forgetModels(provider.id));
  t.after(fake.close);
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await call('POST', '/api/login', { password: app.auth.firstRunPassword });
  return { app, fake, call, dir, base, provider, cookie: () => cookie };
}

async function createProject(call) {
  const res = await call('POST', '/api/projects', { title: 'Hearing', instructions: 'INSTR-TOKEN-BRIEF' });
  assert.equal(res.status, 200, res.text);
  return res.json.project;
}

test('tasks require a sign-in', async (t) => {
  const { base } = await setup(t);
  const res = await fetch(`${base}/api/tasks`);
  assert.equal(res.status, 401);
});

test('closing the browser does not stop a task, and the reply is filed in the library', async (t) => {
  let release = () => {};
  let held = false;
  const { app, call, base, cookie } = await setup(t, {
    hold: () => {
      held = true;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  });
  t.after(() => release());
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Brief', brief: 'HOST-TASK-TOKEN' });
  assert.equal(started.status, 200, started.text);
  const taskId = started.json.task.id;
  const convId = started.json.task.convId;
  await waitFor(() => held && app.runs.activeFor(convId));

  const stream = await fetch(`${base}/api/runs/${app.runs.activeFor(convId).id}/events`, { headers: { cookie: cookie() } });
  assert.equal(stream.status, 200);
  await stream.body.cancel();

  const run = app.runs.activeFor(convId);
  assert.ok(run);
  assert.equal(run.signal.aborted, false);
  const listed = await call('GET', '/api/tasks');
  assert.equal(listed.json.tasks.find((task) => task.id === taskId).status, 'running');

  release();
  await waitFor(() => {
    const task = app.tasks.get(taskId);
    return task && task.status === 'finished' && task.fileId;
  });
  const view = await call('GET', `/api/projects/${project.id}`);
  const file = view.json.project.library.find((item) => item.id === app.tasks.get(taskId).fileId);
  assert.equal(file.name, 'Brief.md');
  assert.equal(file.kind, 'artifact');
  const read = await call('GET', `/api/projects/${project.id}/library/${file.id}`);
  assert.match(read.json.text, /HOST-TASK-TOKEN/);

  const thread = await app.store.getConversation(convId);
  assert.equal(thread.settings.terminal, false);
});

test('stopping a task does not file a reply', async (t) => {
  let release = () => {};
  let held = false;
  const { app, call } = await setup(t, {
    hold: () => {
      held = true;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  });
  t.after(() => release());
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Pause', brief: 'Wait here.' });
  assert.equal(started.status, 200, started.text);
  const taskId = started.json.task.id;
  await waitFor(() => held);
  assert.equal((await call('POST', `/api/tasks/${taskId}/stop`)).status, 200);
  assert.equal(app.runs.activeFor(started.json.task.convId).signal.aborted, true);
  release();
  await waitFor(() => app.tasks.get(taskId).status === 'stopped');
  assert.equal(app.tasks.get(taskId).fileId, null);
  const view = await call('GET', `/api/projects/${project.id}`);
  assert.equal(view.json.project.library.length, 0);
});

test('a host restart continues a task that was still running', async (t) => {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5', 'claude-sonnet-5-5'] });
  const dir = tempDir();
  const provider = { id: 'p_claude0000', name: 'Claude', preset: 'custom', type: 'anthropic', baseUrl: fake.url, apiKey: 'test-key', extraModels: [] };
  const first = createApp({ dataDir: dir });
  first.store.config.providers.push(provider);
  await first.store.saveConfig();
  const project = await first.projects.create({ title: 'Hearing', instructions: 'Be brief.' });
  const started = await first.projects.addThread(project, { title: 'Resume me' });
  const conv = await first.store.getConversation(started.conversation.id);
  conv.messages.push({ id: 'm_resume0000000001', role: 'user', content: 'RESUME-TOKEN-PLEASE', at: Date.now() });
  await first.store.saveConversation(conv);
  const task = {
    id: 'k_resume000000000001',
    title: 'Resume me',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: 'RESUME-TOKEN-PLEASE',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  fs.writeFileSync(path.join(dir, 'tasks', `${task.id}.json`), JSON.stringify(task));
  await first.store.flush();
  await first.close();

  const second = createApp({ dataDir: dir });
  t.after(() => forgetModels(provider.id));
  t.after(fake.close);
  t.after(async () => {
    await second.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await second.tasks.ready;
  await waitFor(() => {
    const found = second.tasks.get(task.id);
    return found && found.status === 'finished' && found.fileId;
  });
  const text = fs.readFileSync(path.join(dir, 'library', project.id, second.tasks.get(task.id).fileId), 'utf8');
  assert.match(text, /RESUME-TOKEN-PLEASE/);
  assert.equal(second.runs.activeFor(conv.id), null);
});

test('deleting a project drops its tasks', async (t) => {
  let release = () => {};
  const { app, call } = await setup(t, {
    hold: () => new Promise((resolve) => {
      release = resolve;
    }),
  });
  t.after(() => release());
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Gone', brief: 'Do the thing.' });
  assert.equal(started.status, 200, started.text);
  const removed = await call('DELETE', `/api/projects/${project.id}`);
  assert.equal(removed.status, 200);
  assert.equal((await call('GET', '/api/tasks')).json.tasks.length, 0);
  assert.equal(app.tasks.get(started.json.task.id), null);
});

test('the Mac service is what keeps a task running after the browser closes', () => {
  const root = path.join(import.meta.dirname, '..');
  const install = fs.readFileSync(path.join(root, 'scripts', 'install-mac.sh'), 'utf8');
  const tunnel = fs.readFileSync(path.join(root, 'scripts', 'tunnel-mac.sh'), 'utf8');
  assert.match(install, /<key>KeepAlive<\/key>/);
  assert.match(install, /A task keeps running after you close the browser/);
  assert.match(tunnel, /tailscale serve --bg/);
  assert.match(tunnel, /A task keeps running on this Mac after you close the browser/);
});
