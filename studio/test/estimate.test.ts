import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-estimate-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
const { ensureDirs } = await import('../src/server/config.ts');
ensureDirs();
const { run } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { estimate, range } = await import('../src/server/estimate.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { createAgent } = await import('../src/server/agents/store.ts');
const { createJob } = await import('../src/server/factory/store.ts');
const { costWords, costWarning, basisWords, roughly } = await import('../src/web/lib/cost.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Only the saved choices count here, whether or not they have a key.
updateSettings({ autoSwitch: false, monthlyBudgetOn: false } as any);
const OPUS = 'anthropic:claude-opus-5-5', SONNET = 'anthropic:claude-sonnet-5-5';
let n = 0;
const past = (kind: string, cost: number, input: object, ref = 'x', status = 'done') =>
  run('INSERT INTO runs (id, kind, ref_id, status, title, input, cost, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', `r${++n}`, kind, ref, status, '', JSON.stringify(input), cost, Date.now() + n);
const spent = (usd: number) => run("INSERT INTO usage (ts, provider, model, input_tokens, output_tokens, cost, source) VALUES (?, 'anthropic', 'm', 0, 0, ?, 'builder')", Date.now(), usd);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);

test('with no history it says so, and dearer AIs cost more', () => {
  const o = estimate({ what: 'build', model: OPUS }), s = estimate({ what: 'build', model: SONNET });
  assert.equal(o.from, 0);
  assert.equal(o.ai, 'Claude');
  assert.ok(o.low > 0 && o.high > o.low);
  assert.ok(s.high < o.high);
  assert.ok(estimate({ what: 'plan', model: OPUS }).high < o.low);
  assert.ok(estimate({ what: 'research', mode: 'quick' }).high < estimate({ what: 'research', mode: 'deep' }).high);
});

test('your own finished work decides once there is enough, in the prices of the AI chosen now', () => {
  let a = 0;
  const first = (c: number, model = OPUS) => past('build', c, { mode: 'build', model }, `app${++a}`);
  for (const c of [1.84, 1.94]) first(c);
  assert.equal(estimate({ what: 'build', model: OPUS }).from, 0, 'two say too little');
  for (const c of [3.34, 2.11, 3.11, 1.66, 2.71]) first(c);
  first(0.009, SONNET); // hardly started
  past('build', 40, { mode: 'build', model: OPUS }, 'x', 'error');
  past('build', 0.17, { mode: 'plan', model: OPUS });
  const e = estimate({ what: 'build', model: OPUS });
  assert.equal(e.from, 7);
  assert.equal(costWords(e), 'Probably costs $1.50 to $3');
  assert.equal(basisWords('build', e), 'based on your last 7 new apps');
  // Sonnet is half the price of Opus, both ways.
  const s = estimate({ what: 'build', model: SONNET });
  near(s.low, e.low / 2);
  near(s.high, e.high / 2);
  assert.equal(estimate({ what: 'plan', model: OPUS }).from, 0);
});

test('a new app and a change to one are priced apart', () => {
  const before = estimate({ what: 'build', model: OPUS });
  for (const c of [0.2, 0.25, 0.3, 0.22]) past('build', c, { mode: 'build', model: OPUS }, 'app1');
  const fresh = estimate({ what: 'build', model: OPUS });
  assert.deepEqual([fresh.low, fresh.high, fresh.from], [before.low, before.high, 7], 'small changes don’t make a new app look cheap');
  const change = estimate({ what: 'build', model: OPUS, app: 'app1' });
  assert.equal(change.from, 4);
  assert.ok(change.high < 0.35);
  assert.equal(basisWords('build', change), 'based on your last 4 changes to your apps');
  // An app that has only been planned so far is still a new one.
  past('build', 0.17, { mode: 'plan', model: OPUS }, 'planned');
  assert.equal(estimate({ what: 'build', model: OPUS, app: 'planned' }).from, 7);
  // One that hardly started leaves it new too, but a free first build doesn't.
  past('build', 0.001, { mode: 'build', model: OPUS }, 'barely');
  assert.equal(estimate({ what: 'build', model: OPUS, app: 'barely' }).changing, false);
  past('build', 0, { mode: 'build', model: OPUS }, 'free');
  past('build', 0.24, { mode: 'build', model: OPUS }, 'free');
  assert.equal(estimate({ what: 'build', model: OPUS, app: 'free' }).changing, true);
  assert.equal(estimate({ what: 'build', model: OPUS, app: 'free' }).from, 5, 'the paid change counts as a change');
  assert.equal(estimate({ what: 'build', model: OPUS }).from, 7, 'and not as a new app');
});

test('an AI on your own computer is free', () => {
  const e = estimate({ what: 'build', model: 'ollama:hermes3' });
  assert.deepEqual([e.low, e.high, e.fits], [0, 0, 'yes']);
  assert.match(costWords(e), /^Free/);
  assert.equal(costWarning('build', { ...e, left: 0 }), null);
});

test('it says when this month’s money won’t cover it', () => {
  updateSettings({ monthlyBudgetOn: true, monthlyBudgetUsd: 50 } as any);
  assert.equal(costWarning('build', estimate({ what: 'build', model: OPUS })), null);
  spent(47.5);
  const maybe = estimate({ what: 'build', model: OPUS });
  assert.equal(maybe.fits, 'maybe');
  assert.match(costWarning('build', maybe)!.text, /^You have \$2\.50 left this month, which might not/);
  spent(2.17);
  const no = estimate({ what: 'build', model: OPUS });
  assert.equal(no.fits, 'no');
  assert.match(costWarning('build', no)!.text, /^You have \$0\.33 left this month, so this would probably stop partway/);
  spent(1);
  assert.match(costWarning('build', estimate({ what: 'build', model: OPUS }))!.text, /used up, so this can’t start until \w+ 1\./);
  updateSettings({ monthlyBudgetOn: false } as any);
  assert.equal(estimate({ what: 'build', model: OPUS }).left, null);
});

test('agents and races stop at their own limits', () => {
  const a = createAgent({ name: 'Scout', kind: 'researcher', config: { model: OPUS, budgetUsd: 2 } as any });
  const first = estimate({ what: 'agent', agent: a.id });
  assert.deepEqual([first.high, first.cutShort], [2, true]);
  assert.match(costWarning('agent', first)!.text, /own limit/);
  for (const c of [0.8, 1, 1.2]) past('agent', c, { model: null }, a.id);
  for (const c of [9, 9, 9]) past('agent', c, {}, 'someone else');
  const e = estimate({ what: 'agent', agent: a.id });
  assert.deepEqual([e.from, e.cutShort], [3, false]);
  near(e.high, 1.2);

  assert.equal(estimate({ what: 'race' }).from, 0);
  for (const c of [4.5, 5, 6]) {
    const j = createJob('factory', 'x', 10);
    run('UPDATE factory_jobs SET data = ? WHERE id = ?', JSON.stringify({ ...j, status: 'ready', spentUsd: c }), j.id);
  }
  const race = estimate({ what: 'race', limitUsd: 5 });
  assert.deepEqual([race.from, race.high, race.cutShort], [3, 5, false]);
  const tight = estimate({ what: 'race', limitUsd: 1 });
  assert.match(costWarning('race', tight, 1)!.text, /more than \$1, so/);
});

test('research and documents remember which AI did them', async () => {
  const post = (url: string, b: object) => app.request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atlas': '1' }, body: JSON.stringify(b) });
  await post('/api/documents/generate', { type: 'memo', prompt: 'x', model: 'mock:mock-1' });
  await post('/api/research', { query: 'x', mode: 'quick', model: 'mock:mock-1' });
  const { all } = await import('../src/server/db.ts');
  for (const r of all<any>("SELECT input FROM runs WHERE kind IN ('doc', 'research')")) assert.equal(JSON.parse(r.input).model, 'mock:mock-1');
});

test('the address answers, and refuses what it doesn’t know', async () => {
  const ok = await app.request('/api/estimate?what=doc&type=slides');
  assert.equal(ok.status, 200);
  assert.ok((await ok.json()).high > 0);
  assert.equal((await app.request('/api/estimate?what=doc&type=poem')).status, 400);
  assert.equal((await app.request('/api/estimate?what=lunch')).status, 400);
  assert.equal((await app.request('/api/estimate?what=agent&agent=nobody')).status, 404);
});

test('words and rounding', () => {
  assert.deepEqual([0.17, 0.46, 1.66, 3.1, 12.4].map(roughly), [0.15, 0.45, 1.5, 3, 12]);
  assert.equal(costWords({ low: 0.17, high: 0.46 }), 'Probably costs $0.15 to $0.45');
  assert.equal(costWords({ low: 0.01, high: 0.03 }), 'Probably costs less than 5 cents');
  assert.equal(costWords({ low: 0.01, high: 0.11 }), 'Probably costs up to $0.10');
  assert.equal(costWords({ low: 4.9, high: 5.1 }), 'Probably costs about $5');
  assert.deepEqual(range([2, 2, 2]), [1.6, 2.4]);
});
