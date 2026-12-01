import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-agents-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';

const { ensureDirs } = await import('../src/server/config.ts');
const { db, all } = await import('../src/server/db.ts');
const { mock } = await import('../src/server/llm/mock.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { parseCron, nextRun, matches, describeCron } = await import('../src/server/agents/cron.ts');
const { grade } = await import('../src/server/lab/graders.ts');
const store = await import('../src/server/agents/store.ts');
const { startAgentRun } = await import('../src/server/agents/runner.ts');
const { guardedPromotion } = await import('../src/server/agents/researcher.ts');
const suites = await import('../src/server/lab/suites.ts');
const { getRun } = await import('../src/server/hub.ts');
const { tick } = await import('../src/server/agents/scheduler.ts');
const { app } = await import('../src/server/index.ts');

const M = 'mock:mock-1';
before(() => {
  ensureDirs();
  db();
  updateSettings({ models: { default: M, build: M, plan: M, fast: M, research: M, verifier: M, docs: M } } as any);
});

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atlas': '1', ...headers }, body: JSON.stringify(body) });

async function waitRun(runId: string, ms = 10_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = getRun(runId);
    if (r && r.status !== 'running') return r;
    await new Promise((res) => setTimeout(res, 25));
  }
  throw new Error('run did not finish');
}

test('cron: parsing, ranges, steps, lists, names, dom/dow OR, presets', () => {
  const c = parseCron('*/15 9-17 * * 1-5');
  assert.deepEqual([...c.minute], [0, 15, 30, 45]);
  assert.deepEqual([...c.hour].length, 9);
  // Friday 2026-12-04 17:50 → next is Monday 2026-12-07 09:00
  const n = nextRun(c, new Date(2026, 11, 4, 17, 50))!;
  assert.equal(n.getDay(), 1);
  assert.equal(n.getHours(), 9);
  assert.equal(n.getMinutes(), 0);
  // Names and 7 = Sunday
  const s = parseCron('0 8 * jan,feb sun');
  assert.ok(s.dow.has(0) && s.month.has(1) && s.month.has(2));
  assert.ok(parseCron('0 0 * * 7').dow.has(0));
  // dom OR dow when both restricted: the 13th OR any Friday
  const fri13 = parseCron('0 12 13 * 5');
  assert.ok(matches(fri13, new Date(2026, 10, 13, 12, 0))); // the 13th (a Friday anyway)
  assert.ok(matches(fri13, new Date(2026, 11, 4, 12, 0))); // a Friday, not the 13th
  assert.ok(!matches(fri13, new Date(2026, 11, 3, 12, 0))); // Thursday the 3rd
  // stepped range and lists
  assert.deepEqual([...parseCron('5-20/5,59 * * * *').minute], [5, 10, 15, 20, 59]);
  assert.equal(nextRun('@daily', new Date(2026, 0, 1, 10, 0))!.getDate(), 2);
  assert.throws(() => parseCron('61 * * * *'), /out of range/);
  assert.throws(() => parseCron('* * *'), /5 fields/);
  assert.equal(describeCron('30 7 * * 1-5'), 'Weekdays at 07:30');
});

test('graders: exact, contains, regex, json_match, js (child process), llm_judge', async () => {
  const base = { id: 'c', input: 'q' };
  assert.equal((await grade({ ...base, grader: 'exact', expected: 'Paris' }, '  paris ')).score, 1);
  const ct = await grade({ ...base, grader: 'contains', graderArg: 'alpha\nbeta' }, 'Alpha only');
  assert.equal(ct.score, 0.5);
  assert.match(ct.reason, /beta/);
  assert.equal((await grade({ ...base, grader: 'regex', graderArg: '/^\\d{4}$/' }, '1889')).score, 1);
  assert.equal((await grade({ ...base, grader: 'regex', graderArg: '/^\\d{4}$/' }, 'year 1889')).score, 0);
  const jm = await grade({ ...base, grader: 'json_match', expected: '{"a":1,"b":{"c":"x"},"tags":["k"]}' }, 'Here: ```json\n{"a":1,"b":{"c":"y"},"tags":["k","z"],"extra":true}\n```');
  assert.equal(jm.score, 2 / 3);
  assert.equal((await grade({ ...base, grader: 'js', graderArg: '(output) => output.length > 3' }, 'long enough')).score, 1);
  assert.equal((await grade({ ...base, grader: 'js', graderArg: 'return output.includes("x") ? 0.25 : 0' }, 'x')).score, 0.25);
  const slow = await grade({ ...base, grader: 'js', graderArg: '() => { while (true) {} }' }, 'x');
  assert.equal(slow.score, 0);
  assert.match(slow.reason, /timed out/);
  // The grader runs in a separate process: it cannot see server memory.
  const iso = await grade({ ...base, grader: 'js', graderArg: '() => typeof globalThis.__ATLAS_SECRET__ === "undefined"' }, 'x');
  assert.equal(iso.score, 1);
  mock.reset();
  mock.push({ text: '{"score": 0.8, "reason": "Mostly right"}' });
  const j = await grade({ ...base, grader: 'llm_judge', rubric: 'Is it right?' }, 'answer', { judgeModel: M });
  assert.equal(j.score, 0.8);
  assert.equal(j.reason, 'Mostly right');
});

test('draft endpoint turns a description into an agent, eval suite and schedule', async () => {
  mock.reset();
  mock.push({
    text: JSON.stringify({
      name: 'Opinion Watcher',
      description: 'Watches NJ opinions.',
      kind: 'standard',
      system: 'You watch opinions.',
      tools: ['web', 'memory', 'bogus'],
      model: M,
      maxSteps: 12,
      budgetUsd: 1,
      memory: true,
      outputFormat: 'text',
      evalCases: [{ input: 'any new spoliation cases?', grader: 'llm_judge', rubric: 'Lists cases with dockets' }],
      schedule: { cron: '30 7 * * 1-5', input: 'daily check' },
    }),
  });
  const res = await post('/api/agents/draft', { prompt: 'Watch NJ appellate opinions on spoliation every weekday' });
  assert.equal(res.status, 200);
  const { id } = (await res.json()) as any;
  const a = store.getAgent(id);
  assert.equal(a.name, 'Opinion Watcher');
  assert.deepEqual(a.config.tools, ['web', 'memory']); // unknown group dropped
  assert.equal(a.config.maxSteps, 12);
  const sched = all('SELECT * FROM schedules WHERE agent_id = ?', id);
  assert.equal(sched.length, 1);
  assert.equal(sched[0].enabled, 0); // suggestions start disabled
  assert.ok(suites.listSuites().some((s) => s.name.startsWith('Opinion Watcher')));
  const list = (await (await app.request('/api/agents')).json()) as any[];
  assert.ok(list.some((x) => x.id === id && x.version === 1));
});

test('agent run end-to-end: tools, output, memory writes', async () => {
  const a = store.createAgent({ name: 'Mem agent', config: { model: M, tools: ['memory'], memory: true, system: 'Be brief.' } });
  mock.reset();
  mock.push({ toolCalls: [{ name: 'remember', input: { content: 'The client prefers short answers.', kind: 'lesson' } }] }, { text: 'Final answer: 42' });
  const r = await startAgentRun(a.id, { input: 'What is the answer?' });
  const done = await r.done;
  assert.equal(done.status, 'done');
  assert.equal(done.output, 'Final answer: 42');
  const mem = all('SELECT kind, content FROM agent_memory WHERE agent_id = ? ORDER BY created_at', a.id);
  assert.ok(mem.some((m) => m.kind === 'lesson' && /short answers/.test(m.content)));
  assert.ok(mem.some((m) => m.kind === 'note' && /42/.test(m.content)));
  const run = getRun(r.runId);
  assert.equal(run.output.output, 'Final answer: 42');
  // Recall is injected into the next run's system prompt.
  mock.reset();
  let sys = '';
  mock.push((req) => ((sys = req.system ?? ''), { text: 'ok' }));
  await (await startAgentRun(a.id, { input: 'short answers please' })).done;
  assert.match(sys, /prefers short answers/);
});

test('versioning: changed config bumps version, metadata edits do not, rollback restores', () => {
  const a = store.createAgent({ name: 'V', config: { model: M, system: 'one', tools: [] } });
  assert.equal(a.version, 1);
  const r1 = store.saveAgent(a.id, { name: 'V renamed' });
  assert.equal(r1.newVersion, false);
  assert.equal(r1.agent.version, 1);
  const r2 = store.saveAgent(a.id, { config: { system: 'two' }, note: 'better prompt' });
  assert.equal(r2.agent.version, 2);
  assert.equal(store.listVersions(a.id).length, 2);
  const r3 = store.rollback(a.id, 1);
  assert.equal(r3.agent.version, 3);
  assert.equal(r3.agent.config.system, 'one');
});

test('lab: suite over two targets produces a matrix with win rates', async () => {
  const agent = store.createAgent({ name: 'Echo agent', config: { model: M, tools: [], memory: false } });
  const suite = suites.createSuite('Echo suite', '', [
    { input: 'say apples', grader: 'contains', graderArg: 'apples' },
    { input: 'say pears', grader: 'contains', graderArg: 'bananas' },
  ]);
  mock.reset(); // fallback echoes the input: "Mock reply: say apples"
  const { runId, evalRunIds } = await suites.startSuiteRun(suite.id, [
    { type: 'agent', agentId: agent.id },
    { type: 'model', model: M, system: 'echo' },
  ]);
  assert.equal(evalRunIds.length, 2);
  const run = await waitRun(runId);
  assert.equal(run.status, 'done');
  const d = suites.batchDetail(runId);
  assert.equal(d.targets.length, 2);
  assert.equal(d.cases.length, 2);
  for (const t of d.targets) {
    assert.equal(t.results.length, 2);
    assert.equal(t.score, 0.5);
    assert.ok(t.results.every((r: any) => r.runId));
  }
  assert.equal(d.ties, 2);
  // The agent version gets the score.
  assert.equal(store.listVersions(agent.id)[0].score, 0.5);
  // Bulk paste parsing
  assert.equal(suites.parseBulkCases('input,expected,grader\n"a, b",x,exact\nc,y,contains').length, 2);
  assert.equal(suites.parseBulkCases('one\ntwo\tthree')[1].expected, 'three');
});

test('researcher: guarded promotion only adopts candidates that beat the incumbent', async () => {
  const a = store.createAgent({ name: 'R', kind: 'researcher', config: { model: M } });
  const inc = a.config;
  const worse = { ...inc, researcher: { ...inc.researcher!, playbook: 'WORSE' } };
  const better = { ...inc, researcher: { ...inc.researcher!, playbook: 'BETTER' } };
  const scores: Record<string, number> = { WORSE: 0.4, BETTER: 0.9 };
  const evaluate = async (cfg: any) => scores[cfg.researcher.playbook] ?? 0.6;

  const r1 = await guardedPromotion({ agentId: a.id, incumbent: inc, candidate: worse, evaluate, minGain: 0.02, cycle: 1, rationale: 'try worse' });
  assert.equal(r1.promoted, false);
  assert.equal(store.getAgent(a.id).version, 1);
  assert.equal(store.getAgent(a.id).config.researcher!.playbook, inc.researcher!.playbook);

  // A gain below minGain is also rejected.
  const tiny = { ...inc, researcher: { ...inc.researcher!, playbook: 'TINY' } };
  scores.TINY = 0.61;
  const r2 = await guardedPromotion({ agentId: a.id, incumbent: inc, candidate: tiny, evaluate, minGain: 0.02 });
  assert.equal(r2.promoted, false);

  const r3 = await guardedPromotion({ agentId: a.id, incumbent: inc, candidate: better, evaluate, minGain: 0.02, cycle: 2, rationale: 'try better' });
  assert.equal(r3.promoted, true);
  const after = store.getAgent(a.id);
  assert.equal(after.version, 2);
  assert.equal(after.config.researcher!.playbook, 'BETTER');
  assert.equal(store.listVersions(a.id)[0].score, 0.9);
  const exps = store.listExperiments(a.id);
  assert.equal(exps.length, 3);
  assert.equal(exps.filter((e: any) => e.promoted).length, 1);
});

test('researcher program runs a full cycle with mocked models', async () => {
  const a = store.createAgent({ name: 'Prog', kind: 'researcher', config: { model: M, tools: [], researcher: { cycles: 1, hypothesesPerCycle: 1, selfImprove: true } as any } });
  mock.reset();
  mock.push(
    { text: '{"hypotheses":[{"text":"Is the sky blue?","approach":"search"}]}' }, // plan
    { text: 'Found it. {"summary":"Rayleigh scattering makes the sky blue.","verdict":"supported","confidence":0.9,"sources":[{"title":"Wiki","url":"https://en.wikipedia.org/wiki/Rayleigh_scattering"}]}' }, // investigate
    { text: '{"score":0.7,"reason":"good","gaps":["no primary source"]}' }, // evaluate
    { text: '{"lessons":[{"content":"Look for a primary physics source.","tags":"sources"}],"facts":[{"content":"The sky looks blue due to Rayleigh scattering.","source":"https://en.wikipedia.org/wiki/Rayleigh_scattering"}]}' }, // reflect
    { text: '{"playbook":"1. Always find a primary source.","rationale":"gap"}' }, // improve (no suite → recorded only)
    { text: '# Report\nThe sky is blue because of Rayleigh scattering [1].\n\n## Sources\n[1] https://en.wikipedia.org/wiki/Rayleigh_scattering' }, // report
  );
  const r = await startAgentRun(a.id, { input: 'Why is the sky blue?' });
  const done = await r.done;
  assert.equal(done.status, 'done');
  assert.match(done.output, /Rayleigh/);
  const run = getRun(r.runId);
  assert.equal(run.output.bestScore, 0.7);
  const mem = all('SELECT kind FROM agent_memory WHERE agent_id = ?', a.id).map((m) => m.kind);
  assert.ok(mem.includes('lesson') && mem.includes('fact'));
  assert.equal(store.getAgent(a.id).version, 1); // no suite linked → not promoted
  assert.ok(store.listExperiments(a.id).some((e: any) => /No eval suite/.test(e.note)));
});

test('public API: 401 without key, works with key; scheduler fires once', async () => {
  const a = store.createAgent({ name: 'Public', config: { model: M, tools: [], memory: false } });
  const no = await post(`/api/public/agents/${a.id}/run`, { input: 'hi' });
  assert.equal(no.status, 401);
  const bad = await post(`/api/public/agents/${a.id}/run`, { input: 'hi' }, { authorization: 'Bearer atl_wrong' });
  assert.equal(bad.status, 401);
  const key = store.rotateKey(a.id);
  mock.reset();
  mock.push({ text: 'public hello' });
  const ok = await post(`/api/public/agents/${a.id}/run`, { input: 'hi', wait: 5 }, { authorization: `Bearer ${key}` });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as any;
  assert.equal(body.output, 'public hello');
  const poll = await app.request(`/api/public/runs/${body.runId}`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal(((await poll.json()) as any).status, 'done');
  const other = await app.request(`/api/public/runs/${body.runId}`, { headers: { authorization: 'Bearer nope' } });
  assert.equal(other.status, 404);

  // Scheduler: an overdue schedule fires exactly once per pass.
  const { createSchedule } = await import('../src/server/agents/scheduler.ts');
  const s = createSchedule(a.id, '* * * * *', 'tick input');
  const { run: dbRun } = await import('../src/server/db.ts');
  dbRun('UPDATE schedules SET last_run_at = ? WHERE id = ?', Date.now() - 3 * 3600_000, s.id);
  mock.reset();
  const fired = await tick();
  assert.deepEqual(fired, [s.id]);
  assert.deepEqual(await tick(), []);
});
