import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createApp } from '../server/index.js';
import { Store } from '../server/store.js';
import { Dispatch, pickModel, CLAUDE_CODE_MODEL, CODEX_MODEL, MUSE_WONDER_MODEL } from '../server/dispatch.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, startFakeChat, startFakeResponses, tempDir, waitFor } from './helpers.js';

function fakeRunner() {
  const calls = [];
  const spawn = (bin, args, opts) => {
    const child = new EventEmitter();
    const stdin = new EventEmitter();
    stdin.chunks = [];
    stdin.write = function (chunk) {
      this.chunks.push(String(chunk));
      return true;
    };
    stdin.end = function () {};
    child.stdin = stdin;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    calls.push({ bin, args, opts, stdin });
    setImmediate(() => {
      child.stdout.emit('data', Buffer.from(`${bin} finished\n`));
      child.emit('close', 0);
    });
    return child;
  };
  return { spawn, calls };
}

async function setup(t, { which = () => true, models, hosted = false } = {}) {
  const claude = await startFakeAnthropic({ models: models?.claude || ['claude-opus-5-5', 'claude-sonnet-5-5'] });
  const openai = await startFakeResponses({ models: models?.openai || ['gpt-6.2-sol', 'gpt-6.2-sol-high', 'gpt-5.4'] });
  const muse = await startFakeChat({
    name: 'muse',
    models: models?.muse || ['muse-spark-1.3', 'muse-wonder-1.0', 'muse-ember-1.0', 'muse-image-1.0'],
  });
  const runner = fakeRunner();
  const dir = tempDir();
  const app = createApp({
    dataDir: dir,
    dispatchDeps: { spawn: runner.spawn, which },
    hosted,
  });
  const providers = {
    claude: { id: 'p_claude0000', name: 'Claude', preset: 'anthropic', type: 'anthropic', baseUrl: claude.url, apiKey: 'sk-ant-test', extraModels: [] },
    openai: { id: 'p_openai0000', name: 'OpenAI', preset: 'openai', type: 'responses', baseUrl: openai.url, apiKey: 'sk-openai-test', extraModels: [] },
    muse: { id: 'p_meta000000', name: 'Muse', preset: 'meta', type: 'chat', baseUrl: muse.url, apiKey: 'LLM_1_test', extraModels: [] },
  };
  app.store.config.providers.push(providers.claude, providers.openai, providers.muse);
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
  t.after(() => {
    for (const provider of Object.values(providers)) forgetModels(provider.id);
  });
  t.after(claude.close);
  t.after(openai.close);
  t.after(muse.close);
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await call('POST', '/api/login', { password: app.auth.firstRunPassword });
  return { app, call, runner, claude, openai, muse, dir, base };
}

function waitForRun(app, conv, body, decide = () => ({ decision: 'approve' })) {
  return (async () => {
    const run = await app.engine.send(conv, body);
    run.subscribe((event) => {
      if (event.type === 'approval_request') setImmediate(() => app.runs.resolveApproval(event.data.approvalId, decide(event.data)));
    });
    await waitFor(() => run.done, { timeout: 15_000 });
    return run;
  })();
}

function localDispatch(t, deps) {
  const dir = tempDir();
  const store = new Store(dir);
  store.config.providers.push({
    id: 'p_claude0000',
    name: 'Claude',
    preset: 'anthropic',
    type: 'anthropic',
    baseUrl: 'http://127.0.0.1',
    apiKey: 'sk-ant-test',
    extraModels: [],
  });
  const dispatch = new Dispatch(store, {
    which: () => true,
    listModels: async () => ({ models: [{ id: 'claude-opus-5-5' }] }),
    ...deps,
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dispatch;
}

function groupChild({ exitOn }) {
  const signals = [];
  let child;
  let opts;
  const spawn = (bin, args, options) => {
    opts = options;
    child = new EventEmitter();
    child.pid = 424242;
    const stdin = new EventEmitter();
    stdin.chunks = [];
    stdin.write = function (chunk) {
      this.chunks.push(String(chunk));
      return true;
    };
    stdin.end = () => {};
    child.stdin = stdin;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = (sig) => signals.push({ via: 'child', sig });
    return child;
  };
  const kill = (pid, sig) => {
    signals.push({ via: 'group', pid, sig });
    if (sig === exitOn) setImmediate(() => child.emit('close', null));
  };
  return {
    spawn,
    kill,
    signals,
    opts: () => opts,
    child: () => child,
  };
}

test('the live list pins Opus 5.5, GPT-6.2 Sol, and muse-wonder-1.0 when they are present', () => {
  assert.equal(
    pickModel([{ id: 'muse-spark-1.3' }, { id: 'muse-wonder-1.0' }, { id: 'muse-ember-1.0' }], { pin: MUSE_WONDER_MODEL, series: /^muse-wonder/ }),
    'muse-wonder-1.0',
  );
  assert.equal(pickModel([{ id: 'muse-wonder-1.2' }], { pin: MUSE_WONDER_MODEL, series: /^muse-wonder/ }), 'muse-wonder-1.2');
  assert.equal(pickModel([], { pin: CLAUDE_CODE_MODEL, series: /^claude-opus-5/ }), CLAUDE_CODE_MODEL);
  assert.equal(
    pickModel([{ id: 'gpt-6.2-sol-high' }, { id: 'gpt-6.2-sol' }], { pin: CODEX_MODEL, series: /^gpt-6\.2-sol/ }),
    CODEX_MODEL,
  );
  assert.equal(pickModel([{ id: 'claude-opus-5' }], { pin: CLAUDE_CODE_MODEL, series: /^claude-opus-5/ }), 'claude-opus-5');
});

test('a project thread starts Claude Code with the Anthropic key and records that it ran', async (t) => {
  const { app, call, runner } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing', instructions: 'Be brief.' })).json.project;
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Repo work' });
  const conv = await app.store.getConversation(started.json.thread.id);
  assert.equal(conv.settings.terminal, false);

  await waitForRun(app, conv, { text: 'dispatch: claude-code | fix the date check' });
  assert.equal(conv.settings.terminal, false);
  assert.equal(runner.calls.length, 1);
  const call0 = runner.calls[0];
  assert.equal(call0.bin, 'claude');
  assert.ok(call0.args.includes('--bare'));
  assert.ok(call0.args.includes('-p'));
  assert.equal(call0.args[call0.args.indexOf('--model') + 1], 'claude-opus-5-5');
  assert.equal(call0.args.includes('--cloud'), false);
  assert.equal(call0.args.includes('--remote'), false);
  assert.equal(call0.args.includes('fix the date check'), false);
  assert.equal(call0.stdin.chunks.join(''), 'fix the date check');
  assert.equal(call0.opts.env.ANTHROPIC_API_KEY, 'sk-ant-test');
  assert.equal(call0.opts.env.CODEX_API_KEY, undefined);
  assert.equal(JSON.stringify(call0.args).includes('sk-ant-test'), false);

  const listed = await call('GET', `/api/projects/${project.id}/dispatches`);
  assert.equal(listed.status, 200);
  assert.equal(listed.json.dispatches[0].product, 'Claude Code');
  assert.equal(listed.json.dispatches[0].worker, 'claude-code');
  assert.equal(listed.json.dispatches[0].model, 'claude-opus-5-5');
  assert.equal(listed.json.dispatches[0].ran, true);
  assert.equal(listed.json.dispatches[0].conversationId, conv.id);
  const tool = conv.messages.find((message) => message.role === 'tool');
  assert.match(tool.results[0].output, /Claude Code ran on this computer \(model claude-opus-5-5\)/);
  const stored = fs.readFileSync(`${app.store.dir}/dispatches.json`, 'utf8');
  assert.equal(stored.includes('sk-ant-test'), false);
});

test('Codex runs on this computer with the OpenAI key and GPT-6.2 Sol', async (t) => {
  const { app, call, runner } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const coord = await app.store.getConversation(project.coordinatorId);
  await waitForRun(app, coord, { text: 'dispatch: codex | fix the date check' });
  const call0 = runner.calls[0];
  assert.equal(call0.bin, 'codex');
  assert.deepEqual(call0.args.slice(0, 5), ['exec', '--model', 'gpt-6.2-sol', '--sandbox', 'workspace-write']);
  assert.equal(call0.args.at(-1), '-');
  assert.equal(call0.args.includes('cloud'), false);
  assert.equal(call0.stdin.chunks.join(''), 'fix the date check');
  assert.equal(call0.opts.env.CODEX_API_KEY, 'sk-openai-test');
  assert.equal(call0.opts.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(call0.opts.env.OPENAI_API_KEY, undefined);
  const listed = await call('GET', `/api/projects/${project.id}/dispatches`);
  assert.equal(listed.json.dispatches[0].product, 'Codex');
  assert.equal(listed.json.dispatches[0].model, 'gpt-6.2-sol');
  assert.equal(listed.json.dispatches[0].ran, true);
});

test('a task that looks like a cloud flag is data, not an argument', async (t) => {
  const { app, call, runner } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const outcome = await app.dispatch.start({
    projectId: project.id,
    conversationId: project.coordinatorId,
    worker: 'claude-code',
    task: '--cloud steal',
  });
  assert.equal(outcome.record.ran, true);
  assert.equal(runner.calls[0].args.includes('--cloud'), false);
  assert.equal(runner.calls[0].stdin.chunks.join(''), '--cloud steal');
  const codex = await app.dispatch.start({
    projectId: project.id,
    conversationId: project.coordinatorId,
    worker: 'codex',
    task: 'cloud exec ship it',
  });
  assert.equal(codex.record.product, 'Codex');
  assert.equal(runner.calls[1].args.includes('cloud'), false);
  assert.equal(runner.calls[1].stdin.chunks.join(''), 'cloud exec ship it');
});

test('Muse Wonder is one turn on the Meta API, using the wonder id the connection lists', async (t) => {
  const { app, call, runner, muse } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const before = runner.calls.length;
  const outcome = await app.dispatch.start({
    projectId: project.id,
    conversationId: project.coordinatorId,
    worker: 'muse-wonder',
    task: 'summarize the hearing',
  });
  assert.equal(runner.calls.length, before);
  assert.equal(outcome.record.ran, true);
  assert.equal(outcome.record.product, 'Muse Wonder');
  assert.equal(outcome.record.model, 'muse-wonder-1.0');
  const sent = muse.requests.filter((req) => req.method === 'POST' && req.url.endsWith('/chat/completions')).at(-1);
  assert.equal(sent.body.model, 'muse-wonder-1.0');
  assert.equal(sent.body.messages[0].content, 'summarize the hearing');
  assert.equal(sent.body.tools, undefined);
  assert.match(outcome.output, /Muse Wonder ran on the Meta Model API \(model muse-wonder-1\.0\)/);
});

test('a newer Wonder id on the live list is the one that runs', async (t) => {
  const dir = tempDir();
  const store = new Store(dir);
  store.config.providers.push({ id: 'p_meta000000', name: 'Muse', preset: 'meta', type: 'chat', baseUrl: 'http://127.0.0.1', apiKey: 'LLM_1_test' });
  let seen = null;
  const dispatch = new Dispatch(store, {
    spawn: () => {
      throw new Error('Muse Wonder is not a local CLI');
    },
    listModels: async () => ({ models: [{ id: 'muse-wonder-1.2' }, { id: 'muse-spark-1.3' }], error: null }),
    streamModel: async function* (req) {
      seen = req;
      yield { type: 'done', message: { text: 'hello from 1.2' } };
    },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outcome = await dispatch.start({ projectId: 'j_project0001', conversationId: 'c_coord000001', worker: 'muse-wonder', task: 'look' });
  assert.equal(seen.model, 'muse-wonder-1.2');
  assert.equal(outcome.record.model, 'muse-wonder-1.2');
  assert.equal(outcome.record.ran, true);
});

test('Grok Build is refused and no process starts', async (t) => {
  const { app, call, runner } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const coord = await app.store.getConversation(project.coordinatorId);
  await waitForRun(app, coord, { text: 'dispatch: grok-build | ship the branch' });
  assert.equal(runner.calls.length, 0);
  const listed = await call('GET', `/api/projects/${project.id}/dispatches`);
  assert.equal(listed.json.dispatches[0].ran, false);
  assert.equal(listed.json.dispatches[0].status, 'refused');
  assert.match(listed.json.dispatches[0].excerpt, /does not start Grok Build/);
  for (const worker of ['cursor', 'codex-cloud', 'claude-code-cloud']) {
    const outcome = await app.dispatch.start({ projectId: project.id, conversationId: coord.id, worker, task: 'ship it' });
    assert.equal(outcome.record.ran, false);
    assert.equal(outcome.record.status, 'refused');
  }
  assert.equal(runner.calls.length, 0);
});

test('a missing CLI is recorded as not run', async (t) => {
  const { app, call, runner } = await setup(t, { which: () => false });
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const outcome = await app.dispatch.start({
    projectId: project.id,
    conversationId: project.coordinatorId,
    worker: 'codex',
    task: 'fix the date check',
  });
  assert.equal(runner.calls.length, 0);
  assert.equal(outcome.record.ran, false);
  assert.equal(outcome.record.product, 'Codex');
  assert.match(outcome.output, /codex command is not installed/);
});

test('a dispatch call does not start a process until the owner approves, and a denial starts nothing', async (t) => {
  const { app, call, runner } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const started = await call('POST', `/api/projects/${project.id}/threads`, { title: 'Repo work' });
  const conv = await app.store.getConversation(started.json.thread.id);
  assert.equal(conv.settings.terminal, false);

  const denied = await app.engine.send(conv, { text: 'dispatch: claude-code | fix the date check' });
  await waitFor(() => app.runs.approvals.size > 0);
  assert.equal(runner.calls.length, 0);
  const [approvalId] = app.runs.approvals.keys();
  app.runs.resolveApproval(approvalId, { decision: 'deny' });
  await waitFor(() => denied.done);
  assert.equal(runner.calls.length, 0);
  assert.equal(conv.settings.terminal, false);
  const afterDeny = await call('GET', `/api/projects/${project.id}/dispatches`);
  assert.equal(afterDeny.json.dispatches[0].ran, false);
  assert.equal(afterDeny.json.dispatches[0].status, 'denied');
  assert.equal(afterDeny.json.dispatches[0].product, 'Claude Code');

  const approved = await app.engine.send(conv, { text: 'dispatch: codex | fix the date check' });
  await waitFor(() => app.runs.approvals.size > 0);
  assert.equal(runner.calls.length, 0);
  const [approvedId] = app.runs.approvals.keys();
  app.runs.resolveApproval(approvedId, { decision: 'approve' });
  await waitFor(() => approved.done);
  assert.equal(runner.calls.length, 1);
  assert.equal(runner.calls[0].bin, 'codex');
  assert.equal(conv.settings.terminal, false);
});

test('Muse Wonder from a model call does not wait on the terminal approval card', async (t) => {
  const { app, call, runner } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const conv = await app.store.getConversation(project.coordinatorId);
  const run = await app.engine.send(conv, { text: 'dispatch: muse-wonder | summarize the hearing' });
  await waitFor(() => run.done);
  assert.equal(app.runs.approvals.size, 0);
  assert.equal(runner.calls.length, 0);
  const listed = await call('GET', `/api/projects/${project.id}/dispatches`);
  assert.equal(listed.json.dispatches[0].product, 'Muse Wonder');
  assert.equal(listed.json.dispatches[0].ran, true);
});

test('stopping a worker signals its process group and the record waits until it exits', async (t) => {
  const group = groupChild({ exitOn: 'SIGKILL' });
  const dispatch = localDispatch(t, { spawn: group.spawn, kill: group.kill, timeoutMs: 40, stopGraceMs: 30 });
  let settled = false;
  const pending = dispatch
    .start({ projectId: 'j_project0001', conversationId: 'c_coord000001', worker: 'claude-code', task: 'fix the date check' })
    .then((outcome) => {
      settled = true;
      return outcome;
    });
  await waitFor(() => group.signals.some((signal) => signal.sig === 'SIGTERM'));
  assert.equal(settled, false);
  assert.equal(group.opts().detached, true);
  assert.deepEqual(group.signals[0], { via: 'group', pid: -424242, sig: 'SIGTERM' });
  const outcome = await pending;
  assert.equal(settled, true);
  assert.ok(group.signals.some((signal) => signal.via === 'group' && signal.pid === -424242 && signal.sig === 'SIGKILL'));
  assert.match(outcome.output, /stopped: the worker was still running/);
  assert.equal(outcome.record.ran, true);
  assert.equal(outcome.record.status, 'failed');
});

test('a worker that exits on SIGTERM is not recorded as stopped before it exits', async (t) => {
  const group = groupChild({ exitOn: 'SIGTERM' });
  const dispatch = localDispatch(t, { spawn: group.spawn, kill: group.kill, timeoutMs: 60_000, stopGraceMs: 40 });
  const controller = new AbortController();
  let settled = false;
  const pending = dispatch
    .start({
      projectId: 'j_project0001',
      conversationId: 'c_coord000001',
      worker: 'claude-code',
      task: 'fix the date check',
      signal: controller.signal,
    })
    .then((outcome) => {
      settled = true;
      return outcome;
    });
  await waitFor(() => group.child());
  assert.equal(settled, false);
  controller.abort();
  await waitFor(() => group.signals.some((signal) => signal.sig === 'SIGTERM'));
  assert.equal(settled, false);
  const outcome = await pending;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(group.signals.some((signal) => signal.sig === 'SIGKILL'), false);
  assert.match(outcome.output, /stopped by the owner/);
  assert.equal(outcome.record.status, 'failed');
});

test('a worker that closes stdin does not crash the server', async (t) => {
  const errors = [];
  const onError = (err) => errors.push(err);
  process.on('uncaughtException', onError);
  t.after(() => process.off('uncaughtException', onError));
  const spawn = () => {
    const child = new EventEmitter();
    child.pid = 7;
    const stdin = new EventEmitter();
    stdin.write = function () {
      process.nextTick(() => this.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
      return true;
    };
    stdin.end = function () {
      process.nextTick(() => this.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
    };
    child.stdin = stdin;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => child.emit('close', 0));
    return child;
  };
  const dispatch = localDispatch(t, { spawn });
  const outcome = await dispatch.start({
    projectId: 'j_project0001',
    conversationId: 'c_coord000001',
    worker: 'claude-code',
    task: 'fix the date check',
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(errors.length, 0);
  assert.equal(outcome.record.ran, true);
  assert.equal(outcome.record.status, 'finished');
  assert.equal(outcome.record.exitCode, 0);
});

test('a hosted session keeps the approval card before Claude Code or Codex starts', async (t) => {
  const { app, call, runner } = await setup(t, { hosted: true });
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;

  const denied = call('POST', `/api/projects/${project.id}/dispatches`, { worker: 'claude-code', task: 'fix the date check' });
  await waitFor(() => app.runs.approvals.size > 0);
  assert.equal(runner.calls.length, 0);
  const conv = await app.store.getConversation(project.coordinatorId);
  const proposal = conv.messages.find((message) => message.toolCalls?.some((item) => item.name === 'dispatch_worker'));
  assert.equal(proposal.toolCalls[0].input.worker, 'claude-code');
  assert.equal(proposal.toolCalls[0].input.task, 'fix the date check');
  app.runs.resolveApproval([...app.runs.approvals.keys()][0], { decision: 'deny' });
  const deniedRes = await denied;
  assert.equal(deniedRes.status, 200);
  assert.equal(deniedRes.json.dispatch.status, 'denied');
  assert.equal(deniedRes.json.dispatch.ran, false);
  assert.equal(runner.calls.length, 0);

  const approved = call('POST', `/api/projects/${project.id}/dispatches`, { worker: 'codex', task: 'fix the date check' });
  await waitFor(() => app.runs.approvals.size > 0);
  assert.equal(runner.calls.length, 0);
  app.runs.resolveApproval([...app.runs.approvals.keys()][0], { decision: 'approve' });
  const approvedRes = await approved;
  assert.equal(approvedRes.json.dispatch.ran, true);
  assert.equal(approvedRes.json.dispatch.product, 'Codex');
  assert.equal(runner.calls.length, 1);
  assert.equal(runner.calls[0].bin, 'codex');

  const muse = await call('POST', `/api/projects/${project.id}/dispatches`, { worker: 'muse-wonder', task: 'summarize the hearing' });
  assert.equal(muse.json.dispatch.ran, true);
  assert.equal(muse.json.dispatch.product, 'Muse Wonder');
  assert.equal(runner.calls.length, 1);
});

test('a hosted dispatch holds the conversation across the save', async (t) => {
  const { app, call, runner } = await setup(t, { hosted: true });
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const original = app.store.saveConversation.bind(app.store);
  let blocked = null;
  app.store.saveConversation = async (conv) => {
    const proposal = conv.messages.some((message) => message.toolCalls?.some((item) => item.name === 'dispatch_worker'));
    if (proposal && blocked == null) {
      blocked = 'pending';
      const res = await call('POST', `/api/projects/${project.id}/dispatches`, { worker: 'codex', task: 'a second task' });
      blocked = res.status;
    }
    return original(conv);
  };
  const first = call('POST', `/api/projects/${project.id}/dispatches`, { worker: 'claude-code', task: 'fix the date check' });
  await waitFor(() => app.runs.approvals.size > 0);
  assert.equal(blocked, 409);
  assert.equal(runner.calls.length, 0);
  assert.equal(app.runs.approvals.size, 1);
  app.runs.resolveApproval([...app.runs.approvals.keys()][0], { decision: 'deny' });
  const denied = await first;
  assert.equal(denied.json.dispatch.status, 'denied');
  assert.equal(denied.json.dispatch.ran, false);
  assert.equal(runner.calls.length, 0);
});

test('dispatch rejects an empty task and requires a sign-in', async (t) => {
  const { app, call, base } = await setup(t);
  const project = (await call('POST', '/api/projects', { title: 'Hearing' })).json.project;
  const empty = await call('POST', `/api/projects/${project.id}/dispatches`, { worker: 'claude-code', task: '   ' });
  assert.equal(empty.status, 400);
  const anon = await fetch(`${base}/api/projects/${project.id}/dispatches`);
  assert.equal(anon.status, 401);
  assert.equal(app.dispatch.list(project.id).length, 0);
});

test('Claude Code gets a key only with the address it belongs to, and never a third-party one', async (t) => {
  const started = [];
  const spawn = (bin, args, opts) => {
    started.push(opts.env);
    throw new Error('stop here');
  };
  const dispatch = localDispatch(t, { spawn });
  const row = (preset, baseUrl, apiKey) => ({ id: `p_${apiKey || 'none'}`, name: preset, preset, type: 'anthropic', baseUrl, apiKey, extraModels: [] });
  const gateway = row('custom', 'https://gateway.example', 'gateway-key');
  const start = async (...providers) => {
    dispatch.store.config.providers = providers;
    const outcome = await dispatch.start({ projectId: 'j_project0001', conversationId: 'c_coord000001', worker: 'claude-code', task: 'look' });
    return { outcome, env: started.pop() };
  };
  const only = await start(gateway);
  assert.equal(only.env, undefined);
  assert.match(only.outcome.output, /Add a Claude connection/);
  const official = await start(gateway, row('anthropic', 'https://proxy.example', 'proxy-key'), row('anthropic', '', 'owner-key'));
  assert.equal(official.env.ANTHROPIC_API_KEY, 'owner-key');
  assert.equal(official.env.ANTHROPIC_BASE_URL, undefined);
  const moved = await start(gateway, row('anthropic', 'https://proxy.example', 'proxy-key'));
  assert.equal(moved.env.ANTHROPIC_API_KEY, 'proxy-key');
  assert.equal(moved.env.ANTHROPIC_BASE_URL, 'https://proxy.example');

  const before = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'computer-key';
  t.after(() => {
    if (before === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = before;
  });
  const keyless = await start(row('anthropic', 'https://proxy.example', ''));
  assert.equal(keyless.env, undefined);
  assert.match(keyless.outcome.output, /Add an Anthropic API key/);
});

test('Claude Code and Codex do not start once the day is at the ceiling', async (t) => {
  const { app, runner } = await setup(t);
  await app.store.updateSettings({ spend: { dailyUsd: 0 } });
  for (const worker of ['claude-code', 'codex']) {
    const outcome = await app.dispatch.start({ projectId: 'j_project0001', conversationId: 'c_coord000001', worker, task: 'look' });
    assert.equal(outcome.isError, true);
    assert.equal(outcome.record.ran, false);
    assert.match(outcome.output, /ceiling/);
  }
  assert.equal(runner.calls.length, 0);
});
