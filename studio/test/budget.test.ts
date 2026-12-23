import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-budget-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';

const { ensureDirs } = await import('../src/server/config.ts');
const { db, run, get, all } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { mock } = await import('../src/server/llm/mock.ts');
const { complete, stream, costOf } = await import('../src/server/llm/index.ts');
const { getSettings, updateSettings, reloadSettings } = await import('../src/server/settings.ts');
const budget = await import('../src/server/llm/budget.ts');
const { runClaudeCode, runCodex } = await import('../src/server/agent/engines/external.ts');
const { createAgent } = await import('../src/server/agents/store.ts');
const { createSchedule, tick } = await import('../src/server/agents/scheduler.ts');

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
const ask = () => complete({ model: 'mock:mock-1', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }] });
const spend = (usd: number, ts = Date.now()) => run('INSERT INTO usage (ts, provider, model, input_tokens, output_tokens, cost, source) VALUES (?, ?, ?, 0, 0, ?, ?)', ts, 'x', 'x', usd, 'test');
const patch = (body: any) => app.request('/api/settings', { method: 'PATCH', headers: H, body: JSON.stringify(body) });
const engineRun = (over: any = {}) => ({ root: dir, prompt: 'build', signal: new AbortController().signal, onEvent: () => {}, ...over });

before(() => { ensureDirs(); db(); });
beforeEach(() => {
  mock.reset();
  run('DELETE FROM usage');
  run('DELETE FROM settings');
  reloadSettings();
});

test('a new install starts with a $50 limit switched on', () => {
  assert.equal(getSettings().monthlyBudgetOn, true);
  assert.equal(getSettings().monthlyBudgetUsd, 50);
});

test('an older install that saved "no limit" by default also gets $50; a chosen amount is kept', () => {
  run("INSERT INTO settings (key, value) VALUES ('monthlyBudgetUsd', '0')");
  reloadSettings();
  assert.equal(getSettings().monthlyBudgetUsd, 50);
  run("UPDATE settings SET value = '120' WHERE key = 'monthlyBudgetUsd'");
  reloadSettings();
  assert.equal(getSettings().monthlyBudgetUsd, 120);
});

test('work runs under the limit, pauses at it, and resumes when raised or switched off', async () => {
  spend(49.99);
  await ask();
  spend(0.01);
  await assert.rejects(ask, /limit of \$50.*Settings/s);
  updateSettings({ monthlyBudgetUsd: 60 });
  await ask();
  spend(100);
  await assert.rejects(ask, /limit of \$60/);
  updateSettings({ monthlyBudgetOn: false });
  await ask();
});

test("last month's spend does not count", async () => {
  const d = new Date();
  spend(500, new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1000);
  await ask();
  assert.equal(budget.budgetStatus().spent, 0);
});

test('settings refuse amounts that would break the limit', async () => {
  for (const v of [0, -5, null, '50', 1e999]) assert.equal((await patch({ monthlyBudgetUsd: v })).status, 400, String(v));
  assert.equal((await patch({ monthlyBudgetOn: 'no' })).status, 400);
  assert.equal(getSettings().monthlyBudgetUsd, 50);
  assert.equal((await patch({ monthlyBudgetUsd: 75, monthlyBudgetOn: false })).status, 200);
  assert.deepEqual([getSettings().monthlyBudgetUsd, getSettings().monthlyBudgetOn], [75, false]);
});

test('/usage reports the limit for the screens', async () => {
  spend(42);
  const u = await (await app.request('/api/usage', { headers: H })).json();
  assert.equal(u.limit.on, true);
  assert.equal(u.limit.usd, 50);
  assert.equal(u.limit.spent, 42);
  assert.equal(u.limit.state, 'near');
  spend(8);
  assert.equal(budget.budgetStatus().state, 'paused');
});

test('a paid model with no known price is counted with a cautious estimate, local ones stay free', () => {
  const u = { inputTokens: 1e6, outputTokens: 1e6, costUsd: null } as any;
  assert.ok((costOf('xai', 'grok-4.7', u) ?? 0) > 0);
  assert.equal(costOf('ollama', 'hermes3', u), 0);
  updateSettings({ customProviders: [{ id: 'lm', label: 'LM', baseURL: 'http://127.0.0.1:1234/v1', models: ['m'] }, { id: 'far', label: 'Far', baseURL: 'https://api.example.com/v1', models: ['m'] }] });
  assert.equal(costOf('lm', 'm', u), null);
  assert.ok((costOf('far', 'm', u) ?? 0) > 0);
});

test('a reply stopped half-way is still counted', async () => {
  mock.push({ text: 'x'.repeat(400) });
  for await (const ev of stream({ model: 'mock:mock-1', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }] })) {
    if (ev.type === 'text') break;
  }
  const row = get<any>('SELECT * FROM usage');
  assert.ok(row && row.output_tokens > 0 && row.input_tokens > 0);
});

const fakeClaude = (totals: number[], seen: any[] = []) => async () => ({
  query: ({ options }: any) => {
    seen.push(options);
    const total = totals.shift()!;
    return (async function* () {
      yield { type: 'system', subtype: 'init', session_id: 's1' };
      yield { type: 'result', subtype: 'success', result: 'ok', total_cost_usd: total, session_id: 's1' };
    })();
  },
});

test('Claude Code spend is counted, capped at what is left, and not double-counted on resume', async () => {
  const seen: any[] = [];
  const load = fakeClaude([3, 5], seen) as any;
  spend(10);
  assert.equal((await runClaudeCode(engineRun(), load)).costUsd, 3);
  assert.equal((await runClaudeCode(engineRun({ sessionId: 's1' }), load)).costUsd, 2);
  assert.equal(budget.monthSpend(), 15);
  assert.equal(seen[0].maxBudgetUsd, 40);
  assert.equal(seen[1].maxBudgetUsd, 37);
  updateSettings({ monthlyBudgetOn: false });
  await runClaudeCode(engineRun(), fakeClaude([1], seen) as any);
  assert.equal(seen[2].maxBudgetUsd, undefined);
});

test('Claude Code stopped before its final bill is still counted from its messages', async () => {
  const load = async () => ({
    query: () => (async function* () {
      const message = { id: 'm1', model: 'claude-opus-5-5', content: [], usage: { input_tokens: 1e6, output_tokens: 0 } };
      yield { type: 'assistant', message };
      yield { type: 'assistant', message }; // the same message arrives once per content block
      throw new Error('aborted');
    })(),
  });
  await assert.rejects(runClaudeCode(engineRun(), load as any), /aborted/);
  assert.equal(budget.monthSpend(), 4);
});

test('Codex spend is counted', async () => {
  const load = async () => ({
    Codex: class {
      startThread() {
        return { id: 't1', runStreamed: async () => ({ events: (async function* () { yield { type: 'turn.completed', usage: { input_tokens: 1e6, output_tokens: 1e5 } }; })() }) };
      }
    },
  });
  assert.equal((await runCodex(engineRun(), load as any)).costUsd, 2.25);
  assert.equal(budget.monthSpend(), 2.25);
});

test('Claude Code and Codex do not start at the limit', async () => {
  spend(50);
  const never = async () => { throw new Error('should not load'); };
  await assert.rejects(runClaudeCode(engineRun(), never as any), /limit of \$50/);
  await assert.rejects(runCodex(engineRun(), never as any), /limit of \$50/);
});

test('scheduled agents wait at the limit and catch up once when it is raised', async () => {
  const a = createAgent({ name: 'Timer', config: { model: 'mock:mock-1' } as any });
  createSchedule(a.id, '* * * * *', 'go');
  const later = new Date(Date.now() + 5 * 60_000);
  spend(50);
  assert.deepEqual(await tick(later), []);
  assert.equal(all('SELECT id FROM runs').length, 0);
  updateSettings({ monthlyBudgetUsd: 100 });
  assert.equal((await tick(later)).length, 1);
  assert.equal((await tick(later)).length, 0);
});
