import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { Store } from '../server/store.js';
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
  await app.store.updateSettings({
    timezone: 'UTC',
    about: { name: 'Adelin', preferences: 'Plain English.' },
    terminal: { cwd: dir, shell: '/bin/sh', timeoutSec: 20 },
  });
  t.after(fake.close);
  t.after(() => forgetModels(provider.id));
  t.after(async () => {
    app.scheduler.stop();
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, fake, dir, provider };
}

function posts(fake) {
  return fake.requests.filter((request) => request.method === 'POST' && request.url.split('?')[0] === '/v1/messages');
}

function routinePosts(fake) {
  return posts(fake).filter((request) => (request.body.tools || []).some((tool) => tool.name === 'routine_report'));
}

function checkPosts(fake) {
  return posts(fake).filter((request) => (request.body.tools || []).some((tool) => tool.name === 'report_check'));
}

async function decide(app, decision) {
  await waitFor(() => app.runs.approvals.size > 0);
  const [id, pending] = [...app.runs.approvals.entries()][0];
  const run = pending.run;
  app.runs.resolveApproval(id, decision);
  await waitFor(() => run.done);
  return run;
}

test('about you is short, shared, and kept with the timezone', async () => {
  const dir = tempDir();
  const store = new Store(dir);
  assert.deepEqual(store.settings.about, { name: '', preferences: '' });
  await store.updateSettings({
    about: { name: '  Adelin  ', preferences: `${'x'.repeat(500)} extra`, secret: 'super-secret-key-99' },
    timezone: 'America/New_York',
  });
  assert.equal(store.settings.about.name, 'Adelin');
  assert.equal(store.settings.about.preferences.length, 400);
  assert.equal(store.settings.about.secret, undefined);
  assert.equal(store.settings.timezone, 'America/New_York');
  await store.updateSettings({ about: 'nope', timezone: 'Not/AZone' });
  assert.equal(store.settings.about.name, 'Adelin');
  assert.equal(store.settings.timezone, 'America/New_York');
  const reopened = new Store(dir);
  assert.equal(reopened.settings.about.name, 'Adelin');
  assert.equal(reopened.settings.timezone, 'America/New_York');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a bot keeps its own rules and log, and the prompt never sees the key', async (t) => {
  const { app, fake, dir } = await setup(t);
  const clerk = await app.bots.create({ name: 'Hearing clerk', job: 'File the hearing dates.', rules: 'Clerk rule: never send.' });
  const other = await app.bots.create({ name: 'Stamp bot', job: 'Note the filing stamps.', rules: 'Stamp-only rule.' });
  const files = fs.readdirSync(path.join(dir, 'bots')).map((name) => fs.readFileSync(path.join(dir, 'bots', name), 'utf8')).join('\n');
  assert.equal(files.includes('super-secret-key-99'), false);
  assert.equal(JSON.stringify(app.bots.present(clerk)).includes('super-secret-key-99'), false);

  const conv = await app.store.getConversation(clerk.conversationId);
  assert.equal(conv.botId, clerk.id);
  assert.equal(conv.settings.terminal, false);
  const run = await app.engine.send(conv, { text: 'remember: hearing moved to Tuesday' });
  await waitFor(() => run.done);
  const saved = app.bots.get(clerk.id);
  assert.match(saved.log.at(-1).text, /Tuesday/);
  assert.equal(app.bots.get(other.id).log.length, 0);
  const body = JSON.stringify(posts(fake).at(-1).body);
  assert.equal(body.includes('super-secret-key-99'), false);
  assert.match(body, /File the hearing dates/);
  assert.match(body, /Clerk rule: never send/);
  assert.match(body, /Adelin/);
  assert.match(body, /Plain English/);
  assert.match(body, /Timezone: UTC/);
  assert.equal(body.includes('Stamp-only rule'), false);
  assert.equal((posts(fake).at(-1).body.tools || []).some((tool) => tool.name === 'run_terminal_command'), false);
  assert.equal((posts(fake).at(-1).body.tools || []).some((tool) => tool.name === 'remember'), true);
});

test('a send from a bot waits on the approval card and sends nothing', async (t) => {
  const { app, fake } = await setup(t);
  const bot = await app.bots.create({ name: 'Hearing clerk', job: 'File the hearing dates.', rules: 'Wait for a yes.' });
  const conv = await app.store.getConversation(bot.conversationId);
  const run = await app.engine.send(conv, { text: 'check: send | the letter' });
  await waitFor(() => app.runs.approvals.size > 0);
  app.runs.resolveApproval([...app.runs.approvals.keys()][0], { decision: 'approve' });
  await waitFor(() => run.done);
  const saved = await app.store.getConversation(conv.id);
  const tool = saved.messages.find((message) => message.role === 'tool');
  assert.match(tool.results[0].output, /Nothing was sent/);
  assert.equal(posts(fake).some((request) => JSON.stringify(request.body).includes('super-secret-key-99')), false);
});

test('a routine is a scheduled task, writes its own log, and does not poll', async (t) => {
  const { app, fake } = await setup(t);
  const bot = await app.bots.create({ name: 'Hearing clerk', job: 'File the hearing dates.', rules: 'Clerk rule only.' });
  const other = await app.bots.create({ name: 'Stamp bot', job: 'Note the stamps.', rules: 'Stamp-only rule.' });
  const routine = await app.bots.addRoutine(bot, {
    title: 'Afternoon pass',
    instruction: 'routine: quiet | noted the desk',
    morningHour: 10,
    everyHours: 3,
  });
  routine.createdAt = Date.parse('2026-12-06T10:30:00Z');
  routine.lastRunAt = null;
  await app.bots.save(bot);

  let clock = Date.parse('2026-12-06T10:30:00Z');
  app.scheduler.now = () => clock;
  app.spend.now = () => clock;
  app.scheduler.state.lastCheckAt = null;
  await app.scheduler.start();
  assert.equal(routinePosts(fake).length, 0, 'a new routine does not catch up a slot that already passed');

  clock = Date.parse('2026-12-06T13:05:00Z');
  app.scheduler.state.lastCheckAt = Date.parse('2026-12-06T12:00:00Z');
  await app.scheduler.start();
  assert.equal(routinePosts(fake).length, 1);
  assert.equal(checkPosts(fake).length, 0, 'a routine-only slot does not run the morning check');
  const body = JSON.stringify(routinePosts(fake)[0].body);
  assert.equal(body.includes('super-secret-key-99'), false);
  assert.match(body, /File the hearing dates/);
  assert.match(body, /Adelin/);
  assert.equal(body.includes('Stamp-only rule'), false);
  await waitFor(() => app.bots.get(bot.id).log.some((line) => /noted the desk/.test(line.text)));
  const thread = await app.store.getConversation(bot.conversationId);
  assert.equal(thread.messages.length, 0, 'a quiet routine does not open a conversation');
  assert.equal(app.bots.get(other.id).log.length, 0);

  const afterQuiet = routinePosts(fake).length;
  clock = Date.parse('2026-12-06T13:30:00Z');
  await app.scheduler.onWake();
  assert.equal(routinePosts(fake).length, afterQuiet);
  assert.equal(checkPosts(fake).length, 0);

  clock = Date.parse('2026-12-06T19:05:00Z');
  await app.scheduler.onWake();
  assert.equal(routinePosts(fake).length, afterQuiet + 1, 'missed routine slots collapse into one run');
  assert.equal(checkPosts(fake).length, 1, 'the morning check still runs when its own slot is due');
});

test('a routine that needs him is posted on the bot thread and can be answered', async (t) => {
  const { app, fake } = await setup(t);
  const bot = await app.bots.create({ name: 'Hearing clerk', job: 'File the hearing dates.', rules: 'Say when a date moved.' });
  const routine = await app.bots.addRoutine(bot, {
    title: 'Afternoon pass',
    instruction: 'routine: message | The hearing moved.',
    morningHour: 10,
    everyHours: 3,
  });
  routine.createdAt = Date.parse('2026-12-06T10:30:00Z');
  await app.bots.save(bot);
  const clock = Date.parse('2026-12-06T13:05:00Z');
  app.scheduler.now = () => clock;
  app.spend.now = () => clock;
  app.scheduler.state.lastCheckAt = Date.parse('2026-12-06T12:00:00Z');
  await app.scheduler.start();
  const convId = bot.conversationId;
  await waitFor(() => !app.runs.activeFor(convId));
  const conv = await app.store.getConversation(convId);
  assert.equal(conv.messages[0].role, 'user');
  assert.equal(conv.messages[0].content, 'Routine.');
  assert.match(conv.messages.map((message) => message.content).join('\n'), /The hearing moved/);
  const before = posts(fake).length;
  const reply = await app.engine.send(conv, { text: 'Move it to Thursday.' });
  await waitFor(() => reply.done);
  assert.ok(posts(fake).length > before);
  const saved = await app.store.getConversation(convId);
  assert.equal(saved.messages.find((message) => message.role === 'assistant' && message.error), undefined);
});

test('a routine send waits for a yes and then sends nothing', async (t) => {
  const { app, fake } = await setup(t);
  const bot = await app.bots.create({ name: 'Hearing clerk', job: 'File the hearing dates.', rules: 'Wait for a yes.' });
  const routine = await app.bots.addRoutine(bot, {
    title: 'Afternoon pass',
    instruction: 'routine: send | the draft letter',
    morningHour: 10,
    everyHours: 3,
  });
  routine.createdAt = Date.parse('2026-12-06T10:30:00Z');
  await app.bots.save(bot);
  const clock = Date.parse('2026-12-06T13:05:00Z');
  app.scheduler.now = () => clock;
  app.spend.now = () => clock;
  app.scheduler.state.lastCheckAt = Date.parse('2026-12-06T12:00:00Z');
  await app.scheduler.start();
  const before = posts(fake).length;
  await decide(app, { decision: 'approve' });
  assert.equal(posts(fake).length, before);
  const conv = await app.store.getConversation(bot.conversationId);
  const tool = conv.messages.find((message) => message.role === 'tool');
  assert.match(tool.results[0].output, /Nothing was sent/);
});

test('deleting a bot removes its thread, and the phone API does not return the key', async (t) => {
  const { app, dir } = await setup(t);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: app.auth.firstRunPassword }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const created = await fetch(`${base}/api/bots`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'Hearing clerk', job: 'File the hearing dates.', rules: 'Clerk rule.' }),
  });
  const body = await created.json();
  assert.equal(created.status, 200);
  assert.equal(JSON.stringify(body).includes('super-secret-key-99'), false);
  assert.equal(body.bot.job, 'File the hearing dates.');
  const listed = await fetch(`${base}/api/bots`, { headers: { cookie } });
  const list = await listed.json();
  assert.equal(list.about.name, 'Adelin');
  assert.equal(list.bots.length, 1);
  const id = body.bot.id;
  const convId = body.bot.conversationId;
  const removed = await fetch(`${base}/api/bots/${id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal(removed.status, 200);
  assert.equal(app.bots.get(id), null);
  assert.equal(await app.store.getConversation(convId), null);
  assert.equal(fs.existsSync(path.join(dir, 'bots', `${id}.json`)), false);
});
