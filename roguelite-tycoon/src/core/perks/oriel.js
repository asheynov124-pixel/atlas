// ORIEL, the rememberer. Way to get rich: do it perfectly once, then never do it again.
import { WARES } from '../content.js';
import { PERK_BY_ID } from './index.js';          // only read while the game runs

const handed = c => c.s.wares.map((w, i) => (w.hand && w.n ? i : -1)).filter(i => i >= 0);
const times = e => Math.min(1e12, e.mults.reduce((a, m) => a * m.x, 1));     // every named multiplier of a finished sale

// --- Forget Me: a forgotten perk goes on living in the Hands. Each of their sales looks like a thumb sale to it.
const SALE = ['saleRings', 'saleAdd', 'saleMult', 'salePrice', 'afterSale'];
const REST = ['crowdGain', 'crowdLoss', 'handCopy', 'handCycle', 'shelfRate', 'shelfCap', 'shelfPlaces', 'buyCost', 'milestoneX', 'tollDue', 'debtTerms', 'goHome', 'draftCards',
  'onHandSale', 'onShelve', 'onShelfTick', 'onShelfSell', 'onCrowd', 'onBuy', 'onMilestone', 'onHire', 'onBorrow', 'onRepay', 'onLegStart', 'onLegEnd', 'onTollDue', 'onTollPaid', 'onTollMissed', 'onGather', 'onTick'];
const giftCtx = (c, i) => {
  const g = c.me.gifts[i], h = Object.create(c.h);
  h.after = (ms, data) => c.h.after(ms, { gift: i, data });
  return { s: c.s, me: g.me, g: g.g, id: g.id, h };
};
const each = (c, hook, f) => { for (let i = 0; i < c.me.gifts.length; i++) { const fn = PERK_BY_ID[c.me.gifts[i].id].hooks[hook]; if (fn) f(fn, giftCtx(c, i)); } };
function saleHook(hook) {
  return (c, e) => {
    if (!c.me.gifts.length) { if (hook === 'afterSale') remember(c, e); return; }
    if (hook === 'afterSale') remember(c, e);
    if (e.src === 'thumb') return;                 // you no longer can
    if (e.src !== 'hand') return each(c, hook, (fn, x) => fn(x, e));
    const { src, verdict, over, tap, msToCrack, line, held } = e, cp = c.s.copy || { ring: 1, verdict: 'honest' }, how = c.me.how[cp.ring] || {};
    e.src = 'thumb'; e.verdict = cp.verdict; e.over = how.over || 0; e.tap = !!how.tap; e.held = how.held || 0;
    e.msToCrack = how.msToCrack == null ? null : how.msToCrack; e.line = cp.verdict === 'greedy' ? null : cp.ring;
    try { each(c, hook, (fn, x) => fn(x, e)); } finally { Object.assign(e, { src, verdict, over, tap, msToCrack, line, held }); }
  };
}
// How you did it, so the Hands can do it the same way.
function remember(c, e) { if (e.src === 'thumb' && e.ringN <= 40) c.me.how[e.ringN] = { over: e.over || 0, tap: !!e.tap, held: e.held || 0, msToCrack: Number.isFinite(e.msToCrack) ? e.msToCrack : null }; }
const teachable = d => !!d && d.backer !== 'oriel' && !d.button && SALE.some(k => d.hooks[k]);
const newest = s => s.perks.map(p => p.id).reverse().find(id => teachable(PERK_BY_ID[id]));
const forgetHooks = {
  onTimer(c, d) { const g = d && c.me.gifts[d.gift], fn = g && PERK_BY_ID[g.id].hooks.onTimer; if (fn) fn(giftCtx(c, d.gift), d.data); },
  onAct(c) {
    const id = newest(c.s); if (!id || c.me.gifts.length >= (c.g ? 2 : 1)) return;
    const p = c.h.perk(id), gift = { id, g: p.gilded, me: JSON.parse(JSON.stringify(p.me)) };
    c.h.losePerk(id); c.me.gifts.push(gift);
    c.h.fire('the Hands know ' + PERK_BY_ID[id].name);
  },
};
for (const k of SALE) forgetHooks[k] = saleHook(k);
for (const k of REST) forgetHooks[k] = (c, e) => { if (c.me.gifts.length && !(e.sale && e.sale.src === 'thumb')) each(c, k, (fn, x) => fn(x, e)); };

export default [
  {
    id: 'oriel.the_good_one', backer: 'oriel', name: 'The Good One', rarity: 0,
    text: 'Hands copy your best pour since the last toll instead of your last one, up to four rings past the brim.',
    gild: 'Your best pour of the whole night.',
    init: { fresh: true },
    counter: c => (c.s.copy ? { n: c.s.copy.ring, max: c.s.rings + 4, label: 'rings remembered' } : null),
    hooks: {
      handCopy(c, e) {
        e.ring = Math.min(e.ring, c.s.rings + 4);
        if (!c.me.fresh && c.s.copy && e.ring < c.s.copy.ring) e.keep = true;
      },
      afterSale(c, e) {
        if (e.src !== 'thumb') return;
        const r = Math.min(e.ringN, c.s.rings + 4), was = c.s.copy ? c.s.copy.ring : 0;
        if (e.verdict !== 'honest' && e.verdict !== 'true' && (c.me.fresh || r > was)) c.h.setCopy(r, e.verdict === 'greedy' ? 'greedy' : 'honest');
        if (c.me.fresh || r > (c.me.best || 0)) { c.me.best = r; c.h.fire('that one'); }
        c.me.fresh = false;
      },
      onLegStart(c) { if (!c.g) { c.me.fresh = true; c.me.best = 0; } },
    },
  },
  {
    id: 'oriel.all_together', backer: 'oriel', name: 'All Together Now', rarity: 0,
    text: 'Land a pour dead centre and every Hand sells at once, again for each one in a row, up to four times.',
    gild: 'Up to eight times.',
    init: { n: 0 },
    counter: c => ({ n: c.me.n, max: c.g ? 8 : 4, label: 'in a row' }),
    hooks: {
      afterSale(c, e) {
        if (e.src !== 'thumb' || e.depth) return;
        if (e.verdict !== 'true') { c.me.n = 0; return; }
        c.me.n = Math.min(c.g ? 8 : 4, c.me.n + 1);
        const l = handed(c); if (!l.length) return;
        for (let k = 0; k < c.me.n; k++) for (const i of l) c.h.handGo(i);
        c.h.fire(c.me.n > 1 ? 'all together, ' + c.me.n + ' times' : 'all together');
      },
      onCrack(c) { c.me.n = 0; },
    },
  },
  {
    id: 'oriel.twice_told', backer: 'oriel', name: 'Twice Told', rarity: 0,
    text: 'Stop at the same ring as your last pour and it sells again, once more for each in a row, up to five.',
    gild: 'Up to nine.',
    init: { ring: 0, n: 0 },
    counter: c => ({ n: c.me.n, max: c.g ? 9 : 5, label: c.me.ring ? 'extra at ring ' + c.me.ring : 'extra' }),
    hooks: {
      afterSale(c, e) {
        if (e.src !== 'thumb') return;
        c.me.n = e.ringN === c.me.ring ? Math.min(c.g ? 9 : 5, c.me.n + 1) : 0; c.me.ring = e.ringN;
        for (let k = 0; k < c.me.n; k++) c.h.sell({ ware: e.ware, ringN: e.ringN, stall: e.stall, x: times(e), label: 'Twice Told' });
        if (c.me.n) c.h.fire('told again', c.me.n + 1);
      },
      onCrack(c) { c.me.n = 0; c.me.ring = 0; },
    },
  },
  {
    id: 'oriel.daydream', backer: 'oriel', name: 'Daydream', rarity: 0,
    text: 'For every four seconds you leave the glass alone the Hands pour one ring deeper, up to three. Touch it and they wake.',
    gild: 'Up to four rings, and one every three seconds.',
    init: { d: 0 },
    counter: c => ({ n: c.me.d, max: c.g ? 4 : 3, label: 'rings deeper' }),
    hooks: {
      saleRings(c, e) { if (e.src === 'hand') e.ringN += c.me.d; },
      onTick(c) {
        const d = Math.min(c.g ? 4 : 3, Math.floor(c.h.idleMs() / (c.g ? 3000 : 4000)));
        if (d > c.me.d) c.h.fire('drifting off');
        c.me.d = d;
      },
      onPress(c) { c.me.d = 0; },
      onLegEnd(c) { c.me.d = 0; },
    },
  },
  {
    id: 'oriel.again_again', backer: 'oriel', name: 'Again, Again', rarity: 1,
    text: 'Leave the glass alone for three seconds and your last ten seconds of sales repeat, over and over, until you touch it.',
    gild: 'Each time round it plays faster, up to four times the speed.',
    init: { rec: [], tape: null, p: 0, i: 0, round: 0 },
    counter: c => (c.me.tape ? { n: c.me.round + 1, label: 'time round' } : c.me.rec.length ? { n: c.me.rec.length, label: 'sales remembered' } : null),
    hooks: {
      afterSale(c, e) {
        if (c.me.tape || (e.src !== 'thumb' && e.src !== 'shelf')) return;
        c.me.rec.push({ t: c.s.t, ware: e.ware, ringN: e.ringN, x: times(e), stall: e.src === 'shelf' ? e.stall : null });
        while (c.me.rec.length > 60 || c.me.rec[0].t < c.s.t - 10000) c.me.rec.shift();
      },
      onPress(c) { c.me.tape = null; },
      onTick(c, e) {
        const m = c.me;
        if (!m.tape) {
          if (!m.rec.length || c.h.idleMs() < 3000) return;
          const from = m.rec[m.rec.length - 1].t - 10000;
          m.tape = m.rec.map(r => ({ d: r.t - from, ware: r.ware, ringN: r.ringN, x: r.x, stall: r.stall }));
          m.p = m.tape[0].d; m.i = 0; m.round = 0; c.h.fire('again');     // no silence before the first note
        }
        m.p += e.ms * (c.g ? Math.min(4, 1 + m.round) : 1);
        while (m.i < m.tape.length && m.tape[m.i].d <= m.p) {
          const r = m.tape[m.i++];
          c.h.sell({ ware: r.ware, ringN: r.ringN, x: r.x, label: 'Again', ...(r.stall == null ? {} : { stall: r.stall }) });
        }
        if (m.p >= 10000) { m.p -= 10000; m.i = 0; m.round = Math.min(999, m.round + 1); c.h.fire('again'); }
      },
      onLegEnd(c) { c.me.rec = []; c.me.tape = null; },
    },
  },
  {
    id: 'oriel.follow_my_lead', backer: 'oriel', name: 'Follow My Lead', rarity: 1,
    text: 'Every Hand sells whatever ware is in your bottle, at its own speed.',
    gild: 'All of them at the speed of your quickest Hand.',
    init: { t: -9999 },
    counter: c => ({ n: handed(c).length, label: 'Hands following' }),
    hooks: {
      saleAdd(c, e) {
        if (e.src !== 'hand' || e.ware === c.s.fill) return;
        const worth = i => WARES[i].value * c.s.wares[i].n * c.s.wares[i].x;
        e.stall *= worth(c.s.fill) / worth(e.ware);           // its own grip and pace, your ware
      },
      handCycle(c, e) { if (c.g) { const q = handed(c); if (q.length) e.ms *= Math.min(1, Math.min(...q.map(i => WARES[i].cycle)) / WARES[e.ware].cycle); } },
      afterSale(c, e) { if (e.src === 'hand' && e.ware !== c.s.fill && c.s.t - c.me.t >= 2500) { c.me.t = c.s.t; c.h.fire('following'); } },
    },
  },
  {
    id: 'oriel.early_retirement', backer: 'oriel', name: 'Early Retirement', rarity: 1,
    text: 'Press to put the bottle away until the next toll is settled: you cannot pour, and your Hands work four times as fast.',
    gild: 'Eight times as fast.',
    init: { out: false },
    counter: c => (c.me.out ? { n: c.g ? 8 : 4, label: 'times as fast' } : null),
    button: c => ({ label: c.me.out ? 'Retired' : 'Put it away', ready: !c.me.out && c.s.phase === 'stall' && !c.s.pour && handed(c).length > 0 }),
    hooks: {
      onAct(c) { c.me.out = true; c.h.fire('put away', c.g ? 8 : 4); },
      mayPress(c, e) { if (c.me.out) e.why = 'You put the bottle away.'; },
      handCycle(c, e) { if (c.me.out) e.ms /= c.g ? 8 : 4; },
      onLegStart(c) { c.me.out = false; },
      onLegEnd(c) { c.me.out = false; },
    },
  },
  {
    id: 'oriel.forget_me', backer: 'oriel', name: 'Forget Me', rarity: 2,
    text: 'Press to forget your newest perk that is not mine: from then on every Hand obeys it, and you do not.',
    gild: 'You may forget a second one.',
    needs: s => !!newest(s),
    init: { gifts: [], how: {} },
    counter: c => (c.me.gifts.length ? { n: c.me.gifts.length, max: c.g ? 2 : 1, label: 'Hands know ' + c.me.gifts.map(g => PERK_BY_ID[g.id].name).join(' and ') } : null),
    button: c => { const id = newest(c.s), left = c.me.gifts.length < (c.g ? 2 : 1); return { label: left && id ? 'Forget ' + PERK_BY_ID[id].name : 'Forgotten', ready: left && !!id }; },
    hooks: forgetHooks,
  },
];
