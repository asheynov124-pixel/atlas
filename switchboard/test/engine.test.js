import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { buildHistory, resolveHomeVoice } from '../server/engine.js';
import { forgetModels } from '../server/providers.js';
import { startFakeChat, startFakeAnthropic, startFakeResponses, tempDir, waitFor } from './helpers.js';

async function setup(t, fakes) {
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  const providers = {};
  for (const [key, { fake, type }] of Object.entries(fakes)) {
    const provider = { id: `p_${key}0000`, name: key, preset: 'custom', type, baseUrl: fake.url, apiKey: 'test-key', extraModels: [] };
    app.store.config.providers.push(provider);
    providers[key] = provider;
    t.after(fake.close);
    t.after(() => forgetModels(provider.id));
  }
  // Keep approved test commands out of the real home directory.
  await app.store.updateSettings({ terminal: { cwd: dir, shell: '/bin/sh', timeoutSec: 20 } });
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, providers, dir, model: (key, id) => ({ providerId: providers[key].id, id }) };
}

// Sends a message and waits for the run to finish, answering any approval
// requests with `decide`.
async function sendAndWait(app, conv, body, decide = () => ({ decision: 'approve' })) {
  const run = await app.engine.send(conv, body);
  const events = [];
  run.subscribe((event) => {
    events.push(event);
    if (event.type === 'approval_request') setImmediate(() => app.runs.resolveApproval(event.data.approvalId, decide(event.data)));
  });
  await waitFor(() => run.done, { timeout: 15_000 });
  return { run, events, types: events.map((e) => e.type) };
}

test('home voice is Claude Opus 5.5 and asks for adaptive thinking', async (t) => {
  const fake = await startFakeAnthropic({ models: ['claude-sonnet-5-5', 'claude-opus-5-5'] });
  const { app, providers } = await setup(t, {
    other: { fake: await startFakeChat({ models: ['other-model'] }), type: 'chat' },
    claude: { fake, type: 'anthropic' },
  });
  const voice = await resolveHomeVoice(app.store);
  assert.equal(voice.providerId, providers.claude.id);
  assert.equal(voice.id, 'claude-opus-5-5');
  const conv = app.engine.createConversation('chat', { model: voice });
  await sendAndWait(app, conv, { text: 'hello' });
  const sent = fake.requests.filter((r) => r.method === 'POST').at(-1);
  assert.equal(sent.body.model, 'claude-opus-5-5');
  assert.deepEqual(sent.body.thinking, { type: 'adaptive', display: 'summarized' });
  assert.match(sent.body.system, /^You are Claude\./);
  assert.match(sent.body.system, /search the web, run code, and read and write files/);
  assert.deepEqual(
    (sent.body.tools || []).map((tool) => tool.type).filter(Boolean),
    ['web_search_20260318', 'code_execution_20260521'],
  );
});

test('home voice keeps looking when an earlier Claude connection does not list Opus', async (t) => {
  const early = await startFakeAnthropic({ models: ['claude-test-1'] });
  const later = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const { app, providers } = await setup(t, {
    early: { fake: early, type: 'anthropic' },
    later: { fake: later, type: 'anthropic' },
  });
  const voice = await resolveHomeVoice(app.store);
  assert.equal(voice.providerId, providers.later.id);
  assert.equal(voice.id, 'claude-opus-5-5');
});

test('home voice pins Opus 5.5 to the first Claude connection only after every list misses it', async (t) => {
  const early = await startFakeAnthropic({ models: ['claude-test-1'] });
  const later = await startFakeAnthropic({ models: ['claude-sonnet-5-5'] });
  const { app, providers } = await setup(t, {
    early: { fake: early, type: 'anthropic' },
    later: { fake: later, type: 'anthropic' },
  });
  const voice = await resolveHomeVoice(app.store);
  assert.equal(voice.providerId, providers.early.id);
  assert.equal(voice.id, 'claude-opus-5-5');
  assert.equal(voice.label, 'Claude Opus 5.5');
});

test('home voice is pinned to Opus 5.5 when the live list has not caught up', async (t) => {
  const fake = await startFakeAnthropic({ models: ['claude-test-1'] });
  const { app } = await setup(t, { claude: { fake, type: 'anthropic' } });
  const voice = await resolveHomeVoice(app.store);
  assert.equal(voice.id, 'claude-opus-5-5');
  assert.equal(voice.label, 'Claude Opus 5.5');
});

test('Claude home thread shows web search, code, and files, and Anthropic runs them', async (t) => {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const { app } = await setup(t, { claude: { fake, type: 'anthropic' } });
  const voice = await resolveHomeVoice(app.store);
  const conv = app.engine.createConversation('chat', { model: voice });
  const { types } = await sendAndWait(app, conv, { text: 'search: opus\ncode: print(1)\nfile: notes.txt' });
  assert.ok(types.includes('server_tool'));
  const assistant = conv.messages.find((m) => m.role === 'assistant');
  assert.deepEqual(assistant.serverTools.map((call) => call.name), ['web_search', 'code_execution', 'text_editor_code_execution']);
  assert.match(assistant.serverTools[0].output, /https:\/\/example\.test\/search/);
  assert.match(assistant.serverTools[1].output, /exit code 0/);
  assert.equal(assistant.serverTools[1].files[0].filename, 'notes.txt');
  assert.equal(assistant.serverTools[1].files[0].preview, 'notes file');
  assert.equal(assistant.serverTools[2].output, 'Created the file.');
  assert.equal(conv.messages.some((m) => m.role === 'tool'), false);
  assert.deepEqual(
    conv.artifacts.map((item) => item.text).sort(),
    ['hello', 'notes file'],
  );
  assert.ok(conv.artifacts.every((item) => item.kind === 'file' && item.id));
  const names = fake.requests.filter((r) => r.method === 'POST').at(-1).body.tools.map((tool) => tool.name);
  assert.deepEqual(names.slice(0, 3), ['generate_image', 'edit_image', 'generate_video']);
  assert.deepEqual(names.slice(-2), ['web_search', 'code_execution']);
});

test('a paused Claude turn continues in the same thread', async (t) => {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const { app } = await setup(t, { claude: { fake, type: 'anthropic' } });
  const voice = await resolveHomeVoice(app.store);
  const conv = app.engine.createConversation('chat', { model: voice });
  await sendAndWait(app, conv, { text: 'pause: keep going' });
  const posts = fake.requests.filter((r) => r.method === 'POST');
  assert.equal(posts.length, 2);
  assert.equal(posts[1].body.container, 'ctr_test');
  assert.equal(conv.messages.filter((m) => m.role === 'assistant').length, 2);
  assert.equal(conv.messages.at(-1).stop, 'end');
});

test('home voice refuses to start without a Claude connection', async (t) => {
  const { app } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  await assert.rejects(resolveHomeVoice(app.store), (err) => err.status === 400 && /Claude Opus 5\.5/.test(err.message));
});

test('chat: streams a reply, stores it, and titles the conversation', async (t) => {
  const { app, model } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small') });
  const { types, events } = await sendAndWait(app, conv, { text: 'What is a tort?' });
  assert.deepEqual([types[0], types[1], types[2]], ['user_message', 'title', 'message_start']);
  assert.equal(types.at(-1), 'done');
  assert.ok(types.includes('delta'));
  assert.equal(conv.title, 'What is a tort?');
  assert.equal(conv.messages.length, 2);
  assert.match(conv.messages[1].content, /You said: What is a tort\?/);
  assert.equal(conv.messages[1].stop, 'end');
  // The browser never receives provider-internal replay data.
  assert.equal(events.find((e) => e.type === 'message_end').data.message.raw, undefined);

  const onDisk = JSON.parse(fs.readFileSync(path.join(app.store.dir, 'conversations', `${conv.id}.json`), 'utf8'));
  assert.equal(onDisk.messages.length, 2);
});

test('chat: a second send while one is in flight is refused', async (t) => {
  const { app, model } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small') });
  const run = await app.engine.send(conv, { text: 'one' });
  await assert.rejects(app.engine.send(conv, { text: 'two' }), (err) => err.status === 409);
  await waitFor(() => run.done);
});

test('terminal: a proposed command runs only after approval, and is logged', async (t) => {
  const { app, model, dir } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: true });
  const marker = path.join(dir, 'ran.txt');

  let sawFileBeforeApproval = null;
  const { types } = await sendAndWait(app, conv, { text: `run: echo approved > ${marker} && cat ${marker}` }, () => {
    sawFileBeforeApproval = fs.existsSync(marker);
    return { decision: 'approve' };
  });
  assert.equal(sawFileBeforeApproval, false, 'nothing ran while the request was waiting');
  assert.ok(types.indexOf('approval_request') < types.indexOf('approval_resolved'));
  assert.ok(types.includes('tool_output'));
  assert.equal(fs.readFileSync(marker, 'utf8').trim(), 'approved');

  const [, assistant, tool, final] = conv.messages;
  assert.equal(assistant.toolCalls[0].name, 'run_terminal_command');
  assert.equal(tool.role, 'tool');
  assert.equal(tool.results[0].meta.exitCode, 0);
  assert.match(tool.results[0].output, /approved\n\[exit code 0\]/);
  assert.match(final.content, /Tool said: approved/);

  await waitFor(() => fs.existsSync(path.join(app.store.dir, 'audit.jsonl')));
  const audit = await app.store.readAudit();
  const entry = audit.find((e) => e.kind === 'ai_command');
  assert.equal(entry.decision, 'approved');
  assert.match(entry.ran, /echo approved/);
  assert.equal(entry.exitCode, 0);
});

test('terminal: a denied command never runs, and the model is told', async (t) => {
  const { app, model, dir } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: true });
  const marker = path.join(dir, 'should-not-exist.txt');
  await sendAndWait(app, conv, { text: `run: touch ${marker}` }, () => ({ decision: 'deny', note: 'not today' }));
  assert.equal(fs.existsSync(marker), false);
  const tool = conv.messages.find((m) => m.role === 'tool');
  assert.equal(tool.results[0].isError, true);
  assert.match(tool.results[0].output, /declined to run this command\. Their note: not today/);
  assert.match(conv.messages.at(-1).content, /Tool said: The owner declined/);
  assert.equal((await app.store.readAudit()).find((e) => e.kind === 'ai_command').decision, 'denied');
});

test('terminal: the owner can edit a command before approving it', async (t) => {
  const { app, model } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: true });
  await sendAndWait(app, conv, { text: 'run: echo original' }, () => ({ decision: 'approve', command: 'echo edited' }));
  const result = conv.messages.find((m) => m.role === 'tool').results[0];
  assert.equal(result.meta.edited, true);
  assert.equal(result.meta.proposed, 'echo original');
  assert.match(result.output, /The owner edited the command.*echo edited\]\nedited\n\[exit code 0\]/s);
});

test('terminal: stopping a run while approval is pending denies it', async (t) => {
  const { app, model, dir } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: true });
  const marker = path.join(dir, 'never.txt');
  const run = await app.engine.send(conv, { text: `run: touch ${marker}` });
  await waitFor(() => run.events.some((e) => e.type === 'approval_request'));
  run.stop();
  await waitFor(() => run.done);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(app.runs.approvals.size, 0);
});

test('terminal: with the tool off (per chat or globally) the model is not offered it', async (t) => {
  const fake = await startFakeChat();
  const { app, model } = await setup(t, { chat: { fake, type: 'chat' } });
  const names = () => (fake.requests.at(-1).body.tools || []).map((tool) => tool.function.name);
  const off = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: false });
  await sendAndWait(app, off, { text: 'run: echo nope' });
  assert.deepEqual(names(), ['generate_image', 'edit_image', 'generate_video', 'edit_document', 'write_document']);
  assert.equal(off.messages.some((m) => m.role === 'tool'), false);

  await app.store.updateSettings({ terminal: { aiEnabled: false } });
  const globallyOff = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: true });
  await sendAndWait(app, globallyOff, { text: 'run: echo nope' });
  assert.deepEqual(names(), ['generate_image', 'edit_image', 'generate_video', 'edit_document', 'write_document']);
});

test('terminal: command output does not leak this app\'s own environment settings', async (t) => {
  const { app } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  process.env.SWITCHBOARD_PASSWORD_TEST_ONLY = 'hunter2';
  t.after(() => delete process.env.SWITCHBOARD_PASSWORD_TEST_ONLY);
  const result = await app.terminal.runOnce('env');
  assert.equal(result.exitCode, 0);
  assert.doesNotMatch(result.output, /SWITCHBOARD_/);
});

test('terminal: a command that outlives the time limit is stopped', async (t) => {
  const { app } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  await app.store.updateSettings({ terminal: { timeoutSec: 5 } });
  app.store.config.settings.terminal.timeoutSec = 1; // below the settings floor, for a fast test
  const result = await app.terminal.runOnce('echo start; sleep 30; echo end');
  assert.equal(result.timedOut, true);
  assert.match(result.output, /start/);
  assert.doesNotMatch(result.output, /end/);
  assert.ok(result.durationMs < 6000);
});

test('side by side: both models answer the same prompt, each seeing only its own lane', async (t) => {
  const chat = await startFakeChat({ name: 'left' });
  const resp = await startFakeResponses({ name: 'right' });
  const { app, model } = await setup(t, { chat: { fake: chat, type: 'chat' }, resp: { fake: resp, type: 'responses' } });
  const conv = app.engine.createConversation('compare', { lanes: { a: { model: model('chat', 'fake-small') }, b: { model: model('resp', 'grok-test') } } });
  await sendAndWait(app, conv, { text: 'first question' });
  await sendAndWait(app, conv, { text: 'second question' });

  const a = conv.messages.filter((m) => m.lane === 'a');
  const b = conv.messages.filter((m) => m.lane === 'b');
  assert.equal(a.length, 2);
  assert.equal(b.length, 2);
  assert.match(a[1].content, /^\[left:fake-small\] You said: second question/);
  assert.match(b[1].content, /^\[right:grok-test\] You said: second question/);

  // Lane A's second request holds its own first answer, never lane B's.
  const sentA = JSON.stringify(chat.requests.at(-1).body.messages);
  assert.match(sentA, /left:fake-small/);
  assert.doesNotMatch(sentA, /right:grok-test/);

  const fork = await app.engine.forkLane(conv, 'b');
  assert.equal(fork.kind, 'chat');
  assert.equal(fork.settings.model.id, 'grok-test');
  assert.deepEqual(fork.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.ok(fork.messages.every((m) => m.lane === undefined));
});

test('two AIs talk: speakers alternate, and each sees the other as a named voice', async (t) => {
  const chat = await startFakeChat({ name: 'A' });
  const claude = await startFakeAnthropic();
  const { app, model } = await setup(t, { chat: { fake: chat, type: 'chat' }, claude: { fake: claude, type: 'anthropic' } });
  const conv = app.engine.createConversation('debate', {
    rounds: 1,
    speakers: {
      a: { name: 'Advocate', role: 'Argue for the motion.', model: model('chat', 'fake-small') },
      b: { name: 'Judge', role: 'Probe the argument.', model: model('claude', 'claude-test-1') },
    },
  });
  await sendAndWait(app, conv, { text: 'Should the motion be granted?' });
  assert.deepEqual(conv.messages.map((m) => m.speaker), ['mod', 'a', 'b']);

  const toJudge = claude.requests.filter((r) => r.method === 'POST').at(-1).body;
  assert.match(toJudge.system, /Your name in this exchange is "Judge"\. The other participant is "Advocate"/);
  assert.match(toJudge.system, /Probe the argument\./);
  assert.equal(toJudge.messages.length, 1);
  assert.match(toJudge.messages[0].content, /^\[Moderator\]: Should the motion be granted\?\n\n\[Advocate\]: \[A:fake-small\]/);

  // Continuing with a moderator note: the order resumes, and the first
  // speaker now sees the other's turn plus the note as one message.
  await sendAndWait(app, conv, { text: 'Address standing.', rounds: 1 });
  assert.deepEqual(conv.messages.map((m) => m.speaker), ['mod', 'a', 'b', 'mod', 'a', 'b']);
  const toAdvocate = chat.requests.filter((r) => r.method === 'POST').at(-1).body.messages;
  assert.deepEqual(toAdvocate.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.match(toAdvocate[3].content, /^\[Judge\]: .*\n\n\[Moderator\]: Address standing\.$/s);

  // The Claude speaker's own earlier turn is replayed with its signed thinking.
  const judgeAgain = claude.requests.filter((r) => r.method === 'POST').at(-1).body.messages;
  assert.equal(judgeAgain[1].role, 'assistant');
  assert.equal(judgeAgain[1].content[0].type, 'thinking');
});

test('two AIs talk: a topic is required to begin', async (t) => {
  const { app, model } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('debate', {
    speakers: { a: { name: 'One', model: model('chat', 'fake-small') }, b: { name: 'Two', model: model('chat', 'fake-large') } },
  });
  await assert.rejects(app.engine.send(conv, { text: '  ' }), (err) => err.status === 400);
});

test('co-write: the model edits the shared document through tools, with undo', async (t) => {
  const fake = await startFakeChat();
  const { app, model } = await setup(t, { chat: { fake, type: 'chat' } });
  const conv = app.engine.createConversation('cowrite', { model: model('chat', 'fake-small') });

  const first = await sendAndWait(app, conv, { text: 'write: The quick brown fox.' });
  assert.equal(conv.doc.text, 'The quick brown fox.');
  assert.ok(first.types.includes('doc_update'));
  // The empty document was described to the model in the message itself.
  assert.match(fake.requests.find((r) => r.method === 'POST').body.messages[1].content, /^\[The shared document is empty\.\]\n\nwrite:/);

  await sendAndWait(app, conv, { text: 'edit: quick brown => slow red' });
  assert.equal(conv.doc.text, 'The slow red fox.');
  // The model already knows the document from its own edits, so it is not resent.
  const lastUser = fake.requests.at(-1).body.messages.filter((m) => m.role === 'user').at(-1);
  assert.equal(lastUser.content, 'edit: quick brown => slow red');

  // A passage that is missing, or not unique, changes nothing and says why.
  await sendAndWait(app, conv, { text: 'edit: purple => green' });
  assert.equal(conv.doc.text, 'The slow red fox.');
  assert.match(conv.messages.at(-1).content, /old_text was not found/);

  // The owner edits by hand; the next message carries the new text.
  await app.engine.editDocument(conv, 'Owner rewrote this. Owner rewrote this.');
  await sendAndWait(app, conv, { text: 'edit: Owner rewrote this. => x' });
  assert.match(fake.requests.at(-2).body.messages.filter((m) => m.role === 'user').at(-1).content, /<document>\nOwner rewrote this\. Owner rewrote this\.\n<\/document>/);
  assert.match(conv.messages.at(-1).content, /appears 2 times/);

  await app.engine.undoDocument(conv);
  assert.equal(conv.doc.text, 'The slow red fox.');
});

test('a chat document is an artifact, with the previous text kept for before-and-after', async (t) => {
  const fake = await startFakeChat();
  const { app, model } = await setup(t, { chat: { fake, type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small') });
  const first = await sendAndWait(app, conv, { text: 'write: # Memo\n\nThe quick brown fox.' });
  const update = first.events.find((event) => event.type === 'doc_update');
  assert.equal(conv.doc.text, '# Memo\n\nThe quick brown fox.');
  assert.equal(update.data.title, 'Memo');
  assert.equal(update.data.before, '');
  assert.equal(update.data.canUndo, true);
  // An ordinary chat does not describe an empty document until one exists.
  assert.equal(fake.requests.find((request) => request.method === 'POST').body.messages.at(-1).content, 'write: # Memo\n\nThe quick brown fox.');

  await sendAndWait(app, conv, { text: 'edit: quick brown => slow red' });
  assert.equal(conv.doc.text, '# Memo\n\nThe slow red fox.');
  const edited = fake.requests.at(-1).body.messages.filter((message) => message.role === 'user').at(-1);
  assert.equal(edited.content, 'edit: quick brown => slow red');

  await app.engine.undoDocument(conv);
  assert.equal(conv.doc.text, '# Memo\n\nThe quick brown fox.');
});

test('history: a tool call left without a result gets a stand-in so the next request is valid', () => {
  const history = buildHistory([
    { role: 'user', content: 'go' },
    { role: 'assistant', content: 'On it.', toolCalls: [{ id: 'c1', name: 'run_terminal_command', input: { command: 'ls' } }] },
    { role: 'user', content: 'hello?' },
    { role: 'assistant', content: '', error: 'The provider returned an error.' },
    { role: 'user', content: 'again' },
  ]);
  assert.deepEqual(history.map((m) => m.role), ['user', 'assistant', 'tool', 'user', 'user']);
  assert.equal(history[2].results[0].callId, 'c1');
  assert.equal(history[2].results[0].isError, true);
});

test('a provider failure is recorded on the message instead of crashing the run', async (t) => {
  const { app, model } = await setup(t, { chat: { fake: await startFakeChat({ reject: () => ({ status: 429, message: 'quota exceeded' }) }), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small') });
  const { types } = await sendAndWait(app, conv, { text: 'hello' });
  assert.equal(types.at(-1), 'done');
  assert.match(conv.messages.at(-1).error, /rate limit or quota was reached \(429\)\. quota exceeded/);
});
