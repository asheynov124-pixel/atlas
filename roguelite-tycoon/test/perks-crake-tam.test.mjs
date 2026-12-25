// Crake and Tam: every sentence on a card is proved here by playing it, plain and gilded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRun, step, act, view, drainEvents, serialize, deserialize, WARES, LEGS, PERKS, PERK_BY_ID, TUNE } from '../src/core/index.js';
import * as E from '../src/core/engine.js';

const CRAKE = PERKS.filter(p => p.backer === 'crake').map(p => p.id), TAM = PERKS.filter(p => p.backer === 'tam').map(p => p.id);
const near = (a, b, why = '') => assert.ok(Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-6), `${why} got ${a}, wanted ${b}`);
const both = (name, fn) => { test(name + ' (plain)', () => fn(false)); test(name + ' (gilded)', () => fn(true)); };

// A stall in the middle of a night, holding these perks. No weather, no boss unless the leg has one, no Hands unless asked.
function stall(ids, g, { leg = 5, crowd = 40, hands = 0, money = 0, seed = 'x' } = {}) {
  const s = newRun({ seed }); act(s, { type: 'coin' });
  for (let i = 0; i <= 3; i++) { s.wares[i].n = 10; s.wares[i].hand = i < hands; }
  s.fill = 0; s.fillAuto = false; s.crowd = crowd; s.money = money;
  for (const id of [].concat(ids)) { assert.ok(E.addPerk(s, id), id); if (g) E.gildPerk(s, id); }
  E.startLeg(s, leg); s.leg.waiting = false; drainEvents(s);
  s.cust = { ...s.cust, kind: 'plain', line: 3 };
  return s;
}
const ask = (s, line, kind = 'plain') => { s.cust = { ...s.cust, kind, line }; };
const ready = s => step(s, Math.max(0, s.readyAt - s.t) + 1);
function hold(s, pos) {                       // press and fill to `pos` rings
  ready(s); assert.ok(act(s, { type: 'press' }).ok);
  const t = E.timeTo(s, s.pour, pos); while (s.pour && s.t < t - 1e-6) step(s, Math.min(1000, t - s.t));
}
const pour = (s, pos) => { hold(s, pos); return act(s, { type: 'release' }); };
const breakIt = s => { const n = s.stats.crack; ready(s); act(s, { type: 'press' }); for (let i = 0; i < 400 && s.stats.crack === n; i++) step(s, 25); assert.equal(s.stats.crack, n + 1, 'it broke'); };
const evs = (s, e, f = () => true) => drainEvents(s).filter(x => x.e === e && f(x));
const fired = (s, id) => evs(s, 'perkFired', x => x.id === id);
const lastCrack = s => s.ev.filter(x => x.e === 'crack').pop();
const mult = (s, label) => { const m = s.sum.mults.find(x => x.label === label); return m ? m.x : 1; };
const shards = s => s.field.filter(f => f.kind === 'shard').map(f => f.id);

test('sixteen cards that read well', () => {
  for (const list of [CRAKE, TAM]) {
    assert.equal(list.length, 8);
    assert.deepEqual([0, 1, 2].map(r => list.filter(id => PERK_BY_ID[id].rarity === r).length), [4, 3, 1]);
    for (const id of list) {
      const p = PERK_BY_ID[id];
      for (const t of [p.text, p.gild]) {
        assert.ok(t.length <= 130, id + ' is short');
        assert.ok(!/[—–%]|slightly/.test(t), id); assert.equal(t.match(/[.!?](\s|$)/g).length, 1, id + ' is one sentence');
      }
    }
  }
});

// ------------------------------------------------------------------ Crake
both('Good Breakage: seven shards, each in a stroke pays more', g => {
  const s = stall('crake.good_breakage', g);
  breakIt(s); const V = lastCrack(s).value; assert.ok(V > 0);
  assert.equal(shards(s).length, 7); near(s.field.reduce((a, f) => a + f.value, 0), V, 'they share what it held');
  let had = s.money; act(s, { type: 'gather', ids: shards(s) });
  near(s.money - had, V / 7 * 28, 'one stroke'); assert.equal(fired(s, 'crake.good_breakage').pop().x, 7);
  breakIt(s); const W = lastCrack(s).value; had = s.money;
  const ids = shards(s); act(s, { type: 'gather', ids: ids.slice(0, 1) }); act(s, { type: 'gather', ids: ids.slice(1) });
  near(s.money - had, W / 7 * (g ? 8 + 9 + 10 + 11 + 12 + 13 + 14 : 1 + 21), 'two strokes');
  if (!g) return;
  breakIt(s); act(s, { type: 'gather', ids: shards(s) }); assert.equal(s.perks[0].me.n, 20, 'the count stops at x20');
  breakIt(s); step(s, 5000); step(s, 1500); assert.equal(s.perks[0].me.n, 0, 'a faded shard ends it');
});
both('Thin Glass: fast, early, and people come to look', g => {
  const s = stall('crake.thin_glass', g), plain = stall([], g);
  hold(s, 3); hold(plain, 3);
  near((s.t - s.pour.t0) * 3, plain.t - plain.pour.t0, 'three times as fast');
  near(s.pour.crackAt, plain.pour.crackAt - 3, 'three rings early');
  act(s, { type: 'cancel' }); const crowd = s.crowd, had = s.money;
  breakIt(s); assert.equal(s.crowd, crowd + (g ? 10 : 5));
  near(s.money - had, g ? lastCrack(s).value : 0, 'paid to look'); assert.equal(fired(s, 'crake.thin_glass').length, 1);
});
both('Stained Glass: breaks become windows, windows pay on every sale', g => {
  const s = stall('crake.stained_glass', g), need = g ? 2 : 3, max = g ? 12 : 6;
  for (let i = 0; i < need - 1; i++) breakIt(s);
  assert.equal(s.perks[0].me.w, 0); breakIt(s); assert.equal(s.perks[0].me.w, 1);
  s.crowd = 40; pour(s, 1); assert.equal(mult(s, 'Stained Glass'), 2);
  s.wares[0].hand = true; E.handSale(s, 0); assert.equal(mult(s, 'Stained Glass'), 2, 'the Hands get it too');
  for (let i = 0; i < 30; i++) { s.leg.used = 0; breakIt(s); }
  assert.equal(view(s).perks[0].counter.n, max); pour(s, 1); assert.equal(mult(s, 'Stained Glass'), 1 + max);
});
both('In Sympathy: every Hand drops a full one', g => {
  const s = stall('crake.in_sympathy', g, { hands: 3 }); s.copy = null;
  breakIt(s);
  const ev = drainEvents(s), sales = ev.filter(x => x.e === 'sale' && x.src === 'hand');
  assert.deepEqual(sales.map(x => x.ware), [0, 1, 2]);
  for (const x of sales) near(x.total, E.handStall(s, x.ware) * 32 * 40 * (g ? 12 : 5), 'a brim');
  assert.ok(ev.some(x => x.e === 'perkFired' && x.id === 'crake.in_sympathy'));
});
both('Broken to Order: breaking is the sale', g => {
  const s = stall('crake.broken_to_order', g), k = g ? 3 : 4;
  for (let i = 0; i < 24; i++) { E.nextCustomer(s); assert.equal(s.cust.kind === 'smash', s.cust.seq % k === k - 1); }
  while (s.cust.kind !== 'smash') E.nextCustomer(s);
  let had = s.money; const crowd = s.crowd;
  breakIt(s); near(s.money - had, lastCrack(s).value * (g ? 9 : 5), 'they pay for the pieces'); assert.equal(s.crowd, crowd, 'nobody runs');
  while (s.cust.kind !== 'smash') E.nextCustomer(s);
  had = s.money; pour(s, 6); assert.equal(s.money, had, 'whole, it is worth nothing to them');
  ask(s, 3); had = s.money; pour(s, 3); assert.ok(s.money > had, 'everyone else pays as usual');
});
both('The Little Hammer: slide to smash', g => {
  const s = stall('crake.little_hammer', g);
  hold(s, 5.2); const had = s.money, crowd = s.crowd;
  act(s, { type: 'gesture', kind: 'side' });
  assert.equal(s.stats.crack, 1); assert.equal(s.pour, null); assert.equal(s.crowd, crowd);
  const base = E.stallWorth(s) * 16 * crowd; near(s.money - had, base * (g ? 2 : 1), 'five rings');
  near(s.readyAt - s.t, g ? TUNE.slideMs : TUNE.sweepMs, 'sweeping');
  assert.equal(fired(s, 'crake.little_hammer').length, 1);
  hold(s, 6.2); act(s, { type: 'gesture', kind: 'side' }); assert.equal(s.stats.crack, 2);
  const plain = stall([], g); hold(plain, 3); act(plain, { type: 'gesture', kind: 'side' }); assert.ok(plain.pour, 'without it a slide does nothing');
});
both('Mended with Gold: the bottle after a break', g => {
  const s = stall('crake.mended_with_gold', g), more = g ? 5 : 3;
  breakIt(s); ask(s, null, 'dare'); s.crowd = 40;
  hold(s, 6 + more + 2.3); assert.ok(s.pour, 'it does not break'); act(s, { type: 'release' });
  assert.equal(s.sum.ringN, 6 + more); near(s.sum.ring, 2 ** (5 + more));
  assert.ok(fired(s, 'crake.mended_with_gold').some(x => x.x === 2 ** more));
  breakIt(s);                                 // the one after that is ordinary glass, and breaks
  assert.equal(s.perks[0].me.next, true);
});
both('Butterfingers: a sale is also a break', g => {
  const s = stall(['crake.butterfingers', 'crake.good_breakage'], g), crowd = s.crowd;
  const had = s.money; pour(s, 3);
  assert.equal(s.stats.crack, g ? 2 : 1); assert.equal(s.crowd, crowd + TUNE.gainTrue, 'a true pour still pleases');
  near(s.money - had, s.sum.total, 'you are paid'); assert.equal(shards(s).length, g ? 14 : 7); near(s.field[0].value, s.sum.total / 7);
  near(s.readyAt - s.t, TUNE.sweepMs, 'you sweep up'); assert.ok(fired(s, 'crake.butterfingers').length);
  assert.ok(!PERK_BY_ID['crake.butterfingers'].needs(stall([], false)), 'not offered to someone it cannot help');
  // It works whichever card came first.
  for (const ids of [['crake.butterfingers', 'crake.mended_with_gold'], ['crake.mended_with_gold', 'crake.butterfingers']]) {
    const q = stall(ids, g); for (let i = 0; i < 3; i++) { ask(q, null, 'dare'); pour(q, i ? 9.3 : 3); if (i) assert.equal(q.sum.ringN, 9, 'every bottle after the first is gold'); }
  }
});

// ------------------------------------------------------------------ Tam
both('The Weight of It: digits of debt multiply', g => {
  const s = stall('tam.weight_of_it', g, { money: 12345 });
  assert.ok(s.debt.open); pour(s, 3); assert.equal(mult(s, 'The Weight of It'), 1, 'nothing owed, nothing gained');
  s.debt.owed = 1234567; s.money = 12345; pour(s, 3); assert.equal(mult(s, 'The Weight of It'), g ? 7 + 5 : 7);
  assert.ok(fired(s, 'tam.weight_of_it').length);
  s.debt.owed = 99; s.money = 0; E.handSale(s, 0); assert.equal(mult(s, 'The Weight of It'), 2, 'Hands too');
});
both('On the Slate: buy what you cannot afford', g => {
  const s = stall('tam.on_the_slate', g, { leg: 1 }), n = g ? 20 : 5, T = LEGS[1].toll;
  s.wares[4].n = 0; s.money = 100;
  const cost = E.rawCost(s, 1, 1); assert.ok(cost > 100); assert.ok(view(s).wares[1].can.one);
  const c = s.wares[1].n; assert.ok(act(s, { type: 'buy', ware: 1, n: 1 }).ok);
  assert.equal(s.wares[1].n, c + 1); assert.equal(s.money, 0); near(s.debt.owed, cost - 100); assert.equal(fired(s, 'tam.on_the_slate').length, 1);
  let k = 0; while (act(s, { type: 'buy', ware: 1, n: 1 }).ok && k++ < 200);
  assert.ok(s.debt.owed <= n * T && s.debt.owed + E.rawCost(s, 1, 1) > n * T, 'the slate is full at ' + n + ' tolls');
  s.debt.owed = 0; assert.ok(act(s, { type: 'hire', ware: 1 }).ok, 'Hands go on it too'); near(s.debt.owed, WARES[1].hire);
  const p = stall([], g, { leg: 1 }); assert.ok(!act(p, { type: 'buy', ware: 1, n: 1 }).ok);
});
both('Wet Ink: ten seconds after borrowing', g => {
  const s = stall('tam.wet_ink', g); pour(s, 3); assert.equal(mult(s, 'Wet Ink'), 1);
  assert.ok(act(s, { type: 'borrow' }).ok); const t = s.t;
  pour(s, 3); assert.equal(mult(s, 'Wet Ink'), g ? 12 : 5); E.handSale(s, 0); assert.equal(mult(s, 'Wet Ink'), g ? 12 : 5);
  step(s, 5000); step(s, t + 9900 - s.t); E.handSale(s, 0); assert.equal(mult(s, 'Wet Ink'), g ? 12 : 5);
  step(s, 200); E.handSale(s, 0); assert.equal(mult(s, 'Wet Ink'), 1, 'dry'); assert.equal(fired(s, 'tam.wet_ink').length, 1);
});
both('Famous for It: every new digit draws its own number', g => {
  const s = stall('tam.famous_for_it', g, { crowd: 10 }), k = g ? 2 : 1;
  s.debt.owed = 123; step(s, 100); assert.equal(s.crowd, 10 + 6 * k);
  s.debt.owed = 999; step(s, 100); assert.equal(s.crowd, 10 + 6 * k);
  s.debt.owed = 1000; step(s, 100); assert.equal(s.crowd, 10 + 10 * k);
  s.debt.owed = 0; step(s, 100); s.debt.owed = 5000; step(s, 100); assert.equal(s.crowd, 10 + 10 * k, 'an old digit is no news');
  assert.equal(fired(s, 'tam.famous_for_it').length, 2);
  const crowd = s.crowd; s.money = 1e12; act(s, { type: 'payToll' }); assert.equal(s.crowd, g ? crowd : Math.ceil(crowd * TUNE.stay));
  E.startLeg(s, 8); s.debt.owed = 0; s.perks[0].me.best = 9; E.startLeg(s, 8); assert.equal(s.perks[0].me.best, 0, 'a new act counts afresh');
});
both('Paid First: the brim now, the rest on the debt', g => {
  const s = stall('tam.paid_first', g), brim = E.stallWorth(s) * 32 * 40;
  hold(s, 3.2); act(s, { type: 'release' });                     // honest, not dead centre
  assert.equal(s.stats.honest, 1); near(s.money, brim); near(s.debt.owed, brim * 28 / 32, 'three rings of six were poured');
  s.debt.owed = 0; s.crowd = 40; ask(s, 3); pour(s, 3); assert.equal(s.stats.true, 1); near(s.debt.owed, g ? 0 : brim * 28 / 32);
  s.debt.owed = 0; ask(s, null, 'dare'); pour(s, 6.2); assert.equal(s.debt.owed, 0, 'a full pour owes nothing');
  s.money = 0; s.crowd = 40; breakIt(s); near(s.money, brim * TUNE.brimX, 'they had paid for the broken one'); near(s.debt.owed, s.money, 'and you owe it');
  s.debt.owed = 0; s.crowd = 40; ask(s, 2); pour(s, 5.2); near(s.debt.owed, brim * TUNE.brimX - brim / 2, 'greedy: the brim price is higher, and so is the slate');
  assert.ok(fired(s, 'tam.paid_first').length >= 3);
});
both("Somebody Else's: they walk into the sea with it", g => {
  const s = stall('tam.somebody_elses', g), press = () => act(s, { type: 'perk', id: 'tam.somebody_elses' });
  assert.ok(!press().ok, 'nothing to pin'); s.debt.owed = 5000; const who = s.cust.seq;
  assert.ok(press().ok); assert.equal(s.debt.owed, 0); assert.equal(s.money, g ? 5000 : 0); assert.notEqual(s.cust.seq, who);
  assert.equal(fired(s, 'tam.somebody_elses').length, 1);
  s.debt.owed = 5000; assert.ok(!press().ok, 'once an act'); E.startLeg(s, 6); assert.ok(!press().ok);
  E.startLeg(s, 8); s.debt.owed = 5000; assert.ok(press().ok, 'a new act, a new fool');
});
both('Nobody Pays: a missed toll becomes debt', g => {
  const run = leg => { const s = stall('tam.nobody_pays', g, { leg, money: 77 }); s.crowd = 1; s.leg.used = s.leg.dur - 100; s.wares.forEach(w => { w.hand = false; }); step(s, 400); return s; };
  const s = run(5); assert.equal(s.phase, 'tollResult'); assert.ok(s.result.paid); assert.equal(s.lamps, 3); assert.equal(s.money, 77, 'you keep what you hold');
  near(s.debt.owed, LEGS[5].toll * 2); assert.equal(s.pearls, g ? 3 : 0); assert.equal(fired(s, 'tam.nobody_pays').length, 1);
  const again = i => { act(s, { type: 'next' }); E.startLeg(s, i); s.money = 0; s.leg.waiting = false; s.leg.used = s.leg.dur - 100; step(s, 400); return s.result.paid; };
  assert.equal(again(6), g, g ? 'twice an act' : 'once an act'); if (g) assert.equal(again(6), false); assert.equal(again(8), true, 'a new act');
  const b = run(7); assert.equal(b.lamps, 2, 'the boss is watching'); assert.ok(!b.result.paid);
});
both('Under Water: owing more than you hold', g => {
  const s = stall('tam.under_water', g, { money: 100 }), x = g ? 20 : 8;
  pour(s, 3); assert.equal(mult(s, 'Under Water'), 1);
  s.debt.owed = 1e12; pour(s, 3); assert.equal(mult(s, 'Under Water'), x); E.handSale(s, 0); assert.equal(mult(s, 'Under Water'), x);
  s.money = 2e12; pour(s, 3); assert.equal(mult(s, 'Under Water'), 1, 'hold more than you owe and it stops');
  step(s, 100); assert.equal(fired(s, 'tam.under_water').length, 2);
});

// ------------------------------------------------------------------ builds
// The same thumb for 60 seconds, with and without a build of four, late in the night. Everything earned counts, minus what is owed.
function minute(ids, g, play) {
  const s = stall(ids, g, { leg: 9, hands: 4, seed: 'build' }); s.leg.dur = 70000;
  s.money = LEGS[9].toll * 0.01; const start = s.earned, end = s.t + 60000;
  while (s.t < end && s.phase === 'stall') play(s);
  return s.earned - start;
}
const honestThenBrim = s => { ready(s); act(s, { type: 'press' }); const p = s.pour; if (!p) return step(s, 50); const t = E.timeTo(s, p, s.cust.line || 6.2); if (t < p.crackT) { while (s.pour && s.t < t) step(s, Math.min(500, t - s.t)); act(s, { type: 'release' }); } else while (s.pour === p) step(s, 50); step(s, 200); };
const breaker = s => {
  ready(s); act(s, { type: 'press' }); const p = s.pour; if (!p) return step(s, 50);
  const t = E.timeTo(s, p, p.crackAt > 60 ? 9.2 : 99); while (s.pour === p && s.t < t) step(s, 25); if (s.pour) act(s, s.perks.some(p => p.id === 'crake.little_hammer') ? { type: 'gesture', kind: 'side' } : { type: 'release' });
  if (shards(s).length) { step(s, 350); act(s, { type: 'gather', ids: shards(s) }); }
};
const debtor = s => { const ink = s.perks.find(p => p.id === 'tam.wet_ink'); if (!ink || ink.me.until <= s.t) act(s, { type: 'borrow' }); honestThenBrim(s); };
test('four from one backer is a different game', () => {
  const base = minute([], false, honestThenBrim), show = {};
  const go = (name, ids, g, play, least) => { const x = minute(ids, g, play) / base; show[name + (g ? ' gilded' : '')] = Math.round(x); assert.ok(x > least, `${name}: x${x.toFixed(1)}`); };
  for (const g of [false, true]) {
    go('shards, windows, thin glass, gold', ['crake.good_breakage', 'crake.thin_glass', 'crake.stained_glass', 'crake.mended_with_gold'], g, breaker, 15);
    go('butterfingers', ['crake.good_breakage', 'crake.thin_glass', 'crake.mended_with_gold', 'crake.butterfingers'], g, breaker, 15);
    go('the hammer', ['crake.good_breakage', 'crake.little_hammer', 'crake.stained_glass', 'crake.mended_with_gold'], g, breaker, 15);
    go('Hands and orders', ['crake.in_sympathy', 'crake.broken_to_order', 'crake.stained_glass', 'crake.thin_glass'], g, breaker, 15);
    go('debt', ['tam.weight_of_it', 'tam.wet_ink', 'tam.paid_first', 'tam.famous_for_it'], g, debtor, 15);
    go('under water', ['tam.weight_of_it', 'tam.on_the_slate', 'tam.paid_first', 'tam.under_water'], g, debtor, 15);
  }
  console.log('# a minute of late trading, times a plain stall:', JSON.stringify(show));
});

// ------------------------------------------------------------------ fuzz
const dice = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function clean(o, path) {
  if (typeof o === 'number') assert.ok(Number.isFinite(o), `${path} is ${o}`);
  else if (o && typeof o === 'object') for (const k in o) if (o[k] !== undefined) clean(o[k], path + '.' + k);
}
test('forty nights with all sixteen at once', () => {
  const vessels = ['errand', 'thimble', 'clerk', 'diver', 'glass'], heard = new Set(); let legs = 0;
  for (let n = 0; n < 40; n++) {
    const r = dice(n * 7919 + 1), s = newRun({ seed: 'fuzz' + n, vessel: vessels[n % 5], tide: n % 13 });
    const ids = [...CRAKE, ...TAM].map(id => [r(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    act(s, { type: 'coin' }); for (const id of ids) { E.addPerk(s, id); if (r() < 0.5) E.gildPerk(s, id); }
    s.lamps = s.lampsMax = 3 + (n % 4) * 3;
    for (let k = 0; k < 1500 && s.phase !== 'over'; k++) {
      const x = r(), a = o => act(s, o);
      if (s.phase === 'stall' && n % 4 === 3 && s.leg.i % 3 === 2) { a({ type: 'buy', ware: 0, n: 'max' }); if (s.money > E.tollDue(s) * 0.5) s.money *= 0.01; step(s, r() * 4000); }   // a night spent dozing
      else if (s.phase === 'stall') {
        if (x < 0.04) a({ type: 'payToll' });
        a({ type: 'press' }); step(s, r() * 2600); if (x < 0.25) a({ type: 'gesture', kind: 'side' });
        a({ type: x > 0.9 ? 'shelve' : x > 0.88 ? 'cancel' : 'release', at: -r() * 60 });
        if (r() < 0.6 && s.field.length) a({ type: 'gather', ids: s.field.filter(() => r() < 0.8).map(f => f.id) });
        a({ type: 'buy', ware: Math.floor(r() * WARES.length), n: [1, 10, 'next', 'max'][Math.floor(r() * 4)] }); a({ type: 'hire', ware: Math.floor(r() * WARES.length) });
        if (x > 0.8) a({ type: r() < 0.7 ? 'borrow' : 'repay' }); if (x > 0.7) a({ type: 'sellShelf', slot: Math.floor(r() * 3) });
        if (r() < 0.02) a({ type: 'perk', id: 'tam.somebody_elses' });
        step(s, r() * 500);
      } else if (s.phase === 'tollResult') { legs++; a({ type: 'next' }); }
      else if (s.phase === 'draft') a({ type: 'skipDraft' });
      else if (s.phase === 'lane') { const c = E.laneChoices(s); a({ type: 'chooseStop', node: c[Math.floor(r() * c.length)] }); }
      else if (s.phase === 'stop') { const o = s.stop.options.filter(q => q.can !== false); a({ type: 'stopChoice', id: o[Math.floor(r() * o.length)].id }); }
      for (const e of drainEvents(s)) { clean(e, e.e); if (e.e === 'perkFired') heard.add(e.id); }
      if (k % 25 === 0) { clean(s, 's'); clean(JSON.parse(JSON.stringify(view(s))), 'view'); }
    }
    const back = deserialize(serialize(s)); assert.ok(back); assert.deepEqual(JSON.parse(JSON.stringify(back.perks)), JSON.parse(JSON.stringify(s.perks)));
  }
  assert.ok(legs > 200, legs + ' legs'); for (const id of [...CRAKE, ...TAM]) assert.ok(heard.has(id), id + ' was heard');
});
test('a saved night goes on exactly as it would have', () => {
  const go = cut => { let s = newRun({ seed: 'cut' }); act(s, { type: 'coin' }); for (const id of [...CRAKE, ...TAM]) E.addPerk(s, id); const r = dice(9);
    for (let k = 0; k < 40 && s.phase === 'stall'; k++) { act(s, { type: 'press' }); step(s, r() * 1500); act(s, { type: 'release' }); act(s, { type: 'gather', ids: s.field.map(f => f.id) }); act(s, { type: 'borrow' }); if (cut && k === 20) s = deserialize(serialize(s)); }
    return [s.money, s.debt.owed, s.crowd, s.perks]; };
  assert.deepEqual(go(true), go(false));
});
