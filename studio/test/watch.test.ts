import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.ATLAS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-watch-'));
const { ensureDirs } = await import('../src/server/config.ts');
const { db, all } = await import('../src/server/db.ts');
const { startRun, subscribe } = await import('../src/server/hub.ts');
const { newPurse, reserveInTurn } = await import('../src/server/llm/purse.ts');
const { openaiChatAdapter, thoughtSplitter } = await import('../src/server/llm/openai-chat.ts');
const { fieldSoFar } = await import('../src/server/factory/watch.ts');

before(() => (ensureDirs(), db()));

test('a file can be read while it is still being written', () => {
  const whole = JSON.stringify({ path: 'src/App.tsx', content: 'const a = "x\\n";\n\tb("é😀");' });
  assert.equal(fieldSoFar(whole, 'content'), 'const a = "x\\n";\n\tb("é😀");');
  // Cut off anywhere, it never throws and never shows anything that isn't in the file.
  for (let n = 0; n <= whole.length; n++) {
    const got = fieldSoFar(whole.slice(0, n), 'content');
    assert.ok(got === null || 'const a = "x\\n";\n\tb("é😀");'.startsWith(got), `${n}: ${got}`);
  }
  assert.equal(fieldSoFar('{"path":"a"', 'content'), null);
  assert.equal(fieldSoFar(`{"content":"${'a\\n'.repeat(200_000)}`, 'content')!.length, 400_000);
});

test('money: side by side, a call waits for money the other only set aside', async () => {
  const purse = newPurse(1);
  purse.shared = true;
  const price: [number, number] = [0, 10]; // $0.80 for 80,000 tokens
  const a = await reserveInTurn(purse, price, 0, 80_000);
  assert.equal(a.maxTokens, 80_000);
  const got: Awaited<ReturnType<typeof reserveInTurn>>[] = [];
  const waiting = reserveInTurn(purse, price, 0, 80_000).then((h) => got.push(h));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(got.length, 0, 'it waits instead of being cut short');
  a.settle(0.1);
  await waiting;
  const [b] = got;
  assert.equal(b.maxTokens, 80_000);
  // Stop is heard while waiting.
  const stop = new AbortController();
  const third = reserveInTurn(purse, price, 0, 80_000, 0, stop.signal);
  stop.abort(new Error('stopped'));
  await assert.rejects(third, /stopped/);
  b.settle(0.895);
  // With nobody left to wait for, the limit is the limit.
  await assert.rejects(reserveInTurn(purse, price, 0, 80_000), /spending limit/);
  assert.ok(purse.spentUsd <= purse.limitUsd);
});

test('two streams at once are saved apart, and a reconnect repeats nothing', async () => {
  const run = startRun('factory', {});
  const first: any[] = [];
  const off = subscribe(run.id, 0, (e) => first.push(e), () => {});
  for (let i = 0; i < 50; i++) (run.reasoning(`a${i} `, 'a'), run.reasoning(`b${i} `, 'b'));
  run.live({ type: 'writing', channel: 'a' });
  await new Promise((r) => setTimeout(r, 260));
  assert.equal(all('SELECT seq FROM run_events WHERE run_id = ?', run.id).length, 2, 'one saved piece for each, not one for every word');
  off();
  const seen = Math.max(...first.map((e) => e.seq ?? -1));
  run.reasoning('more', 'b');
  const second: any[] = [];
  subscribe(run.id, seen + 1, (e) => second.push(e), () => {})();
  assert.deepEqual(second.map((e) => e.delta), ['more']);
  run.finish();
});

test('Gemini: thinking is taken out of the reply however it is marked and split', () => {
  const run = (pieces: [string, boolean?][]) => {
    const split = thoughtSplitter();
    const out = { thought: '', text: '' };
    pieces.forEach(([c, m], i) => { const p = split(c, !!m, i === pieces.length - 1); out.thought += p.thought; out.text += p.text; });
    return out;
  };
  const want = { thought: 'Plan it.', text: 'Here: a < b' };
  assert.deepEqual(run([['<thought>Plan it.</thought>Here: a < b']]), want);
  assert.deepEqual(run([['<tho'], ['ught>Plan'], [' it.</tho'], ['ught>Here: a <'], [' b']]), want);
  assert.deepEqual(run([['<thought>Plan', true], [' it.', true], ['</thought>Here: a < b']]), want);
  assert.deepEqual(run([['Plan', true], [' it.', true], ['Here: a < b']]), want);
  for (const s of ['Use the <thought> tag', 'a <thought>b</thought>', '1 <']) assert.deepEqual(run([[s]]), { thought: '', text: s }, 'an answer is never mistaken for thinking');
});

const bodies: any[] = [];
let refuse = false;
const google = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const body = JSON.parse(raw);
  bodies.push(body);
  if (body.extra_body && refuse) return res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify([{ error: { code: 400, message: 'Invalid JSON payload received. Unknown name "extra_body"', status: 'INVALID_ARGUMENT' } }]));
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const say = (delta: any, finish_reason: any = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  if (body.extra_body) say({ content: '<thought>Hmm.', extra_content: { google: { thought: true } } }), say({ content: '</thought>' });
  say({ content: 'Hi' });
  say({}, 'stop');
  res.end('data: [DONE]\n\n');
});
after(() => void google.close());

test('Gemini: thinking is asked for only when somebody is watching, and a refusal never stops the work', async () => {
  await new Promise<void>((r) => google.listen(0, '127.0.0.1', () => r()));
  const ctx = { providerId: 'google', apiKey: 'k', baseURL: `http://127.0.0.1:${(google.address() as any).port}` } as any;
  const ask = async (over: any = {}) => {
    const out: Record<string, string> = { text: '', reasoning: '' };
    let message: any;
    for await (const ev of openaiChatAdapter.stream({ model: 'google:gemini-3.1-pro-preview', messages: [{ role: 'user', parts: [{ type: 'text', text: 'x' }] }], effort: 'high', ...over }, 'gemini-3.1-pro-preview', ctx)) {
      if (ev.type === 'text' || ev.type === 'reasoning') out[ev.type] += ev.delta;
      if (ev.type === 'done') message = ev.message;
    }
    return { ...out, said: message.parts.filter((p: any) => p.type === 'text').map((p: any) => p.text).join('') };
  };
  assert.deepEqual(await ask(), { text: 'Hi', reasoning: '', said: 'Hi' });
  assert.deepEqual([bodies[0].reasoning_effort, bodies[0].extra_body], ['high', undefined]);
  assert.deepEqual(await ask({ showThinking: true }), { text: 'Hi', reasoning: 'Hmm.', said: 'Hi' });
  assert.deepEqual([bodies[1].reasoning_effort, bodies[1].extra_body], [undefined, { google: { thinking_config: { thinking_level: 'high', include_thoughts: true } } }]);
  refuse = true;
  assert.deepEqual(await ask({ showThinking: true }), { text: 'Hi', reasoning: '', said: 'Hi' });
  const n = bodies.length;
  await ask({ showThinking: true });
  assert.equal(bodies.length, n + 1, 'it isn’t asked again after a refusal');
  assert.equal(bodies.at(-1).reasoning_effort, 'high');
});
