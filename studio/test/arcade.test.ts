import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ATLAS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-arcade-'));
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NOUS_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[k];

const { ensureDirs } = await import('../src/server/config.ts');
const { db, all, run } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { mock } = await import('../src/server/llm/mock.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { createProjectFromFiles, projectDir } = await import('../src/server/builder/projects.ts');
const { printOf } = await import('../src/server/factory/review.ts');
const { addTest } = await import('../src/server/tester/store.ts');
const { timing } = await import('../src/server/factory/engine.ts');
const { catchUp, chips, judge, placeBet, raceBet, record, settle } = await import('../src/server/arcade/chips.ts');
const { gradeRace } = await import('../src/server/arcade/cards.ts');
const { ideaAt, KINDS, practiceLines, REELS, SAMPLE, spin } = await import('../src/web/components/arcade/ideas.ts');
const { callOf, chipsText, headline, placeOf, thoughtOf, whyText } = await import('../src/web/components/arcade/track.ts');
const { readMachine } = await import('../src/web/components/arcade/state.ts');
timing.retryMs = 1;
timing.probeWaitMs = 50;

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
const call = async (method: string, p: string, body?: any): Promise<any> => {
  const r = await app.request(`/api${p}`, { method, headers: H, body: body && JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const checks = (...r: string[]) => r.map((result, i) => ({ id: `c${i}`, text: `Check ${i}`, result, note: '' }));
const side = (s: string, over: any = {}) => ({ side: s, builderName: s === 'a' ? 'Claude' : 'Gemini', testerName: 'Grok', status: 'finished', opens: true, bugs: [], checks: checks('passed', 'passed', 'passed', 'passed'), projectId: null, ...over });
const job = (a: any = {}, b: any = {}, over: any = {}): any => ({ id: 'j1', kind: 'factory', status: 'ready', done: ['study', 'brief', 'build:a', 'build:b', 'test:a', 'test:b', 'fix:a', 'fix:b', 'ready'], brief: { name: 'Sprout', checklist: ['1', '2', '3', '4'] }, sides: { a: side('a', a), b: side('b', b) }, finish: null, picked: null, ...over });
const worse = { checks: checks('passed', 'failed', 'passed', 'passed') };

before(() => {
  ensureDirs();
  db();
  updateSettings({ models: Object.fromEntries(['default', 'build', 'plan', 'fast', 'research', 'verifier', 'docs'].map((k) => [k, 'mock:mock-1'])) as any });
});
beforeEach(() => {
  run('DELETE FROM arcade_chips');
  run('DELETE FROM arcade_races');
  run('DELETE FROM projects');
});

test('the version that passes more checks wins, then the one with fewer serious problems', () => {
  assert.equal(judge(job({}, worse)).winner, 'a');
  assert.equal(judge(job(worse, {})).winner, 'b');
  const serious = { bugs: [{ text: 'It forgets', serious: true }] };
  assert.equal(judge(job(serious, {})).winner, 'b');
  assert.equal(judge(job({ bugs: [{ text: 'A typo', serious: false }] }, {})).winner, 'tie', 'small things don’t decide it');
  assert.equal(judge(job({ status: 'failed' }, worse)).winner, 'b', 'a version that didn’t work out can’t win');
  assert.equal(judge(job({ status: 'failed' }, { status: 'failed' })).winner, 'none');
  assert.equal(judge(job({ status: 'failed' }, { checks: checks('not_checked') })).winner, 'none', 'the last one standing still has to be checked');
  assert.equal(judge(job({ checks: checks('not_checked', 'not_checked') }, {})).winner, 'none', 'an unchecked version isn’t a losing one');
});

test('a bet is taken once and paid once, and later fixes never change who won', () => {
  assert.equal(chips(), 100);
  placeBet('j1', 'a', 25);
  assert.equal(chips(), 75);
  assert.deepEqual(raceBet('j1'), { side: 'a', chips: 25, paid: null, result: null });
  settle('j1', judge(job({}, worse)));
  assert.equal(chips(), 125);
  settle('j1', judge(job(worse, {})));
  catchUp([job(worse, {})]);
  assert.equal(chips(), 125);
  assert.equal(raceBet('j1').result!.winner, 'a');
  assert.deepEqual(record(), { Claude: { won: 1, ran: 1 }, Gemini: { won: 0, ran: 1 } });
});

test('a dead heat, a race nobody can judge and a removed race give the chips back', () => {
  placeBet('tie', 'a', 25);
  settle('tie', judge(job()));
  placeBet('unchecked', 'b', 10);
  settle('unchecked', judge(job({ checks: [] }, {})));
  placeBet('removed', 'b', 5);
  catchUp([]);
  assert.equal(chips(), 100);
  assert.equal(raceBet('removed').result!.winner, 'none');
  assert.deepEqual(Object.values(record()).map((r) => r.ran), [1, 1], 'only the race that could be judged counts');
});

test('a race still going keeps its bet, and one that was finished off later isn’t judged on the fixed app', () => {
  placeBet('j1', 'a', 10);
  catchUp([job({}, worse, { done: ['brief'], status: 'working' })]);
  assert.equal(raceBet('j1').paid, null);
  catchUp([job({}, worse, { finish: { side: 'a', problems: [] } })]);
  assert.equal(raceBet('j1').result!.winner, 'none');
  assert.equal(chips(), 100);
});

test('nobody runs out: with too few for a bet, the house tops them up', () => {
  for (let i = 0; i < 4; i++) {
    placeBet(`l${i}`, 'b', 25);
    settle(`l${i}`, judge(job({}, worse)));
  }
  assert.equal(chips(), 20);
  assert.equal(chips(), 20, 'once, not every time it is asked');
});

test('practice pays double or nothing, uses no AI, and refuses bets that make no sense', async () => {
  const calls = all('SELECT id FROM runs').length;
  let have = 100;
  for (let i = 0; i < 12; i++) {
    const r = await call('POST', '/arcade/practice', { side: 'a', chips: 5 });
    assert.equal(r.paid, r.winner === 'a' ? 10 : 0);
    have += r.paid - 5;
  }
  assert.equal(chips(), have);
  assert.equal(all('SELECT id FROM runs').length, calls);
  for (const bad of [{ side: 'c', chips: 5 }, { side: 'a', chips: -5 }, { side: 'a', chips: 7 }, { side: 'a', chips: '5' }, {}]) assert.equal((await call('POST', '/arcade/practice', bad)).status, 400);
  assert.equal(chips(), have);
});

test('metals come from the race’s checks', () => {
  const grade = (a: any, over = {}) => gradeRace(job(a, {}, over), 'a')?.metal;
  assert.equal(grade({}), 'gold');
  assert.equal(grade(worse), 'silver');
  assert.equal(grade({ checks: checks('passed', 'failed', 'failed', 'passed') }), 'bronze');
  assert.equal(grade({ bugs: [{ text: 'It forgets', serious: true }] }), 'bronze', 'never gold with something serious wrong');
  assert.equal(grade({ bugs: [{ text: 'It forgets', serious: true }] }, { finish: { side: 'a', problems: [{ serious: true, state: 'fixed' }] } }), 'gold', 'Finish it can turn it gold');
  assert.equal(grade({ checks: checks('not_checked') }), undefined);
  assert.equal(grade({ opens: false }), undefined);
});

test('a built app gets a plain card, the free test earns its metal and chips once, and a change takes the metal back', async () => {
  const p = createProjectFromFiles('Penny Jar', { 'src/App.tsx': 'export default () => null' });
  const cardsNow = async () => (await call('GET', '/arcade')).cards;
  assert.deepEqual(await cardsNow(), [], 'an app nobody has built or tested yet isn’t a trophy');
  const report = (problems: any[]) => ({ steps: [{ n: 1, did: 'Opened it', ok: true, shot: true }], problems, pressed: 4, filled: 0, left: [], summary: '' });
  const tested = (id: string, problems: any[], at: number) => addTest({ id, projectId: p.id, status: 'done', message: '', runId: null, report: report(problems), print: printOf(p.id), createdAt: at, endedAt: at } as any);
  tested('t1', [{ text: 'A button does nothing', serious: true }], 1);
  assert.equal((await cardsNow())[0].metal, 'bronze');
  assert.equal(chips(), 105);
  tested('t2', [], 2);
  const [card] = await cardsNow();
  assert.deepEqual([card.metal, card.line, card.next, card.picture], ['gold', '4 buttons tried, no problems', '', '/api/tests/t2/shots/1']);
  await cardsNow();
  assert.equal(chips(), 130, 'each metal pays once');
  fs.writeFileSync(path.join(projectDir(p.id), 'src/App.tsx'), 'export default () => <p>New</p>');
  assert.equal((await cardsNow())[0].metal, 'plain', 'the test was of the app as it was before');
  tested('t3', [], 3);
  await cardsNow();
  assert.equal(chips(), 130);
});

test('a real race from the Arcade is an App factory race with a bet on it, settled when it finishes', async () => {
  const brief = { name: 'Sprout', summary: 'Plants.', screens: [{ name: 'Plants', purpose: 'See them' }], mustHaves: ['Add'], sampleData: 'Three', checklist: ['Opens', 'Adds', 'Removes', 'Shows', 'Remembers'] };
  let tests = 0;
  mock.fallback = (req) => {
    const s = req.system!;
    if (s.startsWith('You turn one sentence')) return { text: JSON.stringify(brief) };
    if (s.startsWith('You are a strict, fair tester')) {
      const lose = JSON.stringify(req.messages).includes('calm and simple') ? false : tests++ < 1;
      return { text: JSON.stringify({ checks: [1, 2, 3, 4, 5].map((n) => ({ id: `c${n}`, result: lose && n === 1 ? 'failed' : 'passed', note: 'Yes.' })), bugs: [], verdict: 'Fine.' }) };
    }
    return JSON.stringify(req.messages.at(-1)).includes('tool_result') ? { text: 'Finished.' } : { toolCalls: [{ name: 'write_file', input: { path: 'src/App.tsx', content: 'export default function App(){ return <h1>Hi</h1>; }' } }] };
  };
  assert.equal((await call('POST', '/arcade/race', { ask: 'Track my plants', side: 'a', chips: 11 })).status, 400);
  assert.equal((await call('GET', '/factory')).jobs.length, 0, 'a bad bet never starts a race that costs money');
  assert.equal((await call('POST', '/arcade/race', { ask: '  ', side: 'a', chips: 10 })).status, 400);
  assert.equal(chips(), 100, 'a race that didn’t start takes no chips');

  const { id } = await call('POST', '/arcade/race', { ask: 'Track my plants', side: 'a', chips: 10, limitUsd: 3 });
  assert.equal(chips(), 90);
  let j: any;
  for (let i = 0; i < 800; i++) {
    j = (await call('GET', `/factory/${id}`)).job;
    if (j.status !== 'working') break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(j.status, 'ready');
  assert.equal(j.limitUsd, 3);
  const bet = await call('GET', `/arcade/race/${id}`);
  assert.deepEqual(bet.result, judge(j));
  assert.deepEqual((await call('GET', '/arcade')).racers, [j.sides.a.builderName, j.sides.b.builderName], 'the garage names the AIs that really race');
  assert.equal(chips(), 90 + bet.paid);
  assert.equal((await call('GET', '/arcade')).cards.length, 0, 'no card until they keep one');
  await call('POST', `/factory/${id}/pick`, { side: 'b' });
  const { cards } = await call('GET', '/arcade');
  assert.deepEqual(cards.map((c: any) => [c.projectId, c.jobId, c.name]), [[j.sides.b.projectId, id, 'Sprout']], 'the kept one, and not the other');
  assert.notEqual(cards[0].metal, 'plain');

  const file = path.join(projectDir(j.sides.b.projectId), 'src/App.tsx');
  const was = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, was.replace('Hi', 'Changed'));
  assert.equal((await call('GET', '/arcade')).cards[0].metal, 'plain', 'changed in Build since it was checked');
  fs.writeFileSync(file, was);

  run('DELETE FROM arcade_races');
  assert.deepEqual((await call('GET', `/arcade/race/${id}`)).result, bet.result, 'an older race has its result as soon as it is opened');
});

test('the garage and the price name the same AIs a race would take, in the same order', async () => {
  for (const [k, name] of [['ANTHROPIC_API_KEY', 'Claude'], ['GEMINI_API_KEY', 'Gemini'], ['OPENAI_API_KEY', 'ChatGPT']]) {
    process.env[k] = 'pretend';
    const { racers } = await call('GET', '/arcade');
    if (name === 'Gemini') assert.deepEqual(racers, ['Gemini', 'Claude']);
    if (name === 'ChatGPT') assert.deepEqual(racers, ['ChatGPT', 'Gemini']);
  }
  const e = await call('GET', '/estimate?what=race');
  assert.ok(e.high > 0);
  for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY']) delete process.env[k];
});

test('the reels only move when they aren’t held, and always land somewhere new', () => {
  for (const r of [0, 0.5, 0.999]) {
    const to = spin([0, 5, 11], [false, true, false], () => r);
    assert.notEqual(to[0], 0);
    assert.equal(to[1], 5);
    assert.notEqual(to[2], 11);
    assert.ok(to.every((n, i) => REELS[i][n]));
  }
  assert.equal(ideaAt([0, 0, 0]).text, 'A meal planner for night owls that talks like a pirate');
  for (const k of KINDS) for (const c of [0, 1] as const) assert.equal(SAMPLE[k] && practiceLines(k, c).length, 5);
  assert.deepEqual(readMachine('nonsense').at, [0, 1, 2]);
  assert.deepEqual(readMachine('{"at":[99,3,-1],"idea":{"text":"x","kind":"nope"}}'), { at: [0, 3, 2], held: [false, false, false], idea: null });
});

test('cars only ever move forward, and what is said about them is what is known', () => {
  const did = (n: number) => Array.from({ length: n }, () => ({ kind: 'did', busy: false })) as any[];
  const at = (done: string[], n = 0, status = 'building') => placeOf(job({ status }, { status }, { done, status: 'working', doing: ['build:a', 'build:b'] }), 'a', did(n));
  const trip = [at([]), at(['brief']), at(['brief'], 3), at(['brief'], 200), at(['brief', 'build:a']), at(['brief', 'build:a', 'test:a']), at(['brief', 'build:a', 'test:a', 'fix:a']), at(['brief', 'build:a', 'test:a', 'fix:a', 'ready'])];
  assert.deepEqual(trip, [...trip].sort((a, b) => a - b));
  assert.equal(trip.at(-1), 1);
  const going = job({}, {}, { status: 'working', done: ['brief'] });
  assert.equal(callOf(going, { a: 0.3, b: 0.3 }), 'Neck and neck!');
  assert.equal(callOf(going, { a: 0.3, b: 0.6 }), 'Gemini is well in front');
  assert.equal(callOf({ ...going, status: 'paused' }, { a: 0.3, b: 0.6 }), 'The race has stopped');
  const busy = job({ status: 'building' }, {}, { status: 'working', done: ['brief'], doing: ['build:a'] });
  const said = thoughtOf(busy, 'a', [{ kind: 'thought', text: `First.\n\n${'word '.repeat(40)}end` }] as any);
  assert.ok(said.startsWith('…') && said.endsWith('end') && said.length <= 62);
  const r = judge(job({}, worse));
  assert.equal(headline(r), 'Claude wins!');
  assert.equal(whyText(r), 'It passed 4 of 4 checks. Gemini passed 3.');
  assert.equal(chipsText({ side: 'b', chips: 10, paid: 0, result: r }), 'Not your car this time. The apps are still yours.');
  assert.equal(chipsText({ side: null, chips: 0, paid: 0, result: r }), '');
});
