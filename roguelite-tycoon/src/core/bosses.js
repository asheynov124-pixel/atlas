// Bosses are things that happen to money. Each is a rule for one leg, beaten by changing how you earn.
// A boss is beaten by paying the toll while it stands there. Shape: docs/CONTRACT.md section 7.
// Everything a boss does to you is announced by `bossTell` at least two seconds before.
import * as E from './engine.js';
import { WARES } from './content.js';
import { rnd } from './rng.js';

const bestWare = s => { let b = 0; for (let i = 0; i < WARES.length; i++) if (E.worthOf(s, i) > E.worthOf(s, b)) b = i; return b; };
const thumb = e => e.src === 'thumb';
const good = e => e.verdict === 'honest' || e.verdict === 'true';
const name = c => c.id.slice(5);
const tell = (c, what, ms) => { c.me.warn = { what, at: c.s.t + ms }; c.h.emit('bossTell', { id: name(c), what, ms }); };
const did = (c, what, data) => c.h.emit('bossAct', { id: name(c), what, data });
const phase = (c, n, note) => { if (c.me.phase !== n) { c.me.phase = n; c.h.emit('bossPhase', { id: name(c), phase: n, note }); } };
const warn = c => (c.me.warn && c.me.warn.at > c.s.t ? { what: c.me.warn.what, ms: c.me.warn.at - c.s.t } : null);
// A price for a boss's button: a share of this leg's toll.
const share = (c, x) => Math.ceil(E.tollBase(c.s) * x);
const no = why => ({ ok: false, why });
const pay = (c, cost) => { if (c.s.money < cost) return false; c.s.money -= cost; return true; };
const button = (c, id, label, cost, sub, more = true) => ({ id, label, sub, cost, can: !!more && c.s.money >= cost });

const clearQueue = c => { phase(c, 3); c.h.crowd(20, 'boss'); did(c, 'clear', {}); };

export const BOSSES = [
  {
    id: 'glut', act: 1, against: 'thumb', name: 'The Glut', phases: 3,
    text: 'Your best ware washes ashore by the crate. Every one you sell makes the next one cheaper.',
    tell: 'Crates are knocking together out in the dark.',
    tips: ['Put a humbler ware in the bottle. The humbler it is, the better it pays tonight.', 'Leave the best ware alone and its price creeps back. Once nobody sells it, it is wanted again.', 'Burn the crates. It costs money and smells of regret.'],
    // heat 0..24: how flooded the market is. Price is 0.9 ^ heat, never under a tenth.
    hooks: {
      onLegStart(c) { Object.assign(c.me, { ware: bestWare(c.s), heat: 6, k: 0, rest: 0 }); phase(c, 1); },
      saleMult(c, e) {
        if (e.src === 'shelf') return;                       // the cellar was laid down before the crates came
        if (e.ware === c.me.ware) {
          if (c.me.wanted && thumb(e)) e.mult(3, 'Wanted Again');
          else e.mult(Math.max(0.1, Math.pow(0.9, c.me.heat)), 'Glut');
        } else if (thumb(e) && e.ware < c.me.ware) e.mult(Math.min(3, 1.5 + 0.5 * (c.me.ware - e.ware)), 'Rare Again');
      },
      afterSale(c, e) {
        if (e.ware !== c.me.ware || !(thumb(e) || e.src === 'hand')) return;
        c.me.heat = Math.min(24, c.me.heat + 1);
        if (thumb(e)) c.me.rest = 0;
        if (c.me.wanted && thumb(e)) { c.me.wanted--; if (!c.me.wanted) did(c, 'forgotten', { ware: c.me.ware }); }
      },
      onTick(c) {
        const m = c.me; m.k++; m.rest++;
        if (m.k % 20 === 0 && m.heat > 0) m.heat--;
        if (m.k % 500 === 440) tell(c, 'crates', 3000);      // every 25 s another tide of it
        if (m.k % 500 === 0) { m.heat = Math.min(24, m.heat + 8); did(c, 'crates', { ware: m.ware, heat: m.heat }); phase(c, Math.min(3, 1 + m.k / 500)); }
        if (!m.wanted && m.rest >= 240 && m.heat <= 4) { m.wanted = 3; m.rest = 0; did(c, 'wanted', { ware: m.ware }); }   // 12 s of leaving it alone
      },
    },
    view: c => ({ phase: c.me.phase || 1, share: Math.max(0.1, Math.pow(0.9, c.me.heat || 0)), warn: warn(c),
      data: { ware: c.me.ware, heat: c.me.heat, wanted: c.me.wanted || 0, burning: false },
      actions: [button(c, 'burn', 'Burn the crates', share(c, 0.06), 'The price jumps back up', c.me.heat >= 6)] }),
    onAction(c, id) {
      if (id !== 'burn' || c.me.heat < 6) return no('Nothing left to burn.');
      if (!pay(c, share(c, 0.06))) return no('Not enough money.');
      c.me.heat = 0; did(c, 'burn', { ware: c.me.ware }); return { ok: true };
    },
  },
  {
    id: 'folded', act: 1, against: 'hand', name: 'The Folded Hands', phases: 2,
    text: 'Your Hands sit down in a row and cross their fingers. Each wants one honest pour, made for it, by you.',
    tell: 'The Hands have been whispering in the cutlery.',
    tips: ['When a Hand holds up its own measure, pour exactly that. Dead centre wins back two.', 'Or go it alone: while any Hand is folded your brims pay double again.', 'Or pay them what they want, which is money.'],
    hooks: {
      onLegStart(c) {
        const f = c.s.wares.map((w, i) => (w.hand ? i : -1)).filter(i => i >= 0).reverse();
        Object.assign(c.me, { folded: f, all: f.length, k: 0, keen: 0 }); phase(c, 1);
        c.s.nextCust = null;
      },
      lineFor(c, e) {   // every other customer is a Hand holding up its own measure
        if ((c.me.folded || []).length && e.seq % 2 === 0) { e.kind = 'hand'; e.line = Math.min(c.s.rings, 2 + (e.seq / 2) % 4); }
      },
      handCycle(c, e) { if ((c.me.folded || []).includes(e.ware)) e.ms = 1e9; else if (c.me.keen > c.s.t) e.ms /= 2; },
      saleMult(c, e) { if (thumb(e) && (c.me.folded || []).length && e.ringN >= c.s.rings) e.mult(2, 'All By Yourself'); },
      afterSale(c, e) {
        const m = c.me; if (!thumb(e) || c.s.cust.kind !== 'hand' || !m.folded.length || !good(e)) return;
        for (let i = 0; i < (e.verdict === 'true' ? 2 : 1) && m.folded.length; i++) did(c, 'unfold', { ware: m.folded.shift(), left: m.folded.length });
        if (!m.folded.length) { m.keen = c.s.t + 20000; phase(c, 2); did(c, 'keen', { ms: 20000 }); }     // all back: they work double for a while
      },
      onTick(c) {   // now and then the proudest sits down again
        const m = c.me; m.k++;
        if (!m.all || m.keen > c.s.t) return;
        if (m.k % 360 === 300) tell(c, 'fold', 3000);
        if (m.k % 360 === 0) { const up = c.s.wares.map((w, i) => i).filter(i => c.s.wares[i].hand && !m.folded.includes(i)); if (up.length) { const w = up[up.length - 1]; m.folded.push(w); phase(c, 1); did(c, 'fold', { ware: w }); } }
      },
    },
    view: c => { const f = c.me.folded || []; return { phase: c.me.phase || 1, share: c.me.all ? f.length / c.me.all : 0, warn: warn(c),
      data: { folded: f.slice(), all: c.me.all || 0, keenMs: Math.max(0, (c.me.keen || 0) - c.s.t) },
      actions: [button(c, 'wages', 'Pay the first in line', share(c, 0.05), 'One Hand comes back', f.length)] }; },
    onAction(c, id) {
      if (id !== 'wages' || !c.me.folded.length) return no('They are all at work.');
      if (!pay(c, share(c, 0.05))) return no('Not enough money.');
      did(c, 'unfold', { ware: c.me.folded.shift(), left: c.me.folded.length, paid: true }); if (!c.me.folded.length) phase(c, 2); return { ok: true };
    },
  },
  {
    id: 'damp', act: 1, against: 'shelf', name: 'The Damp', phases: 3,
    text: 'Rot creeps from your oldest bottle to your youngest. Every few seconds the oldest loses a year.',
    tell: 'Something is dripping behind the shelf.',
    tips: ['Sell the oldest first. Sold while the drip is hanging over it, a bottle pays double.', 'Every empty place lets the air in: your pours pay half as much again for each.', 'A dead-centre pour dries the shelf for six seconds. A stove dries it for fifteen.'],
    hooks: {
      onLegStart(c) { Object.assign(c.me, { left: 7000, dry: 0, drip: -1 }); phase(c, 1); },
      saleMult(c, e) {
        if (thumb(e)) { const n = c.s.shelf.slots.filter(b => !b).length; if (n) e.mult(1 + n * 0.5, 'Fresh Air'); }
      },
      onShelfSell(c, e) { if (e.slot === c.me.drip) { e.x *= 2; c.me.drip = -1; did(c, 'saved', { slot: e.slot }); } },
      afterSale(c, e) { if (thumb(e) && e.verdict === 'true') { c.me.dry = Math.max(c.me.dry, c.s.t + 6000); did(c, 'dry', { ms: 6000 }); } },
      onTick(c) {
        const m = c.me, l = c.s.leg, sl = c.s.shelf.slots;
        phase(c, Math.min(3, 1 + Math.floor(3 * l.used / l.dur)));
        if (m.dry > c.s.t) return;
        m.left -= 50;
        if (m.left === 2000) {
          m.drip = -1; sl.forEach((x, i) => { if (x && (m.drip < 0 || x.age > sl[m.drip].age)) m.drip = i; });
          if (m.drip >= 0) { tell(c, 'rot', 2000); did(c, 'drip', { slot: m.drip }); }
        }
        if (m.left > 0) return;
        m.left = 8000 - 1200 * m.phase;
        const x = m.drip >= 0 && sl[m.drip]; if (!x) { m.drip = -1; return; }
        x.age--; x.ms = 0; if (x.age < 0) c.h.lose(m.drip);
        did(c, 'rot', { slot: m.drip, gone: x.age < 0 }); m.drip = -1;
      },
    },
    view: c => ({ phase: c.me.phase || 1, share: Math.max(0, 1 - (c.me.left || 0) / 7000), warn: warn(c), data: { drip: c.me.drip, dryMs: Math.max(0, (c.me.dry || 0) - c.s.t) },
      actions: [button(c, 'stove', 'Light a stove', share(c, 0.06), 'Dry for fifteen seconds', !(c.me.dry > c.s.t))] }),
    onAction(c, id) {
      if (id !== 'stove' || c.me.dry > c.s.t) return no('It is dry enough.');
      if (!pay(c, share(c, 0.06))) return no('Not enough money.');
      c.me.dry = c.s.t + 15000; did(c, 'dry', { ms: 15000 }); return { ok: true };
    },
  },
  {
    id: 'calling', act: 1, against: 'debt', name: 'The Calling-In', phases: 3,
    text: 'Everyone you owe has joined the queue. Serve a creditor honestly and part of the debt is forgotten; be greedy and two more arrive.',
    tell: 'People in long coats are asking for you by name.',
    tips: ['Pour creditors exactly what they ask. Each one served forgets a sixth of what you owe, and pays as well.', 'Pay the whole debt off and they stay on as customers.', 'Your other customers do not mind greed. Save it for them.'],
    hooks: {
      onLegStart(c) { Object.assign(c.me, { left: 8, k: 0 }); c.s.nextCust = null; phase(c, 1); },
      lineFor(c, e) { if ((c.me.left || 0) > 0 && e.line && c.h.rng() < 0.6) e.kind = 'creditor'; },
      crowdGain(c, e) { if (e.sale && c.s.cust.kind === 'creditor') e.n = 0; },
      saleMult(c, e) { if (thumb(e) && good(e) && c.s.cust.kind === 'creditor') e.mult(2, 'Settled'); },
      afterSale(c, e) {
        const m = c.me; if (!thumb(e) || c.s.cust.kind !== 'creditor' || m.left <= 0) return;
        if (good(e)) { m.left--; c.h.debt(-c.s.debt.owed / 6); did(c, 'settled', { left: m.left }); if (!m.left) clearQueue(c); }
        else if (e.verdict === 'greedy') { m.left = Math.min(14, m.left + 2); did(c, 'angered', { left: m.left }); }
        if (m.left) phase(c, m.left <= 3 ? 3 : m.left <= 6 ? 2 : 1);
      },
      onRepay(c) { if (c.s.debt.owed <= 0 && c.me.left > 0) { c.me.left = 0; clearQueue(c); } },
      onTick(c) {   // they help themselves while they wait
        const m = c.me; m.k++; if (m.left <= 0) return;
        if (m.k % 400 === 340) tell(c, 'collect', 3000);
        if (m.k % 400 === 0) { const n = c.s.money * 0.02 * m.left; c.s.money -= n; c.h.debt(-n); did(c, 'collect', { amount: n }); }
      },
    },
    view: c => ({ phase: c.me.phase || 1, share: Math.max(0, c.me.left || 0) / 14, warn: warn(c), data: { left: c.me.left }, actions: [] }),
  },
  {
    id: 'opposite', act: 2, against: 'thumb', name: 'The Stall Opposite', phases: 4,
    text: 'Your own shadow has opened a stall. It copies every pour eight seconds late, for a little more. When the Moon looks, the richer till takes a bite from the other.',
    tell: 'There is a light across the sand, exactly the shape of yours.',
    tips: ['Break a bottle on purpose: eight seconds later it breaks one too, and while it sweeps your pours pay triple.', 'It learns your Hands as the night goes on, but never your shelf. Sell old bottles just before she looks.', 'Whatever you pour in the last eight seconds before a look, it has not copied yet.'],
    // Every 25 s the Moon looks. `till` and `mine` are what each took since the last look.
    hooks: {
      onLegStart(c) { Object.assign(c.me, { q: [], till: 0, mine: 0, sweep: 0, looks: 0, k: 0, hand: 0 }); phase(c, 1); },
      saleMult(c, e) { if (thumb(e) && c.me.sweep > c.s.t) e.mult(3, 'While It Sweeps'); },
      afterSale(c, e) {
        const m = c.me; if (e.src === 'boss') return;
        m.mine += e.total;
        if (thumb(e)) m.q.push({ at: c.s.t + 8000, total: e.total * 1.15, ring: e.ringN });
        else if (e.src === 'hand') m.hand += e.total * 0.4 * m.looks;      // 0, then 0.4, 0.8, 1.2 of your Hands
      },
      onCrack(c) { c.me.q.push({ at: c.s.t + 8000, crack: true }); },
      onTick(c) {
        const m = c.me; m.k++;
        if (m.k % 20 === 0) { if (m.sweep <= c.s.t) m.till += m.hand; m.hand = 0; }
        while (m.q.length && m.q[0].at <= c.s.t) {
          const x = m.q.shift();
          if (x.crack) { m.sweep = c.s.t + 5000; did(c, 'cracked', { ms: 5000 }); }
          else if (m.sweep <= c.s.t) { m.till += x.total; did(c, 'pour', { ring: x.ring, total: x.total }); }
        }
        if (m.k % 500 === 400) tell(c, 'look', 5000);
        if (m.k % 500) return;
        m.looks++;
        const lost = m.till > m.mine, n = lost ? c.s.money * 0.4 : m.till * 0.5;
        if (lost) c.s.money -= n; else if (n > 0) c.h.money(n, 'boss');
        did(c, 'look', { won: !lost, amount: n, till: m.till, mine: m.mine });
        m.till = 0; m.mine = 0; phase(c, Math.min(4, m.looks + 1));
      },
    },
    view: c => { const m = c.me, sum = m.till + m.mine; return { phase: m.phase || 1, share: sum > 0 ? m.till / sum : 0, warn: warn(c),
      data: { till: m.till, mine: m.mine, lookMs: (500 - (m.k || 0) % 500) * 50, sweeping: m.sweep > c.s.t, sweepMs: Math.max(0, m.sweep - c.s.t), queue: (m.q || []).map(q => ({ ms: q.at - c.s.t, ring: q.ring || 0, crack: !!q.crack })) }, actions: [] }; },
  },
  {
    id: 'buyer', act: 3, against: 'hand', name: 'The Buyer', phases: 7,
    text: 'A vast calm hand buys one piece of your stall at a time, at a fair price, and you may not refuse. Spend the money on the lanterns of the market before he owns you.',
    tell: 'The clouds have cuffs.',
    tips: ['Tap a piece to push it to the front. Give him what you can spare.', 'Every lantern you buy slows him down. Own all six and he goes home, and the Moon takes a quarter off.', 'If he ever holds ten pieces, half of every sale is his.'],
    hooks: {
      onLegStart(c) {
        const s = c.s, q = [];
        s.wares.forEach((w, i) => { if (w.n) q.push({ id: 'ware' + i, kind: 'ware', ware: i }); if (w.hand) q.push({ id: 'hand' + i, kind: 'hand', ware: i }); });
        q.push({ id: 'crowd', kind: 'crowd' });
        if (s.shelf.open) q.push({ id: 'shelf', kind: 'shelf' });
        const p = s.perks.length && s.perks[Math.floor(rnd(s, 'misc') * s.perks.length)];
        if (p) q.push({ id: p.id, kind: 'perk', perk: p.id });
        for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(rnd(s, 'misc') * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
        const k = q.findIndex(x => x.kind === 'perk'); if (k >= 0 && k < 3) q.push(q.splice(k, 1)[0]);   // fair warning before he reaches for a rule
        Object.assign(c.me, { q, own: 0, left: 12000, done: false, sold: 0 }); phase(c, 1);
      },
      tollDue(c, e) { if (c.me.done) e.due *= 0.75; },
      saleMult(c, e) { if (c.me.sold >= 10 && !c.me.done && e.src !== 'boss') e.mult(0.5, 'His Half'); },
      onTick(c) {
        const m = c.me, s = c.s;
        if (m.done || !m.q.length) return;
        m.left -= 50;
        if (m.left === 3000) tell(c, 'buy', 3000);
        if (m.left > 0) return;
        m.left = 9000 + m.own * 2000;
        const it = m.q.shift(), fair = c.h.stall() * s.crowd * 40; let paid = fair;
        if (it.kind === 'ware') { const w = s.wares[it.ware]; paid = E.worthOf(s, it.ware) * s.crowd * 60 + fair * 0.2; w.n = Math.max(1, w.n - Math.ceil(w.n * 0.35)); }
        else if (it.kind === 'hand') s.wares[it.ware].hand = false;
        else if (it.kind === 'crowd') { paid *= 1.5; c.h.crowd(-Math.floor(s.crowd / 2), 'boss'); }
        else if (it.kind === 'shelf') { paid *= 1.5; s.shelf.slots = s.shelf.slots.map(() => null); }
        else if (it.kind === 'perk') { if (!s.perks.some(p => p.id === it.perk)) return; paid *= 5; c.h.losePerk(it.perk); }
        m.sold++; c.h.money(paid, 'boss'); did(c, 'bought', { ...it, paid, sold: m.sold });
        if (m.sold === 10) did(c, 'owns', {});
      },
    },
    lantern: c => Math.ceil(E.tollBase(c.s) * 0.015 * Math.pow(1.5, c.me.own || 0)),
    view(c) {
      const m = c.me, L = this.lantern(c);
      return { phase: m.phase || 1, share: (m.own || 0) / 6, warn: m.done ? null : { what: 'buy', ms: m.left }, data: { queue: (m.q || []).slice(), lanterns: m.own, sold: m.sold, done: m.done },
        actions: m.done ? [] : [button(c, 'lantern', 'Buy a lantern', L, (6 - m.own) + ' to go')].concat((m.q || []).slice(1).map(x => ({ id: 'front', arg: x.id, label: 'Offer this first', sub: null, cost: 0, can: true }))) };
    },
    onAction(c, id, arg) {
      const m = c.me;
      if (id === 'lantern' && !m.done) {
        if (!pay(c, this.lantern(c))) return no('Not enough money.');
        m.own++; did(c, 'lantern', { own: m.own }); phase(c, m.own + 1);
        if (m.own >= 6) { m.done = true; did(c, 'leaves', {}); }
        return { ok: true };
      }
      if (id === 'front') { const i = m.q.findIndex(x => x.id === arg); if (i < 0) return no('Not yours to offer.'); m.q.unshift(m.q.splice(i, 1)[0]); return { ok: true }; }
      return no('He does not hear you.');
    },
  },
];
export const BOSS_BY_ID = Object.fromEntries(BOSSES.map(b => [b.id, b]));

// The first boss is chosen by where most of the act's money came from.
export function chooseBoss(s, act) {
  if (act === 2) return 'opposite';
  if (act === 3) return 'buyer';
  const l = s.ledger, sum = Object.values(l).reduce((a, b) => a + b, 0) || 1;
  if (s.debt.owed > E.tollBase(s) * 0.05) return 'calling';
  if ((l.shelf || 0) / sum > 0.25) return 'damp';
  if ((l.hand || 0) / sum > 0.25) return 'folded';
  return 'glut';
}
