import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createWorkbook, type SheetData } from '../src/server/docs/formula.js';
import {
  answerOf, CASES, cashAt, failing, FIELDS, governmentRent, highestPassing, holdsBackOffer, judge, loanTerms, monthAt, mortgagePayment, moveIn, nearbySales, OFFER_STEP, readNumbers, relabel, startingNumbers, TOP_PRICE, usd, workNeeded, workOut,
} from '../src/server/house/maths.js';
import { findMismatches } from '../src/server/house/records.js';
import { houseSheets, houseToXlsx, type SheetJob } from '../src/server/house/sheet.js';
import { DEFAULT_YOU, type HouseSummary, type Labels, type ListingFacts, type Numbers, type Records, type Sale, type TaxRecord, type YourNumbers } from '../src/server/house/types.js';
import { houseLine, houseToShow } from '../src/web/components/house/words.js';

const near = (a: number | null, b: number, what = '', within = 0.005) => assert.ok(a !== null && Math.abs(a - b) <= within, `${what} ${a} should be ${b}`);

/** Worked by hand below: a loan at 0% so that every step is plain arithmetic. */
const hand = (o: Partial<Numbers> = {}): Numbers => ({
  asking: 480_000,
  price: 480_000,
  homes: [
    { beds: 2, rent: 2000, includesUtilities: false, utilities: 200 },
    { beds: 3, rent: 2400, includesUtilities: true, utilities: 250 },
  ],
  livingIn: null,
  cash: 150_000,
  downPct: 25,
  wantMonthly: 500,
  minDownPct: 20,
  ratePct: 0,
  years: 30,
  mortgageInsurancePct: 1,
  taxes: 12_000,
  insurance: 2400,
  floodInsurance: 1200,
  waterSewer: 130,
  commonUtilities: 50,
  repairs: 320,
  utilitiesYouPayPct: 0,
  managerPct: 10,
  buyingCostsPct: 3,
  repairsFirst: 5600,
  cushionMonths: 3,
  salesCap: 505_500,
  cases: {
    expected: { rentDropPct: 0, emptyMonths: 0.6, taxRisePct: 0, costRisePct: 0, surprise: 0 },
    bad: { rentDropPct: 10, emptyMonths: 2, taxRisePct: 20, costRisePct: 10, surprise: 6000 },
    worst: { rentDropPct: 10, emptyMonths: 12, taxRisePct: 20, costRisePct: 10, surprise: 6000 },
  },
  ...o,
});

// ——— the sums ———

test('the mortgage payment matches published tables, and really does clear the loan', () => {
  near(mortgagePayment(100_000, 6, 30), 599.55);
  near(mortgagePayment(200_000, 7, 30), 1330.6);
  near(mortgagePayment(250_000, 5, 15), 1976.98);
  assert.equal(mortgagePayment(360_000, 0, 30), 1000);
  let owed = 450_000;
  const pay = mortgagePayment(owed, 7.9, 30);
  for (let i = 0; i < 360; i++) owed = owed * (1 + 0.079 / 12) - pay;
  near(owed, 0, 'owed after 30 years', 0.01);
});

test('a hand-worked house: an ordinary month', () => {
  const m = workOut(hand()).rented.expected;
  // 2,000 lease + (2,400 government figure - 250 the tenant pays for heat and electricity)
  assert.equal(m.rent, 4150);
  near(m.empty, 207.5);
  near(m.manager, 394.25);
  assert.equal(m.mortgage, 1000); // 480,000 less a quarter is 360,000, over 360 months
  assert.equal(m.mortgageInsurance, 0);
  assert.equal(m.taxes, 1000);
  assert.equal(m.insurance, 300);
  near(m.costs, 3401.75);
  near(m.left, 748.25);
  near(m.rentCanFallPct, 21.0879, '', 0.001); // 748.25 of the 3,548.25 left after empty months and the manager
  near(m.yearlyReturnPct, 6.4136, '', 0.001); // 8,979 a year on 140,000 spent
});

test('a hand-worked house: a bad year, living there, and the cash', () => {
  const r = workOut(hand({ livingIn: 0 }));
  near(r.rented.bad.left, -778.75); // 3,735 less 622.50, 311.25, 1,000, 1,200, 330, 143, 55, 352 and 500
  assert.ok(r.rented.bad.rentCanFallPct! < 0, 'already losing money');
  near(r.living!.expected.left, -961.75); // only the 2,150 home pays
  near(r.living!.worst.left, -(2150 * 0.9) + 2150 * 0.9 - 3580); // nobody pays all year
  assert.equal(r.living!.worst.rentCanFallPct, null);
  assert.deepEqual(r.cash, { down: 120_000, buyingCosts: 14_400, repairsFirst: 5600, spent: 140_000, cushion: 6900, total: 146_900 });
  assert.equal(workOut(hand()).living, null);
});

test('a hand-worked house: the most to pay, and which rule sets it', () => {
  const r = workOut(hand());
  // Profit: 1,248.25 a month is free for a loan costing 0.75/360 for each $1 of price: 599,160.
  // Cash: 150,000 less 5,600 and 3 months of 1,300 is 140,500, at 0.28625 for each $1: 490,829.
  assert.deepEqual(r.limits, { profit: 599_000, cash: 490_000, sales: 505_000 });
  assert.equal(r.highestOffer, 490_000);
  assert.equal(r.setBy, 'cash');
  assert.equal(workOut(hand({ cash: 1_000_000 })).setBy, 'sales');
  assert.equal(workOut(hand({ cash: 1_000_000, salesCap: null })).setBy, 'profit');
});

test('heat and electricity are counted exactly once, whoever pays them', () => {
  const left = (pct: number) => workOut(hand({ utilitiesYouPayPct: pct, managerPct: 0, homes: [{ beds: 3, rent: 2400, includesUtilities: true, utilities: 250 }, { beds: 3, rent: 2400, includesUtilities: true, utilities: 250 }], cases: { ...hand().cases, expected: { rentDropPct: 0, emptyMonths: 0, taxRisePct: 0, costRisePct: 0, surprise: 0 } } })).rented.expected.left;
  near(left(0), left(100), 'the government figure nets out the same');
  near(left(0), left(50));
  // A real lease is what the tenant pays, so paying their heat as well is a true cost.
  const lease = (pct: number) => workOut(hand({ utilitiesYouPayPct: pct, homes: [{ beds: 2, rent: 2000, includesUtilities: false, utilities: 200 }, { beds: 2, rent: 2000, includesUtilities: false, utilities: 200 }] })).rented.expected.left;
  near(lease(0) - lease(50), 200);
});

test('living there never charges the house for their own heat and electricity', () => {
  const n = hand({ livingIn: 0, utilitiesYouPayPct: 100 });
  near(workOut(n).living!.expected.utilities, 50 + 250);
  near(workOut(n).rented.expected.utilities, 50 + 200 + 250);
});

test('mortgage insurance starts just under 20% down, and lenders’ minimum wins over a smaller choice', () => {
  const at = (downPct: number, minDownPct = 5) => workOut(hand({ downPct, minDownPct }));
  assert.equal(at(20).rented.expected.mortgageInsurance, 0);
  near(at(19.9).rented.expected.mortgageInsurance, (480_000 * 0.801 * 0.01) / 12);
  assert.equal(at(10, 25).downPct, 25);
  assert.equal(at(10, 25).cash.down, 120_000);
  assert.equal(at(40, 25).downPct, 40);
});

test('paying cash: no loan, and the monthly money doesn’t limit the price', () => {
  const r = workOut(hand({ downPct: 100, cash: 600_000 }));
  assert.equal(r.loan, 0);
  assert.equal(r.rented.expected.mortgage, 0);
  assert.equal(r.limits.profit, null);
  assert.equal(r.setBy, 'sales');
  near(r.cash.cushion, 3900);
  assert.equal(workOut(hand({ downPct: 100, wantMonthly: 5000 })).limits.profit, 0, 'or no price at all works');
  const nothing = workOut(hand({ downPct: 0, minDownPct: 0, buyingCostsPct: 0, cushionMonths: 0, salesCap: null, wantMonthly: 0, ratePct: 0, homes: hand().homes.map((h) => ({ ...h, rent: 50_000 })), mortgageInsurancePct: 0 }));
  assert.ok(nothing.highestOffer === null || nothing.highestOffer > 10_000_000);
});

test('no rent, no price and no cash never break the sums', () => {
  const r = workOut(hand({ price: 0, asking: 0, cash: 0, buyingCostsPct: 0, repairsFirst: 0, homes: hand().homes.map((h) => ({ ...h, rent: 0 })) }));
  assert.equal(r.rented.expected.rent, 0);
  assert.equal(r.rented.expected.rentCanFallPct, null);
  assert.equal(r.rented.expected.yearlyReturnPct, null);
  assert.equal(r.highestOffer, 0);
  assert.equal(workOut(hand({ homes: [{ beds: 1, rent: 100, includesUtilities: true, utilities: 150 }, hand().homes[0]] })).rented.expected.rent, 2000, 'a rent never goes below zero');
});

// ——— the highest offer ———

let seed = 7;
const rnd = (min: number, max: number, step = 1) => {
  seed = (seed * 48_271) % 2_147_483_647;
  return min + Math.floor((seed / 2_147_483_647) * (Math.floor((max - min) / step) + 1)) * step;
};
const pick = <T>(xs: T[]) => xs[rnd(0, xs.length - 1)];
const random = (): Numbers => {
  const homes = Array.from({ length: rnd(2, 4) }, () => ({ beds: rnd(0, 4), rent: rnd(800, 4000, 25), includesUtilities: pick([true, false]), utilities: rnd(80, 350, 10) }));
  const c = () => ({ rentDropPct: rnd(0, 20), emptyMonths: rnd(0, 4, 0.5), taxRisePct: rnd(0, 40), costRisePct: rnd(0, 30), surprise: rnd(0, 15_000, 500) });
  const asking = rnd(250_000, 1_400_000, 100);
  return hand({
    asking, price: pick([asking, rnd(200_000, 1_400_000, 1000)]), homes, livingIn: pick([null, rnd(0, homes.length - 1)]), cash: rnd(20_000, 900_000, 5000), downPct: pick([0, 5, 10, 19, 20, 25, 40, 100]), minDownPct: pick([0, 5, 25]),
    wantMonthly: rnd(0, 1500, 50), ratePct: pick([0, 3, 6.5, 7.4, 7.9, 11]), years: pick([15, 30]), mortgageInsurancePct: rnd(0, 2, 0.1), taxes: rnd(4000, 25_000, 100), insurance: rnd(1500, 6000, 100), floodInsurance: pick([0, 2500]),
    waterSewer: rnd(0, 400, 10), commonUtilities: rnd(0, 200, 10), repairs: rnd(0, 800, 25), utilitiesYouPayPct: pick([0, 50, 100]), managerPct: pick([0, 8]), buyingCostsPct: rnd(0, 5, 0.5), repairsFirst: pick([0, 20_000]), cushionMonths: rnd(0, 6),
    salesCap: pick([null, rnd(300_000, 1_200_000, 500)]), cases: { expected: c(), bad: c(), worst: c() },
  });
};

test('the highest offer passes every rule, and a thousand more breaks the one that sets it', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 1500; i++) {
    const n = random();
    const r = workOut(n);
    const offer = r.highestOffer!;
    seen.add(String(r.setBy));
    if (offer > 0) assert.deepEqual(failing(n, offer), [], JSON.stringify(n));
    if (offer % OFFER_STEP) assert.equal(offer, n.asking);
    const next = (Math.floor(offer / OFFER_STEP) + 1) * OFFER_STEP;
    assert.ok(failing(n, next).includes(r.setBy!), JSON.stringify(n));
    if (!failing(n, n.asking).length) assert.ok(offer >= n.asking, 'an asking price that passes is never turned away');
  }
  assert.deepEqual([...seen].sort(), ['cash', 'profit', 'sales']);
});

test('paying more never helps, and better circumstances never lower the highest offer', () => {
  for (let i = 0; i < 400; i++) {
    const n = random();
    for (const p of [100_000, 400_000, 900_000]) {
      for (const c of CASES) assert.ok(monthAt(n, p + 5000, n.cases[c], false).left <= monthAt(n, p, n.cases[c], false).left + 1e-9);
      assert.ok(cashAt(n, p + 5000).total >= cashAt(n, p).total);
    }
    const offer = (o: Partial<Numbers>) => workOut({ ...n, asking: 0, ...o }).highestOffer!;
    const was = offer({});
    assert.ok(offer({ homes: n.homes.map((h) => ({ ...h, rent: h.rent + 100 })) }) >= was);
    assert.ok(offer({ cash: n.cash + 10_000 }) >= was);
    assert.ok(offer({ taxes: n.taxes + 1000 }) <= was);
    assert.ok(offer({ ratePct: n.ratePct + 1 }) <= was);
    assert.ok(offer({ wantMonthly: n.wantMonthly + 100 }) <= was);
  }
});

test('the search itself: every price, no price, and an exact edge', () => {
  assert.equal(highestPassing(() => true), null);
  assert.equal(highestPassing(() => false), 0);
  assert.equal(highestPassing((p) => p <= 612_000), 612_000);
  assert.equal(highestPassing((p) => p <= 611_999.99), 611_000);
  assert.equal(highestPassing((p) => p < TOP_PRICE), TOP_PRICE - OFFER_STEP);
});

// ——— the verdict ———

const known: Labels = { asking: { source: 'listing' }, taxes: { source: 'tax record' }, 'rent:0': { source: 'listing' }, 'rent:1': { source: 'government figure' }, ratePct: { source: 'estimate' } };

test('yes, only if and walk away, right at their edges', () => {
  const at = (asking: number) => judge(hand({ asking, price: asking }), known);
  assert.equal(at(490_829).kind, 'yes');
  assert.equal(at(490_829).title, 'Yes, at or below $490,829', 'an odd asking price that passes isn’t rounded away');
  assert.equal(at(480_000).title, 'Yes, at or below $490,000');
  assert.equal(at(490_830).kind, 'only_if');
  assert.equal(at(490_830).title, 'Only if they’ll take $490,000');
  assert.equal(at(544_444).kind, 'only_if', '490,000 is just over 90% of this');
  assert.equal(at(544_445).kind, 'walk');
  assert.match(at(700_000).why, /would have to come down to \$490,000, which is 30% less/);
  const never = judge(hand({ wantMonthly: 5000 }), known);
  assert.equal(never.kind, 'walk');
  assert.match(never.why, /only about \$748 a month would be left .* at least \$5,000\. No price would fix that/);
});

test('the verdict is about the asking price, whatever price they are trying out', () => {
  const v = judge(hand({ asking: 700_000, price: 700_000 }), known);
  assert.deepEqual(judge(hand({ asking: 700_000, price: 300_000 }), known), v);
});

test('the verdict says why in dollars', () => {
  const why = (o: Partial<Numbers>) => judge(hand(o), known).why;
  assert.match(why({}), /about \$748 a month is left with every home rented, and it takes about \$146,900 of your cash.*In a bad year you would add about \$779 a month/);
  assert.match(why({ cash: 140_000 }), /you would need about \$146,900 in cash but have \$140,000/);
  assert.match(why({ salesCap: 470_000 }), /more than nearby sales support, which is about \$470,000/);
  assert.match(why({ taxes: 30_000 }), /it would lose about \$752 a month/);
  assert.match(judge(hand({ salesCap: null }), known).cautions[0].text, /weren’t enough nearby sales/);
  assert.match(judge(hand({ salesCap: null }), known, { sales: 'couldnt' }).cautions[0].text, /couldn’t be looked up, so the price isn’t checked/);
  assert.match(why({ livingIn: 0 }), /While you live there it costs you about \$962 a month/);
});

test('can’t say yet: something essential is missing, or too much is guesswork', () => {
  const v = judge(hand({ asking: 0, taxes: 0, homes: [hand().homes[0], { ...hand().homes[1], rent: 0 }] }), known);
  assert.equal(v.kind, 'cant_say');
  assert.deepEqual(v.missing, ['the asking price', 'the rent for home 2', 'the property tax']);
  const guess = { source: 'estimate', guess: true } as const;
  assert.equal(judge(hand(), { ...known, taxes: guess }).kind, 'yes', 'one guess can be lived with');
  assert.equal(judge(hand(), { ...known, taxes: guess, 'rent:1': guess }).kind, 'cant_say');
  assert.equal(judge(hand(), { ...known, ratePct: guess, 'rent:0': guess, 'rent:1': guess }).kind, 'cant_say');
  assert.notEqual(judge(hand({ downPct: 100, cash: 600_000 }), { ...known, ratePct: guess, taxes: guess }).kind, 'cant_say', 'the rate doesn’t matter without a loan');
});

test('a home the tax record doesn’t show holds back a yes until they confirm it, but not a walk away', () => {
  assert.equal(judge(hand(), known, { onRecord: 1, confirmed: false }).kind, 'cant_say');
  assert.match(judge(hand(), known, { onRecord: 1, confirmed: false }).why, /tax record shows 1 home, but these sums count rent from 2/);
  assert.equal(judge(hand(), known, { onRecord: 1, confirmed: true }).kind, 'yes');
  assert.equal(judge(hand(), known, { onRecord: null, confirmed: false }).kind, 'yes');
  assert.equal(judge(hand(), known, { onRecord: 3, confirmed: false }).kind, 'yes');
  assert.equal(judge(hand({ asking: 900_000 }), known, { onRecord: 1, confirmed: false }).kind, 'walk');
});

// ——— nearby sales ———

/** The newest rows the tax records really gave on 2026-12-24. */
const SALES: Sale[] = [
  ['2024-12-27', 660_000, 3, 1900], ['2024-12-20', 660_000, 3, 1854], ['2024-12-19', 580_000, 2, 1907], ['2024-12-13', 900_000, 3, 1992], ['2024-12-06', 223_622, 4, 1930], ['2024-11-25', 357_500, 3, 1914],
].map(([date, price, homes, yearBuilt]) => ({ date, price, homes, yearBuilt, address: '1 MAIN ST', taxes: null }) as Sale);

test('nearby sales: odd ones are left out, and the dates come with the answer', () => {
  const v = nearbySales(SALES, 3);
  assert.deepEqual(v.sales.filter((s) => s.odd).map((s) => s.price), [223_622]);
  assert.equal(v.cap, 660_000);
  assert.deepEqual([v.newest, v.oldest, v.upTo], ['2024-12-27', '2024-11-25', '2024-12-27']);
  assert.equal(v.words, 'Three in four of 4 sales of houses with 3 homes were at or below about $660,000.');
  const two = nearbySales(SALES, 2);
  assert.equal(two.cap, 580_000, 'too few two-homes, so the lower of two ways of comparing');
  assert.match(two.words, /two-to-four-family houses \(adjusted for size\)/);
  assert.equal(nearbySales(SALES.slice(0, 2), 3).cap, null);
  assert.equal(nearbySales([], 3).cap, null);
});

test('nearby sales: the window runs back from the newest record, not from today', () => {
  const old = { ...SALES[0], date: '2022-12-26', price: 100 };
  const edge = { ...SALES[0], date: '2022-12-27' };
  assert.deepEqual(nearbySales([...SALES, old, edge], 3).sales.at(-1)!.date, '2022-12-27');
});

test('nearby sales: with only three it is the middle one, not the dearest', () => {
  const three = [400_000, 420_000, 1_000_000].map((price, i) => ({ ...SALES[0], homes: 2, price, date: `2024-12-0${i + 1}` }));
  const v = nearbySales(three, 2);
  assert.equal(v.cap, 420_000);
  assert.equal(v.words, 'The middle one of 3 sales of houses with 2 homes was about $420,000.');
});

test('nearby sales: several houses sold together for one price aren’t counted, and one house on two rows counts once', () => {
  const lots = Array.from({ length: 5 }, (_, i) => ({ ...SALES[0], date: '2024-12-15', price: 1_500_000, address: `${i} DOCK ST` }));
  const v = nearbySales([...SALES, ...lots, SALES[3]], 3);
  assert.equal(v.cap, 660_000);
  assert.equal(v.sales.filter((s) => s.odd === 'Sold with others for one price').length, 5);
  assert.equal(v.sales.filter((s) => s.price === 900_000).length, 1);
});

test('nearby sales: one stray sale long after the rest doesn’t push them out, or make them look recent', () => {
  const v = nearbySales([{ ...SALES[0], date: '2026-12-28', price: 700_000 }, ...SALES], 3);
  assert.equal(v.cap, 700_000);
  assert.equal(v.sales.length, 7);
  assert.equal(v.newest, '2026-12-28');
  assert.equal(v.upTo, '2024-12-20');
});

// ——— where it starts ———

const said = <T>(value: T) => ({ value, source: 'listing' as const });
const facts = (o: Partial<ListingFacts> = {}): ListingFacts => ({
  address: said('12 Elm St, Newark, NJ 07105'), price: said(600_000), homes: said(3),
  units: [
    { beds: said(2), rent: said(1700), rentKind: 'current', vacant: false, lease: null },
    { beds: said(3), rent: said(3500), rentKind: 'hoped', vacant: false, lease: null },
    { beds: said(1), rent: null, rentKind: null, vacant: true, lease: null },
  ],
  utilities: said('heat'), taxes: said(9000), yearBuilt: null, condition: [], ...o,
});
const found = <T>(value: T) => ({ state: 'found' as const, value, at: 1 });
const couldnt = { state: 'couldnt' as const, why: 'It didn’t answer.', at: 1 };
const records = (o: Partial<Records> = {}): Records => ({
  place: found({ address: '12 ELM ST', town: 'NEWARK', state: 'NJ', zip: '07105', lat: 40.7, lon: -74.1 }),
  tax: found({ address: '12 ELM ST', town: 'NEWARK CITY', townCode: '0714', county: 'ESSEX', homes: 3, yearBuilt: 1905, building: null, lot: null, taxes: 9811.74, assessed: 258_000, lastSale: null }),
  sales: found(SALES), rents: found({ zip: '07105', area: 'Newark', byBeds: [1430, 1610, 1950, 2440, 2770] }),
  flood: found({ zone: 'X', highRisk: false, text: 'Low risk.' }), rate: found({ pct: 7.15, date: '2026-12-17' }), ...o,
});

test('starting numbers: real leases as they are, hoped-for rents never above the government figure, the higher tax bill', () => {
  const { numbers: n, labels } = startingNumbers(facts(), records(), DEFAULT_YOU)!;
  assert.deepEqual(n.homes.map((h) => [h.rent, h.includesUtilities]), [[1700, false], [2440, true], [1610, true]]);
  assert.equal(labels['rent:0']!.source, 'listing');
  assert.equal(labels['rent:1']!.source, 'government figure');
  assert.equal(n.utilitiesYouPayPct, 50);
  assert.equal(n.taxes, 9811.74);
  assert.match(labels.taxes!.note!, /The listing says \$9,000/);
  assert.equal(n.salesCap, 660_000);
  assert.equal(n.ratePct, 7.9);
  assert.equal(n.minDownPct, 25);
  assert.match(labels.ratePct!.note!, /7\.15% on Dec 17, 2026/);
  const low = startingNumbers(facts({ units: facts().units.map((u) => ({ ...u, rent: said(1200), rentKind: 'hoped' as const })) }), records(), DEFAULT_YOU)!;
  assert.deepEqual(low.numbers.homes.map((h) => h.rent), [1200, 1200, 1200]);
  for (const k of Object.keys(FIELDS)) assert.ok(labels[k as 'price'], `${k} says where it came from`);
});

test('starting numbers: when nothing could be looked up it still works, and says it can’t give an answer', () => {
  const none = Object.fromEntries(Object.keys(records()).map((k) => [k, couldnt])) as unknown as Records;
  const { numbers, labels } = startingNumbers(facts({ taxes: null }), { ...none, place: records().place }, DEFAULT_YOU)!;
  assert.equal(numbers.salesCap, null);
  assert.equal(numbers.taxes, 12_000);
  assert.ok(labels.taxes!.guess && labels['rent:2']!.guess && labels.ratePct!.guess);
  assert.equal(judge(numbers, labels).kind, 'cant_say');
  const away = startingNumbers(facts(), none, DEFAULT_YOU)!;
  assert.equal(away.numbers.homes[2].rent, 0, 'a New Jersey rent is never guessed for somewhere else');
  assert.equal(startingNumbers(facts({ price: null }), records(), DEFAULT_YOU), null);
});

/** The whole way from a listing and records to the answer, on 24 December 2026. */
const decide = (o: { facts?: Partial<ListingFacts>; records?: Partial<Records>; you?: Partial<YourNumbers>; kind?: string; confirmed?: boolean } = {}) => {
  const [f, r] = [facts({ price: said(520_000), utilities: said('tenants'), taxes: null, units: [2, 3, 2].map((b) => ({ beds: said(b), rent: null, rentKind: null, vacant: false, lease: null })), ...o.facts }), records(o.records)];
  const job = { facts: f, records: r, homesConfirmed: !!o.confirmed, mismatches: findMismatches(f, r, o.kind ?? '2'), ...startingNumbers(f, r, { living: false, cash: 250_000, downPct: 25, wantMonthly: 200, ...o.you })! };
  return { ...job, ...answerOf(job)! };
};
const cautions = (d: ReturnType<typeof decide>) => d.verdict.cautions.map((c) => c.text).join(' ');
const taxed = (o: Partial<TaxRecord>) => ({ tax: found({ ...(records().tax as any).value, ...o }) });

test('a sound house with real records is a yes with nothing to warn about', () => {
  const d = decide();
  assert.equal(d.verdict.title, 'Yes, at or below $621,000');
  assert.deepEqual(d.verdict.cautions, []);
});

test('a tiny tax bill is never used as it is: the sums use an estimate and the answer says so', () => {
  const d = decide({ facts: { price: said(650_000) }, records: taxed({ taxes: 900 }) });
  assert.equal(d.numbers.taxes, 13_000);
  assert.equal(d.labels.taxes!.guess, true);
  assert.match(cautions(d), /property tax is a guess\. The tax record says \$900, which is too low for a full year/);
  assert.equal(decide({ facts: { taxes: said(11_000) }, records: taxed({ taxes: 900 }) }).numbers.taxes, 11_000, 'a full bill in the listing is better than a guess');
});

test('a record that says it isn’t a house holds back a yes until they confirm it', () => {
  const v = decide({ kind: '4A' }).verdict;
  assert.equal(v.kind, 'cant_say');
  assert.match(v.why, /lists this as business property/);
  assert.equal(v.asksTown, true);
  assert.equal(decide({ kind: '4A', confirmed: true }).verdict.kind, 'yes');
});

test('a wrecked house gets no yes until the work has a price, and some work is always named', () => {
  const wreck = decide({ facts: { condition: [said('Fire damaged, needs full gut renovation'), said('No kitchens or heat')] } });
  assert.equal(wreck.verdict.kind, 'cant_say');
  assert.match(wreck.verdict.why, /“Fire damaged, needs full gut renovation” and “No kitchens or heat”, and nothing is counted/);
  assert.deepEqual(wreck.verdict.missing, ['what the work would cost']);
  assert.ok(wreck.results.highestOffer! > wreck.numbers.asking);
  assert.ok(holdsBackOffer('cant_say', wreck.results.highestOffer, wreck.numbers.asking), 'no top price above asking until it is settled');
  assert.ok(!holdsBackOffer('yes', 600_000, 500_000) && !holdsBackOffer('cant_say', 400_000, 500_000));
  const priced = { ...wreck.numbers, repairsFirst: 20_000 };
  const typed = answerOf({ ...wreck, numbers: priced, labels: relabel(wreck, priced) })!.verdict;
  assert.equal(typed.kind, 'yes');
  assert.deepEqual(typed.cautions, []);

  const worn = decide({ facts: { condition: [said('Sold as is')] } });
  assert.equal(worn.verdict.kind, 'yes');
  assert.match(cautions(worn), /says “Sold as is”, and nothing is counted for that work yet/);

  const wrecked = (s: string) => workNeeded({ condition: [said(s)] })?.wrecked ?? null;
  for (const s of ['Gut job', 'Cash only', 'vacant shell', 'needs total rehab', 'Uninhabitable', 'Smoke damage on 2nd floor', 'contractor’s special', 'must be gutted']) assert.equal(wrecked(s), true, s);
  for (const s of ['as-is', 'needs a new roof', 'Handyman delight', 'needs TLC']) assert.equal(wrecked(s), false, s);
  for (const s of ['Gut renovated in 2021', 'total gut renovation completed 2022', 'No fire damage', 'New roof', 'needs nothing', 'Fully renovated', 'No structural problems', 'No leaks']) assert.equal(wrecked(s), null, s);
  for (const s of ['Severe mold throughout', 'roof collapsed', 'Roof is missing', 'Stripped to the studs', 'structural issues']) assert.equal(wrecked(s), true, s);
  for (const s of ['Mold in the basement', 'termites', 'Foundation problems', 'Bring your architect']) assert.equal(wrecked(s), false, s);

  // Words on no list are repeated to them, never passed over in silence.
  assert.match(cautions(decide({ facts: { condition: [said('Floors slope toward the rear')] } })), /says “Floors slope toward the rear”\. If that means work, nothing is counted/);
  assert.deepEqual(decide({ facts: { condition: [said('Tenants are month to month'), said('New roof in 2021')] } }).verdict.cautions, []);
});

test('guessed rents, homes nobody counted and a failed flood map are all said with the answer', () => {
  const noRents = decide({ records: { rents: couldnt } }).verdict;
  assert.equal(noRents.kind, 'cant_say', 'all of the money coming in is a guess');
  assert.deepEqual(noRents.missing, ['the rents']);
  assert.match(cautions(decide({ records: taxed({ homes: null }) })), /doesn’t say how many homes are legal here/);
  assert.match(cautions(decide({ records: { tax: { state: 'nothing', at: 1 } } })), /No tax record matched this house, so the number of legal homes isn’t checked.*property tax is a guess/);
  assert.match(cautions(decide({ records: { flood: couldnt } })), /flood map couldn’t be checked, so nothing is counted for flood insurance/);
  assert.match(cautions(decide({ records: { sales: couldnt } })), /^Nearby sales couldn’t be looked up/);
});

test('neither the tax record nor sales: no yes, inside New Jersey or out, until the town has been asked', () => {
  const away = found({ address: '1 ELM ST', town: 'Philadelphia', state: 'PA', zip: '19103', lat: 40, lon: -75 });
  const blind = { facts: { taxes: said(9000) }, records: { tax: couldnt, sales: couldnt } };
  assert.match(decide(blind).verdict.why, /^Neither the tax record nor nearby sales could be looked up/);
  const v = decide({ ...blind, records: { ...blind.records, place: away } }).verdict;
  assert.equal(v.kind, 'cant_say');
  assert.match(v.why, /outside New Jersey/);
  const asked = decide({ ...blind, records: { ...blind.records, place: away }, confirmed: true });
  assert.equal(asked.verdict.kind, 'yes');
  assert.match(cautions(asked), /outside New Jersey, so the tax record and nearby sales weren’t checked/);
});

test('old sales can’t turn a house into "walk away" on their own, and always come with their month', () => {
  const dear = { facts: { price: said(735_000) }, you: { cash: 400_000, downPct: 40 } };
  const d = decide(dear);
  assert.equal(d.verdict.title, 'Only if they’ll take $660,000');
  assert.match(d.verdict.why, /more than nearby sales support, which is about \$660,000, going by sales up to December 2024\. Prices may have moved since then/);
  const fresh = found(SALES.map((s) => ({ ...s, date: s.date.replace('2024', '2026') })));
  assert.equal(decide({ ...dear, records: { sales: fresh } }).verdict.kind, 'walk', 'recent sales can');
  assert.equal(decide({ ...dear, you: { cash: 60_000 } }).verdict.kind, 'walk', 'and so can their cash');
});

test('living there: the bad year is the one they would have, in every kind of answer', () => {
  for (const [asking, kind] of [[480_000, 'yes'], [510_000, 'only_if'], [700_000, 'walk']] as const) {
    const n = hand({ asking, price: asking, livingIn: 0 });
    const v = judge(n, cashed);
    assert.equal(v.kind, kind);
    const r = workOut({ ...n, price: kind === 'only_if' ? 490_000 : asking }).living!;
    assert.ok(v.why.includes(`While you live there it costs you about ${usd(-r.expected.left)} a month, and about ${usd(-r.bad.left)} in a bad year.`), v.why);
  }
  assert.match(judge(hand({ asking: 510_000 }), cashed).why, /At \$490,000, about \$[\d,]+ a month is left with every home rented, and it takes about \$[\d,]+ of your cash\. In a bad year/);
});
const cashed: Labels = { ...known, cash: { source: 'you typed' } };

test('our example numbers are never called "you typed", and the answer says when they are still there', () => {
  const d = decide({ you: DEFAULT_YOU });
  assert.equal(d.labels.cash!.source, 'estimate');
  assert.match(d.verdict.why, /our example for you is \$150,000/);
  assert.match(cautions(d), /\$150,000 in cash, 25% down and \$300 left a month are our examples, not your numbers/);
  assert.equal(decide().labels.cash!.source, 'you typed');
});

test('a number they say is right becomes theirs without being changed', () => {
  const d = decide({ facts: { price: said(650_000) }, records: { ...taxed({ taxes: 900 }), rate: couldnt } });
  assert.equal(d.verdict.kind, 'cant_say');
  const labels = relabel(d, d.numbers, ['taxes', 'nonsense' as 'taxes']);
  assert.deepEqual(labels.taxes, { source: 'you typed' });
  assert.ok(!('nonsense' in labels));
  assert.notEqual(answerOf({ ...d, labels })!.verdict.kind, 'cant_say');
});

test('a rent over twice the usual one isn’t believed', () => {
  const units = facts().units.map((u, i) => (i ? u : { ...u, rent: said(24_000) }));
  const { numbers, labels } = startingNumbers(facts({ units }), records(), DEFAULT_YOU)!;
  assert.equal(numbers.homes[0].rent, 1950);
  assert.equal(labels['rent:0']!.guess, true);
  assert.ok(findMismatches(facts({ units }), records(), '2').some((m) => m.serious && /over twice as much, so the sums don’t use it/.test(m.text)));
});

test('the tax bill is never called last year’s, because the records run behind', () => {
  const { labels } = startingNumbers(facts(), records(), DEFAULT_YOU)!;
  assert.match(labels.taxes!.note!, /latest bill in the state’s records, which run behind \(the newest sale in them nearby is from December 2024\)/);
});

test('living there: they take the empty home, the loan terms follow, and typed terms stay', () => {
  const { numbers: n, labels } = startingNumbers(facts(), records(), { ...DEFAULT_YOU, living: true })!;
  assert.equal(n.livingIn, 2);
  assert.deepEqual([n.ratePct, n.minDownPct], [7.4, 5]);
  const out = moveIn(n, labels, null, { pct: 7.15, date: '2026-12-17' });
  assert.deepEqual([out.numbers.ratePct, out.numbers.minDownPct], [7.9, 25]);
  const typed = moveIn({ ...n, ratePct: 6 }, { ...labels, ratePct: { source: 'you typed' } }, null, null);
  assert.deepEqual([typed.numbers.ratePct, typed.numbers.minDownPct], [6, 25]);
  assert.equal(loanTerms(true, null).rateLabel.guess, true);
  assert.equal(governmentRent([1, 1, 1, 1, 1000], 6), 1300);
});

test('a flood zone adds insurance, and an unread flood map says so', () => {
  assert.equal(startingNumbers(facts(), records({ flood: found({ zone: 'AE', highRisk: true, text: '' }) }), DEFAULT_YOU)!.numbers.floodInsurance, 2500);
  assert.match(startingNumbers(facts(), records({ flood: couldnt }), DEFAULT_YOU)!.labels.floodInsurance!.note!, /couldn’t be checked/);
});

test('changed numbers are labelled "you typed", and loan terms that only followed a move aren’t', () => {
  const job = { ...startingNumbers(facts(), records(), DEFAULT_YOU)!, records: records() };
  const inside = moveIn(job.numbers, job.labels, 2, { pct: 7.15, date: '2026-12-17' }).numbers;
  const after = { ...inside, taxes: 11_000, homes: inside.homes.map((h, i) => (i ? h : { ...h, rent: 1800 })) };
  const labels = relabel(job, after);
  assert.equal(labels.taxes!.source, 'you typed');
  assert.equal(labels['rent:0']!.source, 'you typed');
  assert.equal(labels['rent:1']!.source, 'government figure');
  assert.equal(labels.ratePct!.source, 'estimate');
  assert.match(labels.ratePct!.note!, /live in one of the homes/);
  assert.equal(relabel(job, { ...after, homes: after.homes.slice(0, 2) })['rent:2'], undefined);
});

test('numbers from the page are checked, and the odd one out is named', () => {
  const n = hand({ salesCap: null, livingIn: 1 });
  assert.deepEqual(readNumbers({ ...n, extra: 'x' }), { numbers: n });
  const bad = (o: any) => (readNumbers({ ...n, ...o }) as { problem: string }).problem;
  assert.match(bad({ ratePct: 'high' }), /^Mortgage rate has to be a number from 0 to 20/);
  assert.match(bad({ ratePct: Infinity }), /Mortgage rate/);
  assert.match(bad({ years: 0 }), /Mortgage length/);
  assert.match(bad({ livingIn: 2 }), /which home/);
  assert.match(bad({ homes: [n.homes[0]] }), /2 to 4 homes/);
  assert.match(bad({ homes: [n.homes[0], { ...n.homes[1], rent: -1 }] }), /Rent for home 2/);
  assert.match(bad({ cases: { ...n.cases, bad: null } }), /\(bad year\)/);
  for (const junk of [null, 'x', [], {}]) assert.ok('problem' in readNumbers(junk));
});

test('money reads naturally', () => {
  assert.deepEqual([usd(1234.5), usd(-80.2), usd(-0.2), usd(1_250_000)], ['$1,235', '-$80', '$0', '$1,250,000']);
});

// ——— the spreadsheet ———

const sheetJob = (numbers: Numbers, o: Partial<SheetJob> = {}): SheetJob => ({ numbers, labels: known, records: records({ tax: couldnt }), homesConfirmed: false, facts: facts(), rules: null, against: null, mismatches: [], ...o });
/** Recalculates the sheets with the app's own spreadsheet engine, which shares no code with maths.ts. */
function recalc(sheets: SheetData[], n: Numbers) {
  const wb = createWorkbook(sheets);
  const find = (sheet: string, label: string, col = 'B') => {
    const cell = Object.entries(sheets.find((s) => s.name === sheet)!.cells).find(([a, c]) => a.startsWith('A') && c.v === label);
    assert.ok(cell, `${sheet}: ${label}`);
    return wb.value(sheet, `${col}${cell[0].slice(1)}`);
  };
  const r = workOut(n);
  const same = (sheet: string, label: string, col: string, want: number | null) => {
    const got = find(sheet, label, col);
    if (want === null) assert.equal(typeof got, 'string', `${label} ${col}`);
    else assert.ok(typeof got === 'number' && Math.abs(got - want) < 0.005, `${label} ${col}: ${got} should be ${want} for ${JSON.stringify(n)}`);
  };
  const rows = [['Rent', 'rent'], ['Empty or unpaid months', 'empty'], ['Manager', 'manager'], ['Mortgage', 'mortgage'], ['Mortgage insurance', 'mortgageInsurance'], ['Property tax', 'taxes'], ['Insurance', 'insurance'], ['Water and sewer', 'waterSewer'], ['Shared lights, and heat and electricity you pay', 'utilities'], ['Repairs', 'repairs'], ['One big repair, spread over the year', 'surprise'], ['All costs', 'costs'], ['Left over', 'left']] as const;
  CASES.forEach((c, i) => {
    for (const [label, key] of rows) {
      same('Sums', label, 'BCD'[i], r.rented[c][key]);
      if (r.living) same('Sums', label, 'EFG'[i], r.living[c][key]);
    }
    const fall = r.rented[c].rentCanFallPct;
    same('Sums', 'How far rents can fall before nothing is left', 'BCD'[i], fall === null ? null : fall / 100);
    const back = r.rented[c].yearlyReturnPct;
    same('Sums', 'A year’s money left, as a share of the cash spent', 'BCD'[i], back === null ? null : back / 100);
  });
  same('Sums', 'Loan', 'B', r.loan);
  same('Sums', 'Cash spent', 'B', r.cash.spent);
  same('Sums', 'Cash needed on day one', 'B', r.cash.total);
  same('Sums', 'Most that leaves the monthly profit you want', 'B', r.limits.profit);
  same('Sums', 'Most that your cash covers', 'B', r.limits.cash);
  same('Sums', 'Most that nearby sales support', 'B', r.limits.sales);
  same('Answer', 'Highest offer', 'B', r.highestOffer);
  same('Answer', 'Left over a month, every home rented', 'B', r.rented.expected.left);
  return wb;
}

test('the spreadsheet’s formulas agree with the page to the cent, for all sorts of houses', () => {
  for (const n of [hand(), hand({ livingIn: 0, utilitiesYouPayPct: 50 }), hand({ downPct: 100 }), hand({ downPct: 100, wantMonthly: 5000 }), ...Array.from({ length: 250 }, random)]) {
    const wb = recalc(houseSheets(sheetJob(n)), n);
    assert.equal(wb.value('Answer', 'A2'), judge(n, known).title);
  }
});

test('with nothing limiting the price, the spreadsheet’s answer is worded like the page’s', () => {
  const n = hand({ downPct: 0, minDownPct: 0, buyingCostsPct: 0, cushionMonths: 0, salesCap: null, wantMonthly: 0, ratePct: 0, mortgageInsurancePct: 0, homes: hand().homes.map((h) => ({ ...h, rent: 50_000 })) });
  assert.equal(workOut(n).highestOffer, null);
  assert.equal(createWorkbook(houseSheets(sheetJob(n))).value('Answer', 'A2'), judge(n, known).title);
});

test('changing a shaded number in the spreadsheet gives the same answer as changing it on the page', () => {
  for (let i = 0; i < 60; i++) {
    const [was, is] = [random(), random()];
    const n = { ...is, homes: was.homes.map((h, j) => ({ ...h, ...is.homes[j], beds: h.beds })), livingIn: is.livingIn === null || is.livingIn >= was.homes.length ? null : is.livingIn };
    const sheets = houseSheets(sheetJob(was));
    const target = houseSheets(sheetJob(n));
    for (const [a, c] of Object.entries(target[1].cells)) if (c.input) sheets[1].cells[a].v = c.v;
    recalc(sheets, n);
    assert.equal(createWorkbook(sheets).value('Answer', 'A2'), judge(n, known).title);
  }
});

test('the .xlsx file has live formulas, saved results, shaded inputs, and never turns outside text into a formula', async () => {
  const nasty = '= =HYPERLINK("http://evil.example","x")';
  const job = sheetJob(hand(), {
    facts: facts({ address: said(nasty) }),
    records: records({ tax: couldnt, sales: found([{ ...SALES[0], address: '+cmd|1' }, ...SALES.slice(1)]) }),
    mismatches: [{ about: 'taxes', text: nasty, serious: false }],
    rules: { town: 'Newark', limited: 'yes', ownerExempt: 'unknown', summary: nasty, quotes: [{ text: 'Rents may rise 4%.', url: 'https://www.newarknj.gov/rent', title: 'Rent', readAt: 1 }], couldnt: null },
    against: { by: 'Gemini', independent: true, reasons: [{ text: nasty, basedOn: 'taxes' }], questions: ['Who pays the water?'], inspect: ['The roof'], at: 1 },
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await houseToXlsx(job)) as any);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Answer', 'Numbers', 'Sums', 'Nearby sales', 'To check']);
  let formulas = 0;
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((cell) => {
    if (cell.type !== ExcelJS.ValueType.Formula) return;
    formulas++;
    assert.ok(!/HYPERLINK|cmd/.test(cell.formula));
    assert.ok(cell.result !== undefined && !(cell.result as any)?.error, `${ws.name}!${cell.address} ${JSON.stringify(cell.result)}`);
  })));
  assert.ok(formulas > 100);
  assert.equal(wb.getWorksheet('Answer')!.getCell('B6').result, 490_000);
  assert.equal((wb.getWorksheet('Numbers')!.getCell('B4').fill as any).fgColor.argb, 'FFFFF2CC');
});

test('changing only "You live here?" in the spreadsheet moves the loan terms, as it does on the page', () => {
  for (const living of [true, false]) {
    const d = decide({ facts: { price: said(500_000) }, you: { cash: 120_000, downPct: 5, living } });
    const sheets = houseSheets({ ...d, rules: null, against: null });
    const cells = Object.entries(sheets[1].cells).filter(([a, c]) => a.startsWith('H') && c.input);
    const to = living ? null : 0;
    cells.forEach(([, c], i) => (c.v = i === to ? 'yes' : 'no'));
    const moved = moveIn(d.numbers, d.labels, to, { pct: 7.15, date: '2026-12-17' });
    const wb = recalc(sheets, moved.numbers);
    const v = answerOf({ ...d, ...moved })!.verdict;
    assert.notEqual(v.title, answerOf(d)!.verdict.title, 'moving in or out changes the answer here');
    assert.equal(wb.value('Answer', 'A2'), v.title);
  }
});

test('the spreadsheet agrees that old sales can’t say "walk away" on their own', () => {
  const d = decide({ facts: { price: said(735_000) }, you: { cash: 400_000, downPct: 40 } });
  const sheets = houseSheets({ ...d, rules: null, against: null });
  assert.equal(createWorkbook(sheets).value('Answer', 'A2'), 'Only if they’ll take $660,000');
  const poor = houseSheets({ ...d, numbers: { ...d.numbers, cash: 60_000 }, rules: null, against: null });
  assert.equal(createWorkbook(poor).value('Answer', 'A2'), 'Walk away');
});

test('the spreadsheet says "can’t say yet" when the page does', () => {
  const job = sheetJob(hand(), { records: records({ tax: found({ ...(records().tax as any).value, homes: 1 }) }) });
  assert.equal(answerOf(job)!.verdict.kind, 'cant_say');
  assert.equal(houseSheets(job)[0].cells.A2.v, 'Can’t say yet');
  assert.equal(answerOf({ ...job, homesConfirmed: true })!.verdict.kind, 'yes');
  assert.equal(answerOf({ ...job, numbers: null }), null);
});

// ——— Home ———

test('Home shows the house that needs them first, and then the newest verdict', () => {
  const h = (id: string, status: string, updatedAt: number, title?: string) => ({ id, status, updatedAt, name: '12 Elm St', answer: title ? { title } : null }) as HouseSummary;
  const all = [h('1', 'ready', 5, 'Walk away'), h('2', 'waiting', 1), h('3', 'ready', 9, 'Yes, at or below $490,000'), h('4', 'stopped', 10)];
  assert.equal(houseToShow(all)?.id, '2');
  assert.equal(houseToShow([all[0], all[2], all[3]])?.id, '3');
  assert.equal(houseToShow([all[3]]), undefined);
  assert.deepEqual([houseLine(all[2]), houseLine(all[1])], ['Yes, at or below $490,000: 12 Elm St', 'Needs you: 12 Elm St']);
});
