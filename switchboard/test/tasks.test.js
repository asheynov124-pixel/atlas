import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, tempDir, waitFor } from './helpers.js';

async function setup(t, { hold, reject } = {}) {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5', 'claude-sonnet-5-5'], hold, reject });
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

test('stopping an older task does not cancel the newer run', async (t) => {
  let calls = 0;
  let releaseSecond = () => {};
  let secondHeld = false;
  const { app, call } = await setup(t, {
    hold: () => {
      calls += 1;
      if (calls === 1) return undefined;
      secondHeld = true;
      return new Promise((resolve) => {
        releaseSecond = resolve;
      });
    },
  });
  t.after(() => releaseSecond());
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'First', brief: 'FIRST-TASK' });
  assert.equal(started.status, 200, started.text);
  const firstId = started.json.task.id;
  const convId = started.json.task.convId;
  await waitFor(() => app.tasks.get(firstId).status === 'finished' && app.tasks.get(firstId).fileId);
  const follow = await call('POST', `/api/conversations/${convId}/send`, { text: 'SECOND-TASK' });
  assert.equal(follow.status, 200, follow.text);
  await waitFor(() => secondHeld && app.runs.activeFor(convId));
  const listed = await call('GET', '/api/tasks');
  const first = listed.json.tasks.find((task) => task.id === firstId);
  const second = listed.json.tasks.find((task) => task.id !== firstId && task.convId === convId);
  assert.equal(first.live, false);
  assert.equal(first.status, 'finished');
  assert.equal(second.live, true);
  assert.equal((await call('POST', `/api/tasks/${firstId}/stop`)).status, 200);
  const newer = app.runs.activeFor(convId);
  assert.ok(newer);
  assert.equal(newer.signal.aborted, false);
  assert.equal(app.tasks.get(second.id).status, 'running');
  releaseSecond();
  await waitFor(() => app.tasks.get(second.id).status === 'finished' && app.tasks.get(second.id).fileId);
  assert.equal(app.tasks.get(firstId).status, 'finished');
  assert.ok(app.tasks.get(firstId).fileId);
});

test('a model error is a failed task and is not filed', async (t) => {
  const { app, call } = await setup(t, { reject: () => ({ status: 500, message: 'boom-failure' }) });
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Broken', brief: 'PROMPT-SHOULD-NOT-BE-THE-FAILURE' });
  assert.equal(started.status, 200, started.text);
  const taskId = started.json.task.id;
  await waitFor(() => app.tasks.get(taskId).status === 'failed');
  const task = app.tasks.get(taskId);
  assert.match(task.summary, /boom-failure/);
  assert.equal(task.summary.includes('PROMPT-SHOULD-NOT-BE-THE-FAILURE'), false);
  assert.equal(task.fileId, null);
  const view = await call('GET', `/api/projects/${project.id}`);
  assert.equal(view.json.project.library.length, 0);
});

test('filing a reply does not hide project changes that landed during the run', async (t) => {
  let release = () => {};
  let held = false;
  const { app, fake, call } = await setup(t, {
    hold: () => {
      if (held) return undefined;
      held = true;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  });
  t.after(() => release());
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Brief', brief: 'HOST-SEEN-TOKEN' });
  assert.equal(started.status, 200, started.text);
  await waitFor(() => held);
  const patched = await call('PATCH', `/api/projects/${project.id}`, { memory: 'MEMORY-DURING-RUN' });
  assert.equal(patched.status, 200, patched.text);
  release();
  await waitFor(() => app.tasks.get(started.json.task.id).status === 'finished');
  const conv = await app.store.getConversation(started.json.task.convId);
  const before = messageRequests(fake).length;
  const again = await app.engine.send(conv, { text: 'again' });
  await waitFor(() => again.done);
  const text = userTexts(messageRequests(fake)[before].body).at(-1);
  assert.match(text, /MEMORY-DURING-RUN/);
  assert.match(text, /again/);
});

test('a restarted turn keeps its tools and does not repeat work that already landed', async (t) => {
  const { app, fake, call } = await setup(t);
  const project = await createProject(call);
  const born = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Follow up', brief: 'Check the date.' });
  assert.equal(born.status, 200, born.text);
  await waitFor(() => !app.runs.activeFor(born.json.thread.id) && app.store.convCache.get(born.json.thread.id)?.messages.some((m) => m.role === 'assistant'));
  const host = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  const conv = await app.store.getConversation(host.json.thread.id);
  const current = app.projects.get(project.id);
  await app.projects.update(current, { memory: 'MEMORY-ALREADY' });
  await app.projects.addFile(current, { name: 'memo.md', text: 'The hearing is Friday.', kind: 'file', sourceThreadId: conv.id });
  conv.doc = { text: 'Already written.', version: 3, history: [], savedAt: Date.now(), lastBy: 'model' };
  conv.messages.push(
    { id: 'm_userlanded0000001', role: 'user', content: 'Do the landed work.', at: Date.now() },
    {
      id: 'm_assistantlanded01',
      role: 'assistant',
      content: '',
      stop: 'tool',
      at: Date.now(),
      toolCalls: [
        { id: 'toolu_mem', name: 'update_project_memory', input: { memory: 'MEMORY-ALREADY' } },
        { id: 'toolu_lib', name: 'save_to_library', input: { name: 'memo.md', content: 'The hearing is Friday.', kind: 'file' } },
        { id: 'toolu_th', name: 'start_thread', input: { title: 'Follow up', brief: 'Check the date.' } },
        { id: 'toolu_doc', name: 'write_document', input: { content: 'Already written.' } },
        { id: 'toolu_edit', name: 'edit_document', input: { old_text: 'Gone line', new_text: 'Already written.' } },
      ],
    },
  );
  await app.store.saveConversation(conv);
  const threadsBefore = app.projects.get(project.id).threads.length;
  const memosBefore = app.projects.get(project.id).library.filter((file) => file.name === 'memo.md').length;
  const revisionBefore = app.projects.get(project.id).revision;
  const task = {
    id: 'k_landed000000000001',
    title: 'Dates',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: 'Do the landed work.',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dropped: false,
  };
  app.tasks.cache.set(task.id, task);
  const before = messageRequests(fake).length;
  const resumed = await app.engine.continue(conv, task);
  await waitFor(() => resumed.done);
  const request = messageRequests(fake)[before];
  const names = (request.body.tools || []).map((tool) => tool.name);
  assert.ok(names.includes('write_document'));
  assert.ok(names.includes('edit_document'));
  assert.ok(names.includes('generate_image'));
  assert.ok(names.includes('generate_video'));
  assert.match(JSON.stringify(request.body.system || ''), /write_document/);
  assert.match(JSON.stringify(request.body.system || ''), /generate_image/);
  assert.equal(app.projects.get(project.id).threads.length, threadsBefore);
  assert.equal(app.projects.get(project.id).library.filter((file) => file.name === 'memo.md').length, memosBefore);
  assert.equal(app.projects.get(project.id).memory, 'MEMORY-ALREADY');
  assert.equal(conv.doc.version, 3);
  assert.equal(conv.doc.text, 'Already written.');
  assert.equal(app.projects.get(project.id).revision, revisionBefore + 1);
});

test('a resume does not start a second run if a message began while the model list loaded', async (t) => {
  const { app, call, provider } = await setup(t);
  const project = await createProject(call);
  const born = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  const conv = await app.store.getConversation(born.json.thread.id);
  conv.messages.push({ id: 'm_resumeoverlap0001', role: 'user', content: 'Still open.', at: Date.now() });
  await app.store.saveConversation(conv);
  const task = {
    id: 'k_overlap00000000001',
    title: 'Dates',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: 'Still open.',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dropped: false,
  };
  app.tasks.cache.set(task.id, task);

  let releaseModels = () => {};
  let releaseMessages = () => {};
  let modelHits = 0;
  const gated = await new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const pathName = req.url.split('?')[0];
      if (req.method === 'GET' && pathName === '/v1/models') {
        modelHits += 1;
        if (modelHits === 1) await new Promise((release) => {
          releaseModels = release;
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          data: [{ id: 'claude-opus-5-5', type: 'model', display_name: 'Opus', max_tokens: 32000, capabilities: { thinking: { types: { adaptive: { supported: true } } }, effort: { low: { supported: true }, high: { supported: true } } } }],
          has_more: false,
        }));
        return;
      }
      if (req.method === 'POST' && pathName === '/v1/messages') {
        await new Promise((release) => {
          releaseMessages = release;
        });
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        send('message_start', { type: 'message_start', message: { id: 'msg_overlap', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'done' } });
        send('content_block_stop', { type: 'content_block_stop', index: 0 });
        send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
        send('message_stop', { type: 'message_stop' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
  t.after(() => {
    releaseModels();
    releaseMessages();
    gated.close();
  });
  provider.baseUrl = `http://127.0.0.1:${gated.address().port}`;
  forgetModels(provider.id);

  const recovering = app.tasks.recover();
  await waitFor(() => modelHits >= 1);
  const sending = app.engine.send(conv, { text: 'NEWER-MESSAGE' });
  await waitFor(() => app.runs.activeFor(conv.id));
  const active = app.runs.activeFor(conv.id);
  releaseModels();
  await recovering;
  let running = 0;
  for (const run of app.runs.runs.values()) if (!run.done) running += 1;
  assert.equal(running, 1);
  assert.equal(app.runs.activeFor(conv.id).id, active.id);
  assert.equal(active.signal.aborted, false);
  assert.equal(app.tasks.get(task.id).status, 'stopped');
  releaseMessages();
  await waitFor(() => active.done);
  await sending;
});

test('a finished task files only the reply from the run that just finished', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const host = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  assert.equal(host.status, 200, host.text);
  const conv = await app.store.getConversation(host.json.thread.id);
  await waitFor(() => !app.runs.activeFor(conv.id));
  conv.messages.push({ id: 'm_olderreply0000001', role: 'assistant', content: 'OLDER-REPLY-SHOULD-NOT-FILE', stop: 'end', at: Date.now() });
  await app.store.saveConversation(conv);

  const empty = app.runs.start(conv.id);
  empty.replyFrom = conv.messages.length;
  conv.messages.push({ id: 'm_emptyfinal0000001', role: 'assistant', content: '   ', stop: 'end', at: Date.now() });
  const emptyTask = app.tasks.open(conv, empty);
  await app.tasks.settle(conv, empty);
  app.runs.finish(empty);
  assert.equal(app.tasks.get(emptyTask.id).status, 'finished');
  assert.equal(app.tasks.get(emptyTask.id).fileId, null);
  assert.equal(String(app.tasks.get(emptyTask.id).summary).includes('OLDER-REPLY-SHOULD-NOT-FILE'), false);

  const filled = app.runs.start(conv.id);
  filled.replyFrom = conv.messages.length;
  conv.messages.push({ id: 'm_thisreply00000001', role: 'assistant', content: 'THIS-RUN-REPLY', stop: 'end', at: Date.now() });
  const filledTask = app.tasks.open(conv, filled);
  await app.tasks.settle(conv, filled);
  app.runs.finish(filled);
  const saved = app.tasks.get(filledTask.id);
  assert.equal(saved.status, 'finished');
  assert.ok(saved.fileId);
  const read = await call('GET', `/api/projects/${project.id}/library/${saved.fileId}`);
  assert.equal(read.status, 200, read.text);
  assert.match(read.json.text, /THIS-RUN-REPLY/);
  assert.equal(read.json.text.includes('OLDER-REPLY-SHOULD-NOT-FILE'), false);
});

test('a library save failure leaves the task finished, and says the file is missing', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const original = app.projects.addFile.bind(app.projects);
  app.projects.addFile = async (record, fields) => {
    if (fields?.name === 'Broken.md') throw new Error('disk full');
    return original(record, fields);
  };
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Broken', brief: 'FILE-FAIL-TOKEN' });
  assert.equal(started.status, 200, started.text);
  const taskId = started.json.task.id;
  await waitFor(() => {
    const task = app.tasks.get(taskId);
    return task.status === 'failed' || task.status === 'finished';
  });
  const task = app.tasks.get(taskId);
  assert.equal(task.status, 'finished');
  assert.match(task.summary, /not saved to the library.*disk full/);
  assert.equal(task.fileId, null);
  const view = await call('GET', `/api/projects/${project.id}`);
  assert.equal(view.json.project.library.some((file) => file.name === 'Broken.md'), false);
});

test('a restarted report is not sent a second time', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const host = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  assert.equal(host.status, 200, host.text);
  await waitFor(() => !app.runs.activeFor(host.json.thread.id));
  const conv = await app.store.getConversation(host.json.thread.id);
  const current = app.projects.get(project.id);
  const coord = await app.store.getConversation(current.coordinatorId);
  const summary = 'The hearing is Friday.';
  const text = `Dates · Finished\n${summary}`;
  coord.messages.push({
    id: 'm_reportalready0001',
    role: 'user',
    content: text,
    report: { threadId: conv.id, threadTitle: 'Dates', status: 'finished' },
    at: Date.now(),
  });
  await app.store.saveConversation(coord);
  conv.messages.push(
    { id: 'm_userreport0000001', role: 'user', content: 'Report the date.', at: Date.now() },
    {
      id: 'm_assistantreport01',
      role: 'assistant',
      content: '',
      stop: 'tool',
      at: Date.now(),
      toolCalls: [{ id: 'toolu_rep', name: 'report_to_coordinator', input: { status: 'finished', summary } }],
    },
  );
  await app.store.saveConversation(conv);
  const resumed = await app.engine.continue(conv);
  await waitFor(() => resumed.done);
  const after = await app.store.getConversation(current.coordinatorId);
  const copies = after.messages.filter((message) => message.content === text);
  assert.equal(copies.length, 1);
  assert.equal(app.projects.get(project.id).inbox.length, 0);
  const result = conv.messages.find((message) => message.role === 'tool')?.results?.find((item) => item.callId === 'toolu_rep');
  assert.equal(result?.isError, false);
  assert.match(result?.output || '', /Reported to the coordinator as finished/);
});

test('a restart skips an edit only when that edit already landed', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const host = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  assert.equal(host.status, 200, host.text);
  await waitFor(() => !app.runs.activeFor(host.json.thread.id));
  const conv = await app.store.getConversation(host.json.thread.id);
  conv.doc = {
    text: 'Keep Friday. Also Friday.',
    version: 2,
    history: [{ text: 'Keep Monday. Also Friday.', version: 1, at: Date.now() }],
    savedAt: Date.now(),
    lastBy: 'model',
  };
  conv.messages.push(
    { id: 'm_useredit0000000001', role: 'user', content: 'Edit the date.', at: Date.now() },
    {
      id: 'm_assistantedit0001',
      role: 'assistant',
      content: '',
      stop: 'tool',
      at: Date.now(),
      toolCalls: [
        { id: 'toolu_landed', name: 'edit_document', input: { old_text: 'Monday', new_text: 'Friday' } },
        { id: 'toolu_delete', name: 'edit_document', input: { old_text: 'Tuesday', new_text: '' } },
        { id: 'toolu_elsewhere', name: 'edit_document', input: { old_text: 'Wednesday', new_text: 'Friday' } },
      ],
    },
  );
  await app.store.saveConversation(conv);
  const resumed = await app.engine.continue(conv);
  await waitFor(() => resumed.done);
  const results = conv.messages.find((message) => message.role === 'tool')?.results || [];
  const byId = Object.fromEntries(results.map((result) => [result.callId, result]));
  assert.equal(byId.toolu_landed.output, 'Edit applied.');
  assert.equal(byId.toolu_landed.isError, false);
  assert.match(byId.toolu_delete.output, /not found/);
  assert.equal(byId.toolu_delete.isError, true);
  assert.match(byId.toolu_elsewhere.output, /not found/);
  assert.equal(byId.toolu_elsewhere.isError, true);
  assert.equal(conv.doc.text, 'Keep Friday. Also Friday.');
  assert.equal(conv.doc.version, 2);
});

test('a restart does not finish a follow-up that was never saved, and does not file the same reply twice', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Brief', brief: 'HOST-TASK-TOKEN' });
  assert.equal(started.status, 200, started.text);
  const taskId = started.json.task.id;
  await waitFor(() => app.tasks.get(taskId).status === 'finished' && app.tasks.get(taskId).fileId);
  const first = app.tasks.get(taskId);
  const conv = await app.store.getConversation(first.convId);
  const libraryBefore = app.projects.get(project.id).library.length;
  const follow = {
    id: 'k_followup0000000001',
    title: 'Follow up',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: '',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    replyFrom: conv.messages.length,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dropped: false,
  };
  app.tasks.cache.set(follow.id, follow);
  await app.tasks.recover();
  assert.equal(app.tasks.get(follow.id).status, 'stopped');
  assert.equal(app.tasks.get(follow.id).fileId, null);
  assert.match(app.tasks.get(follow.id).summary, /before that reply was saved/);
  assert.equal(app.projects.get(project.id).library.length, libraryBefore);
  assert.equal(app.tasks.get(taskId).fileId, first.fileId);

  const again = {
    id: 'k_filedagain00000001',
    title: 'Brief',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: '',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    replyFrom: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dropped: false,
  };
  app.tasks.cache.set(again.id, again);
  await app.tasks.recover();
  assert.equal(app.tasks.get(again.id).status, 'finished');
  assert.equal(app.tasks.get(again.id).fileId, first.fileId);
  assert.equal(app.projects.get(project.id).library.length, libraryBefore);
});

test('a restarted turn does not generate another image or video, or run a shell command that already ran', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const host = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  assert.equal(host.status, 200, host.text);
  await waitFor(() => !app.runs.activeFor(host.json.thread.id));
  const conv = await app.store.getConversation(host.json.thread.id);
  conv.artifacts = [
    { id: 'art_img0000000000001', callId: 'toolu_img', key: 'call:toolu_img', kind: 'image', url: '/media/med_already.png', mediaId: 'med_already', alt: 'a hearing room', model: 'gpt-image-test', title: 'a hearing room' },
    { id: 'art_vid0000000000001', callId: 'toolu_vid', key: 'call:toolu_vid', kind: 'video', url: '/media/med_clip.mp4', mediaId: 'med_clip', alt: 'a hearing', model: 'grok-test', title: 'a hearing' },
  ];
  conv.messages.push(
    { id: 'm_usermedia00000001', role: 'user', content: 'Make the picture.', at: Date.now() },
    {
      id: 'm_assistmedia000001',
      role: 'assistant',
      content: '',
      stop: 'tool',
      at: Date.now(),
      toolCalls: [
        { id: 'toolu_img', name: 'generate_image', input: { prompt: 'a hearing room' } },
        { id: 'toolu_vid', name: 'generate_video', input: { prompt: 'a hearing' } },
        { id: 'toolu_cmd', name: 'run_terminal_command', input: { command: 'date', reason: 'Check the clock.' } },
      ],
    },
  );
  await app.store.saveConversation(conv);
  await app.store.appendAudit({ kind: 'ai_command', conversation: conv.id, callId: 'toolu_cmd', decision: 'approved', proposed: 'date', ran: 'date', exitCode: 0 });
  let commands = 0;
  app.terminal.runOnce = async () => {
    commands += 1;
    return { output: 'should not run', exitCode: 0, timedOut: false, stopped: false, durationMs: 0, cwd: '/' };
  };
  const resumed = await app.engine.continue(conv);
  await waitFor(() => resumed.done);
  assert.equal(commands, 0);
  assert.equal(app.runs.approvals.size, 0);
  assert.equal(conv.artifacts.length, 2);
  const results = conv.messages.find((message) => message.role === 'tool')?.results || [];
  const byId = Object.fromEntries(results.map((result) => [result.callId, result]));
  assert.match(byId.toolu_img.output, /med_already/);
  assert.equal(byId.toolu_img.isError, false);
  assert.match(byId.toolu_vid.output, /med_clip/);
  assert.equal(byId.toolu_vid.isError, false);
  assert.match(byId.toolu_cmd.output, /already ran/);
  assert.equal(byId.toolu_cmd.isError, false);
});

test('a library read failure is noted on that task and recovery continues', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const started = await call('POST', '/api/tasks', { projectId: project.id, title: 'Brief', brief: 'HOST-TASK-TOKEN' });
  assert.equal(started.status, 200, started.text);
  const taskId = started.json.task.id;
  await waitFor(() => app.tasks.get(taskId).status === 'finished' && app.tasks.get(taskId).fileId);
  const first = app.tasks.get(taskId);
  const conv = await app.store.getConversation(first.convId);
  const original = app.projects.readFile.bind(app.projects);
  app.projects.readFile = async (record, fileId) => {
    if (fileId === first.fileId) throw new Error('library unreadable');
    return original(record, fileId);
  };
  const broken = {
    id: 'k_readfail0000000001',
    title: 'Brief',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: '',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    replyFrom: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dropped: false,
  };
  const later = {
    id: 'k_latertask000000001',
    title: 'Later',
    projectId: project.id,
    convId: conv.id,
    runId: null,
    status: 'running',
    summary: '',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    replyFrom: conv.messages.length,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dropped: false,
  };
  app.tasks.cache.set(broken.id, broken);
  app.tasks.cache.set(later.id, later);
  await app.tasks.recover();
  assert.equal(app.tasks.get(broken.id).status, 'finished');
  assert.match(app.tasks.get(broken.id).summary, /library unreadable/);
  assert.equal(app.tasks.get(broken.id).fileId, null);
  assert.equal(app.tasks.get(later.id).status, 'stopped');
  assert.equal(app.runs.activeFor(conv.id), null);
});

test('a resumed command with no exit code is a failure', async (t) => {
  const { app, call } = await setup(t);
  const project = await createProject(call);
  const host = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Dates' });
  assert.equal(host.status, 200, host.text);
  await waitFor(() => !app.runs.activeFor(host.json.thread.id));
  const conv = await app.store.getConversation(host.json.thread.id);
  conv.messages.push(
    { id: 'm_usercmd0000000001', role: 'user', content: 'Check the clock.', at: Date.now() },
    {
      id: 'm_assistantcmd00001',
      role: 'assistant',
      content: '',
      stop: 'tool',
      at: Date.now(),
      toolCalls: [{ id: 'toolu_cmd', name: 'run_terminal_command', input: { command: 'date', reason: 'Check the clock.' } }],
    },
  );
  await app.store.saveConversation(conv);
  await app.store.appendAudit({
    kind: 'ai_command',
    conversation: conv.id,
    callId: 'toolu_cmd',
    decision: 'approved',
    proposed: 'date',
    ran: 'date',
    exitCode: null,
    timedOut: true,
  });
  let commands = 0;
  app.terminal.runOnce = async () => {
    commands += 1;
    return { output: 'should not run', exitCode: 0, timedOut: false, stopped: false, durationMs: 0, cwd: '/' };
  };
  const resumed = await app.engine.continue(conv);
  await waitFor(() => resumed.done);
  assert.equal(commands, 0);
  assert.equal(app.runs.approvals.size, 0);
  const result = conv.messages.find((message) => message.role === 'tool')?.results?.find((item) => item.callId === 'toolu_cmd');
  assert.match(result?.output || '', /already ran/);
  assert.equal(result?.isError, true);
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

function messageRequests(fake) {
  return fake.requests.filter((req) => req.method === 'POST' && req.url.split('?')[0] === '/v1/messages');
}

function userTexts(body) {
  return (body.messages || []).filter((message) => message.role === 'user').map((message) => {
    if (typeof message.content === 'string') return message.content;
    if (Array.isArray(message.content)) return message.content.map((block) => block.text || '').join('\n');
    return '';
  });
}
