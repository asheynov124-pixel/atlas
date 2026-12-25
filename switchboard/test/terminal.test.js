// Commands and shells on this computer: what they are given, and how they end.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createApp } from '../server/index.js';
import { Store } from '../server/store.js';
import { TerminalManager } from '../server/terminal.js';
import { Dispatch } from '../server/dispatch.js';
import { forgetModels } from '../server/providers.js';
import { startFakeChat, tempDir, waitFor } from './helpers.js';

function folder(t) {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function manager(t, timeoutSec = 5) {
  const dir = folder(t);
  const store = new Store(dir);
  await store.updateSettings({ terminal: { cwd: dir, shell: '/bin/sh', timeoutSec } });
  return { dir, store, terminal: new TerminalManager(store) };
}

function running(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  // A process that has ended but has not been collected yet is not running.
  const stat = `/proc/${pid}/stat`;
  return !(fs.existsSync(stat) && fs.readFileSync(stat, 'utf8').split(') ').pop().startsWith('Z'));
}

const readPid = (file) => Number(fs.readFileSync(file, 'utf8'));

// A program that puts a helper in a process group of its own, which keeps the
// output open, and then exits itself.
function leavesHelper(t, dir) {
  const pidFile = path.join(dir, 'helper.pid');
  const script = path.join(dir, 'leave.cjs');
  fs.writeFileSync(script, `
    const child = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: 'inherit' });
    require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
    console.log('started');
    child.unref();
  `);
  t.after(() => {
    try {
      process.kill(readPid(pidFile), 'SIGKILL');
    } catch {
      // It has already gone.
    }
  });
  return script;
}

test('a helper left holding the output does not hold up a command past its time limit', async (t) => {
  const { dir, store, terminal } = await manager(t);
  store.settings.terminal.timeoutSec = 1;
  const started = Date.now();
  const result = await terminal.runOnce(`'${process.execPath}' '${leavesHelper(t, dir)}'`);
  assert.ok(Date.now() - started < 10_000, `took ${Date.now() - started} ms`);
  assert.equal(result.timedOut, true);
  assert.equal(result.exitCode, 0);
  assert.match(result.output, /^started\n/);
  assert.match(result.output, /may still be running/);
});

test('Stop frees a command whose helper holds the output', async (t) => {
  const { dir, terminal } = await manager(t, 600);
  const stop = new AbortController();
  const result = terminal.runOnce(`'${process.execPath}' '${leavesHelper(t, dir)}'`, { signal: stop.signal, onChunk: () => stop.abort() });
  const started = Date.now();
  assert.equal((await result).stopped, true);
  assert.ok(Date.now() - started < 10_000);
});

test('a worker on this computer is freed the same way', async (t) => {
  const dir = folder(t);
  const store = new Store(dir);
  store.config.providers.push({ id: 'p_claude', type: 'anthropic', preset: 'anthropic', apiKey: 'sk-ant-test' });
  const script = leavesHelper(t, dir);
  const dispatch = new Dispatch(store, {
    which: () => true,
    listModels: async () => ({ models: [] }),
    spawn: (_bin, _args, opts) => spawn(process.execPath, [script], opts),
    timeoutMs: 1000,
    stopGraceMs: 200,
  });
  const started = Date.now();
  const outcome = await dispatch.start({ projectId: 'j_one', worker: 'claude-code', task: 'look' });
  assert.ok(Date.now() - started < 10_000);
  assert.match(outcome.output, /started/);
  assert.match(outcome.output, /may still be running/);
});

test('stopping the app stops an approved command, logs it, and asks no model', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const dir = folder(t);
  const app = createApp({ dataDir: dir });
  let open = true;
  t.after(() => (open ? app.close() : undefined));
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  await app.store.updateSettings({ terminal: { cwd: dir, shell: '/bin/sh' } });
  const provider = { id: 'p_fakefake', name: 'Fake', preset: 'custom', type: 'chat', baseUrl: fake.url, apiKey: '' };
  app.store.config.providers.push(provider);
  t.after(() => forgetModels(provider.id));

  const conv = app.engine.createConversation('chat', { model: { providerId: provider.id, id: 'fake-small' }, terminal: true });
  await app.engine.send(conv, { text: 'run: echo $$ > pid; sleep 30; touch late' });
  await waitFor(() => app.runs.approvals.size === 1);
  app.runs.resolveApproval([...app.runs.approvals.keys()][0], { decision: 'approve' });
  await waitFor(() => fs.existsSync(path.join(dir, 'pid')) && readPid(path.join(dir, 'pid')) > 0);
  const pid = readPid(path.join(dir, 'pid'));
  const asked = fake.requests.length;

  const started = Date.now();
  await app.close();
  open = false;
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
  await waitFor(() => !running(pid));
  const rows = fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(rows.some((row) => row.kind === 'ai_command' && row.decision === 'approved' && row.stopped === true));

  // The next start carries on from the result, so it has to be on the disk.
  const last = (await new Store(dir).getConversation(conv.id)).messages.at(-1);
  assert.equal(last.role, 'tool');
  assert.match(last.results[0].output, /shutting down/);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(fake.requests.length, asked);
});

test('stopping the app stops a worker and keeps its record', async (t) => {
  const dir = folder(t);
  const pidFile = path.join(dir, 'worker.pid');
  const app = createApp({
    dataDir: dir,
    dispatchDeps: {
      which: () => true,
      listModels: async () => ({ models: [] }),
      spawn: (_bin, _args, opts) => spawn('/bin/sh', ['-c', `echo $$ > '${pidFile}'; sleep 30`], opts),
    },
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  app.store.config.providers.push({ id: 'p_claude', type: 'anthropic', preset: 'anthropic', apiKey: 'sk-ant-test' });
  app.dispatch.start({ projectId: 'j_one', worker: 'claude-code', task: 'look' });
  await waitFor(() => fs.existsSync(pidFile) && readPid(pidFile) > 0);
  const pid = readPid(pidFile);
  await app.close();
  await waitFor(() => !running(pid));
  const { records } = JSON.parse(fs.readFileSync(path.join(dir, 'dispatches.json'), 'utf8'));
  assert.equal(records.length, 1);
  assert.match(records[0].output, /shutting down/);
});

test('a shell that was open when the app stopped is logged as closed', async (t) => {
  const dir = folder(t);
  const app = createApp({ dataDir: dir });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  await app.store.updateSettings({ terminal: { cwd: dir, shell: '/bin/sh' } });
  const session = await app.terminal.create();
  await waitFor(() => session.scrollback.length > 0);
  await app.close();
  const log = fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8');
  assert.match(log, /"kind":"terminal_opened"/);
  assert.match(log, new RegExp(`"kind":"terminal_closed","session":"${session.id}"`));
});

test('no shell is given the sign-in password or a saved key', async (t) => {
  const before = process.env.SWITCHBOARD_PASSWORD;
  process.env.SWITCHBOARD_PASSWORD = 'pw-from-outside';
  t.after(() => {
    if (before === undefined) delete process.env.SWITCHBOARD_PASSWORD;
    else process.env.SWITCHBOARD_PASSWORD = before;
  });
  const { store, terminal } = await manager(t);
  store.config.providers.push({ id: 'p_one', type: 'anthropic', apiKey: 'sk-saved-key' });
  const { output } = await terminal.runOnce('env');
  assert.match(output, /TERM=xterm-256color/);
  assert.doesNotMatch(output, /pw-from-outside|sk-saved-key|SWITCHBOARD_/);

  const session = await terminal.create();
  session.write('env; echo "end=$((40+2))"\r');
  await waitFor(() => session.scrollback.includes('end=42'));
  assert.doesNotMatch(session.scrollback, /pw-from-outside|sk-saved-key|SWITCHBOARD_/);
  await terminal.closeAll();
  await store.flush();
});
