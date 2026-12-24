import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-finish-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NOUS_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[k];

const { ensureDirs } = await import('../src/server/config.ts');
const { db, get, run } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { mock, mockCalls } = await import('../src/server/llm/mock.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { cancelRun, subscribe } = await import('../src/server/hub.ts');
const { listCheckpoints, projectDir } = await import('../src/server/builder/projects.ts');
const { startTurn } = await import('../src/server/builder/agent.ts');
const { resumeFactoryJobs, timing } = await import('../src/server/factory/engine.ts');
const { alike, applyCheck, applyPhone, carryOver, countTries, decide, markChanged, readCheck, summarise, tooLittleFor } = await import('../src/server/factory/finish.ts');
type Job = import('../src/server/factory/types.ts').FactoryJob;
type Problem = import('../src/server/factory/types.ts').Problem;
type Req = import('../src/server/llm/types.ts').ChatRequest;
type Reply = import('../src/server/llm/mock.ts').MockReply;

timing.retryMs = 1;
timing.probeWaitMs = 150;

// ——— pretend AIs: "mock" built version A, "mock2" version B, and "mock3" is the usual checker ———

const brief = {
  name: 'Sprout', summary: 'Keeps track of plants.', screens: [{ name: 'Plants', purpose: 'See every plant' }], mustHaves: ['Add a plant'], sampleData: 'Three plants',
  checklist: ['Opens with sample plants', 'You can add a plant', 'You can remove a plant', 'Shows when to water', 'Remembers plants'],
};
const checks = [1, 2, 3, 4, 5].map((n) => ({ id: `c${n}`, result: 'passed', note: 'The app does this.' }));
const LOSES = 'Adding a plant with the same name overwrites the old one';
const DEAD = 'The Remove button does nothing';
const PLAIN = 'The date is hard to understand';

const last = (req: Req) => JSON.stringify(req.messages.at(-1));
const write = (content: string): Reply => ({ toolCalls: [{ name: 'write_file', input: { path: 'src/App.tsx', content } }] });
const GOOD = (who: string) => `export default function App(){ return <h1>${who}</h1>; }`;
const BROKEN = 'export default function App(){ return <h1>';
/** The problems a check was asked about: their ids, by the start of their text. */
const idOf = (r: Req, text: string) => last(r).match(new RegExp(`(p\\d+) \\[(?:serious|small)\\] ${text}`))?.[1];
/** A checker's answer. Every known problem not named in `states` is called fixed. */
const answer = (r: Req, states: Record<string, string | null> = {}, found: any[] = []): Reply => {
  const asked = [...last(r).split('<fixed_before>')[0].matchAll(/(p\d+) \[(?:serious|small)\] ([^\\]*)/g)];
  const known = asked.map(([, id, text]) => ({ id, state: text in states ? states[text] : 'fixed', note: `About ${text}.` })).filter((k) => k.state !== null);
  return { text: JSON.stringify({ known, found, checks, verdict: 'It holds up.' }) };
};

type Kind = 'brief' | 'test' | 'build' | 'racefix' | 'change' | 'fix' | 'repair' | 'check' | 'done';
let ai: Partial<Record<Kind, (r: Req) => Reply>> = {};
let price: Partial<Record<Kind, number>> = {};
const kindOf = (r: Req): Kind => {
  if (r.system!.startsWith('You turn one sentence')) return 'brief';
  if (r.system!.startsWith('You are a strict, fair tester')) return 'test';
  if (r.system!.startsWith('You are trying to break')) return 'check';
  const said = last(r);
  if (said.includes('tool_result')) return 'done';
  return said.includes('Fix the problems below') ? 'fix' : said.includes('Your last changes') ? 'repair' : said.includes('A tester from another company') ? 'racefix' : said.includes('The owner asks for this change') ? 'change' : 'build';
};
const log: { kind: Kind; who: string; said: string; system: string }[] = [];
const by = (kind: Kind) => log.filter((c) => c.kind === kind).map((c) => c.who);
mock.fallback = (req) => {
  const kind = kindOf(req);
  log.push({ kind, who: req.model.split(':')[0], said: last(req), system: req.system! });
  const reply: Reply =
    ai[kind] ? ai[kind]!(req)
    : kind === 'done' ? { text: 'Finished.' }
    : kind === 'brief' ? { text: JSON.stringify(brief) }
    : kind === 'test' ? { text: JSON.stringify({ checks, bugs: [], verdict: 'It does the job well.' }) }
    : kind === 'check' ? answer(req)
    : write(GOOD(`${kind} ${log.length} by ${req.model}`));
  return { costUsd: price[kind] ?? 0, ...reply };
};

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
const call = async (method: string, p: string, body?: any) => {
  const r = await app.request(`/api/factory${p}`, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) } as { status: number; error?: string; id: string; job: Job; jobs: any[] };
};
async function rest(id: string): Promise<Job> {
  for (let i = 0; i < 1000; i++) {
    const { job } = await call('GET', `/${id}`);
    if (job.status !== 'working') return job;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('the job never came to rest');
}
const code = (j: Job, s: 'a' | 'b' = 'a') => fs.readFileSync(path.join(projectDir(j.sides[s].projectId!), 'src/App.tsx'), 'utf8');
const saved = (id: string) => JSON.parse(get<any>('SELECT data FROM factory_jobs WHERE id = ?', id).data);
const edit = (id: string, f: (j: any) => void) => { const j = saved(id); f(j); run('UPDATE factory_jobs SET data = ? WHERE id = ?', JSON.stringify(j), id); };
const fine = (over: any = {}) => ({ blank: false, errors: [], tooWide: [], smallTargets: [], smallText: [], pressed: 3, pressErrors: [], ...over });
const spendMonth = () => run("INSERT INTO usage (ts, provider, model, cost, source) VALUES (?, 'x', 'x', 50, 'test')", Date.now());

/** A finished race with a picked winner, which still has these problems. */
async function winner(bugs: [string, boolean][] = [[LOSES, true]], side: 'a' | 'b' = 'a') {
  ai.test = () => ({ text: JSON.stringify({ checks, bugs: bugs.map(([text, serious]) => ({ text, serious })), verdict: 'Nearly there.' }) });
  const { id } = await call('POST', '', { kind: 'factory', ask: 'Track my plants' });
  assert.equal((await rest(id)).status, 'ready');
  const { job } = await call('POST', `/${id}/pick`, { side });
  assert.equal(job.status, 'picked');
  log.length = 0;
  mockCalls.length = 0;
  return { id, before: code(job, side), race: job };
}
async function finish(id: string, body: any = {}) {
  const r = await call('POST', `/${id}/finish`, body);
  assert.equal(r.status, 200, r.error);
  assert.equal(r.job.status, 'working');
  const job = await rest(id);
  assert.equal(job.status, 'picked', job.message);
  const v = job.sides[job.finish!.side];
  assert.deepEqual([job.finish!.step, v.status, job.step, job.pausedBy], [null, 'finished', null, null]);
  assert.equal(job.message, job.finish!.summary);
  return job;
}
const state = (j: Job, text: string) => j.finish!.problems.find((p) => p.text === text)?.state;
const story = (j: Job) => j.finish!.log.map((l) => l.text).join('\n');

before(() => {
  ensureDirs();
  db();
  updateSettings({ models: Object.fromEntries(['default', 'build', 'plan', 'fast', 'research', 'verifier', 'docs'].map((k) => [k, 'mock:mock-1'])) as any });
});
beforeEach(() => {
  mock.reset();
  log.length = 0;
  ai = {};
  price = {};
  run("DELETE FROM usage WHERE source = 'test'");
  run("DELETE FROM settings WHERE key = '_keyHealth'");
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// ——— whole runs ———

test('serious problems are fixed over two rounds, checked by others, and it ends clean after a second look', async () => {
  const { id, race } = await winner([[PLAIN, false], [LOSES, true]]);
  Object.assign(price, { fix: 0.05, done: 0.01, check: 0.02 });
  let n = 0;
  ai.check = (r) => {
    assert.equal(r.tools, undefined, 'the checker has no tools');
    assert.equal(r.exact, 'company');
    return ++n === 1 ? answer(r, { [LOSES]: 'still_there' }, [{ text: DEAD, serious: true }]) : answer(r);
  };
  const job = await finish(id);
  const f = job.finish!;
  assert.deepEqual([f.end, f.round, f.side], ['clean', 2, 'a']);
  assert.deepEqual([state(job, LOSES), state(job, DEAD), state(job, PLAIN)], ['fixed', 'fixed', 'fixed']);
  assert.match(f.summary, /No serious problem is known to be left.*from reading how it is made, not from using it.*3 problems were fixed/);
  // The builder fixed it, the usual checker read it twice, and a third company took the last look.
  assert.deepEqual([by('fix'), by('check')], [['mock', 'mock'], ['mock3', 'mock3', 'mock2']]);
  assert.deepEqual([f.fixerName, f.checkerName], ['Mock', 'Mock 2']);
  assert.match(story(job), /Mock 3 checked it by reading how it is made, not by using it: 1 problem is fixed, 1 is still there and 1 new one was found\./);
  assert.match(story(job), /Mock 2 took a second look/);
  // Serious first, with what the checker said and how often it was tried.
  const [first, second] = log.filter((c) => c.kind === 'fix').map((c) => c.said);
  assert.ok(first.indexOf(LOSES) < first.indexOf(PLAIN));
  assert.match(second, /Tried 1 time already.*The last check said: About Adding a plant/);
  assert.match(second, /already_fixed.*The date is hard/);
  assert.match(log.find((c) => c.kind === 'fix')!.system, /Remove nothing.*Keep reading what is saved now.*Do not add ai\.chat.*unless the app already uses it.*Never show a success message/s);
  // Its money is its own: not the race's, but counted in the version's.
  assert.ok(Math.abs(f.spentUsd - (2 * 0.06 + 3 * 0.02)) < 1e-9, String(f.spentUsd));
  assert.equal(job.spentUsd, race.spentUsd);
  assert.ok(Math.abs(job.sides.a.spentUsd - race.sides.a.spentUsd - f.spentUsd) < 1e-9);
  assert.match(await (await app.request(`/api/runs/${job.runId}/events`)).text(), /"type":"spend","spentUsd":0\.0/);
  // The report cards belong to the new version.
  const { a } = job.sides;
  assert.deepEqual([a.bugs, a.verdict, a.testerName, a.checks.every((c) => c.result === 'passed')], [[], 'It holds up.', 'Mock 2', true]);
  assert.ok(listCheckpoints(a.projectId!).some((c: any) => c.label === 'Before Finish it'));
  assert.equal((await call('GET', '')).jobs.find((j) => j.id === id).finishState, 'clean');
  assert.ok(!JSON.stringify(job).includes('changedBy'));
});

test('after two failed tries another company takes over, nobody checks their own work, and three tries make it stuck', async () => {
  const { id } = await winner([[LOSES, true], [PLAIN, false]]);
  ai.check = (r) => answer(r, { [LOSES]: 'still_there', [PLAIN]: 'still_there' });
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, job.finish!.round, state(job, LOSES), state(job, PLAIN)], ['stuck', 3, 'stuck', 'stuck']);
  assert.deepEqual(by('fix'), ['mock', 'mock', 'mock2'], 'the checker is never the one to take over');
  assert.deepEqual(by('check'), ['mock3', 'mock3', 'mock3'], 'both others made fixes, so neither may check');
  assert.match(story(job), /still there after two tries by Mock, so Mock 2 is taking over/);
  assert.match(story(job), /no second look by another AI: none was free/);
  assert.match(job.finish!.summary, /1 serious problem is still there after 3 tries/);
  assert.equal(job.sides.a.bugs.length, 2, 'the report card still lists them');

  // Keep going: a fresh run, where the stuck ones get their tries back.
  log.length = 0;
  ai.check = (r) => answer(r);
  const again = await finish(id, { limitUsd: 2 });
  assert.deepEqual([again.finish!.end, again.finish!.limitUsd, again.finish!.round, by('fix')[0]], ['clean', 2, 1, 'mock']);
  assert.deepEqual(again.finish!.problems.map((p) => [p.id, p.state, p.tries]), [['p1', 'fixed', 1], ['p2', 'fixed', 1]]);
  // And once more: what was fixed is dropped, so it starts with a check.
  log.length = 0;
  const third = await finish(id);
  assert.deepEqual([third.finish!.end, third.finish!.problems, by('fix'), third.finish!.round], ['clean', [], [], 0]);
});

test('with only two companies, the other one checks and never takes over the fixing', async () => {
  const { id } = await winner();
  ai.check = (r) => (r.model.startsWith('mock3') ? { error: { status: 401, message: 'bad key' } } : answer(r, { [LOSES]: 'still_there' }));
  const job = await finish(id);
  assert.equal(job.finish!.end, 'stuck');
  assert.deepEqual([...new Set(by('fix'))], ['mock']);
  assert.deepEqual(by('check'), ['mock3', 'mock2', 'mock2', 'mock2']);
});

test('one the checker leaves out is not fixed, and one it can’t tell about is never claimed', async () => {
  const { id } = await winner();
  let n = 0;
  ai.check = (r) => (++n === 1 ? answer(r, { [LOSES]: null }) : answer(r, { [LOSES]: 'cant_tell' }));
  const job = await finish(id);
  assert.equal(by('fix').length, 2, 'left out, so it was tried again');
  assert.match(log.filter((c) => c.kind === 'fix')[1].said, /didn’t say whether this is fixed/);
  assert.deepEqual([job.finish!.end, state(job, LOSES)], ['try_it', 'unsure']);
  assert.match(job.finish!.summary, /1 can only be settled by using the app/);
  assert.doesNotMatch(job.finish!.summary, /fixed/);
});

test('a second look that finds something serious sends it back for another round', async () => {
  const { id } = await winner();
  let looked = 0;
  ai.check = (r) => (r.model.startsWith('mock2') && !looked++ ? answer(r, {}, [{ text: DEAD, serious: true }]) : answer(r));
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, job.finish!.round, state(job, DEAD)], ['clean', 2, 'fixed']);
  assert.ok(!by('check').includes('mock'));
});

test('it starts with a check when nothing is known or nobody has checked it, and drops what was never a problem', async () => {
  const { id } = await winner([]);
  let job = await finish(id);
  assert.deepEqual([by('fix'), by('check'), job.finish!.end], [[], ['mock3', 'mock2'], 'clean']);
  assert.match(story(job), /nothing wrong was found/);

  const other = await winner();
  await call('POST', `/${other.id}/change`, { side: 'a', ask: 'Make it blue' });
  await rest(other.id);
  log.length = 0;
  job = await finish(other.id);
  assert.deepEqual([by('fix'), job.finish!.end, job.finish!.problems], [[], 'clean', []]);
  assert.match(story(job), /1 turned out not to be a problem/);
  assert.doesNotMatch(job.finish!.summary, /fixed/);
});

test('a fixer that changes nothing uses up a try, and nothing is called fixed because of it', async () => {
  const { id, before } = await winner();
  ai.fix = () => ({ text: 'All done!' });
  ai.check = (r) => answer(r, { [LOSES]: 'still_there' });
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, state(job, LOSES), code(job)], ['stuck', 'stuck', before]);
  // Somebody new says once whether the report is right. After that nobody is paid to check the same code again.
  assert.deepEqual([by('fix'), by('check')], [['mock', 'mock', 'mock3'], ['mock2']]);
  assert.match(log.find((c) => c.kind === 'check')!.said, /fixer_says>.*All done!/);
  assert.match(story(job), /Mock looked, but didn’t change anything/);
  assert.deepEqual([job.finish!.round, job.finish!.kept], [3, 0]);
});

// ——— money ———

test('it doesn’t start a round it probably can’t finish', async () => {
  const { id, before } = await winner();
  price.fix = 0.5;
  ai.check = (r) => ({ ...answer(r, { [LOSES]: 'still_there' }), costUsd: 0.1 });
  const job = await finish(id, { limitUsd: 1 });
  assert.deepEqual([job.finish!.end, job.finish!.round, by('fix').length], ['limit', 1, 1], 'the next round would cost about 0.60, and 0.40 is left');
  assert.notEqual(code(job), before, 'the finished round is kept');
  assert.match(job.finish!.summary, /stopped before going over its \$1 limit\. 1 serious one is still there/);
});

test('cut off by its limit in the middle of a fix, only that round is undone', async () => {
  updateSettings({ pricing: { 'mock:mock-1': [0, 10], 'mock2:mock-1': [0, 0], 'mock3:mock-1': [0, 0] } });
  try {
    const { id } = await winner();
    let n = 0;
    ai.fix = () => ({ ...write(GOOD(`round ${++n}`)), costUsd: n === 2 ? 0.99 : 0.005 });
    ai.check = (r) => answer(r, { [LOSES]: 'still_there' });
    const job = await finish(id, { limitUsd: 1 });
    assert.deepEqual([job.finish!.end, n, code(job), job.sides.a.opens], ['limit', 2, GOOD('round 1'), true]);
    assert.deepEqual(job.finish!.problems.map((p) => [p.state, p.tries]), [['open', 1]]);
    assert.match(story(job), /cut off, so it was undone/);
    assert.ok(job.sides.a.checks.every((c) => c.result === 'passed'), 'the results belong to the version that is back');
  } finally {
    updateSettings({ pricing: {} });
  }
});

test('cut off after a fix but before its check, the app is kept and nothing is claimed; keep going starts with the check', async () => {
  const { id } = await winner();
  let on = true;
  ai.check = (r) => { if (!on) return answer(r); cancelRun(saved(id).runId); return { error: { status: 0, message: 'aborted' } }; };
  let job = await finish(id);
  assert.deepEqual([job.finish!.end, state(job, LOSES), job.finish!.round], ['stopped', 'changed', 1]);
  assert.match(code(job), /fix \d+ by mock/);
  assert.match(job.finish!.summary, /You stopped it\. 1 serious one was worked on but not checked/);
  assert.ok(job.sides.a.checks.every((c) => c.result === 'not_checked'));
  on = false;
  log.length = 0;
  job = await finish(id);
  assert.deepEqual([job.finish!.end, by('fix'), state(job, LOSES)], ['clean', [], 'fixed']);
});

test('the monthly limit refuses a new run and ends one under way', async () => {
  const { id, before } = await winner();
  ai.fix = () => { spendMonth(); return write(GOOD('half')); };
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, code(job), state(job, LOSES)], ['month', before, 'open']);
  assert.match(job.finish!.summary, /monthly spending limit/);
  assert.equal((await call('POST', `/${id}/finish`)).status, 402);
});

// ——— things going wrong ———

test('Stop in the middle of a fix puts the app back as it was', async () => {
  const { id, before } = await winner();
  ai.fix = () => { cancelRun(saved(id).runId); return write(GOOD('half')); };
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, code(job), state(job, LOSES), job.finish!.round], ['stopped', before, 'open', 0]);
  assert.equal(job.sides.a.bugs[0].text, LOSES);
});

test('AI trouble in the middle of a fix undoes it and says why in plain words', async () => {
  const { id, before } = await winner();
  ai.done = () => ({ error: { status: 402, message: 'no credit sk-secret' } });
  let job = await finish(id);
  assert.deepEqual([job.finish!.end, code(job)], ['trouble', before]);
  assert.match(job.finish!.summary, /Your Mock account is out of credit/);
  assert.doesNotMatch(JSON.stringify(job), /sk-secret/);
  // That key still doesn't work, so on the next run another company does the fixing.
  delete ai.done;
  log.length = 0;
  job = await finish(id);
  assert.deepEqual([job.finish!.end, by('fix'), [...new Set(by('check'))]], ['clean', ['mock2'], ['mock3']]);
});

test('when nobody can check the last change it never says clean', async () => {
  const { id } = await winner();
  ai.check = () => ({ text: '{"checks":"fine"}' });
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, state(job, LOSES), job.sides.a.opens], ['trouble', 'changed', true]);
  assert.match(job.finish!.summary, /No other AI could check it/);
});

test('a round that breaks the app gets one repair, and is undone if that doesn’t help', async () => {
  const { id, before } = await winner();
  let n = 0;
  ai.fix = () => (++n < 3 ? write(BROKEN) : write(GOOD('careful')));
  // The builder's own two repairs within a round, then the one asked for here.
  ai.build = () => write(BROKEN);
  ai.repair = () => write(BROKEN);
  const seen: string[] = [];
  ai.check = (r) => { seen.push(last(r)); return answer(r); };
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, code(job), job.finish!.round], ['clean', GOOD('careful'), 3]);
  assert.deepEqual(by('repair'), ['mock', 'mock']);
  assert.match(story(job), /stopped the app from opening, so that round was undone/);
  assert.equal(job.finish!.problems[0].tries, 3, 'the undone rounds count as tries');
  assert.match(log.filter((c) => c.kind === 'fix')[1].said, /all of it was undone.*smaller, safer steps/);
  assert.ok(seen.every((s) => s.includes('careful')), 'a broken app was never sent to be checked');

  const other = await winner();
  ai.fix = () => write(BROKEN);
  const stuck = await finish(other.id);
  assert.deepEqual([stuck.finish!.end, code(stuck), stuck.sides.a.opens, state(stuck, LOSES)], ['stuck', other.before, true, 'stuck']);
  assert.ok(before);
});

test('a restart carries on from the unfinished step, and gives up after three cut-offs with the app as it was', async () => {
  const { id, before } = await winner();
  // The machine goes down with the fix half made…
  ai.fix = () => { edit(id, () => {}); snapshot = saved(id); fs.writeFileSync(path.join(projectDir(snapshot.sides.a.projectId), 'src/App.tsx'), 'half <'); cancelRun(snapshot.runId); return { text: '' }; };
  let snapshot: any;
  await finish(id);
  const cutOff = (interruptions: number) => {
    fs.writeFileSync(path.join(projectDir(snapshot.sides.a.projectId), 'src/App.tsx'), 'half <');
    edit(id, (j) => Object.assign(j, snapshot, { interruptions }));
    resumeFactoryJobs();
  };
  assert.deepEqual([snapshot.finish.step, snapshot.hidden.finish.round.made], ['fix', false]);
  cutOff(2);
  let job = await rest(id);
  assert.deepEqual([job.status, job.finish!.end, code(job), job.sides.a.opens, state(job, LOSES)], ['picked', 'trouble', before, true, 'open']);
  assert.match(job.finish!.summary, /cut off 3 times at the same step/);

  ai = {};
  log.length = 0;
  cutOff(1);
  job = await rest(id);
  assert.deepEqual([job.finish!.end, by('fix').length, job.finish!.problems[0].tries, job.interruptions], ['clean', 1, 1, 0]);

  // …or while it was being checked: the fix isn't paid for twice.
  const two = await winner();
  let kept: any;
  ai.check = (r) => { kept ??= saved(two.id); return answer(r); };
  await finish(two.id);
  assert.equal(kept.finish.step, 'check');
  edit(two.id, (j) => Object.assign(j, kept));
  log.length = 0;
  resumeFactoryJobs();
  job = await rest(two.id);
  assert.deepEqual([job.finish!.end, by('fix'), by('check')], ['clean', [], ['mock3', 'mock2']]);
});

// ——— the phone test ———

const small = (width: number) => fine({ smallTargets: [{ what: 'Add button', width, height: 20 }] });
const SMALL = /Too small to tap easily: "Add button"/;

test('with the page open, each round is tested at iPhone size, and only that settles those problems', async () => {
  const { id } = await winner([]);
  const sent: number[] = [];
  const report = (build: number) => (build === 1 ? { ...small(30), pressErrors: [{ what: 'Save', error: 'boom' }] } : build === 2 ? { ...small(40), pressErrors: [{ what: 'Save', error: 'boom' }] } : fine());
  const send = async (build: number) => { if (sent.includes(build)) return; sent.push(build); assert.equal((await call('POST', `/${id}/probe`, { side: 'a', build, report: report(build) })).status, 200); };
  await send((await call('GET', `/${id}`)).job.sides.a.build);
  const r = await call('POST', `/${id}/finish`);
  const leave = subscribe(r.job.runId!, 0, (ev: any) => { if (/phone size/.test(ev.message ?? '')) setTimeout(() => { const v = saved(id).sides.a; if (v.status === 'testing') void send(v.build); }, 5); }, () => {});
  const job = await rest(id);
  leave();
  const p = job.finish!.problems.find((x) => SMALL.test(x.text))!;
  assert.deepEqual([job.finish!.end, p.state, p.note], ['clean', 'fixed', 'The phone test no longer finds it.'], story(job));
  assert.deepEqual([sent, job.finish!.round, by('check').length], [[1, 2, 3], 2, 3]);
  assert.match(story(job), /Tested at iPhone size: 2 fixed/);
  assert.ok(job.finish!.problems.every((x) => x.state === 'fixed' && x.tries === 2));
  assert.ok(!log.filter((c) => c.kind === 'check').some((c) => /known_problems>[^<]*Too small/.test(c.said)), 'the checker is not asked to settle sizes');
});

test('a phone test after the end updates the result, for better and for worse', async () => {
  const { id } = await winner([]);
  let job = await finish(id);
  assert.equal(job.finish!.end, 'clean');
  const send = async (report: any) => (await call('POST', `/${id}/probe`, { side: 'a', build: job.sides.a.build, report })).job;
  job = await send(small(30));
  assert.equal(job.finish!.end, 'clean', 'a small one doesn’t change how it ended');
  assert.match(job.finish!.summary, /1 smaller one is left/);
  job = await send(fine({ errors: ['boom'] }));
  assert.equal(job.finish!.end, 'trouble');
  assert.match(job.finish!.summary, /The phone test has found a serious problem since the last check\. 1 serious one isn’t fixed yet/);
  assert.equal(job.message, job.finish!.summary);
  assert.equal(job.finish!.late, true);
  assert.equal((await call('GET', '')).jobs.find((j) => j.id === id).finishState, 'trouble');

  // Fixed with the page closed: nobody has measured it, so it isn't claimed until somebody does.
  timing.probeWaitMs = 5;
  try {
    job = await finish(id);
    assert.deepEqual([job.finish!.end, job.finish!.problems.map((p) => p.state)], ['try_it', ['changed']]);
    assert.match(job.finish!.summary, /1 still needs the phone test/);
    job = await send(fine());
    assert.deepEqual([job.finish!.end, job.finish!.problems.map((p) => p.state)], ['clean', ['fixed']]);
  } finally {
    timing.probeWaitMs = 150;
  }
});

test('a round that leaves the screen blank on the phone test is repaired or undone', async () => {
  const { id, before } = await winner();
  const v = (await call('GET', `/${id}`)).job.sides.a;
  await call('POST', `/${id}/probe`, { side: 'a', build: v.build, report: fine() });
  const r = await call('POST', `/${id}/finish`);
  const leave = subscribe(r.job.runId!, 0, (ev: any) => {
    if (!/phone size/.test(ev.message ?? '')) return;
    const { build } = saved(id).sides.a;
    setTimeout(() => void call('POST', `/${id}/probe`, { side: 'a', build, report: fine({ blank: code(saved(id)) !== before }) }), 5);
  }, () => {});
  const job = await rest(id);
  leave();
  assert.deepEqual([job.finish!.end, code(job), by('repair').length], ['stuck', before, 3]);
  assert.match(story(job), /left the screen blank, so that round was undone/);
  assert.deepEqual(job.finish!.problems.map((p) => p.text), [LOSES], 'the blank screen went with the round that caused it');
});

// ——— everything around it ———

test('a round that breaks the app is undone even when the Builder was open on it and changed nothing', async () => {
  const { id, before, race } = await winner();
  ai.fix = ai.repair = () => write(BROKEN);
  ai.build = () => ({ text: 'Nothing needs changing.' });
  const r = await call('POST', `/${id}/finish`);
  let turns = 0;
  const leave = subscribe(r.job.runId!, 0, () => {
    const { opens, status } = saved(id).sides.a;
    if (opens === false && status === 'testing' && !turns++) startTurn(race.sides.a.projectId!, { prompt: 'Does it look right?', mode: 'build' } as any);
  }, () => {});
  const job = await rest(id);
  leave();
  assert.ok(turns);
  assert.deepEqual([job.finish!.end, code(job), job.sides.a.opens, job.finish!.kept], ['stuck', before, true, 0], job.finish!.summary);
});

test('after a restart, a round whose phone test never arrived is still tested before it is kept', async () => {
  const { id, race } = await winner();
  const send = (build: number, over = {}) => call('POST', `/${id}/probe`, { side: 'a', build, report: fine(over) });
  await send(race.sides.a.build);
  const file = path.join(projectDir(race.sides.a.projectId!), 'src/App.tsx');
  let snapshot: any;
  let files = '';
  const first = await call('POST', `/${id}/finish`);
  const leave = subscribe(first.job.runId!, 0, (ev: any) => {
    if (snapshot || !/phone size/.test(ev.message ?? '')) return;
    [snapshot, files] = [saved(id), fs.readFileSync(file, 'utf8')];
    cancelRun(snapshot.runId);
  }, () => {});
  await rest(id);
  leave();
  assert.equal(snapshot.hidden.finish.round.made, true);

  fs.writeFileSync(file, files);
  edit(id, (j) => Object.assign(j, snapshot));
  log.length = 0;
  resumeFactoryJobs();
  let told = 0;
  const again = subscribe((await call('GET', `/${id}`)).job.runId!, 0, (ev: any) => {
    if (/phone size/.test(ev.message ?? '')) setTimeout(() => void send(saved(id).sides.a.build, { blank: !told++ }), 5);
  }, () => {});
  const job = await rest(id);
  again();
  assert.equal(log.find((c) => c.kind !== 'done')?.kind, 'repair', story(job));
  assert.equal(job.finish!.end, 'clean');
});

test('it is refused, in plain words, when it can’t run', async () => {
  const { id } = await winner();
  for (const limitUsd of [0, 0.5, 26, '5', -1]) assert.equal((await call('POST', `/${id}/finish`, { limitUsd })).status, 400, String(limitUsd));
  updateSettings({ workflows: { enabled: false } });
  assert.equal((await call('POST', `/${id}/finish`)).status, 403);
  updateSettings({ workflows: { enabled: true } });
  assert.equal((await call('POST', '/nope/finish')).status, 404);
  const { id: racing } = await call('POST', '', { kind: 'factory', ask: 'Another one' });
  assert.equal((await call('POST', `/${racing}/finish`)).status, 409);
  await rest(racing);
  assert.match((await call('POST', `/${racing}/finish`)).error!, /Pick a winner first/);

  const both = await Promise.all([call('POST', `/${id}/finish`), call('POST', `/${id}/finish`)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'two quick taps start one run');
  assert.equal((await call('POST', `/${id}/pick`, { side: 'b' })).status, 409);
  assert.equal((await call('POST', `/${id}/change`, { side: 'a', ask: 'Blue' })).status, 409);
  await rest(id);

  const { job } = await call('GET', `/${id}`);
  const file = path.join(projectDir(job.sides.a.projectId!), 'src/App.tsx');
  fs.writeFileSync(file, BROKEN);
  assert.match((await call('POST', `/${id}/finish`)).error!, /doesn’t open right now/);
  await app.request(`/api/projects/${job.sides.a.projectId}`, { method: 'DELETE', headers: H });
  assert.match((await call('POST', `/${id}/finish`)).error!, /deleted from Build/);
});

test('jobs saved before this existed can be finished, and nothing changes for them until then', async () => {
  const { id } = await winner();
  edit(id, (j) => { delete j.finish; delete j.hidden.finish; });
  resumeFactoryJobs();
  assert.equal((await call('GET', '')).jobs.find((j) => j.id === id).finishState, null);
  const { build } = (await call('GET', `/${id}`)).job.sides.a;
  assert.equal((await call('POST', `/${id}/probe`, { side: 'a', build, report: fine() })).status, 200);
  assert.equal((await finish(id)).finish!.end, 'clean');
});

test('Ask for changes still works afterwards, and makes the result out of date', async () => {
  const { id } = await winner();
  await finish(id);
  ai.change = () => write(GOOD('blue'));
  await call('POST', `/${id}/change`, { side: 'a', ask: 'Make it blue' });
  let job = await rest(id);
  assert.deepEqual([job.status, code(job)], ['picked', GOOD('blue')]);
  assert.match(job.message, /Your change is in.*What “Finish it” found is from before it/);
  assert.match(job.finish!.summary, /these results are from before it\. Nobody has checked the app since/);
  assert.equal((await call('GET', '')).jobs.find((j) => j.id === id).finishState, null);
  log.length = 0;
  job = await finish(id);
  assert.deepEqual([by('fix'), by('check')[0], job.finish!.end], [[], 'mock2', 'clean'], 'the next run starts by checking the change');
  assert.equal((await call('GET', '')).jobs.find((j) => j.id === id).finishState, 'clean');

  // Switching to the other version leaves the result with the side it belongs to.
  job = (await call('POST', `/${id}/pick`, { side: 'b' })).job;
  assert.deepEqual([job.picked, job.finish!.side], ['b', 'a']);
  assert.equal((await call('GET', '')).jobs.find((j) => j.id === id).finishState, null);
  log.length = 0;
  job = await finish(id);
  assert.deepEqual([job.finish!.side, by('fix'), by('check').includes('mock2')], ['b', ['mock2'], false]);
});

test('deleting the app during a check, or removing the job during a fix, ends it without leaving a mess', async () => {
  const { id } = await winner();
  ai.check = (r) => { void app.request(`/api/projects/${saved(id).sides.a.projectId}`, { method: 'DELETE', headers: H }); return answer(r); };
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, job.sides.a.opens], ['trouble', false]);
  assert.match(job.finish!.summary, /deleted from Build/);

  const two = await winner();
  let gone: Promise<any> | null = null;
  ai.fix = () => { gone = call('DELETE', `/${two.id}`); return write(GOOD('half')); };
  await call('POST', `/${two.id}/finish`);
  while (!gone) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await (gone as Promise<any>)).status, 200);
  assert.equal(code(two.race), two.before);
});

// ——— changes made in Build, before, during and after a run ———

const inBuild = (j: Job, content: string, s: 'a' | 'b' = 'a') => app.request(`/api/projects/${j.sides[s].projectId}/file`, { method: 'PUT', headers: H, body: JSON.stringify({ path: 'src/App.tsx', content }) });
const listed = async (id: string) => (await call('GET', '')).jobs.find((j) => j.id === id);

test('an app that stopped opening can be finished and changed again once it is repaired in Build', async () => {
  const { id, race, before } = await winner();
  let sent: any;
  ai.check = (r) => { sent ??= inBuild(race, BROKEN); return answer(r); };
  let job = await finish(id);
  assert.deepEqual([job.finish!.end, job.sides.a.opens], ['trouble', false]);
  assert.match(job.finish!.summary, /changed in Build while this was running, and it doesn’t open any more/);
  for (const [path, body] of [['finish', {}], ['change', { side: 'a', ask: 'Blue' }]] as const) assert.match((await call('POST', `/${id}/${path}`, body)).error!, /doesn’t open right now/);
  await inBuild(race, before);
  job = (await call('GET', `/${id}`)).job;
  assert.equal(job.sides.a.opens, true);
  ai = {};
  assert.equal((await finish(id)).finish!.end, 'clean');

  await inBuild(race, BROKEN);
  assert.equal((await call('GET', `/${id}`)).job.sides.a.opens, false);
  await inBuild(race, before);
  assert.equal((await call('POST', `/${id}/change`, { side: 'a', ask: 'Blue' })).status, 200);
  await rest(id);
});

test('an answer about files that changed in Build meanwhile is thrown away, and the app is read again', async () => {
  const { id, race } = await winner();
  let hit = false;
  ai.check = (r) => { if (r.model.startsWith('mock2') && !hit) { hit = true; void inBuild(race, GOOD('mine')); } return answer(r); };
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, code(job), state(job, LOSES)], ['clean', GOOD('mine'), 'fixed']);
  assert.match(story(job), /The app was changed in Build in the meantime/);
  assert.equal(story(job).match(/took a second look/g)!.length, 1, 'the answer about the old files counts for nothing');
  const reads = log.filter((c) => c.kind === 'check').map((c) => c.said.includes('mine'));
  assert.deepEqual(reads.slice(-2), [true, true], 'both last looks read what is there now');
  assert.match(log.filter((c) => c.kind === 'check').at(-2)!.said, /known_problems>[^<]*Adding a plant/, 'what was fixed has to be seen again');
});

test('a Builder turn during the last check counts as a change too', async () => {
  const { id, race } = await winner();
  let turn: any;
  ai.build = () => write(GOOD('by the Builder'));
  ai.check = (r) => { if (r.model.startsWith('mock2')) turn ??= app.request(`/api/projects/${race.sides.a.projectId}/turn`, { method: 'POST', headers: H, body: JSON.stringify({ prompt: 'Make it nicer', mode: 'build' }) }); return answer(r); };
  const job = await finish(id);
  assert.equal((await turn).status, 200);
  assert.equal(code(job), GOOD('by the Builder'));
  assert.equal(job.finish!.end, 'clean');
  assert.ok(log.filter((c) => c.kind === 'check').at(-1)!.said.includes('by the Builder'));
});

test('a Builder change that lands as a round starts survives when the round is undone', async () => {
  const { id, race } = await winner();
  ai.build = () => write(GOOD('by the Builder'));
  ai.fix = () => { cancelRun(saved(id).runId); return write(GOOD('half')); };
  // With the page open it waits for a phone test first, which leaves time to listen in.
  await call('POST', `/${id}/probe`, { side: 'b', build: race.sides.b.build, report: fine() });
  const r = await call('POST', `/${id}/finish`);
  let turned = false;
  const leave = subscribe(r.job.runId!, 0, (ev: any) => { if (/is fixing/.test(ev.message ?? '') && !turned) { turned = true; startTurn(race.sides.a.projectId!, { prompt: 'Make it nicer', mode: 'build' } as any); } }, () => {});
  const job = await rest(id);
  leave();
  assert.deepEqual([turned, job.finish!.end, code(job)], [true, 'stopped', GOOD('by the Builder')]);
  assert.ok(job.sides.a.checks.every((c) => c.result === 'not_checked'), 'nobody has checked what the Builder did');
});

test('changing the app in Build after a run, or going back to an older copy there, ends every claim about it', async () => {
  const { id, race, before } = await winner();
  let job = await finish(id);
  const build = job.sides.a.build;
  const { id: copy } = listCheckpoints(race.sides.a.projectId!).find((c: any) => c.label === 'Before Finish it') as any;
  assert.equal((await app.request(`/api/projects/${race.sides.a.projectId}/checkpoints/${copy}/restore`, { method: 'POST', headers: H })).status, 200);
  assert.equal((await listed(id)).finishState, null);
  job = (await call('GET', `/${id}`)).job;
  assert.deepEqual([code(job), job.finish!.stale, job.sides.a.build > build, job.sides.a.checks.every((c) => c.result === 'not_checked')], [before, true, true, true]);
  assert.match(job.finish!.summary, /changed in Build after this.*Nobody has checked the app since/);
  assert.equal(job.message, job.finish!.summary);
  assert.equal((await call('POST', `/${id}/probe`, { side: 'a', build, report: fine() })).status, 409);

  // The next run reads it first, and asks about what had been fixed before.
  log.length = 0;
  ai.check = (r) => answer(r, log.filter((c) => c.kind === 'fix').length ? {} : { [LOSES]: 'still_there' });
  job = await finish(id);
  assert.match(log[0].said, /known_problems>[^<]*Adding a plant/);
  assert.deepEqual([log[0].kind, by('fix').length, job.finish!.end, job.finish!.stale], ['check', 1, 'clean', undefined]);
});

test('an app edited in Build before a run is read before anything is said about it', async () => {
  const { id, race } = await winner([[PLAIN, false]]);
  await inBuild(race, GOOD('mine'));
  ai.fix = () => ({ text: 'Nothing to do.' });
  ai.check = (r) => (r.model.startsWith('mock2') ? { error: { status: 401, message: 'bad key' } } : answer(r, { [PLAIN]: 'still_there' }));
  const job = await finish(id);
  assert.equal(log[0].kind, 'check');
  assert.ok(log[0].said.includes('mine'));
  assert.equal(job.finish!.end, 'clean');
});

// ——— more ways a run could mislead, or waste money ———

test('a must-have that fails keeps it going, even when the checker forgets to list it', async () => {
  const { id } = await winner();
  const forgets = checks.map((c) => (c.id === 'c5' ? { ...c, result: 'failed', note: 'Plants are gone when it is opened again.' } : c));
  ai.check = (r) => { const a = JSON.parse((answer(r) as any).text); return { text: JSON.stringify({ ...a, checks: forgets, verdict: 'It forgets the plants.' }) }; };
  const job = await finish(id);
  const p = job.finish!.problems.filter((x) => /Remembers plants/.test(x.text));
  assert.deepEqual([job.finish!.end, p.length, p[0].state, p[0].serious, p[0].note], ['stuck', 1, 'stuck', true, 'Plants are gone when it is opened again.']);
  assert.match(log.filter((c) => c.kind === 'fix')[1].said, /Remembers plants.*Plants are gone when it is opened again/);
});

test('finishing the other version forgets nothing about the first', async () => {
  const { id } = await winner();
  ai.check = (r) => answer(r, { [LOSES]: 'cant_tell' });
  let job = await finish(id);
  assert.equal(job.finish!.end, 'try_it');
  await call('POST', `/${id}/pick`, { side: 'b' });
  ai = {};
  assert.equal((await finish(id)).finish!.side, 'b');
  job = (await call('POST', `/${id}/pick`, { side: 'a' })).job;
  assert.deepEqual([job.finish!.side, job.finish!.end, state(job, LOSES)], ['a', 'try_it', 'unsure']);
  log.length = 0;
  job = await finish(id);
  assert.match(log[0].said, /known_problems>[^<]*Adding a plant/);
  assert.deepEqual([job.finish!.end, state(job, LOSES)], ['clean', 'fixed']);
  assert.equal((await call('POST', `/${id}/pick`, { side: 'b' })).job.finish!.side, 'b');
});

test('whoever made a fix nobody has checked yet never checks it, whatever happened to the other version since', async () => {
  const { id } = await winner();
  ai.check = (r) => { if (by('fix').length === 3) { cancelRun(saved(id).runId); return { error: { status: 0, message: 'aborted' } }; } return answer(r, { [LOSES]: 'still_there' }); };
  assert.deepEqual([(await finish(id)).finish!.end, by('fix').at(-1)], ['stopped', 'mock2']);
  ai = {};
  await call('POST', `/${id}/pick`, { side: 'b' });
  await finish(id);
  await call('POST', `/${id}/pick`, { side: 'a' });
  log.length = 0;
  await finish(id);
  assert.deepEqual(by('check'), ['mock3']);
});

test('Stop while a restart is giving up ends it once, with the app as it was', async () => {
  const { id, before } = await winner();
  let snapshot: any;
  ai.fix = () => { snapshot = saved(id); cancelRun(snapshot.runId); return write(GOOD('half')); };
  await finish(id);
  fs.writeFileSync(path.join(projectDir(snapshot.sides.a.projectId), 'src/App.tsx'), GOOD('half'));
  edit(id, (j) => Object.assign(j, snapshot, { interruptions: 2 }));
  resumeFactoryJobs();
  const { job } = await call('POST', `/${id}/stop`);
  assert.deepEqual([job.status, job.finish!.end, job.sides.a.opens, code(job)], ['picked', 'trouble', true, before]);
  assert.match(job.finish!.summary, /cut off 3 times/);
});

test('removing the job while a run is starting starts nothing', async () => {
  const { id, race, before } = await winner();
  const starting = call('POST', `/${id}/finish`);
  await new Promise((r) => setImmediate(r));
  assert.equal((await call('DELETE', `/${id}`)).status, 200);
  assert.ok([200, 404].includes((await starting).status));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(code(race), before);
  assert.deepEqual(by('check'), []);
});

test('keep going remembers what a round costs and refuses a limit that can’t cover one', async () => {
  const { id } = await winner();
  price.fix = 1.2;
  ai.check = (r) => ({ ...answer(r, { [LOSES]: 'still_there' }), costUsd: 0.1 });
  const job = await finish(id, { limitUsd: 2 });
  assert.deepEqual([job.finish!.end, job.finish!.round], ['limit', 1]);
  assert.match(job.finish!.summary, /The next step could cost about \$1\.30 \(estimate\)/);
  const again = await call('POST', `/${id}/finish`, { limitUsd: 1 });
  assert.deepEqual([again.status, again.error], [400, 'The next step on this app could cost about $1.30 (estimate). Choose a limit of $2 or more.']);
  assert.equal((await call('GET', `/${id}`)).job.finish!.round, 1, 'the last result stays');
  assert.equal((await listed(id)).finishUsd, 1.3);
});

test('a round cut off at the highest limit never makes every limit too low', async () => {
  const { id } = await winner();
  ai.fix = (r) => ({ toolCalls: [{ name: 'list_files', input: {} }] });
  ai.done = () => ({ toolCalls: [{ name: 'list_files', input: {} }] });
  Object.assign(price, { fix: 5, done: 5 });
  const job = await finish(id, { limitUsd: 25 });
  assert.deepEqual([job.finish!.end, job.finish!.kept], ['limit', 0]);
  assert.equal((await call('POST', `/${id}/finish`, { limitUsd: 24 })).status, 400);
  ai = {};
  price = {};
  run('DELETE FROM usage');
  assert.equal((await finish(id, { limitUsd: 25 })).finish!.end, 'clean');
  assert.equal(saved(id).hidden.finish.costs.cut, undefined, 'a round that was seen through shows what one really costs');
});

test('saving the same files again is not a fix', async () => {
  const { id, before } = await winner();
  ai.fix = () => write(before);
  const job = await finish(id);
  assert.deepEqual([job.finish!.kept, code(job), state(job, LOSES)], [0, before, undefined]);
  assert.match(story(job), /didn’t change anything.*turned out not to be a problem/s);
  assert.doesNotMatch(job.finish!.summary, /fixed/);
});

test('an app changed in Build while a run waits to start is read again before anything is fixed', async () => {
  const { id, race } = await winner();
  // Their page was open a moment ago, so it waits for the phone test first, and that is when the app is changed.
  await call('POST', `/${id}/probe`, { side: 'b', build: race.sides.b.build, report: fine() });
  assert.equal((await call('POST', `/${id}/finish`)).status, 200);
  fs.writeFileSync(path.join(projectDir(race.sides.a.projectId!), 'src/App.tsx'), GOOD('mine'));
  const job = await rest(id);
  assert.deepEqual([log.find((c) => c.kind === 'fix' || c.kind === 'check')!.kind, by('fix'), code(job)], ['check', [], GOOD('mine')]);
});

test('no fix is paid for when nobody could check it', async () => {
  const { id, before } = await winner();
  const { noteFailure } = await import('../src/server/llm/health.ts');
  const { LlmError } = await import('../src/server/llm/index.ts');
  for (const who of ['mock2', 'mock3']) noteFailure(who, new LlmError('bad key', who, 401));
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, by('fix'), code(job)], ['trouble', [], before]);
  assert.match(job.finish!.summary, /nobody could check the fixes and none were started/);
});

test('a report the fixer says is wrong is weighed by another company, and dropped if it agrees', async () => {
  const { id } = await winner();
  ai.fix = () => ({ text: 'That report is wrong: both plants are kept.' });
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, job.finish!.problems, by('fix'), by('check')], ['clean', [], ['mock'], ['mock2']]);
  assert.match(log.find((c) => c.kind === 'check')!.said, /fixer_says>.*both plants are kept/);
  assert.match(story(job), /1 turned out not to be a problem/);
});

test('an app too long to read in full never ends clean', async () => {
  const { id } = await winner();
  ai.fix = () => write(`${GOOD('long')}\n// ${'x'.repeat(160_000)}`);
  const job = await finish(id);
  assert.deepEqual([job.finish!.end, state(job, LOSES)], ['try_it', 'unsure']);
  assert.ok(log.find((c) => c.kind === 'check')!.said.includes('<h1>long</h1>'), 'as much as fits is sent');
  assert.match(job.finish!.summary, /Part of the app was too long to be read/);
});

test('the race keeps its own checker, and the page knows when neither AI is at work', async () => {
  const one = await winner();
  const two = await winner();
  assert.equal(two.race.sides.a.raceTester, 'Mock 3');
  const idle: any[] = [];
  let first = true;
  ai.check = (r) => { if (first) idle.push(saved(two.id).finish.idle); first = false; return answer(r); };
  await call('POST', `/${one.id}/finish`);
  const job = await finish(two.id);
  await rest(one.id);
  assert.deepEqual([idle, job.finish!.idle], [['waiting'], null]);
  assert.deepEqual([job.sides.a.testerName, job.sides.a.raceTester], ['Mock 2', 'Mock 3']);
});

// ——— the rules on their own ———

const p = (o: Partial<Problem> = {}): Problem => ({ id: 'p1', text: LOSES, from: 'review', serious: true, state: 'open', tries: 0, note: '', ...o });
const said = (state: 'fixed' | 'still' | 'unsure', bugs: any[] = []) => ({ known: new Map([['p1', { state, note: 'n' }]]), bugs });
const none = { known: new Map(), bugs: [] };
const after1 = (q: Problem, c: any, worked = ['p1'], second = false) => applyCheck([q], c, worked, second).problems[0]?.state;

test('what a check makes of each problem', () => {
  const changedOne = p({ state: 'changed', tries: 1 });
  assert.deepEqual([after1(changedOne, said('fixed')), after1(changedOne, said('still')), after1(changedOne, said('unsure')), after1(changedOne, none)], ['fixed', 'open', 'unsure', 'open']);
  assert.equal(after1(p({ state: 'changed', tries: 3 }), said('still')), 'stuck');
  // Never worked on: can't tell leaves it open, and "fixed" only means it wasn't a problem.
  assert.equal(after1(p(), said('unsure'), []), 'open');
  assert.deepEqual(applyCheck([p()], said('fixed'), []), { problems: [], dropped: 1 });
  // Fixed earlier: silence is fine, but it can come back, also under slightly other words.
  const was = p({ state: 'fixed', tries: 1 });
  assert.deepEqual([after1(was, none), after1(was, said('unsure')), after1(was, said('still'))], ['fixed', 'fixed', 'open']);
  const back = applyCheck([was], { known: new Map([['p1', { state: 'fixed', note: '' }]]), bugs: [{ text: 'Adding a plant with the same name still overwrites the old one', from: 'review', serious: true }] }, ['p1']).problems;
  assert.deepEqual([back.length, back[0].state], [1, 'open'], 'calling it fixed and listing it again is not fixed');
  // A second opinion on the same code can't clear what the first check still saw.
  assert.deepEqual([after1(p({ state: 'stuck', tries: 3 }), said('fixed'), ['p1'], true), after1(p({ state: 'unsure', tries: 1 }), said('fixed'), ['p1'], true)], ['stuck', 'fixed']);
  // Sizes are none of its business.
  assert.equal(after1(p({ from: 'phone', state: 'changed', tries: 1 }), said('fixed')), 'changed');
  const twice = applyCheck([], { known: new Map(), bugs: [DEAD, 'The Remove button still does nothing', 'The Share button does nothing'].map((text) => ({ text, from: 'review' as const, serious: true })) }, []).problems;
  assert.deepEqual(twice.map((x) => [x.id, x.text]), [['p1', DEAD], ['p2', 'The Share button does nothing']]);
  assert.equal(alike('It crashes', 'It crashes when you delete the last plant'), false);
});

test('a checker’s answer is checked by code, not taken on trust', () => {
  const asked = [p(), p({ id: 'p2' }), p({ id: 'p3' })];
  const b = { ...brief, checklist: brief.checklist.map((text, i) => ({ id: `c${i + 1}`, text })) };
  const r = readCheck({ checks, verdict: 'ok', found: [{ text: 'x y z' }, { text: DEAD, serious: true }, null], known: [{ id: 'p1', state: 'FIXED!' }, { id: 'p2', state: 'fixed' }, { id: 'p2', state: 'still_there' }, { id: 'p3', state: 'constructor' }, { id: 'p9', state: 'fixed' }, null] }, b, asked);
  assert.deepEqual([...r.known.entries()].map(([k, v]) => [k, v.state]), [['p2', 'still']]);
  assert.deepEqual(r.bugs.map((x) => x.serious), [true, true], 'not saying how serious it is doesn’t make it small');
  assert.throws(() => readCheck({ checks, verdict: 'ok', found: [] }, b, asked), /known problems/);
  assert.throws(() => readCheck({ checks: [], verdict: 'ok', known: [], found: [] }, b, asked), /settled nothing/);
});

test('a sloppy answer can’t hide a problem or claim a fix', () => {
  const b = { ...brief, checklist: brief.checklist.map((text, i) => ({ id: `c${i + 1}`, text })) };
  const known = [{ id: 'p1', state: 'fixed', note: 'It keeps both now.' }];
  const read = (o: any) => readCheck({ checks, verdict: 'ok', known, found: [], ...o }, b, [p()]);
  for (const found of [undefined, 'Delete wipes every plant', [{ serious: true }]]) assert.throws(() => read({ found }), /found anything|without saying what/, JSON.stringify(found));
  assert.deepEqual(read({ found: ['Delete wipes every plant', { text: PLAIN, serious: 'true' }, { text: DEAD, serious: false }] }).bugs.map((x) => x.serious), [true, true, false]);
  assert.equal(read({ known: [{ id: 'p1', state: 'fixed' }] }).known.size, 0, 'fixed needs a reason');
  const again = read({ found: [{ text: 'Same-named plants replace one another', serious: true, same_as: 'p1' }] });
  assert.deepEqual([again.bugs, again.known.get('p1')!.state], [[], 'still']);
  // A failed item that is on the list already isn't listed twice, but it does count as serious.
  const failed = (problem: string) => checks.map((c) => (c.id === 'c3' ? { ...c, result: 'failed', problem } : c));
  assert.deepEqual(read({ checks: failed(DEAD), found: [{ text: DEAD, serious: false }] }).bugs.map((x) => [x.text, x.serious]), [[DEAD, true]]);
  assert.deepEqual(read({ checks: failed('p1'), known: [{ id: 'p1', state: 'still_there', note: 'n' }] }).bugs, []);
  assert.deepEqual(read({ checks: failed(LOSES), known: [{ id: 'p1', state: 'still_there', note: 'n' }] }).bugs, [], 'named by its words instead of its id');
  assert.equal(read({ checks: failed('p1') }).bugs.length, 1, 'p1 is called fixed, so something else is wrong');
});

test('a button is only called fixed when the phone test pressed it', () => {
  const press = (what: string, o: Partial<Problem> = {}) => p({ from: 'phone', text: `Pressing "${what}" goes wrong: a is undefined`, state: 'changed', tries: 1, ...o });
  const both = [press('Add button'), press('Delete button', { id: 'p2' })];
  const states = (r: any, list = both) => applyPhone(list, fine(r), ['p1', 'p2']).map((x) => x.state);
  assert.deepEqual(states({ pressed: 10, presses: ['Add button'] }), ['fixed', 'unsure']);
  assert.deepEqual(states({ pressed: 10 }), ['unsure', 'unsure'], 'an older report doesn’t say which');
  assert.deepEqual(states({ pressed: 1, presses: ['Add button'], pressErrors: [{ what: 'Add button', error: 'The screen went blank.' }] }), ['open', 'unsure']);
  assert.deepEqual(states({ pressed: 2, presses: ['Add button', 'Delete button'] }), ['fixed', 'fixed']);
  const still = applyPhone([both[0]], fine({ presses: ['Add button'], pressErrors: [{ what: 'Add button', error: 'b is undefined' }] }), ['p1']);
  assert.deepEqual(still.map((x) => [x.state, x.tries, /b is undefined/.test(x.text)]), [['open', 1, true]], 'failing in another way is not fixed');
});

test('what a phone test makes of each problem', () => {
  const add = p({ from: 'phone', serious: false, text: 'Too small to tap easily: "Add button" is 30 by 20 px, and needs 44 by 44.', state: 'changed', tries: 1 });
  const grown = applyPhone([add], small(40), ['p1']);
  assert.deepEqual([grown.length, grown[0].state, /40 by 20/.test(grown[0].text)], [1, 'open', true]);
  assert.equal(applyPhone([add], fine(), ['p1'])[0].state, 'fixed');
  assert.deepEqual(applyPhone([{ ...add, state: 'open', tries: 0 }], fine(), []), []);
  assert.deepEqual(applyPhone([add], fine({ blank: true }), ['p1']).map((x) => x.state), ['changed', 'open'], 'a blank screen says nothing about its buttons');
  assert.equal(applyPhone([p()], fine(), [])[0].state, 'open');
  assert.equal(markChanged([{ ...add, state: 'fixed' }], [])[0].state, 'changed', 'a new build needs its own test');
});

test('when it ends, what it can afford, and what carries over', () => {
  assert.deepEqual(['open', 'stuck', 'unsure', 'changed', 'fixed'].map((s) => decide([p({ state: s as any })], 1)), ['fix', 'stuck', 'try_it', 'try_it', 'clean']);
  assert.equal(decide([p()], 8), 'rounds');
  assert.equal(decide([p({ serious: false })], 1), 'clean');
  const none = { fix: [], check: [] };
  assert.deepEqual([tooLittleFor('round', none, 1), tooLittleFor('round', none, 0.5), tooLittleFor('round', none, 5, 0.1), tooLittleFor('check', none, 0.5)], [null, 'limit', 'month', null]);
  assert.deepEqual([tooLittleFor('round', { fix: [2, 1], check: [0.5] }, 2.4), tooLittleFor('round', { fix: [0.01], check: [0.01] }, 0.03)], ['limit', null]);
  assert.deepEqual(countTries([p({ tries: 2 }), p({ id: 'p2' })], ['p1']).map((x) => [x.tries, x.state]), [[3, 'stuck'], [0, 'open']]);
  const next = carryOver([p({ state: 'stuck', tries: 3 }), p({ id: 'p2', text: PLAIN, state: 'fixed' }), p({ id: 'p4', text: 'x', state: 'unsure', tries: 1 })], [{ text: LOSES, from: 'review', serious: true }, { text: DEAD, from: 'review', serious: true }]);
  assert.deepEqual(next.map((x) => [x.id, x.state, x.tries]), [['p1', 'open', 0], ['p4', 'unsure', 1], ['p5', 'open', 0]]);
  assert.match(summarise({ problems: [p({ state: 'fixed' }), p({ state: 'changed' })], limitUsd: 5 }, 'limit', { why: '', unread: false }), /\$5 limit\. 1 problem was fixed and 1 serious one was worked on but not checked\./);
});
