// TAM NOBODY, who sold his name first. Way to get rich: money that does not exist yet.
// What is owed falls due with the last toll of the act, so every trick here has an end date.
import { LEGS } from '../content.js';
import { digitsOf } from '../fmt.js';

const actOf = s => Math.floor((s.leg ? s.leg.i : 0) / 4);
const digitsOwed = s => (s.debt.owed >= 1 ? digitsOf(s.debt.owed) : 0);
const SLATE = c => (c.g ? 20 : 5);
const weight = c => (digitsOwed(c.s) ? digitsOwed(c.s) + (c.g && c.s.money >= 1 ? digitsOf(c.s.money) : 0) : 1);
const underWater = s => s.debt.owed > s.money;

export default [
  {
    id: 'tam.weight_of_it', backer: 'tam', name: 'The Weight of It', rarity: 0, opens: 'debt',
    text: 'Every sale is multiplied by the number of digits in what you owe.',
    gild: 'While you owe, the digits of the money in your hand are counted too.',
    counter: c => ({ n: weight(c), label: 'times, for the digits' }),
    hooks: {
      saleMult(c, e) { e.mult(weight(c), 'The Weight of It'); },
      afterSale(c, e) { if (e.src === 'thumb' && weight(c) > 1) c.h.fire(weight(c) + ' digits', weight(c)); },
    },
  },
  {
    id: 'tam.on_the_slate', backer: 'tam', name: 'On the Slate', rarity: 0, opens: 'debt',
    text: 'You can buy what you cannot afford: the rest goes on your debt, until you owe five tolls.',
    gild: 'The slate is good for twenty tolls.',
    counter: c => ({ n: Math.min(SLATE(c), Math.floor(c.s.debt.owed / c.h.tollBase())), max: SLATE(c), label: 'tolls owed' }),
    hooks: {
      credit(c, e) { e.n += Math.max(0, SLATE(c) * c.h.tollBase() - c.s.debt.owed); },
      onBuy(c, e) { if (e.short > 0) c.h.fire('on the slate'); },
      onHire(c, e) { if (e.short > 0) c.h.fire('on the slate'); },
    },
  },
  {
    id: 'tam.wet_ink', backer: 'tam', name: 'Wet Ink', rarity: 0, opens: 'debt',
    text: 'For ten seconds after you borrow, while the ink is wet, every sale by anyone pays x5.',
    gild: 'It pays x12.',
    init: { until: 0 },
    counter: c => (c.me.until > c.s.t ? { n: Math.ceil((c.me.until - c.s.t) / 1000), max: 10, label: 'seconds wet' } : null),
    hooks: {
      onBorrow(c) { c.me.until = c.s.t + 10000; c.h.fire('the ink is wet', c.g ? 12 : 5); },
      saleMult(c, e) { if (c.me.until > c.s.t) e.mult(c.g ? 12 : 5, 'Wet Ink'); },
      onLegEnd(c) { c.me.until = 0; },
    },
  },
  {
    id: 'tam.famous_for_it', backer: 'tam', name: 'Famous for It', rarity: 0, opens: 'debt',
    text: 'Each new digit your debt reaches in an act brings that many people to stare at you.',
    gild: 'They each bring a friend, and nobody goes home at a toll while you still owe.',
    init: { best: 0 },
    counter: c => ({ n: Math.max(c.me.best, digitsOwed(c.s)), label: 'digits seen' }),
    hooks: {
      onTick(c) {
        const d = digitsOwed(c.s); if (d <= c.me.best) return;
        let n = 0; for (let k = c.me.best + 1; k <= d; k++) n += k;
        c.me.best = d; n *= c.g ? 2 : 1;
        c.h.crowd(n); c.h.fire(n + ' came to stare');
      },
      onLegStart(c, e) { if (e.leg % 4 === 0) c.me.best = digitsOwed(c.s); },
      goHome(c, e) { if (c.g && c.s.debt.owed > 0) e.stay = 1; },
    },
  },
  {
    id: 'tam.paid_first', backer: 'tam', name: 'Paid First', rarity: 1, opens: 'debt',
    text: 'Customers pay the brim price before you pour, and whatever you then fail to pour is added to your debt.',
    gild: 'A dead-centre pour owes nothing for what you left out.',
    counter: c => ({ n: Math.floor(c.s.debt.owed / c.h.tollBase()), label: 'tolls owed' }),
    hooks: {
      saleRings(c, e) { if (e.src === 'thumb' && e.ringN < c.s.rings) { e.data.short = e.ringN; e.ringN = c.s.rings; } },
      afterSale(c, e) {
        if (e.src !== 'thumb' || !e.data.short) return;
        if (c.g && e.verdict === 'true') { c.h.fire('nothing owed'); return; }
        const brim = c.h.ringValue(c.s.rings) * e.mults.reduce((x, m) => (m.id === 'Brim' ? x * m.x : x), 1);
        const poured = c.h.ringValue(e.data.short) / brim;
        c.h.debt(e.total * (1 - poured));
        c.h.fire('paid first');
      },
      onCrack(c, e) {          // they had already paid for that one
        if (e.fell) return;
        c.h.money(e.value); c.h.debt(e.value);
        c.h.fire('they had already paid');
      },
    },
  },
  {
    id: 'tam.somebody_elses', backer: 'tam', name: "Somebody Else's", rarity: 1, opens: 'debt',
    text: 'Once an act, pin your whole debt on the customer in front of you, who walks into the sea with it.',
    gild: 'They leave their purse behind, with as much in it as they took.',
    init: { act: -1 },
    counter: c => ({ n: c.me.act === actOf(c.s) ? 0 : 1, max: 1, label: 'pins left' }),
    button: c => ({ label: 'Pin it on them', ready: c.s.phase === 'stall' && !c.s.pour && c.me.act !== actOf(c.s) && c.s.debt.owed > 0 }),
    hooks: {
      onAct(c) {
        const owed = c.s.debt.owed;
        c.me.act = actOf(c.s);
        c.h.debt(-owed);
        if (c.g) c.h.money(owed);
        c.h.emit('say', { who: 'customer', line: 'Is there something on my back?' });
        c.h.newCustomer();
        c.h.fire('pinned');
      },
    },
  },
  {
    id: 'tam.nobody_pays', backer: 'tam', name: 'Nobody Pays', rarity: 1, opens: 'debt',
    text: 'Once an act, a toll you cannot pay goes on your debt at double and costs no lamp, unless a boss is watching.',
    gild: 'Twice an act, and Nobody tips you three pearls each time.',
    init: { act: -1, n: 0 },
    counter: c => ({ n: (c.g ? 2 : 1) - (c.me.act === actOf(c.s) ? c.me.n : 0), max: c.g ? 2 : 1, label: 'tolls Nobody will pay' }),
    hooks: {
      onTollDue(c, e) {
        if (e.forgiven || LEGS[c.s.leg.i].boss) return;
        const act = actOf(c.s); if (c.me.act !== act) { c.me.act = act; c.me.n = 0; }
        if (c.me.n >= (c.g ? 2 : 1)) return;
        c.me.n++; e.forgiven = true;
        c.h.debt(e.due * 2);
        if (c.g) c.h.pearls(3);
        c.h.fire('Nobody paid');
      },
    },
  },
  {
    id: 'tam.under_water', backer: 'tam', name: 'Under Water', rarity: 2, opens: 'debt',
    text: 'While you owe more than you are holding, every sale by anyone pays x8.',
    gild: 'It pays x20.',
    init: { on: false },
    counter: c => ({ n: underWater(c.s) ? (c.g ? 20 : 8) : 1, label: underWater(c.s) ? 'times, under water' : 'time, head above water' }),
    hooks: {
      saleMult(c, e) { if (underWater(c.s)) e.mult(c.g ? 20 : 8, 'Under Water'); },
      onTick(c) {
        const on = underWater(c.s); if (on === c.me.on) return;
        c.me.on = on; c.h.fire(on ? 'under water' : 'you surfaced', on ? (c.g ? 20 : 8) : undefined);
      },
    },
  },
];
