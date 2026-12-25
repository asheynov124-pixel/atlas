// One call id stands for one call in a conversation, whatever the model's
// service sends, so an approval can only be for the text shown with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { tempDir } from './helpers.js';

const command = (id, line) => ({ id, name: 'run_terminal_command', input: { command: line, reason: 'why' } });

// A model service that answers each request with the next scripted reply: a
// list of calls, sent with exactly the ids given, or a line of text.
async function service(t, type, replies) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'm', type: 'model', display_name: 'm', created_at: '2026-01-01T00:00:00Z' }], has_more: false }));
    }
    requests.push(JSON.parse(text));
    const reply = replies.shift() ?? 'done';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (data) => res.write(`${data.type ? `event: ${data.type}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
    if (type === 'chat') {
      const delta = typeof reply === 'string' ? { content: reply } : { tool_calls: reply.map((c, index) => ({ index, id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) };
      send({ choices: [{ index: 0, delta }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: typeof reply === 'string' ? 'stop' : 'tool_calls' }] });
    } else {
      send({ type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      const blocks = typeof reply === 'string'
        ? [[{ type: 'text', text: '' }, { type: 'text_delta', text: reply }]]
        : [[{ type: 'thinking', thinking: '', signature: '' }, { type: 'signature_delta', signature: 'signed' }],
          ...reply.map((c) => [{ type: 'tool_use', id: c.id, name: c.name, input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(c.input) }])];
      blocks.forEach(([content_block, delta], index) => {
        send({ type: 'content_block_start', index, content_block });
        send({ type: 'content_block_delta', index, delta });
        send({ type: 'content_block_stop', index });
      });
      send({ type: 'message_delta', delta: { stop_reason: typeof reply === 'string' ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 1 } });
      send({ type: 'message_stop' });
    }
    return res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  const provider = { id: 'p_calls00000', name: 'calls', preset: 'custom', type, baseUrl: `http://127.0.0.1:${server.address().port}`, apiKey: 'test-key', extraModels: [] };
  app.store.config.providers.push(provider);
  await app.store.updateSettings({ terminal: { cwd: dir, shell: '/bin/sh', timeoutSec: 20 } });
  t.after(async () => {
    forgetModels(provider.id);
    await app.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, dir, requests, model: { providerId: provider.id, id: 'm' } };
}

// Follows a run to its end. `decide` answers each approval.
function follow(app, run, decide = () => 'approve') {
  const asked = [];
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === 'approval_request') {
        asked.push(event.data);
        setImmediate(() => app.runs.resolveApproval(event.data.approvalId, { decision: decide(event.data) }));
      }
      if (event.type === 'done') resolve(asked);
    });
  });
}

const callsOf = (conv) => conv.messages.flatMap((m) => m.toolCalls || []);
const resultsOf = (conv) => conv.messages.flatMap((m) => m.results || []);

for (const type of ['chat', 'anthropic']) {
  test(`${type}: calls that arrive with one id are kept apart, and an approval runs only its own command`, async (t) => {
    const { app, dir, requests, model } = await service(t, type, [
      [command('same', 'touch first'), command('same', 'touch second')],
      [command('same', 'touch third'), command('', 'touch fourth')],
    ]);
    const conv = app.engine.createConversation('chat', { model, terminal: true });
    const run = await app.engine.send(conv, { text: 'go' });
    const asked = await follow(app, run, (request) => (request.command === 'touch second' ? 'approve' : 'deny'));

    const calls = callsOf(conv);
    assert.equal(calls.length, 4);
    assert.ok(calls.every((call) => typeof call.id === 'string' && call.id));
    assert.equal(new Set(calls.map((call) => call.id)).size, 4);
    assert.equal(calls[0].id, 'same');
    for (const request of asked) assert.equal(calls.find((call) => call.id === request.callId).input.command, request.command);
    assert.deepEqual(resultsOf(conv).map((r) => r.callId), calls.map((call) => call.id));
    assert.equal(fs.existsSync(`${dir}/second`), true);
    for (const name of ['first', 'third', 'fourth']) assert.equal(fs.existsSync(`${dir}/${name}`), false);

    // What goes back to the model pairs each call with its own result.
    const { messages } = requests.at(-1);
    if (type === 'chat') {
      assert.deepEqual(messages.flatMap((m) => m.tool_calls || []).map((c) => c.id), messages.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
    } else {
      const blocks = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []));
      assert.deepEqual(blocks.filter((b) => b.type === 'tool_use').map((b) => b.id), blocks.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id));
      assert.equal(blocks.filter((b) => b.type === 'thinking' && b.signature === 'signed').length, 2);
    }
  });
}

test('actions a scheduled check proposes with one id are kept apart too', async (t) => {
  const { app, model } = await service(t, 'chat', []);
  const send = (to) => ({ id: 'same', name: 'request_send', input: { to, what: 'hello', reason: 'why' } });
  const { conversation, run } = await app.engine.deliverBrief({ voice: model, content: 'Two sends.', actions: [send('ann'), send('bob')] });
  const asked = await follow(app, run);
  const calls = callsOf(conversation);
  assert.equal(new Set(calls.map((call) => call.id)).size, 2);
  assert.deepEqual(asked.map((request) => calls.find((call) => call.id === request.callId).input.to), ['ann', 'bob']);
});
