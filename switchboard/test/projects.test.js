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
  return { app, fake, call, dir, base, provider };
}

function messageRequests(fake) {
  return fake.requests.filter((req) => req.method === 'POST' && req.url.split('?')[0] === '/v1/messages');
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((block) => block.text || '').join('\n');
  return '';
}

function userTexts(body) {
  return (body.messages || []).filter((m) => m.role === 'user').map((m) => textOf(m.content));
}

async function createProject(call, fields = {}) {
  const res = await call('POST', '/api/projects', { title: 'Hearing', instructions: 'INSTR-TOKEN-BRIEF', ...fields });
  assert.equal(res.status, 200, res.text);
  return res.json.project;
}

test('projects require a sign-in', async (t) => {
  const { base } = await setup(t);
  const res = await fetch(`${base}/api/projects`);
  assert.equal(res.status, 401);
});

test('a project is a coordinator conversation on the same store', async (t) => {
  const { app, call, dir } = await setup(t);
  const project = await createProject(call);
  const meta = app.store.listConversations().find((c) => c.id === project.coordinatorId);
  assert.equal(meta.projectId, project.id);
  assert.equal(meta.projectRole, 'coordinator');
  assert.equal(meta.kind, 'chat');
  assert.equal(fs.existsSync(path.join(dir, 'conversations', `${project.coordinatorId}.json`)), true);
  assert.equal(fs.existsSync(path.join(dir, 'projects', `${project.id}.json`)), true);

  const removed = await call('DELETE', `/api/conversations/${project.coordinatorId}`);
  assert.equal(removed.status, 409);
  assert.equal((await call('GET', `/api/projects/${project.id}`)).status, 200);

  const gone = await call('DELETE', `/api/projects/${project.id}`);
  assert.equal(gone.status, 200);
  assert.equal(fs.existsSync(path.join(dir, 'conversations', `${project.coordinatorId}.json`)), false);
  assert.equal(app.store.listConversations().some((c) => c.id === project.coordinatorId), false);
});

test('threads read the shared instructions and memory, and a later change shows up once', async (t) => {
  const { app, fake, call } = await setup(t);
  const project = await createProject(call);
  await call('PATCH', `/api/projects/${project.id}`, { memory: 'MEMORY-TOKEN-VENUE' });
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates', brief: 'What do we know?' });
  assert.equal(started.status, 200);
  const threadId = started.json.thread.id;
  await waitFor(() => !app.runs.activeFor(threadId) && app.store.convCache.get(threadId)?.messages.some((m) => m.role === 'assistant'));

  const first = messageRequests(fake).at(-1);
  const firstUser = userTexts(first.body)[0];
  assert.match(firstUser, /INSTR-TOKEN-BRIEF/);
  assert.match(firstUser, /MEMORY-TOKEN-VENUE/);
  assert.doesNotMatch(first.body.system, /INSTR-TOKEN-BRIEF/);
  assert.doesNotMatch(first.body.system, /MEMORY-TOKEN-VENUE/);
  assert.ok(first.body.tools.some((tool) => tool.name === 'report_to_coordinator'));
  assert.equal(first.body.tools.some((tool) => tool.name === 'start_thread'), false);

  const before = messageRequests(fake).length;
  const again = await app.engine.send(await app.store.getConversation(threadId), { text: 'again' });
  await waitFor(() => again.done);
  const second = messageRequests(fake)[before];
  assert.equal(userTexts(second.body).at(-1), 'again');
});

test('a thread updates the memory, files it, and reports back into the coordinator', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Memo' });
  const threadId = started.json.thread.id;
  const conv = await app.store.getConversation(threadId);

  await waitForRun(app, conv, { text: 'memory: MEMORY-TOKEN-UPDATED' });
  assert.equal(app.projects.get(project.id).memory, 'MEMORY-TOKEN-UPDATED');

  await waitForRun(app, conv, { text: 'library: memo.md | The hearing is Friday.' });
  const view = await call('GET', `/api/projects/${project.id}`);
  const file = view.json.project.library.find((item) => item.name === 'memo.md');
  assert.equal(file.kind, 'artifact');
  const read = await call('GET', `/api/projects/${project.id}/library/${file.id}`);
  assert.equal(read.json.text, 'The hearing is Friday.');
  const stored = fs.readFileSync(path.join(app.store.dir, 'projects', `${project.id}.json`), 'utf8');
  assert.equal(stored.includes('The hearing is Friday.'), false);

  await waitForRun(app, conv, { text: 'report: finished | The memo is in the library.' });
  const after = await call('GET', `/api/projects/${project.id}`);
  assert.ok(after.json.overview.finished.some((thread) => thread.id === threadId));
  assert.equal(after.json.overview.running.some((thread) => thread.id === threadId), false);
  const coord = await app.store.getConversation(project.coordinatorId);
  const report = coord.messages.find((m) => m.report);
  assert.equal(report.report.status, 'finished');
  assert.match(report.content, /The memo is in the library/);

  const other = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Follow up', brief: 'Read the memory.' });
  await waitFor(() => {
    const conv = app.store.convCache.get(other.json.thread.id);
    return conv?.messages.some((m) => m.sent?.includes('MEMORY-TOKEN-UPDATED')) && !app.runs.activeFor(other.json.thread.id);
  });
});

test('the coordinator can start a thread, and two threads run side by side', async (t) => {
  let release = () => {};
  let posts = 0;
  let overlap = false;
  const ids = {};
  const { app, call } = await setup(t, {
    hold: async (body) => {
      const last = userTexts(body).at(-1) || '';
      if (!last.endsWith('alpha') && !last.endsWith('beta')) return;
      posts += 1;
      if (posts === 1) await new Promise((resolve) => (release = resolve));
      else overlap = Boolean(app.runs.activeFor(ids.a) && app.runs.activeFor(ids.b));
    },
  });
  t.after(() => release());
  const project = await createProject(call);
  const coord = await app.store.getConversation(project.coordinatorId);
  await waitForRun(app, coord, { text: 'thread: Hearing prep | Check the date.' });
  const born = app.projects.get(project.id).threads[0];
  assert.ok(born);
  await waitFor(() => !app.runs.activeFor(born.id) && app.store.convCache.get(born.id)?.messages.some((m) => m.role === 'assistant'));
  assert.match(app.store.convCache.get(born.id).messages.find((m) => m.role === 'user').content, /Check the date/);

  const a = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Alpha' });
  const b = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Beta' });
  ids.a = a.json.thread.id;
  ids.b = b.json.thread.id;
  const [first, second] = await Promise.all([
    call('POST', `/api/conversations/${ids.a}/send`, { text: 'alpha' }),
    call('POST', `/api/conversations/${ids.b}/send`, { text: 'beta' }),
  ]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  await waitFor(() => overlap);
  release();
  await waitFor(() => !app.runs.activeFor(ids.a) && !app.runs.activeFor(ids.b));
});

test('a thread the coordinator starts does not get the terminal, even when the global switch is on', async (t) => {
  const { app, fake, call } = await setup(t);
  assert.equal(app.store.settings.terminal.aiEnabled, true);
  const project = await createProject(call);
  const coord = await app.store.getConversation(project.coordinatorId);
  await waitForRun(app, coord, { text: 'thread: Dates | Check the calendar.' });
  const born = app.projects.get(project.id).threads[0];
  await waitFor(() => !app.runs.activeFor(born.id) && app.store.convCache.get(born.id)?.messages.some((m) => m.role === 'assistant'));
  const thread = await app.store.getConversation(born.id);
  assert.equal(thread.settings.terminal, false);
  const request = messageRequests(fake).find((req) => (userTexts(req.body).at(-1) || '').endsWith('Check the calendar.'));
  assert.equal((request.body.tools || []).some((tool) => tool.name === 'run_terminal_command'), false);
});

test('the overview lists finished, running, and waiting, including a command that needs approval', async (t) => {
  const { app, call } = await setup(t);
  t.after(() => {
    for (const [id] of app.runs.approvals) app.runs.resolveApproval(id, { decision: 'deny' });
  });
  const project = await createProject(call);
  const running = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Still going' });
  const done = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Done' });
  const paused = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Needs a decision' });
  await call('PATCH', `/api/projects/${project.id}/threads/${done.json.thread.id}`, { status: 'finished', summary: 'Filed.' });
  await call('PATCH', `/api/projects/${project.id}/threads/${paused.json.thread.id}`, { status: 'waiting', waitingOn: 'Which date should we use?' });
  const view = await call('GET', `/api/projects/${project.id}`);
  assert.deepEqual(view.json.overview.finished.map((thread) => thread.id), [done.json.thread.id]);
  assert.ok(view.json.overview.running.some((thread) => thread.id === running.json.thread.id));
  assert.equal(view.json.overview.waiting[0].waitingOn, 'Which date should we use?');

  const armed = await call('PATCH', `/api/conversations/${running.json.thread.id}`, { settings: { terminal: true } });
  assert.equal(armed.status, 200);
  const approval = await call('POST', `/api/conversations/${running.json.thread.id}/send`, { text: 'run: echo hi' });
  assert.equal(approval.status, 200);
  await waitFor(() => [...app.runs.approvals.values()].some((pending) => pending.run.convId === running.json.thread.id));
  const live = await call('GET', `/api/projects/${project.id}`);
  const waiting = live.json.overview.waiting.find((thread) => thread.id === running.json.thread.id);
  assert.match(waiting.waitingOn, /approval/);
  assert.equal(live.json.overview.running.some((thread) => thread.id === running.json.thread.id), false);
  for (const [id, pending] of app.runs.approvals) {
    if (pending.run.convId === running.json.thread.id) app.runs.resolveApproval(id, { decision: 'deny' });
  }
  await waitFor(() => !app.runs.activeFor(running.json.thread.id));
});

test('a deleted project stays deleted after a running thread finishes', async (t) => {
  let release = () => {};
  let held = false;
  const { app, call, dir } = await setup(t, {
    hold: () => {
      held = true;
      return new Promise((resolve) => (release = resolve));
    },
  });
  t.after(() => release());
  const project = await createProject(call);
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Held', brief: 'Wait here.' });
  assert.equal(started.status, 200);
  const threadId = started.json.thread.id;
  await waitFor(() => held && app.runs.activeFor(threadId));
  const conv = app.store.convCache.get(threadId);
  const record = app.projects.get(project.id);
  const removed = await call('DELETE', `/api/projects/${project.id}`);
  assert.equal(removed.status, 200);
  await app.projects.save(record);
  await app.store.saveConversation(conv);
  release();
  await waitFor(() => !app.runs.activeFor(threadId));
  assert.equal(fs.existsSync(path.join(dir, 'conversations', `${threadId}.json`)), false);
  assert.equal(fs.existsSync(path.join(dir, 'conversations', `${project.coordinatorId}.json`)), false);
  assert.equal(fs.existsSync(path.join(dir, 'projects', `${project.id}.json`)), false);
  assert.equal(app.projects.get(project.id), null);
  assert.equal(app.store.listConversations().some((c) => c.projectId === project.id), false);
  assert.equal((await call('GET', `/api/projects/${project.id}`)).status, 404);
});

test('a send that is refused leaves a waiting thread waiting', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Paused' });
  const threadId = started.json.thread.id;
  await call('PATCH', `/api/projects/${project.id}/threads/${threadId}`, { status: 'waiting', waitingOn: 'Which Friday?' });

  assert.equal((await call('POST', `/api/conversations/${threadId}/send`, { text: '   ' })).status, 400);
  assert.equal((await call('POST', `/api/conversations/${threadId}/send`, { text: 'x'.repeat(400_001) })).status, 400);
  const providers = app.store.config.providers.splice(0);
  assert.equal((await call('POST', `/api/conversations/${threadId}/send`, { text: 'hello' })).status, 400);
  app.store.config.providers.push(...providers);

  const still = await call('GET', `/api/projects/${project.id}`);
  assert.equal(still.json.overview.waiting.find((thread) => thread.id === threadId).waitingOn, 'Which Friday?');

  const accepted = await call('POST', `/api/conversations/${threadId}/send`, { text: 'hello' });
  assert.equal(accepted.status, 200);
  await waitFor(() => !app.runs.activeFor(threadId));
  const after = await call('GET', `/api/projects/${project.id}`);
  assert.equal(after.json.overview.waiting.some((thread) => thread.id === threadId), false);
  assert.ok(after.json.overview.running.some((thread) => thread.id === threadId));
});

test('a report queued while the coordinator reply is finishing still reaches the transcript', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  const thread = await app.store.getConversation(started.json.thread.id);
  const coord = await app.store.getConversation(project.coordinatorId);
  const original = app.store.saveConversation.bind(app.store);
  let savesAfterReply = 0;
  let injected = false;
  app.store.saveConversation = (conv, opts) => {
    const writing = original(conv, opts);
    const finishing = conv.id === coord.id && app.runs.activeFor(coord.id) && conv.messages.some((message) => message.role === 'assistant');
    if (!finishing) return writing;
    savesAfterReply += 1;
    // The first save stores the reply. The next one is the run's own save,
    // after the inbox was already flushed and before the run is marked done.
    if (savesAfterReply !== 2) return writing;
    return writing.then(async () => {
      injected = true;
      const result = await app.projects.runTool(thread, { id: 'r_thread' }, {
        id: 'tool_report',
        name: 'report_to_coordinator',
        input: { status: 'finished', summary: 'The date is Friday.' },
      });
      assert.equal(result.isError, false);
      assert.match(result.output, /mid-reply/);
      assert.equal(app.projects.get(project.id).inbox.length, 1);
    });
  };

  const run = await app.engine.send(coord, { text: 'hello' });
  await waitFor(() => {
    const fresh = app.store.convCache.get(coord.id);
    return injected && run.done && fresh?.messages.some((message) => message.report) && app.projects.get(project.id).inbox.length === 0;
  });
  const report = app.store.convCache.get(coord.id).messages.find((message) => message.report);
  assert.equal(report.report.status, 'finished');
  assert.match(report.content, /The date is Friday/);
  const view = await call('GET', `/api/projects/${project.id}`);
  assert.ok(view.json.overview.finished.some((item) => item.id === thread.id));
});

test('a cache miss after the coordinator is unpinned still has the flushed report', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  const thread = await app.store.getConversation(started.json.thread.id);
  const coord = await app.store.getConversation(project.coordinatorId);
  const originalSave = app.store.saveConversation.bind(app.store);
  const originalProjectSave = app.projects.save.bind(app.projects);
  let savesAfterReply = 0;
  let injected = false;
  let seenDuringFlush = null;
  app.store.saveConversation = (conv, opts) => {
    const writing = originalSave(conv, opts);
    const finishing = conv.id === coord.id && app.runs.activeFor(coord.id) && conv.messages.some((message) => message.role === 'assistant');
    if (!finishing) return writing;
    savesAfterReply += 1;
    if (savesAfterReply !== 2) return writing;
    return writing.then(async () => {
      injected = true;
      const result = await app.projects.runTool(thread, { id: 'r_thread' }, {
        id: 'tool_report',
        name: 'report_to_coordinator',
        input: { status: 'finished', summary: 'The date is Friday.' },
      });
      assert.equal(result.isError, false);
      assert.equal(app.projects.get(project.id).inbox.length, 1);
    });
  };
  app.projects.save = (record) => {
    const writing = originalProjectSave(record);
    if (!injected || record.id !== project.id || record.inbox.length !== 0 || seenDuringFlush) return writing;
    return writing.then(async () => {
      while (app.store.convCache.size <= 200) app.store.createConversation({ kind: 'chat', title: 'pad' });
      const pad = app.store.createConversation({ kind: 'chat', title: 'pad-disk' });
      await originalSave(pad);
      app.store.convCache.delete(pad.id);
      await app.store.getConversation(pad.id);
      seenDuringFlush = await app.store.getConversation(coord.id);
    });
  };

  const run = await app.engine.send(coord, { text: 'hello' });
  await waitFor(() => run.done && seenDuringFlush && !app.store.pinned?.has(coord.id));
  assert.ok(seenDuringFlush.messages.some((message) => message.report));
  await app.store.saveConversation(seenDuringFlush);
  await app.store.flush();
  app.store.convCache.delete(coord.id);
  const reloaded = await app.store.getConversation(coord.id);
  const report = reloaded.messages.find((message) => message.report);
  assert.ok(report);
  assert.match(report.content, /The date is Friday/);
  const view = await call('GET', `/api/projects/${project.id}`);
  assert.ok(view.json.overview.finished.some((item) => item.id === thread.id));
});

test('the library accepts a file from the owner and refuses an empty one', async (t) => {
  const { call, dir } = await setup(t);
  const project = await createProject(call);
  const empty = await call('POST', `/api/projects/${project.id}/library`, { name: 'empty.md', text: '   ' });
  assert.equal(empty.status, 400);
  const added = await call('POST', `/api/projects/${project.id}/library`, { name: 'notes.md', text: 'Bring the file.', kind: 'file' });
  assert.equal(added.status, 200);
  assert.equal(fs.readFileSync(path.join(dir, 'library', project.id, added.json.file.id), 'utf8'), 'Bring the file.');
  const removed = await call('DELETE', `/api/projects/${project.id}/library/${added.json.file.id}`);
  assert.equal(removed.status, 200);
  assert.equal((await call('GET', `/api/projects/${project.id}/library/${added.json.file.id}`)).status, 404);
});

function waitForRun(app, conv, body) {
  return (async () => {
    const run = await app.engine.send(conv, body);
    await waitFor(() => run.done);
    return run;
  })();
}
