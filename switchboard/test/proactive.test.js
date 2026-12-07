import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp } from '../server/index.js';
import { resolveHomeVoice } from '../server/engine.js';
import { Store } from '../server/store.js';
import { slotHours, nextSlot } from '../server/scheduler.js';
import { forgetModels } from '../server/providers.js';
import { startFakeAnthropic, tempDir, waitFor } from './helpers.js';

async function setup(t) {
  const dir = tempDir();
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const app = createApp({ dataDir: dir });
  const provider = {
    id: 'p_claude0000',
    name: 'Desk Claude',
    preset: 'custom',
    type: 'anthropic',
    baseUrl: fake.url,
    apiKey: 'super-secret-key-99',
    extraModels: [],
  };
  app.store.config.providers.push(provider);
  await app.store.updateSettings({ timezone: 'UTC', terminal: { cwd: dir, shell: '/bin/sh', timeoutSec: 20 } });
  t.after(fake.close);
  t.after(() => forgetModels(provider.id));
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, fake, dir, provider };
}

function posts(fake) {
  return fake.requests.filter((request) => request.method === 'POST' && request.url.split('?')[0] === '/v1/messages');
}

function briefs(app) {
  return app.store.listConversations().filter((meta) => meta.scheduler);
}

function plant(app, title) {
  const now = Date.now();
  const task = {
    id: 'k_check000001',
    title,
    projectId: 'j_missing000000',
    convId: 'c_missing000000',
    runId: null,
    status: 'waiting',
    summary: '',
    waitingOn: '',
    approvalId: null,
    fileId: null,
    createdAt: now,
    updatedAt: now,
    dropped: false,
  };
  app.tasks.cache.set(task.id, task);
  return task;
}

async function decide(app, decision) {
  await waitFor(() => app.runs.approvals.size > 0);
  const [id, pending] = [...app.runs.approvals.entries()][0];
  const run = pending.run;
  app.runs.resolveApproval(id, decision);
  await waitFor(() => run.done);
  return run;
}

test('the daily ceiling defaults to $25 and a too-short gap is refused', async () => {
  const dir = tempDir();
  const store = new Store(dir);
  assert.equal(store.settings.spend.dailyUsd, 25);
  assert.equal(store.settings.schedule.morningHour, 8);
  assert.equal(store.settings.schedule.everyHours, 4);
  await store.updateSettings({
    spend: { dailyUsd: 40.129 },
    schedule: { morningHour: 3, everyHours: 0.01 },
    timezone: 'Not/AZone',
  });
  assert.equal(store.settings.spend.dailyUsd, 40.13);
  assert.equal(store.settings.schedule.morningHour, 5);
  assert.equal(store.settings.schedule.everyHours, 3);
  assert.equal(store.settings.timezone, '');
  await store.updateSettings({ timezone: 'America/New_York', spend: { dailyUsd: 'lots' } });
  assert.equal(store.settings.timezone, 'America/New_York');
  assert.equal(store.settings.spend.dailyUsd, 40.13);
  const reopened = new Store(dir);
  assert.equal(reopened.settings.spend.dailyUsd, 40.13);
  assert.equal(reopened.settings.schedule.everyHours, 3);
  assert.equal(reopened.settings.timezone, 'America/New_York');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a ceiling of zero stops the next call, and raising it lets the call through', async (t) => {
  const { app, fake } = await setup(t);
  await app.store.updateSettings({ spend: { dailyUsd: 0 } });
  const voice = await resolveHomeVoice(app.store);
  const conv = app.engine.createConversation('chat', { model: voice });
  const blocked = await app.engine.send(conv, { text: 'hello' });
  await waitFor(() => blocked.done);
  const saved = await app.store.getConversation(conv.id);
  const assistant = saved.messages.find((message) => message.role === 'assistant');
  assert.match(assistant.error, /ceiling/);
  assert.equal(posts(fake).length, 0);

  await app.store.updateSettings({ spend: { dailyUsd: 25 } });
  const allowed = await app.engine.send(conv, { text: 'hello again' });
  await waitFor(() => allowed.done);
  const sent = posts(fake);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.model, 'claude-opus-5-5');
  const names = (sent[0].body.tools || []).map((tool) => tool.name);
  assert.equal(names.includes('request_send'), false);
  assert.equal(names.includes('request_payment'), false);
  assert.equal(names.includes('request_delete'), false);
  assert.equal(names.includes('report_check'), false);
});

test('a quiet check calls Claude once and writes nothing', async (t) => {
  const { app, fake } = await setup(t);
  plant(app, 'check: quiet');
  const result = await app.scheduler.check();
  assert.equal(result.status, 'quiet');
  const sent = posts(fake);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.model, 'claude-opus-5-5');
  const names = (sent[0].body.tools || []).map((tool) => tool.name);
  assert.ok(names.includes('report_check'));
  assert.ok(names.includes('request_send'));
  assert.ok(names.includes('request_payment'));
  assert.ok(names.includes('request_delete'));
  assert.equal((sent[0].body.tools || []).some((tool) => tool.type === 'web_search_20260318'), false);
  const blob = JSON.stringify(sent[0].body);
  assert.equal(blob.includes('super-secret-key-99'), false);
  assert.match(blob, /Desk Claude/);
  assert.match(blob, /check: quiet/);
  assert.match(blob, /Mail: not connected/);
  assert.equal(briefs(app).length, 0);
  assert.equal(app.tasks.list().find((task) => task.id === 'k_check000001').status, 'waiting');
});

test('a check messages him only when something needs him, and does not repeat it', async (t) => {
  const { app } = await setup(t);
  const task = plant(app, 'check: message | The brief is waiting on you.');
  const first = await app.scheduler.check();
  assert.equal(first.status, 'sent');
  await waitFor(() => briefs(app).length === 1);
  const conv = await app.store.getConversation(briefs(app)[0].id);
  assert.equal(conv.scheduler, true);
  assert.equal(conv.projectId, undefined);
  assert.match(conv.messages.map((message) => message.content).join('\n'), /The brief is waiting on you/);

  task.title = 'check: quiet';
  const second = await app.scheduler.check();
  assert.equal(second.status, 'quiet');
  const again = await app.store.getConversation(conv.id);
  assert.equal(again.messages.length, conv.messages.length);
});

test('a send waits for a yes and then sends nothing', async (t) => {
  const { app, fake } = await setup(t);
  plant(app, 'check: send | the draft letter');
  const result = await app.scheduler.check();
  assert.equal(result.status, 'sent');
  const before = posts(fake).length;
  await decide(app, { decision: 'approve' });
  assert.equal(posts(fake).length, before);
  const conv = await app.store.getConversation(briefs(app)[0].id);
  const tool = conv.messages.find((message) => message.role === 'tool');
  assert.match(tool.results[0].output, /Nothing was sent/);
  const audit = await app.store.readAudit();
  const row = audit.find((entry) => entry.kind === 'ai_action');
  assert.equal(row.action, 'send');
  assert.equal(row.decision, 'approved');
  assert.equal(row.carriedOut, false);

  plant(app, 'check: send | another note');
  await app.scheduler.check();
  await decide(app, { decision: 'deny', note: 'Not this one.' });
  const denied = await app.store.readAudit();
  assert.equal(denied.filter((entry) => entry.kind === 'ai_action' && entry.decision === 'denied').length, 1);
});

test('a delete waits, and removes one library file only when the name matches once', async (t) => {
  const { app } = await setup(t);
  const project = await app.projects.create({ title: 'Filing' });
  const first = await app.projects.addFile(project, { name: 'notes.md', text: 'one' });
  const second = await app.projects.addFile(project, { name: 'notes.md', text: 'two' });
  plant(app, 'check: delete | notes.md');

  await app.scheduler.check();
  await decide(app, { decision: 'approve' });
  const held = app.projects.get(project.id);
  assert.equal(held.library.length, 2);
  const conv = await app.store.getConversation(briefs(app)[0].id);
  assert.match(conv.messages.at(-1).results[0].output, /More than one/);

  await app.projects.deleteFile(held, second.id);
  await app.scheduler.check();
  await decide(app, { decision: 'approve' });
  const left = app.projects.get(project.id);
  assert.equal(left.library.some((file) => file.id === first.id), false);
  assert.equal(left.library.length, 0);
  const after = await app.store.getConversation(conv.id);
  assert.match(after.messages.at(-1).results[0].output, /Deleted "notes.md"/);
});

test('a payment waits and moves no money', async (t) => {
  const { app, fake } = await setup(t);
  plant(app, 'check: pay | $20');
  await app.scheduler.check();
  const before = posts(fake).length;
  await decide(app, { decision: 'approve' });
  assert.equal(posts(fake).length, before);
  const conv = await app.store.getConversation(briefs(app)[0].id);
  assert.match(conv.messages.at(-1).results[0].output, /Nothing was paid/);
});

test('a ceiling that is already spent skips the model and says so once that day', async (t) => {
  const { app, fake } = await setup(t);
  plant(app, 'check: message | This should not be asked.');
  await app.spend.record({ model: 'claude-opus-5-5', usage: { input: 1_000_000, output: 0 }, at: Date.parse('2026-12-06T12:00:00Z') });
  await app.store.updateSettings({ spend: { dailyUsd: 4 } });
  app.scheduler.now = () => Date.parse('2026-12-06T12:00:00Z');
  app.spend.now = () => Date.parse('2026-12-06T12:00:00Z');
  const first = await app.scheduler.check();
  assert.equal(first.status, 'ceiling');
  assert.equal(posts(fake).length, 0);
  await waitFor(() => briefs(app).length === 1);
  const conv = await app.store.getConversation(briefs(app)[0].id);
  assert.match(conv.messages[0].content, /ceiling/);
  const second = await app.scheduler.check();
  assert.equal(second.status, 'ceiling');
  const again = await app.store.getConversation(conv.id);
  assert.equal(again.messages.length, 1);
});

test('checks run at the morning slot and then every few hours, never as a poll', async (t) => {
  const hours = slotHours({ morningHour: 8, everyHours: 4 });
  assert.deepEqual(hours, [8, 12, 16, 20]);
  for (let i = 1; i < hours.length; i += 1) assert.ok(hours[i] - hours[i - 1] >= 3);
  assert.equal(nextSlot(Date.parse('2026-12-06T08:05:00Z'), 'UTC', { morningHour: 8, everyHours: 4 }), Date.parse('2026-12-06T12:00:00Z'));
  assert.equal(nextSlot(Date.parse('2026-12-06T20:30:00Z'), 'UTC', { morningHour: 8, everyHours: 4 }), Date.parse('2026-12-07T08:00:00Z'));

  const { app, fake } = await setup(t);
  let clock = Date.parse('2026-12-06T08:05:00Z');
  app.scheduler.now = () => clock;
  app.spend.now = () => clock;
  app.scheduler.state.lastCheckAt = null;
  await app.scheduler.start();
  assert.equal(posts(fake).length, 0, 'a first boot does not catch up');
  app.scheduler.stop();

  clock = Date.parse('2026-12-06T07:00:00Z');
  app.scheduler.state.lastCheckAt = null;
  await app.scheduler.start();
  for (let i = 0; i < 20; i += 1) await app.scheduler.onWake();
  assert.equal(posts(fake).length, 0);

  clock = Date.parse('2026-12-06T08:05:00Z');
  await app.scheduler.onWake();
  assert.equal(posts(fake).length, 1);

  clock = Date.parse('2026-12-06T08:30:00Z');
  await app.scheduler.onWake();
  assert.equal(posts(fake).length, 1);

  clock = Date.parse('2026-12-06T20:05:00Z');
  await app.scheduler.onWake();
  assert.equal(posts(fake).length, 2, 'missed slots collapse into one check');

  clock = Date.parse('2026-12-07T07:00:00Z');
  for (let i = 0; i < 20; i += 1) await app.scheduler.onWake();
  assert.equal(posts(fake).length, 2);
});
