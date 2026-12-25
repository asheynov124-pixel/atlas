// What an approval means: which text a yes covers, what is written down, and
// what a restarted turn may repeat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, tempDir, waitFor } from './helpers.js';

async function setup(t, { dispatchDeps } = {}) {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const dir = tempDir();
  const app = createApp({ dataDir: dir, dispatchDeps });
  const provider = { id: 'p_claude0000', name: 'Claude', preset: 'custom', type: 'anthropic', baseUrl: fake.url, apiKey: 'test-key', extraModels: [] };
  app.store.config.providers.push(provider);
  await app.store.updateSettings({ terminal: { cwd: dir, shell: '/bin/sh', timeoutSec: 20 } });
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
  return { app, dir, call, model: { providerId: provider.id, id: 'claude-opus-5-5' } };
}

async function pendingApproval(app) {
  await waitFor(() => app.runs.approvals.size > 0);
  return [...app.runs.approvals.keys()][0];
}

function toolResults(conv) {
  return conv.messages.filter((message) => message.role === 'tool').at(-1).results;
}

const rows = async (app, kind) => (await app.store.readAudit()).filter((entry) => entry.kind === kind);

test('approving an emptied or over-long command is refused, and the card stays open', async (t) => {
  const { app, dir, call, model } = await setup(t);
  const conv = app.engine.createConversation('chat', { model, terminal: true });
  const run = await app.engine.send(conv, { text: 'run: touch ran-anyway' });
  const id = await pendingApproval(app);
  for (const command of ['', '  \n', `echo ${'x'.repeat(20_001)}`]) {
    const res = await call('POST', `/api/approvals/${id}`, { decision: 'approve', command });
    assert.equal(res.status, 400, res.text);
    assert.equal(app.runs.approvals.has(id), true);
  }
  assert.equal((await call('POST', `/api/approvals/${id}`, { decision: 'deny', command: '' })).status, 200);
  await waitFor(() => run.done);
  assert.equal(fs.existsSync(path.join(dir, 'ran-anyway')), false);
});

test('a yes to an empty text runs nothing and deletes nothing', async (t) => {
  const { app, dir, model } = await setup(t);
  const conv = app.engine.createConversation('chat', { model, terminal: true });
  const run = await app.engine.send(conv, { text: 'run: touch ran-anyway' });
  app.runs.resolveApproval(await pendingApproval(app), { decision: 'approve', command: '' });
  await waitFor(() => run.done);
  assert.equal(fs.existsSync(path.join(dir, 'ran-anyway')), false);
  assert.equal(toolResults(conv)[0].meta.decision, 'denied');

  const project = await app.projects.create({ title: 'Filing' });
  await app.projects.addFile(project, { name: 'notes.md', text: 'one' });
  const brief = await app.engine.deliverBrief({
    voice: model,
    content: '',
    actions: [{ id: 't_delete01', name: 'request_delete', input: { what: 'notes.md', reason: 'Old.' } }],
  });
  app.runs.resolveApproval(await pendingApproval(app), { decision: 'approve', command: ' ' });
  await waitFor(() => brief.run.done);
  assert.equal(project.library.length, 1);
  assert.equal(toolResults(brief.conversation)[0].meta.decision, 'denied');
});

test('an approval is on record before the command starts', async (t) => {
  const { app, model } = await setup(t);
  let release = () => {};
  let seen = null;
  app.terminal.runOnce = async () => {
    seen = await rows(app, 'ai_command');
    await new Promise((resolve) => (release = resolve));
    return { output: 'ok', exitCode: 0, timedOut: false, stopped: false, durationMs: 1, cwd: '/' };
  };
  const conv = app.engine.createConversation('chat', { model, terminal: true });
  const run = await app.engine.send(conv, { text: 'run: slow-job' });
  app.runs.resolveApproval(await pendingApproval(app), { decision: 'approve' });
  await waitFor(() => seen);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].decision, 'approved');
  assert.equal(seen[0].phase, 'started');
  assert.equal(seen[0].ran, 'slow-job');
  release();
  await waitFor(() => run.done);
  const [result, started] = await rows(app, 'ai_command');
  assert.equal(result.exitCode, 0);
  assert.equal(result.approvalId, started.approvalId);
});

test('an approved delete is on record before the file goes', async (t) => {
  const { app, model } = await setup(t);
  const project = await app.projects.create({ title: 'Filing' });
  await app.projects.addFile(project, { name: 'notes.md', text: 'one' });
  const original = app.projects.deleteFile.bind(app.projects);
  let before = null;
  app.projects.deleteFile = async (...args) => {
    before = await rows(app, 'ai_action');
    return original(...args);
  };
  const brief = await app.engine.deliverBrief({
    voice: model,
    content: '',
    actions: [{ id: 't_delete01', name: 'request_delete', input: { what: 'notes.md', reason: 'Old.' } }],
  });
  app.runs.resolveApproval(await pendingApproval(app), { decision: 'approve' });
  await waitFor(() => brief.run.done);
  assert.equal(before[0].decision, 'approved');
  assert.equal(project.library.length, 0);
});

test('a command stopped by the Settings switch is on record', async (t) => {
  const { app, dir, model } = await setup(t);
  const conv = app.engine.createConversation('chat', { model, terminal: true });
  const run = await app.engine.send(conv, { text: 'run: touch ran-anyway' });
  const id = await pendingApproval(app);
  await app.store.updateSettings({ terminal: { aiEnabled: false } });
  app.runs.resolveApproval(id, { decision: 'approve' });
  await waitFor(() => run.done);
  assert.equal(fs.existsSync(path.join(dir, 'ran-anyway')), false);
  const [row] = await rows(app, 'ai_command');
  assert.equal(row.decision, 'blocked');
  assert.equal(row.proposed, 'touch ran-anyway');
});

test('a yes and a no to a worker are both on record, the yes before it starts', async (t) => {
  let app = null;
  let atSpawn = null;
  const spawn = () => {
    atSpawn = fs.readFileSync(path.join(app.store.dir, 'audit.jsonl'), 'utf8');
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { on() {}, write() {}, end() {} };
    child.kill = () => {};
    setImmediate(() => child.emit('close', 0));
    return child;
  };
  const made = await setup(t, { dispatchDeps: { spawn, which: () => true } });
  app = made.app;
  for (const provider of app.store.config.providers) if (provider.type === 'anthropic') provider.preset = 'anthropic';
  const project = await app.projects.create({ title: 'Filing' });
  const conv = await app.store.getConversation(project.coordinatorId);
  const yes = await app.engine.send(conv, { text: 'dispatch: claude-code | Fix the index.' });
  app.runs.resolveApproval(await pendingApproval(app), { decision: 'approve' });
  await waitFor(() => yes.done);
  assert.match(atSpawn, /"kind":"ai_worker"/);
  const no = await app.engine.send(conv, { text: 'dispatch: claude-code | Rewrite it all.' });
  app.runs.resolveApproval(await pendingApproval(app), { decision: 'deny', note: 'Not now.' });
  await waitFor(() => no.done);
  const [denied, approved, ...rest] = await rows(app, 'ai_worker');
  assert.equal(rest.length, 0);
  assert.equal(approved.decision, 'approved');
  assert.match(approved.proposed, /Claude Code: Fix the index/);
  assert.equal(denied.decision, 'denied');
  assert.equal(denied.note, 'Not now.');
  assert.equal(denied.conversation, conv.id);
});

// ---- after a restart ----

async function interrupted(app, model, toolCalls) {
  const conv = app.engine.createConversation('chat', { model, terminal: true });
  conv.messages.push(
    { id: 'm_user00000001', role: 'user', content: 'Go on.', at: Date.now() - 20 },
    { id: 'm_asst00000001', role: 'assistant', content: '', stop: 'tool', at: Date.now() - 10, model: { provider: 'Claude', id: model.id }, toolCalls },
  );
  await app.store.saveConversation(conv);
  return conv;
}

test('a restarted turn does not ask again for a command that was already started', async (t) => {
  const { app, model } = await setup(t);
  const conv = await interrupted(app, model, [{ id: 'call_0', name: 'run_terminal_command', input: { command: ' slow-job ', reason: 'x' } }]);
  await app.store.appendAudit({ kind: 'ai_command', conversation: conv.id, callId: 'call_0', approvalId: 'a_1', decision: 'approved', phase: 'started', proposed: 'slow-job', ran: 'slow-job --edited', edited: true });
  const run = await app.engine.continue(conv);
  await waitFor(() => run.done);
  const [result] = conv.messages.find((message) => message.role === 'tool').results;
  assert.match(result.output, /may/);
  assert.match(result.output, /slow-job --edited/);
  assert.equal(result.isError, true);
  assert.equal(result.meta.decision, 'approved');
});

test('a command that did run before a restart keeps its real outcome', async (t) => {
  const { app, model } = await setup(t);
  const conv = await interrupted(app, model, [{ id: 'call_0', name: 'run_terminal_command', input: { command: 'date', reason: 'x' } }]);
  const row = { kind: 'ai_command', conversation: conv.id, callId: 'call_0', approvalId: 'a_1', decision: 'approved', proposed: 'date', ran: 'date', edited: false };
  await app.store.appendAudit({ ...row, phase: 'started' });
  await app.store.appendAudit({ ...row, exitCode: 0, durationMs: 5, cwd: '/tmp' });
  const run = await app.engine.continue(conv);
  await waitFor(() => run.done);
  const [result] = conv.messages.find((message) => message.role === 'tool').results;
  assert.match(result.output, /already ran/);
  assert.equal(result.isError, false);
  assert.equal(result.meta.exitCode, 0);
  assert.equal(result.meta.command, 'date');
});

test('a reused call id does not pass one command off as another, or as an earlier run of itself', async (t) => {
  const { app, model } = await setup(t);
  for (const earlier of ['echo one', 'echo two']) {
    const conv = await interrupted(app, model, [{ id: 'call_0', name: 'run_terminal_command', input: { command: 'echo two', reason: 'x' } }]);
    const at = earlier === 'echo two' ? conv.messages.at(-1).at - 5_000 : Date.now();
    await app.store.appendAudit({ kind: 'ai_command', conversation: conv.id, callId: 'call_0', decision: 'approved', proposed: earlier, ran: earlier, exitCode: 0, at });
    const run = await app.engine.continue(conv);
    app.runs.resolveApproval(await pendingApproval(app), { decision: 'deny' });
    await waitFor(() => run.done);
    assert.equal(conv.messages.find((message) => message.role === 'tool').results[0].meta.decision, 'denied');
  }
});

test('a reused call id does not return an older picture for a new request', async (t) => {
  const { app, model } = await setup(t);
  const conv = await interrupted(app, model, [{ id: 'call_0', name: 'generate_image', input: { prompt: 'a new one' } }]);
  conv.artifacts = [{ id: 'art_old000000001', key: 'call:call_0', callId: 'call_0', kind: 'image', url: '/media/med_old.png', mediaId: 'med_old', alt: 'old', model: 'm', createdAt: 1, updatedAt: 1 }];
  const run = await app.engine.continue(conv);
  await waitFor(() => run.done);
  assert.doesNotMatch(conv.messages.find((message) => message.role === 'tool').results[0].output, /med_old/);
});

test('a restarted turn does not start a worker again that was already approved', async (t) => {
  let spawned = 0;
  const { app } = await setup(t, { dispatchDeps: { which: () => true, spawn: () => { spawned += 1; throw new Error('no'); } } });
  const project = await app.projects.create({ title: 'Filing' });
  const conv = await app.store.getConversation(project.coordinatorId);
  conv.messages.push(
    { id: 'm_user00000001', role: 'user', content: 'Go on.', at: Date.now() - 20 },
    { id: 'm_asst00000001', role: 'assistant', content: '', stop: 'tool', at: Date.now() - 10, toolCalls: [{ id: 'call_0', name: 'dispatch_worker', input: { worker: 'claude-code', task: 'Fix it.' } }] },
  );
  await app.store.appendAudit({ kind: 'ai_worker', conversation: conv.id, callId: 'call_0', worker: 'claude-code', decision: 'approved', proposed: 'Claude Code: Fix it.' });
  const run = await app.engine.continue(conv);
  await waitFor(() => run.done);
  assert.equal(spawned, 0);
  assert.match(conv.messages.find((message) => message.role === 'tool').results[0].output, /not started again/);
});
