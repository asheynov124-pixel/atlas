import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRun, step, act, view, drainEvents, serialize, deserialize, fmt, meta, BOSSES, STOPS, WEATHERS, VESSELS, TIDES, PERKS, PACTS, WARES, LEGS, UNLOCKS } from '../src/core/index.js';
import * as E from '../src/core/engine.js';
import { play, BOTS } from '../tools/sim.mjs';

const dice = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// No NaN, no Infinity, nothing that JSON would lose.
function clean(o, path = '') {
  if (typeof o === 'number') assert.ok(Number.isFinite(o), `${path} is ${o}`);
  else if (typeof o === 'function' || typeof o === 'undefined') assert.fail(`${path} is ${typeof o}`);
  else if (o && typeof o === 'object') for (const k in o) if (o[k] !== undefined) clean(o[k], path + '.' + k);
}
const plain = s => JSON.parse(JSON.stringify(s));
const state = s => { const o = plain(s); delete o.ev; delete o.rv; return o; };

// A monkey with a clock: presses, buys, borrows and pokes at everything a player could.
function monkey(s, r, steps, look) {
  for (let k = 0; k < steps && s.phase !== 'over'; k++) {
    const x = r(), a = o => act(s, o);
    if (s.phase === 'coin') { step(s, 200); a({ type: 'coin' }); }
    else if (s.phase === 'stall') {
      if (E.tollDue(s) <= s.money && x < 0.05) a({ type: 'payToll' });
      a({ type: 'press' }); step(s, r() * 2400);
      a({ type: x < 0.2 ? 'shelve' : x < 0.23 ? 'cancel' : 'release', at: -r() * 60 });
      if (x < 0.1) a({ type: 'gesture', kind: 'side' });
      a({ type: 'buy', ware: Math.floor(r() * WARES.length), n: [1, 10, 'next', 'max'][Math.floor(r() * 4)] });
      a({ type: 'hire', ware: Math.floor(r() * WARES.length) });
      if (x < 0.3) a({ type: 'fill', ware: Math.floor(r() * WARES.length) });
      if (x > 0.8) a({ type: 'sellShelf', slot: Math.floor(r() * 3) });
      if (x > 0.9) a({ type: r() < 0.5 ? 'borrow' : 'repay' });
      if (x > 0.97) a({ type: 'mercy' });
      if (s.field.length && x < 0.5) a({ type: 'gather', ids: s.field.map(f => f.id) });
      const v = view(s);
      for (const p of v.perks) if (p.button && p.button.ready && r() < 0.3) a({ type: 'perk', id: p.id });
      if (v.boss && v.boss.actions.length && r() < 0.3) { const b = v.boss.actions[Math.floor(r() * v.boss.actions.length)]; a({ type: 'bossAction', id: b.id, arg: b.arg }); }
      step(s, r() * 700);
    } else if (s.phase === 'tollResult') a({ type: 'next' });
    else if (s.phase === 'draft') { if (x < 0.1) a({ type: 'reroll' }); if (x < 0.3 && s.perks.length) a({ type: 'gild', id: s.perks[0].id }); if (!a({ type: 'pickPerk', i: Math.floor(r() * s.draft.cards.length) }).ok) a({ type: 'skipDraft' }); }
    else if (s.phase === 'lane') { const c = view(s).lane.choices; assert.ok(c.length); a({ type: 'chooseStop', node: c[Math.floor(r() * c.length)] }); }
    else if (s.phase === 'stop') { const o = view(s).stop.options.filter(q => q.can !== false); assert.ok(o.length, s.stop.kind + ' has a way out'); assert.ok(a({ type: 'stopChoice', id: o[Math.floor(r() * o.length)].id }).ok); }
    if (look) look(s);
  }
}
const rich = s => { s.money = 1e6 * LEGS[s.leg.i].toll; };
// Straight to a leg with a working stall.
function at(leg, o = {}) {
  const s = newRun({ seed: o.seed || 'at' + leg, vessel: o.vessel, tide: o.tide }); act(s, { type: 'coin' });
  for (let i = 0; i <= Math.min(9, leg); i++) { s.wares[i].n = 12; s.wares[i].hand = true; }
  s.crowd = 40;
  if (o.boss) s.bossNamed = o.boss;
  E.startLeg(s, leg); drainEvents(s);
  return s;
}

test('same seed and same inputs give the same run', () => {
  const go = () => { const s = newRun({ seed: 'twin' }); monkey(s, dice(5), 500); return s; };
  const a = go(), b = go();
  assert.deepEqual(state(a), state(b));
  const c = newRun({ seed: 'other' }); monkey(c, dice(5), 500);
  assert.notDeepEqual(state(a), state(c));
});
test('frame rate does not change the run', () => {
  const go = chop => { const s = newRun({ seed: 'fps' }); act(s, { type: 'coin' });
    for (let k = 0; k < 25; k++) { const run = ms => { for (let d = 0; d < ms;) { const q = Math.min(chop, ms - d); step(s, q); d += q; } }; run(400); act(s, { type: 'press' }); run(640); act(s, { type: 'release' }); act(s, { type: 'buy', ware: 0, n: 1 }); } return s; };
  const a = go(8), b = go(320);
  assert.equal(a.money, b.money); assert.equal(a.crowd, b.crowd); assert.ok(Math.abs(a.t - b.t) < 1e-6);
});
test('a run put away and taken out again goes on the same', () => {
  for (const n of [40, 160, 420]) {
    const s = newRun({ seed: 'save' + n }); monkey(s, dice(n), n); if (s.pour) act(s, { type: 'cancel' }); drainEvents(s);
    const u = deserialize(serialize(s));
    assert.deepEqual(state(u), state(s));
    monkey(s, dice(n + 1), 200); monkey(u, dice(n + 1), 200);
    assert.deepEqual(state(u), state(s));
  }
  assert.equal(deserialize('{broken'), null); assert.equal(deserialize('{"v":99}'), null); assert.equal(deserialize('null'), null);
});
test('a run reaches dawn, and a run reaches the sea', () => {
  let won = 0, lost = 0;
  for (let i = 0; i < 6; i++) { const r = play('end' + i, BOTS.expert); assert.ok(!r.stuck); won += r.won; }
  for (let i = 0; i < 6; i++) { const r = play('end' + i, BOTS.random); assert.ok(!r.stuck); lost += !r.won; }
  assert.ok(won > 0, 'somebody wins'); assert.ok(lost > 0, 'somebody loses');
});
test('nothing is ever NaN or infinite, in state, view or events', () => {
  for (let i = 0; i < 10; i++) {
    const s = newRun({ seed: 'nan' + i, tide: i > 5 ? 12 : 0, vessel: VESSELS[i % VESSELS.length].id }); let k = 0;
    monkey(s, dice(i * 7 + 1), 500, q => { if (q.phase === 'stall' && k % 9 === 0) rich(q); if (++k % 4 === 0) { clean(view(q)); clean(drainEvents(q)); clean({ ...q, pour: null, ev: [] }); } });
    clean(view(s));
  }
});
test('any pile of perks holds together, gilded or not', () => {
  const all = [...PERKS, ...PACTS];
  for (let i = 0; i < 40; i++) {
    const r = dice(900 + i), s = at(Math.floor(r() * 12), { seed: 'pile' + i, vessel: VESSELS[i % 5].id }), names = [];
    for (let k = 0; k < 9; k++) { const p = all[(i * 9 + k) % all.length]; names.push(p.id); E.addPerk(s, p.id); if (r() < 0.5) E.gildPerk(s, p.id); }
    try { monkey(s, r, 120, q => { clean(view(q)); clean(drainEvents(q)); clean({ ...q, pour: null, ev: [] }); }); } catch (e) { e.message = names.join(' ') + ': ' + e.message; throw e; }
  }
});
test('numbers hold up at 1e60', () => {
  const s = at(10); s.wares[9].n = 4000; s.wares[9].x = 1e30; s.crowd = 1e6;
  monkey(s, dice(3), 60); clean(view(s)); clean({ ...s, pour: null, ev: [] });
  for (const n of [0, 1, 999, 1234, 1e6, 1.5e15, 3e24, 1e60]) assert.match(fmt(n), /\d/);
});
test('looking never changes anything', () => {
  const s = newRun({ seed: 'look' });
  monkey(s, dice(9), 300, q => { const a = JSON.stringify(q); view(q); assert.equal(JSON.stringify(q), a); });
});
test('every boss can be stood in front of, poked, seen and beaten', () => {
  for (const b of BOSSES) for (const tide of [0, 12]) {
    const leg = b.act * 4 - 1, s = at(leg, { boss: b.id, tide, seed: b.id + tide });
    assert.equal(s.boss.id, b.id); assert.ok(b.tips.length >= 2, 'two answers');
    s.shelf.open = true; s.debt.open = true; s.debt.owed = 1e5;
    const seen = new Set(), r = dice(tide + 2);
    monkey(s, r, 70, q => { if (q.phase === 'stall' && q.leg.i === leg) { const v = view(q); clean(v); assert.ok(v.boss.share >= 0 && v.boss.share <= 1, b.id + ' share ' + v.boss.share); rich(q); } for (const e of drainEvents(q)) seen.add(e.e); });
    assert.ok(seen.has('bossAct') || seen.has('bossBeaten') || seen.has('bossLost'), b.id + ' did something');
    const t = at(leg, { boss: b.id, seed: 'pay' + b.id }); rich(t); assert.ok(act(t, { type: 'payToll' }).ok);
    assert.ok(drainEvents(t).some(e => e.e === 'bossBeaten' && e.id === b.id));
  }
});
test('no boss action may drive money below nothing or pay without the cost', () => {
  for (const b of BOSSES) { const s = at(b.act * 4 - 1, { boss: b.id }); s.money = 0; for (const a of view(s).boss.actions) if (a.cost > 0) assert.equal(act(s, { type: 'bossAction', id: a.id, arg: a.arg }).ok, false); assert.equal(s.money, 0); assert.equal(act(s, { type: 'bossAction', id: 'nonsense' }).ok, false); }
});
test('every stop opens, offers a way out, and lets you leave by every door', () => {
  for (const d of STOPS) for (let door = 0; door < 8; door++) {
    const s = at(5, { seed: d.id }); for (const p of PERKS.slice(0, 3)) E.addPerk(s, p.id);
    s.pearls = 9; s.lamps = 2; s.meta.lost = { perk: PERKS[5].id, leg: 3 }; s.meta.pawn = [PERKS[6].id];
    rich(s); act(s, { type: 'payToll' }); act(s, { type: 'next' }); act(s, { type: 'skipDraft' });
    assert.equal(s.phase, 'lane');
    const id = view(s).lane.choices[0], n = s.lane.rows.flat().find(x => x.id === id); n.kind = d.id; n.weather = d.id === 'weather' ? 'fog' : null;
    assert.ok(act(s, { type: 'chooseStop', node: id }).ok, d.id);
    if (s.phase === 'stop') { const o = view(s).stop.options; if (door >= o.length) break; if (o[door].can === false) continue; const q = act(s, { type: 'stopChoice', id: o[door].id }); assert.ok(q.ok, d.id + ' ' + o[door].id); }
    while (s.phase === 'draft') assert.ok(act(s, { type: 'skipDraft' }).ok);
    assert.equal(s.phase, 'stall', d.id); assert.equal(s.leg.i, 6); clean(view(s)); assert.ok(s.lamps > 0 && s.pearls >= 0 && s.crowd >= 1);
  }
});
test('every weather, vessel and tide can be traded in', () => {
  for (const w of WEATHERS) { const s = at(4, { seed: w.id }); s.weather = { id: w.id, me: {} }; s.rv = (s.rv || 0) + 1; monkey(s, dice(4), 40); clean(view(s)); }
  for (const v of VESSELS) { const s = newRun({ seed: v.id, vessel: v.id }); monkey(s, dice(6), 150); clean(view(s)); assert.equal(view(s).bottle.rings, v.rings); }
  for (const t of TIDES) { const s = newRun({ seed: 'tide' + t.n, tide: t.n }); monkey(s, dice(7), 150); clean(view(s)); }
});
test('a tap is one ring, the line is honest, past it is greedy, past the brim breaks', () => {
  const pour = (line, ms, crowd = 100) => { const s = at(2, { seed: 'p' }); s.crowd = crowd; s.cust.line = line; s.cust.kind = 'plain'; s.cust.hidden = false; s.fill = 0; s.fillAuto = false; step(s, 400); assert.ok(act(s, { type: 'press' }).ok); step(s, ms); act(s, { type: 'release' }); return { s, ev: drainEvents(s) }; };
  const thumb = r => r.ev.find(e => e.e === 'sale' && e.src === 'thumb');
  assert.equal(thumb(pour(3, 60)).ring, 1);
  const on = pour(3, 960); assert.ok(on.ev.some(e => e.e === 'true')); assert.ok(on.s.crowd > 100); assert.equal(thumb(on).ring, 3);
  const off = pour(1, 1300); assert.equal(thumb(off).verdict, 'greedy'); assert.ok(thumb(off).crowdDelta <= -25);
  assert.ok(thumb(pour(1, 700, 1)) && pour(1, 700, 1).s.crowd >= 1);
  const broke = pour(3, 2600); assert.ok(broke.ev.some(e => e.e === 'crack')); assert.ok(!thumb(broke));
});
test('the sum on show is the sum that is paid', () => {
  const s = at(5, { seed: 'sum' }); E.addPerk(s, PERKS[0].id); let n = 0;
  monkey(s, dice(12), 60, q => { for (const e of drainEvents(q)) if (e.e === 'sale' && e.sum) { const x = e.sum, want = x.stall * x.ring * x.crowd * x.mults.reduce((a, m) => a * m.x, 1); assert.ok(Math.abs(want - x.total) <= 1e-6 * Math.max(1, want) + 1, `${want} vs ${x.total}`); n++; } });
  assert.ok(n > 20);
});
test('bad input is refused kindly', () => {
  const s = newRun({ seed: 'bad' });
  for (const a of [null, undefined, {}, { type: 'x' }, { type: 'press' }, { type: 'pickPerk', i: 99 }, { type: 'buy', ware: -1, n: 'lots' }, { type: 'stopChoice' }]) { const r = act(s, a); assert.equal(r.ok, false); assert.equal(typeof r.why, 'string'); }
  act(s, { type: 'coin' });
  for (const a of [{ type: 'buy', ware: 77, n: 1 }, { type: 'buy', ware: 0, n: -5 }, { type: 'buy', ware: 0, n: NaN }, { type: 'fill', ware: 5 }, { type: 'gather', ids: null }, { type: 'gather' }, { type: 'bossAction', id: 'burn' }, { type: 'perk', id: 'nope' }, { type: 'sellShelf', slot: 9 }]) assert.equal(act(s, a).ok, false, JSON.stringify(a));
  clean({ ...s, pour: null });
});
test('content is well made', () => {
  const all = [...PERKS, ...PACTS], ids = all.map(p => p.id); assert.equal(new Set(ids).size, ids.length);
  const texts = [...all.flatMap(p => [p.name, p.text, p.gild]), ...BOSSES.flatMap(b => [b.name, b.text, b.tell, ...b.tips]), ...STOPS.flatMap(x => [x.name, x.text]), ...WEATHERS.map(w => w.text), ...VESSELS.map(v => v.text), ...TIDES.map(t => t.text), ...UNLOCKS.map(u => u.text)];
  for (const t of texts) { assert.equal(typeof t, 'string'); assert.ok(t.length > 1 && !/\u2014|\u2013/.test(t), t); }
  for (const p of all) assert.ok(!/\d\s*%|per ?cent/i.test(p.text + p.gild), p.id + ' is a percentage');
});
test('between runs: sand, unlocks, the lost stall, the lots', () => {
  let p = meta.newProfile(); const r = newRun({ seed: 'm', meta: meta.forRun(p) }); monkey(r, dice(1), 20000); assert.equal(r.phase, 'over');
  const before = JSON.stringify(p), f = meta.finishRun(p, r); assert.equal(JSON.stringify(p), before); assert.ok(f.sand >= 0); assert.equal(f.profile.runs, 1);
  p = { ...f.profile, sand: 5000 };
  for (const u of meta.shop(p)) { const b = meta.buyUnlock(p, u.id); assert.ok(b.ok, u.id); p = b.profile; assert.equal(meta.buyUnlock(p, u.id).ok, false); }
  assert.deepEqual(meta.parseProfile(meta.serializeProfile(p)), p); assert.equal(meta.parseProfile('nope').runs, 0);
  const s = newRun({ seed: 'm2', meta: meta.forRun(p) }); assert.equal(s.lampsMax, 4); assert.equal(s.pearls, 2);
  p.flags.knowsCoin = true; const e = newRun({ seed: 'm3', meta: meta.forRun(p) }); for (let i = 0; i < 9; i++) step(e, 5000); assert.equal(e.phase, 'stall'); assert.equal(e.refused, true);
});
