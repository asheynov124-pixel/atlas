// What scheduled work does when something goes wrong: a connection that was
// replaced, a restart with a card open, a call that fails or never answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, tempDir, waitFor } from './helpers.js';

const HOUR = 3_600_000;

async function setup(t, { hold } = {}) {
  const dir = tempDir();
  const wire = { refuse: false };
  const fake = await startFakeAnthropic({
    models: ['claude-opus-5-5'],
    hold: (body) => hold?.(body),
    reject: () => (wire.refuse ? { status: 401, message: 'invalid x-api-key' } : null),
  });
  const apps = [];
  const open = () => {
    const app = createApp({ dataDir: dir });
    apps.push(app);
    return app;
  };
  const connect = async (app, id) => {
    app.store.config.providers.length = 0;
    app.store.config.providers.push({ id, name: 'Desk Claude', preset: 'custom', type: 'anthropic', baseUrl: fake.url, apiKey: 'test-key', extraModels: [] });
    await app.store.saveConfig();
    t.after(() => forgetModels(id));
  };
  const app = open();
  await connect(app, 'p_first00000');
  await app.store.updateSettings({ timezone: 'UTC', terminal: { cwd: dir, shell: '/bin/sh', timeoutSec: 20 } });
  t.after(fake.close);
  t.after(async () => {
    for (const one of apps) await one.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, fake, dir, wire, connect, open };
}

function clock(app, iso) {
  let at = Date.parse(iso);
  app.scheduler.now = () => at;
  app.spend.now = () => at;
  return { pass: (ms) => (at += ms), at: () => at };
}

const asks = (fake, tool = 'report_check') =>
  fake.requests.filter((request) => request.method === 'POST' && (request.body.tools || []).some((item) => item.name === tool));

function plant(app, title) {
  const task = { id: 'k_check000001', title, projectId: 'j_missing000000', convId: 'c_missing000000', runId: null, status: 'waiting', summary: '', waitingOn: '', approvalId: null, fileId: null, createdAt: 1, updatedAt: 1, dropped: false };
  app.tasks.cache.set(task.id, task);
}

const said = (conv) => conv.messages.filter((message) => message.role === 'assistant').map((message) => message.content);

async function quietThread(app) {
  const id = app.scheduler.state.conversationId;
  await waitFor(() => !app.runs.activeFor(id));
  return app.store.getConversation(id);
}

async function routineBot(app, routines, createdAt) {
  const bot = await app.bots.create({ name: 'Clerk', job: 'File the dates.', rules: '' });
  for (const [title, instruction] of routines) await app.bots.addRoutine(bot, { title, instruction, morningHour: 8, everyHours: 12 });
  for (const routine of bot.routines) routine.createdAt = createdAt;
  await app.bots.save(bot);
  return bot;
}

// ---- a connection that was removed and added again ----

test('checks keep reaching him after the Claude connection is replaced', async (t) => {
  const { app, connect } = await setup(t);
  plant(app, 'check: message | First.');
  assert.equal((await app.scheduler.check()).status, 'sent');
  const before = await quietThread(app);

  await connect(app, 'p_second0000');
  plant(app, 'check: message | Second.');
  assert.equal((await app.scheduler.check()).status, 'sent');
  const after = await quietThread(app);
  assert.equal(after.id, before.id);
  assert.deepEqual(said(after), ['First.', 'Second.']);
  assert.equal(after.settings.model.providerId, 'p_second0000');
  // He can answer in that thread too.
  await connect(app, 'p_third00000');
  const run = await app.engine.send(after, { text: 'Thanks.' });
  await waitFor(() => run.done);
  assert.equal(run.failed, undefined);
});

test('a ceiling note and a kept message also reach the thread after the connection is replaced', async (t) => {
  const { app, connect } = await setup(t);
  plant(app, 'check: message | First.');
  await app.scheduler.check();
  await quietThread(app);
  await connect(app, 'p_second0000');
  app.scheduler.state.pending = { message: 'Kept from before.', actions: [] };
  await app.store.updateSettings({ spend: { dailyUsd: 0 } });
  await app.scheduler.check();
  await quietThread(app);
  await app.scheduler.check();
  const conv = await quietThread(app);
  assert.equal(app.scheduler.state.pending, null);
  assert.equal(said(conv)[1], 'Kept from before.');
  assert.match(said(conv)[2], /ceiling/);
});

test('a bot moves to the new connection as well', async (t) => {
  const { app, fake, connect } = await setup(t);
  const time = clock(app, '2026-12-06T09:00:00Z');
  app.scheduler.state.lastCheckAt = time.at();
  const bot = await routineBot(app, [['Pass', 'routine: message | The hearing moved.']], Date.parse('2026-12-05T21:00:00Z'));
  await connect(app, 'p_second0000');
  await app.scheduler.start();
  assert.equal(asks(fake, 'routine_report').length, 1);
  await waitFor(() => !app.runs.activeFor(bot.conversationId));
  assert.deepEqual(said(await app.store.getConversation(bot.conversationId)), ['The hearing moved.']);
});

test('a message that could not be posted is kept, and a later check posts it without paying again', async (t) => {
  const { app, fake } = await setup(t);
  plant(app, 'check: message | The filing is due.');
  const original = app.engine.deliverBrief.bind(app.engine);
  app.engine.deliverBrief = async () => {
    throw new Error('disk full');
  };
  assert.equal((await app.scheduler.check()).status, 'waiting');
  assert.equal(app.scheduler.state.pending.message, 'The filing is due.');
  assert.equal((await app.scheduler.check()).status, 'waiting');
  assert.equal(asks(fake).length, 1);
  app.engine.deliverBrief = original;
  plant(app, 'check: quiet');
  await app.scheduler.check();
  assert.deepEqual(said(await quietThread(app)), ['The filing is due.']);
});

// ---- a restart with a card open ----

test('an approval that was open at a restart is asked again, without a model call', async (t) => {
  const { app, fake, open } = await setup(t);
  const time = clock(app, '2026-12-06T09:00:00Z');
  const project = await app.projects.create({ title: 'Filing' });
  await app.projects.addFile(project, { name: 'notes.md', text: 'one' });
  plant(app, 'check: delete | notes.md');
  assert.equal((await app.scheduler.check()).actions, 1);
  await waitFor(() => app.runs.approvals.size === 1);
  await app.store.flush();
  const paid = fake.requests.filter((request) => request.method === 'POST').length;

  const next = open();
  clock(next, new Date(time.at()).toISOString());
  await next.scheduler.start();
  await waitFor(() => next.runs.approvals.size === 1);
  assert.match(await next.scheduler.priorMessage(), /delete.*notes\.md/is, 'the next check is told what is already waiting');
  const [id, pending] = [...next.runs.approvals][0];
  next.runs.resolveApproval(id, { decision: 'approve' });
  await waitFor(() => pending.run.done);
  assert.equal(next.projects.get(project.id).library.length, 0);
  const conv = await next.store.getConversation(next.scheduler.state.conversationId);
  assert.deepEqual(conv.messages.map((message) => message.role), ['user', 'assistant', 'tool']);
  assert.equal(conv.messages[2].results[0].meta.decision, 'approved');
  assert.equal(fake.requests.filter((request) => request.method === 'POST').length, paid);
  app.scheduler.stop();
});

test('a bot card comes back too, and one he had already approved is not asked again', async (t) => {
  const { app, open } = await setup(t);
  const bot = await app.bots.create({ name: 'Clerk', job: 'File.', rules: '' });
  const send = (id) => ({ id, name: 'request_send', input: { to: 'a@example.com', what: 'Hello.', reason: 'Asked.' } });
  await app.engine.deliverToBot({ content: 'Two things.', actions: [send('t_one00000001'), send('t_two00000001')], conversationId: bot.conversationId });
  await waitFor(() => app.runs.approvals.size === 1);
  app.runs.resolveApproval([...app.runs.approvals.keys()][0], { decision: 'approve' });
  await waitFor(() => app.runs.approvals.size === 1);
  await app.store.flush();

  const next = open();
  clock(next, new Date().toISOString());
  await next.scheduler.start();
  await waitFor(() => next.runs.approvals.size === 1);
  const [id, pending] = [...next.runs.approvals][0];
  assert.equal(pending.run.events.find((event) => event.type === 'approval_request').data.callId, 't_two00000001');
  next.runs.resolveApproval(id, { decision: 'deny' });
  await waitFor(() => pending.run.done);
  const conv = await next.store.getConversation(bot.conversationId);
  assert.deepEqual(conv.messages.at(-1).results.map((result) => result.meta.decision), ['approved', 'denied']);
});

// ---- a call that fails ----

test('a failed check is tried twice more, an hour apart, and then he is told once that day', async (t) => {
  const { app, fake, wire, open } = await setup(t);
  const time = clock(app, '2026-12-06T08:00:01Z');
  app.scheduler.state.lastCheckAt = Date.parse('2026-12-05T20:00:01Z');
  plant(app, 'check: message | The filing is due.');
  wire.refuse = true;
  await app.scheduler.start();
  assert.equal(asks(fake).length, 1);
  time.pass(10 * 60_000);
  await app.scheduler.onWake();
  assert.equal(asks(fake).length, 1, 'not before the hour');

  // The retry is on disk, so a restart does not lose it.
  await app.store.flush();
  app.scheduler.stop();
  const next = open();
  const later = clock(next, new Date(time.at() + HOUR).toISOString());
  plant(next, 'check: message | The filing is due.');
  await next.scheduler.start();
  assert.equal(asks(fake).length, 2);
  later.pass(HOUR);
  await next.scheduler.onWake();
  assert.equal(asks(fake).length, 3);
  const conv = await quietThread(next);
  assert.equal(said(conv).length, 1);
  assert.match(said(conv)[0], /could not run/i);
  assert.match(next.scheduler.state.lastError.message, /rejected the credentials/);

  later.pass(HOUR / 2);
  await next.scheduler.onWake();
  assert.equal(asks(fake).length, 3, 'no more until the next slot');
  for (let i = 0; i < 4; i += 1) {
    later.pass(HOUR);
    await next.scheduler.onWake();
  }
  assert.ok(asks(fake).length > 3, 'the next slot tries afresh');
  assert.equal(said(await quietThread(next)).length, 1, 'one note a day');

  wire.refuse = false;
  later.pass(HOUR * 4);
  await next.scheduler.onWake();
  assert.equal(said(await quietThread(next)).at(-1), 'The filing is due.');
  assert.equal(next.scheduler.state.lastError, null);
});

test('a check that finds no Claude connection is tried again too', async (t) => {
  const { app, fake, connect } = await setup(t);
  const time = clock(app, '2026-12-06T08:00:01Z');
  app.scheduler.state.lastCheckAt = Date.parse('2026-12-05T20:00:01Z');
  plant(app, 'check: message | The filing is due.');
  app.store.config.providers.length = 0;
  await app.scheduler.start();
  assert.match(app.scheduler.state.lastError.message, /Claude connection/);
  await connect(app, 'p_second0000');
  time.pass(HOUR);
  await app.scheduler.onWake();
  assert.equal(asks(fake).length, 1);
  assert.deepEqual(said(await quietThread(app)), ['The filing is due.']);
});

test('a failed routine is tried again, shows why, and says so once on the bot thread', async (t) => {
  const { app, fake, wire } = await setup(t);
  const time = clock(app, '2026-12-06T09:00:00Z');
  app.scheduler.state.lastCheckAt = time.at();
  const bot = await routineBot(app, [['Pass', 'routine: message | The hearing moved.']], Date.parse('2026-12-05T21:00:00Z'));
  wire.refuse = true;
  await app.scheduler.start();
  assert.match(app.bots.present(bot, time.at()).routines[0].lastError, /rejected the credentials/);
  for (let i = 0; i < 2; i += 1) {
    time.pass(HOUR);
    app.scheduler.state.lastCheckAt = time.at();
    await app.scheduler.onWake();
  }
  assert.equal(asks(fake, 'routine_report').length, 3);
  time.pass(HOUR);
  app.scheduler.state.lastCheckAt = time.at();
  await app.scheduler.onWake();
  assert.equal(asks(fake, 'routine_report').length, 3);
  await waitFor(() => !app.runs.activeFor(bot.conversationId));
  const conv = await app.store.getConversation(bot.conversationId);
  assert.equal(said(conv).length, 1);
  assert.match(said(conv)[0], /could not run.*Pass/is);
});

test('a routine skipped by the spend ceiling says so once that day, and is not retried', async (t) => {
  const { app, fake } = await setup(t);
  const time = clock(app, '2026-12-06T09:00:00Z');
  app.scheduler.state.lastCheckAt = time.at();
  const bot = await routineBot(app, [['One', 'routine: quiet'], ['Two', 'routine: quiet']], Date.parse('2026-12-05T21:00:00Z'));
  await app.store.updateSettings({ spend: { dailyUsd: 0 } });
  await app.scheduler.start();
  time.pass(HOUR);
  app.scheduler.state.lastCheckAt = time.at();
  await app.scheduler.onWake();
  await waitFor(() => !app.runs.activeFor(bot.conversationId));
  const conv = await app.store.getConversation(bot.conversationId);
  assert.equal(said(conv).length, 1);
  assert.match(said(conv)[0], /ceiling/);
  assert.equal(asks(fake, 'routine_report').length, 0);
  assert.match(app.bots.present(bot, time.at()).routines[0].lastError, /ceiling/);
});

// ---- several routines at once ----

test('routines of one bot that are due together all run, the longest waiting first', async (t) => {
  const { app, fake } = await setup(t);
  const time = clock(app, '2026-12-06T09:00:00Z');
  app.scheduler.state.lastCheckAt = time.at();
  const bot = await routineBot(app, [['One', 'routine: message | ONE'], ['Two', 'routine: message | TWO'], ['Three', 'routine: quiet']], Date.parse('2026-12-05T21:00:00Z'));
  bot.routines[0].lastRunAt = Date.parse('2026-12-05T21:30:00Z');
  await app.scheduler.start();
  assert.equal(asks(fake, 'routine_report').length, 3);
  await waitFor(() => !app.runs.activeFor(bot.conversationId));
  assert.deepEqual(said(await app.store.getConversation(bot.conversationId)), ['TWO', 'ONE']);
});

test('a routine that is due behind an open card waits for the card', async (t) => {
  const { app, fake } = await setup(t);
  const time = clock(app, '2026-12-06T09:00:00Z');
  app.scheduler.state.lastCheckAt = time.at();
  await routineBot(app, [['One', 'routine: send | a@example.com'], ['Two', 'routine: message | TWO']], Date.parse('2026-12-05T21:00:00Z'));
  await app.scheduler.start();
  assert.equal(asks(fake, 'routine_report').length, 1);
  await waitFor(() => app.runs.approvals.size === 1);
  const [id, pending] = [...app.runs.approvals][0];
  app.runs.resolveApproval(id, { decision: 'deny' });
  await waitFor(() => pending.run.done);
  time.pass(HOUR);
  await app.scheduler.onWake();
  assert.equal(asks(fake, 'routine_report').length, 2);
});

// ---- a call that never answers ----

test('a call that never answers is given up, so later work still runs', { timeout: 20_000 }, async (t) => {
  let release = () => {};
  const gate = new Promise((resolve) => (release = resolve));
  let stuck = true;
  const { app, fake } = await setup(t, { hold: () => (stuck ? gate : undefined) });
  t.after(() => release());
  const time = clock(app, '2026-12-06T09:00:00Z');
  app.scheduler.state.lastCheckAt = Date.parse('2026-12-05T20:00:01Z');
  app.scheduler.callTimeoutMs = 150;
  await routineBot(app, [['One', 'routine: quiet']], Date.parse('2026-12-05T21:00:00Z'));
  await app.scheduler.start();
  assert.equal(asks(fake).length, 1);
  assert.equal(asks(fake, 'routine_report').length, 1);
  assert.equal(app.scheduler.checking, false);
  assert.match(app.scheduler.state.lastError.message, /did not answer/);
  stuck = false;
  release();
  time.pass(HOUR);
  plant(app, 'check: message | Back.');
  await app.scheduler.onWake();
  assert.deepEqual(said(await quietThread(app)), ['Back.']);
});
