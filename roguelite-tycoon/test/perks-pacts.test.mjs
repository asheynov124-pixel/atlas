// Every pact and every Brack perk does what its sentence says, plain and gilded. Then forty mad nights with all of them at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRun, step, act, view, drainEvents, serialize, deserialize, PERKS, PACTS, BACKERS, WARES, TUNE } from '../src/core/index.js';
import * as E from '../src/core/engine.js';

const BRACK = PERKS.filter(p => p.backer === 'brack');
const near = (a, b, m) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-9 + 1e-9, `${m || 'value'}: ${a} is not ${b}`);

// A stall in the middle of leg 6 with three wares, a crowd of 40, and nobody asking for anything unless told.
function shop(id, gilded = false, o = {}) {
  const s = newRun({ seed: o.seed || 'shop', vessel: o.vessel }); act(s, { type: 'coin' });
  for (let i = 0; i < 3; i++) { s.wares[i].n = 10; s.wares[i].hand = !!o.hands; }
  if (id) for (const x of [].concat(id)) { assert.ok(E.addPerk(s, x), 'no such perk ' + x); if (gilded) E.gildPerk(s, x); }
  E.startLeg(s, o.leg ?? 5);
  s.crowd = o.crowd || 40; s.leg.dur = 9e6; s.fill = 0; s.fillAuto = false; s.leg.waiting = false;
  E.setCopy(s, 1);
  drainEvents(s); return s;
}
const asks = (s, line, kind = 'plain') => { Object.assign(s.cust, { line, kind, hidden: false }); };
const wait = (s, ms) => { for (; ms > 0; ms -= 4000) step(s, Math.min(4000, ms)); };
const press = s => { wait(s, Math.max(0, s.readyAt - s.t)); assert.ok(act(s, { type: 'press' }).ok); };
const climb = (s, pos) => wait(s, Math.max(0, E.timeTo(s, s.pour, pos) - s.t));      // hold until the fill stands at pos
const release = s => { const r = act(s, { type: 'release' }); assert.ok(r.ok, r.why); return sale(s); };
const sale = s => drainEvents(s).filter(e => e.e === 'sale').find(e => e.src === 'thumb');
const pour = (s, pos, line = 6) => { asks(s, line); press(s); climb(s, pos); return release(s); };
const honest = (s, line = 1) => pour(s, line, line);
const smashIt = s => { asks(s, 6); press(s); const n = s.stats.crack; while (s.stats.crack === n) step(s, 50); act(s, { type: 'cancel' }); };
const mult = (e, label) => (e.sum.mults.find(m => m.label === label) || { x: 1 }).x;
const fired = s => s.ev.filter(e => e.e === 'perkFired');
const bottle = (s, age, ringN = 6) => { E.openShelf(s); const i = E.shelveBottle(s, { ware: 0, ringN, age }); return s.shelf.slots[i]; };
const both = f => { f(false); f(true); };
const own = (s, id) => s.perks.find(p => p.id === id).me;
// Seeds whose first perk coin lands as wanted.
const coin = (make, want) => { for (let k = 0; k < 60; k++) { const s = make('c' + k), r = want(s); if (r) return s; } assert.fail('that coin never lands that way'); };

test('every sentence keeps the house rules', () => {
  for (const p of [...PACTS, ...BRACK]) for (const [k, t] of [['text', p.text], ['gild', p.gild]]) {
    assert.ok(t && t.length <= 145, `${p.id} ${k} is ${t && t.length} long`);
    assert.ok(/\.$/.test(t) && !/[.!?]\s/.test(t), `${p.id} ${k} is one sentence`);
    assert.ok(!/[\u2013\u2014%]|slightly/.test(t), `${p.id} ${k} has a forbidden mark`);
  }
  assert.equal(new Set(PACTS.map(p => p.id)).size, PACTS.length);
  const pairs = new Set(PACTS.map(p => p.backers.slice().sort().join('+'))), ids = BACKERS.map(b => b.id);
  for (const p of PACTS) { assert.equal(p.backers.length, 2); for (const b of p.backers) assert.ok(ids.includes(b)); }
  assert.equal(pairs.size, 21, 'one for every pair of the seven');
});

// ------------------------------------------------------------------ pacts
const PROOF = {
  'pact.house_special': id => both(g => {
    const s = shop(id, g); [2, 2, 1].forEach(a => bottle(s, a));
    const e = pour(s, 6.3); assert.equal(mult(e, 'House Special'), 32);
    const left = s.shelf.slots.filter(Boolean); assert.equal(left.length, g ? 1 : 0); if (g) assert.equal(left[0].age, 2);
    const t = shop(id, g); bottle(t, 2); assert.equal(mult(pour(t, 6.3), 'House Special'), 1, 'not with places free');
    const u = shop(id, g); [9, 9, 9].forEach(a => bottle(u, a)); assert.equal(mult(pour(u, 6.3), 'House Special'), 256, 'eight years at most');
    const v = shop(id, g); [2, 2, 2].forEach(a => bottle(v, a)); assert.equal(mult(pour(v, 5), 'House Special'), 1); assert.equal(v.shelf.slots.filter(Boolean).length, 3, 'only at the brim');
  }),
  'pact.human_pyramid': id => both(g => {
    const s = shop(id, g, { crowd: 40 }), n = g ? 4 : 3;           // 3 + 9 + 27 = 39
    const e = pour(s, 6 + n + 0.3, 6); assert.equal(e.ring, 6 + n); assert.equal(e.sum.crowd, 40, 'everyone pays'); assert.equal(s.crowd, 40); assert.ok(pour(s, 6 + n + 0.3, 2)); assert.equal(s.crowd, 40, 'nor leaves over greed');
    const t = shop(id, g, { crowd: 40 }); asks(t, 6); press(t); climb(t, 6 + n + 0.6); assert.ok(t.pour); step(t, 200); assert.equal(t.pour, null); assert.equal(t.crowd, 1, 'they all leave');
    const u = shop(id, g, { crowd: 1 }); asks(u, 6); press(u); assert.equal(u.pour.crackAt < 7, !g, 'nobody to stack');
  }),
  'pact.no_glass': id => both(g => {
    const s = shop(id, g); asks(s, 6); press(s); climb(s, 6.8); step(s, 100);
    assert.equal(s.stats.crack, 1); assert.ok(s.pour && s.pour.air, 'still filling'); assert.equal(s.crowd, 40, 'nobody runs yet');
    climb(s, 9.2); const e = release(s); assert.equal(e.ring, 9); near(e.sum.ring * mult(e, 'No Glass'), 32 * 27, 'three triples'); assert.equal(s.crowd, 40);
    const t = shop(id, g); asks(t, 6); press(t); climb(t, 6.8); step(t, 100); climb(t, t.pour.crackAt); step(t, 60);
    assert.equal(!!t.pour, g, 'falls, or bounces once'); assert.equal(t.crowd < 40, !g, 'now they run'); if (g) { climb(t, 12.2); const x = release(t); near(x.sum.ring * mult(x, 'No Glass'), 32 * 729); }
    const u = shop(id, g); asks(u, 6); press(u); climb(u, 6.8); step(u, 3000); step(u, 3000); assert.equal(u.pour, null, 'it does fall in the end');
  }),
  'pact.moon_holds': id => both(g => {
    const s = shop(id, g), toll = E.tollBase(s); s.debt.owed = toll;
    const e = pour(s, 9.3); assert.equal(e.ring, 9); near(s.debt.owed, 8 * toll, 'three doublings');
    asks(s, 6); press(s); assert.equal(s.pour.crackAt > 8, g, 'ten tolls and she lets go');
    const t = shop(id, g); pour(t, 7.2); near(t.debt.owed, 0.2 * E.tollBase(t), 'from nothing she starts at a tenth');
    const u = shop(id, g); pour(u, 6.2); assert.equal(u.debt.owed, 0);
  }),
  'pact.puppet_strings': id => both(g => {
    const s = shop(id, g, { hands: true }); wait(s, 8000); assert.equal(drainEvents(s).filter(e => e.src === 'hand').length, 0, 'they do not work alone');
    asks(s, 6); press(s); climb(s, 4.2); const l = drainEvents(s).filter(e => e.e === 'sale');
    assert.deepEqual(l.map(e => e.ring), [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]); assert.deepEqual(l.map(e => mult(e, 'Strings') / (g ? 2 : 1)), l.map(e => e.ring));
  }),
  'pact.heads_or_thunder': id => both(g => {
    const slide = s => { act(s, { type: 'gesture', kind: 'side' }); };
    const mk = seed => { const s = shop(id, g, { seed }); asks(s, 6); press(s); climb(s, 6.2); return s; };
    const s = coin(mk, s => { slide(s); slide(s); return !!s.pour; });
    const m = own(s, id).n; assert.equal(m, 2); assert.equal(mult(release(s), 'Heads'), 16);
    const t = coin(mk, t => { slide(t); slide(t); return !t.pour; }); assert.ok(t.crowd === 40 && t.stats.crack === 1, 'tails breaks it');
    for (let k = 0; k < 20; k++) { const u = mk('f' + k); slide(u); if (g) assert.ok(u.pour, 'the first is heads'); }
    const v = coin(mk, v => { for (let i = 0; i < 5; i++) slide(v); return !!v.pour; }); assert.equal(own(v, id).n, 3, 'three at most');
  }),
  'pact.free_tasting': id => both(g => {
    const s = shop(id, g), b = bottle(s, 2); act(s, { type: 'sellShelf', slot: 0 }); drainEvents(s);
    for (let k = 0; k < 3; k++) {
      const c = s.crowd; asks(s, 1); press(s); climb(s, 1); act(s, { type: 'release' });
      const x = drainEvents(s).filter(e => e.src === 'echo'); assert.equal(x.length, k < 2 ? 1 : 0, 'two years, two tasters');
      if (k < 2) { near(x[0].total, b.stall * 32 * 4 * (s.crowd - (g ? 2 : 0))); assert.ok(s.crowd - c >= (g ? 3 : 1)); }
    }
  }),
  'pact.sea_glass': id => both(g => {
    const s = shop(id, g); E.openShelf(s); smashIt(s);
    const b = s.shelf.slots[0]; assert.equal(b.ringN, 6); assert.equal(b.age, g ? 3 : 0);
    bottle(s, 0); wait(s, 12000 * 14); assert.equal(s.shelf.slots[0].age, 6); assert.equal(s.shelf.slots[1].age, E.ageCap(s), 'only the sea glass');
  }),
  'pact.old_debts': id => both(g => {
    const s = shop(id, g); bottle(s, 0); s.debt.owed = 123456; assert.equal(E.ageCap(s), 6); s.debt.owed = 1e25; assert.equal(E.ageCap(s), g ? 12 : 8);
    s.debt.owed = 1e6; act(s, { type: 'borrow' }); assert.equal(s.shelf.slots[0].age, 1); s.debt.owed = 0; assert.equal(E.ageCap(s), 2);
  }),
  'pact.night_deposit': id => both(g => {
    const s = shop(id, g, { hands: true }); bottle(s, 0); bottle(s, 2); const m = s.money, v = i => E.bottleValue(s, s.shelf.slots[i]), a = v(0), b = v(1);
    s.copy.ring = 4; const pays = view(s).wares[0].hand.pays; E.handSale(s, 0); assert.equal(s.money, m, 'they do not pay you'); near(v(0), a + pays * (g ? 2 : 1)); near(v(1), b + pays * (g ? 2 : 1));
    s.shelf.slots = [null, null, null]; E.handSale(s, 0); near(s.money, m + pays, 'an empty shelf pays as usual');
  }),
  'pact.angels_share': id => both(g => {
    let heads = 0, n = 0;
    for (let k = 0; k < 80; k++) { const s = shop(id, g, { seed: 'v' + k }); bottle(s, 2); wait(s, 12100); n++; const b = s.shelf.slots[0]; if (b) { heads++; assert.equal(b.age, 4); } }
    assert.ok(g ? heads > 48 && heads < 72 : heads > 27 && heads < 53, heads + ' heads of ' + n);
    const s = coin(seed => { const s = shop(id, g, { seed }); bottle(s, 2); wait(s, 12000 * 9); return s; }, s => s.shelf.slots[0]);
    assert.equal(s.shelf.slots[0].age, 8, 'three heads and it rests');
    const y = shop(id, g); bottle(y, 0); wait(y, 11000); assert.ok(y.shelf.slots[0], 'the young are safe');
  }),
  'pact.encore': id => both(g => {
    const s = shop(id, g, { crowd: 10 }), top = g ? 5 : 3; for (let k = 0; k < 7; k++) { smashIt(s); assert.equal(s.crowd, 10 * 2 ** Math.min(top, k + 1)); }
    for (let k = 0; k < 9; k++) pour(s, 2, 4); assert.equal(s.crowd, 10 * 2 ** top, 'nine pours of patience'); pour(s, 2, 4); assert.equal(s.crowd, 10);
  }),
  'pact.split_the_bill': id => both(g => {
    const s = shop(id, g); s.debt.owed = 1000; const m = s.money; E.changeCrowd(s, -10, 'perk'); near(s.debt.owed, 750); near(s.money, m + (g ? 500 : 250));
    E.changeCrowd(s, 10, 'perk'); near(s.debt.owed, 750, 'nobody brings any');
  }),
  'pact.ovation': id => both(g => {
    const s = shop(id, g, { hands: true }); E.changeCrowd(s, 3, 'perk'); let l = drainEvents(s).filter(e => e.src === 'hand'); assert.equal(l.length, 3); assert.equal(mult(l[0], 'Ovation'), 3);
    E.changeCrowd(s, 90, 'perk'); l = drainEvents(s).filter(e => e.src === 'hand'); assert.equal(mult(l[0], 'Ovation'), g ? 15 : 5); assert.equal(l[0].ring, 6);
    const t = shop(id, g, { hands: true }); pour(t, 1, 1); assert.ok(t.stats.sales >= 4, 'an honest pour is a newcomer');
  }),
  'pact.money_on_you': id => both(g => {
    const next = s => { while (s.cust.kind !== 'bettor') E.nextCustomer(s); assert.equal(s.cust.seq % 7, 6); drainEvents(s); };
    const s = shop(id, g, { crowd: 60 }); next(s); press(s); climb(s, s.cust.line); release(s); assert.ok(s.crowd >= 120 && s.crowd <= 124);
    next(s); s.crowd = 1000; press(s); climb(s, s.cust.line); release(s); assert.ok(s.crowd >= (g ? 1250 : 1100) && s.crowd < (g ? 1255 : 1105));
    next(s); s.crowd = 100; press(s); climb(s, s.cust.line - 0.5 > 1 ? s.cust.line - 0.5 : s.cust.line + 0.6); release(s); assert.ok(s.crowd <= 50, 'a miss');
  }),
  'pact.insurance_job': id => both(g => {
    const s = shop(id, g), m = s.money, v = E.stallWorth(s) * 32 * TUNE.brimX * 40; smashIt(s); near(s.money - m, v * (g ? 12 : 5)); near(s.debt.owed, v);
  }),
  'pact.glass_hands': id => both(g => {
    const s = shop(id, g, { hands: true }); const was = E.handSale(s, 0).total / s.crowd; smashIt(s); assert.equal(s.crowd, 40, 'scares nobody'); own(s, id).n = 0; for (let k = 0; k < 9; k++) { smashIt(s); near(E.handSale(s, 0).total / s.crowd, was * (1 + Math.min(7, k + 1))); }
    s.money = 1e12; act(s, { type: 'payToll' }); assert.equal(own(s, id).n, g ? 7 : 0);
  }),
  'pact.heads_it_holds': id => both(g => {
    const x = g ? 12 : 6; let heads = 0, tosses = 0;
    for (let k = 0; k < 12; k++) {
      const s = shop(id, g, { seed: 'h' + k }); let n = 0;
      for (let j = 0; j < 6; j++) {
        const m = s.money, c = s.crowd, v = E.stallWorth(s) * 32 * TUNE.brimX * c; smashIt(s); tosses++;
        if (s.money > m) { heads++; near(s.money - m, v * x * 2 ** n); assert.ok(s.crowd >= c); n = 0; } else { n = Math.min(3, n + 1); assert.ok(s.crowd < c); }
      }
    }
    assert.ok(heads > tosses * 0.3 && heads < tosses * 0.7, heads + ' of ' + tosses);
  }),
  'pact.frightened_hands': id => both(g => {
    const s = shop(id, g, { hands: true }), ms = WARES[0].cycle; s.debt.owed = 0; assert.ok(E.handMs(s, 0) > 1e8); s.debt.owed = 12345; near(E.handMs(s, 0), ms / 5); s.debt.owed = 1e30; near(E.handMs(s, 0), ms / (g ? 20 : 10));
    s.debt.owed = 5e4; wait(s, 6000); const n = drainEvents(s).filter(e => e.e === 'sale' && e.ware === 0).length; assert.ok(n === 19 || n === 20, n + ' laps in six seconds');
  }),
  'pact.toss_the_moon': id => both(g => {
    const mk = seed => { const s = shop(id, g, { seed }); s.debt.owed = 1000; return s; }, toss = s => act(s, { type: 'perk', id }).ok;
    const s = coin(mk, s => { const m = s.money; toss(s); return s.debt.owed === 0 && s.money === m + 2000; }); s.debt.owed = 5; assert.ok(!toss(s), 'once a stretch');
    const t = coin(mk, t => { toss(t); return t.debt.owed === 2000; }); assert.equal(toss(t), g, 'tails, once more if gilded'); if (g) assert.ok(!toss(t));
    E.startLeg(t, 6); t.debt.owed = 9; assert.ok(toss(t));
  }),
  'pact.one_armed_bandits': id => both(g => {
    const s = shop(id, g, { hands: true }); let spins = 0, jacks = 0;
    for (let k = 0; k < 1300; k++) { drainEvents(s); E.handSale(s, 0); const l = drainEvents(s).filter(e => e.e === 'sale'); spins++; if (l.length > 1) { jacks++; assert.deepEqual(l.slice(1).map(e => [e.src, e.ring, e.ware]), [['hand', 6, 0], ['hand', 6, 1], ['hand', 6, 2]]); assert.equal(mult(l[1], 'Jackpot'), 3); } }
    const each = spins / jacks; assert.ok(g ? each > 5.5 && each < 9 : each > 10 && each < 17, 'every ' + each);      // 7 and 13 on paper
  }),

  // ---------------------------------------------------------------- Brack
  'brack.no_stopper': id => both(g => {
    const s = shop(id, g, { crowd: 60 }), e = pour(s, 8.3); assert.equal(e.ring, 8); assert.equal(e.sum.crowd, g ? 60 - 15 - 12 : 60 - 20 - 14); assert.equal(s.crowd, e.sum.crowd);
    const t = shop(id, g, { crowd: 5 }); asks(t, 6); press(t); wait(t, 9000); assert.equal(t.pour, null, 'alone, it bursts');
  }),
  'brack.forked': id => both(g => { const s = shop(id, g); bottle(s, 0); bottle(s, 2); pour(s, 6.3); assert.deepEqual(s.shelf.slots.map(b => b && b.age), [1, g ? 3 : 2, null]); pour(s, 4); assert.equal(s.shelf.slots[0].age, 1); }),
  'brack.second_neck': id => both(g => {
    const s = shop(id, g), side = () => act(s, { type: 'gesture', kind: 'side' }); asks(s, 6); press(s); climb(s, 6.2); side(); climb(s, 4.3); assert.equal(mult(release(s), 'Second Neck'), 4);
    asks(s, 6); press(s); climb(s, 6.2); side(); climb(s, 6.2); side(); if (g) climb(s, 3.3); assert.equal(mult(release(s), 'Second Neck'), g ? 9 : 6);
  }),
  'brack.loaded_weather': id => both(g => { const s = shop(id, g); for (let k = 0; k < 30; k++) honest(s, 1); assert.equal(mult(pour(s, 4.4, 2), 'Loaded Weather'), g ? 25 : 10); assert.equal(mult(pour(s, 4.4, 2), 'Loaded Weather'), 1); honest(s, 1); assert.equal(mult(pour(s, 4.4, 2), 'Loaded Weather'), g ? 3 : 2); }),
  'brack.last_gasp': id => both(g => { const s = shop(id, g); asks(s, 6); press(s); wait(s, s.pour.crackT - s.t - 60); assert.equal(mult(release(s), 'Last Gasp'), g ? 9 : 4); assert.equal(mult(pour(s, 6.1), 'Last Gasp'), 1); }),
  'brack.thunder_follows': id => both(g => { const s = shop(id, g); pour(s, 6.2); for (let k = 0; k < 6; k++) assert.equal(honest(s, 1).ring, k < (g ? 4 : 2) ? 6 : 1); }),
  'brack.half_full': id => both(g => { const s = shop(id, g); asks(s, 4); press(s); assert.equal(s.pour.start, 3); if (g) for (let k = 0; k < 60; k++) { E.nextCustomer(s); if (k > 1 && s.cust.line) assert.ok(s.cust.line >= 3); } }),
  'brack.storm_sits': id => both(g => {
    const s = shop(id, g); for (let k = 0; k < 3; k++) pour(s, 6.2); const c = s.crowd; assert.equal(pour(s, 1, 6).ring, 6); assert.equal(pour(s, 9, 2).ring, 6); assert.ok(s.crowd >= c, 'nobody leaves');
    wait(s, g ? 14000 : 8000); assert.equal(honest(s, 1).ring, 1);
  }),
};
for (const p of [...PACTS, ...BRACK]) test(p.id, () => {
  assert.ok(PROOF[p.id], 'has a proof');
  PROOF[p.id](p.id);
});

test('every one of them jerks its string at least once in play', () => {
  for (const p of [...PACTS, ...BRACK].filter(p => p.id !== 'brack.half_full')) {
    const s = shop(p.id, false, { hands: true, crowd: 60, seed: 'fire' }); E.openShelf(s); s.debt.owed = E.tollBase(s); s.debt.open = true; let n = 0;
    for (let k = 0; k < 40 && !n; k++) {
      if (k === 7) act(s, { type: 'borrow' });
      if (k % 5 === 4) { smashIt(s); bottle(s, 1); bottle(s, 1); } else if (k % 5 === 3) act(s, { type: 'sellShelf', slot: 0 });
      else { asks(s, k % 5 === 2 ? 1 : k === 6 ? 2 : 6, s.cust.kind); press(s); climb(s, k % 5 === 2 ? 1 : k === 6 ? s.pour.crackAt - 0.1 : 6.2); if (k % 5 === 1) act(s, { type: 'gesture', kind: 'side' }); climbOr(s, 7.2, k); if (s.pour) act(s, { type: 'release' }); }
      act(s, { type: 'perk', id: p.id }); n += fired(s).filter(e => e.id === p.id).length; drainEvents(s);
    }
    assert.ok(n, p.id + ' never fired');
  }
});
function climbOr(s, pos, k) { if (s.pour && k % 5 === 0) while (s.pour && s.pour.crackAt > pos && E.posAt(s, s.pour, s.t) < pos) step(s, 50); }

// ------------------------------------------------------------------ all at once
const dice = a => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function clean(o, path = '') {
  if (typeof o === 'number') { if (!Number.isFinite(o)) assert.fail(`${path} is ${o}`); }
  else if (typeof o === 'function') assert.fail(`${path} is a function`);
  else if (o && typeof o === 'object') for (const k in o) if (o[k] !== undefined) clean(o[k], path + '.' + k);
}
export function night(seed, ids, { gild = 0.5, looks = 40 } = {}) {
  const r = dice(seed * 7919 + 1), s = newRun({ seed: 'night' + seed, vessel: ['errand', 'errand', 'thimble', 'clerk', 'diver', 'glass'][seed % 6], tide: seed % 5 === 4 ? 12 : 0 });
  act(s, { type: 'coin' });
  for (const id of ids.slice().sort(() => r() - 0.5)) { E.addPerk(s, id); if (r() < gild) E.gildPerk(s, id); }
  let k = 0;
  for (; k < 2500 && s.phase !== 'over'; k++) {
    const x = r(), a = o => act(s, o);
    if (s.phase === 'stall') {
      if (s.leg.used > s.leg.dur * 0.8 && r() < 0.5) s.money += E.tollDue(s) * (r() < 0.9 ? 2 : 0);      // carried along, so that late legs are seen
      if (x < 0.06) a({ type: 'payToll' });
      a({ type: 'press' }); step(s, r() < 0.3 ? r() * 6000 : r() * 2400);
      if (r() < 0.3) { a({ type: 'gesture', kind: 'side' }); step(s, r() * 900); if (r() < 0.5) a({ type: 'gesture', kind: 'side' }); }
      a({ type: x < 0.2 ? 'shelve' : x < 0.22 ? 'cancel' : 'release', at: -r() * 60 });
      for (let i = 0; i < 2; i++) a({ type: 'buy', ware: Math.floor(r() * WARES.length), n: [1, 10, 'next', 'max'][Math.floor(r() * 4)] });
      a({ type: 'hire', ware: Math.floor(r() * WARES.length) });
      if (x > 0.8) a({ type: 'sellShelf', slot: Math.floor(r() * 3) });
      if (x > 0.85) a({ type: r() < 0.7 ? 'borrow' : 'repay' });
      if (s.field.length && x < 0.5) a({ type: 'gather', ids: s.field.map(f => f.id) });
      if (r() < 0.3) for (const p of s.perks) a({ type: 'perk', id: p.id });
      step(s, r() * 500);
    } else if (s.phase === 'tollResult') { if (s.lamps < 2) s.lamps = 2; a({ type: 'next' }); }
    else if (s.phase === 'draft') a({ type: 'skipDraft' });
    else if (s.phase === 'lane') { const c = E.laneChoices(s); a({ type: 'chooseStop', node: c[Math.floor(r() * c.length)] }); }
    else if (s.phase === 'stop') { const o = s.stop.options.filter(q => q.can !== false); a({ type: 'stopChoice', id: o[Math.floor(r() * o.length)].id }); }
    if (k % looks === 0) {
      clean(view(s), 'view'); const text = JSON.stringify(s); assert.ok(!/NaN|Infinity/.test(text)); clean(JSON.parse(text)); clean(s, 'state');
      const back = deserialize(serialize(s)); assert.ok(back); clean(view(back), 'again');
    }
    s.ev.length = 0;
  }
  return s;
}
test('forty nights with everything at once: no throw, no nonsense, all of it saves', () => {
  const t = process.hrtime.bigint(), ids = [...PACTS, ...BRACK].map(p => p.id); let far = 0;
  for (let i = 0; i < 40; i++) { const s = night(i, ids); clean(s, 'end'); far = Math.max(far, s.leg.i); }
  assert.equal(far, 11, 'some of them saw the last leg');
  assert.ok(Number(process.hrtime.bigint() - t) / 1e9 < 60, 'inside a minute');
});
