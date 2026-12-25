// The run itself: clock, pours, sales, crowd, Hands, shelf, debt, tolls and the walk down the lane.
import { makeStreams, rnd, rweighted, rpick } from './rng.js';
import { TUNE, WARES, LEGS, CLIMBS, BACKERS, VESSELS, WEATHERS } from './content.js';
import { run, runOne, emit, touch, ctxOf, helpers } from './sys.js';
import { PERKS, PACTS, PERK_BY_ID } from './perks/index.js';
import { BOSSES, BOSS_BY_ID, chooseBoss } from './bosses.js';
import { STOP_BY_ID, makeLane } from './stops.js';
import { digitsOf } from './fmt.js';

export const VERSION = 1;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fin = x => (Number.isFinite(x) ? Math.min(x, 1e300) : x > 0 ? 1e300 : 0);
const ok = extra => ({ ok: true, ...extra });
const no = why => ({ ok: false, why });
export const vesselOf = s => VESSELS.find(v => v.id === s.vessel) || VESSELS[0];

// ---------------------------------------------------------------- birth
export function newRun({ seed = 1, vessel = 'errand', tide = 0, meta = null } = {}) {
  const v = VESSELS.find(x => x.id === vessel) || VESSELS[0];
  const m = meta || {};
  const s = {
    v: VERSION, seed: String(seed), rng: makeStreams(seed), rv: 0,
    vessel: v.id, rings: v.rings, tide, tideMe: {}, vesselMe: {},
    meta: { first: false, backers: BACKERS.map(b => b.id), rules: [], lost: null, pawn: [], ...m },
    phase: 'coin', t: 0, acc: 0, ev: [], refused: false,
    money: 0, best: 0, digits: 1, earned: 0, crowd: 1, away: 0,
    wares: WARES.map((w, i) => ({ n: i === 0 ? 1 : 0, x: 1, hand: false, cyc: 0 })),
    fill: 0, fillAuto: true, pour: null, readyAt: 0, readyFrom: 0, lastTouch: 0, lastHonest: 0,
    cust: null, nextCust: null, seq: 0, streak: 0, copy: null,
    leg: null, toll: null, lamps: tide >= 3 ? 2 : TUNE.lamps, lampsMax: tide >= 3 ? 2 : TUNE.lamps, pearls: 0,
    shelf: { open: false, slots: [] }, debt: { open: false, owed: 0 },
    field: [], fieldId: 1, timers: [],
    perks: [], favour: {}, snubbed: {}, weather: null, boss: null, boss2: null, bossNamed: null,
    visitor: null, queueDrafts: [], draft: null, lane: null, stop: null, node: null, nextLeg: {}, result: null, over: null,
    sum: null, sumAt: 0, bigSum: null, recent: [], depth: 0,
    ledger: {}, stats: { honest: 0, true: 0, greedy: 0, under: 0, crack: 0, sales: 0, bySrc: {}, legTimes: [], picks: [], offers: [], missed: 0, bigSale: 0, moneyAt: [] },
  };
  s.lane = makeLane(s);
  s.visitor = s.meta.first ? firstOf(s, ['brack']) : rpick(s, tablesOpen(s), 'lane');
  if (v.start) {
    if (v.start.debt) { s.debt.open = true; s.debt.owed = v.start.debt; }
  }
  if (s.meta.rules.includes('pearl')) s.pearls += 2;
  if (s.meta.rules.includes('lamp')) { s.lamps++; s.lampsMax++; }
  return s;
}
const firstOf = (s, ids) => ids.find(id => tablesOpen(s).includes(id)) || tablesOpen(s)[0];
// Backers who are known and still have something to offer.
export function tablesOpen(s) {
  const has = b => PERKS.some(p => p.backer === b && !s.perks.some(q => q.id === p.id));
  const list = s.meta.backers.filter(has);
  if (list.length) return list;
  return BACKERS.map(b => b.id).filter(has).length ? BACKERS.map(b => b.id).filter(has) : ['brack'];
}

export function setPhase(s, to) { const from = s.phase; s.phase = to; emit(s, 'phase', { from, to }); }

// ---------------------------------------------------------------- the three words
export const worthOf = (s, i) => WARES[i].value * s.wares[i].n * s.wares[i].x;
export function stallWorth(s) { let w = 0; for (let i = 0; i < WARES.length; i++) w += worthOf(s, i); return fin(w); }
export function ringValue(s, n) { const v = vesselOf(s); return n < 1 ? 0 : fin(v.first * Math.pow(v.base, n - 1)); }

// ---------------------------------------------------------------- pouring
const msPerRing = s => vesselOf(s).msPerRing;
export function posAt(s, p, t) {
  const u = Math.max(0, (t - p.t0) * p.rate / msPerRing(s));
  // The climbs are drawn for six rings; other vessels are stretched to match.
  const k = s.rings > 6 ? s.rings / 6 : 1;
  return p.start + CLIMBS[WARES[p.ware].climb](u / k) * k;
}
export function timeTo(s, p, pos) {
  if (!Number.isFinite(pos)) return Infinity;
  if (pos <= p.start) return p.t0;
  let hi = 400; while (posAt(s, p, p.t0 + hi) < pos) { hi *= 2; if (hi > 6e5) return Infinity; }
  let lo = 0; for (let i = 0; i < 34; i++) { const m = (lo + hi) / 2; if (posAt(s, p, p.t0 + m) < pos) lo = m; else hi = m; }
  return p.t0 + hi;
}
export function setCrack(s, p) {
  const e = p.air ? { at: p.air } : run(s, 'crackAt', { at: s.rings + WARES[p.ware].room, rings: s.rings, ware: p.ware });
  p.crackAt = Number.isFinite(e.at) ? Math.max(1.2, e.at) : 99;
  p.crackT = timeTo(s, p, p.crackAt);
  if (!Number.isFinite(p.crackT)) p.crackT = p.t0 + 6e5;
}
export function makePour(s, t0) {
  const r = run(s, 'ringRate', { rate: 1, ware: s.fill, start: 0 });
  const p = { t0, rate: Math.max(0.05, r.rate), start: r.start, ware: r.ware, lastRing: Math.floor(r.start), told: false, crackAt: 0, crackT: 0, free: false, autoTap: false };
  setCrack(s, p);
  return p;
}
export function judge(s, p, t, { shelve = false } = {}) {
  const c = s.cust, held = t - p.t0;
  let pos = posAt(s, p, t);
  const tap = held < TUNE.tapMs;
  const e = { pos, ring: 1, line: c.line, kind: c.kind, off: null, verdict: 'under', over: 0, tap, shelve, heldMs: held, free: p.free };
  if (t >= p.crackT) { e.verdict = 'cracked'; e.ring = Math.max(1, Math.floor(p.crackAt)); return e; }
  e.ring = Math.max(1, Math.floor(pos + TUNE.snap));
  if (p.free) e.verdict = 'dare';
  else if (c.line == null) e.verdict = e.ring >= s.rings ? 'true' : 'dare';
  else {
    e.off = t - timeTo(s, p, c.line);
    const d = pos - c.line;
    if (Math.abs(d) <= c.trueWindow) e.verdict = 'true';
    else if (Math.abs(d) <= c.window || (c.line === 1 && d < 0)) e.verdict = 'honest';
    else if (d > 0) { e.verdict = 'greedy'; e.over = Math.max(1, Math.ceil(d - c.window)); }
    if (e.verdict === 'true' || e.verdict === 'honest') e.ring = Math.max(1, c.line);
    if (e.verdict === 'honest' && c.line === 1 && d < 0) e.off = 0;
  }
  return run(s, 'judgeRelease', e);
}
function startPour(s, t) {
  if (s.leg.waiting) startClock(s);
  s.pour = makePour(s, Math.max(t, s.readyAt));
  s.lastTouch = s.t;
  run(s, 'onPress', { ware: s.fill });
  emit(s, 'press', { ware: s.fill });
}
function letGo(s, t, shelve) {
  const p = s.pour;
  if (t < p.t0) { p.autoTap = true; return ok(); }       // tapped while the bottle slid in: serve it the moment it lands
  if (shelve && s.shelf.open && freePlace(s) < 0) shelve = false;
  if (!s.shelf.open) shelve = false;
  const j = judge(s, p, t, { shelve });
  if (j.verdict === 'cracked') { crack(s, false); return ok({ verdict: 'cracked' }); }
  s.pour = null; s.lastTouch = s.t;
  s.readyFrom = t; s.readyAt = t + TUNE.slideMs;
  if (shelve) {
    shelveBottle(s, { ware: p.ware, ringN: Math.min(j.ring, s.rings) });   // a cork will not go in past the brim
    nextCustomer(s);
    return ok({ verdict: 'shelved' });
  }
  sell(s, { src: 'thumb', ware: p.ware, ringN: j.ring, verdict: j.verdict, over: j.over, line: j.line, tap: j.tap, off: j.off, msToCrack: p.crackT - t, held: j.heldMs, at: t });
  nextCustomer(s);
  return ok({ verdict: j.verdict });
}
// A pour with no glass round it: goes on from ring `from` and falls at `to`. Only from onCrack, while the thumb is down. Owes nobody a measure.
export function hangPour(s, from, to, ware) {
  const p = s.pour = { t0: s.t, rate: 1, start: Math.max(1, from), ware, lastRing: Math.floor(from), told: false, crackAt: to, crackT: 0, free: true, autoTap: false, air: to };
  setCrack(s, p);
}
// Perks that break glass. `smash` breaks the bottle in the hand; `alsoBreak` lets a sold one fall: every onCrack rule runs, nothing is lost but the sweeping up.
export function smash(s) {
  const p = s.pour; if (!p || p.smash || s.t < p.t0) return false;
  p.smash = true; p.crackAt = Math.max(1, posAt(s, p, s.t) + TUNE.snap); p.crackT = s.t; return true;
}
export function alsoBreak(s, { ringN, ware, value }) {
  s.stats.crack++; s.readyAt = Math.max(s.readyAt, s.t + TUNE.sweepMs);
  run(s, 'onCrack', { pos: ringN, ringN, ware, value, share: 0, free: true, fell: true });
  emit(s, 'crack', { ring: ringN, value: 0, crowdDelta: 0, free: true });
}
// Serve the present customer without the thumb leaving the glass: sell what is in it, then fill again at once.
export function serveHeld(s, t = s.t) {
  const p = s.pour; if (!p || s.depth || t < p.t0) return null;
  const j = judge(s, p, t);
  if (j.verdict === 'cracked') { crack(s); return j; }
  s.pour = null;
  sell(s, { src: 'thumb', ware: p.ware, ringN: j.ring, verdict: j.verdict, over: j.over, line: j.line, tap: j.tap, off: j.off, msToCrack: p.crackT - t, held: j.heldMs, at: t });
  nextCustomer(s); startPour(s, t);
  return j;
}
function crack(s, held = true) {      // held: the thumb is still down (an onCrack rule may then hang a new s.pour in the air)
  const p = s.pour, ringN = Math.max(1, Math.floor(p.crackAt));
  const e = { pos: p.crackAt, ringN, ware: p.ware, value: 0, share: TUNE.crackShare, free: false, smash: !!p.smash, held };
  e.value = quote(s, { src: 'thumb', ware: p.ware, ringN: p.smash ? ringN : Math.min(ringN, s.rings), verdict: 'greedy', over: 0, line: s.cust.line }).total;
  s.pour = null; s.lastTouch = s.t; s.readyFrom = s.t; s.readyAt = s.t + TUNE.sweepMs; s.streak = 0;
  if (s.meta.first && s.stats.crack === 0) e.free = true;      // the first one is a joke, not a wound
  s.stats.crack++;
  run(s, 'onCrack', e);
  const from = s.crowd;
  if (!e.free && e.share > 0) loseCrowd(s, { n: Math.max(1, Math.ceil(s.crowd * e.share)), share: e.share, why: 'crack', over: 0 });
  emit(s, 'crack', { ring: ringN, value: e.value, crowdDelta: s.crowd - from, free: e.free });
  nextCustomer(s);
}

// ---------------------------------------------------------------- customers
const LINE_W = [[5, 5, 4, 1, 0, 0], [5, 5, 4, 2, 0, 0], [4, 5, 4, 2, 1, 0], [4, 5, 4, 3, 1, 0]];
function rollCustomer(s) {
  const seq = s.seq++;
  const e = { line: 1, kind: 'plain', window: TUNE.window, trueWindow: TUNE.trueWindow, hidden: false, seq };
  const lg = s.leg ? s.leg.i : 0;
  if (lg === 0 && seq < 6) e.line = Math.min(s.rings, [1, 3, 2, 1, 4, 2][seq]);
  else if ((lg === 0 && seq === 9) || rnd(s, 'cust') < 0.1) { e.line = null; e.kind = 'dare'; }
  else {
    const w = LINE_W[Math.min(3, lg)];
    const r = 1 + rweighted(s, [0, 1, 2, 3, 4, 5], i => w[i], 'cust');
    e.line = s.rings === 6 ? r : clamp(Math.round(r * s.rings / 6), 1, s.rings);
  }
  run(s, 'lineFor', e);
  return { ...e, face: Math.floor(rnd(s, 'cust') * 1000) };
}
export function nextCustomer(s, o) {
  if (o) { Object.assign(s.cust, { hidden: false }, o); }
  else { s.cust = s.nextCust || rollCustomer(s); s.nextCust = rollCustomer(s); }
  emit(s, 'customer', { line: s.cust.line, kind: s.cust.kind, seq: s.cust.seq });
}

// ---------------------------------------------------------------- the sum. Order is fixed; see CONTRACT section 6.
function work(s, o, preview) {
  const e = { src: 'thumb', ware: 0, verdict: null, over: 0, line: null, tap: false, depth: s.depth, data: {}, msToCrack: null, ...o, preview, mults: [] };
  e.mult = (x, label, id) => { if (Number.isFinite(x) && x !== 1) e.mults.push({ id: id || label, label, x }); };
  run(s, 'saleRings', e);
  e.ringN = clamp(e.ringN, 1, 400);
  e.stall = o.stall != null ? o.stall : stallWorth(s);
  e.ring = ringValue(s, e.ringN); e.crowd = s.crowd;
  run(s, 'saleAdd', e);
  if (e.src === 'thumb' && e.verdict === 'greedy' && e.ringN >= s.rings) e.mult(TUNE.brimX, 'Brim');
  if (o.x && o.x !== 1) e.mult(o.x, o.label || 'Extra');
  if (o.aged) e.mult(o.aged, 'Aged');
  run(s, 'saleMult', e);
  let total = e.stall * e.ring * e.crowd;
  for (const m of e.mults) total *= m.x;
  e.total = fin(total);
  run(s, 'salePrice', e);
  e.total = fin(Math.max(0, e.total));
  return e;
}
export const quote = (s, o) => work(s, o, true);
const MUST_PAY = x => (x < 1 && x > 0 ? 1 : x);
export function sell(s, o) {
  const e = work(s, o, false);
  if (e.src === 'thumb') e.total = MUST_PAY(e.total);
  let delta = 0, why = e.verdict;
  if (e.src === 'thumb') {
    if (e.verdict === 'honest' || e.verdict === 'true') {
      const g = run(s, 'crowdGain', { n: e.line == null ? TUNE.gainDare : e.verdict === 'true' ? TUNE.gainTrue : TUNE.gainHonest, why, sale: e });
      delta = Math.max(0, Math.round(g.n));
      s.streak++; s.lastHonest = s.t;
    } else if (e.verdict === 'greedy') {
      const per = TUNE.lossPerRing * Math.min(1, 6 / s.rings), share = 1 - Math.pow(1 - per, e.over);
      const upToBrim = 1 - Math.pow(1 - per, Math.min(e.over, Math.max(0, s.rings - (e.line || 0))));
      const g = run(s, 'crowdLoss', { n: Math.max(e.over, Math.ceil(s.crowd * share)), share, why, over: e.over, sale: e });
      delta = -Math.round(g.n); s.streak = 0;
      s.away += Math.floor(Math.min(-delta, s.crowd * upToBrim) * TUNE.comeBack);   // some only stamp off to complain, and trickle back
    } else {
      // nothing asked, nothing owed: a perk may still charge for going past the brim
      const g = run(s, 'crowdLoss', { n: 0, share: 0, why: 'under', over: 0, sale: e });
      delta = -Math.round(g.n);
    }
    delta = clamp(delta, 1 - s.crowd, 1e12);
    const k = e.verdict === 'dare' ? 'under' : e.verdict;
    s.stats[k]++;
    emit(s, k, { ring: e.ringN, line: e.line, off: e.off, crowdDelta: delta, streak: s.streak });
  }
  e.crowdDelta = delta;
  if (e.src === 'hand') emit(s, 'handSale', { ware: e.ware, total: e.total });
  s.stats.sales++;
  earn(s, e.total, e.src);
  s.sum = { src: e.src, ware: e.ware, verdict: e.verdict, stall: e.stall, ring: e.ring, ringN: e.ringN, crowd: e.crowd, mults: e.mults.map(m => ({ ...m })), total: e.total };
  if (!s.bigSum || s.t - s.sumAt > 4000 || e.total >= s.bigSum.total) { s.bigSum = s.sum; s.sumAt = s.t; }
  if (e.total > s.stats.bigSale) s.stats.bigSale = e.total;
  emit(s, 'sale', { src: e.src, ware: e.ware, ring: e.ringN, verdict: e.verdict, over: e.over, total: e.total, sum: s.sum, crowdDelta: delta, seq: s.stats.sales });
  if (delta) moveCrowd(s, delta, why === 'dare' || why === 'under' ? 'greedy' : why);
  if (e.src === 'thumb' && (e.verdict === 'honest' || e.verdict === 'true')) setCopy(s, e.ringN, e.verdict);
  s.depth++;
  if (e.src === 'hand') run(s, 'onHandSale', e);
  run(s, 'afterSale', e);
  s.depth--;
  return e;
}
export function extraSale(s, { ware = s.fill, ringN = 1, src = 'echo', stall, x, label, data = {} }) {
  if (s.depth >= 3) return null;
  return sell(s, { src, ware, ringN, stall, x, label, data: { ...data } });
}
export function setCopy(s, ring, verdict) {
  const e = run(s, 'handCopy', { ring, verdict, keep: false });
  if (e.keep) return;
  s.copy = { ring: e.ring, verdict: e.verdict };
  emit(s, 'copy', { ring: e.ring, verdict: e.verdict });
}
export function earn(s, n, src) {
  n = fin(Math.max(0, n));
  s.money = fin(s.money + n); s.earned = fin(s.earned + n);
  s.ledger[src] = fin((s.ledger[src] || 0) + n);
  s.stats.bySrc[src] = fin((s.stats.bySrc[src] || 0) + n);
  const sec = Math.floor(s.t / 1000), r = s.recent;
  if (r.length && r[r.length - 1][0] === sec) r[r.length - 1][1] = fin(r[r.length - 1][1] + n); else r.push([sec, n]);
  while (r.length && r[0][0] < sec - 5) r.shift();
  if (s.money > s.best) {
    s.best = s.money;
    const d = digitsOf(s.best);
    if (d > s.digits) { s.digits = d; emit(s, 'newDigit', { digits: d }); }
  }
}

// ---------------------------------------------------------------- crowd
function moveCrowd(s, d, why) {
  const from = s.crowd;
  s.crowd = clamp(Math.round(s.crowd + d), 1, 1e12);
  if (s.crowd !== from) { emit(s, 'crowd', { from, to: s.crowd, why }); run(s, 'onCrowd', { from, to: s.crowd, why }); }
}
function loseCrowd(s, e) { run(s, 'crowdLoss', e); moveCrowd(s, -Math.max(0, Math.round(e.n)), e.why); }
export function changeCrowd(s, n, why) {
  if (n > 0) { const e = run(s, 'crowdGain', { n, why }); moveCrowd(s, Math.max(0, e.n), why); }
  else if (n < 0) loseCrowd(s, { n: -n, share: -n / s.crowd, why, over: 0 });
}

// ---------------------------------------------------------------- buying
export function rawCost(s, i, k) {
  const w = WARES[i], n = s.wares[i].n;
  const c = w.cost * Math.pow(w.g, i === 0 ? n - 1 : n) * (Math.pow(w.g, k) - 1) / (w.g - 1);
  return run(s, 'buyCost', { cost: c, ware: i, n: k }).cost;
}
export function maxBuy(s, i) {
  let hi = 1; if (rawCost(s, i, 1) > s.money) return 0;
  while (hi < 4096 && rawCost(s, i, hi * 2) <= s.money) hi *= 2;
  let lo = hi; hi *= 2;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rawCost(s, i, m) <= s.money) lo = m; else hi = m; }
  return lo;
}
// What you may spend: money, plus whatever a perk lets you put on the debt.
export const purse = s => s.money + Math.max(0, run(s, 'credit', { n: 0 }).n);
function spend(s, cost) {
  const short = Math.max(0, cost - s.money);
  s.money = Math.max(0, s.money - cost); if (short) addDebt(s, short);
  return short;
}
export function nextMilestone(n) { return TUNE.milestones.find(m => m > n) || Math.ceil((n + 1) / 100) * 100; }
export const canSee = (s, i) => i === 0 || s.wares[i].n > 0 || s.wares[i - 1].n > 0;
export function buy(s, i, want) {
  if (!(i >= 0 && i < WARES.length)) return no('There is no such thing. Yet.');
  if (!canSee(s, i)) return no('Nobody will sell you that yet.');
  const w = s.wares[i];
  const n = want === 'max' ? maxBuy(s, i) : want === 'next' ? nextMilestone(w.n) - w.n : Math.floor(want || 1);
  if (n < 1) return no('Not enough money.');
  const cost = rawCost(s, i, n);
  if (cost > purse(s)) return no('Not enough money.');
  const short = spend(s, cost);
  gain(s, i, n, cost, short);
  return ok({ n, cost });
}
// Put `n` more of a ware on the stall, however it was come by.
export function gain(s, i, n, cost = 0, short = 0) {
  const w = s.wares[i], first = w.n === 0, before = w.n;
  w.n += n;
  if (first && s.fillAuto) s.fill = i;
  emit(s, 'buy', { ware: i, n, cost, count: w.n, first });
  run(s, 'onBuy', { ware: i, n, cost, first, short });
  for (let m = nextMilestone(before); m <= w.n; m = nextMilestone(m)) {
    const e = run(s, 'milestoneX', { x: 2, ware: i, at: m });
    w.x = fin(w.x * e.x);
    emit(s, 'milestone', { ware: i, at: m, x: e.x });
    run(s, 'onMilestone', { ware: i, at: m, x: e.x });
  }
}
export const hireCost = (s, i) => WARES[i].hire;
function hire(s, i) {
  const w = s.wares[i];
  if (!w || !w.n) return no('Nothing for it to sell.');
  if (w.hand) return no('That one has a Hand already.');
  if (purse(s) < hireCost(s, i)) return no('Not enough money.');
  const short = spend(s, hireCost(s, i)); w.hand = true; w.cyc = 0;
  emit(s, 'hire', { ware: i, cost: hireCost(s, i) });
  run(s, 'onHire', { ware: i, cost: hireCost(s, i), short });
  return ok();
}
export const handMs = (s, i) => Math.max(50, run(s, 'handCycle', { ms: WARES[i].cycle / (s.leg ? s.leg.handX : 1), ware: i }).ms);
export function handSale(s, i) {
  if (!s.wares[i].n || s.depth >= 3) return null;
  return sell(s, { src: 'hand', ware: i, ringN: s.copy ? s.copy.ring : 1, stall: handStall(s, i) });
}
export const handStall = (s, i) => worthOf(s, i) * WARES[i].grip * TUNE.handPay;

// ---------------------------------------------------------------- shelf
export const places = s => Math.max(0, run(s, 'shelfPlaces', { n: TUNE.shelfPlaces }).n);
export const agedMs = s => Math.max(200, run(s, 'shelfRate', { ms: TUNE.shelfMs }).ms);
export const ageCap = s => run(s, 'shelfCap', { cap: TUNE.shelfCap }).cap;
export function freePlace(s) { const n = places(s); for (let i = 0; i < n; i++) if (!s.shelf.slots[i]) return i; return -1; }
export function openShelf(s) { if (!s.shelf.open) { s.shelf.open = true; s.shelf.slots = Array(TUNE.shelfPlaces).fill(null); } }
export function shelveBottle(s, { ware = s.fill, ringN = 1, stall, age = 0 }) {
  if (!s.shelf.open) return -1;
  const i = freePlace(s); if (i < 0) return -1;
  while (s.shelf.slots.length <= i) s.shelf.slots.push(null);
  const b = { ware, ringN, stall: stall != null ? stall : stallWorth(s), age, ms: 0 };
  s.shelf.slots[i] = b;
  emit(s, 'shelved', { slot: i, value: bottleValue(s, b) });
  run(s, 'onShelve', { slot: i, bottle: b });
  return i;
}
export const bottleValue = (s, b) => fin(b.stall * ringValue(s, b.ringN) * Math.pow(2, b.age) * s.crowd);
export const loseBottle = (s, i) => { s.shelf.slots[i] = null; };
export function sellBottle(s, i, { x = 1, label } = {}) {
  const b = s.shelf.slots[i];
  if (!b || s.depth >= 3) return null;
  s.shelf.slots[i] = null;
  const e = run(s, 'onShelfSell', { slot: i, bottle: b, x: 1 });
  emit(s, 'shelfSold', { slot: i, age: b.age, total: bottleValue(s, b) * x * e.x });
  return sell(s, { src: 'shelf', ware: b.ware, ringN: b.ringN, stall: b.stall, aged: Math.pow(2, b.age), x: x * e.x, label: label || 'Cellar', data: { age: b.age } });
}
// Age bottles by whole years at once, up to the cap plus `past`. Returns how many changed.
export function ageBottles(s, years, past = 0, slot = -1) {
  const cap = ageCap(s) + past; let n = 0;
  s.shelf.slots.forEach((b, i) => {
    if (!b || (slot >= 0 && i !== slot) || (years > 0 && b.age >= cap)) return;
    b.age = clamp(b.age + years, 0, Math.max(b.age, cap)); n++;
    emit(s, 'shelfTick', { slot: i, age: b.age, value: bottleValue(s, b) });
  });
  return n;
}
function tickShelf(s) {
  if (run(s, 'shelfRate', { ms: TUNE.shelfMs, stop: false }).stop) return;
  const ms = agedMs(s), cap = ageCap(s);
  for (let i = 0; i < s.shelf.slots.length; i++) {
    const b = s.shelf.slots[i];
    if (!b || b.age >= cap) continue;
    b.ms += TUNE.tick;
    if (b.ms >= ms) { b.ms = 0; b.age++; emit(s, 'shelfTick', { slot: i, age: b.age, value: bottleValue(s, b) }); run(s, 'onShelfTick', { slot: i, bottle: b }); }
  }
}

// ---------------------------------------------------------------- debt, pearls, lamps, sand
export function debtTerms(s) {
  const base = LEGS[s.leg ? s.leg.i : 0].toll;
  return run(s, 'debtTerms', { offer: base * TUNE.debtOffer, costs: base * TUNE.debtCosts, growth: TUNE.debtGrowth });
}
export const canBorrow = s => s.debt.open && !!s.leg && s.leg.loans < TUNE.loansPerLeg;
export function addDebt(s, n) { s.debt.open = true; s.debt.owed = fin(Math.max(0, s.debt.owed + n)); }
function borrow(s) {
  if (!canBorrow(s)) return no('She has lent you enough for one stretch.');
  const d = debtTerms(s);
  s.leg.loans++; s.debt.owed = fin(s.debt.owed + d.costs); s.money = fin(s.money + d.offer);
  emit(s, 'borrow', { amount: d.offer, debt: s.debt.owed }); run(s, 'onBorrow', { amount: d.offer });
  return ok();
}
function repay(s) {
  const n = Math.min(s.money, s.debt.owed);
  if (!(n > 0)) return no('Nothing to pay.');
  s.money -= n; s.debt.owed -= n;
  emit(s, 'repay', { amount: n, debt: s.debt.owed }); run(s, 'onRepay', { amount: n });
  return ok();
}
export function addPearls(s, n, why) { s.pearls = Math.max(0, s.pearls + n); emit(s, 'pearls', { delta: n, pearls: s.pearls, why }); }
export function addLamp(s, n) {
  const was = s.lamps; s.lamps = clamp(s.lamps + n, 0, s.lampsMax);
  if (s.lamps !== was) emit(s, s.lamps > was ? 'lampLit' : 'lampOut', { lamps: s.lamps });
}
export function addTime(s, ms, why) { if (s.leg) { s.leg.dur += ms; emit(s, 'extraTime', { ms, why }); } }
export function dropThing(s, kind, { value = 0, ttl = 6000, data = null } = {}) {
  const id = s.fieldId++;
  s.field.push({ id, kind, x: 0.08 + 0.84 * rnd(s, 'misc'), y: rnd(s, 'misc'), value, until: s.t + ttl, data });
  if (s.field.length > 40) s.field.shift();
  emit(s, 'field', { added: [id] });
  return id;
}

// ---------------------------------------------------------------- perks in and out
export function addPerk(s, id) {
  const d = PERK_BY_ID[id];
  if (!d || s.perks.some(p => p.id === id)) return false;
  s.perks.push({ id, gilded: false, me: d.init ? JSON.parse(JSON.stringify(d.init)) : {} });
  touch(s);
  if (d.opens === 'shelf') openShelf(s);
  if (d.opens === 'debt') s.debt.open = true;
  emit(s, 'perkTaken', { id }); s.stats.picks.push(id);
  runOne(s, id, 'onTake', {});
  return true;
}
export function removePerk(s, id) {
  const i = s.perks.findIndex(p => p.id === id); if (i < 0) return false;
  runOne(s, id, 'onDrop', {});
  s.perks.splice(i, 1); s.timers = s.timers.filter(t => t.id !== id); touch(s);
  emit(s, 'perkLost', { id });
  return true;
}
export function gildPerk(s, id) {
  const p = s.perks.find(x => x.id === id); if (!p || p.gilded) return false;
  p.gilded = true; touch(s); emit(s, 'perkGilded', { id });
  return true;
}
export const favourLevel = (s, b) => clamp(Math.floor((s.favour[b] || 0) / 2), 0, 3);
function warm(s, b, d) {
  const was = favourLevel(s, b); s.favour[b] = Math.max(0, (s.favour[b] || 0) + d);
  const now = favourLevel(s, b); if (now !== was) emit(s, 'favour', { backer: b, level: now });
}

// ---------------------------------------------------------------- legs and tolls
export function beginRun(s, refused) {
  s.refused = !!refused;
  emit(s, 'coin', {});
  const v = vesselOf(s); if (v.start && v.start.money) s.money = v.start.money;
  if (refused) emit(s, 'say', { who: 'customer', line: 'Here. Use mine.' });
  startLeg(s, 0);
}
export function startLeg(s, i) {
  const L = LEGS[i], n = s.nextLeg; s.nextLeg = {};
  s.leg = { i, dur: L.dur, used: 0, waiting: true, waited: 0, handX: n.handX || 1, loans: 0, tollX: n.tollX || 1, extraPerks: n.perks || 0, mercy: false, afford: false, soon: 99, start: s.t };
  if (n.durX) s.leg.dur *= n.durX;
  s.weather = n.weather ? { id: n.weather, me: {} } : null;
  s.boss = s.boss2 = null; s.pour = null; s.field = [];
  if (L.boss) {
    const id = s.bossNamed || chooseBoss(s, L.boss);
    s.boss = { id, me: {} };
    if (s.tide >= 6 && !s.weather) s.weather = { id: rpick(s, WEATHERS, 'lane').id, me: {} };
    if (s.tide >= 11 && L.boss === 3 && s.firstBoss) s.boss2 = { id: s.firstBoss, me: {} };
    if (L.boss === 1) s.firstBoss = id;
  }
  if (i >= 4) openShelf(s);
  touch(s);
  s.readyAt = s.readyFrom = s.t; s.lastHonest = s.t;
  s.nextCust = null; setPhase(s, 'stall');
  if (s.weather) emit(s, 'weather', { id: s.weather.id });
  if (s.boss) emit(s, 'bossStart', { id: s.boss.id });
  run(s, 'onLegStart', { leg: i });
  if (s.debt.owed > 0 && i > 0) { const g = debtTerms(s).growth; s.debt.owed = fin(s.debt.owed * g); emit(s, 'debtGrew', { amount: s.debt.owed * (1 - 1 / g), debt: s.debt.owed }); }
  nextCustomer(s);
  if (i % 4 === 0) { s.bossNamed = null; s.ledger = {}; }
  if (i % 4 === 0 && i > 0) nameBoss(s);
}
function nameBoss(s) {
  const act = Math.floor(s.leg.i / 4) + 1;
  if (act > 1 && !s.bossNamed) { s.bossNamed = chooseBoss(s, act); emit(s, 'bossNamed', { id: s.bossNamed, act }); }
}
function startClock(s) { s.leg.waiting = false; }
export function tollDue(s) {
  const L = LEGS[s.leg.i];
  const e = run(s, 'tollDue', { due: L.toll * s.leg.tollX, leg: s.leg.i });
  return fin(Math.max(1, Math.ceil(e.due + (L.boss ? s.debt.owed : 0))));
}
export const tollBase = s => LEGS[s.leg ? s.leg.i : 0].toll * (s.leg ? s.leg.tollX : 1);
export const timeLeft = s => Math.max(0, s.leg.dur - s.leg.used);
export const pearlsFor = left => Math.min(TUNE.pearlMax, Math.floor(left / TUNE.pearlEveryMs) + 1);
function pay(s, due, early) {
  s.money = Math.max(0, s.money - due);
  if (LEGS[s.leg.i].boss) s.debt.owed = 0;
  const e = run(s, 'onTollPaid', { due, early, pearls: early > 0 ? pearlsFor(early) : 0 });
  if (e.pearls > 0) addPearls(s, Math.floor(e.pearls), 'early');
  emit(s, 'tollPaid', { amount: due, early: early / 1000, pearls: e.pearls });
  endLeg(s, { paid: true, due, had: s.money + due, early, pearls: e.pearls, taken: due });
}
function timeUp(s) {
  const due = tollDue(s);
  if (s.money >= due) return pay(s, due, 0);
  const e = run(s, 'onTollDue', { due, have: s.money, forgiven: false });
  if (e.forgiven) return endLeg(s, { paid: true, due, had: s.money, early: 0, pearls: 0, taken: 0, forgiven: true });
  if (s.money >= due) return pay(s, due, 0);
  s.stats.missed++;
  const had = s.money, last = s.leg.i === LEGS.length - 1;
  if (last && s.lamps > 1) {                           // on the last leg a lamp buys time instead
    addLamp(s, -1); addTime(s, TUNE.lampGrace, 'lamp'); s.leg.soon = 99;
    return;
  }
  s.money = 0;
  emit(s, 'tollMissed', { amount: due, had, taken: had });
  run(s, 'onTollMissed', { due, had });
  addLamp(s, -1);
  endLeg(s, { paid: false, due, had, early: 0, pearls: 0, taken: had });
}
function endLeg(s, r) {
  const i = s.leg.i;
  s.pour = null; s.acc = 0; s.away = 0;
  s.stats.legTimes.push(s.leg.used); s.stats.moneyAt.push(r.had);
  for (const k of ['boss', 'boss2']) if (s[k]) {
    if (r.paid) emit(s, 'bossBeaten', { id: s[k].id }); else emit(s, 'bossLost', { id: s[k].id });
  }
  run(s, 'onLegEnd', { leg: i, paid: r.paid });
  const stay = run(s, 'goHome', { stay: TUNE.stay }).stay;
  moveCrowd(s, Math.min(0, Math.ceil(s.crowd * stay) - s.crowd), 'home');
  s.result = { ...r, lamps: s.lamps, beaten: s.boss && r.paid ? s.boss.id : null, leg: i };
  s.boss = s.boss2 = null; s.weather = null; s.field = []; s.timers = []; touch(s);
  setPhase(s, 'tollResult');
}
export function finish(s, won) {
  s.over = { won, why: won ? 'dawn' : 'sea', leg: s.leg.i, t: s.t };
  setPhase(s, 'over'); emit(s, 'over', { won, why: s.over.why, leg: s.leg.i });
}

// ---------------------------------------------------------------- drafts
const HOUSE = [
  { id: 'house.pearls', name: 'A Fistful of Pearls', text: 'Take four pearls and no advice.', take: s => addPearls(s, 4, 'draft') },
  { id: 'house.polish', name: 'Gold Leaf', text: 'One of your perks is gilded, and it picks which.', take: s => { const l = s.perks.filter(p => !p.gilded); if (l.length) gildPerk(s, rpick(s, l, 'draft').id); } },
  { id: 'house.guests', name: 'Cousins', text: 'Thirty relatives join your crowd tonight.', take: s => changeCrowd(s, 30, 'perk') },
  { id: 'house.lamp', name: 'A Spare Wick', text: 'Relight one lamp.', take: s => addLamp(s, 1) },
];
export const cardOf = id => PERK_BY_ID[id] || HOUSE.find(h => h.id === id);
export function openDraft(s, backer, o = {}) {
  s.draft = { backer, cards: [], rerolls: 0, extra: !!o.extra, more: o.more || 0 };
  dealCards(s);
  setPhase(s, 'draft');
}
function dealCards(s) {
  const b = s.draft.backer, lvl = favourLevel(s, b), own = new Set(s.perks.map(p => p.id));
  const free = p => !own.has(p.id) && !(s.draft.seen || []).includes(p.id) && (!p.needs || p.needs(s));
  const ownsFrom = x => s.perks.some(p => PERK_BY_ID[p.id].backer === x);
  let pool = PERKS.filter(p => p.backer === b && free(p) && (p.rarity || 0) <= lvl + (s.leg.i >= 3 ? 1 : 0));
  pool = pool.concat(PACTS.filter(p => p.backers.includes(b) && free(p) && p.backers.every(ownsFrom)));
  const e = run(s, 'draftCards', { n: 3, backer: b, pool });
  const cards = [];
  pool = e.pool.slice();
  while (cards.length < e.n && pool.length) {
    const p = rweighted(s, pool, x => (x.backers ? 2 : [3, 2, 2][x.rarity || 0]), 'draft');
    cards.push(p.id); pool.splice(pool.indexOf(p), 1);
  }
  const spare = HOUSE.filter(h => (h.id !== 'house.lamp' || s.lamps < s.lampsMax) && (h.id !== 'house.polish' || s.perks.some(p => !p.gilded)));
  while (cards.length < e.n && spare.length) cards.push(spare.splice(Math.floor(rnd(s, 'draft') * spare.length), 1)[0].id);
  s.draft.cards = cards; s.draft.seen = (s.draft.seen || []).concat(cards.filter(c => PERK_BY_ID[c]));
  s.stats.offers.push(cards);
  emit(s, 'draft', { backer: b, cards });
}
export const rerollCost = s => 1 + s.draft.rerolls;
function draftDone(s) {
  const d = s.draft; s.draft = null;
  if (s.queueDrafts.length) { const q = s.queueDrafts.shift(); return openDraft(s, q.backer, q); }
  if (d.extra) return walkOn(s);
  s.lane.row = s.leg.i;
  setPhase(s, 'lane');
}

// ---------------------------------------------------------------- the lane
export function laneChoices(s) {
  const row = s.lane.rows[s.leg.i]; if (!row) return [];
  const at = s.lane.at && s.lane.rows.flat().find(n => n.id === s.lane.at);
  const seen = s.lane.seen || [];                      // stops already visited in this row
  return (at ? at.to.slice() : row.map(n => n.id)).filter(x => !seen.includes(x));
}
function walkTo(s, id) {
  if (!laneChoices(s).includes(id)) return no('You cannot get there from here.');
  const node = s.lane.rows.flat().find(n => n.id === id);
  s.lane.from = s.lane.at; s.lane.at = id; s.node = id;
  s.visitor = tablesOpen(s).includes(node.backer) ? node.backer : rpick(s, tablesOpen(s), 'lane');
  const def = STOP_BY_ID[node.kind], h = helpers(s, 'stop');
  const made = def.setup(s, node, h);
  emit(s, 'stop', { kind: node.kind });
  if (made) { s.stop = { kind: node.kind, node: id, options: made.options, data: made.data || {} }; setPhase(s, 'stop'); }
  else leaveStop(s);
  return ok();
}
function leaveStop(s) {
  s.stop = null;
  if (s.queueDrafts.length) { const q = s.queueDrafts.shift(); return openDraft(s, q.backer, { ...q, extra: true }); }
  walkOn(s);
}
// On to the next stretch, unless a rule sends you back up the lane for another stop in the same row.
function walkOn(s) {
  if (run(s, 'onWalkOn', { back: false }).back) {
    const was = s.lane.at; s.lane.seen = (s.lane.seen || []).concat(was); s.lane.at = s.lane.from;
    if (laneChoices(s).length) return setPhase(s, 'lane');
    s.lane.at = was;
  }
  startLeg(s, s.leg.i + 1);
}

// ---------------------------------------------------------------- the clock
function tick(s) {
  if (s.phase === 'coin') { if (s.t >= TUNE.refuseMs && s.meta.knowsCoin) beginRun(s, true); return; }
  const L = s.leg;
  if (L.waiting) { L.waited += TUNE.tick; if (L.waited >= TUNE.waitMs) startClock(s); return; }
  L.used += TUNE.tick;
  const p = s.pour;
  if (p && s.t >= p.t0) {
    if (p.autoTap) letGo(s, p.t0 + 1, false);
    else if (s.t >= p.crackT) crack(s);
    else {
      const r = Math.floor(posAt(s, p, s.t));
      while (p.lastRing < r) { p.lastRing++; emit(s, 'ring', { ring: p.lastRing, value: ringValue(s, p.lastRing) }); run(s, 'onRing', { ring: p.lastRing }); }
      if (!p.told && p.crackT - s.t <= TUNE.tellMs) { p.told = true; emit(s, 'tell', { ms: p.crackT - s.t, style: WARES[p.ware].tell }); }
    }
  }
  if (s.copy) for (let i = 0; i < s.wares.length; i++) {
    const w = s.wares[i]; if (!w.hand) continue;
    w.cyc += TUNE.tick / handMs(s, i);
    if (w.cyc >= 1) { w.cyc = w.cyc >= 2 ? 0 : w.cyc - 1; handSale(s, i); }
  }
  if (s.away > 0 && s.tk % TUNE.backEvery === 0) { const n = Math.max(1, Math.ceil(s.away / 10)); s.away -= n; moveCrowd(s, n, 'back'); }
  if (s.shelf.open) tickShelf(s);
  if (s.field.length && s.field.some(f => f.until <= s.t)) {
    const gone = s.field.filter(f => f.until <= s.t).map(f => f.id);
    s.field = s.field.filter(f => f.until > s.t); emit(s, 'field', { gone });
  }
  if (s.timers.length) {
    const due = s.timers.filter(x => x.at <= s.t);
    if (due.length) { s.timers = s.timers.filter(x => x.at > s.t); for (const d of due) runOne(s, d.id, 'onTimer', d.data); }
  }
  run(s, 'onTick', { ms: TUNE.tick });
  const left = timeLeft(s);
  if (!L.afford && s.money >= tollDue(s)) { L.afford = true; emit(s, 'tollAfford', {}); }
  for (const k of [20, 10, 5, 4, 3, 2, 1]) if (left <= k * 1000 && L.soon > k) { L.soon = k; emit(s, 'tollSoon', { left: k }); break; }
  if (L.i === 2 && !s.bossNamed && L.used > L.dur / 2) { s.bossNamed = chooseBoss(s, 1); emit(s, 'bossNamed', { id: s.bossNamed, act: 1 }); }
  if (left <= 0) timeUp(s);
}
export function step(s, ms) {
  if (!(ms > 0)) return s;
  let m = Math.min(ms, 5000);
  while (m > 0 && (s.phase === 'stall' || s.phase === 'coin')) {
    const need = TUNE.tick - s.acc, d = Math.min(need, m);
    m -= d;
    if (d >= need - 1e-9) { s.acc = 0; s.tk = (s.tk || 0) + 1; s.t = s.tk * TUNE.tick; tick(s); }
    else { s.acc += d; s.t = (s.tk || 0) * TUNE.tick + s.acc; }
  }
  return s;
}

// ---------------------------------------------------------------- actions
const STALL = {
  press(s, a, t) { if (s.pour) return no('One bottle at a time.'); const { why } = run(s, 'mayPress', { why: '' }); if (why) return no(why); startPour(s, t); return ok(); },
  release(s, a, t) { return s.pour ? letGo(s, t, false) : no('Nothing in your hand.'); },
  shelve(s, a, t) { return s.pour ? letGo(s, t, true) : no('Nothing in your hand.'); },
  cancel(s) { s.pour = null; return ok(); },
  gesture(s, a, t) {
    if (!s.pour || t < s.pour.t0) return no('Nothing in your hand.');
    const pos = posAt(s, s.pour, t); run(s, 'onGesture', { kind: a.kind, pos, ring: Math.max(1, Math.floor(pos + TUNE.snap)), t });
    if (s.pour) { if (s.pour.smash) crack(s); else setCrack(s, s.pour); }
    return ok();
  },
  fill(s, a) {
    if (!s.wares[a.ware] || !s.wares[a.ware].n) return no('You have none of that.');
    if (s.pour) return no('Your hands are full.');
    s.fill = a.ware; s.fillAuto = false; return ok();
  },
  sellShelf(s, a) { return sellBottle(s, a.slot) ? ok() : no('That place is empty.'); },
  buy(s, a) { return buy(s, a.ware, a.n == null ? 1 : a.n); },
  hire(s, a) { return hire(s, a.ware); },
  payToll(s) {
    const due = tollDue(s); if (s.money < due) return no('Not enough yet.');
    pay(s, due, timeLeft(s)); return ok();
  },
  borrow, repay,
  mercy(s) {
    if (s.leg.mercy) return no('Once a stretch. She is not made of mercy.');
    if (s.pearls < TUNE.mercyCost) return no('Not enough pearls.');
    s.leg.mercy = true; addPearls(s, -TUNE.mercyCost, 'mercy'); addTime(s, TUNE.mercyMs, 'mercy'); s.leg.soon = 99; return ok();
  },
  gather(s, a) {
    const items = (a.ids || []).map(id => s.field.find(f => f.id === id)).filter(Boolean);
    if (!items.length) return no('Nothing there.');
    s.field = s.field.filter(f => !items.includes(f)); emit(s, 'field', { gone: items.map(f => f.id) });
    run(s, 'onGather', { items }); return ok();
  },
  bossAction(s, a) {
    for (const k of ['boss', 'boss2']) if (s[k]) { const d = BOSS_BY_ID[s[k].id]; if (d.onAction) { const r = d.onAction(ctxOf(s, 'boss.' + d.id), a.id, a.arg); if (r && r.ok) return r; } }
    return no('It is not listening.');
  },
};
const FLOW = {
  coin: { coin(s) { beginRun(s); return ok(); } },
  tollResult: {
    next(s) {
      if (s.lamps <= 0) { finish(s, false); return ok(); }
      if (s.leg.i === LEGS.length - 1) { finish(s, s.result.paid); return ok(); }
      const v = tablesOpen(s).includes(s.visitor) ? s.visitor : rpick(s, tablesOpen(s), 'lane');
      for (let k = 0; k < s.leg.extraPerks; k++) s.queueDrafts.push({ backer: v });
      openDraft(s, v); return ok();
    },
  },
  draft: {
    pickPerk(s, a) {
      const id = s.draft.cards[a.i], card = cardOf(id); if (!card) return no('No such card.');
      const b = s.draft.backer;
      if (card.take) card.take(s); else { addPerk(s, id); warm(s, b, 1); }
      draftDone(s); return ok({ id });
    },
    reroll(s) {
      const c = rerollCost(s); if (s.pearls < c) return no('Not enough pearls.');
      addPearls(s, -c, 'reroll'); s.draft.rerolls++; dealCards(s); return ok();
    },
    skipDraft(s) {
      const b = s.draft.backer; s.snubbed[b] = (s.snubbed[b] || 0) + 1; warm(s, b, -1);
      addPearls(s, TUNE.skipPearls, 'skip'); emit(s, 'say', { who: b, line: BACKERS.find(x => x.id === b).sulk });
      draftDone(s); return ok();
    },
    gild(s, a) {
      if (s.pearls < TUNE.gildCost) return no('Not enough pearls.');
      if (!gildPerk(s, a.id)) return no('That cannot be gilded.');
      addPearls(s, -TUNE.gildCost, 'gild'); return ok();
    },
  },
  lane: { chooseStop(s, a) { return walkTo(s, a.node); } },
  stop: {
    stopChoice(s, a) {
      const o = s.stop.options.find(x => x.id === a.id);
      if (!o) return no('That is not on offer.'); if (o.can === false) return no('You cannot do that.');
      const r = STOP_BY_ID[s.stop.kind].choose(s, a.id, helpers(s, 'stop')) || {};
      emit(s, 'stop', { kind: s.stop.kind, choice: a.id, result: r.result || '' });
      if (r.stay) return ok({ result: r.result });
      leaveStop(s); return ok({ result: r.result });
    },
  },
  over: {},
};
export function act(s, a) {
  if (!a || typeof a.type !== 'string') return no('Pardon?');
  if (a.type === 'perk' && s.phase !== 'over' && s.phase !== 'coin') {
    const d = PERK_BY_ID[a.id], c = d && ctxOf(s, a.id);
    if (!c || !d.button || !d.hooks.onAct) return no('It does nothing when poked.');
    const b = d.button(c); if (!b || !b.ready) return no('Not yet.');
    d.hooks.onAct(c, { arg: a.arg }); return ok();
  }
  const set = s.phase === 'stall' ? STALL : FLOW[s.phase] || {};
  if (!Object.hasOwn(set, a.type)) return no('Not now.');
  const at = Number.isFinite(a.at) ? clamp(a.at, -80, 0) : 0;
  return set[a.type](s, a, s.t + at);
}
export { BOSSES };
// Sand: something for every leg you lived through, more for winning and for higher tides.
export const sandFor = s => Math.round((s.stats.legTimes.length * 3 + (s.over && s.over.won ? 30 : 0) + s.lamps * 2) * (1 + s.tide * 0.15));
