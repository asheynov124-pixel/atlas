import test from 'node:test';
import assert from 'node:assert/strict';
import { streamModel, listModels, forgetModels, PRESETS } from '../server/providers.js';
import { startFakeChat, startFakeResponses, startFakeAnthropic, collect } from './helpers.js';

const TOOL = {
  name: 'run_terminal_command',
  description: 'Run a command.',
  input_schema: { type: 'object', properties: { command: { type: 'string' }, reason: { type: 'string' } }, required: ['command', 'reason'] },
};

const user = (content) => ({ role: 'user', content });

test('chat completions: streams text, reasoning and usage', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const provider = { id: 'p_chat1', name: 'Fake', type: 'chat', baseUrl: fake.url, apiKey: 'sk-test' };
  const { done, text, events } = await collect(streamModel({ provider, model: 'fake-small', system: 'Be brief.', messages: [user('hello there')] }));
  assert.equal(text, '[fake:fake-small] You said: hello there');
  assert.equal(done.text, text);
  assert.equal(done.stop, 'end');
  assert.equal(done.thinking, 'thinking it over');
  assert.deepEqual(done.usage, { input: 11, output: 7 });
  assert.ok(events.some((e) => e.type === 'thinking'));
  const sent = fake.requests.at(-1);
  assert.equal(sent.headers.authorization, 'Bearer sk-test');
  assert.deepEqual(sent.body.messages[0], { role: 'system', content: 'Be brief.' });
});

test('chat completions: assembles a tool call split across chunks and replays the result', async (t) => {
  const fake = await startFakeChat();
  t.after(fake.close);
  const provider = { id: 'p_chat2', name: 'Fake', type: 'chat', baseUrl: fake.url, apiKey: '' };
  const first = await collect(streamModel({ provider, model: 'fake-small', messages: [user('run: echo hi')], tools: [TOOL] }));
  assert.equal(first.done.stop, 'tool');
  assert.deepEqual(first.done.toolCalls[0].input, { command: 'echo hi', reason: 'You asked me to run it.' });
  assert.equal(first.done.toolCalls[0].invalid, false);

  const history = [
    user('run: echo hi'),
    { role: 'assistant', content: first.done.text, toolCalls: first.done.toolCalls, raw: first.done.raw },
    { role: 'tool', results: [{ callId: first.done.toolCalls[0].id, output: 'hi\n[exit code 0]' }] },
  ];
  const second = await collect(streamModel({ provider, model: 'fake-small', messages: history, tools: [TOOL] }));
  assert.match(second.done.text, /Tool said: hi/);
  const body = fake.requests.at(-1).body;
  assert.equal(body.messages[1].tool_calls[0].function.name, 'run_terminal_command');
  assert.equal(body.messages[2].role, 'tool');
  assert.equal(body.messages[2].tool_call_id, first.done.toolCalls[0].id);
  assert.equal(fake.requests.at(-1).headers.authorization, undefined);
});

test('chat completions: Gemini-style calls (no index) keep their signed extras on replay', async (t) => {
  const fake = await startFakeChat({ gemini: true });
  t.after(fake.close);
  const provider = { id: 'p_gem', name: 'Gemini', type: 'chat', baseUrl: fake.url, apiKey: 'k' };
  const first = await collect(streamModel({ provider, model: 'fake-small', messages: [user('run: ls')], tools: [TOOL] }));
  assert.equal(first.done.toolCalls.length, 1);
  const history = [
    user('run: ls'),
    { role: 'assistant', content: first.done.text, toolCalls: first.done.toolCalls, raw: first.done.raw },
    { role: 'tool', results: [{ callId: first.done.toolCalls[0].id, output: 'file.txt' }] },
  ];
  await collect(streamModel({ provider, model: 'fake-small', messages: history, tools: [TOOL] }));
  const replayed = fake.requests.at(-1).body.messages[1].tool_calls[0];
  assert.deepEqual(replayed.extra_content, { google: { thought_signature: `sig-${first.done.toolCalls[0].id}` } });

  // A different provider must not be sent another provider's extras.
  const other = { ...provider, id: 'p_other' };
  await collect(streamModel({ provider: other, model: 'fake-small', messages: history, tools: [TOOL] }));
  assert.equal(fake.requests.at(-1).body.messages[1].tool_calls[0].extra_content, undefined);
});

test('a rejected request (HTTP 400) is retried once in compatibility form', async (t) => {
  const fake = await startFakeChat({ reject: (body) => (body.stream_options ? { status: 400, message: 'stream_options is not supported' } : null) });
  t.after(fake.close);
  const provider = { id: 'p_compat', name: 'Picky', type: 'chat', baseUrl: fake.url, apiKey: '' };
  const { events, done } = await collect(streamModel({ provider, model: 'fake-small', messages: [user('hi')] }));
  assert.ok(events.some((e) => e.type === 'compat'));
  assert.match(done.text, /You said: hi/);
  assert.equal(fake.requests.filter((r) => r.method === 'POST').length, 2);
});

test('other errors are reported, not retried', async (t) => {
  const fake = await startFakeChat({ reject: () => ({ status: 401, message: 'bad key' }) });
  t.after(fake.close);
  const provider = { id: 'p_401', name: 'Locked', type: 'chat', baseUrl: fake.url, apiKey: 'nope' };
  await assert.rejects(collect(streamModel({ provider, model: 'fake-small', messages: [user('hi')] })), (err) => err.status === 401 && /bad key/.test(err.message));
  assert.equal(fake.requests.length, 1);
});

test('Responses API (xAI / OpenAI): text, reasoning, tool call and result replay', async (t) => {
  const fake = await startFakeResponses();
  t.after(fake.close);
  const provider = { id: 'p_resp', name: 'Grok', type: 'responses', baseUrl: fake.url, apiKey: 'xai-test' };
  const plain = await collect(streamModel({ provider, model: 'grok-test', system: 'sys', messages: [user('hello')] }));
  assert.equal(plain.done.text, '[resp:grok-test] You said: hello');
  assert.equal(plain.done.thinking, 'weighing it');
  assert.deepEqual(plain.done.usage, { input: 9, output: 4 });
  const sentPlain = fake.requests.at(-1).body;
  assert.equal(sentPlain.store, false);
  assert.deepEqual(sentPlain.input[0], { role: 'system', content: 'sys' });

  const first = await collect(streamModel({ provider, model: 'grok-test', messages: [user('run: pwd')], tools: [TOOL] }));
  assert.equal(first.done.stop, 'tool');
  assert.equal(first.done.toolCalls[0].name, 'run_terminal_command');
  assert.equal(fake.requests.at(-1).body.tools[0].name, 'run_terminal_command');

  const history = [
    user('run: pwd'),
    { role: 'assistant', content: first.done.text, toolCalls: first.done.toolCalls },
    { role: 'tool', results: [{ callId: first.done.toolCalls[0].id, output: '/home' }] },
  ];
  const second = await collect(streamModel({ provider, model: 'grok-test', messages: history, tools: [TOOL] }));
  assert.match(second.done.text, /Tool said: \/home/);
  const input = fake.requests.at(-1).body.input;
  assert.equal(input.at(-2).type, 'function_call');
  assert.deepEqual(input.at(-1), { type: 'function_call_output', call_id: first.done.toolCalls[0].id, output: '/home' });
});

test('model lists: fetched live, non-chat models filtered, Gemini prefix stripped, manual ids kept', async (t) => {
  const fake = await startFakeChat({ gemini: true });
  t.after(fake.close);
  const provider = { id: 'p_models', name: 'G', type: 'chat', baseUrl: fake.url, apiKey: 'k', extraModels: ['my-private-model'] };
  const result = await listModels(provider, { refresh: true });
  assert.equal(result.error, null);
  assert.deepEqual(result.models.map((m) => m.id), ['fake-large', 'fake-small', 'my-private-model']);
  forgetModels(provider.id);
});

test('Muse (Meta): listed as a service with its address filled in; only its chat models are offered', async (t) => {
  const preset = PRESETS.find((p) => p.key === 'meta');
  assert.equal(preset.label, 'Muse (Meta)');
  assert.equal(preset.baseUrl, 'https://api.meta.ai/v1');
  assert.equal(preset.type, 'chat');
  assert.equal(preset.needsKey, true);

  // The ids Meta's API lists: three chat models, plus image, speech and segmentation models.
  const fake = await startFakeChat({ models: ['muse-spark-1.3', 'muse-wonder-1.0', 'muse-ember-1.0', 'muse-image-1.0', 'muse-voice-transcribe-1.0', 'sam-3.1'] });
  t.after(fake.close);
  const provider = { id: 'p_meta', name: 'Muse', type: preset.type, baseUrl: fake.url, apiKey: 'LLM_1_test' };
  const result = await listModels(provider, { refresh: true });
  assert.equal(result.error, null);
  assert.deepEqual(result.models.map((m) => m.id), ['muse-ember-1.0', 'muse-spark-1.3', 'muse-wonder-1.0']);
  forgetModels(provider.id);
});

test('model lists: an unreachable provider reports a readable error instead of throwing', async () => {
  const provider = { id: 'p_down', name: 'Down', type: 'chat', baseUrl: 'http://127.0.0.1:9', apiKey: '' };
  const result = await listModels(provider, { refresh: true });
  assert.deepEqual(result.models, []);
  assert.match(result.error, /Could not reach 127\.0\.0\.1:9/);
});

test('Claude: capabilities come from the Models API; thinking and signed blocks replay untouched', async (t) => {
  const fake = await startFakeAnthropic();
  t.after(fake.close);
  const provider = { id: 'p_claude', name: 'Claude', type: 'anthropic', baseUrl: fake.url, apiKey: 'sk-ant-test' };
  const models = await listModels(provider, { refresh: true });
  assert.equal(models.error, null);
  assert.deepEqual(models.models[0], { id: 'claude-test-1', label: 'Display claude-test-1', maxOutput: 32000, adaptive: true, effort: ['low', 'high'] });

  const first = await collect(streamModel({ provider, model: 'claude-test-1', system: 'sys', messages: [user('run: uname')], tools: [TOOL], effort: 'high' }));
  assert.equal(first.done.stop, 'tool');
  assert.equal(first.done.thinking, 'Considering the request.');
  assert.deepEqual(first.done.toolCalls[0].input, { command: 'uname', reason: 'You asked me to run it.' });
  assert.deepEqual(first.done.usage, { input: 21, output: 17 });

  const sent = fake.requests.at(-1);
  assert.equal(sent.headers.authorization, 'Bearer sk-ant-test');
  assert.deepEqual(sent.body.thinking, { type: 'adaptive', display: 'summarized' });
  assert.deepEqual(sent.body.output_config, { effort: 'high' });
  assert.equal(sent.body.max_tokens, 32000);
  assert.equal(sent.body.stream, true);
  // A gateway address gets none of the newer optional fields.
  assert.equal(sent.body.cache_control, undefined);
  assert.equal(sent.body.tools[0].eager_input_streaming, undefined);

  const history = [
    user('run: uname'),
    { role: 'assistant', content: first.done.text, toolCalls: first.done.toolCalls, raw: first.done.raw },
    { role: 'tool', results: [{ callId: first.done.toolCalls[0].id, output: 'Darwin', isError: false }] },
  ];
  const second = await collect(streamModel({ provider, model: 'claude-test-1', system: 'sys', messages: history, tools: [TOOL] }));
  assert.match(second.done.text, /Tool said: Darwin/);
  const replay = fake.requests.at(-1).body.messages;
  assert.deepEqual(replay[1].content.map((b) => b.type), ['thinking', 'text', 'tool_use']);
  assert.equal(replay[1].content[0].signature, 'signed-1');
  assert.equal(replay[2].content[0].type, 'tool_result');
  assert.equal(replay[2].content[0].tool_use_id, first.done.toolCalls[0].id);
  forgetModels(provider.id);
});

test('Claude: a rejected history is retried as plain text, without signed thinking', async (t) => {
  const fake = await startFakeAnthropic({
    reject: (body) => (JSON.stringify(body.messages).includes('"thinking"') ? { status: 400, message: 'thinking block does not match this conversation' } : null),
  });
  t.after(fake.close);
  const provider = { id: 'p_claude2', name: 'Claude', type: 'anthropic', baseUrl: fake.url, apiKey: 'sk-ant-test' };
  const history = [
    user('first'),
    { role: 'assistant', content: 'An earlier answer.', toolCalls: [], raw: { kind: 'anthropic', blocks: [{ type: 'thinking', thinking: 'old', signature: 'stale' }, { type: 'text', text: 'An earlier answer.' }] } },
    user('second'),
  ];
  const { events, done } = await collect(streamModel({ provider, model: 'claude-test-1', messages: history }));
  assert.ok(events.some((e) => e.type === 'compat'));
  assert.match(done.text, /You said: second/);
  assert.deepEqual(fake.requests.at(-1).body.messages[1].content, [{ type: 'text', text: 'An earlier answer.' }]);
});

test('Claude on the official API: fallbacks, caching and eager tool input are requested', async (t) => {
  const fake = await startFakeAnthropic({ models: ['claude-opus-5-5'], fallbackTo: 'claude-opus-4-8' });
  t.after(fake.close);
  // No base address on the connection means "the official API"; the SDK is
  // pointed at the stand-in through its own environment variable instead.
  process.env.ANTHROPIC_BASE_URL = fake.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  const provider = { id: 'p_official', name: 'Claude', type: 'anthropic', baseUrl: '', apiKey: 'sk-ant-test' };
  await listModels(provider, { refresh: true });

  const { done, events } = await collect(streamModel({ provider, model: 'claude-opus-5-5', messages: [user('hello')], tools: [TOOL], settings: { claudeFallback: true } }));
  const sent = fake.requests.at(-1);
  assert.equal(sent.body.fallbacks, 'default');
  assert.match(sent.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.deepEqual(sent.body.cache_control, { type: 'ephemeral' });
  assert.equal(sent.body.tools[0].eager_input_streaming, true);

  // The declined model's partial text is not part of the answer, the owner is
  // told a different model replied, and only the permitted blocks are kept.
  assert.equal(done.text, '[claude:claude-opus-5-5] You said: hello');
  assert.equal(done.servedBy, 'claude-opus-4-8');
  assert.ok(events.some((e) => e.type === 'notice' && /claude-opus-4-8 answered instead/.test(e.text)));
  assert.deepEqual(done.raw.blocks.map((b) => b.type), ['text', 'fallback', 'thinking', 'text']);

  // With the setting off, the ordinary endpoint is used.
  await collect(streamModel({ provider, model: 'claude-opus-5-5', messages: [user('hello')], settings: { claudeFallback: false } }));
  assert.equal(fake.requests.at(-1).body.fallbacks, undefined);
  assert.equal(fake.requests.at(-1).headers['anthropic-beta'], undefined);
  forgetModels(provider.id);
});

test('Claude home tools are Anthropic server tools, and a worker request does not gain them', async (t) => {
  const claude = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const chat = await startFakeChat();
  t.after(claude.close);
  t.after(chat.close);
  const anthropic = { id: 'p_native', name: 'Claude', type: 'anthropic', baseUrl: claude.url, apiKey: 'sk-ant-test' };
  const worker = { id: 'p_worker', name: 'Worker', type: 'chat', baseUrl: chat.url, apiKey: 'test' };
  const done = await collect(streamModel({ provider: anthropic, model: 'claude-opus-5-5', nativeTools: true, messages: [{ role: 'user', content: 'search: tide tables\ncode: print(1)\nfile: notes.txt' }] }));
  assert.deepEqual(done.done.serverTools.map((call) => call.name), ['web_search', 'code_execution', 'text_editor_code_execution']);
  assert.equal(done.done.toolCalls.length, 0);
  assert.equal(done.done.stop, 'end');
  const sent = claude.requests.filter((r) => r.method === 'POST').at(-1).body.tools.map((tool) => tool.type || tool.name);
  assert.deepEqual(sent, ['web_search_20260318', 'code_execution_20260521']);
  await collect(streamModel({ provider: worker, model: 'fake-small', nativeTools: true, messages: [{ role: 'user', content: 'search: tide tables' }] }));
  assert.equal(chat.requests.filter((r) => r.method === 'POST').at(-1).body.tools, undefined);
});
