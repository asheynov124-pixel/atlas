// Stand-in model servers for tests. Each speaks one provider wire format
// well enough to exercise the real adapters end to end, with no API keys.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'switchboard-test-'));
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function listen(handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    try {
      const body = req.method === 'POST' ? await readJson(req) : null;
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      await handler(req, res, body, requests);
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `fake server error: ${err.message}` } }));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((done) => {
          server.closeAllConnections?.();
          server.close(done);
        }),
      });
    });
  });
}

function sse(res) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  return {
    data: (obj) => res.write(`data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`),
    event: (name, obj) => res.write(`event: ${name}\ndata: ${JSON.stringify(obj)}\n\n`),
    end: () => res.end(),
  };
}

function sendError(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message, type: 'invalid_request_error' } }));
}

const words = (text) => text.match(/\S+\s*/g) || [];

// ---------------------------------------------------------------- scripted brain
// Decides what a fake model "says", the same way for every wire format.
//   - a user message containing "run: <cmd>" makes it propose that command
//   - "write: <text>" / "edit: <old> => <new>" make it change the document
//   - after a tool result it reports what came back
//   - otherwise it echoes

export function scriptedReply({ lastUser, lastToolResult, toolNames, name = 'fake' }) {
  if (lastToolResult !== null) return { text: `[${name}] Tool said: ${lastToolResult}` };
  const run = /run:\s*(.+)/.exec(lastUser || '');
  if (run && toolNames.includes('run_terminal_command')) {
    return { text: 'Let me check.', call: { name: 'run_terminal_command', input: { command: run[1].trim(), reason: 'You asked me to run it.' } } };
  }
  const write = /write:\s*([\s\S]+)/.exec(lastUser || '');
  if (write && toolNames.includes('write_document')) return { text: '', call: { name: 'write_document', input: { content: write[1].trim() } } };
  const edit = /edit:\s*(.+?)\s*=>\s*(.+)/.exec(lastUser || '');
  if (edit && toolNames.includes('edit_document')) return { text: '', call: { name: 'edit_document', input: { old_text: edit[1], new_text: edit[2] } } };
  const picture = /(?:^|\n)picture:\s*(.+)/.exec(lastUser || '');
  if (picture && toolNames.includes('generate_image')) {
    const prompt = picture[1].trim();
    return { text: 'Making the image.', call: { name: 'generate_image', input: { prompt, detail: /\bdetail\b/i.test(prompt) } } };
  }
  const retouch = /(?:^|\n)retouch:\s*(\S+)\s+([\s\S]+)/.exec(lastUser || '');
  if (retouch && toolNames.includes('edit_image')) {
    const prompt = retouch[2].trim();
    const markup = /markup:(\S+)/.exec(prompt);
    return {
      text: 'Editing the image.',
      call: { name: 'edit_image', input: { image_id: retouch[1], prompt, ...(markup ? { markup_id: markup[1] } : {}), detail: /\bdetail\b/i.test(prompt) } },
    };
  }
  const clip = /(?:^|\n)clip:\s*(.+)/.exec(lastUser || '');
  if (clip && toolNames.includes('generate_video')) {
    const prompt = clip[1].trim();
    return { text: 'Making the clip.', call: { name: 'generate_video', input: { prompt, audio: /\baudio\b/i.test(prompt) } } };
  }
  const memory = /(?:^|\n)memory:\s*([\s\S]+)/.exec(lastUser || '');
  if (memory && toolNames.includes('update_project_memory')) {
    return { text: 'Updating the project memory.', call: { name: 'update_project_memory', input: { memory: memory[1].trim() } } };
  }
  const report = /(?:^|\n)report:\s*(finished|running|waiting)\s*\|\s*([\s\S]+)/.exec(lastUser || '');
  if (report && toolNames.includes('report_to_coordinator')) {
    return {
      text: 'Reporting back.',
      call: {
        name: 'report_to_coordinator',
        input: { status: report[1], summary: report[2].trim(), waiting_on: report[1] === 'waiting' ? report[2].trim() : '' },
      },
    };
  }
  const library = /(?:^|\n)library:\s*([^|\n]+)\|\s*([\s\S]+)/.exec(lastUser || '');
  if (library && toolNames.includes('save_to_library')) {
    return { text: 'Filing it.', call: { name: 'save_to_library', input: { name: library[1].trim(), content: library[2].trim(), kind: 'artifact' } } };
  }
  const check = /check:\s*(quiet|message|send|pay|delete)\b(?:\s*\|\s*([^\n]+))?/.exec(lastUser || '');
  if (check) {
    const extra = (check[2] || '').trim();
    if (check[1] === 'quiet' && toolNames.includes('report_check')) return { text: '', call: { name: 'report_check', input: { needs_you: false, message: '' } } };
    if (check[1] === 'message' && toolNames.includes('report_check')) return { text: '', call: { name: 'report_check', input: { needs_you: true, message: extra || 'This needs you.' } } };
    if (check[1] === 'send' && toolNames.includes('request_send')) return { text: '', call: { name: 'request_send', input: { to: 'the client', what: extra || 'the note', reason: 'The check found something to send.' } } };
    if (check[1] === 'pay' && toolNames.includes('request_payment')) return { text: '', call: { name: 'request_payment', input: { amount: extra || '$20', payee: 'the filing office', reason: 'A fee is due.' } } };
    if (check[1] === 'delete' && toolNames.includes('request_delete')) return { text: '', call: { name: 'request_delete', input: { what: extra || 'notes.md', reason: 'This file is the one to remove.' } } };
  }
  const routine = /routine:\s*(quiet|message|send|pay|delete)\b(?:\s*\|\s*([^\n]+))?/.exec(lastUser || '');
  if (routine && toolNames.includes('routine_report')) {
    const extra = (routine[2] || '').trim();
    if (routine[1] === 'quiet') return { text: '', call: { name: 'routine_report', input: { needs_you: false, message: '', memory: extra } } };
    if (routine[1] === 'message') return { text: '', call: { name: 'routine_report', input: { needs_you: true, message: extra || 'This needs you.', memory: '' } } };
    if (routine[1] === 'send') return { text: '', call: { name: 'request_send', input: { to: 'the client', what: extra || 'the note', reason: 'The routine found something to send.' } } };
    if (routine[1] === 'pay') return { text: '', call: { name: 'request_payment', input: { amount: extra || '$20', payee: 'the filing office', reason: 'A fee is due.' } } };
    if (routine[1] === 'delete') return { text: '', call: { name: 'request_delete', input: { what: extra || 'notes.md', reason: 'This file is the one to remove.' } } };
  }
  const note = /(?:^|\n)remember:\s*(.+)/.exec(lastUser || '');
  if (note && toolNames.includes('remember')) return { text: 'Noted.', call: { name: 'remember', input: { note: note[1].trim() } } };
  const thread = /(?:^|\n)thread:\s*([^|\n]+)\|\s*([\s\S]+)/.exec(lastUser || '');
  if (thread && toolNames.includes('start_thread')) {
    return { text: 'Starting a thread.', call: { name: 'start_thread', input: { title: thread[1].trim(), brief: thread[2].trim() } } };
  }
  const dispatched = /(?:^|\n)dispatch:\s*(\S+)\s*\|\s*([\s\S]+)/.exec(lastUser || '');
  if (dispatched && toolNames.includes('dispatch_worker')) {
    return { text: 'Starting that worker.', call: { name: 'dispatch_worker', input: { worker: dispatched[1].trim(), task: dispatched[2].trim() } } };
  }
  if (/demo:/.test(lastUser || '')) return { text: DEMO };
  return { text: `[${name}] You said: ${(lastUser || '').slice(-200)}` };
}

// A reply with enough Markdown to exercise the renderer in browser tests.
const DEMO = `## Short answer

Yes, with **one caveat**: the standard of review does most of the work here.

1. The trial court's findings get *deference*.
2. Legal conclusions are reviewed \`de novo\`.

| Issue | Standard |
| --- | --- |
| Fact findings | Clear error |
| Law | De novo |

\`\`\`sh
grep -rn "standard of review" ./briefs
\`\`\`

> A caution: verify every citation before relying on it.
`;

// ---------------------------------------------------------------- chat completions

export function startFakeChat({ name = 'fake', models = ['fake-small', 'fake-large', 'text-embedding-fake'], gemini = false, reject } = {}) {
  let counter = 0;
  return listen(async (req, res, body) => {
    if (req.method === 'GET' && req.url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: models.map((id) => ({ id: gemini ? `models/${id}` : id })) }));
    }
    if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
      const rejection = reject?.(body);
      if (rejection) return sendError(res, rejection.status || 400, rejection.message);
      const last = body.messages[body.messages.length - 1];
      const lastUser = [...body.messages].reverse().find((m) => m.role === 'user')?.content;
      const reply = scriptedReply({
        lastUser,
        lastToolResult: last.role === 'tool' ? last.content : null,
        toolNames: (body.tools || []).map((t) => t.function.name),
        name: `${name}:${body.model}`,
      });
      const out = sse(res);
      const chunk = (delta, finish = null) => out.data({ id: 'cmpl', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] });
      out.data({ id: 'cmpl', choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: 'thinking it over' } }] });
      for (const w of words(reply.text)) chunk({ content: w });
      if (reply.call) {
        const id = `call_${++counter}`;
        const args = JSON.stringify(reply.call.input);
        if (gemini) {
          // Gemini sends each call whole, with no index and a signed extra.
          chunk({ tool_calls: [{ id, type: 'function', function: { name: reply.call.name, arguments: args }, extra_content: { google: { thought_signature: `sig-${id}` } } }] });
        } else {
          chunk({ tool_calls: [{ index: 0, id, type: 'function', function: { name: reply.call.name, arguments: '' } }] });
          chunk({ tool_calls: [{ index: 0, function: { arguments: args.slice(0, 5) } }] });
          chunk({ tool_calls: [{ index: 0, function: { arguments: args.slice(5) } }] });
        }
      }
      chunk({}, reply.call ? 'tool_calls' : 'stop');
      if (body.stream_options?.include_usage) out.data({ id: 'cmpl', choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } });
      out.data('[DONE]');
      return out.end();
    }
    return sendError(res, 404, 'not found');
  });
}

// ---------------------------------------------------------------- Responses API

export function startFakeResponses({ name = 'resp', models = ['grok-test', 'grok-test-image'] } = {}) {
  let counter = 0;
  return listen(async (req, res, body) => {
    if (req.method === 'GET' && req.url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: models.map((id) => ({ id })) }));
    }
    if (req.method === 'POST' && req.url.endsWith('/responses')) {
      const last = body.input[body.input.length - 1];
      const lastUser = [...body.input].reverse().find((m) => m.role === 'user')?.content;
      const reply = scriptedReply({
        lastUser,
        lastToolResult: last.type === 'function_call_output' ? last.output : null,
        toolNames: (body.tools || []).map((t) => t.name),
        name: `${name}:${body.model}`,
      });
      const out = sse(res);
      out.event('response.created', { type: 'response.created', response: { id: 'resp_1' } });
      out.event('response.reasoning_summary_text.delta', { type: 'response.reasoning_summary_text.delta', delta: 'weighing it' });
      for (const w of words(reply.text)) out.event('response.output_text.delta', { type: 'response.output_text.delta', delta: w });
      const output = [];
      if (reply.call) {
        const item = { type: 'function_call', id: `fc_${++counter}`, call_id: `call_${counter}`, name: reply.call.name, arguments: JSON.stringify(reply.call.input) };
        output.push(item);
        out.event('response.output_item.done', { type: 'response.output_item.done', item });
      }
      out.event('response.completed', { type: 'response.completed', response: { id: 'resp_1', output, usage: { input_tokens: 9, output_tokens: 4 } } });
      return out.end();
    }
    return sendError(res, 404, 'not found');
  });
}

// ---------------------------------------------------------------- Anthropic Messages API

export function startFakeAnthropic({ models = ['claude-test-1'], reject, fallbackTo, hold } = {}) {
  let counter = 0;
  return listen(async (req, res, body) => {
    const pathname = req.url.split('?')[0];
    if (req.method === 'GET' && pathname === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({
          data: models.map((id) => ({
            id,
            type: 'model',
            display_name: `Display ${id}`,
            max_tokens: 32000,
            capabilities: { thinking: { types: { adaptive: { supported: true } } }, effort: { low: { supported: true }, high: { supported: true }, max: { supported: false } } },
          })),
          has_more: false,
          first_id: models[0],
          last_id: models[models.length - 1],
        }),
      );
    }
    if (req.method === 'GET' && pathname.startsWith('/v1/files/')) {
      const id = pathname.split('/')[3];
      if (pathname.endsWith('/content')) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('notes file');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id, type: 'file', filename: 'notes.txt', mime_type: 'text/plain', size_bytes: 10, created_at: '2026-12-06T00:00:00Z', downloadable: true }));
    }
    if (req.method === 'POST' && pathname === '/v1/messages') {
      const rejection = reject?.(body);
      if (rejection) {
        res.writeHead(rejection.status || 400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: rejection.message } }));
      }
      if (hold) await hold(body);
      const last = body.messages[body.messages.length - 1];
      const lastBlocks = Array.isArray(last.content) ? last.content : [{ type: 'text', text: last.content }];
      const toolResult = lastBlocks.find((b) => b.type === 'tool_result');
      const lastUserText = [...body.messages]
        .reverse()
        .map((m) => (m.role !== 'user' ? null : typeof m.content === 'string' ? m.content : m.content.find((b) => b.type === 'text')?.text))
        .find(Boolean);
      const toolNames = (body.tools || []).map((t) => t.name);
      const reply = scriptedReply({
        lastUser: lastUserText,
        lastToolResult: toolResult ? (typeof toolResult.content === 'string' ? toolResult.content : JSON.stringify(toolResult.content)) : null,
        toolNames,
        name: `claude:${body.model}`,
      });
      const native = [];
      const search = /(?:^|\n)search:\s*(.+)/.exec(lastUserText || '');
      if (search && toolNames.includes('web_search')) {
        native.push({
          name: 'web_search',
          input: { query: search[1].trim() },
          result: { type: 'web_search_tool_result', content: [{ type: 'web_search_result', title: 'A page', url: 'https://example.test/search', encrypted_content: 'enc', page_age: null }] },
        });
      }
      const code = /(?:^|\n)code:\s*(.+)/.exec(lastUserText || '');
      if (code && toolNames.includes('code_execution')) {
        native.push({
          name: 'code_execution',
          input: { code: code[1].trim() },
          result: {
            type: 'code_execution_tool_result',
            content: { type: 'code_execution_result', stdout: '1\n', stderr: '', return_code: 0, content: [{ type: 'code_execution_output', file_id: 'file_notes' }] },
          },
        });
      }
      const file = /(?:^|\n)file:\s*(.+)/.exec(lastUserText || '');
      if (file && toolNames.includes('code_execution')) {
        native.push({
          name: 'text_editor_code_execution',
          input: { command: 'create', path: file[1].trim(), file_text: 'hello' },
          result: { type: 'text_editor_code_execution_tool_result', content: { type: 'text_editor_code_execution_create_result', is_file_update: false } },
        });
      }
      const pausing = body.messages.at(-1)?.role !== 'assistant' && /(?:^|\n)pause:/.test(lastUserText || '') && toolNames.includes('code_execution');

      const out = sse(res);
      const served = fallbackTo && body.fallbacks ? fallbackTo : body.model;
      out.event('message_start', {
        type: 'message_start',
        message: { id: `msg_${++counter}`, type: 'message', role: 'assistant', model: served, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 21, output_tokens: 1 } },
      });
      let index = 0;
      const block = (start, deltas) => {
        out.event('content_block_start', { type: 'content_block_start', index, content_block: start });
        for (const delta of deltas) out.event('content_block_delta', { type: 'content_block_delta', index, delta });
        out.event('content_block_stop', { type: 'content_block_stop', index });
        index += 1;
      };
      if (fallbackTo && body.fallbacks) {
        block({ type: 'text', text: '' }, [{ type: 'text_delta', text: 'I should not ' }]);
        block({ type: 'fallback', from: { model: body.model }, to: { model: fallbackTo } }, []);
      }
      if (body.thinking) {
        block({ type: 'thinking', thinking: '', signature: '' }, [
          { type: 'thinking_delta', thinking: 'Considering the request.' },
          { type: 'signature_delta', signature: `signed-${counter}` },
        ]);
      }
      for (const [i, call] of native.entries()) {
        const id = `srvtoolu_${counter}_${i}`;
        const json = JSON.stringify(call.input);
        block({ type: 'server_tool_use', id, name: call.name, caller: { type: 'direct' }, input: {} }, [{ type: 'input_json_delta', partial_json: json }]);
        block({ ...call.result, tool_use_id: id }, []);
      }
      if (reply.text) block({ type: 'text', text: '' }, words(reply.text).map((w) => ({ type: 'text_delta', text: w })));
      if (reply.call) {
        const json = JSON.stringify(reply.call.input);
        block({ type: 'tool_use', id: `toolu_${counter}`, name: reply.call.name, input: {} }, [
          { type: 'input_json_delta', partial_json: json.slice(0, 4) },
          { type: 'input_json_delta', partial_json: json.slice(4) },
        ]);
      }
      out.event('message_delta', {
        type: 'message_delta',
        delta: {
          stop_reason: reply.call ? 'tool_use' : pausing ? 'pause_turn' : 'end_turn',
          stop_sequence: null,
          ...(pausing ? { container: { id: 'ctr_test', expires_at: '2026-12-07T00:00:00Z' } } : {}),
        },
        usage: { output_tokens: 17 },
      });
      out.event('message_stop', { type: 'message_stop' });
      return out.end();
    }
    return sendError(res, 404, 'not found');
  });
}

// ---------------------------------------------------------------- misc

export async function collect(stream) {
  const events = [];
  for await (const ev of stream) events.push(ev);
  const done = events.find((e) => e.type === 'done')?.message;
  return { events, done, text: events.filter((e) => e.type === 'text').map((e) => e.text).join('') };
}

export function waitFor(predicate, { timeout = 8000, step = 15 } = {}) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      let value;
      try {
        value = predicate();
      } catch (err) {
        return reject(err);
      }
      if (value) return resolve(value);
      if (Date.now() - started > timeout) return reject(new Error('waitFor timed out'));
      return setTimeout(tick, step);
    };
    tick();
  });
}
