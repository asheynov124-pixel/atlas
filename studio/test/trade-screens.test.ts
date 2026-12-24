import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, type Scorecard, type Stock, type TradeJob, type TradeSummary } from '../src/server/trade/types.js';
import { apart, bandRows, cardNote, cardRows, checkDraft, daysOn, draftFrom, exitDay, exitWords, gapsIn, inOrder, marketDay, mostToPutIn, moved, movedUsd, rightWords, sameJudge, shareWords, sinceWords, storyOf, tradeLine, tradeToShow, webLink, type Draft } from '../src/web/components/trade/words.js';

const at = 1;
const now = new Date(2026, 11, 24, 12);
const stock: Stock = { symbol: 'ACME', name: 'Acme Corp', kind: 'stock', exchange: 'NASDAQ' };
const couldnt = { state: 'couldnt' as const, why: 'It didn’t answer.', at };
const nothing = { state: 'nothing' as const, why: 'Funds don’t file company accounts.', at };
const job = (o: Partial<TradeJob> = {}) => ({ id: 't', stock, status: 'working', step: 'check', done: ['look', 'claims'], prices: null, papers: null, news: null, claims: [], odds: null, cases: [], judge: null, ...o }) as TradeJob;
const rival = (by: string, o = {}) => ({ by, searched: [], points: [], thrownOut: 0, couldnt: null, ...o });

test('story: says what happened, and names a lookup that failed', () => {
  const lines = storyOf(job({ papers: couldnt, claims: [{}, {}] as TradeJob['claims'] }));
  assert.deepEqual(lines.map((l) => l.state), ['done', 'done', 'now', 'next', 'next', 'next', 'next']);
  assert.equal(lines[0].text, 'Couldn’t look up the company’s papers');
  assert.equal(lines[1].text, 'Split your reasons into 2 claims');
  assert.match(lines[2].text, /^Checking each claim/);
  const over = storyOf(
    job({
      status: 'ready',
      step: null,
      done: [...STEPS],
      claims: [{ verdict: 'true' }, { verdict: 'false' }, { verdict: 'true' }] as TradeJob['claims'],
      cases: [rival('Gemini', { points: [{ kept: true }, { kept: false }] }), rival('Grok', { couldnt: 'It ran out of credit.' })] as TradeJob['cases'],
      judge: { by: 'ChatGPT', independent: true },
    }),
  );
  assert.equal(over[2].text, 'Checked each claim: 2 true, 1 false');
  assert.equal(over[3].text, 'Couldn’t work out what you could lose');
  assert.equal(over[4].text, 'Gemini argued that it loses money');
  assert.equal(over[5].text, 'ChatGPT kept 1 of 2 points');
  assert.ok(!storyOf(job({ stock: { ...stock, kind: 'fund' } }))[0].text.includes('papers'), 'a fund has no company papers');
});

test('what couldn’t be looked up: only failures, never "nothing there"', () => {
  assert.deepEqual(gapsIn(job({ papers: nothing })), []);
  const gaps = gapsIn(job({ prices: couldnt, papers: nothing, news: couldnt, cases: [rival('Grok', { couldnt: 'No key.' })], done: ['judge'] }));
  assert.deepEqual(gaps.map((g) => g.what), ['Its past prices', 'Recent news', 'Grok’s case against it', 'A judge for the points']);
});

test('numbers: up, down, lost and gained are always said in words', () => {
  assert.equal(moved(4.23), 'up 4.2%');
  assert.equal(moved(-31.4), 'down 31%');
  assert.equal(moved(9.97), 'up 10%');
  assert.equal(moved(-0.02), 'no change');
  assert.equal(movedUsd(5000, -28), '$1,400 lost');
  assert.equal(movedUsd(5000, 3), '$150 gained');
  assert.equal(movedUsd(5, -1), 'About even');
  assert.equal(apart(85, 100), '15% below');
  assert.equal(apart(125, 100), '25% above');
  assert.equal(shareWords(0.3), 'under 1%');
  assert.equal(shareWords(0), '0%');
  assert.equal(shareWords(99.6), 'over 99%');
  assert.equal(shareWords(100), '100%');
});

test('the most to put in: the very bad case then loses no more than they said', () => {
  assert.equal(mostToPutIn(1000, -40), 2500);
  assert.equal(mostToPutIn(4.35, -1), 435);
  for (const [lose, bad] of [[1000, -33], [777, -61.3], [50, -99.9]]) assert.ok((mostToPutIn(lose, bad)! * -bad) / 100 <= lose);
  assert.equal(mostToPutIn(1000, 3), null, 'a very bad case that made money sets no limit');
  assert.equal(mostToPutIn(1000, -0.01), null, 'nor one that hardly lost any');
  assert.equal(mostToPutIn(100_000_000, -5), 100_000_000);
});

test('the picture: each band reads without it, on the right side of zero', () => {
  const rows = bandRows([
    { from: null, to: -50, count: 1 },
    { from: -50, to: 0, count: 39 },
    { from: 0, to: 25, count: 40 },
    { from: 25, to: null, count: 20 },
  ]);
  assert.deepEqual(rows.map((r) => [r.side, r.label, r.share]), [
    ['lost', 'More than 50%', 1],
    ['lost', '0 to 50%', 39],
    ['made', '0 to 25%', 40],
    ['made', 'More than 25%', 20],
  ]);
  assert.equal(bandRows([{ from: -5, to: 5, count: 2 }])[0].side, 'even');
});

const draft = (o: Partial<Draft> = {}): Draft => ({ stock, amount: 5000, reason: 'Sales grew 30% last year.', hold: '3', date: '', stop: null, target: null, limitUsd: 2, ...o });

test('the form: what is missing, and prices or days that can’t be right', () => {
  assert.deepEqual(checkDraft(draft(), 100, now), { needs: [], day: '', stop: '', target: '' });
  assert.deepEqual(checkDraft(draft({ stock: null, amount: null, reason: ' short ', hold: 'date' }), null, now).needs, ['the stock', 'how much', 'why you like it', 'when you’d get out']);
  const wrong = checkDraft(draft({ stop: 100, target: 90, hold: 'date', date: '2026-12-24' }), 100, now);
  assert.match(wrong.stop, /below the last close, \$100\.00/);
  assert.match(wrong.target, /above/);
  assert.ok(wrong.day);
  assert.equal(checkDraft(draft({ stop: 100 }), null, now).stop, '', 'no last price to hold it against');
});

test('the last day: months from today, and never a day that doesn’t exist', () => {
  // Late at night in California it is already tomorrow for the market, and in Tokyo it isn't yet.
  assert.deepEqual([daysOn(0, marketDay(Date.parse('2026-12-25T05:30:00Z'))), daysOn(0, marketDay(Date.parse('2026-12-25T04:30:00Z')))], ['2026-12-25', '2026-12-24']);
  assert.equal(exitDay({ hold: '1', date: '' }, now), '2027-01-24');
  assert.equal(exitDay({ hold: '12', date: '' }, now), '2027-12-24');
  assert.equal(exitDay({ hold: '1', date: '' }, new Date(2027, 0, 31)), '2027-02-28');
  assert.equal(exitDay({ hold: null, date: '2027-01-01' }, now), '');
  assert.equal(exitWords({ date: '2027-03-24', stop: 120, target: null }), 'Out by Mar 24, 2027, or sooner if it falls to $120.00');
  assert.equal(exitWords({ date: '2027-03-24', stop: null, target: null }), 'Out by Mar 24, 2027');
});

test('checking again: filled in from last time, except an exit day that has passed', () => {
  const t = { stock, amount: 5000, reason: 'Because.', limitUsd: 3, exit: { date: '2027-02-01', stop: 80, target: 150 } };
  assert.deepEqual(draftFrom(t, now), { stock, amount: 5000, reason: 'Because.', limitUsd: 3, hold: 'date', date: '2027-02-01', stop: 80, target: 150 });
  const late = draftFrom({ ...t, exit: { ...t.exit, date: '2026-12-24' } }, now);
  assert.deepEqual([late.hold, late.date], [null, '']);
});

const trade = (id: string, o: Partial<TradeSummary> = {}) => ({ id, stock, amount: 5000, status: 'ready', answer: { kind: 'killed' }, due: false, score: null, createdAt: 0, updatedAt: 0, ...o }) as TradeSummary;

test('Home and the list: what needs them first', () => {
  const all = [trade('new', { updatedAt: 9, createdAt: 9 }), trade('off', { status: 'failed' }), trade('busy', { status: 'working' }), trade('due', { due: true }), trade('stuck', { status: 'paused' })];
  assert.equal(tradeToShow(all)!.id, 'stuck');
  assert.equal(tradeToShow(all.slice(0, 4))!.id, 'due');
  assert.equal(tradeToShow([all[1]]), undefined);
  assert.equal(tradeLine(all[3]), 'Time to look again: Acme Corp');
  assert.equal(tradeLine(all[0]), 'Killed: Acme Corp');
  assert.deepEqual(inOrder(all).map((t) => t.id), ['stuck', 'busy', 'new', 'off', 'due']);
});

test('what it did since: too soon, so far, and over', () => {
  const score = { from: '2026-12-01', start: null, checks: [{ label: 'A week', date: '2026-12-08', result: null }], latest: null, end: null, lookedAt: null, trouble: null };
  assert.match(sinceWords(trade('a', { score })), /^Too soon to say\. The first look is on Dec 8, 2026\.$/);
  assert.equal(sinceWords(trade('a', { score: { ...score, latest: { date: '2026-12-10', pct: 8, marketPct: 1.5 } } })), 'Up 8% since. $5,000 would now be $5,400. An S&P 500 fund: up 1.5%.');
  assert.equal(sinceWords(trade('a', { score: { ...score, end: { how: 'stop', date: '2026-12-10', result: { pct: -20, marketPct: null }, right: true } } })), 'Over: down 20%. $5,000 would have become $4,000.');
  assert.match(sinceWords(trade('a')), /prices couldn’t be looked up, so it can’t be scored/);
  assert.match(rightWords('killed', true), /^Right to kill it/);
  assert.match(rightWords('survived', false), /^Wrong to let it survive/);
  assert.match(rightWords('cant_tell', null), /^Nothing to mark/);
  assert.match(rightWords('killed', null), /market never opened/);
});

test('only a judge that also argued is said to have', () => {
  assert.equal(sameJudge(null), null);
  assert.equal(sameJudge({ by: 'ChatGPT', independent: true }), null);
  assert.match(sameJudge({ by: 'Grok', independent: false })!, /^Grok also argued, because no other AI was free/);
  // A name of their own choosing may have "and" in it.
  assert.equal(sameJudge({ by: 'Mine and yours', independent: true, also: [{ by: 'Grok', independent: false }] }), 'Grok also argued, so its rulings aren’t a separate opinion.');
});

test('the scorecard: hidden until a trade is over, and says a handful proves little', () => {
  const none: Scorecard = { killed: { over: 0, lostMoney: 0, usd: 0 }, survived: { over: 0, madeMoney: 0, usd: 0 }, cantTell: { over: 0, usd: 0 }, open: 4 };
  assert.equal(cardRows(none), null);
  const some = { ...none, killed: { over: 3, lostMoney: 2, usd: -900 } };
  assert.deepEqual(cardRows(some), [{ kind: 'killed', over: 3, said: '2 of 3 lost money', usd: -900 }]);
  assert.match(cardNote(some), /only 3 finished trades\. A handful proves little/);
});

test('links: only ordinary web addresses', () => {
  assert.equal(webLink('https://www.sec.gov/x'), 'https://www.sec.gov/x');
  assert.equal(webLink('javascript:alert(1)'), undefined);
  assert.equal(webLink(null), undefined);
});
