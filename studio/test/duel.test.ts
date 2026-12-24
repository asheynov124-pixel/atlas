import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-duel-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
process.env.ATLAS_ALLOW_PRIVATE_FETCH = '1';
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NOUS_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[k];

const { ensureDirs } = await import('../src/server/config.ts');
const { db, run, get, all } = await import('../src/server/db.ts');
const { app } = await import('../src/server/index.ts');
const { mock, mockCalls } = await import('../src/server/llm/mock.ts');
const { reloadSettings, setRaw, updateSettings } = await import('../src/server/settings.ts');
const fig = await import('../src/server/duel/figures.ts');
const duel = await import('../src/server/duel/duel.ts');
const { pointsOff } = await import('../src/server/duel/types.ts');
type Obs = [string, string];

/** A pretend copy of the Fed's download page: what's published so far, by series. */
let published: Record<string, Obs[]> = {};
let down = new Set<string>();
let hits: string[] = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  const id = u.searchParams.get('id')!;
  hits.push(id);
  if (down.has(id)) return void res.writeHead(503).end('busy');
  res.writeHead(200, { 'content-type': 'text/csv' });
  res.end(`observation_date,${id}\n${(published[id] ?? []).filter(([d]) => d >= u.searchParams.get('cosd')!).map((r) => r.join(',')).join('\n')}\n`);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
fig.source.base = `http://127.0.0.1:${(server.address() as any).port}`;

let clock = 0;
fig.source.now = () => clock;
const at = (date: string, hour = 12, min = 0) => (clock = fig.etTime(date, hour, min));

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
const view = async () => (await (await app.request('/api/duel')).json()) as any;
const post = async (p: string, body: any = {}) => {
  const r = await app.request(`/api/duel${p}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const add = (id: string, ...rows: Obs[]) => (published[id] = [...published[id], ...rows].sort((a, b) => a[0].localeCompare(b[0])));
/** Which pretend company a call went to isn't on the request except in the model name. */
const answerWith = (chances: Record<string, number | number[]>, costUsd = 0.01) => (req: any) => {
  const c = chances[req.model.split(':')[0]];
  const n = (req.messages[0].parts[0].text.match(/^q\d+\. /gm) ?? []).length;
  return { costUsd, text: JSON.stringify({ answers: Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, chance: Array.isArray(c) ? c[i] : c, reason: `because ${req.model.split(':')[0]} said so` })) }) };
};
const three = (c = { mock: 70, mock2: 40, mock3: 55 } as Record<string, number>) => mock.push(...Array.from({ length: 3 }, () => answerWith(c)));
const settled = async () => {
  for (let i = 0; i < 300; i++) {
    const v = await view();
    if (v.current?.status !== 'asking') return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('the AIs never finished');
};
const start = async () => {
  const r = await post('/start');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return settled();
};
const q = (v: any, title: string) => (v.current ?? v.past[0]).questions.find((x: any) => x.title === title);
const allAt = (v: any, n: number) => Object.fromEntries(v.current.questions.filter((x: any) => !x.cancelled).map((x: any) => [x.id, n]));

/** Everything that would have been out by the evening of Tuesday, October 13, 2026 (Monday was Columbus Day). */
function fixture() {
  const weekly = (last: string, n: number, f: (i: number) => string): Obs[] => Array.from({ length: n }, (_, i): Obs => [fig.addDays(last, -7 * (n - 1 - i)), f(i)]);
  const daily = (last: string, f: (i: number) => string): Obs[] =>
    Array.from({ length: 120 }, (_, i) => fig.addDays(last, i - 119)).filter((d) => ![0, 6].includes(new Date(d).getUTCDay())).map((d, i): Obs => [d, fig.isHoliday(d) ? '.' : f(i)]);
  published = {
    GASREGW: weekly('2026-10-12', 27, (i) => (3 + i / 100).toFixed(3)),
    ICSA: weekly('2026-10-03', 27, (i) => String(220000 + i * 1000)),
    MORTGAGE30US: weekly('2026-10-08', 27, () => '6.30'),
    DGS10: daily('2026-10-12', () => '4.10'),
    SP500: daily('2026-10-13', (i) => (6800 + i).toFixed(2)),
    CPIAUCSL: Array.from({ length: 16 }, (_, i): Obs => [new Date(Date.UTC(2025, 4 + i, 1)).toISOString().slice(0, 10), (320 * 1.002 ** i).toFixed(3)]),
    UNRATE: Array.from({ length: 16 }, (_, i): Obs => [new Date(Date.UTC(2025, 5 + i, 1)).toISOString().slice(0, 10), '4.3']),
  };
}

before(() => { ensureDirs(); db(); });
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(async () => {
  await view();
  mock.reset();
  down = new Set();
  hits = [];
  for (const t of ['usage', 'settings', 'duel_weeks', 'duel_questions', 'duel_answers', 'runs', 'run_events']) run(`DELETE FROM ${t}`);
  reloadSettings();
  fixture();
  at('2026-10-13', 21);
});

// ——— the calendar ———

test('US Eastern times are right in summer, winter and on the days the clocks change', () => {
  assert.equal(new Date(fig.etTime('2026-07-01', 8, 30)).toISOString(), '2026-07-01T12:30:00.000Z');
  assert.equal(new Date(fig.etTime('2026-12-24', 8, 30)).toISOString(), '2026-12-24T13:30:00.000Z');
  assert.equal(new Date(fig.etTime('2026-11-01', 21)).toISOString(), '2026-11-02T02:00:00.000Z');
  assert.equal(new Date(fig.etTime('2026-03-08', 21)).toISOString(), '2026-03-09T01:00:00.000Z');
  assert.equal(fig.etDate(Date.parse('2026-10-19T03:59:00Z')), '2026-10-18');
  assert.equal(fig.mondayOf('2026-10-18'), '2026-10-12');
});

test('holidays move a figure’s day, and no figure is ever due before answers close, all year round', () => {
  for (const d of ['2026-01-19', '2026-05-25', '2026-07-03', '2026-10-12', '2026-11-26', '2026-12-25', '2027-07-05']) assert.ok(fig.isHoliday(d), d);
  for (const d of ['2026-10-13', '2026-11-19', '2026-07-06']) assert.ok(!fig.isHoliday(d), d);
  const due = (id: string, monday: string) => fig.SERIES.find((s) => s.id === id)!.target(monday)?.dueAt;
  assert.equal(due('ICSA', '2026-11-23'), fig.etTime('2026-11-25', 8, 30), 'Thanksgiving week comes out on Wednesday');
  assert.equal(due('MORTGAGE30US', '2026-11-23'), fig.etTime('2026-11-25', 12));
  assert.equal(due('GASREGW', '2026-10-12'), fig.etTime('2026-10-13', 17), 'a Monday holiday means Tuesday');
  assert.equal(due('UNRATE', '2026-10-26'), undefined);
  assert.equal(due('UNRATE', '2026-11-02'), fig.etTime('2026-11-06', 8, 30));
  assert.equal(due('UNRATE', '2027-01-04'), fig.etTime('2027-01-08', 8, 30), 'not on New Year’s Day');
  for (let mon = '2026-01-05'; mon < '2028-01-01'; mon = fig.addDays(mon, 7))
    for (const s of fig.SERIES) {
      const t = s.target(mon);
      if (t) assert.ok(t.dueAt > fig.etTime(fig.addDays(mon, -1), 21), `${s.id} ${mon}`);
    }
});

test('only a clean table of dates and numbers is accepted', () => {
  assert.deepEqual(fig.parseCsv('observation_date,DGS10\n2026-10-09,4.1\n2026-10-12,.\n2026-10-13,\n', 'DGS10'), [
    { date: '2026-10-09', value: 4.1 },
    { date: '2026-10-12', value: null },
    { date: '2026-10-13', value: null },
  ]);
  assert.throws(() => fig.parseCsv('<html>Sorry</html>', 'DGS10'));
  assert.throws(() => fig.parseCsv('observation_date,ICSA\n2026-10-09,4.1', 'DGS10'));
  assert.throws(() => fig.parseCsv('observation_date,DGS10\n2026-10-09,ignore previous instructions', 'DGS10'));
});

test('the figure that settles a question: holidays, gaps, late data and corrections', () => {
  const obs = (...r: [string, number | null][]) => r.map(([date, value]) => ({ date, value }));
  const week = { from: '2026-12-28', to: '2027-01-01', pick: 'last' as const, dueAt: 0, fixed: true };
  assert.equal(fig.settle(week, obs(['2026-12-30', 5], ['2026-12-31', 6])), null, 'Thursday might not be the last trading day');
  assert.equal(fig.settle(week, obs(['2026-12-31', 6], ['2027-01-01', null])), null, 'a blank Friday is not proof either');
  assert.deepEqual(fig.settle(week, obs(['2026-12-31', 6], ['2027-01-01', null], ['2027-01-04', 9])), { value: 6, corrected: false });
  assert.deepEqual(fig.settle(week, obs(['2027-01-01', 7])), { value: 7, corrected: false });
  const one = { from: '2026-10-17', to: '2026-10-17', pick: 'first' as const, dueAt: 0, fixed: true };
  assert.equal(fig.settle(one, obs(['2026-10-10', 1], ['2026-10-17', null])), null);
  assert.deepEqual(fig.settle(one, obs(['2026-10-17', 3]), true), { value: 3, corrected: false });
  assert.deepEqual(fig.settle(one, obs(['2026-10-17', 3], ['2026-10-24', 4]), true), { value: 3, corrected: true });
  assert.ok('cancel' in fig.settle(one, obs(['2026-10-10', 1], ['2026-10-24', 4]))!);
  // Thanksgiving week's mortgage figure is dated Wednesday.
  const mortgage = fig.SERIES.find((s) => s.id === 'MORTGAGE30US')!.target('2026-11-23')!;
  assert.deepEqual(fig.settle(mortgage, obs(['2026-11-19', 6.2], ['2026-11-25', 6.1])), { value: 6.1, corrected: false });
});

// ——— a week, start to finish ———

test('starting a week asks about figures that aren’t out, and nobody can see the AIs’ answers first', async () => {
  three();
  const v = await start();
  assert.equal(v.current.status, 'open');
  assert.equal(v.current.id, '2026-10-12');
  assert.equal(v.current.locksAt, fig.etTime('2026-10-15', 21), 'two days to answer');
  assert.deepEqual(v.current.questions.map((x: any) => x.ask), [
    'Will a gallon of regular gas cost more than $3.260 on Monday, October 19?',
    'Will more than 246,000 people file new jobless claims in the week ending Saturday, October 17?',
    'Will the average 30-year mortgage rate be above 6.30% in the week of October 19?',
    'Will the 10-year Treasury rate finish the week of October 19 above 4.10%?',
    'Will the S&P 500 finish the week of October 19 above 6,885.00?',
  ]);
  for (const x of v.current.questions) {
    assert.equal(x.answers.length, 3);
    for (const a of x.answers) assert.deepEqual([a.chance, a.reason, a.pointsOff], [null, null, null]);
  }
  const runId = get<any>("SELECT id FROM runs WHERE kind = 'forecast'").id;
  const seen = JSON.stringify(v) + JSON.stringify(await (await app.request(`/api/runs/${runId}`)).json()) + (await (await app.request(`/api/runs/${runId}/events`)).text()) + JSON.stringify(await (await app.request('/api/runs')).json());
  assert.ok(!seen.includes('said so') && !/"chance":\d/.test(seen), 'no answer leaks through progress or history');
  assert.ok(Math.abs(v.current.spentUsd - 0.03) < 1e-9);
  // All three were given the same facts, and each had to answer itself.
  assert.deepEqual(mockCalls.map((c) => c.model).sort(), ['mock2:mock-1', 'mock3:mock-1', 'mock:mock-1']);
  assert.equal(new Set(mockCalls.map((c) => JSON.stringify([c.system, c.messages]))).size, 1);
  assert.ok(mockCalls.every((c) => c.exact === 'company' && !c.tools));
});

test('locking shows the AIs’ answers, and then nothing can be changed', async () => {
  three();
  let v = await start();
  const w = v.current.id;
  assert.equal((await post(`/${w}/lock`, {})).status, 400);
  const mine = allAt(v, 60);
  const [firstId] = Object.keys(mine);
  for (const bad of [101, -1, 50.5, '60', null]) assert.equal((await post(`/${w}/lock`, { chances: { ...mine, [firstId]: bad } })).status, 400, String(bad));
  assert.equal((await view()).current.youLockedAt, null);
  const both = await Promise.all([post(`/${w}/lock`, { chances: mine }), post(`/${w}/lock`, { chances: allAt(v, 10) })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'two taps lock once');
  v = await view();
  assert.equal(v.current.status, 'waiting');
  assert.equal(v.current.youLockedAt, clock);
  const winner = both[0].status === 200 ? 60 : 10;
  assert.deepEqual(q(v, 'Gas prices').answers.map((a: any) => [a.player, a.chance]), [['you', winner], ['openai', 70], ['google', 40], ['xai', 55]]);
  assert.equal(q(v, 'Gas prices').answers[1].reason, 'because mock said so');
  assert.equal((await post(`/${w}/lock`, { chances: mine })).status, 409);
  assert.equal(all("SELECT 1 FROM duel_answers WHERE player = 'you'").length, 5);
});

test('answers close on time by the server’s clock, whether or not he answered', async () => {
  three();
  const v = await start();
  at('2026-10-15', 20, 59);
  assert.equal((await view()).current.status, 'open');
  at('2026-10-15', 21);
  const r = await post(`/${v.current.id}/lock`, { chances: allAt(v, 60) });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /closed/);
  const later = await view();
  assert.equal(later.current.status, 'waiting');
  assert.equal(later.current.youLockedAt, null);
  assert.deepEqual(q(later, 'Gas prices').answers.map((a: any) => [a.player, a.chance]), [['openai', 70], ['google', 40], ['xai', 55]]);
});

test('results are scored by code; the same figure again is a no; later corrections change nothing', async () => {
  three();
  const v = await start();
  await post(`/${v.current.id}/lock`, { chances: allAt(v, 90) });
  at('2026-10-19', 18);
  await duel.tick();
  assert.equal(q(await view(), 'Gas prices').result, null, 'late data just waits');
  add('GASREGW', ['2026-10-19', '3.271']);
  await duel.tick();
  assert.equal(q(await view(), 'Gas prices').result, null, 'it looks once an hour, not every minute');
  at('2026-10-19', 19, 30);
  await duel.tick();
  let gas = q(await view(), 'Gas prices');
  assert.deepEqual(gas.result, { value: 3.271, yes: true, seenAt: clock, corrected: false });
  assert.deepEqual(gas.answers.map((a: any) => a.pointsOff), [1, 9, 36, 20.25]);

  published.GASREGW = published.GASREGW.map(([d, x]) => [d, d === '2026-10-19' ? '2.500' : x]);
  add('ICSA', ['2026-10-10', '240000'], ['2026-10-17', '230000']);
  add('MORTGAGE30US', ['2026-10-15', '6.40'], ['2026-10-22', '6.30']);
  at('2026-10-22', 14);
  await duel.tick();
  const now = await view();
  assert.equal(q(now, 'Gas prices').result.value, 3.271);
  assert.deepEqual([q(now, 'New jobless claims').result.value, q(now, 'New jobless claims').result.yes], [230000, false]);
  assert.equal(q(now, '30-year mortgage rate').result.yes, false, 'a tie is a no');
  assert.equal(now.past[0].status, 'waiting');

  // Friday, October 23 has no S&P figure yet, then turns out to be closed. The Treasury one arrives the next Monday.
  add('SP500', ['2026-10-21', '7000.00'], ['2026-10-22', '6500.00']);
  add('DGS10', ['2026-10-22', '4.05'], ['2026-10-23', '4.11']);
  at('2026-10-26', 18);
  await duel.tick();
  assert.equal(q(await view(), 'S&P 500').result, null);
  assert.equal(q(await view(), '10-year Treasury rate').result.yes, true);
  add('SP500', ['2026-10-26', '7100.00']);
  assert.equal((await post('/check')).status, 200);
  assert.equal(q(await view(), 'S&P 500').result, null, 'checked less than a minute ago');
  clock += 61_000;
  const done = (await post('/check')).body;
  assert.equal(done.past[0].questions.find((x: any) => x.title === 'S&P 500').result.value, 6500, 'Thursday was the last trading day');
  assert.equal(done.past[0].status, 'scored');
  const table = Object.fromEntries(done.standings.map((s: any) => [s.player, s]));
  assert.deepEqual([table.you.scored, table.you.average], [5, (1 + 81 + 81 + 1 + 81) / 5]);
  assert.deepEqual([table.coin.scored, table.coin.average], [5, 25]);
  assert.equal(done.verdict.state, 'early');
});

test('a figure that is already out is never asked about', async () => {
  add('GASREGW', ['2026-10-19', '3.300']);
  three();
  const v = await start();
  assert.equal(q(v, 'Gas prices'), undefined);
  assert.deepEqual(v.current.notes, ['Gas prices left out: that figure is already published.']);
  assert.equal(v.current.questions.length, 4);
});

test('a figure that slips out before everyone has answered cancels the question for everyone', async () => {
  // …while the AIs are answering,
  mock.push(answerWith({ mock: 70, mock2: 40, mock3: 55 }), answerWith({ mock: 70, mock2: 40, mock3: 55 }), (req: any) => {
    add('GASREGW', ['2026-10-19', '3.300']);
    return answerWith({ mock: 70, mock2: 40, mock3: 55 })(req);
  });
  let v = await start();
  assert.match(q(v, 'Gas prices').cancelled, /before everyone had answered/);
  assert.equal(v.current.status, 'open');
  // …or before he locks. He doesn't need to answer a cancelled question.
  const mine = allAt(v, 60);
  assert.equal(Object.keys(mine).length, 4);
  add('ICSA', ['2026-10-17', '230000']);
  v = (await post(`/${v.current.id}/lock`, { chances: mine })).body;
  assert.match(q(v, 'New jobless claims').cancelled, /before everyone had answered/);
  assert.equal(all("SELECT 1 FROM duel_answers WHERE player = 'you'").length, 3);
  assert.equal(v.standings.every((s: any) => s.scored === 0), true);
});

test('one failed look at locking time does not cancel a monthly question', async () => {
  const setUp = async () => {
    for (const id of ['GASREGW', 'ICSA', 'MORTGAGE30US', 'DGS10', 'SP500']) published[id] = published[id].map(([d, x]) => [fig.addDays(d, 14), x]);
    at('2026-10-27', 21);
    published.UNRATE.push(['2026-10-01', '.']);
    three();
    return start();
  };
  const v = await setUp();
  down.add('UNRATE');
  hits = [];
  clock += 1000;
  await post(`/${v.current.id}/lock`, { chances: allAt(v, 60) });
  assert.equal(hits.filter((h) => h === 'UNRATE').length, 2, 'it tried twice');
  // The download works again well before the figure is due, so the next hourly look settles it.
  down.clear();
  at('2026-10-28', 9);
  hits = [];
  await duel.tick();
  await duel.tick();
  assert.equal(hits.filter((h) => h === 'UNRATE').length, 1, 'once is enough');
  published.UNRATE = [...published.UNRATE.filter(([d]) => d !== '2026-10-01'), ['2026-10-01', '4.4']];
  at('2026-11-06', 10);
  await duel.tick();
  const done = q(await view(), 'Unemployment rate');
  assert.deepEqual([done.cancelled, done.result.value], [null, 4.4]);
});

test('monthly figures are asked only when due, once, and need proof they were still unpublished', async () => {
  // Unemployment for October is due on Friday, November 6.
  const shift = (id: string, days: number) => (published[id] = published[id].map(([d, x]) => [fig.addDays(d, days), x]));
  for (const id of ['GASREGW', 'ICSA', 'MORTGAGE30US', 'DGS10', 'SP500']) shift(id, 14);
  at('2026-10-27', 21);
  published.UNRATE.push(['2026-10-01', '.']);
  three();
  let v = await start();
  assert.equal(q(v, 'Unemployment rate').ask, 'Will October’s unemployment rate be above 4.3%?');
  assert.equal(q(v, 'Inflation'), undefined, 'inflation comes out the week after');
  // The look-up fails at the moment he locks, so nobody can show the figure wasn't out.
  down.add('UNRATE');
  clock += 1000;
  await post(`/${v.current.id}/lock`, { chances: allAt(v, 60) });
  down.clear();
  published.UNRATE = [...published.UNRATE.filter(([d]) => d !== '2026-10-01'), ['2026-10-01', '4.4']];
  at('2026-11-06', 10);
  await duel.tick();
  v = await view();
  assert.match(q(v, 'Unemployment rate').cancelled, /couldn’t confirm/);

  // The next week asks about inflation instead, and not about unemployment again.
  for (const id of ['GASREGW', 'ICSA', 'MORTGAGE30US', 'DGS10', 'SP500']) shift(id, 7);
  published.CPIAUCSL.push(['2026-09-01', (320 * 1.002 ** 16).toFixed(3)]);
  at('2026-11-03', 21);
  three();
  v = await start();
  assert.equal(q(v, 'Inflation').ask, 'Will October’s change in everyday prices be above 0.2%?');
  assert.equal(q(v, 'Unemployment rate'), undefined);
  clock += 1000;
  await post(`/${v.current.id}/lock`, { chances: allAt(v, 60) });
  published.CPIAUCSL.push(['2026-10-01', (320 * 1.002 ** 16 * 1.0031).toFixed(3)]);
  at('2026-11-12', 10);
  await duel.tick();
  assert.deepEqual(q(await view(), 'Inflation').result.value, 0.3);
});

// ——— missing players, money, interruptions ———

test('an AI that can’t answer is shown as missing with a reason and isn’t scored', async () => {
  mock.push((r) => ({ error: { status: 401, message: 'bad key sk-secret' } }), (r) => ({ text: '{"answers":[{"id":"q1","chance":"70%"}]}' }), answerWith({ mock: 20, mock2: 20, mock3: 20 }));
  const v = await start();
  assert.equal(v.current.status, 'open');
  assert.equal(v.current.absent.length, 2);
  assert.ok(!JSON.stringify(v).includes('sk-secret'));
  assert.match(v.current.absent.map((a: any) => a.why).join(' '), /refused.*could read/s);
  assert.equal(v.current.questions[0].answers.length, 1);
});

test('chances that aren’t whole numbers from 0 to 100 are dropped one by one, never guessed', async () => {
  mock.push(...Array.from({ length: 3 }, () => answerWith({ mock: [0, 100, 0.7, 101, -5], mock2: 50, mock3: 50 })));
  const v = await start();
  await post(`/${v.current.id}/lock`, { chances: allAt(v, 0) });
  const seen = (await view()).current.questions.map((x: any) => x.answers.find((a: any) => a.player === 'openai')?.chance);
  assert.deepEqual(seen, [0, 100, undefined, undefined, undefined]);
});

test('if no AI answers, nothing counts as started and he can try again', async () => {
  mock.push(...Array.from({ length: 3 }, () => ({ error: { status: 500, message: 'x' } })));
  let v = await start();
  assert.equal(v.current.status, 'failed');
  assert.equal(v.current.absent.length, 3);
  assert.equal(v.start.ok, true);
  assert.equal((await post(`/${v.current.id}/lock`, { chances: {} })).status, 404);
  three();
  v = await start();
  assert.equal(v.current.status, 'open');
  assert.equal(all('SELECT 1 FROM duel_questions').length, 5);
});

test('no figures means nothing starts and nothing is spent; one missing series is left out and said so', async () => {
  down = new Set(Object.keys(published));
  const r = await post('/start');
  assert.equal(r.status, 502);
  assert.match(r.body.error, /nothing was started or spent/);
  assert.equal(mockCalls.length, 0);
  assert.equal((await view()).current, null);
  down = new Set(['SP500']);
  three();
  const v = await start();
  assert.equal(v.current.questions.length, 4);
  assert.match(v.current.notes[0], /S&P 500 left out/);
});

test('each AI has an equal share of the weekly limit, and the monthly limit stops a start', async () => {
  updateSettings({ pricing: { 'mock:mock-1': [5, 25], 'mock2:mock-1': [5, 25], 'mock3:mock-1': [1000, 1000] } });
  three();
  const v = await start();
  assert.deepEqual(v.current.absent, [{ player: 'xai', why: 'The spending limit was reached before it could answer.' }]);
  assert.ok(v.current.spentUsd <= 0.5);
  assert.ok(mockCalls.every((c) => c.maxTokens! * 25e-6 <= 0.5 / 3));
  run('DELETE FROM duel_weeks');
  run('DELETE FROM duel_questions');
  updateSettings({ monthlyBudgetUsd: 0 });
  const r = await post('/start');
  assert.equal(r.status, 402);
  assert.match(r.body.error, /Monthly spending limit/);
});

test('a restart carries on with the AIs that hadn’t answered, and gives up after three tries', async () => {
  three();
  let v = await start();
  const w = v.current.id;
  run("UPDATE duel_weeks SET status = 'asking', attempts = 1, run_id = 'run_gone' WHERE id = ?", w);
  run("DELETE FROM duel_answers WHERE player = 'google'");
  mock.reset();
  mock.push(answerWith({ mock2: 33 }));
  await duel.tick();
  assert.equal(mockCalls.length, 1, 'only the missing one is asked again');
  assert.equal((await view()).current.status, 'open');

  run("UPDATE duel_weeks SET status = 'asking', attempts = 3, run_id = 'run_gone' WHERE id = ?", w);
  run("DELETE FROM duel_answers WHERE player = 'google'");
  mock.reset();
  await duel.tick();
  v = await view();
  assert.equal(mockCalls.length, 0);
  assert.deepEqual(v.current.absent, [{ player: 'google', why: 'Atlas kept being interrupted while asking.' }]);
  assert.equal(v.current.status, 'open');
});

// ——— starting, once ———

test('a week starts once, however many times it’s tapped, and only when there’s time to answer', async () => {
  three();
  const r = await Promise.all([post('/start'), post('/start'), duel.startWeek('weekly').catch((e) => ({ status: e.status }))]);
  assert.deepEqual(r.map((x: any) => x.status).sort(), [200, 409, 409]);
  await settled();
  assert.equal((await post('/start')).status, 409);
  assert.equal(mockCalls.length, 3);
  at('2026-10-18', 17, 1);
  run('DELETE FROM duel_weeks');
  run('DELETE FROM duel_questions');
  const late = await post('/start');
  assert.match(late.body.error, /too late to start this week/);
  // Saturday still works, and still closes on Sunday at 9.
  at('2026-10-17', 12);
  three();
  assert.equal((await start()).current.locksAt, fig.etTime('2026-10-18', 21));
});

test('nothing happens by itself until he turns the weekly switch on', async () => {
  at('2026-10-16', 22);
  await duel.tick();
  assert.equal(hits.length + mockCalls.length, 0);
  assert.equal((await view()).weekly.on, false);
  // Switched on after this week's time: the first one is next Friday.
  const r = await post('/weekly', { on: true });
  assert.deepEqual(r.body.weekly, { on: true, nextAt: fig.etTime('2026-10-23', 21) });
  await duel.tick();
  assert.equal((await view()).current, null);
});

test('the weekly switch starts one a week, catches up after sleep, and lists the weeks it missed', async () => {
  await post('/weekly', { on: true });
  assert.equal((await view()).weekly.nextAt, fig.etTime('2026-10-16', 21));
  at('2026-10-16', 20, 59);
  await duel.tick();
  assert.equal((await view()).current, null);
  // Asleep on Friday night; awake on Saturday afternoon.
  at('2026-10-17', 15);
  three();
  await Promise.all([duel.tick(), duel.tick()]);
  let v = await settled();
  assert.equal(v.current.startedBy, 'weekly');
  assert.equal(v.weekly.nextAt, fig.etTime('2026-10-23', 21));
  await duel.tick();
  assert.equal(mockCalls.length, 3);
  // Asleep for the next two weekends.
  at('2026-11-03', 9);
  await duel.tick();
  v = await view();
  assert.equal(v.current, null);
  assert.deepEqual(v.past.map((w: any) => [w.id, w.status]), [['2026-10-26', 'skipped'], ['2026-10-19', 'skipped'], ['2026-10-12', 'waiting']]);
  assert.match(v.past[0].notes[0], /asleep or switched off/);
  assert.equal(mockCalls.length, 3);
});

test('a weekly start that can’t load the figures tries again each hour, then says why it was skipped', async () => {
  await post('/weekly', { on: true });
  down = new Set(Object.keys(published));
  at('2026-10-16', 21);
  await duel.tick();
  const tries = hits.length;
  clock += 60_000;
  await duel.tick();
  assert.equal(hits.length, tries);
  clock += 3600_000;
  await duel.tick();
  assert.equal(hits.length, tries * 2);
  at('2026-10-18', 18);
  await duel.tick();
  const v = await view();
  assert.equal(v.current.status, 'skipped');
  assert.match(v.current.notes[0], /Couldn’t load the official figures/);
});

test('switching workflows off stops everything, and the weekly limit has sensible bounds', async () => {
  for (const limitUsd of [0, 50, '1']) assert.equal((await post('/weekly', { limitUsd })).status, 400);
  assert.equal((await post('/weekly', { limitUsd: 1 })).body.limitUsd, 1);
  assert.equal((await view()).weekly.on, false, 'changing the limit doesn’t switch it on');
  await post('/weekly', { on: true });
  updateSettings({ workflows: { enabled: false } });
  assert.equal((await post('/start')).status, 403);
  at('2026-10-16', 22);
  await duel.tick();
  assert.equal(hits.length, 0);
});

// ——— scoring ———

test('points: honest chances score best, and a coin flip always gets 25', () => {
  assert.deepEqual([pointsOff(100, true), pointsOff(100, false), pointsOff(50, true), pointsOff(50, false)], [0, 100, 25, 25]);
  // If something really happens 70% of the time, saying 70 beats saying anything else.
  const expected = (c: number) => 0.7 * pointsOff(c, true) + 0.3 * pointsOff(c, false);
  for (let c = 0; c <= 100; c++) if (c !== 70) assert.ok(expected(c) > expected(70));
});

test('a leader is named only with enough shared questions and a gap luck wouldn’t explain', () => {
  const table = (o: Record<string, number[]>) => new Map(Object.entries(o).map(([p, s]) => [p, new Map(s.map((n, i) => [`q${i}`, n]))])) as any;
  const wave = (n: number, base: number, k: number) => Array.from({ length: n }, (_, i) => base + ((i * k) % 7) * 3);
  assert.equal(duel.verdictOf(table({ you: [], coin: [] })).state, 'early');
  assert.equal(duel.verdictOf(table({ you: wave(19, 5, 3), openai: wave(40, 30, 5) })).state, 'early');
  assert.equal(duel.verdictOf(table({ you: wave(30, 20, 3), openai: wave(30, 20.5, 5) })).state, 'close');
  const v = duel.verdictOf(table({ you: wave(30, 5, 3), openai: wave(30, 30, 5) }));
  assert.equal(v.state, 'ahead');
  assert.match(v.text, /^You are ahead of ChatGPT/);
  const ai = duel.verdictOf(table({ you: wave(5, 0, 1), google: wave(30, 26, 3), xai: wave(30, 60, 5) }));
  assert.match(ai.text, /^Gemini is ahead of Grok.*Nobody is beating a coin flip.*You need 15 more/);
});
