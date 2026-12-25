// Pim and Odd, and the Hare: every sentence proved by playing it, plain and gilded, then forty monkeys holding the lot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRun, step, act, view, drainEvents, serialize, deserialize, PERKS, WARES, LEGS } from '../src/core/index.js';
import * as E from '../src/core/engine.js';

const MINE = PERKS.filter(p => p.backer === 'pimodd' || p.backer === 'hare');
const near = (a, b, m) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${m || ''} got ${a}, wanted ${b}`);
// A plain stall on leg `leg` with these perks. 'id*' is gilded.
function stall(ids, { leg = 1, crowd = 20, seed = 'ph', vessel, tide } = {}) {
  const s = newRun({ seed, vessel, tide }); act(s, { type: 'coin' });
  s.crowd = crowd; E.startLeg(s, leg);
  for (const id of [].concat(ids)) { const k = id.replace('*', ''); assert.ok(E.addPerk(s, k), k); if (id.endsWith('*')) assert.ok(E.gildPerk(s, k)); }
  s.leg.dur = 600000; s.crowd = crowd; drainEvents(s);
  return s;
}
const store = (s, id) => s.perks.find(p => p.id === id).me;
const fired = (s, id) => drainEvents(s).filter(e => e.e === 'perkFired' && e.id === id).length;
const press = (s, id) => act(s, { type: 'perk', id });
const button = (s, id) => view(s).perks.find(p => p.id === id).button;
const counter = (s, id) => view(s).perks.find(p => p.id === id).counter;
// One pour for a customer who asked for `line`, let go at height `to`. Clear of the handbell unless `bell`.
function pour(s, line, to, { type = 'release', wait = 0 } = {}) {
  s.cust.line = line; s.cust.kind = line ? 'plain' : 'dare'; s.cust.hidden = false;
  if (s.readyAt > s.t) step(s, s.readyAt - s.t);
  if (wait) step(s, wait);
  assert.ok(act(s, { type: 'press' }).ok, 'press');
  const p = s.pour, t = to === 'tap' ? p.t0 + 60 : E.timeTo(s, p, to);
  step(s, t - s.t); s.sum = null;
  const r = act(s, { type }); assert.ok(r.ok, r.why);
  return { verdict: r.verdict, sum: s.sum, crowd: s.crowd };
}
const mult = (r, label) => { const m = r.sum.mults.find(x => x.label === label); return m ? m.x : 1; };

test('the sixteen: shape, words, rarity', () => {
  assert.equal(MINE.length, 16);
  for (const b of ['pimodd', 'hare']) assert.deepEqual([0, 1, 2].map(r => MINE.filter(p => p.backer === b && p.rarity === r).length), [4, 3, 1]);
  for (const p of MINE) for (const t of [p.text, p.gild]) {
    assert.ok(t.length <= 130, p.id + ' is ' + t.length); assert.ok(!/[\u2013\u2014%]|slightly/.test(t), p.id);
    assert.equal(t.trim().split(/[.!?](?:\s|$)/).filter(Boolean).length, 1, p.id + ' is one sentence');
  }
});

// ------------------------------------------------------------------ Pim and Odd
test('Any Measure Is Honest', () => {
  const id = 'pimodd.any_measure';
  assert.equal(pour(stall([]), 4, 'tap').verdict, 'under');
  let s = stall(id), r = pour(s, 4, 'tap');
  assert.equal(r.verdict, 'honest'); assert.equal(r.crowd, 21); assert.equal(r.sum.ringN, 1); assert.equal(fired(s, id), 1);
  assert.equal(pour(s, 4, 2).verdict, 'under', 'a slow pour is still judged');
  s = stall(id + '*'); r = pour(s, 4, 'tap'); assert.equal(r.sum.ringN, 4); assert.equal(r.verdict, 'honest');
});
test('Word Gets Round', () => {
  const id = 'pimodd.word_gets_round';
  let s = stall(id); assert.equal(pour(s, 5, 5.2).crowd, 25); assert.equal(fired(s, id), 1);
  assert.equal(pour(s, 1, 1.2).crowd, 26);
  s = stall(id + '*'); assert.equal(pour(s, 5, 5.2).crowd, 36);
  s = stall(id); assert.ok(pour(s, 2, 6.2).crowd < 20, 'greed still costs');
});
test('Pay It Forward', () => {
  const id = 'pimodd.pay_it_forward';
  let s = stall(id); assert.equal(pour(s, 4, 4).sum.ring, 8);
  assert.equal(counter(s, id).n, 4);
  assert.equal(pour(s, 2, 2).sum.ring, 2 + 8); assert.equal(fired(s, id), 1);
  assert.equal(pour(s, 2, 2).sum.ring, 2, 'same ring twice');
  s = stall(id + '*'); for (const n of [5, 4, 3]) pour(s, n, n);
  assert.equal(pour(s, 2, 2).sum.ring, 2 + 4 + 8 + 16);
});
test('On the Bell', () => {
  const id = 'pimodd.on_the_bell';
  const at = (s, when) => { while ((s.t % 2000) !== when) step(s, 10); s.cust.line = 1; s.readyAt = s.t; act(s, { type: 'press' }); act(s, { type: 'release' }); return mult({ sum: s.sum }, 'On the Bell'); };
  let s = stall(id);
  assert.equal(at(s, 0), 5); assert.equal(fired(s, id), 1);
  assert.equal(at(s, 140), 5); assert.equal(at(s, 1000), 1); assert.equal(at(s, 1870), 5);
  drainEvents(s); step(s, 4000); assert.equal(drainEvents(s).filter(e => e.e === 'bell').length, 2);
  assert.ok(counter(s, id).n > 0 && counter(s, id).n <= 2);
  s = stall(id + '*'); assert.equal(at(s, 1000), 5); assert.equal(at(s, 500), 1);
});
test('Elbows', () => {
  const id = 'pimodd.elbows';
  let s = stall(id, { crowd: 32 }), r = pour(s, 4, 'tap');
  assert.equal(r.sum.ringN, 4); assert.equal(r.crowd, 31); assert.equal(fired(s, id), 1);
  assert.equal(pour(s, 2, 2).sum.ringN, 2, 'only taps');
  s = stall(id, { crowd: 500 }); r = pour(s, 4, 'tap'); assert.equal(r.sum.ringN, 6);
  s = stall(id, { crowd: 9 }); r = pour(s, 4, 'tap'); assert.equal(r.sum.ringN, 1); assert.equal(r.crowd, 9, 'no elbow, no shove');
  s = stall(id + '*', { crowd: 32 }); assert.equal(pour(s, 4, 'tap').crowd, 32);
});
test('One Breath', () => {
  const id = 'pimodd.one_breath';
  const breath = (s, n) => {
    const xs = []; s.cust.line = 1; act(s, { type: 'press' });
    for (let i = 0; i <= n; i++) {
      s.cust.line = 1; step(s, E.timeTo(s, s.pour, 1) - s.t);
      const crowd = s.crowd; act(s, i < n ? { type: 'gesture', kind: 'side' } : { type: 'release' });
      assert.equal(s.crowd, crowd + 2, 'served honestly'); assert.equal(!!s.pour, i < n, 'thumb still down');
      xs.push(mult({ sum: s.sum }, 'One Breath'));
    }
    return xs;
  };
  let s = stall(id); assert.deepEqual(breath(s, 9), [1, 2, 3, 4, 5, 6, 7, 8, 8, 8]); assert.equal(fired(s, id), 9);
  step(s, 300); assert.deepEqual(breath(s, 1), [1, 2], 'letting go ends the breath');
  s = stall(id); s.cust.line = 1; act(s, { type: 'press' }); for (let i = 0; i < 50; i++) act(s, { type: 'gesture', kind: 'side' });
  assert.equal(s.stats.sales, 0, 'a twitch serves nobody');
  s = stall(id); breath(s, 0); step(s, 300); act(s, { type: 'press' }); s.cust.line = 1; step(s, E.timeTo(s, s.pour, 1) - s.t); act(s, { type: 'gesture', kind: 'side' });
  s.cust.line = 1; step(s, E.timeTo(s, s.pour, 3) - s.t); act(s, { type: 'gesture', kind: 'side' }); s.cust.line = 1;
  assert.equal(store(s, id).n, 0, 'greed spoils the breath');
  s = stall(id + '*'); assert.equal(Math.max(...breath(s, 25)), 20);
});
test('Bad Manners', () => {
  const id = 'pimodd.bad_manners';
  let s = stall(id); assert.equal(pour(s, 2, 6.2).crowd, 25); assert.equal(fired(s, id), 1);
  assert.equal(pour(s, 2, 2).crowd, 20); step(s, 3000); assert.equal(s.crowd, 20, 'nobody left, so nobody trickles back');
  s = stall(id + '*'); assert.equal(pour(s, 2, 6.2).crowd, 32); assert.equal(pour(s, 5, 6.2).crowd, 37, 'never fewer than five');
});
test('The Parade', () => {
  const id = 'pimodd.the_parade';
  let s = stall(id, { crowd: 39 }); assert.equal(button(s, id).ready, false); assert.equal(press(s, id).ok, false);
  s.crowd = 60; assert.ok(press(s, id).ok); assert.equal(press(s, id).ok, false, 'one at a time');
  let r = pour(s, 1, 'tap'); assert.equal(r.sum.ringN, 6); assert.equal(mult(r, 'The Parade'), 3); assert.ok(fired(s, id) >= 2);
  step(s, 5000); step(s, 5000); assert.equal(s.crowd, 1, 'everyone went home'); assert.equal(pour(s, 1, 'tap').sum.ringN, 1);
  s = stall(id + '*', { crowd: 60 }); press(s, id); assert.equal(pour(s, 1, 'tap').sum.ringN, 6);
  step(s, 5000); step(s, 5000); s.crowd = 60; press(s, id); assert.equal(pour(s, 1, 'tap').sum.ringN, 7);
  s.money = 1e9; act(s, { type: 'payToll' }); assert.equal(s.crowd, 1, 'you cannot pay your way out of a parade');
});

// ------------------------------------------------------------------ the Hare
test('Wrong Bottle', () => {
  const id = 'hare.wrong_bottle';
  for (const [k, want] of [[id, 0.25], [id + '*', 0.5]]) {
    const s = stall(k); s.wares[1].n = 3; let hot = 0; const N = 600;
    for (let i = 0; i < N; i++) {
      const v = view(s), was = store(s, id).hot; assert.equal(v.bottle.ware, was ? 2 : 0, 'you see it before you pour');
      s.leg.used = 0; const r = pour(s, 1, 'tap'); assert.equal(mult(r, 'Wrong Bottle'), was ? 8 : 1); if (was) { hot++; assert.equal(r.sum.ware, 2); }
    }
    assert.ok(Math.abs(hot / N - want) < 0.06, k + ' ' + hot / N); assert.equal(fired(s, id) > 0, true);
  }
  const s = stall(id); E.openShelf(s); store(s, id).hot = true; const w = E.stallWorth(s);
  pour(s, 2, 3, { type: 'shelve' }); near(s.shelf.slots[0].stall, w * 8, 'corked');
});
test('Dead Centre or Dust', () => {
  const id = 'hare.dust';
  let s = stall(id), r = pour(s, 3, 3); assert.equal(r.verdict, 'true'); assert.equal(mult(r, 'Dead Centre'), 5); assert.equal(fired(s, id), 1);
  r = pour(s, 3, 3.2); assert.equal(r.verdict, 'honest'); assert.equal(r.sum.total, 0); assert.ok(s.crowd > 20, 'they still queue');
  assert.ok(pour(s, 3, 6.2).sum.total > 0, 'greed is not his business');
  s = stall(id + '*'); const xs = []; for (let i = 0; i < 12; i++) xs.push(mult(pour(s, 3, 3), 'Dead Centre'));
  assert.deepEqual(xs, [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 50, 50]);
  pour(s, 3, 3.2); assert.equal(mult(pour(s, 3, 3), 'Dead Centre'), 5, 'a miss starts again');
});
test('Ahead of the Tide', () => {
  const id = 'hare.ahead';
  const go = (k, used) => { const s = stall(k, { crowd: 80 }); s.leg.waiting = false; s.leg.used = s.leg.dur * used; s.money = 1e9; act(s, { type: 'payToll' }); return s; };
  assert.equal(go([], 0.4).crowd, 20);
  let s = go(id, 0.4); assert.equal(s.crowd, 80); assert.equal(fired(s, id), 1);
  assert.equal(go(id, 0.6).crowd, 20, 'too late'); assert.equal(go(id + '*', 0.4).crowd, 120); assert.equal(go(id + '*', 0.6).crowd, 20);
});
test('Pawned Watch', () => {
  const id = 'hare.pawned_watch';
  let s = stall(id); assert.equal(press(s, id).ok, false, 'the clock is not running yet'); pour(s, 2, 2);
  let left = E.timeLeft(s); assert.ok(press(s, id).ok); near(E.timeLeft(s), left - 10000); assert.equal(press(s, id).ok, false, 'one at a time');
  assert.equal(mult(pour(s, 2, 2), 'Pawned Watch'), 12); assert.equal(mult(pour(s, 2, 2), 'Pawned Watch'), 1); assert.ok(fired(s, id) >= 2);
  press(s, id); pour(s, 2, 2, { type: 'cancel' }); act(s, { type: 'press' }); step(s, 4000); assert.equal(s.stats.crack, 1); assert.equal(store(s, id).n, 0, 'broken, and the time is gone');
  s = stall(id + '*'); pour(s, 2, 2); for (let i = 0; i < 3; i++) assert.ok(press(s, id).ok); assert.equal(mult(pour(s, 2, 2), 'Pawned Watch'), 36);
  s.leg.dur = s.leg.used + 32500; let k = 0; while (press(s, id).ok) k++; assert.equal(k, 3); assert.ok(E.timeLeft(s) > 0, 'never burns the last of it');
});
test('Call It', () => {
  const id = 'hare.call_it'; let won = 0; const N = 300;
  for (let i = 0; i < N; i++) {
    const s = stall(i % 2 ? id + '*' : id, { seed: 'toss' + i }), due = E.tollDue(s), m = s.money;
    assert.ok(press(s, id).ok); assert.equal(press(s, id).ok, false, 'one toss a toll');
    const g = drainEvents(s).find(e => e.e === 'gamble'); assert.equal(g.odds, 0.5);
    if (g.won) { won++; assert.equal(E.tollDue(s), 1); near(s.money - m, i % 2 ? due : 0); continue; }
    assert.equal(E.tollDue(s), due * 2);
    s.money = 1e9; act(s, { type: 'payToll' }); E.startLeg(s, 2); drainEvents(s);
    assert.equal(E.tollDue(s), LEGS[2].toll, 'back to the usual'); assert.match(button(s, id).label, /certain/);
    press(s, id); const h = drainEvents(s).find(e => e.e === 'gamble'); assert.equal(h.odds, 1); assert.ok(h.won);
  }
  assert.ok(Math.abs(won / N - 0.5) < 0.1, 'the odds are real: ' + won / N);
  const s = stall(id, { leg: 11 }); assert.equal(press(s, id).ok, false, 'not the last one');
});
test('Under a Cup', () => {
  const id = 'hare.under_a_cup';
  for (const [k, n] of [[id, 8], [id + '*', 4]]) {
    const s = stall(k), gaps = []; let gap = 0;
    for (let i = 0; i < 400; i++) {
      s.leg.used = 0; assert.ok(counter(s, id).n <= n);
      act(s, { type: 'press' }); s.cust.line = 6; step(s, 100); assert.ok(!E.quote(s, { src: 'thumb', ringN: 6, verdict: 'true' }).mults.some(m => m.label === 'Under a Cup'), 'no peeking'); act(s, { type: 'cancel' });
      const r = pour(s, 6, 6.2); gap++; if (mult(r, 'Under a Cup') === 25) { gaps.push(gap); gap = 0; }
    }
    assert.equal(Math.max(...gaps), n); assert.equal(Math.min(...gaps), 1);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length; assert.ok(Math.abs(mean - (n + 1) / 2) < 0.7, 'evenly hidden: ' + mean);
    assert.ok(fired(s, id) > 0);
    const left = counter(s, id).n; pour(s, 2, 2); assert.equal(counter(s, id).n, left, 'only brims lift a cup');
  }
});
test('Another Way Round', () => {
  const id = 'hare.way_round';
  const walk = (k, seed, use) => {
    const s = stall(k, { seed }); s.money = 1e9; act(s, { type: 'payToll' }); act(s, { type: 'next' });
    let guard = 0, stops = [], rows = new Set(); if (s.phase === 'draft') act(s, { type: 'skipDraft' });
    assert.equal(s.phase, 'lane'); const n = E.laneChoices(s).length;
    if (use) { assert.equal(button(s, id).ready, n > 1); press(s, id); }
    while (s.phase !== 'stall' && guard++ < 40) {
      if (s.phase === 'lane') { const c = E.laneChoices(s)[0]; assert.ok(!stops.includes(c)); stops.push(c); rows.add(c.split('.')[0]); act(s, { type: 'chooseStop', node: c }); }
      else if (s.phase === 'draft') act(s, { type: 'skipDraft' });
      else act(s, { type: 'stopChoice', id: s.stop.options.filter(o => o.can !== false).pop().id });
    }
    assert.equal(s.phase, 'stall'); assert.equal(s.leg.i, 2); assert.equal(rows.size, 1);
    return { s, n, stops: stops.length, due: E.tollDue(s) / (LEGS[2].toll * s.leg.tollX) };
  };
  let three = 0;
  for (let i = 0; i < 30; i++) {
    const a = walk(id, 'way' + i, true), b = walk(id + '*', 'way' + i, true), z = walk(id, 'way' + i, false), wx = a.s.weather && a.s.weather.id === 'two' ? 0.67 : 1;
    assert.equal(z.stops, 1); assert.equal(a.stops, Math.min(2, a.n)); assert.equal(b.stops, b.n); if (b.n > 2) three++;
    near(a.due, 2 * wx); near(z.due, z.s.weather && z.s.weather.id === 'two' ? 0.67 : 1); near(b.due, 2 * (b.s.weather && b.s.weather.id === 'two' ? 0.67 : 1));
    assert.ok(drainEvents(a.s).some(e => e.e === 'perkFired' && e.id === id));
    a.s.money = 1e9; act(a.s, { type: 'payToll' }); E.startLeg(a.s, 3); assert.equal(E.tollDue(a.s) >= LEGS[3].toll * 1.9, false, 'only the next toll');
  }
  assert.ok(three > 3);
});
test('Let It Ride', () => {
  const id = 'hare.let_it_ride';
  for (const [k, cap] of [[id, 10], [id + '*', 25]]) {
    const s = stall(k); let pot = 0; assert.equal(press(s, id).ok, false);
    for (let i = 1; i <= cap + 3; i++) { pot += pour(s, 3, 3).sum.total; assert.equal(counter(s, id).n, Math.min(cap, i)); }
    assert.ok(fired(s, id) > cap); const m = s.money; assert.ok(press(s, id).ok); near(s.money - m, pot * cap); assert.equal(press(s, id).ok, false, 'taken once');
    pour(s, 3, 3); assert.ok(button(s, id).ready); pour(s, 3, 6.2); assert.equal(button(s, id).ready, false, 'greed empties it');
    pour(s, 3, 3); act(s, { type: 'press' }); step(s, 10); step(s, 900); step(s, 4000); assert.equal(s.stats.crack, 1); assert.equal(button(s, id).ready, false, 'so does a crack');
  }
});

// ------------------------------------------------------------------ together
// One stretch of 80 seconds on the Moon's own clock, then what it earned. Buttons are pressed when a sensible hand would.
function stretch(ids, thumbOf) {
  const s = stall(ids, { crowd: 5 }), has = id => ids.some(x => x.replace('*', '') === id); s.leg.dur = 80000; let k = 0;
  while (s.phase === 'stall' && E.timeLeft(s) > 2500) {
    if (s.readyAt > s.t) step(s, s.readyAt - s.t); step(s, 120); if (s.pour) act(s, { type: 'cancel' });
    if (has('pimodd.the_parade') && s.crowd >= 60 && E.timeLeft(s) > 10500) press(s, 'pimodd.the_parade');
    if (has('hare.pawned_watch') && s.crowd > 25) press(s, 'hare.pawned_watch');
    thumbOf(s, k++);
  }
  if (has('hare.let_it_ride')) press(s, 'hare.let_it_ride');
  return s.earned;
}
const until = (s, pos) => step(s, Math.max(0, E.timeTo(s, s.pour, pos) - s.t));
const drum = s => { act(s, { type: 'press' }); step(s, 60); act(s, { type: 'release' }); };
const brims = s => { act(s, { type: 'press' }); until(s, 6.2); act(s, { type: 'release' }); };
// Good but human: two in three dead centre, every third small order pushed to the brim (never when a pot is riding).
const steady = (s, k) => {
  act(s, { type: 'press' }); const line = s.cust.line, dear = s.perks.some(p => p.me.hot || (p.id === 'hare.pawned_watch' && p.me.n)), pot = s.perks.some(p => p.id === 'hare.let_it_ride');
  until(s, line == null || dear || (!pot && k % 3 === 0 && line < 4) ? 6.2 : line + (k % 3 === 1 ? 0.18 : 0)); act(s, { type: 'release' });
};
const breath = s => {
  act(s, { type: 'press' });
  for (let i = 0; i < 9 && s.pour; i++) { until(s, s.cust.line || 6.2); if (s.phase !== 'stall') return; act(s, i < 8 ? { type: 'gesture', kind: 'side' } : { type: 'release' }); }
};
test('four from one table is a different game', () => {
  const base = stretch([], steady), x = (ids, how) => stretch(ids, how) / base, P = 'pimodd.', H = 'hare.';
  const built = {
    drum: x([P + 'any_measure', P + 'word_gets_round', P + 'elbows', P + 'on_the_bell'], drum),
    march: x([P + 'any_measure', P + 'word_gets_round', P + 'the_parade', P + 'on_the_bell'], drum),
    breath: x([P + 'one_breath', P + 'word_gets_round', P + 'pay_it_forward', P + 'on_the_bell'], breath),
    bets: x([H + 'wrong_bottle', H + 'dust', H + 'under_a_cup', H + 'pawned_watch'], steady),
    ride: x([H + 'let_it_ride', H + 'dust', H + 'wrong_bottle', H + 'under_a_cup'], (s, k) => { act(s, { type: 'press' }); until(s, s.cust.line || 6.2); act(s, { type: 'release' }); }),
  };
  if (process.env.SHOW) {
    console.log(built); const G = l => l.map(q => q + '*');
    console.log('all gilded: drum', x(G([P + 'any_measure', P + 'word_gets_round', P + 'elbows', P + 'on_the_bell']), drum), 'march', x(G([P + 'any_measure', P + 'word_gets_round', P + 'the_parade', P + 'elbows']), drum), 'drum that rides', x([P + 'any_measure', P + 'word_gets_round', P + 'elbows', H + 'let_it_ride'], drum), 'cups on parade', x([P + 'any_measure', P + 'word_gets_round', P + 'the_parade', H + 'under_a_cup'], drum));
    const f = v => ('x' + v.toFixed(1)).padStart(8);
    console.log(' '.repeat(28) + '  steady  gilded    drum    brim  breath');
    for (const p of MINE) console.log(p.id.padEnd(28) + [x([p.id], steady), x([p.id + '*'], steady), x([P + 'any_measure', p.id].slice(p.id === P + 'any_measure' ? 1 : 0), drum), x([p.id], brims), x([P + 'one_breath', p.id].slice(p.id === P + 'one_breath' ? 1 : 0), breath)].map(f).join(''));
  }
  for (const k in built) { assert.ok(built[k] > 8, k + ' x' + built[k]); assert.ok(built[k] < 5000, k + ' x' + built[k]); }
});

function clean(o, path = '') {
  if (typeof o === 'number') assert.ok(Number.isFinite(o), `${path} is ${o}`);
  else if (typeof o === 'function') assert.fail(path + ' is a function');
  else if (o && typeof o === 'object') for (const k in o) if (o[k] !== undefined) clean(o[k], path + '.' + k);
}
const dice = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
test('forty monkeys holding all sixteen', { timeout: 60000 }, () => {
  const began = performance.now(), vessels = ['errand', 'thimble', 'clerk', 'diver', 'glass']; let over = 0, legs = 0;
  for (let n = 0; n < 40; n++) {
    const r = dice(n * 7919 + 1), order = MINE.map(p => p.id).sort(() => r() - 0.5);
    let s = newRun({ seed: 'monkey' + n, vessel: vessels[n % 5], tide: n % 3 ? 0 : 12 }); act(s, { type: 'coin' });
    for (const id of order) { E.addPerk(s, id); if (r() < 0.5) E.gildPerk(s, id); }
    for (let k = 0; k < 900 && s.phase !== 'over'; k++) {
      const x = r(), a = o => act(s, o);
      for (const p of s.perks) if (r() < 0.12) a({ type: 'perk', id: p.id });
      if (s.phase === 'stall') {
        if (x < 0.05 || E.tollDue(s) <= 1) a({ type: 'payToll' });
        if (s.money < E.tollDue(s) && r() < 0.02) s.money = E.tollDue(s) * 3;       // keep them walking
        a({ type: 'press' }); step(s, r() < 0.5 ? r() * 130 : r() * 2300);
        for (let j = 0; j < 3 && r() < 0.5; j++) { a({ type: 'gesture', kind: 'side' }); step(s, r() * 700); }
        a({ type: x < 0.15 ? 'shelve' : x < 0.18 ? 'cancel' : 'release', at: -r() * 60 });
        a({ type: 'buy', ware: Math.floor(r() * WARES.length), n: [1, 10, 'next', 'max'][Math.floor(r() * 4)] });
        if (x < 0.3) a({ type: 'hire', ware: Math.floor(r() * WARES.length) });
        if (x > 0.8) a({ type: 'sellShelf', slot: Math.floor(r() * 3) });
        step(s, r() * 400);
      } else if (s.phase === 'tollResult') a({ type: 'next' });
      else if (s.phase === 'draft') a({ type: 'pickPerk', i: Math.floor(r() * s.draft.cards.length) });
      else if (s.phase === 'lane') { const c = E.laneChoices(s); assert.ok(c.length); a({ type: 'chooseStop', node: c[Math.floor(r() * c.length)] }); }
      else if (s.phase === 'stop') { const o = s.stop.options.filter(q => q.can !== false); a({ type: 'stopChoice', id: o[Math.floor(r() * o.length)].id }); }
      if (k % 15 === 0) { clean(view(s), 'view'); clean({ ...s, ev: [] }, 's'); clean(drainEvents(s), 'ev'); }
      if (k % 150 === 149) { const t = deserialize(serialize(s)); assert.ok(t); assert.deepEqual(JSON.parse(serialize(t)), JSON.parse(serialize(s))); s = t; }
    }
    legs += s.leg.i; if (s.phase === 'over') over++;
  }
  assert.ok(over > 5 && legs > 100, `they got about: ${over} finished, ${legs} legs`);
  assert.ok(performance.now() - began < 60000);
});
