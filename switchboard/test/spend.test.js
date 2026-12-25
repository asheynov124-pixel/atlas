import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createApp } from '../server/index.js';
import { forgetModels } from '../server/providers.js';
import { startResearch, getThread, stopResearch } from '../server/research.js';
import { estimateUsd, priceFor, reserveUsd } from '../server/spend.js';
import { tempDir, waitFor } from './helpers.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const HARBOUR = 'The harbour opened in 1921 and still stands on the same quay.';
const MEMO = JSON.stringify({ sentences: [{ text: 'The harbour opened in 1921.', citations: [{ pageId: 'p1', quote: 'The harbour opened in 1921' }] }] });

// A stand-in service. `routes` is a list of [method, path pattern, handler].
async function serve(t, routes) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    const url = req.url.split('?')[0];
    requests.push({ method: req.method, url, body });
    const route = routes.find(([method, pattern]) => method === req.method && pattern.test(url));
    const json = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (route) return route[2]({ req, res, body, url, json });
    if (req.method === 'GET' && url.endsWith('/models')) return json(200, { data: [], has_more: false, first_id: null, last_id: null });
    return json(404, { error: { message: `no ${req.method} ${url}` } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  }));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, posts: (pattern) => requests.filter((r) => r.method === 'POST' && pattern.test(r.url)) };
}

function events(res, list) {
  if (!res.headersSent) res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const item of list) res.write(item.type ? `event: ${item.type}\ndata: ${JSON.stringify(item)}\n\n` : `data: ${typeof item === 'string' ? item : JSON.stringify(item)}\n\n`);
}

const claudeStart = (usage = { input_tokens: 500_000, output_tokens: 1 }) => ({
  type: 'message_start',
  message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage },
});
const claudeText = (text) => [
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  { type: 'content_block_stop', index: 0 },
];
const claudeEnd = (stop_reason = 'end_turn', output_tokens = 1000) => [
  { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens } },
  { type: 'message_stop' },
];
const chatText = (text, finish_reason = null) => ({ id: 'c', choices: [{ index: 0, delta: { content: text }, finish_reason }] });

let seq = 0;
async function setup(t, rows, ceiling = 25) {
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  const providers = rows.map(({ url, ...row }) => ({ id: `p_spend${String(++seq).padStart(5, '0')}`, name: row.preset || 'Test', preset: 'custom', type: 'chat', baseUrl: url, apiKey: 'test-key', extraModels: [], ...row }));
  app.store.config.providers.push(...providers);
  await app.store.updateSettings({ timezone: 'UTC', spend: { dailyUsd: ceiling } });
  t.after(async () => {
    for (const provider of providers) forgetModels(provider.id);
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { app, providers, spent: () => app.spend.summary() };
}

async function say(app, model, text = 'hello', { during } = {}) {
  const conv = app.engine.createConversation('chat', { model });
  const run = await app.engine.send(conv, { text });
  await during?.(run, conv);
  await waitFor(() => run.done, { timeout: 15_000 });
  return conv;
}

// ---------------------------------------------------------------- prices

test('each Claude model has its own price, and one that is not listed counts high', () => {
  const both = { input: 1_000_000, output: 1_000_000 };
  assert.equal(estimateUsd('claude-haiku-4-5', both), 6);
  assert.equal(estimateUsd('claude-haiku-4-5-20251001', both), 6);
  assert.equal(estimateUsd('claude-haiku-4-5@20251001', both), 6);
  assert.equal(estimateUsd('claude-sonnet-4-6', both), 18);
  assert.equal(estimateUsd('claude-opus-5', both), 30);
  assert.equal(estimateUsd('claude-opus-4-8', both), 30);
  assert.equal(estimateUsd('claude-opus-5-5', both), 24);
  assert.equal(estimateUsd('claude-opus-5-5-20261101', both), 24);
  assert.equal(estimateUsd('claude-opus-5-6', both), 24);
  for (const id of ['claude-haiku-9', 'claude-opus-5-9', 'claude-opus-4-1', 'some-model', 'constructor']) assert.deepEqual(priceFor(id), [15, 75], id);
});

test('Haiku 5.5 costs more once the prompt is long, cached or not', () => {
  assert.equal(estimateUsd('claude-haiku-5-5', { input: 100_000, output: 0 }), 0.01);
  assert.equal(estimateUsd('claude-haiku-5-5', { input: 200_000, output: 100_000 }), 0.35);
  assert.equal(estimateUsd('claude-haiku-5-5', { input: 0, output: 0, cacheRead: 200_000 }), 0.01);
  assert.ok(reserveUsd('claude-haiku-5-5', { inputTokens: 200_000, maxOutputTokens: 0 }) > 0.1);
});

// ---------------------------------------------------------------- replies cut short

test('a Claude reply stopped before its first word costs what it read', async (t) => {
  const claude = await serve(t, [['POST', /\/v1\/messages$/, ({ res }) => events(res, [claudeStart()])]]);
  const { app, providers, spent } = await setup(t, [{ url: claude.url, type: 'anthropic' }]);
  await say(app, { providerId: providers[0].id, id: 'claude-opus-5-5' }, 'hello', {
    during: async (run) => {
      await waitFor(() => claude.posts(/messages/).length === 1);
      await new Promise((resolve) => setTimeout(resolve, 150));
      run.stop();
    },
  });
  assert.equal(spent().calls, 1);
  assert.ok(spent().usd >= 2 && spent().usd < 2.01, `recorded ${spent().usd}`);
  assert.equal(app.spend.holds.size, 0);
});

test('a Claude reply stopped while it writes a tool call counts that text', async (t) => {
  const long = 'x'.repeat(300_000);
  const claude = await serve(t, [['POST', /\/v1\/messages$/, ({ res }) => events(res, [
    claudeStart({ input_tokens: 10, output_tokens: 1 }),
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'write_document', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: `{"content":"${long}` } },
  ])]]);
  const { app, providers, spent } = await setup(t, [{ url: claude.url, type: 'anthropic' }]);
  await say(app, { providerId: providers[0].id, id: 'claude-opus-5-5' }, 'hello', {
    during: async (run) => {
      await waitFor(() => claude.posts(/messages/).length === 1);
      await new Promise((resolve) => setTimeout(resolve, 250));
      run.stop();
    },
  });
  assert.ok(spent().usd >= 1.5 && spent().usd < 3, `recorded ${spent().usd}`);
});

test('a reply that breaks off part way is counted, and the reserved maximum is not', async (t) => {
  const chat = await serve(t, [['POST', /\/chat\/completions$/, ({ res }) => {
    events(res, [chatText('word '.repeat(3000))]);
    setTimeout(() => res.destroy(), 50);
  }]]);
  const { app, providers, spent } = await setup(t, [{ url: chat.url }]);
  const conv = await say(app, { providerId: providers[0].id, id: 'some-model' });
  assert.equal(conv.messages.at(-1).stop, 'error');
  assert.equal(spent().calls, 1);
  assert.ok(spent().usd >= 5000 * 75 / 1e6 && spent().usd < 1, `recorded ${spent().usd}`);
});

test('a reply stopped while the service is still thinking counts the question', async (t) => {
  const chat = await serve(t, [['POST', /\/chat\/completions$/, () => {}]]);
  const { app, providers, spent } = await setup(t, [{ url: chat.url }]);
  await say(app, { providerId: providers[0].id, id: 'some-model' }, 'hello '.repeat(2000), {
    during: async (run) => {
      await waitFor(() => chat.posts(/completions/).length === 1);
      run.stop();
    },
  });
  assert.equal(spent().calls, 1);
  assert.ok(spent().usd > 0.05 && spent().usd < 0.5, `recorded ${spent().usd}`);
});

test('a call the service turned down, or never received, is free', async (t) => {
  const chat = await serve(t, [['POST', /\/chat\/completions$/, ({ body, res, json }) => {
    if (body.model !== 'inside') return json(401, { error: { message: 'bad key' } });
    events(res, [{ error: { message: 'no such model', code: 404 } }]);
    return res.end();
  }]]);
  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const nobody = `http://127.0.0.1:${closed.address().port}`;
  await new Promise((resolve) => closed.close(resolve));
  const { app, providers, spent } = await setup(t, [{ url: chat.url }, { url: nobody }, { url: nobody, type: 'anthropic' }]);
  for (const [i, id] of [[0, 'some-model'], [0, 'inside'], [1, 'some-model'], [2, 'claude-opus-5-5']]) {
    const conv = await say(app, { providerId: providers[i].id, id });
    assert.equal(conv.messages.at(-1).stop, 'error', id);
  }
  assert.equal(spent().usd, 0);
  assert.equal(spent().calls, 0);
  assert.equal(app.spend.holds.size, 0);
});

test('a scheduled check that breaks off is counted', async (t) => {
  const claude = await serve(t, [['POST', /\/v1\/messages$/, ({ res }) => {
    events(res, [claudeStart(), ...claudeText('Looking.')]);
    setTimeout(() => res.destroy(), 50);
  }]]);
  const { app, providers, spent } = await setup(t, [{ url: claude.url, type: 'anthropic' }]);
  await assert.rejects(app.scheduler.ask({ providerId: providers[0].id, id: 'claude-opus-5-5' }));
  assert.equal(spent().calls, 1);
  assert.ok(spent().usd >= 2 && spent().usd < 2.01, `recorded ${spent().usd}`);
});

// ---------------------------------------------------------------- replies without counts

test('a finished reply without token counts is estimated, not free', async (t) => {
  const reply = ({ res }) => {
    events(res, [chatText('word '.repeat(3000), 'stop'), '[DONE]']);
    res.end();
  };
  const chat = await serve(t, [['POST', /\/chat\/completions$/, reply]]);
  const { app, providers, spent } = await setup(t, [{ url: chat.url }]);
  const conv = await say(app, { providerId: providers[0].id, id: 'some-model' });
  assert.equal(conv.messages.at(-1).stop, 'end');
  assert.equal(spent().calls, 1);
  assert.ok(spent().usd >= 5000 * 75 / 1e6 && spent().usd < 1, `recorded ${spent().usd}`);
});

test('a model on this computer costs nothing, and its cloud models do', async (t) => {
  const chat = await serve(t, [['POST', /\/chat\/completions$/, ({ res }) => {
    events(res, [chatText('word '.repeat(3000), 'stop'), '[DONE]']);
    res.end();
  }]]);
  const { app, providers, spent } = await setup(t, [{ url: chat.url, preset: 'ollama', apiKey: '' }]);
  await say(app, { providerId: providers[0].id, id: 'llama4' });
  assert.equal(spent().calls, 1);
  assert.equal(spent().usd, 0);
  await say(app, { providerId: providers[0].id, id: 'gpt-oss:120b-cloud' });
  assert.ok(spent().usd > 0.3);
});

// ---------------------------------------------------------------- workers

test('a Muse Wonder worker counts toward the ceiling and stops at it', async (t) => {
  const muse = await serve(t, [['POST', /\/chat\/completions$/, ({ res }) => {
    events(res, [chatText('Done.', 'stop'), { id: 'c', choices: [], usage: { prompt_tokens: 100_000, completion_tokens: 10_000 } }, '[DONE]']);
    res.end();
  }]]);
  const { app, spent } = await setup(t, [{ url: muse.url, preset: 'meta' }], 2);
  const start = () => app.dispatch.start({ projectId: 'j_project0001', conversationId: 'c_coord000001', worker: 'muse-wonder', task: 'look' });
  assert.equal((await start()).isError, false);
  assert.equal(spent().usd, 2.25);
  const refused = await start();
  assert.equal(refused.isError, true);
  assert.equal(refused.record.status, 'failed');
  assert.match(refused.output, /ceiling/);
  assert.equal(muse.posts(/completions/).length, 1);
});

test('a Muse Wonder reply that breaks off is counted and what arrived is kept', async (t) => {
  const muse = await serve(t, [['POST', /\/chat\/completions$/, ({ res }) => {
    events(res, [chatText('Half of the answer')]);
    res.end();
  }]]);
  const { app, spent } = await setup(t, [{ url: muse.url, preset: 'meta' }]);
  const outcome = await app.dispatch.start({ projectId: 'j_project0001', conversationId: 'c_coord000001', worker: 'muse-wonder', task: 'look' });
  assert.equal(outcome.isError, true);
  assert.equal(outcome.record.status, 'failed');
  assert.equal(outcome.record.ran, true);
  assert.match(outcome.output, /did not finish/);
  assert.match(outcome.output, /Half of the answer/);
  assert.equal(spent().calls, 1);
  assert.ok(spent().usd > 0);
});

// ---------------------------------------------------------------- pictures and clips

// Claude asks for the given tool calls once, then answers.
function claudeAsking(calls) {
  return ['POST', /\/v1\/messages$/, ({ res, body }) => {
    const answered = JSON.stringify(body.messages).includes('tool_result');
    events(res, [claudeStart({ input_tokens: 10, output_tokens: 1 })]);
    if (answered) events(res, [...claudeText('Here.'), ...claudeEnd('end_turn', 5)]);
    else {
      calls.forEach(([name, input], index) => events(res, [
        { type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_${index}`, name, input: {} } },
        { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
        { type: 'content_block_stop', index },
      ]));
      events(res, claudeEnd('tool_use', 5));
    }
    res.end();
  }];
}

async function mediaRun(t, calls, routes, { ceiling, during } = {}) {
  const claude = await serve(t, [claudeAsking(calls)]);
  const media = await serve(t, routes);
  const { app, providers, spent } = await setup(t, [
    { url: claude.url, type: 'anthropic' },
    { url: media.url, type: 'responses', preset: 'openai' },
    { url: media.url, type: 'responses', preset: 'xai' },
    { url: media.url, type: 'chat', preset: 'gemini' },
  ], ceiling);
  const conv = await say(app, { providerId: providers[0].id, id: 'claude-opus-5-5' }, 'please', { during: during && ((run) => during(run, media)) });
  const results = conv.messages.find((m) => m.role === 'tool')?.results || [];
  assert.equal(app.spend.holds.size, 0);
  return { results, media, spent: spent().usd };
}

const image = (usage) => ['POST', /\/images\/generations$/, ({ json }) => json(200, { data: [{ b64_json: PNG }], ...(usage ? { usage } : {}) })];

test('two pictures in one reply: the second is refused once the first reaches the ceiling', async (t) => {
  const { results, media, spent } = await mediaRun(t, [['generate_image', { prompt: 'a gull' }], ['generate_image', { prompt: 'a pier' }]], [image()], { ceiling: 0.04 });
  assert.equal(results[0].isError, false);
  assert.equal(results[1].isError, true);
  assert.match(results[1].output, /ceiling/);
  assert.equal(media.posts(/images/).length, 1);
  assert.ok(spent > 0.04 && spent < 1, `recorded ${spent}`);
});

test('a picture costs what the service says it used', async (t) => {
  const usage = { input_tokens: 1000, output_tokens: 10_000, input_tokens_details: { text_tokens: 1000, image_tokens: 0 } };
  const { spent } = await mediaRun(t, [['generate_image', { prompt: 'a gull', detail: true }]], [image(usage)]);
  assert.ok(Math.abs(spent - 0.305) < 0.001, `recorded ${spent}`);
});

test('a refused picture or a tool call that never reaches the service is free', async (t) => {
  const refused = ['POST', /\/images\/generations$/, ({ json }) => json(400, { error: { message: 'not allowed' } })];
  const { results, spent } = await mediaRun(t, [['generate_image', { prompt: 'a gull' }], ['generate_image', { prompt: ' ' }], ['edit_image', { prompt: 'warmer', image_id: 'med_missing0000' }], ['generate_video', { prompt: 'waves', duration: 99 }]], [refused]);
  assert.equal(results.every((r) => r.isError), true);
  assert.ok(spent < 0.01, `recorded ${spent}`);
});

const clipStarted = ['POST', /\/videos\/generations$/, ({ json }) => json(200, { request_id: 'req_1' })];

test('a clip is priced by its length, or by the charge the service reports', async (t) => {
  const done = (usage) => ['GET', /\/videos\/req_1$/, ({ req, json }) => json(200, { status: 'done', video: { url: `http://${req.headers.host}/clip.mp4` }, ...(usage ? { usage } : {}) })];
  const file = ['GET', /\/clip\.mp4$/, ({ res }) => res.end(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]))];
  const estimated = await mediaRun(t, [['generate_video', { prompt: 'waves', duration: 10 }]], [clipStarted, done(), file]);
  assert.equal(estimated.results[0].isError, false);
  assert.ok(Math.abs(estimated.spent - 1.4) < 0.01, `recorded ${estimated.spent}`);
  const reported = await mediaRun(t, [['generate_video', { prompt: 'waves' }]], [clipStarted, done({ cost_in_usd_ticks: 5_000_000_000 }), file]);
  assert.ok(Math.abs(reported.spent - 0.5) < 0.01, `recorded ${reported.spent}`);
});

test('a clip that was started is counted even when it is stopped or its file is lost', async (t) => {
  const pending = ['GET', /\/videos\/req_1$/, ({ json }) => json(200, { status: 'pending' })];
  const stopped = await mediaRun(t, [['generate_video', { prompt: 'waves' }]], [clipStarted, pending], {
    during: async (run, media) => {
      await waitFor(() => media.requests.some((r) => r.url === '/videos/req_1'));
      run.stop();
    },
  });
  assert.ok(stopped.spent > 1, `recorded ${stopped.spent}`);
  const gone = ['GET', /\/videos\/req_1$/, ({ req, json }) => json(200, { status: 'done', video: { url: `http://${req.headers.host}/gone.mp4` } })];
  const lost = await mediaRun(t, [['generate_video', { prompt: 'waves' }]], [clipStarted, gone]);
  assert.equal(lost.results[0].isError, true);
  assert.ok(lost.spent > 1, `recorded ${lost.spent}`);
});

test('a clip with sound is counted', async (t) => {
  const data = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]).toString('base64');
  const omni = ['POST', /\/interactions$/, ({ json }) => json(200, { id: 'v1', status: 'completed', steps: [{ content: [{ type: 'video', data }] }] })];
  const { results, spent } = await mediaRun(t, [['generate_video', { prompt: 'waves', audio: true, duration: 10 }]], [omni]);
  assert.equal(results[0].isError, false);
  assert.ok(Math.abs(spent - 0.7) < 0.01, `recorded ${spent}`);
});

// ---------------------------------------------------------------- research

const agentRoute = (extra) => ['POST', /\/v1\/agent$/, ({ json }) => json(200, {
  id: 'resp_1',
  status: 'completed',
  output: [{ type: 'fetch_url_results', contents: [{ url: 'https://example.com/a', title: 'Harbour', snippet: HARBOUR }] }],
  ...extra,
})];
const memoRoute = (stop = 'end_turn') => ['POST', /\/v1\/messages$/, ({ res }) => {
  events(res, [claudeStart({ input_tokens: 100_000, output_tokens: 1 }), ...claudeText(MEMO), ...claudeEnd(stop, 10_000)]);
  res.end();
}];

async function research(t, routes, ceiling) {
  const service = await serve(t, routes);
  const { app, spent } = await setup(t, [{ url: service.url, preset: 'perplexity' }, { url: service.url, type: 'anthropic', preset: 'anthropic' }], ceiling);
  const ask = async (id = null) => {
    const thread = await startResearch(app.store, id, 'When did the harbour open?', { spend: app.spend, fetchPage: async () => HARBOUR });
    return thread;
  };
  const finished = async (thread) => {
    await waitFor(() => getThread(app.store, thread.id).status !== 'running');
    return getThread(app.store, thread.id);
  };
  return { app, service, spent, ask, finished };
}

test('research records the search and the memo', async (t) => {
  const { app, spent, ask, finished } = await research(t, [agentRoute({ usage: { cost: { total_cost: 0.42 } } }), memoRoute()]);
  const thread = await finished(await ask());
  assert.equal(thread.error, '');
  assert.equal(thread.turns.at(-1).memo.sentences.length, 1);
  assert.equal(spent().calls, 2);
  assert.equal(spent().usd, 1.02);
  assert.equal(app.spend.holds.size, 0);
});

test('research is refused at the ceiling before anything is sent, and the thread stays usable', async (t) => {
  const { app, service, spent, ask, finished } = await research(t, [agentRoute({ usage: { cost: { total_cost: 0.42 } } }), memoRoute()], 1);
  const thread = await finished(await ask());
  assert.equal(spent().usd, 1.02);
  await assert.rejects(ask(thread.id), (err) => err.status === 429 && /ceiling/.test(err.message));
  await assert.rejects(ask(), /ceiling/);
  assert.equal(getThread(app.store, thread.id).status, 'done');
  assert.equal(service.posts(/agent/).length, 1);
  const computer = await startResearch(app.store, null, 'What does PitchBook list?', { spend: app.spend });
  assert.equal(computer.turns[0].path, 'computer');
});

test('a search that is stopped, or a memo that is declined, is still counted', async (t) => {
  const waiting = [['POST', /\/v1\/agent$/, ({ json }) => json(200, { id: 'resp_1', status: 'queued' })], ['GET', /\/v1\/responses/, ({ json }) => json(200, { id: 'resp_1', status: 'queued' })]];
  const stopped = await research(t, waiting);
  const thread = await stopped.ask();
  await waitFor(() => stopped.service.posts(/agent/).length === 1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  stopResearch(thread.id);
  assert.match((await stopped.finished(thread)).error, /stopped/);
  assert.equal(stopped.spent().calls, 1);
  assert.ok(stopped.spent().usd > 0);

  const declined = await research(t, [agentRoute({ usage: { cost: { total_cost: 0.42 } } }), memoRoute('refusal')]);
  assert.match((await declined.finished(await declined.ask())).error, /declined/);
  assert.equal(declined.spent().usd, 1.02);
  assert.equal(declined.app.spend.holds.size, 0);
});

test('a search the service turns down is free', async (t) => {
  const { app, spent, ask, finished } = await research(t, [['POST', /\/v1\/agent$/, ({ json }) => json(401, { error: { message: 'bad key' } })]]);
  assert.match((await finished(await ask())).error, /bad key/);
  assert.equal(spent().usd, 0);
  assert.equal(app.spend.holds.size, 0);
});
