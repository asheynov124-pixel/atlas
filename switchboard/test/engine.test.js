import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { buildHistory, cleanSettings } from '../server/engine.js';
import { forgetModels } from '../server/providers.js';
import { startFakeChat, startFakeAnthropic, startFakeResponses, startFakeMeta, tempDir, waitFor } from './helpers.js';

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

test('chat: streams a reply, stores it, and titles the conversation', async (t) => {
  const { app, model } = await setup(t, { chat: { fake: await startFakeChat(), type: 'chat' } });
  const conv = app.engine.createConversation('chat', { model: model('chat', 'fake-small') });
  const { types, events } = await sendAndWait(app, conv, { text: 'What is a heap?' });
  assert.deepEqual([types[0], types[1], types[2]], ['user_message', 'title', 'message_start']);
  assert.equal(types.at(-1), 'done');
  assert.ok(types.includes('delta'));
  assert.equal(conv.title, 'What is a heap?');
  assert.equal(conv.messages.length, 2);
  assert.match(conv.messages[1].content, /You said: What is a heap\?/);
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
  const off = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: false });
  await sendAndWait(app, off, { text: 'run: echo nope' });
  const offered = () => (fake.requests.at(-1).body.tools || []).map((tool) => tool.function.name);
  assert.deepEqual(offered(), ['web_search', 'read_page', 'make_file']);
  assert.equal(off.messages.some((m) => m.role === 'tool'), false);

  await app.store.updateSettings({ terminal: { aiEnabled: false } });
  const globallyOff = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), terminal: true });
  await sendAndWait(app, globallyOff, { text: 'run: echo nope' });
  assert.deepEqual(offered(), ['web_search', 'read_page', 'make_file']);

  // With web access off as well, only the harmless file-making tool is left.
  const bare = app.engine.createConversation('chat', { model: model('chat', 'fake-small'), web: false });
  await sendAndWait(app, bare, { text: 'hello' });
  assert.deepEqual(offered(), ['make_file']);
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
      a: { name: 'Builder', role: 'Propose a design.', model: model('chat', 'fake-small') },
      b: { name: 'Critic', role: 'Probe the design.', model: model('claude', 'claude-test-1') },
    },
  });
  await sendAndWait(app, conv, { text: 'Should we build it?' });
  assert.deepEqual(conv.messages.map((m) => m.speaker), ['mod', 'a', 'b']);

  const toCritic = claude.requests.filter((r) => r.method === 'POST').at(-1).body;
  assert.match(toCritic.system, /Your name in this exchange is "Critic"\. The other participant is "Builder"/);
  assert.match(toCritic.system, /Probe the design\./);
  assert.equal(toCritic.messages.length, 1);
  assert.match(toCritic.messages[0].content, /^\[Moderator\]: Should we build it\?\n\n\[Builder\]: \[A:fake-small\]/);

  // Continuing with a moderator note: the order resumes, and the first
  // speaker now sees the other's turn plus the note as one message.
  await sendAndWait(app, conv, { text: 'Address cost.', rounds: 1 });
  assert.deepEqual(conv.messages.map((m) => m.speaker), ['mod', 'a', 'b', 'mod', 'a', 'b']);
  const toBuilder = chat.requests.filter((r) => r.method === 'POST').at(-1).body.messages;
  assert.deepEqual(toBuilder.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.match(toBuilder[3].content, /^\[Critic\]: .*\n\n\[Moderator\]: Address cost\.$/s);

  // The Claude speaker's own earlier turn is replayed with its signed thinking.
  const criticAgain = claude.requests.filter((r) => r.method === 'POST').at(-1).body.messages;
  assert.equal(criticAgain[1].role, 'assistant');
  assert.equal(criticAgain[1].content[0].type, 'thinking');
});

test('round table of three: seats speak in order, each sees the others by name, and a seat can join later', async (t) => {
  const chat = await startFakeChat({ name: 'A' });
  const claude = await startFakeAnthropic();
  const { app, model } = await setup(t, { chat: { fake: chat, type: 'chat' }, claude: { fake: claude, type: 'anthropic' } });
  const conv = app.engine.createConversation('debate', {
    rounds: 1,
    speakers: {
      a: { name: 'Optimist', role: 'Make the case.', model: model('chat', 'fake-small') },
      b: { name: 'Skeptic', role: 'Find the holes.', model: model('chat', 'fake-large') },
      c: { name: 'Synthesizer', role: 'Weigh both.', model: model('claude', 'claude-test-1') },
    },
  });
  await sendAndWait(app, conv, { text: 'Should we ship it?' });
  assert.deepEqual(conv.messages.map((m) => m.speaker), ['mod', 'a', 'b', 'c']);
  assert.deepEqual(conv.messages.slice(1).map((m) => m.speakerName), ['Optimist', 'Skeptic', 'Synthesizer']);

  const toThird = claude.requests.filter((r) => r.method === 'POST').at(-1).body;
  assert.match(toThird.system, /between three AI models/);
  assert.match(toThird.system, /Your name in this exchange is "Synthesizer"\. The other participants are "Optimist" and "Skeptic"/);
  assert.equal(toThird.messages.length, 1);
  assert.match(toThird.messages[0].content, /^\[Moderator\]: Should we ship it\?\n\n\[Optimist\]: .*\n\n\[Skeptic\]: /s);

  // Two rounds of three is six turns, picking up after the last speaker.
  await sendAndWait(app, conv, { rounds: 2 });
  assert.deepEqual(conv.messages.map((m) => m.speaker), ['mod', 'a', 'b', 'c', 'a', 'b', 'c', 'a', 'b', 'c']);

  // A fourth seat joins; names are kept distinct. The third seat spoke last,
  // so the newcomer is next and the order carries on from there.
  conv.settings = cleanSettings('debate', { speakers: { d: { name: 'skeptic', role: '', model: model('chat', 'fake-small') } } }, conv.settings);
  assert.deepEqual(Object.keys(conv.settings.speakers), ['a', 'b', 'c', 'd']);
  assert.equal(conv.settings.speakers.d.name, 'skeptic (2)');
  await sendAndWait(app, conv, { text: 'Welcome the newcomer.', rounds: 1 });
  assert.deepEqual(conv.messages.slice(-4).map((m) => m.speaker), ['d', 'a', 'b', 'c']);

  // A seat sent as null leaves; the first two cannot.
  const fewer = cleanSettings('debate', { speakers: { a: null, c: null } }, conv.settings);
  assert.deepEqual(Object.keys(fewer.speakers), ['a', 'b', 'd']);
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

// ---------------------------------------------------------------- Muse on Meta's Responses API

async function museSetup(t, options) {
  const fake = await startFakeMeta(options);
  const ctx = await setup(t, { muse: { fake, type: 'responses' } });
  ctx.providers.muse.preset = 'meta';
  return { ...ctx, fake, posts: (suffix) => fake.requests.filter((r) => r.method === 'POST' && r.url.endsWith(suffix)).map((r) => r.body) };
}

test('Muse: sealed reasoning is asked for, kept, and handed back through a tool loop and the next message', async (t) => {
  const { app, model, posts } = await museSetup(t);
  const conv = app.engine.createConversation('chat', { model: model('muse', 'muse-spark-1.3'), terminal: true });
  const { events } = await sendAndWait(app, conv, { text: 'run: echo sealed' });

  // Nothing was refused: no compatibility retry, no error.
  assert.deepEqual(conv.messages.map((m) => m.role), ['user', 'assistant', 'tool', 'assistant']);
  assert.ok(conv.messages.every((m) => !m.error && !m.notice), JSON.stringify(conv.messages.map((m) => m.error || m.notice)));
  assert.match(conv.messages.at(-1).content, /Tool said: sealed/);

  const [first, second] = posts('/responses');
  assert.deepEqual(first.include, ['reasoning.encrypted_content']);
  assert.equal(first.store, false);
  assert.deepEqual(first.reasoning, { summary: 'auto' });
  assert.equal(first.truncation, undefined);

  // Step two carries step one back exactly: sealed reasoning, the labelled
  // preamble, the tool call, then the result.
  assert.deepEqual(second.input.slice(-4).map((i) => i.type || i.role), ['reasoning', 'message', 'function_call', 'function_call_output']);
  const [reasoning, preamble, call, result] = second.input.slice(-4);
  assert.deepEqual(reasoning, { type: 'reasoning', summary: [], encrypted_content: 'sealed-1' });
  assert.equal(preamble.phase, 'commentary');
  assert.deepEqual(preamble.content, [{ type: 'output_text', text: 'Let me check.' }]);
  assert.equal(result.call_id, call.call_id);

  // The sealed data stays on the server: the browser is never sent it.
  assert.ok(!JSON.stringify(events).includes('sealed-1'));
  assert.equal(conv.messages[1].raw.kind, 'responses');
  assert.equal(conv.messages[1].thinking, 'thinking it through');

  // A later message replays both earlier turns, each with its own reasoning.
  await sendAndWait(app, conv, { text: 'And then?' });
  assert.equal(conv.messages.at(-1).error, undefined);
  const third = posts('/responses').at(-1);
  assert.deepEqual(third.input.filter((i) => i.type === 'reasoning').map((i) => i.encrypted_content), ['sealed-1', 'sealed-2']);
  assert.equal(third.input.at(-1).role, 'user');
});

test('Muse: turns from another model are replayed in a form Meta accepts', async (t) => {
  const { app, model, providers, posts } = await museSetup(t);
  const other = await startFakeChat();
  t.after(other.close);
  const chat = { id: 'p_other0000', name: 'other', preset: 'custom', type: 'chat', baseUrl: other.url, apiKey: 'k', extraModels: [] };
  app.store.config.providers.push(chat);
  t.after(() => forgetModels(chat.id));

  // The tool loop happens on a different service, then the owner switches to Muse.
  const conv = app.engine.createConversation('chat', { model: { providerId: chat.id, id: 'fake-small' }, terminal: true });
  await sendAndWait(app, conv, { text: 'run: echo elsewhere' });
  conv.settings = cleanSettings('chat', { model: model('muse', 'muse-spark-1.3') }, conv.settings);
  await sendAndWait(app, conv, { text: 'Carry on.' });

  const reply = conv.messages.at(-1);
  assert.equal(reply.error, undefined);
  assert.equal(reply.notice, undefined, 'accepted first time, with no retry');
  const sent = posts('/responses').at(-1).input;
  const preamble = sent.find((i) => i.role === 'assistant' && i.phase);
  assert.deepEqual(preamble, { type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: 'Let me check.' }] });
  assert.equal(sent.filter((i) => i.type === 'reasoning').length, 0, 'another model has no sealed reasoning to send');
  assert.ok(providers.muse);
});

test('Muse: if the richer API style refuses outright, the reply still arrives through chat completions, and says so', async (t) => {
  const { app, model, posts } = await museSetup(t, { refuseResponses: true });
  const conv = app.engine.createConversation('chat', { model: model('muse', 'muse-spark-1.3') });
  await sendAndWait(app, conv, { text: 'Hello there.' });
  const reply = conv.messages.at(-1);
  assert.equal(reply.error, undefined);
  assert.match(reply.content, /\[chat style\] You said: Hello there\./);
  assert.match(reply.notice, /simpler API style/);
  assert.equal(posts('/responses').length, 2, 'the full form, then the plain form');
  assert.equal(posts('/responses')[1].include, undefined);
  assert.equal(posts('/chat/completions').length, 1);
});

test('Responses API for other services is unchanged: no sealed reasoning is requested or replayed', async (t) => {
  const fake = await startFakeResponses();
  const { app, model } = await setup(t, { grok: { fake, type: 'responses' } });
  const conv = app.engine.createConversation('chat', { model: model('grok', 'grok-test'), terminal: true });
  await sendAndWait(app, conv, { text: 'run: echo plain' });
  const bodies = fake.requests.filter((r) => r.method === 'POST').map((r) => r.body);
  assert.ok(bodies.every((b) => b.include === undefined && b.reasoning === undefined));
  assert.deepEqual(bodies[1].input.slice(-3).map((i) => i.type || i.role), ['assistant', 'function_call', 'function_call_output']);
  assert.equal(bodies[1].input.at(-3).phase, undefined);
  assert.equal(conv.messages[1].raw ?? null, null);
});
