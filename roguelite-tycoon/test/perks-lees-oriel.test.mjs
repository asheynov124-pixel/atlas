// Every perk of Grandmother Lees and Oriel does what its sentence says, plain and gilded, and all of them together do not break the night.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRun, step, act, view, drainEvents, serialize, deserialize, PERKS, WARES, LEGS } from '../src/core/index.js';
import * as E from '../src/core/engine.js';

const near = (a, b, why) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)), `${why || ''} ${a} is not ${b}`);
// A working stall in the middle of a long, quiet leg.
function stall(perks = [], { gild = false, hands = 0, wares = 1, crowd = 10, leg = 5 } = {}) {
  const s = newRun({ seed: 'lo' }); act(s, { type: 'coin' });
  E.startLeg(s, leg); s.leg.dur = 1e9; s.leg.waiting = false; s.weather = null;
  for (let i = 0; i < wares; i++) { s.wares[i].n = 10; s.wares[i].hand = i < hands; }
  s.crowd = crowd; s.fill = wares - 1; s.fillAuto = false;
  for (const id of perks) { assert.ok(E.addPerk(s, id), id + ' can be taken'); if (gild) E.gildPerk(s, id); }
  step(s, 50); drainEvents(s);
  return s;
}
const wait = (s, ms) => { for (let m = ms; m > 0; m -= 4000) step(s, Math.min(4000, m)); };
// One pour let go at `pos` rings. `line` is what the customer asked for (null is a dare).
function pour(s, pos, { line, how = 'release' } = {}) {
  wait(s, Math.max(0, s.readyAt - s.t));
  if (line !== undefined) E.nextCustomer(s, { line, kind: line == null ? 'dare' : 'plain' });
  const r = act(s, { type: 'press' }); if (!r.ok) return r;
  const p = s.pour; wait(s, E.timeTo(s, p, pos) - s.t);
  assert.equal(s.pour, p, 'still holding');
  return act(s, { type: how });
}
const honest = (s, n = 2) => pour(s, n + 0.2, { line: n });
const dead = (s, n = 2) => pour(s, n, { line: n });
const brim = s => pour(s, 6.3, { line: 6 });
const keep = (s, pos = 6.3) => pour(s, pos, { line: 6, how: 'shelve' });
const sales = (s, src) => drainEvents(s).filter(e => e.e === 'sale' && (!src || e.src === src));
const fired = (s, id) => s.ev.some(e => e.e === 'perkFired' && e.id === id);
const ages = s => s.shelf.slots.filter(Boolean).map(b => b.age);
const me = (s, id) => s.perks.find(p => p.id === id).me;
const both = f => { f(false); f(true); };

test('the sentences keep the house style', () => {
  for (const b of ['lees', 'oriel']) {
    const l = PERKS.filter(p => p.backer === b);
    assert.equal(l.length, 8); assert.deepEqual([0, 1, 2].map(r => l.filter(p => p.rarity === r).length), [4, 3, 1]);
    for (const p of l) {
      assert.ok(p.id.startsWith(b + '.')); assert.ok(p.text.length <= 130, `${p.id} is ${p.text.length} long`);
      for (const t of [p.text, p.gild]) { assert.ok(/^[^.]+\.$/.test(t) && !/[\u2014%]/.test(t) && !/slightly|court|judge|appeal|verdict/i.test(t), t); }
      if (b === 'lees') assert.equal(p.opens, 'shelf');
      const s = stall([p.id]); assert.ok(view(s).perks[0]); assert.ok(p.counter);
    }
  }
});

// ---------------------------------------------------------------- Grandmother Lees
test('Deep Drawers: milestones add places, up to eight; gilded, each brings a full bottle', () => both(g => {
  const s = stall(['lees.deep_drawers'], { gild: g, wares: 3 }), id = 'lees.deep_drawers';
  assert.equal(E.places(s), 3);
  s.money = 1e30; act(s, { type: 'buy', ware: 0, n: 'next' });
  assert.ok(fired(s, id)); assert.equal(E.places(s), 4); assert.equal(view(s).shelf.places, 4);
  assert.deepEqual(s.shelf.slots.filter(Boolean).map(b => b.ringN), g ? [6] : []);
  for (let i = 0; i < 9; i++) act(s, { type: 'buy', ware: 1, n: 'next' });
  assert.equal(E.places(s), 8);
  assert.equal(s.shelf.slots.filter(Boolean).length, g ? 8 : 0);
  if (!g) { for (let i = 0; i < 8; i++) keep(s); assert.equal(s.shelf.slots.filter(Boolean).length, 8); }
}));

test('Do Not Disturb: ages fast with the thumb away, not at all while pouring', () => both(g => {
  const id = 'lees.do_not_disturb', s = stall([id], { gild: g }), year = 12000 / (g ? 12 : 6);
  keep(s); wait(s, year - 100); assert.deepEqual(ages(s), [0]); wait(s, 200); assert.deepEqual(ages(s), [1]); assert.ok(fired(s, id));
  const ms = s.shelf.slots[0].ms; act(s, { type: 'press' }); wait(s, 1500);
  assert.equal(s.shelf.slots[0].ms, ms); assert.deepEqual(ages(s), [1]);
  act(s, { type: 'cancel' }); wait(s, year); assert.deepEqual(ages(s), [2]);
}));

test('Same Glass: the pour after a shelf sale is as old as the bottle', () => both(g => {
  const id = 'lees.same_glass', s = stall([id], { gild: g }), x = () => { const m = s.sum.mults.find(q => q.label === 'Same Glass'); return m ? m.x : 1; };
  honest(s); assert.equal(x(), 1);
  E.shelveBottle(s, { ringN: 3, age: 4 }); act(s, { type: 'sellShelf', slot: 0 });
  assert.equal(view(s).perks[0].counter.n, 16);
  honest(s); assert.equal(x(), 16); assert.ok(fired(s, id));
  honest(s); assert.equal(x(), g ? 16 : 1); honest(s); assert.equal(x(), g ? 16 : 1); honest(s); assert.equal(x(), 1);
  E.shelveBottle(s, { ringN: 3, age: 11 }); act(s, { type: 'sellShelf', slot: 0 }); honest(s); assert.equal(x(), 64, 'never more than x64');
}));

test('Pass It Down: the next oldest inherits, less one, up to a limit', () => both(g => {
  const id = 'lees.pass_it_down', s = stall([id], { gild: g }), top = 2 + (g ? 5 : 3);
  for (const age of [2, 1, 0]) E.shelveBottle(s, { ringN: 6, age });
  act(s, { type: 'sellShelf', slot: 2 }); assert.deepEqual(ages(s), [2, 1], 'selling a young one passes nothing on');
  E.shelveBottle(s, { ringN: 6, age: 0 });
  act(s, { type: 'sellShelf', slot: 0 }); assert.deepEqual(ages(s), [2, 0]); assert.ok(fired(s, id));
  act(s, { type: 'sellShelf', slot: 1 }); assert.deepEqual(ages(s), [1]);
  E.shelveBottle(s, { ringN: 6, age: 12 }); act(s, { type: 'sellShelf', slot: 0 }); assert.deepEqual(ages(s), [top]);
  act(s, { type: 'sellShelf', slot: s.shelf.slots.findIndex(Boolean) }); assert.deepEqual(ages(s), [], 'the last of the line leaves it to nobody');
}));

test('All In One: a full shelf melts into one bottle with the years added', () => both(g => {
  const id = 'lees.all_in_one', s = stall([id], { gild: g });
  E.shelveBottle(s, { ringN: 3, age: 2 }); E.shelveBottle(s, { ringN: 5, age: 2 }); assert.deepEqual(ages(s), [2, 2]);
  keep(s); assert.deepEqual(ages(s), [4]); assert.equal(s.shelf.slots.find(Boolean).ringN, 6, 'the deepest pour wins'); assert.ok(fired(s, id));
  E.shelveBottle(s, { ringN: 1, age: 5 }); E.shelveBottle(s, { ringN: 1, age: 5 }); assert.deepEqual(ages(s), [g ? 12 : 9]);
  const before = s.money; act(s, { type: 'sellShelf', slot: 0 });
  near(s.money - before, E.stallWorth(s) * 32 * s.crowd * Math.pow(2, g ? 12 : 9), 'sold whole');
}));

test('Vinegar: bottles grow older, then spoil ten seconds after the last year', () => both(g => {
  const id = 'lees.vinegar', s = stall([id], { gild: g }), top = g ? 7 : 5;
  keep(s); wait(s, 12000 * top + 100); assert.deepEqual(ages(s), [top]);
  wait(s, 8000); assert.deepEqual(ages(s), [top]); assert.ok(fired(s, id), 'you are warned'); assert.ok(view(s).perks[0].counter.n <= 3);
  wait(s, 2500); assert.deepEqual(ages(s), [], 'worth nothing');
  E.shelveBottle(s, { ringN: 6, age: top }); wait(s, 9000); const m = s.money; act(s, { type: 'sellShelf', slot: 0 });
  near(s.money - m, E.stallWorth(s) * 32 * s.crowd * Math.pow(2, top), 'sold in time');
  E.shelveBottle(s, { ringN: 6, age: top }); wait(s, 9000); assert.deepEqual(ages(s), [top], 'a new bottle gets its own ten seconds');
}));

test('Winter Stock: bottles left when the Moon is paid come back older at today\'s prices', () => both(g => {
  const id = 'lees.winter_stock', s = stall([id], { gild: g });
  E.shelveBottle(s, { ringN: 6, age: 1, stall: 1 }); E.shelveBottle(s, { ringN: 6, age: 9, stall: 1 });
  s.money = E.tollDue(s) * 2; assert.ok(act(s, { type: 'payToll' }).ok);
  assert.deepEqual(ages(s), g ? [6, 12] : [4, 10]); assert.ok(fired(s, id));
  for (const b of s.shelf.slots.filter(Boolean)) assert.equal(b.stall, E.stallWorth(s));
  const t = stall([id], { gild: g }); E.shelveBottle(t, { ringN: 6, age: 1 }); t.leg.dur = t.leg.used + 100; t.money = 0; wait(t, 200);
  assert.equal(t.phase, 'tollResult'); assert.deepEqual(ages(t), [1], 'not if you miss it');
}));

test('Bottomless: a sale costs a bottle one year and it stays', () => both(g => {
  const id = 'lees.bottomless', s = stall([id], { gild: g }), pay = [];
  E.shelveBottle(s, { ringN: 6, age: 2 }); const one = E.stallWorth(s) * 32 * s.crowd;
  for (let i = 0; i < 9 && s.shelf.slots[0]; i++) { const m = s.money; act(s, { type: 'sellShelf', slot: 0 }); pay.push(Math.round((s.money - m) / one)); }
  assert.deepEqual(pay, g ? [4, 2, 2, 1] : [4, 2, 1]); assert.equal(s.shelf.slots[0], null); assert.ok(fired(s, id));
}));

// ---------------------------------------------------------------- Oriel
test('The Good One: Hands keep the best pour, not the last, up to four past the brim', () => both(g => {
  const id = 'oriel.the_good_one', s = stall([id], { gild: g, hands: 1 });
  honest(s, 4); assert.equal(s.copy.ring, 4); honest(s, 2); assert.equal(s.copy.ring, 4);
  pour(s, 6.3, { line: 2 }); assert.equal(s.copy.ring, 6, 'a greedy brim counts'); honest(s, 1); assert.equal(s.copy.ring, 6); assert.ok(fired(s, id));
  s.perks.unshift({ id: 'brack.no_stopper', gilded: false, me: {} }); s.rv++; s.crowd = 1e6;
  pour(s, 13.3, { line: 2 }); assert.equal(s.copy.ring, 10);
  s.money = 1e9 + E.tollDue(s); act(s, { type: 'payToll' }); E.startLeg(s, 6); s.weather = null;
  honest(s, 2); assert.equal(s.copy.ring, g ? 10 : 2, 'forgotten at the toll unless gilded');
}));

test('All Together Now: dead centre sets every Hand off, more for each in a row', () => both(g => {
  const id = 'oriel.all_together', s = stall([id], { gild: g, hands: 3, wares: 4 }), n = [];
  for (let i = 0; i < 9; i++) { wait(s, 300); s.wares.forEach(w => { w.cyc = 0; }); drainEvents(s); dead(s, 1); n.push(sales(s, 'hand').length); }
  assert.deepEqual(n, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => 3 * Math.min(k, g ? 8 : 4)));
  dead(s, 1); assert.ok(fired(s, id)); wait(s, 300); s.wares.forEach(w => { w.cyc = 0; }); drainEvents(s); honest(s, 1); pour(s, 2.2, { line: 2 }); drainEvents(s);
  s.wares.forEach(w => { w.cyc = 0; }); dead(s, 1); assert.equal(sales(s, 'hand').length, 3, 'a near miss starts the count again');
}));

test('Twice Told: the same ring in a row sells again and again', () => both(g => {
  const id = 'oriel.twice_told', s = stall([id], { gild: g }), n = [];
  for (let i = 0; i < 12; i++) { drainEvents(s); honest(s, 2); const l = drainEvents(s).filter(e => e.e === 'sale'); n.push(l.length - 1); }
  assert.deepEqual(n, Array.from({ length: 12 }, (_, i) => Math.min(i, g ? 9 : 5)));
  honest(s, 2); const l = s.ev.filter(e => e.e === 'sale'); assert.ok(fired(s, id));
  for (const e of l) { assert.equal(e.ring, 2); assert.equal(e.src === 'thumb' || e.src === 'echo', true); }
  drainEvents(s); honest(s, 3); assert.equal(sales(s).length, 1, 'another ring breaks the run');
}));

test('Daydream: the Hands pour deeper the longer you leave the glass alone', () => both(g => {
  const id = 'oriel.daydream', s = stall([id], { gild: g, hands: 1 }), per = g ? 3000 : 4000, top = g ? 4 : 3;
  honest(s, 2); drainEvents(s); wait(s, per - 200); for (const e of sales(s, 'hand')) assert.equal(e.ring, 2);
  wait(s, 400); drainEvents(s); wait(s, 1600); assert.equal(sales(s, 'hand')[0].ring, 3);
  wait(s, per * 8); assert.ok(fired(s, id)); drainEvents(s); wait(s, 1600); assert.equal(sales(s, 'hand')[0].ring, 2 + top);
  act(s, { type: 'press' }); act(s, { type: 'cancel' }); drainEvents(s); wait(s, 1600); assert.equal(sales(s, 'hand')[0].ring, 2, 'awake');
}));

test('Again, Again: your last ten seconds play until you touch the glass', () => both(g => {
  const id = 'oriel.again_again', s = stall([id], { gild: g });
  honest(s, 2); brim(s); E.shelveBottle(s, { ringN: 5, age: 3 }); act(s, { type: 'sellShelf', slot: 0 }); const first = sales(s);
  assert.equal(first.length, 3); s.crowd = first[2].sum.crowd;
  wait(s, 2500); assert.equal(sales(s).length, 0, 'not yet'); wait(s, 9000);
  const once = s.ev.filter(e => e.e === 'sale'); assert.deepEqual(once.slice(0, 3).map(e => e.ring), [2, 6, 5]); assert.ok(once.every(e => e.src === 'echo')); assert.ok(fired(s, id));
  near(once[1].total / once[1].sum.crowd, first[1].total / first[1].sum.crowd, 'the brim pays its brim'); near(once[2].total, first[2].total, 'the old bottle too');
  drainEvents(s); wait(s, 60000); const n = sales(s).length; assert.ok(g ? n > 45 : n >= 16 && n <= 21, n + ' repeats in a minute');
  act(s, { type: 'press' }); wait(s, 300); act(s, { type: 'cancel' }); drainEvents(s); wait(s, 2500); assert.equal(sales(s).length, 0, 'a touch stops it');
}));

test('Follow My Lead: every Hand sells the ware in your bottle at its own speed', () => both(g => {
  const id = 'oriel.follow_my_lead', s = stall([id], { gild: g, hands: 4, wares: 5 });
  honest(s, 2); wait(s, 4000); assert.ok(fired(s, id)); drainEvents(s); wait(s, 30000);
  const l = sales(s, 'hand'), by = i => l.filter(e => e.ware === i);
  for (let i = 0; i < 4; i++) {
    near(by(i)[0].sum.stall, E.worthOf(s, 4) * WARES[i].grip, 'its grip on your ware');
    assert.ok(Math.abs(by(i).length - 30000 / WARES[g ? 0 : i].cycle) <= 1.5, `${WARES[i].id} made ${by(i).length} trips`);
  }
  near(view(s).wares[1].hand.pays, by(1)[0].total, 'the label is right');
  act(s, { type: 'fill', ware: 1 }); drainEvents(s); wait(s, 4000); near(sales(s, 'hand').find(e => e.ware === 0).sum.stall, E.worthOf(s, 1) * WARES[0].grip, 'follows the bottle');
}));

test('Early Retirement: no more pouring, Hands fly, until the next stretch', () => both(g => {
  const id = 'oriel.early_retirement', s = stall([id], { gild: g, hands: 2, wares: 2 });
  honest(s, 3); drainEvents(s); wait(s, 24000); const slow = sales(s, 'hand').length;
  assert.ok(act(s, { type: 'perk', id }).ok); assert.ok(fired(s, id)); assert.equal(act(s, { type: 'press' }).ok, false); assert.equal(s.pour, null);
  drainEvents(s); wait(s, 24000); const fast = sales(s, 'hand').length / slow, x = g ? 8 : 4; assert.ok(fast > x * 0.85 && fast < x * 1.15, 'x' + fast);
  assert.equal(act(s, { type: 'perk', id }).ok, false);
  s.money = E.tollDue(s); act(s, { type: 'payToll' }); E.startLeg(s, 6); assert.ok(act(s, { type: 'press' }).ok);
}));

test('Forget Me: the newest perk moves from your thumb into every Hand', () => both(g => {
  const id = 'oriel.forget_me', s = stall(['lees.same_glass', 'brack.thunder_follows', id, 'oriel.all_together'], { gild: g, hands: 2, wares: 2 });
  assert.equal(view(s).perks[2].button.label, 'Forget Thunder Follows');
  brim(s); honest(s, 2); honest(s, 2); assert.ok(act(s, { type: 'perk', id }).ok); assert.ok(fired(s, id));
  assert.ok(!s.perks.some(p => p.id === 'brack.thunder_follows'));
  s.copy = { ring: 6, verdict: 'true' }; wait(s, 4000);                          // a Hand sells a brim, so what follows it is loud
  s.copy = { ring: 2, verdict: 'honest' }; drainEvents(s); wait(s, 1900);
  assert.equal(sales(s, 'hand')[0].ring, 6, 'the Hands obey it'); assert.equal(s.sum.src, 'hand');
  brim(s); s.wares.forEach(w => { w.hand = false; }); honest(s, 2); assert.equal(s.sum.ringN, 2, 'you do not');
  assert.equal(act(s, { type: 'perk', id }).ok, g, 'a second one only when gilded');
  if (g) {
    s.wares[0].hand = true; E.shelveBottle(s, { ringN: 6, age: 3 }); act(s, { type: 'sellShelf', slot: 0 }); drainEvents(s); wait(s, 1600);
    assert.equal(sales(s, 'hand')[0].sum.mults.find(m => m.label === 'Same Glass').x, 8);
    assert.ok(deserialize(serialize(s)));
  }
}));

// ---------------------------------------------------------------- together
test('a build of four multiplies the night', () => {
  const go = perks => {
    const s = stall(perks, { hands: 9, wares: 9, crowd: 40, leg: 9 }), end = s.t + 90000; s.earned = 0;
    honest(s, 4); brim(s); if (perks.includes('oriel.early_retirement')) act(s, { type: 'perk', id: 'oriel.early_retirement' });
    while (s.t < end) {
      if (perks[0] && perks[0].startsWith('oriel')) { wait(s, 1000); continue; }
      const i = s.shelf.slots.findIndex(b => b && b.age >= E.ageCap(s));
      if (i >= 0) { act(s, { type: 'sellShelf', slot: i }); wait(s, 200); }
      else if (perks.length && E.freePlace(s) >= 0) keep(s); else if (perks.length) wait(s, 300); else honest(s, 4);
    }
    return s.earned;
  };
  const base = go([]);
  const lees = go(['lees.do_not_disturb', 'lees.vinegar', 'lees.bottomless', 'lees.same_glass']), oriel = go(['oriel.the_good_one', 'oriel.follow_my_lead', 'oriel.early_retirement', 'oriel.daydream']);
  assert.ok(lees > base * 20, 'Lees x' + lees / base); assert.ok(oriel > base * 20, 'Oriel x' + oriel / base);
  assert.ok(lees < base * 1e5 && oriel < base * 1e5, 'and not without limit');
});

const dice = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function clean(o, path = '') {
  if (typeof o === 'number') assert.ok(Number.isFinite(o), `${path} is ${o}`);
  else if (typeof o === 'function') assert.fail(`${path} is a function`);
  else if (o && typeof o === 'object') for (const k in o) clean(o[k], path + '.' + k);
}
test('forty wild nights holding everything at once', () => {
  const t0 = Date.now(), mine = PERKS.filter(p => p.backer === 'lees' || p.backer === 'oriel').map(p => p.id), seen = new Set(); let deep = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = dice(seed), s = newRun({ seed: 'lo' + seed, vessel: ['errand', 'thimble', 'clerk', 'diver', 'glass'][seed % 5], tide: seed % 13 }), a = o => act(s, o);
    a({ type: 'coin' });
    const order = mine.concat('brack.thunder_follows', 'brack.loaded_weather', 'brack.no_stopper').map(id => [r(), id]).sort((x, y) => x[0] - y[0]);
    for (const [, id] of order) { E.addPerk(s, id); if (r() < 0.5) E.gildPerk(s, id); }
    for (let k = 0; k < 420 && s.phase !== 'over'; k++) {
      for (const e of s.ev) if (e.e === 'perkFired') seen.add(e.id);
      const x = r();
      if (s.phase === 'stall') {
        if (r() < 0.02) s.money += LEGS[s.leg.i].toll * r() * 30;
        if (E.tollDue(s) <= s.money && x < 0.08) a({ type: 'payToll' });
        a({ type: 'press' }); step(s, r() * 2400); a({ type: x < 0.35 ? 'shelve' : x < 0.38 ? 'cancel' : 'release', at: -r() * 60 });
        a({ type: 'buy', ware: Math.floor(r() * WARES.length), n: [1, 10, 'next', 'max'][Math.floor(r() * 4)] }); a({ type: 'hire', ware: Math.floor(r() * WARES.length) });
        if (x < 0.2) a({ type: 'fill', ware: Math.floor(r() * WARES.length) });
        for (let i = 0; i < 8; i++) if (r() < 0.15) a({ type: 'sellShelf', slot: i });
        for (const p of view(s).perks) if (p.button && p.button.ready && r() < 0.03) a({ type: 'perk', id: p.id });
        step(s, r() < 0.12 ? 5000 : r() * 700);
      } else if (s.phase === 'tollResult') a({ type: 'next' });
      else if (s.phase === 'draft') a({ type: 'skipDraft' });
      else if (s.phase === 'lane') { const c = view(s).lane.choices; a({ type: 'chooseStop', node: c[Math.floor(r() * c.length)] }); }
      else if (s.phase === 'stop') { const o = view(s).stop.options.filter(q => q.can !== false); a({ type: 'stopChoice', id: o[Math.floor(r() * o.length)].id }); }
      if (k % 20 === 0) { drainEvents(s); clean(s, 's'); clean(view(s), 'v'); const back = deserialize(serialize(s)); assert.ok(back); assert.deepEqual(back.perks, JSON.parse(JSON.stringify(s.perks))); }
    }
    deep = Math.max(deep, s.leg.i);
  }
  assert.deepEqual(mine.filter(id => !seen.has(id)), [], 'every one of them did something');
  console.log('# deepest leg', deep, 'ms', Date.now() - t0); assert.ok(deep >= 4, 'some nights get somewhere: ' + deep); assert.ok(Date.now() - t0 < 50000, 'quick enough');
});
