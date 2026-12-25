// A pretend player for ?auto=1, and the shortcuts behind the test flags (docs/UI.md). Never runs for a real player.
import { act, step, view, drainEvents, WARES, BOSSES } from '../core/index.js';
import * as E from '../core/engine.js';

let wait = 0, shop = 0, aim = 0;
const DUMB = {
  tollResult: () => ({ type: 'next' }), draft: v => ({ type: 'pickPerk', i: 0 }), lane: v => ({ type: 'chooseStop', node: v.lane.choices[0] }),
  stop: v => { const o = v.stop.options.find(o => o.can !== false) || v.stop.options[0]; return { type: 'stopChoice', id: o.id } },
};
function trade(s, v, dt) {
  const b = v.bottle; shop -= dt; if (!b.holding) { if (b.ready >= 1) { wait -= dt; if (wait <= 0) { act(s, { type: 'press' }); aim = v.customer && v.customer.line && !v.customer.hidden ? (v.customer.trueLo ?? v.customer.lo) + .03 : 6.02; if (v.stats.pours && Math.random() < .12) aim = 6.05 } } }
  else if (b.pos >= Math.min(aim, (b.crackPos || 9) - .1)) { act(s, { type: 'release' }); wait = .12 }
  if (shop <= 0) { shop = .35; const keep = v.toll.left < 14000 ? v.toll.due : 0;
    for (const w of [...v.wares].reverse()) { if (w.hand.can && v.money - w.hand.cost > keep) { act(s, { type: 'hire', ware: w.i }); break } if (w.can.next && v.money - w.cost.next > keep) { act(s, { type: 'buy', ware: w.i, n: 'next' }); break } if (w.can.one && v.money - w.cost.one > keep) { act(s, { type: 'buy', ware: w.i, n: 1 }); break } }
    if (v.toll.canPay && v.money > v.toll.due * 3) act(s, { type: 'payToll' });
    if (v.boss) for (const a of v.boss.actions || []) if (a.can) { act(s, { type: 'bossAction', id: a.id, arg: a.arg }); break }
    if (v.field.length) act(s, { type: 'gather', ids: v.field.map(f => f.id) }) }
}
export function bot(app, dt) {
  const s = app.state, v = view(s); if (v.phase === 'coin') { wait += dt; if (wait > 1.2) { act(s, { type: 'coin' }); wait = .3 } return } if (v.phase === 'stall') return trade(s, v, dt);
  wait += dt; if (wait < 1.6 || v.phase === 'over') return; wait = 0; const f = DUMB[v.phase]; if (f) act(s, f(v));
}
export function prepare(app, Q) {
  const s = app.state, want = Q.get('phase'), leg = +Q.get('leg') || (Q.get('boss') ? 4 : Q.get('act') ? [1, 5, 9][+Q.get('act') - 1] : 1), jump = Q.has('leg') || Q.has('phase') || Q.has('act') || Q.has('boss') || Q.has('perks') || Q.has('money') || Q.has('crowd') || Q.has('t'); if (!jump) return;
  if (want === 'coin') return; act(s, { type: 'coin' }); let guard = 0;
  const outfit = () => { const L = s.leg; if (!L) return; const due = E.tollDue(s); s.money = due * .4; for (let i = 0; i < WARES.length; i++) if (WARES[i].cost < due * .5) { const n = Math.max(1, Math.min(60, Math.floor(Math.log(due / WARES[i].cost) * 5))); if (s.wares[i].n < n) E.gain(s, i, n - s.wares[i].n); if (WARES[i].hire < due && i < 6) s.wares[i].hand = true } s.crowd = Math.max(s.crowd, 6 + (L.i | 0) * 9) };
  while (guard++ < 400) {
    if (s.phase === 'over') break; const v = view(s);
    if (s.phase === 'stall') { if (s.leg.i + 1 >= leg && (!want || want === 'stall')) break; outfit(); s.money = E.tollDue(s) * 1.4; act(s, { type: 'payToll' }) }
    else { const at = s.leg ? s.leg.i + 1 : 1; if (want === s.phase && at >= leg - (want === 'tollResult' ? 0 : 1)) break; act(s, DUMB[s.phase](v)) }
  }
  for (const id of (Q.get('perks') || '').split(',').filter(Boolean)) { try { E.addPerk(s, id) } catch (e) { console.error('perk', id, e.message) } }
  if (Q.get('boss') && s.phase === 'stall') { s.bossNamed = Q.get('boss'); E.startLeg(s, s.leg.i) }
  if (s.phase === 'stall') { outfit(); step(s, 3100) } if (Q.has('money')) s.money = +Q.get('money'); if (Q.has('crowd')) s.crowd = +Q.get('crowd'); if (Q.has('lamps')) s.lamps = +Q.get('lamps'); if (Q.has('t') && s.leg) s.leg.used = s.leg.dur - +Q.get('t') * 1000; if (Q.has('pearls')) s.pearls = +Q.get('pearls'); if (Q.has('shelf')) { E.openShelf(s); for (let i = 0; i < +Q.get('shelf'); i++) E.shelveBottle(s, { ware: 0, ringN: 3 + i, stall: 1 }) }
  drainEvents(s); app.v = view(s); app.result = null;
}
