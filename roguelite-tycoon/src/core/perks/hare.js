// THE HARE, the Moon's runaway husband. Way to get rich: wagers with the stake and the odds in plain sight.
// Nothing here is hidden luck: what is in the bottle, how many cups are left and what a toss can do are all on show.
import * as E from '../engine.js';
import { WARES } from '../content.js';
import { fmt } from '../fmt.js';

const thumb = e => e.src === 'thumb';
const good = e => e.verdict === 'honest' || e.verdict === 'true';
// Wrong Bottle: the cheapest ware you do not own yet, or the grandest there is.
const beyond = s => { const i = s.wares.findIndex(w => !w.n); return i < 0 ? WARES.length - 1 : i; };
const rollBottle = c => { c.me.hot = c.h.chance(c.g ? 1 / 2 : 1 / 4); };
// Under a Cup: how many cups are left, and which one it is (never shown). Gilding halves the row on the spot.
const cups = c => (c.g && c.me.left > 4 ? { left: 4, at: (c.me.at - 1) % 4 + 1 } : { left: c.me.left, at: c.me.at });
const hide = c => { c.me.left = c.g ? 4 : 8; c.me.at = c.h.int(1, c.me.left); };
const isBrim = (c, e) => thumb(e) && e.ringN >= c.s.rings;

export default [
  {
    id: 'hare.wrong_bottle', backer: 'hare', name: 'Wrong Bottle', rarity: 0,
    text: 'One bottle in four holds a ware you have not reached yet: you see it before you pour, and it pays x8.',
    gild: 'One bottle in two.',
    init: { hot: false, held: false },
    counter: c => ({ n: c.me.hot ? 8 : 1, max: 8, label: c.me.hot ? 'not your bottle' : 'your own bottle' }),
    hooks: {
      onTake(c) { rollBottle(c); },
      ringRate(c, e) { if (c.me.hot) e.ware = beyond(c.s); },
      onPress(c) { c.me.held = true; },
      saleMult(c, e) { if (thumb(e) && c.me.hot) e.mult(8, 'Wrong Bottle'); },
      onShelve(c, e) { if (!c.me.held) return; c.me.held = false; if (c.me.hot) { e.bottle.stall *= 8; c.h.fire('corked', 8); } rollBottle(c); },
      afterSale(c, e) { if (!thumb(e)) return; c.me.held = false; if (c.me.hot) c.h.fire('not yours', 8); rollBottle(c); },
      onCrack(c, e) { if (e.fell) return; c.me.held = false; rollBottle(c); },
    },
  },
  {
    id: 'hare.dust', backer: 'hare', name: 'Dead Centre or Dust', rarity: 0,
    text: 'Dead-centre pours pay x5, and honest pours that miss the centre pay nothing.',
    gild: 'Dead centres in a row pay x5, x10, x15 and so on, up to x50.',
    init: { n: 0 },
    counter: c => ({ n: c.g ? 5 * Math.min(10, c.me.n + 1) : 5, max: c.g ? 50 : 5, label: 'for dead centre' }),
    hooks: {
      saleMult(c, e) {
        if (!thumb(e) || !good(e)) return;
        if (e.verdict === 'true') e.mult(c.g ? 5 * Math.min(10, c.me.n + 1) : 5, 'Dead Centre'); else e.mult(0, 'Dust');
      },
      afterSale(c, e) {
        if (!thumb(e)) return;
        if (e.verdict === 'true') { c.me.n++; c.h.fire('dead centre', c.g ? 5 * Math.min(10, c.me.n) : 5); }
        else { c.me.n = 0; if (e.verdict === 'honest') c.h.fire('dust'); }
      },
      onCrack(c, e) { if (!e.fell) c.me.n = 0; },
    },
  },
  {
    id: 'hare.ahead', backer: 'hare', name: 'Ahead of the Tide', rarity: 0,
    text: 'Pay the Moon with half the time still left and nobody goes home.',
    gild: 'And forty strangers come to see why.',
    init: { won: false },
    counter: c => (c.s.phase === 'stall' ? { n: Math.max(0, Math.ceil((c.h.left() - c.s.leg.dur / 2) / 1000)), label: 'seconds to make it' } : null),
    hooks: {
      onLegStart(c) { c.me.won = false; },
      onTollPaid(c, e) { c.me.won = e.early > 0 && e.early >= c.s.leg.dur / 2; if (c.me.won) c.h.fire('nobody leaves'); },
      onLegEnd(c) { if (c.me.won && c.g) c.h.crowd(40); },
      goHome(c, e) { if (c.me.won) e.stay = Math.max(e.stay, 1); },
    },
  },
  {
    id: 'hare.pawned_watch', backer: 'hare', name: 'Pawned Watch', rarity: 0,
    text: 'Press to burn ten seconds of the clock: the next bottle you pour pays x12.',
    gild: 'Burn as often as you dare before you pour: x12, x24, x36, until the clock runs out.',
    init: { n: 0, held: false },
    counter: c => (c.me.n ? { n: 12 * c.me.n, label: 'on the next bottle' } : null),
    button: c => ({ label: 'Burn ten seconds', ready: c.s.phase === 'stall' && !c.s.leg.waiting && c.h.left() > 12000 && (c.g || !c.me.n) }),
    hooks: {
      onAct(c) { c.me.n++; c.h.time(-10000); c.h.fire('tick tock', 12 * c.me.n); },
      onPress(c) { c.me.held = true; },
      saleMult(c, e) { if (thumb(e) && c.me.n) e.mult(12 * c.me.n, 'Pawned Watch'); },
      onShelve(c, e) { if (!c.me.held) return; c.me.held = false; if (c.me.n) { e.bottle.stall *= 12 * c.me.n; c.h.fire('corked', 12 * c.me.n); } c.me.n = 0; },
      afterSale(c, e) { if (!thumb(e)) return; c.me.held = false; if (c.me.n) c.h.fire('time well spent', 12 * c.me.n); c.me.n = 0; },
      onCrack(c, e) { if (e.fell) return; c.me.held = false; if (c.me.n) c.h.fire('time wasted'); c.me.n = 0; },
      onLegEnd(c) { c.me.n = 0; },
    },
  },
  {
    id: 'hare.call_it', backer: 'hare', name: 'Call It', rarity: 1,
    text: 'Toss for any toll but the last: call it right and it is free, call it wrong and it doubles, but the next toss is yours.',
    gild: 'Call it right and she pays you the toll instead.',
    needs: s => s.leg.i < 9,
    init: { state: '', sure: false },
    counter: c => (c.me.state ? { n: c.me.state === 'free' ? 0 : 2, label: c.me.state === 'free' ? 'toll waived' : 'tolls owed' } : c.me.sure ? { n: 1, max: 1, label: 'toss is yours' } : { n: 1, max: 2, label: 'chance' }),
    button: c => ({ label: c.me.state ? 'Called' : c.me.sure ? 'Toss, certain' : 'Toss, 1 in 2', ready: c.s.phase === 'stall' && !c.me.state && c.s.leg.i < 11 }),
    hooks: {
      onLegStart(c) { c.me.state = ''; },
      onAct(c) {
        const won = c.me.sure || c.h.chance(0.5), odds = c.me.sure ? 1 : 0.5, due = c.h.toll();
        c.me.state = won ? 'free' : 'double'; c.me.sure = !won;
        c.h.emit('gamble', { won, odds, stake: 'toll' });
        if (won && c.g) c.h.money(due);
        c.h.fire(won ? (c.g ? 'she pays you' : 'free') : 'double');
      },
      tollDue(c, e) { if (c.me.state) e.due *= c.me.state === 'free' ? 0 : 2; },
    },
  },
  {
    id: 'hare.under_a_cup', backer: 'hare', name: 'Under a Cup', rarity: 1,
    text: 'The Hare has hidden x25 under one of your next eight brims; find it and he hides another.',
    gild: 'Under one of your next four.',
    init: { left: 8, at: 8 },
    counter: c => ({ n: cups(c).left, max: c.g ? 4 : 8, label: 'cups left' }),
    hooks: {
      onTake(c) { hide(c); },
      saleMult(c, e) { if (!e.preview && isBrim(c, e) && cups(c).at === 1) e.mult(25, 'Under a Cup'); },   // a preview must not give it away
      afterSale(c, e) {
        if (!isBrim(c, e)) return;
        const q = cups(c);
        if (q.at === 1) { c.h.fire('found it', 25); hide(c); }
        else { c.me.left = q.left - 1; c.me.at = q.at - 1; c.h.fire('1 in ' + c.me.left); }
      },
    },
  },
  {
    id: 'hare.way_round', backer: 'hare', name: 'Another Way Round', rarity: 1,
    text: 'You may take two stops on the lane instead of one, and the Moon doubles the next toll for it.',
    gild: 'You may take every stop you can reach, and she still only doubles it once.',
    needs: s => s.leg.i < 9,
    init: { left: 0, went: false, x: 1 },
    counter: c => (c.me.x > 1 || c.me.went ? { n: 2, label: 'tolls owed' } : null),
    button: c => {
      const n = c.s.phase === 'lane' ? E.laneChoices(c.s).length : 0;
      return { label: c.me.left ? 'Coming back' : c.g ? 'Take them all' : 'Take two stops', ready: n > 1 && !c.me.went };
    },
    hooks: {
      onAct(c) { c.me.left = c.me.left ? 0 : Math.min(c.g ? 9 : 1, E.laneChoices(c.s).length - 1); },
      onWalkOn(c, e) { if (c.me.left > 0) { c.me.left--; c.me.went = true; e.back = true; c.h.fire('back up the lane'); } },
      tollDue(c, e) { e.due *= c.me.x; },
      onLegStart(c) { c.me.x = c.me.went ? 2 : 1; c.me.went = false; c.me.left = 0; if (c.me.x > 1) c.h.fire('toll doubled', 2); },
      onLegEnd(c) { c.me.x = 1; },
    },
  },
  {
    id: 'hare.let_it_ride', backer: 'hare', name: 'Let It Ride', rarity: 2,
    text: 'Each honest pour also adds its price to a pot: press to take it times its pours, up to x10, before any other pour empties it.',
    gild: 'Up to x25.',
    init: { pot: 0, n: 0 },
    counter: c => ({ n: Math.min(c.g ? 25 : 10, c.me.n), max: c.g ? 25 : 10, label: 'riding' }),
    button: c => ({ label: c.me.n ? 'Take ' + fmt(c.me.pot * Math.min(c.g ? 25 : 10, c.me.n), { short: true }) : 'Empty pot', ready: c.s.phase === 'stall' && c.me.n > 0 }),
    hooks: {
      onAct(c) {
        const x = Math.min(c.g ? 25 : 10, c.me.n), all = c.me.pot * x;
        c.me.pot = 0; c.me.n = 0; c.h.money(all); c.h.fire('taken', x);
      },
      afterSale(c, e) {
        if (!thumb(e)) return;
        if (good(e)) { c.me.pot = Math.min(1e290, c.me.pot + e.total); c.me.n++; c.h.fire('let it ride', Math.min(c.g ? 25 : 10, c.me.n)); }
        else if (c.me.n) { c.me.pot = 0; c.me.n = 0; c.h.fire('there it goes'); }
      },
      onCrack(c, e) { if (!e.fell && c.me.n) { c.me.pot = 0; c.me.n = 0; c.h.fire('there it goes'); } },
    },
  },
];
