import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leaveOut, relabel, startingNumbers, workOut } from '../src/server/house/maths.js';
import { DEFAULT_YOU, STEPS, type HouseJob, type HouseSummary, type ListedHome, type ListingFacts, type Numbers, type Records } from '../src/server/house/types.js';
import { caseWords, compare, gapsIn, homesInDoubt, howOld, leftWords, moneyOut, sourceOf, storyOf } from '../src/web/components/house/words.js';

const at = 1;
const says = <T>(value: T) => ({ value, source: 'listing' as const });
const unit = (beds: number, rent: number | null): ListedHome => ({ beds: says(beds), rent: rent ? says(rent) : null, rentKind: rent ? 'current' : null, vacant: false, lease: null });
const facts: ListingFacts = { address: says('12 Main St, Newark, NJ'), price: says(500_000), homes: says(3), units: [unit(2, 1800), unit(3, null), unit(1, 1200)], utilities: null, taxes: says(9000), yearBuilt: null, condition: [] };
const sale = (price: number, homes: number, day: string) => ({ date: `2024-12-${day}`, price, homes, address: `${day} OAK ST`, yearBuilt: null, taxes: null });
const records: Records = {
  place: { state: 'found', at, value: { address: '12 MAIN ST', town: 'Newark', state: 'NJ', zip: '07105', lat: 0, lon: 0 } },
  tax: { state: 'found', at, value: { address: '12 MAIN ST', town: 'Newark', townCode: '0714', county: 'Essex', homes: 2, yearBuilt: 1905, building: null, lot: null, taxes: 11_000, assessed: null, lastSale: null } },
  sales: { state: 'found', at, value: [sale(660_000, 3, '01'), sale(640_000, 3, '02'), sale(700_000, 3, '03'), sale(480_000, 2, '04'), sale(500_000, 2, '05'), sale(510_000, 2, '06')] },
  rents: { state: 'found', at, value: { zip: '07105', area: 'Newark', byBeds: [1430, 1610, 1950, 2440, 2770] } },
  flood: { state: 'nothing', at },
  rate: { state: 'found', at, value: { pct: 7, date: '2026-12-17' } },
};
const start = startingNumbers(facts, records, DEFAULT_YOU)!;
const job = (o: Partial<HouseJob> = {}) => ({ id: 'h', status: 'working', step: 'rules', done: ['read', 'records'], facts, records, rules: null, against: null, homesConfirmed: false, ...start, ...o }) as HouseJob;

test('story: says what happened, and that a lookup failed rather than found nothing', () => {
  const lines = storyOf(job({ records: { ...records, flood: { state: 'couldnt', why: 'x', at } } }));
  assert.deepEqual(lines.map((l) => l.state), ['done', 'done', 'now', 'next', 'next', 'next']);
  assert.equal(lines[0].text, 'Read the listing: 3 homes, asking $500,000');
  assert.match(lines[1].text, /1 of 6 couldn’t be reached/);
  assert.equal(lines[2].text, 'Reading Newark’s rent rules');
  const over = storyOf(job({ status: 'ready', step: null, done: [...STEPS] }));
  assert.match(over[4].text, /No AI could argue/);
});

test('what couldn’t be looked up: only failures are listed, each with what the sums use instead', () => {
  assert.deepEqual(gapsIn(job(), start.numbers), []);
  const broken = { ...records, tax: { state: 'couldnt', why: 'It didn’t answer.', at }, sales: { state: 'couldnt', why: 'It didn’t answer.', at } } as Records;
  const s = startingNumbers(facts, broken, DEFAULT_YOU)!;
  const gaps = gapsIn(job({ records: broken, ...s, rules: { couldnt: 'The search failed.' } as HouseJob['rules'] }), s.numbers);
  assert.deepEqual(gaps.map((g) => g.field), ['taxes', 'salesCap', undefined]);
  assert.match(gaps[0].instead, /\$9,000 a year \(listing\)/);
  assert.match(gaps[1].instead, /isn’t checked/);
  const noRents = { ...records, rents: { state: 'couldnt', why: 'It didn’t answer.', at } } as Records;
  const r = startingNumbers(facts, noRents, DEFAULT_YOU)!;
  assert.match(gapsIn(job({ records: noRents, ...r }), r.numbers)[0].instead, /in rent \(listing and estimate\)/);
});

test('monthly money: every line says where it came from, and the lines add up to what goes out', () => {
  for (const c of ['expected', 'bad', 'worst'] as const) {
    const m = workOut(start.numbers).rented[c];
    const rows = moneyOut(m, start.labels, start.numbers, c);
    assert.ok(rows.every((r) => r.source));
    assert.ok(Math.abs(rows.reduce((t, r) => t + r.amount, 0) - m.costs) < 0.5);
  }
  const tax = (c: 'expected' | 'bad') => moneyOut(workOut(start.numbers).rented[c], start.labels, start.numbers, c).find((r) => r.label === 'Property tax')!.source;
  assert.equal(tax('expected'), 'tax record');
  assert.equal(tax('bad'), 'tax record and estimate');
  assert.equal(sourceOf(start.labels, ['rent:0', 'rent:1', 'rent:2']), 'listing and government figure');
});

test('leaving a home out: the others keep their labels, and sales are compared with the new size', () => {
  assert.equal(homesInDoubt(job(), start.numbers), 2);
  for (let gone = 0; gone < 3; gone++) {
    const { numbers, labels } = leaveOut(start.numbers, start.labels, gone, records);
    assert.deepEqual(numbers.homes, start.numbers.homes.toSpliced(gone, 1));
    assert.equal(numbers.salesCap, 500_000);
    assert.equal(homesInDoubt(job(), numbers), null);
    // The server works the labels out again from the numbers alone, and has to agree.
    assert.deepEqual(relabel({ ...start, records }, numbers), labels);
  }
  const { numbers, labels } = leaveOut(start.numbers, start.labels, 0, records);
  assert.equal(labels['rent:0']!.source, 'government figure');
  assert.equal(labels['rent:1']!.source, 'listing');
  assert.ok(!('rent:2' in labels));
  const edited: Numbers = { ...numbers, homes: numbers.homes.with(1, { ...numbers.homes[1], rent: 1300 }) };
  const after = relabel({ ...start, records }, edited);
  assert.equal(after['rent:0']!.source, 'government figure');
  assert.equal(after['rent:1']!.source, 'you typed');
});

test('the homes left out are the ones they tapped, even after other changes or when two look the same', () => {
  // Two homes alike, but one rent is from the listing and the other is a government figure.
  const homes = [start.numbers.homes[0], { ...start.numbers.homes[0] }, start.numbers.homes[2]];
  const twins = { numbers: { ...start.numbers, homes }, labels: start.labels, records };
  for (const gone of [0, 1]) {
    const out = leaveOut(twins.numbers, twins.labels, gone, records);
    assert.deepEqual(relabel(twins, out.numbers, [], [gone]), out.labels);
  }
  // Leaving one out and then changing every home that remains.
  const out = leaveOut(start.numbers, start.labels, 0, records);
  const edited = { ...out.numbers, homes: out.numbers.homes.map((h) => ({ ...h, utilities: h.utilities + 5 })) };
  const after = relabel({ ...start, records }, edited, [], [0]);
  assert.deepEqual([after['rent:0'], after['rent:1']], [start.labels['rent:1'], start.labels['rent:2']]);
  // Two left out before saving, in either order.
  const four = { numbers: { ...start.numbers, homes: [...start.numbers.homes, start.numbers.homes[1]] }, labels: { ...start.labels, 'rent:3': { source: 'estimate' as const, guess: true } }, records };
  const two = { ...four.numbers, homes: four.numbers.homes.slice(2), salesCap: 500_000 };
  for (const left of [[0, 1], [1, 0]]) {
    const l = relabel(four, two, [], left);
    assert.deepEqual([l['rent:0'], l['rent:1'], l['rent:2']], [start.labels['rent:2'], { source: 'estimate', guess: true }, undefined]);
  }
});

test('leaving out the home they were going to live in gives the loan terms of somebody who won’t live there', () => {
  const s = startingNumbers(facts, records, { ...DEFAULT_YOU, living: true })!;
  assert.equal(s.numbers.livingIn, 2);
  const out = leaveOut(s.numbers, s.labels, 2, records);
  assert.equal(out.numbers.livingIn, null);
  assert.equal(out.numbers.minDownPct, 25);
  assert.equal(relabel({ ...s, records }, out.numbers).ratePct!.source, 'estimate');
  assert.equal(leaveOut(s.numbers, s.labels, 0, records).numbers.livingIn, 1);
});

test('a rent typed over the government figure is theirs, even when the amount is the same', () => {
  const h = start.numbers.homes[1];
  assert.ok(h.includesUtilities);
  const after = relabel({ ...start, records }, { ...start.numbers, homes: start.numbers.homes.with(1, { ...h, includesUtilities: false }) });
  assert.equal(after['rent:1']!.source, 'you typed');
});

test('the list: what needs them first, then the best answers', () => {
  const h = (id: string, status: HouseSummary['status'], kind?: 'yes' | 'only_if' | 'walk' | 'cant_say', monthly = 0) => ({ id, status, updatedAt: 0, answer: kind ? { kind, monthly } : null }) as HouseSummary;
  assert.deepEqual(compare([h('walk', 'ready', 'walk'), h('ok', 'ready', 'yes', 100), h('busy', 'working'), h('best', 'ready', 'yes', 900), h('off', 'failed'), h('ask', 'waiting'), h('if', 'ready', 'only_if')]).map((x) => x.id), ['ask', 'busy', 'best', 'ok', 'if', 'walk', 'off']);
});

test('words: a loss is said in words, a case is spelled out, and old sales say how old', () => {
  assert.equal(leftWords(310), '$310 left over');
  assert.equal(leftWords(-1240), '$1,240 short');
  assert.equal(leftWords(-0.2), '$0 left over');
  assert.equal(caseWords({ rentDropPct: 10, emptyMonths: 3, taxRisePct: 30, costRisePct: 0, surprise: 12_000 }), 'rents fall 10%, each home is empty or unpaid for 3 months, property tax goes up 30% and there is one $12,000 repair');
  const now = Date.parse('2026-12-24T12:00:00');
  assert.equal(howOld('2024-12-27', now), 'about 2 years ago');
  assert.equal(howOld('2026-02-20', now), 'about 10 months ago');
  assert.equal(howOld('2026-12-10', now), '');
});
