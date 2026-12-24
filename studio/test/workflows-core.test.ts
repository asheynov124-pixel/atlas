import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-workflows-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NOUS_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[k];

/** Pretend companies on this machine. Each answers according to `mood`, and the calls they get are listed. */
type Mood = 'ok' | 'inside' | 'refused' | 'no_credit' | '404-first' | 'silent';
const mood: Record<string, Mood> = {};
const calls: { company: string; model: string }[] = [];
/** What the next replies say they used, instead of the usual 10 in and 5 out. null leaves the figures out. */
let figures: any;
const sse = (res: http.ServerResponse, events: any[]) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`${e.type ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`);
  res.end('data: [DONE]\n\n');
};
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const company = req.url!.split('/')[1];
    const sent = JSON.parse(body || '{}');
    const model = sent.model;
    const seen = calls.some((c) => c.company === company);
    calls.push({ company, model });
    const fail = (status: number, error: any) => {
      res.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' });
      // Google really does wrap its errors in a list.
      res.end(JSON.stringify(company === 'google' ? [{ error }] : { type: 'error', error }));
    };
    const m = mood[company];
    if (m === 'refused') return company === 'google' ? fail(400, { code: 400, message: 'API key not valid. Please pass a valid API key.' }) : fail(401, { type: 'authentication_error', message: 'Incorrect API key provided: sk-secret-1234' });
    if (m === 'no_credit') return fail(429, { code: 'insufficient_quota', message: 'You exceeded your current quota, please check your plan and billing details.' });
    if (m === '404-first' && !seen) return fail(404, { code: 'model_not_found', message: `The model ${model} does not exist` });
    if (m === 'silent') return res.writeHead(200, { 'content-type': 'text/event-stream' }).flushHeaders();
    // OpenAI accepts the call, then refuses inside the reply. It really does insist on this word, and the instructions don't count.
    const inside = (message: string) => sse(res, [{ type: 'error', error: { type: 'invalid_request_error', code: null, message, param: 'input' }, sequence_number: 2 }]);
    if (m === 'inside') return inside('Something about sk-secret-1234 is not allowed.');
    if (company === 'openai' && sent.text?.format?.type === 'json_object' && !/json/i.test(JSON.stringify(sent.input))) return inside("Response input messages must contain the word 'json' in some form to use 'text.format' of type 'json_object'.");
    if (company === 'openai' && sent.text) return sse(res, [{ type: 'response.completed', response: { status: 'completed', model, output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }], usage: { input_tokens: 10, output_tokens: 5 } } }]);
    if (company === 'openai')
      return sse(res, [{ type: 'response.completed', response: { status: 'completed', model, output: [{ type: 'message', content: [{ type: 'output_text', text: 'hi from openai' }] }], usage: { input_tokens: 10, output_tokens: 5 } } }]);
    sse(res, [{ choices: [{ delta: { content: `hi from ${company}` }, finish_reason: 'stop' }] }, { choices: [], usage: figures === undefined ? { prompt_tokens: 10, completion_tokens: 5 } : figures }]);
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
process.env.OPENAI_BASE_URL = `${base}/openai`;
process.env.ANTHROPIC_BASE_URL = `${base}/anthropic`;

const { ensureDirs } = await import('../src/server/config.ts');
const { db, run, get, all } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { mock, mockCalls } = await import('../src/server/llm/mock.ts');
const llm = await import('../src/server/llm/index.ts');
const { PRESETS } = await import('../src/server/llm/providers.ts');
const { canUse, forgetUnknownModels } = await import('../src/server/llm/health.ts');
const { currentPurse } = await import('../src/server/llm/purse.ts');
const { getRaw, setRaw, reloadSettings, updateSettings, getSettings } = await import('../src/server/settings.ts');
const { setSecret } = await import('../src/server/secrets.ts');
const { runAgent, newBudget } = await import('../src/server/agent/loop.ts');
const { fsTools } = await import('../src/server/agent/tools/fs.ts');
const { safeBuild, startTurn } = await import('../src/server/builder/agent.ts');
const { createProject, createProjectFromFiles, getProject, projectDir, updateProject } = await import('../src/server/builder/projects.ts');
const { bundleProject } = await import('../src/server/builder/bundler.ts');
const { HttpError } = await import('../src/server/util.ts');
const { assertPublicUrl } = await import('../src/server/research/fetch.ts');
PRESETS.find((p) => p.id === 'xai')!.baseURL = `${base}/xai`;
PRESETS.find((p) => p.id === 'google')!.baseURL = `${base}/google`;

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
const say = (text = 'hi') => [{ role: 'user' as const, parts: [{ type: 'text' as const, text }] }];
const keys = (o: Record<string, string>) => { for (const [k, v] of Object.entries(o)) setSecret(k, v); };
const signal = () => new AbortController().signal;

before(() => { ensureDirs(); db(); });
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(() => {
  mock.reset();
  for (const k of Object.keys(mood)) delete mood[k];
  calls.length = 0;
  figures = undefined;
  for (const t of ['usage', 'settings', 'secrets']) run(`DELETE FROM ${t}`);
  for (const p of PRESETS) forgetUnknownModels(p.id);
  reloadSettings();
});

test('key health is learned from real calls and forgotten when the key is replaced', async () => {
  assert.equal(llm.healthOf('xai'), 'missing');
  keys({ xai: 'k1' });
  assert.equal(llm.healthOf('xai'), 'untested');
  mood.xai = 'refused';
  await assert.rejects(llm.complete({ model: 'xai:grok-4.7', messages: say(), exact: 'company' }));
  assert.equal(llm.healthOf('xai'), 'refused');
  assert.ok(!JSON.stringify(getRaw('keyHealth', {})).includes('k1'), 'the key itself is never stored');
  keys({ xai: 'k2' });
  assert.equal(llm.healthOf('xai'), 'untested');
  mood.xai = 'ok';
  await llm.complete({ model: 'xai:grok-4.7', messages: say() });
  assert.equal(llm.healthOf('xai'), 'works');
});

test('out of credit is remembered, then tried again later', async () => {
  keys({ openai: 'k' });
  mood.openai = 'no_credit';
  assert.equal((await llm.testProvider('openai')).message, 'Your ChatGPT account is out of credit. Add credit on its website, then try again.');
  assert.equal(llm.healthOf('openai'), 'no_credit');
  assert.equal(canUse('openai'), false);
  const notes = getRaw<any>('keyHealth', {});
  notes.openai.at -= 7 * 3600_000;
  setRaw('keyHealth', notes);
  assert.equal(canUse('openai'), true);
});

test('a refused company hands over once, saved choices stay, and usage names the AI that ran', async () => {
  keys({ anthropic: 'bad', google: 'good' });
  mood.anthropic = 'refused';
  const r = await llm.complete({ model: 'fast', messages: say() });
  assert.equal(r.text, 'hi from google');
  assert.equal(r.ref, 'google:gemini-flash-latest', 'a small job goes to a small model');
  assert.deepEqual(calls.map((c) => c.company), ['anthropic', 'google']);
  assert.deepEqual(all<any>('SELECT provider FROM usage').map((x) => x.provider), ['google']);
  assert.equal(getSettings().models.fast, 'anthropic:claude-haiku-5-5');
  // From now on it goes straight to the working company, for roles and literal choices alike.
  assert.match(llm.resolveModel('build'), /^google:/);
  assert.match(llm.resolveModel('anthropic:claude-opus-5-5'), /^google:/);
  updateSettings({ autoSwitch: false });
  assert.equal(llm.resolveModel('build'), 'anthropic:claude-opus-5-5');
  await assert.rejects(llm.complete({ model: 'build', messages: say() }));
});

test('it hands over only once, and never when the caller needs that company', async () => {
  keys({ openai: 'bad', google: 'bad', xai: 'good' });
  Object.assign(mood, { openai: 'refused', google: 'refused' });
  await assert.rejects(llm.complete({ model: 'openai:gpt-5.2', messages: say(), exact: 'company' }));
  assert.deepEqual(calls.map((c) => c.company), ['openai']);
  keys({ openai: 'bad2' });
  calls.length = 0;
  await assert.rejects(llm.complete({ model: 'openai:gpt-5.2', messages: say() }));
  assert.deepEqual(calls.map((c) => c.company), ['openai', 'google']);
});

test('nothing changes hands once words have been shown', async () => {
  mock.push({ text: 'half', costUsd: 0 });
  const it = llm.stream({ model: 'mock:mock-1', messages: say() });
  await it.next();
  await assert.rejects(it.throw(new llm.LlmError('Incorrect API key', 'mock', 401)));
  assert.equal(mockCalls.length, 1);
});

test('an unknown model name falls back once to another model of the same company', async () => {
  keys({ xai: 'k' });
  mood.xai = '404-first';
  const r = await llm.complete({ model: 'xai:grok-4.7', messages: say(), exact: 'company' });
  assert.equal(r.ref, 'xai:grok-4.6');
  assert.equal(llm.resolveModel('xai:grok-4.7'), 'xai:grok-4.6');
  assert.equal(llm.healthOf('xai'), 'works');
  forgetUnknownModels('xai');
  calls.length = 0;
  await assert.rejects(llm.complete({ model: 'xai:grok-4.7', messages: say(), exact: 'model' }), /does not exist/);
});

test('the writer and the checker stay in different companies after a switch', () => {
  keys({ anthropic: 'bad', openai: 'k', google: 'k' });
  setRaw('keyHealth', {});
  assert.equal(llm.resolveVerifier('research', 'verifier'), 'openai:gpt-5.2');
  setSecret('anthropic', null);
  assert.match(llm.resolveModel('research'), /^openai:/);
  assert.match(llm.resolveVerifier('research', 'verifier'), /^google:/);
  // Choosing one company for both is his decision and is left alone.
  assert.equal(llm.resolveVerifier('openai:gpt-5.2', 'openai:gpt-5-mini'), 'openai:gpt-5-mini');
});

test('errors are plain English and never repeat a key', async () => {
  const E = (status: number, message: string, code?: string, provider = 'openai') => llm.plainError(new llm.LlmError(message, provider, status, false, code));
  assert.equal(E(401, 'Incorrect API key provided: sk-secret'), 'ChatGPT refused your key. Paste a new one in Settings.');
  assert.match(E(403, "Your team doesn't have any credits yet", undefined, 'xai'), /^Your Grok account is out of credit/);
  assert.match(E(403, 'Content violates usage guidelines', undefined, 'xai'), /^Grok couldn't do this/);
  assert.match(E(429, 'You exceeded your current quota', undefined, 'google'), /^Gemini is busy/);
  assert.match(E(404, 'nope', undefined, 'google'), /no longer offers/);
  assert.match(E(529, 'overloaded', undefined, 'anthropic'), /^Claude is busy/);
  assert.match(E(0, 'fetch failed'), /^Couldn't reach ChatGPT/);
  assert.equal(llm.plainError(new HttpError(400, 'Say what you want.')), 'Say what you want.');
  assert.equal(llm.plainError(new Error('ENOENT /root/.x')), 'Something went wrong. Please try again.');
  keys({ google: 'sk-secret' });
  mood.google = 'refused';
  const r = await (await app.request('/api/providers/google/test', { method: 'POST', headers: H, body: '{}' })).json();
  assert.deepEqual([r.ok, r.message], [false, 'Gemini refused your key. Paste a new one in Settings.']);
  const list = await (await app.request('/api/providers')).json();
  assert.equal(list.providers.find((p: any) => p.id === 'google').health, 'refused');
});

test('ChatGPT accepts a request for JSON', async () => {
  keys({ openai: 'k' });
  const { data } = await llm.completeJson({ model: 'openai:gpt-5.2', system: 'Reply with JSON.', messages: say('list the complaints') });
  assert.deepEqual(data, { ok: true });
});

test('a refusal sent inside the reply is not mistaken for a lost connection, and its reason is logged without the key', async (t) => {
  keys({ openai: 'k-very-secret' });
  mood.openai = 'inside';
  const log = t.mock.method(console, 'error', () => {});
  const e = await llm.complete({ model: 'openai:gpt-5.2', messages: say(), exact: 'model' }).catch((x) => x);
  assert.equal(e.status, 400);
  assert.equal(calls.length, 1, 'it is not tried again as it is');
  assert.equal(llm.plainError(e), "ChatGPT couldn't do this. Please try again.");
  assert.equal(llm.healthOf('openai'), 'untested', 'the key is not blamed');
  const said = log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  assert.match(said, /openai:gpt-5\.2 failed: 400 .*is not allowed/);
  assert.doesNotMatch(said, /secret/);
});

test('Settings says when another AI is standing in, and refuses odd values', async () => {
  keys({ openai: 'k' });
  const { standIns } = await (await app.request('/api/providers')).json();
  assert.match(standIns.build, /Claude isn't working right now, so ChatGPT is doing this instead/);
  assert.equal(standIns.verifier, undefined);
  const patch = async (b: any) => (await app.request('/api/settings', { method: 'PATCH', headers: H, body: JSON.stringify(b) })).status;
  assert.equal(await patch({ autoSwitch: 'yes' }), 400);
  assert.equal(await patch({ workflows: null }), 400);
  assert.equal(await patch({ workflows: { enabled: false } }), 200);
  assert.equal((await app.request('/api/factory', { method: 'POST', headers: H, body: '{}' })).status, 403);
});

// ——— the job's purse ———

test('a purse stops every step of an agent loop, even one whose own budget is "no limit"', async () => {
  const ws = fs.mkdtempSync(path.join(dir, 'ws-'));
  for (let i = 0; i < 10; i++) mock.push({ toolCalls: [{ name: 'list_files', input: {} }], costUsd: 0.4 });
  const saved: number[] = [];
  const purse = llm.newPurse(1, 0, (usd) => saved.push(usd));
  const r = await llm.withPurse(purse, () => runAgent({ model: 'mock:mock-1', system: '', messages: say(), tools: fsTools(ws), signal: signal(), budget: newBudget(0, 50) }));
  assert.equal(r.stop, 'error');
  assert.ok(llm.isLimit(r.cause));
  assert.equal(llm.plainError(r.cause), 'This job has reached its $1 spending limit. Raise the limit to carry on.');
  assert.equal(mockCalls.length, 3);
  assert.equal(saved.length, 3);
  assert.equal(currentPurse(), undefined);
});

test('a purse of 0 means nothing left, and a missing limit is refused', async () => {
  await assert.rejects(llm.withPurse(llm.newPurse(0), () => llm.complete({ model: 'mock:mock-1', messages: say() })), (e) => llm.isLimit(e));
  await assert.rejects(llm.withPurse(llm.newPurse(5, 5), () => llm.complete({ model: 'mock:mock-1', messages: say() })), (e) => llm.isLimit(e));
  assert.equal(mockCalls.length, 0);
  for (const bad of [undefined, NaN, -1, Infinity]) assert.throws(() => llm.newPurse(bad as any));
});

test('calls side by side set money aside first, and get back what they did not use', async () => {
  // $10 per million out: the first reply sets aside $0.50 of $0.80, so the second is cut to what is left.
  updateSettings({ pricing: { 'mock:mock-1': [0, 10] } });
  mock.push({ text: 'a', costUsd: 0.01 }, { text: 'b', costUsd: 0.02 });
  const purse = llm.newPurse(0.8);
  const ask = () => llm.complete({ model: 'mock:mock-1', messages: say(), maxTokens: 50_000 });
  const [one, two, three] = await llm.withPurse(purse, () => Promise.allSettled([ask(), ask(), ask()]));
  assert.deepEqual([one.status, two.status, three.status], ['fulfilled', 'fulfilled', 'rejected']);
  assert.deepEqual(mockCalls.map((c) => c.maxTokens), [50_000, 30_000]);
  assert.ok(Math.abs(purse.spentUsd - 0.03) < 1e-9);
  assert.ok(Math.abs(purse.reservedUsd) < 1e-9);
});

test('a failed call gives its money back, and the monthly limit still applies inside a purse', async () => {
  updateSettings({ pricing: { 'mock:mock-1': [0, 10] } });
  const purse = llm.newPurse(1);
  mock.push({ error: { status: 400, message: 'bad request' } });
  await assert.rejects(llm.withPurse(purse, () => llm.complete({ model: 'mock:mock-1', messages: say(), maxTokens: 5000 })));
  assert.deepEqual([purse.spentUsd, purse.reservedUsd], [0, 0]);
  run("INSERT INTO usage (ts, provider, model, cost) VALUES (?, 'x', 'x', 50)", Date.now());
  await assert.rejects(llm.withPurse(purse, () => llm.complete({ model: 'mock:mock-1', messages: say() })), (e) => llm.troubleOf(e) === 'month_limit');
});

test('thinking is counted however the company reports it, and missing figures never mean free', async () => {
  keys({ xai: 'k', google: 'k' });
  // These pretend companies run on this machine, which is otherwise free.
  updateSettings({ pricing: { 'xai:grok-4.7': [5, 25] } });
  const used = async (f: any, model = 'xai:grok-4.7') => {
    figures = f;
    return (await llm.complete({ model, messages: say(), exact: 'company' })).usage;
  };
  // Grok can leave thinking out of completion_tokens, others count it there, and Gemini shows it only in the total.
  assert.equal((await used({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 1120, completion_tokens_details: { reasoning_tokens: 1000 } })).outputTokens, 1020);
  assert.equal((await used({ prompt_tokens: 100, completion_tokens: 1020, total_tokens: 1120, completion_tokens_details: { reasoning_tokens: 1000 } })).outputTokens, 1020);
  assert.equal((await used({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 620 }, 'google:gemini-flash-latest')).outputTokens, 520);
  assert.equal((await used({ prompt_tokens: 100, completion_tokens: 20 })).outputTokens, 20);
  const none = await used(null);
  assert.ok(none.inputTokens > 0 && none.outputTokens > 0 && none.costUsd! > 0, JSON.stringify(none));
});

test('Grok’s thinking comes on top of its reply limit, so a job pauses before a check it can’t pay for', async () => {
  keys({ xai: 'k' });
  updateSettings({ pricing: { 'xai:grok-4.7': [2, 6] } });
  figures = { prompt_tokens: 18_000, completion_tokens: 2000, total_tokens: 58_000 };
  const ask = (left: number, effort: 'low' | 'high' = 'high') => {
    const purse = llm.newPurse(5, 5 - left);
    return llm.withPurse(purse, () => llm.complete({ model: 'xai:grok-4.7', messages: say(), maxTokens: 16_000, effort, exact: 'company' })).then(() => purse.spentUsd);
  };
  await assert.rejects(ask(0.16), (e) => llm.isLimit(e));
  assert.equal(calls.length, 0, 'nothing was sent');
  assert.ok((await ask(0.4)) <= 5);
  await ask(0.16, 'low');
});

test('every AI company offered at the start has a real price, not a guess, for its main model', async () => {
  const { priceFor } = await import('../src/server/llm/providers.ts');
  for (const ref of ['openai:gpt-5.2', 'openai:gpt-5.3-codex', 'google:gemini-3.1-pro-preview', 'xai:grok-4.7']) assert.ok(priceFor(...(ref.split(':') as [string, string])), ref);
});

test('a reply stopped before anything showed is still counted; one never sent is not', async () => {
  keys({ xai: 'k' });
  mood.xai = 'silent';
  updateSettings({ pricing: { 'xai:grok-4.7': [10, 10] } });
  const purse = llm.newPurse(1);
  const ask = (s: AbortSignal) => llm.withPurse(purse, () => llm.complete({ model: 'xai:grok-4.7', messages: say('x'.repeat(4000)), signal: s, exact: 'company' }));
  await ask(AbortSignal.timeout(300)).catch(() => {});
  // At least the 1,000 tokens that were sent, plus something for 0.3 seconds of thinking.
  assert.ok(purse.spentUsd > 0.0102, String(purse.spentUsd));
  assert.ok(purse.reservedUsd < 1e-9);
  assert.equal(get<any>('SELECT COUNT(*) AS n FROM usage WHERE cost > 0').n, 1);
  await assert.rejects(ask(AbortSignal.abort()));
  assert.equal(get<any>('SELECT COUNT(*) AS n FROM usage').n, 1);
});

test('calls side by side cannot go past the monthly limit together, in a job or not', async () => {
  // $0.80 is left of the month. The first reply sets aside $0.50, so the second is cut down and the third is refused.
  updateSettings({ pricing: { 'mock:mock-1': [0, 10] } });
  run("INSERT INTO usage (ts, provider, model, cost) VALUES (?, 'x', 'x', 49.2)", Date.now());
  const ask = () => llm.complete({ model: 'mock:mock-1', messages: say(), maxTokens: 50_000 });
  const [one, two, three] = await Promise.allSettled([ask(), llm.withPurse(llm.newPurse(25), ask), ask()]);
  assert.deepEqual([one.status, two.status, three.status], ['fulfilled', 'fulfilled', 'rejected']);
  assert.equal(llm.troubleOf((three as PromiseRejectedResult).reason), 'month_limit');
  assert.equal(mockCalls[0].maxTokens, 50_000);
  assert.ok(Math.abs(mockCalls[1].maxTokens! - 30_000) <= 1);
  await ask();
  assert.equal(mockCalls[2].maxTokens, 50_000, 'what was set aside comes back');
});

test('web pages cannot send it to addresses inside this machine or network', async () => {
  for (const url of ['http://[::ffff:127.0.0.1]:7777/', 'http://[::ffff:169.254.169.254]/', 'http://[::ffff:a9fe:a9fe]/', 'http://[64:ff9b::7f00:1]/', 'http://[::1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://127.0.0.1/', 'http://2130706433/'])
    await assert.rejects(assertPublicUrl(url), /Blocked/, url);
  for (const url of ['http://[2606:4700:4700::1111]/', 'http://[::ffff:1.1.1.1]/', 'https://1.1.1.1/']) await assertPublicUrl(url);
});

// ——— safe builds ———

const APP = 'export default function App(){ return <h1>Hi</h1>; }';

test('a safe build has file tools and the compile check only, and reports a real compile', async () => {
  updateSettings({ builder: { allowShell: true } as any });
  const p = createProject('Safe');
  mock.push({ toolCalls: [{ name: 'write_file', input: { path: 'src/App.tsx', content: 'export default function App(){ return <h1>' } }], costUsd: 0.1 }, { text: 'Done.' }, { toolCalls: [{ name: 'run_command', input: { command: 'env' } }, { name: 'write_file', input: { path: 'src/App.tsx', content: APP } }] }, { text: 'Fixed.' });
  const r = await safeBuild({ projectId: p.id, model: 'mock:mock-1', prompt: 'Long private brief', label: 'Make a tracker', instructions: 'Use a calm design.', signal: signal() });
  assert.deepEqual(mockCalls[0].tools!.map((t) => t.name).sort(), ['check_preview', 'delete_file', 'edit_file', 'list_files', 'read_file', 'search_files', 'write_file']);
  assert.match(mockCalls[0].system!, /Use a calm design/);
  assert.match(JSON.stringify(mockCalls[3].messages), /Unknown tool/);
  assert.deepEqual([r.ok, r.text, r.compile.ok, r.files, r.stop], [true, 'Fixed.', true, ['src/App.tsx'], 'end']);
  assert.ok(Math.abs(r.costUsd - 0.1) < 1e-9);
  // Today's Builder opens it with a readable history.
  const { messages } = await (await app.request(`/api/projects/${p.id}`)).json();
  assert.deepEqual(messages.map((m: any) => [m.role, m.content]), [['user', 'Make a tracker'], ['assistant', 'Fixed.']]);
  assert.ok(messages[1].meta.checkpointId);
});

test('a safe build that fails says why in the result; a limit or Stop is thrown', async () => {
  const p = createProject('Fails');
  mock.push({ error: { status: 401, message: 'Incorrect API key' } });
  const r = await safeBuild({ projectId: p.id, model: 'mock2:mock-1', prompt: 'x', signal: signal() });
  assert.deepEqual([r.ok, r.error, r.files], [false, 'Mock 2 refused your key. Paste a new one in Settings.', []]);
  assert.equal(mockCalls.length, 1, 'it did not move to another company');

  mock.push({ toolCalls: [{ name: 'write_file', input: { path: 'src/App.tsx', content: APP } }], costUsd: 1 });
  await assert.rejects(llm.withPurse(llm.newPurse(1), () => safeBuild({ projectId: p.id, model: 'mock:mock-1', prompt: 'x', signal: signal() })), (e) => llm.isLimit(e));
  assert.equal(fs.readFileSync(path.join(projectDir(p.id), 'src/App.tsx'), 'utf8'), APP, 'finished work is kept');

  await assert.rejects(safeBuild({ projectId: p.id, model: 'mock:mock-1', prompt: 'x', signal: AbortSignal.abort() }), (e) => llm.plainError(e) === 'Stopped.');
});

test('the Builder waits while a safe build is working on the same app', async () => {
  const p = createProject('Busy');
  mock.push(() => {
    assert.throws(() => startTurn(p.id, { prompt: 'x', mode: 'build' }), /app factory is still working/);
    return { text: 'ok' };
  });
  await safeBuild({ projectId: p.id, model: 'mock:mock-1', prompt: 'x', signal: signal() });
});

test('an app cannot pull in files from outside its own folder', async () => {
  const p = createProject('Escape');
  fs.writeFileSync(path.join(dir, 'private.txt'), 'top-secret');
  fs.writeFileSync(path.join(projectDir(p.id), 'src/App.tsx'), `import x from '../../../../private.txt'; export default () => <p>{x}</p>;`);
  const r = await bundleProject(projectDir(p.id), { noCache: true });
  assert.equal(r.ok, false);
  assert.match(r.errors[0].text, /outside the project folder/);
  assert.ok(!JSON.stringify(r).includes('top-secret'));
});

test('an app cannot copy in private files through source maps or tsconfig', async () => {
  const p = createProject('Sneaky');
  const root = projectDir(p.id);
  fs.writeFileSync(path.join(dir, 'private.txt'), 'top-secret');
  const from = path.relative(path.join(fs.realpathSync(root), 'src'), path.join(fs.realpathSync(dir), 'private.txt'));
  fs.writeFileSync(path.join(root, 'src/App.tsx'), `import './a.js'; ${APP}`);
  fs.writeFileSync(path.join(root, 'src/a.js'), 'window.x = 1;\n//# sourceMappingURL=a.js.map');
  fs.writeFileSync(path.join(root, 'src/a.js.map'), JSON.stringify({ version: 3, sources: [from], names: [], mappings: 'AAAA' }));
  const leaks = (r: any) => {
    const all = JSON.stringify(r);
    const maps = [...all.matchAll(/base64,([\w+/=]+)/g)].map((m) => Buffer.from(m[1], 'base64').toString());
    return [all, ...maps].some((t) => t.includes('top-secret'));
  };
  let r = await bundleProject(root, { noCache: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(leaks(r), false);
  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ extends: path.join(dir, 'private.txt') }));
  r = await bundleProject(root, { noCache: true });
  assert.equal(leaks(r), false);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
});

test('commands stay off in the Builder for an app from the factory, until he allows them for that app', async () => {
  updateSettings({ builder: { allowShell: true } as any });
  const p = createProjectFromFiles('Made', { 'src/App.tsx': APP }, { settings: { allowShell: false, aiPerHour: 0 } });
  const tools = async () => {
    mockCalls.length = 0;
    const { runId } = startTurn(p.id, { prompt: 'x', mode: 'build', model: 'mock:mock-1' });
    await (await app.request(`/api/runs/${runId}/events`)).text();
    return mockCalls[0].tools!.map((t) => t.name);
  };
  assert.ok(!(await tools()).includes('run_command'));
  assert.throws(() => startTurn(p.id, { prompt: 'x', mode: 'build', engine: 'codex' }), /can run commands/);
  const copy = await (await app.request(`/api/projects/${p.id}/duplicate`, { method: 'POST', headers: H })).json();
  assert.equal(getProject(copy.id).settings.allowShell, false, 'a copy is no way round it');
  updateProject(p.id, { settings: { allowShell: true } });
  assert.ok((await tools()).includes('run_command'));
});

// ——— rivals ———

test('rivals come from different companies with keys that really work, plus a third to test', async () => {
  keys({ anthropic: 'bad', openai: 'k', google: 'k', xai: 'k' });
  mood.anthropic = 'refused';
  let r = await llm.pickRivals();
  assert.deepEqual(r, { a: 'openai:gpt-5.3-codex', b: 'google:gemini-3.1-pro-preview', testerOf: { a: 'xai:grok-4.7', b: 'xai:grok-4.7' }, independent: true });
  assert.ok(!calls.some((c) => c.company === 'anthropic'), 'no need to try a fourth');

  mood.google = 'refused';
  keys({ google: 'k2' });
  r = await llm.pickRivals();
  assert.deepEqual([r.a, r.b].map(llm.companyOf), ['openai', 'xai']);
});

test('with two companies they test each other; with one it says so', async () => {
  updateSettings({ models: { build: 'mock:mock-1' } as any });
  keys({ openai: 'k' });
  // Offline, the pretend companies fill in after the real ones.
  let r = await llm.pickRivals();
  assert.deepEqual([r.a, r.b, r.testerOf.a].map(llm.companyOf), ['openai', 'mock', 'mock2']);
  const down = (id: string) => { mock.push({ error: { status: 401 } }); return llm.testProvider(id); };
  await down('mock2');
  await down('mock3');
  r = await llm.pickRivals();
  assert.equal(r.independent, false);
  assert.deepEqual([r.testerOf.a, r.testerOf.b].map(llm.companyOf), ['mock', 'openai']);
  await down('mock');
  await assert.rejects(llm.pickRivals(), /needs two AI companies with working keys. Only ChatGPT works right now/);
});

test('the new pages have somewhere to load from', async () => {
  assert.deepEqual(await (await app.request('/api/factory')).json(), { jobs: [] });
  assert.equal((await (await app.request('/api/duel')).json()).current, null);
  assert.equal(get<any>("SELECT COUNT(*) AS n FROM runs WHERE kind IN ('factory', 'forecast')").n, 0);
});
