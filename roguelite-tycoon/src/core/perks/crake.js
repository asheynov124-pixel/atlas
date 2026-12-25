// CRAKE, the glazier. Way to get rich: break it on purpose.
// Everything here hangs on `onCrack`, which runs for a glass that gives way, for one smashed by the hammer (`e.smash`)
// and for a sold one that slips afterwards (`e.fell`). `e.value` is what the bottle held.
import { WARES, TUNE } from '../content.js';

const shard = f => f.kind === 'shard';
const wantsBroken = c => !!c.s.cust && c.s.cust.kind === 'smash';
const PAYOFFS = ['crake.good_breakage', 'crake.thin_glass', 'crake.stained_glass', 'crake.in_sympathy', 'crake.broken_to_order', 'crake.mended_with_gold'];

export default [
  {
    id: 'crake.good_breakage', backer: 'crake', name: 'Good Breakage', rarity: 0,
    text: 'A broken bottle drops seven shards that share what it held: in one stroke the second pays x2, the third x3, up to x7.',
    gild: 'The count carries on from stroke to stroke, up to x20, until a shard fades.',
    init: { n: 0, out: [] },
    counter: c => (c.g && c.me.n ? { n: c.me.n, max: 20, label: 'in a row' } : { n: c.s.field.filter(shard).length, label: 'shards' }),
    hooks: {
      onCrack(c, e) {
        const ids = [];
        for (let i = 0; i < 7; i++) ids.push(c.h.drop('shard', { value: e.value / 7, ttl: 6000 }));
        c.me.out.push(...ids);
        c.h.after(6050, { ids });
        c.h.fire('seven shards');
      },
      onGather(c, e) {
        const got = e.items.filter(shard); if (!got.length) return;
        let n = c.g ? c.me.n : 0, sum = 0;
        for (const f of got) { n = Math.min(c.g ? 20 : 7, n + 1); sum += f.value * n; }
        c.me.n = c.g ? n : 0;
        c.me.out = c.me.out.filter(id => !got.some(f => f.id === id));
        c.h.money(sum);
        c.h.fire(got.length === 1 ? 'one shard' : got.length + ' in a stroke', n);
      },
      onTimer(c, d) {   // whatever is still lying there has faded
        if (!c.me.out.some(id => d.ids.includes(id))) return;
        c.me.out = c.me.out.filter(id => !d.ids.includes(id));
        if (c.me.n) { c.me.n = 0; c.h.fire('a shard faded'); }
      },
      onLegEnd(c) { c.me.n = 0; c.me.out = []; },
    },
  },
  {
    id: 'crake.thin_glass', backer: 'crake', name: 'Thin Glass', rarity: 0,
    text: 'Bottles fill three times as fast and break three rings early, but five people come to look at every break and nobody runs.',
    gild: 'Ten people come to look, and they pay for what they watched spill.',
    hooks: {
      ringRate(c, e) { e.rate *= 3; },
      crackAt(c, e) { e.at = Math.max(1.4, e.at - 3); },
      onCrack(c, e) {
        e.free = true;
        if (c.g) c.h.money(e.value);
        c.h.crowd(c.g ? 10 : 5);
        c.h.fire(c.g ? 'ten paid to look' : 'five came to look');
      },
    },
  },
  {
    id: 'crake.stained_glass', backer: 'crake', name: 'Stained Glass', rarity: 0,
    text: 'Every third bottle you break becomes a window, and every sale by anyone pays once more per window, up to six windows.',
    gild: 'Every second break makes a window, up to twelve.',
    init: { n: 0, w: 0 },
    counter: c => ({ n: c.me.w, max: c.g ? 12 : 6, label: 'windows' }),
    hooks: {
      onCrack(c) {
        if (c.me.w >= (c.g ? 12 : 6)) return;
        const need = c.g ? 2 : 3;
        c.me.n++;
        if (c.me.n >= need) { c.me.n = 0; c.me.w++; c.h.fire('a new window', 1 + c.me.w); }
        else c.h.fire(need - c.me.n + ' to go');
      },
      saleMult(c, e) { if (c.me.w) e.mult(1 + c.me.w, 'Stained Glass'); },
    },
  },
  {
    id: 'crake.in_sympathy', backer: 'crake', name: 'In Sympathy', rarity: 0,
    text: 'When your bottle breaks, every Hand drops a brimful one in sympathy and is paid x5 for it.',
    gild: 'They are paid x12 for it.',
    needs: s => s.wares.some(w => w.hand),
    counter: c => ({ n: c.s.wares.filter(w => w.hand).length, label: 'nervous Hands' }),
    hooks: {
      onCrack(c) {
        let n = 0;
        c.s.wares.forEach((w, i) => {
          if (!w.hand || !w.n) return;
          const stall = WARES[i].value * w.n * w.x * WARES[i].grip * TUNE.handPay;
          if (c.h.sell({ src: 'hand', ware: i, ringN: c.s.rings, stall, x: c.g ? 12 : 5, label: 'In Sympathy' })) n++;
        });
        if (n) c.h.fire(n === 1 ? 'a Hand dropped one' : n + ' Hands dropped one', c.g ? 12 : 5);
      },
    },
  },
  {
    id: 'crake.broken_to_order', backer: 'crake', name: 'Broken to Order', rarity: 1,
    text: 'Every fourth customer wants it broken: break it and they pay x5 what it held, sell it whole and they pay nothing.',
    gild: 'Every third customer, and they pay x9.',
    counter: c => (wantsBroken(c) ? { n: c.g ? 9 : 5, label: 'times, if it breaks' } : null),
    hooks: {
      lineFor(c, e) {
        const k = c.g ? 3 : 4;
        if (e.seq % k !== k - 1 || (e.kind !== 'plain' && e.kind !== 'dare')) return;
        e.kind = 'smash'; e.line = null; e.hidden = false;
      },
      salePrice(c, e) { if (e.src === 'thumb' && wantsBroken(c)) e.total = 0; },
      afterSale(c, e) { if (e.src === 'thumb' && wantsBroken(c)) c.h.fire('they wanted it broken'); },
      onCrack(c, e) {
        if (!wantsBroken(c)) return;
        e.free = true;
        c.h.money(e.value * (c.g ? 9 : 5));
        c.h.fire('just as ordered', c.g ? 9 : 5);
      },
    },
  },
  {
    id: 'crake.little_hammer', backer: 'crake', name: 'The Little Hammer', rarity: 1,
    text: 'Slide your thumb sideways mid-pour to smash the bottle: it counts as a break, pays what it held, and nobody leaves.',
    gild: 'The smash pays double and there is nothing to sweep up.',
    hooks: {
      onGesture(c, e) {
        // A slide that has just opened a second neck is spent.
        if (e.kind === 'side' && c.s.pour && c.s.pour.t0 < c.s.t) c.h.smash();
      },
      onCrack(c, e) {
        if (!e.smash) return;
        e.free = true;
        c.h.money(e.value * (c.g ? 2 : 1));
        if (c.g) c.s.readyAt = Math.min(c.s.readyAt, c.s.t + TUNE.slideMs);
        c.h.fire('tink', c.g ? 2 : undefined);
      },
    },
  },
  {
    id: 'crake.mended_with_gold', backer: 'crake', name: 'Mended with Gold', rarity: 1,
    text: 'After a break the next bottle is mended with gold: it cannot break, and the first three rings past the brim keep doubling.',
    gild: 'The first five rings past the brim keep doubling.',
    init: { next: false, now: false, at: -1 },
    counter: c => (c.me.next ? { n: c.g ? 5 : 3, label: 'golden rings' } : null),
    hooks: {
      crackAt(c, e) { if (c.s.pour ? c.me.now : c.me.next) e.at = Math.max(e.at, e.rings + 60); },
      onPress(c) { c.me.now = c.me.next; },
      saleRings(c, e) {
        if (e.src !== 'thumb' || !c.me.now || c.h.has('brack.no_stopper')) return;
        e.ringN = Math.min(e.ringN, c.s.rings + (c.g ? 5 : 3));
      },
      afterSale(c, e) {
        if (e.src !== 'thumb' || !c.me.now) return;
        if (e.ringN > c.s.rings) c.h.fire(e.ringN - c.s.rings + ' past the brim', Math.pow(2, e.ringN - c.s.rings));
        if (c.me.at !== c.s.t) c.me.next = false;      // unless this very bottle slipped and broke
      },
      onCrack(c) { c.me.next = true; c.me.at = c.s.t; c.h.fire('mended'); },
    },
  },
  {
    id: 'crake.butterfingers', backer: 'crake', name: 'Butterfingers', rarity: 2,
    text: 'Every bottle you sell slips and breaks as well: you are paid, nobody minds, but you must sweep up after every one.',
    gild: 'It takes the next one down with it, so every sale counts as two breaks.',
    needs: s => s.perks.some(p => PAYOFFS.includes(p.id)),
    init: { n: 0 },
    counter: c => ({ n: c.me.n, label: 'dropped' }),
    hooks: {
      afterSale(c, e) {
        if (e.src !== 'thumb') return;
        let value = e.stall * e.ring * e.crowd;        // what it held, even if this customer would not pay
        for (const m of e.mults) value *= m.x;
        value = Math.min(value, 1e290);
        for (let k = 0; k < (c.g ? 2 : 1); k++) { c.me.n++; c.h.alsoBreak({ ringN: e.ringN, ware: e.ware, value }); }
        c.h.fire(c.g ? 'whoops, whoops' : 'whoops');
      },
    },
  },
];
