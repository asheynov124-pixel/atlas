import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-test-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';

const { ensureDirs } = await import('../src/server/config.ts');
const { db } = await import('../src/server/db.ts');
const { mock, mockCalls } = await import('../src/server/llm/mock.ts');
const { runAgent, newBudget } = await import('../src/server/agent/loop.ts');
const { fsTools } = await import('../src/server/agent/tools/fs.ts');
const { parseTextToolCalls } = await import('../src/server/llm/openai-chat.ts');
const { extractJson, resolveInside } = await import('../src/server/util.ts');

before(() => { ensureDirs(); db(); });

test('agent loop runs tools, validates input and finishes', async () => {
  const ws = fs.mkdtempSync(path.join(dir, 'ws-'));
  mock.reset();
  mock.push(
    { text: 'Writing a file.', toolCalls: [{ name: 'write_file', input: { path: 'src/a.txt', content: 'hello' } }] },
    { toolCalls: [{ name: 'write_file', input: { path: 'x.txt' } }] }, // missing content → validation error
    { toolCalls: [{ name: 'read_file', input: { path: '../../etc/passwd' } }] }, // escape attempt
    (req) => ({ text: `Done. Saw ${req.messages.length} messages.` }),
  );
  const events: any[] = [];
  const r = await runAgent({
    model: 'mock:mock-1', system: 'test', messages: [{ role: 'user', parts: [{ type: 'text', text: 'go' }] }],
    tools: fsTools(ws), signal: new AbortController().signal, onEvent: (e) => events.push(e),
  });
  assert.equal(r.stop, 'end');
  assert.equal(fs.readFileSync(path.join(ws, 'src/a.txt'), 'utf8'), 'hello');
  const results = events.filter((e) => e.type === 'tool_result');
  assert.equal(results.length, 3);
  assert.match(results[1].output, /Missing required field "content"/);
  assert.ok(results[2].isError && /escapes/.test(results[2].output));
  assert.match(r.text, /Done\. Saw 7 messages/);
  // Tool results were returned in one user message after each assistant turn.
  const last = mockCalls.at(-1)!;
  assert.equal(last.messages.at(-2)!.parts[0].type, 'tool_result');
});

test('budget stops runaway loops', async () => {
  mock.reset();
  for (let i = 0; i < 10; i++) mock.push({ toolCalls: [{ name: 'list_files', input: {} }] });
  const ws = fs.mkdtempSync(path.join(dir, 'ws-'));
  const r = await runAgent({ model: 'mock:mock-1', system: '', messages: [{ role: 'user', parts: [{ type: 'text', text: 'loop' }] }], tools: fsTools(ws), signal: new AbortController().signal, budget: newBudget(0, 3) });
  assert.equal(r.stop, 'steps');
});

test('Hermes text tool calls are parsed', () => {
  const { calls, rest } = parseTextToolCalls('Sure.\n<tool_call>\n{"name": "web_search", "arguments": {"query": "x"}}\n</tool_call>');
  assert.deepEqual(calls, [{ name: 'web_search', input: { query: 'x' } }]);
  assert.equal(rest, 'Sure.');
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Here you go:\n```json\n{"a":[1,2]}\n```'), { a: [1, 2] });
  assert.deepEqual(extractJson('Result: {"b": "x}y"} trailing'), { b: 'x}y' });
});

test('resolveInside blocks symlink escapes', () => {
  const root = fs.mkdtempSync(path.join(dir, 'root-'));
  fs.symlinkSync(os.tmpdir(), path.join(root, 'link'));
  assert.throws(() => resolveInside(root, 'link/evil.txt'), /escapes/);
  assert.ok(resolveInside(root, 'ok/file.txt').startsWith(root));
});
