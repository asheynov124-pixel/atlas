import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, answerOf, bigUsd, cantCarryOn, closeOn, follow, isFollowed, lookAgainOn, newScore, oddsOf, oddsWords, pricesOf, scorecardOf, tradingDays, type AnswerInput, type Bar } from '../src/server/trade/maths.ts';
import type { Claim, Exit, Flag, Odds, Point, RivalCase, Source } from '../src/server/trade/types.ts';

/** Closing prices on weekdays in a row, ending on this day. Without a second list, no dividends. */
function days(closes: number[], end = '2026-12-18', adj = closes): Bar[] {
  const dates: string[] = [];
  for (let d = end; dates.length < closes.length; d = addDays(d, -1)) if (new Date(d).getUTCDay() % 6) dates.unshift(d);
  return closes.map((close, i) => ({ date: dates[i], close, adj: adj[i] }));
}
const exit = (over: Partial<Exit> = {}): Exit => ({ date: '2026-12-22', stop: null, target: null, ...over });
const NOW = { date: '2026-12-18', close: 100 };

// ——— what could be lost ———

test('trading days are weekdays less the usual holidays, and never none', () => {
  assert.equal(tradingDays('2026-12-18', '2026-12-22'), 2, 'over a weekend');
  assert.equal(tradingDays('2026-12-18', '2026-12-20'), 1);
  assert.equal(tradingDays('2026-01-02', '2027-01-02'), 251);
});

test('odds worked out by hand: every whole two-day stretch', () => {
  const o = oddsOf(days([100, 110, 90, 99, 120, 100, 80, 100]), null, NOW, exit())!;
  // -10, -10, +33.33, +1.01, -33.33, 0. The last two days have no two days after them.
  assert.equal(o.days, 2);
  assert.equal(o.starts, 6);
  assert.equal(o.from, '2026-12-09');
  assert.equal(o.to, '2026-12-16');
  assert.deepEqual(o.results, { bad: -33.33, very_bad: -33.33, worst: -33.33 });
  assert.equal(o.worstStart, '2026-12-15');
  assert.equal(o.middle, -5);
  assert.equal(o.losingPct, 50);
  assert.equal(o.market, null);
  assert.equal(o.stop, null);
  assert.equal(o.bands.reduce((n, b) => n + b.count, 0), 6);
  assert.match(o.thin!, /under two years/);
});

test('a stop and a target end a start at the first closing price that reaches them, below the stop when it jumps', () => {
  const bars = days([100, 110, 90, 99, 120, 100, 80, 100]);
  // Stop at 95: -10, -18.18, +33.33, +1.01, -16.67, -20.
  let o = oddsOf(bars, null, NOW, exit({ stop: 95 }))!;
  assert.deepEqual(o.stop, { hitPct: 66.67, worst: -20 });
  assert.equal(o.results.worst, -20);
  assert.equal(o.losingPct, 66.67);
  // And a target at 120: the fourth is sold a day early at +21.21.
  o = oddsOf(bars, null, NOW, exit({ stop: 95, target: 120 }))!;
  assert.equal(o.middle, -13.33);
  assert.equal(o.bands.at(-1)!.count + o.bands.at(-2)!.count, 2);
  assert.deepEqual(oddsOf(days([100, 90, 100, 90]), null, NOW, exit({ date: '2026-12-21', stop: 90 }))!.stop, { hitPct: 66.67, worst: -10 }, 'reaching it exactly counts');
  assert.deepEqual(oddsOf(days([100, 101, 102]), null, NOW, exit({ stop: 80 }))!.stop, { hitPct: 0, worst: -20 }, 'never sold: its own level');
});

test('losses and gains each have bands of their own size', () => {
  // Down 9%, 6%, 3% or up tenfold, over and over.
  const closes = Array.from({ length: 200 }, (_, i) => [0.91, 0.94, 0.97, 10][i % 4]).reduce((list, g) => [...list, list.at(-1)! * g], [1]);
  const { bands } = oddsOf(days(closes), null, NOW, exit({ date: '2026-12-21' }))!;
  assert.deepEqual(bands.filter((b) => b.to !== null && b.to <= 0).map((b) => [b.from, b.to, b.count]), [[null, -5, 100], [-5, 0, 50]]);
});

test('"one in ten did worse": a hundred known results', () => {
  // Every whole percentage from -50 to 49, out of order.
  const gains = Array.from({ length: 100 }, (_, i) => ((i * 37) % 100) - 50);
  const closes = gains.reduce((list, g) => [...list, list.at(-1)! * (1 + g / 100)], [1e6]);
  const o = oddsOf(days(closes), null, NOW, exit({ date: '2026-12-21' }))!;
  assert.equal(o.starts, 100);
  assert.deepEqual(o.results, { bad: -40, very_bad: -48, worst: -50 });
  assert.equal(gains.filter((g) => g < -40).length, 10);
  assert.equal(o.middle, -0.5);
  assert.equal(o.losingPct, 50);
  assert.ok(o.bands.some((b) => b.from === 0), 'zero is always an edge');
  assert.equal(o.bands[0].from, null);
  assert.equal(o.bands.at(-1)!.to, null);
  for (const [i, b] of o.bands.entries()) {
    if (i) assert.equal(b.from, o.bands[i - 1].to);
    assert.equal(b.count, gains.filter((g) => (b.from === null || g >= b.from - 1e-6) && (b.to === null || g < b.to - 1e-6)).length);
  }
});

test('starts whose last day hasn’t come are left out, even when a stop already ended them', () => {
  // A crash in the last days: counting only the stopped ones would make it look far worse than it was.
  const calm = Array.from({ length: 30 }, () => 100);
  const o = oddsOf(days([...calm, 60, 60]), null, NOW, exit({ date: '2026-12-25', stop: 90 }))!;
  assert.equal(o.days, 5);
  assert.equal(o.starts, 32 - 5);
  assert.equal(o.stop!.hitPct, 7.41, 'only the two starts whose five days are all there');
});

test('dividends count in the result, and the stop looks at the price itself', () => {
  // A $5 dividend: the price drops from 100 to 95, and nobody lost anything.
  const bars = days([100, 100, 95, 95], undefined, [95, 95, 95, 95]);
  const o = oddsOf(bars, null, NOW, exit({ stop: 96 }))!;
  assert.deepEqual(o.stop, { hitPct: 100, worst: -5 });
  assert.equal(o.results.worst, 0);
  assert.equal(o.losingPct, 0);
});

test('the market is compared over the very same days, or not at all', () => {
  const bars = days([100, 110, 90, 99, 120, 100, 80, 100]);
  const flat = days([1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(oddsOf(bars, flat, NOW, exit())!.market, { middle: 0, betterPct: 50 });
  assert.equal(oddsOf(bars, days([1, 1]), NOW, exit())!.market, null, 'half of the days would be another question');
});

test('too short a history says so, and none at all gives no odds', () => {
  const long = (n: number) => days(Array.from({ length: n }, (_, i) => 100 + (i % 7)));
  assert.equal(oddsOf(long(5), null, NOW, exit({ date: '2027-06-18' })), null);
  assert.match(oddsOf(long(300), null, NOW, exit())!.thin!, /under two years/);
  assert.equal(oddsOf(long(800), null, NOW, exit())!.thin, null);
  assert.match(oddsOf(long(800), null, NOW, exit({ date: '2027-12-18' }))!.thin!, /only 3 separate stretches/);
});

test('its falls run from a high to the lowest point before it got back, and never overlap', () => {
  const p = pricesOf(days([100, 80, 90, 70, 100, 120, 60, 130, 117]));
  assert.deepEqual(p.falls.map((f) => f.pct), [-50, -30, -10]);
  assert.ok(p.falls.every((f) => f.from < f.to));
  assert.equal(p.pastYearPct, null, 'too new');
  assert.deepEqual([p.yearHigh, p.yearLow, p.close], [130, 60, 117]);
  const old = days(Array.from({ length: 600 }, (_, i) => 100 + i));
  assert.ok(pricesOf(old).pastYearPct! > 0);
  assert.equal(closeOn(old, '2027-02-01'), null, 'a month-old price is not today’s');
});

// ——— the answer rules ———

const source = (id: string, weak = false): Source => ({ id, kind: weak ? 'news' : 'filing', title: id, url: 'https://x.test', publisher: 'x', date: null, weak });
const claim = (over: Partial<Claim> = {}): Claim => ({ id: 'C1', text: 'Sales are growing.', from: 'sales', kind: 'fact', key: true, verdict: 'true', why: 'They grew.', quotes: [{ source: 'S1', text: 'grew' }], ...over });
const point = (over: Partial<Point> = {}): Point => ({ id: 'A1', text: 'Debt is due soon.', quotes: [{ source: 'S1', text: 'due' }], kept: true, weight: 'worry', ruling: 'Yes.', against: null, ...over });
const side = (points: Point[], by = 'Gemini'): RivalCase => ({ by, searched: [], points, thrownOut: 0, couldnt: points.length ? null : `${by} couldn’t.` });
const ODDS = { starts: 100, losingPct: 60, results: { bad: -20, very_bad: -30, worst: -40 }, market: null, stop: null, thin: null } as unknown as Odds;
const input = (over: Partial<AnswerInput> = {}): AnswerInput => ({
  claims: [claim()], cases: [side([point()]), side([point({ id: 'B1' })], 'Grok')], judge: { by: 'ChatGPT', independent: true }, odds: ODDS,
  prices: { state: 'found', at: 1, value: { date: '2026-12-18', close: 100, from: '2016-01-01', pastYearPct: 1, yearHigh: 1, yearLow: 1, falls: [] } },
  papers: { state: 'found', at: 1, value: { company: 'X', flags: [], reports: [], nextReport: null } }, news: { state: 'found', at: 1, value: 3 },
  exit: { date: '2027-06-01', stop: null, target: null }, sources: [source('S1'), source('S9', true)], suggested: null, notes: [], today: '2026-12-23', ...over,
});
const kind = (over: Partial<AnswerInput>) => answerOf(input(over)).kind;

test('killed: a key claim is false, or a kept point breaks it, each on a source that isn’t weak', () => {
  const weak = [{ source: 'S9', text: 'x' }];
  assert.equal(kind({ claims: [claim({ verdict: 'false' })] }), 'killed');
  assert.equal(kind({ claims: [claim(), claim({ id: 'C2', verdict: 'false', key: false })] }), 'survived', 'not one the trade rests on');
  assert.equal(kind({ claims: [claim(), claim({ id: 'C2', verdict: 'false', quotes: weak })] }), 'survived');
  assert.equal(kind({ cases: [side([point({ weight: 'breaks' })])] }), 'killed');
  assert.equal(kind({ cases: [side([point({ weight: 'breaks', kept: false })])] }), 'survived');
  assert.equal(kind({ cases: [side([point({ weight: 'breaks', quotes: weak })])] }), 'survived');
  assert.ok(answerOf(input({ cases: [side([point({ weight: 'breaks', quotes: weak })])] })).cautions.some((c) => /only a weak source says it/.test(c)));
  assert.equal(kind({ cases: [side([point({ weight: 'breaks', quotes: [...weak, { source: 'S1', text: 'y' }] })])] }), 'killed', 'one solid source is enough');
  assert.equal(kind({ claims: [claim({ verdict: 'false' })], odds: null, judge: null, cases: [] }), 'killed', 'whatever else is missing');
});

test('can’t tell: nothing confirmed, nobody argued, nobody judged, or no past prices', () => {
  for (const [over, why] of [
    [{ claims: [claim({ verdict: 'cant_tell', quotes: [] })] }, /could be confirmed/],
    [{ claims: [claim({ key: false }), claim({ id: 'C2', kind: 'forecast', verdict: 'cant_tell', quotes: [] })] }, /could be confirmed/],
    [{ claims: [claim({ quotes: [{ source: 'S9', text: 'x' }] })] }, /could be confirmed/],
    [{ cases: [side([]), side([], 'Grok')] }, /No AI could make a case/],
    [{ judge: null }, /No AI could judge/],
    [{ odds: null }, /enough past prices/],
  ] as [Partial<AnswerInput>, RegExp][]) {
    const a = answerOf(input(over));
    assert.equal(a.kind, 'cant_tell', String(why));
    assert.match(a.why, why);
    assert.match(a.title, /^Can’t tell: /);
    assert.ok(a.changesIt.length > 20);
  }
  assert.equal(kind({ cases: [side([]), side([point()], 'Grok')] }), 'survived', 'one of the two is enough');
});

test('survived says it isn’t "buy", and bad odds never kill by themselves', () => {
  const a = answerOf(input({ odds: { ...ODDS, losingPct: 97, market: { middle: 5, betterPct: 80 }, thin: 'Too short.', stop: { hitPct: 30, worst: -28 } }, exit: { date: '2027-06-01', stop: 90, target: null } }));
  assert.equal(a.kind, 'survived');
  assert.match(a.title, /isn’t the same as “buy”/);
  assert.match(a.cautions.join('\n'), /lost money 97% of the time\. A fund that follows the S&P 500 did better 80%/);
  assert.match(a.cautions.join('\n'), /“sell if it falls to” price isn’t a promise.*as far as 28% down, not 10%/);
  assert.ok(a.cautions.includes('Too short.'));
});

test('what couldn’t be looked up, and who judged, is always said', () => {
  const couldnt = (why: string) => ({ state: 'couldnt' as const, why, at: 1 });
  const a = answerOf(input({ papers: couldnt('No papers.'), news: couldnt('No news.'), notes: ['A note.'], cases: [side([point({ kept: null, weight: null })])], judge: { by: 'ChatGPT', independent: false } }));
  for (const s of ['No papers.', 'No news.', 'A note.', 'Only one AI argued against it, because no other company has a working key.', 'ChatGPT both argued and judged, because too few AI companies have a working key.', 'One point against it couldn’t be judged.']) assert.ok(a.cautions.includes(s), s);
  assert.equal(answerOf(input({ suggested: 'The judge’s fact.' })).changesIt, 'The judge’s fact.');
  for (const over of [{ claims: [claim({ verdict: 'false' })] }, { judge: null }] as Partial<AnswerInput>[]) assert.notEqual(answerOf(input({ ...over, suggested: 'The judge’s fact.' })).changesIt, 'The judge’s fact.', 'only for one that survived, because the judge isn’t told the answer');
});

test('serious announcements come first in what to know before relying on it', () => {
  const flag = (text: string, serious: boolean): Flag => ({ date: '2026-09-14', text, url: 'https://x.test', serious });
  const papers = { state: 'found' as const, at: 1, value: { company: 'X', flags: [flag('Someone left.', false), flag('Its past accounts can’t be relied on.', true)], reports: [], nextReport: null } };
  const { cautions } = answerOf(input({ papers }));
  assert.equal(cautions[0], 'Its past accounts can’t be relied on. (Sep 14, 2026)');
  assert.ok(!cautions.some((c) => /Someone left/.test(c)));
});

test('prices that couldn’t be looked up aren’t "too few", and it says to try again soon', () => {
  const a = answerOf(input({ odds: null, prices: { state: 'couldnt', why: 'The price service didn’t answer.', at: 1 } }));
  assert.equal(a.title, 'Can’t tell: its prices couldn’t be looked up');
  assert.match(a.why, /Check it again in a few minutes/);
  assert.doesNotMatch(a.why, /enough past prices/);
  assert.equal(a.lookAgain.date, '2026-12-24');
});

test('the answer reads as sentences, and the same quote from both rivals is one reason', () => {
  const why = (over: Partial<AnswerInput>) => answerOf(input(over)).why;
  for (const text of ['Sales are growing', 'Sales are growing.']) assert.equal(why({ claims: [claim({ text, verdict: 'false', why: 'They fell' })] }), 'This trade rests on this: “Sales are growing”. They fell.');
  const breaks = (id: string, text: string) => point({ id, weight: 'breaks', quotes: [{ source: 'S1', text }] });
  assert.equal(why({ cases: [side([breaks('A1', 'due')]), side([breaks('B1', 'due')], 'Grok')] }), 'Debt is due soon.');
  assert.match(why({ cases: [side([breaks('A1', 'due')]), side([breaks('B1', 'late')], 'Grok')] }), /There is another reason like that below/);
});

test('nearly all is never "100%", and nearly none is never "0%"', () => {
  const says = (losingPct: number) => oddsWords({ ...ODDS, losingPct, middle: 1 });
  assert.match(says(99.6), /lost money over 99% of the time/);
  assert.match(says(0.04), /lost money under 1% of the time/);
  assert.match(says(100), /lost money 100% of the time/);
  assert.match(answerOf(input({ odds: { ...ODDS, losingPct: 99.6 } })).cautions.join(' '), /over 99% of the time/);
});

test('look again: the earliest of the next report, the exit and a month, and never in the past', () => {
  const on = (date: string, report: string | null) => lookAgainOn({ date }, report, '2026-12-23');
  assert.deepEqual([on('2027-06-01', '2027-01-10').date, on('2027-01-05', '2027-01-10').date, on('2027-06-01', null).date], ['2027-01-11', '2027-01-05', '2027-01-22']);
  assert.match(on('2027-06-01', '2027-01-10').why, /estimate/);
  assert.equal(on('2026-12-01', '2026-11-01').date, '2027-01-22', 'both are over');
});

// ——— the score ———

test('the score: fixed looks, dividends and splits, then the end', () => {
  const ends = '2027-02-01';
  const trade = { exit: exit({ date: ends }), score: newScore('2026-12-18', { date: ends }, NOW), answer: { kind: 'killed' as const }, prices: NOW };
  assert.deepEqual(trade.score.checks.map((c) => [c.label, c.date]), [['A week', '2026-12-25'], ['A month', '2027-01-17'], ['The end', ends]], 'none past the end');
  assert.deepEqual(newScore('2026-12-18', { date: '2026-12-22' }, NOW).checks.map((c) => c.label), ['The end']);

  const until = (last: string, closes: number[], adj?: number[]) => days(closes, last, adj);
  let got = follow(trade, until('2026-12-24', [100, 101, 102, 103, 104]), until('2026-12-24', [10, 10, 10, 10, 11]))!;
  assert.deepEqual(got.latest, { pct: 4, marketPct: 10, date: '2026-12-24' });
  assert.ok(got.checks.every((c) => !c.result), 'the week isn’t over');

  // A two-for-one split since: every old price is halved, and nothing was lost.
  got = follow(trade, until('2026-12-28', [50, 51, 52, 53, 54, 54, 55]), until('2026-12-28', Array(7).fill(10)))!;
  assert.deepEqual(got.checks[0].result, { pct: 8, marketPct: 0 }, 'the last price on or before the day');
  const kept = follow({ ...trade, score: { ...trade.score, ...got } }, until('2026-12-29', [50, 1, 1, 1, 1, 1, 1, 1]), until('2026-12-29', Array(8).fill(10)))!;
  assert.deepEqual(kept.checks[0].result, got.checks[0].result, 'a result never changes');

  const n = 33;
  got = follow(trade, until('2027-02-03', [100, ...Array(n).fill(95)], [96, ...Array(n).fill(95)]), until('2027-02-03', Array(n + 1).fill(10)))!;
  assert.deepEqual(got.end, { how: 'date', date: ends, result: { pct: -1.04, marketPct: 0 }, right: true });
  assert.equal(got.latest!.date, ends, 'nothing after the end counts');
  assert.ok(!isFollowed({ ...trade.score, ...got }));
});

test('a stop or target ends it at that day’s closing price, and the fixed looks go on', () => {
  const at = (over: Partial<Exit>, kind: 'killed' | 'survived' | 'cant_tell', closes: number[]) => {
    const e = exit({ date: '2027-06-01', ...over });
    const score = newScore('2026-12-18', e, NOW);
    const got = follow({ exit: e, score, answer: { kind }, prices: NOW }, days(closes, '2026-12-24'), days([1, 1, 1, 1, 1], '2026-12-24'))!;
    assert.ok(isFollowed({ ...score, ...got }));
    return [got.end?.how, got.end?.date, got.end?.result.pct, got.end?.right];
  };
  assert.deepEqual(at({ stop: 90 }, 'survived', [100, 95, 85, 120, 120]), ['stop', '2026-12-22', -15, false]);
  assert.deepEqual(at({ target: 110 }, 'survived', [100, 95, 85, 120, 90]), ['target', '2026-12-23', 20, true]);
  assert.deepEqual(at({ target: 110 }, 'killed', [100, 95, 85, 120, 90]), ['target', '2026-12-23', 20, false]);
  assert.deepEqual(at({ stop: 90 }, 'cant_tell', [100, 95, 85, 120, 120]), ['stop', '2026-12-22', -15, null]);
  assert.deepEqual(at({ stop: 80 }, 'killed', [100, 95, 85, 120, 90]), [undefined, undefined, undefined, undefined]);
  assert.equal(follow({ exit: exit(), score: newScore('2026-10-01', exit(), NOW), answer: { kind: 'killed' }, prices: { date: '2026-10-01', close: 100 } }, days([1, 2]), days([1, 2])), null, 'prices that don’t reach back');
});

test('the score starts at the first close after the answer, so an earlier fall earns nothing', () => {
  // The last price was 100 on the 18th. It fell to 60 on the 21st, and the answer came at noon that day.
  const e = exit({ date: '2027-06-01', stop: 80 });
  const trade = { exit: e, score: newScore('2026-12-21', e, NOW), answer: { kind: 'killed' as const }, prices: NOW };
  assert.equal(trade.score.start, null);
  const flat = (end: string) => days([1, 1, 1, 1, 1, 1], end);
  let got = follow(trade, days([100, 60], '2026-12-21'), flat('2026-12-21'))!;
  assert.deepEqual(got.start, { date: '2026-12-21', close: 60 });
  assert.deepEqual([got.latest, got.end], [null, null], 'the fall came before anyone could act on the answer');
  got = follow({ ...trade, score: { ...trade.score, ...got } }, days([100, 60, 66], '2026-12-22'), flat('2026-12-22'))!;
  assert.deepEqual([got.end!.how, got.end!.date, got.end!.result.pct, got.end!.right], ['stop', '2026-12-22', 10, false], 'still under the stop, and up since');
  // Answered on a Saturday: nothing to count from yet, and nothing went wrong.
  const weekend = { ...trade, score: newScore('2026-12-19', e, NOW) };
  assert.deepEqual(follow(weekend, days([100]), flat('2026-12-18')), { start: null, checks: weekend.score.checks, latest: null, end: null });
  assert.equal(follow(trade, days([100, 60, 66], '2026-12-22'), null)!.latest!.marketPct, null, 'the S&P 500 fund isn’t compared with itself');
});

test('a check can’t be carried on once its day or price has been reached', () => {
  const prices = input().prices;
  const why = (over: Partial<Exit>, today = '2026-12-23') => cantCarryOn({ exit: exit({ date: '2027-01-15', ...over }), prices }, today);
  assert.equal(why({ stop: 80, target: 120 }), null);
  assert.match(why({}, '2027-01-15')!, /last day you gave has passed/);
  assert.match(why({ stop: 100 })!, /already fallen/);
  assert.match(why({ target: 90 })!, /already reached/);
});

test('a trade over before the market opened again isn’t marked or counted', () => {
  // Answered on Saturday the 19th with Sunday as the last day.
  const e = exit({ date: '2026-12-20' });
  const score = newScore('2026-12-19', e, NOW);
  const got = follow({ exit: e, score, answer: { kind: 'killed' }, prices: NOW }, days([100, 90], '2026-12-21'), days([1, 1], '2026-12-21'))!;
  assert.deepEqual([got.end!.result.pct, got.end!.right], [0, null]);
  assert.equal(scorecardOf([{ amount: 1000, answer: { kind: 'killed', title: '', lookAgain: { date: '', why: '' } }, score: { ...score, ...got } }]).killed.over, 0);
});

test('the scorecard adds up only what is over', () => {
  const t = (kind: 'killed' | 'survived' | 'cant_tell', pct: number | null, amount = 1000) => ({ amount, answer: { kind, title: '', lookAgain: { date: '', why: '' } }, score: { ...newScore('2026-12-18', exit(), NOW), end: pct === null ? null : { how: 'date' as const, date: '', result: { pct, marketPct: null }, right: null } } });
  assert.deepEqual(scorecardOf([t('killed', -20), t('killed', 5, 2000), t('survived', 10), t('survived', null), t('cant_tell', -1), { amount: 5, answer: null, score: null }]), {
    killed: { over: 2, lostMoney: 1, usd: -100 }, survived: { over: 1, madeMoney: 1, usd: 100 }, cantTell: { over: 1, usd: -10 }, open: 1,
  });
});

test('big sums in words', () => {
  assert.deepEqual([3_568_047_000, -45_200_000, 812_345, 999_600_000, 120_500_000_000].map(bigUsd), ['$3.57 billion', '-$45.2 million', '$812,345', '$1 billion', '$121 billion']);
});
