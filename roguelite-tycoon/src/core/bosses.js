// Bosses are things that happen to money. Each is a rule for one leg, beaten by changing how you earn.
// A boss is beaten by paying the toll while it stands there. Shape: docs/CONTRACT.md section 7.
import * as E from './engine.js';
import { WARES } from './content.js';
import { rnd } from './rng.js';

const bestWare = s => { let b = 0; for (let i = 0; i < WARES.length; i++) if (E.worthOf(s, i) > E.worthOf(s, b)) b = i; return b; };
const thumb = e => e.src === 'thumb';
const good = e => e.verdict === 'honest' || e.verdict === 'true';
const tell = (c, what, ms) => c.h.emit('bossTell', { id: c.id.slice(5), what, ms });
const did = (c, what, data) => c.h.emit('bossAct', { id: c.id.slice(5), what, data });

export const BOSSES = [
  {
    id: 'glut', act: 1, against: 'thumb', name: 'The Glut', phases: 1,
    text: 'Your best ware washes ashore by the crate. Every one you sell makes the next one cheaper.',
    tell: 'Crates are knocking together out in the dark.',
    tips: ['Put a humbler ware in the bottle: it pays double tonight.', 'Leave the best ware alone and its price creeps back.'],
    hooks: {
      onLegStart(c) { c.me.ware = bestWare(c.s); c.me.heat = 0; },
      saleMult(c, e) {
        if (e.src === 'shelf') return;
        if (e.ware === c.me.ware) e.mult(Math.max(0.1, Math.pow(0.9, c.me.heat)), 'Glut');
        else if (thumb(e) && e.ware < c.me.ware) e.mult(2, 'Rare Again');
      },
      afterSale(c, e) { if (e.ware === c.me.ware && (thumb(e) || e.src === 'hand')) { c.me.heat = Math.min(22, c.me.heat + 1); } },
      onTick(c) { c.me.k = (c.me.k || 0) + 1; if (c.me.k % 24 === 0 && c.me.heat > 0) c.me.heat--; },
    },
    view: c => ({ phase: 1, share: Math.pow(0.9, c.me.heat || 0), warn: null, data: { ware: c.me.ware, heat: c.me.heat }, actions: [] }),
  },
  {
    id: 'folded', act: 1, against: 'hand', name: 'The Folded Hands', phases: 1,
    text: 'Your Hands sit down in a row and cross their fingers. Each wants one honest pour, made for it, by you.',
    tell: 'The Hands have been whispering in the cutlery.',
    tips: ['An honest pour wins one back. A dead-centre pour wins two.', 'Or go it alone: brims pay double while any Hand is folded.'],
    hooks: {
      onLegStart(c) { c.me.folded = c.s.wares.map((w, i) => (w.hand ? i : -1)).filter(i => i >= 0).reverse(); c.me.all = c.me.folded.length; },
      handCycle(c, e) { if ((c.me.folded || []).includes(e.ware)) e.ms *= 1e6; },
      saleMult(c, e) { if (thumb(e) && (c.me.folded || []).length && e.ringN >= c.s.rings) e.mult(2, 'All By Yourself'); },
      afterSale(c, e) {
        if (!thumb(e) || !good(e)) return;
        for (let k = 0; k < (e.verdict === 'true' ? 2 : 1); k++) if (c.me.folded.length) did(c, 'unfold', { ware: c.me.folded.shift() });
      },
      onTick(c) {   // now and then one sits down again
        c.me.k = (c.me.k || 0) + 1;
        if (c.me.k % 300 === 240 && c.me.folded.length < c.me.all) tell(c, 'fold', 3000);
        if (c.me.k % 300 === 0) { const up = c.s.wares.map((w, i) => i).filter(i => c.s.wares[i].hand && !c.me.folded.includes(i)); if (up.length) { const w = up[up.length - 1]; c.me.folded.push(w); did(c, 'fold', { ware: w }); } }
      },
    },
    view: c => ({ phase: 1, share: c.me.all ? c.me.folded.length / c.me.all : 0, warn: null, data: { folded: c.me.folded || [] }, actions: [] }),
  },
  {
    id: 'damp', act: 1, against: 'shelf', name: 'The Damp', phases: 1,
    text: 'Rot creeps from your oldest bottle to your youngest. Every few seconds the oldest loses a year.',
    tell: 'Something is dripping behind the shelf.',
    tips: ['Sell the oldest first, before it is a puddle.', 'Every empty place lets the air in: pours pay half as much again for each.'],
    hooks: {
      onLegStart(c) { c.me.k = 0; },
      saleMult(c, e) { if (thumb(e)) { const n = c.s.shelf.slots.filter(b => !b).length; if (n) e.mult(1 + n * 0.5, 'Fresh Air'); } },
      onTick(c) {
        c.me.k++;
        if (c.me.k % 100 === 60) tell(c, 'rot', 2000);
        if (c.me.k % 100) return;
        let b = -1; c.s.shelf.slots.forEach((x, i) => { if (x && (b < 0 || x.age > c.s.shelf.slots[b].age)) b = i; });
        if (b < 0) return;
        const x = c.s.shelf.slots[b]; x.age -= 1; x.ms = 0;
        if (x.age < 0) c.h.lose(b);
        did(c, 'rot', { slot: b, gone: x.age < 0 });
      },
    },
    view: c => ({ phase: 1, share: (c.me.k % 100) / 100, warn: null, data: {}, actions: [] }),
  },
  {
    id: 'calling', act: 1, against: 'debt', name: 'The Calling-In', phases: 1,
    text: 'Everyone you owe has joined the queue. Serve a creditor honestly and part of the debt is forgotten; be greedy and two more arrive.',
    tell: 'People in long coats are asking for you by name.',
    tips: ['Pour creditors exactly what they ask.', 'Or pay the whole debt off early and they go home.'],
    hooks: {
      onLegStart(c) { c.me.left = 8; if (c.s.nextCust && c.s.nextCust.line) c.s.nextCust.kind = 'creditor'; },
      lineFor(c, e) { if ((c.me.left || 0) > 0 && e.line && c.h.rng() < 0.6) e.kind = 'creditor'; },
      crowdGain(c, e) { if (e.sale && c.s.cust.kind === 'creditor') e.n = 0; },
      afterSale(c, e) {
        if (!thumb(e) || c.s.cust.kind !== 'creditor') return;
        if (good(e)) { c.me.left--; c.h.debt(-c.s.debt.owed * 0.15); c.h.money(e.total); did(c, 'settled', { left: c.me.left }); }
        else if (e.verdict === 'greedy') { c.me.left = Math.min(14, c.me.left + 2); c.s.money *= 0.9; did(c, 'angered', { left: c.me.left }); }
      },
      onRepay(c) { if (c.s.debt.owed <= 0) c.me.left = 0; },
    },
    view: c => ({ phase: 1, share: Math.max(0, c.me.left || 0) / 14, warn: null, data: { left: c.me.left }, actions: [] }),
  },
  {
    id: 'opposite', act: 2, against: 'thumb', name: 'The Stall Opposite', phases: 3,
    text: 'Your own shadow has opened a stall. It copies every pour you make eight seconds late, for a little more. When the Moon looks, the richer till takes a bite from the other.',
    tell: 'There is a light across the sand, exactly the shape of yours.',
    tips: ['Break a bottle on purpose: it breaks one too, and while it sweeps your pours pay triple.', 'It cannot copy your Hands, your shelf or your debts.', 'Pay the Moon before she looks.'],
    hooks: {
      onLegStart(c) { c.me.q = []; c.me.till = 0; c.me.mine = 0; c.me.sweep = 0; c.me.looks = 0; c.me.k = 0; },
      saleMult(c, e) { if (thumb(e) && c.me.sweep > c.s.t) e.mult(3, 'While It Sweeps'); },
      afterSale(c, e) { c.me.mine += e.total; if (thumb(e)) c.me.q.push({ at: c.s.t + 8000, total: e.total * 1.15, ring: e.ringN }); },
      onCrack(c) { c.me.q.push({ at: c.s.t + 8000, crack: true }); },
      onTick(c) {
        c.me.k++;
        while (c.me.q.length && c.me.q[0].at <= c.s.t) {
          const x = c.me.q.shift();
          if (x.crack) { c.me.sweep = c.s.t + 5000; did(c, 'cracked', {}); }
          else if (c.me.sweep <= c.s.t) { c.me.till += x.total; did(c, 'pour', { ring: x.ring, total: x.total }); }
        }
        if (c.me.k % 500 === 400) tell(c, 'look', 5000);
        if (c.me.k % 500 === 0) {
          c.me.looks++;
          const lost = c.me.till > c.me.mine;
          const n = lost ? c.s.money * 0.4 : c.me.till * 0.5;
          if (lost) c.s.money -= n; else c.h.money(n, 'boss');
          did(c, 'look', { won: !lost, amount: n });
          c.me.till = 0; c.me.mine = 0;
          c.h.emit('bossPhase', { id: 'opposite', phase: Math.min(3, c.me.looks + 1) });
        }
      },
    },
    view: c => { const sum = c.me.till + c.me.mine; return { phase: Math.min(3, (c.me.looks || 0) + 1), share: sum > 0 ? c.me.till / sum : 0, warn: { what: 'look', ms: (500 - (c.me.k || 0) % 500) * 50 }, data: { till: c.me.till, mine: c.me.mine, sweeping: c.me.sweep > c.s.t, queue: (c.me.q || []).map(q => ({ ms: q.at - c.s.t, ring: q.ring || 0, crack: !!q.crack })) }, actions: [] }; },
  },
  {
    id: 'buyer', act: 3, against: 'hand', name: 'The Buyer', phases: 6,
    text: 'A vast calm hand buys one piece of your stall at a time, at a fair price, and you may not refuse. Spend the money on the lanterns of the market before he owns you.',
    tell: 'The clouds have cuffs.',
    tips: ['Tap a piece to push it to the front. Give him what you can spare.', 'Every lantern you buy slows him down. Own all six and he goes home, and the Moon takes a quarter off.'],
    hooks: {
      onLegStart(c) {
        const s = c.s, q = [];
        s.wares.forEach((w, i) => { if (w.n) q.push({ id: 'ware' + i, kind: 'ware', ware: i }); if (w.hand) q.push({ id: 'hand' + i, kind: 'hand', ware: i }); });
        q.push({ id: 'crowd', kind: 'crowd' });
        for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(rnd(s, 'misc') * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
        c.me.q = q; c.me.own = 0; c.me.left = 12000; c.me.done = false; c.me.sold = 0;
      },
      tollDue(c, e) { if (c.me.done) e.due *= 0.75; },
      onTick(c) {
        if (c.me.done || !c.me.q.length) return;
        c.me.left -= 50;
        if (c.me.left === 3000) tell(c, 'buy', 3000);
        if (c.me.left > 0) return;
        c.me.left = 9000 + c.me.own * 2500;
        const it = c.me.q.shift(), s = c.s; let paid;
        const fair = c.h.stall() * s.crowd * 40;
        if (it.kind === 'ware') { const n = Math.ceil(s.wares[it.ware].n * 0.35); paid = E.worthOf(s, it.ware) * s.crowd * 60 + fair * 0.2; s.wares[it.ware].n = Math.max(1, s.wares[it.ware].n - n); }
        else if (it.kind === 'hand') { s.wares[it.ware].hand = false; paid = fair; }
        else { c.h.crowd(-Math.floor(s.crowd / 2), 'boss'); paid = fair * 1.5; }
        c.me.sold++; c.h.money(paid, 'boss'); did(c, 'bought', { ...it, paid });
      },
    },
    lantern: c => E.tollBase(c.s) * 0.03 * Math.pow(1.5, c.me.own || 0),
    view(c) {
      return { phase: 1 + (c.me.own || 0), share: (c.me.own || 0) / 6, warn: c.me.done ? null : { what: 'buy', ms: c.me.left }, data: { queue: c.me.q || [], lanterns: c.me.own, done: c.me.done },
        actions: c.me.done ? [] : [{ id: 'lantern', label: 'Buy a lantern', cost: this.lantern(c), can: c.s.money >= this.lantern(c) }].concat((c.me.q || []).slice(1).map(x => ({ id: 'front', arg: x.id, label: 'Offer this first', can: true }))) };
    },
    onAction(c, id, arg) {
      if (id === 'lantern' && !c.me.done) {
        const cost = this.lantern(c); if (c.s.money < cost) return { ok: false, why: 'Not enough money.' };
        c.s.money -= cost; c.me.own++; did(c, 'lantern', { own: c.me.own });
        c.h.emit('bossPhase', { id: 'buyer', phase: c.me.own + 1 });
        if (c.me.own >= 6) { c.me.done = true; did(c, 'leaves', {}); }
        return { ok: true };
      }
      if (id === 'front') { const i = c.me.q.findIndex(x => x.id === arg); if (i < 0) return { ok: false, why: 'Not yours to offer.' }; c.me.q.unshift(c.me.q.splice(i, 1)[0]); return { ok: true }; }
      return { ok: false, why: 'He does not hear you.' };
    },
  },
];
export const BOSS_BY_ID = Object.fromEntries(BOSSES.map(b => [b.id, b]));

// The first boss is chosen by where most of the act's money came from.
export function chooseBoss(s, act) {
  if (act === 2) return 'opposite';
  if (act === 3) return 'buyer';
  const l = s.ledger, sum = Object.values(l).reduce((a, b) => a + b, 0) || 1;
  if (s.debt.owed > E.tollBase(s) * 0.8) return 'calling';
  if ((l.shelf || 0) / sum > 0.25) return 'damp';
  if ((l.hand || 0) / sum > 0.3) return 'folded';
  return 'glut';
}
