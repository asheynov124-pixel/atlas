// Everything a screen needs, worked out fresh. Never changes the run.
import * as E from './engine.js';
import { run, ctxOf } from './sys.js';
import { TUNE, WARES, LEGS, BACKERS, WEATHERS } from './content.js';
import { PERK_BY_ID } from './perks/index.js';
import { BOSS_BY_ID, chooseBoss } from './bosses.js';
import { STOP_BY_ID } from './stops.js';

const num = x => (Number.isFinite(x) ? x : null);
const card = id => { const d = E.cardOf(id); return { id, name: d.name, backer: d.backer || null, backers: d.backers || null, text: d.text, gildText: d.gild || null, rarity: d.rarity || 0, pact: !!d.backers, gilded: false }; };

function bottle(s) {
  const p = s.pour, H = s.rings + 1;
  const holding = !!p && s.t >= p.t0;
  const ghost = p || (s.leg ? E.makePour(s, s.t) : null);
  const ware = ghost ? ghost.ware : s.fill, w = WARES[ware];      // a rule may have put something else in the bottle
  const pos = holding ? E.posAt(s, p, s.t) : ghost ? ghost.start : 0;
  const j = holding ? E.judge(s, p, s.t) : null;
  const ring = j ? j.ring : Math.max(1, Math.floor(pos));
  const base = { src: 'thumb', ware, line: s.cust ? s.cust.line : null };
  const price = !s.leg ? 0 : j && j.verdict === 'cracked' ? 0 : E.quote(s, { ...base, ringN: ring, verdict: j ? j.verdict : 'under', over: j ? j.over : 0, tap: j ? j.tap : false, msToCrack: holding ? p.crackT - s.t : null }).total;
  const crackPos = ghost ? num(ghost.crackAt) : null;
  const until = t => (holding && t > s.t ? num(t - s.t) : null);
  const span = s.readyAt - s.readyFrom;
  return {
    ware, climb: w.climb, tellStyle: w.tell, rings: s.rings,
    holding, heldMs: holding ? s.t - p.t0 : 0, ready: s.t >= s.readyAt || span <= 0 ? 1 : Math.max(0, (s.t - s.readyFrom) / span),
    pos, height: pos / H, ring, ringValue: E.ringValue(s, ring), price, verdict: j ? j.verdict : null,
    marks: Array.from({ length: s.rings }, (_, i) => ({ ring: i + 1, height: (i + 1) / H, value: E.ringValue(s, i + 1) })),
    crackPos, crackHeight: crackPos == null ? null : crackPos / H,
    tell: holding ? Math.max(0, Math.min(1, 1 - (p.crackT - s.t) / TUNE.tellMs)) : 0,
    msToRing: holding ? until(E.timeTo(s, p, Math.floor(pos) + 1)) : null,
    msToLine: holding && s.cust.line ? until(E.timeTo(s, p, s.cust.line)) : null,
    msToCrack: holding ? until(p.crackT) : null,
  };
}
function wares(s) {
  const purse = E.purse(s);
  const all = E.stallWorth(s) || 1;
  return WARES.map((d, i) => {
    const w = s.wares[i], seen = E.canSee(s, i), next = E.nextMilestone(w.n), toNext = next - w.n;
    const prev = [0, ...TUNE.milestones].filter(m => m <= w.n).pop() || 0;
    const maxN = seen ? E.maxBuy(s, i) : 0;
    const cost = { one: E.rawCost(s, i, 1), ten: E.rawCost(s, i, 10), next: E.rawCost(s, i, toNext), max: maxN ? E.rawCost(s, i, maxN) : 0 };
    const worth = E.worthOf(s, i), has = w.hand;
    return {
      i, id: d.id, name: d.name, blurb: d.blurb, owned: w.n > 0, count: w.n, worth, share: worth / all,
      state: w.n ? 'owned' : !seen ? 'hidden' : cost.one <= purse ? 'open' : 'shadow',
      cost, n: { next: toNext, max: maxN },
      can: { one: seen && cost.one <= purse, ten: seen && cost.ten <= purse, next: seen && cost.next <= purse, max: maxN > 0 },
      milestone: { from: prev, at: next, share: (w.n - prev) / (next - prev), x: run(s, 'milestoneX', { x: 2, ware: i, at: next }).x },
      hand: { has, cost: E.hireCost(s, i), can: !has && w.n > 0 && purse >= E.hireCost(s, i), cycle: E.handMs(s, i), share: Math.min(1, w.cyc),
        pays: w.n ? E.quote(s, { src: 'hand', ware: i, ringN: s.copy ? s.copy.ring : 1, stall: E.handStall(s, i) }).total : 0 },
    };
  });
}
export function view(s) {
  const L = s.leg, due = L ? E.tollDue(s) : LEGS[0].toll, left = L ? E.timeLeft(s) : LEGS[0].dur, last = s.recent.filter(r => r[0] > s.t / 1000 - 6);
  const lsum = Object.values(s.ledger).reduce((a, b) => a + b, 0) || 1;
  const c = s.cust, terms = E.debtTerms(s), cap = E.ageCap(s), dbl = E.agedMs(s), i = L ? L.i : 0;
  const sight = s.sight || (s.tide >= 8 ? 1 : 2);
  const bossView = k => { const b = s[k]; if (!b) return null; const d = BOSS_BY_ID[b.id], v = d.view(ctxOf(s, 'boss.' + b.id)); return { id: b.id, name: d.name, text: d.text, tips: d.tips, phases: d.phases, ...v }; };
  const fc = s.phase === 'over' || !L ? null : s.bossNamed || (i < 3 ? chooseBoss(s, 1) : null);
  const wd = s.weather && WEATHERS.find(w => w.id === s.weather.id);
  const over = s.over && { ...s.over, best: s.best, earned: s.earned, perks: s.perks.map(p => p.id), pours: { honest: s.stats.honest, true: s.stats.true, greedy: s.stats.greedy, under: s.stats.under, crack: s.stats.crack }, bigSale: s.stats.bigSale, sand: E.sandFor(s), missing: s.over.won ? null : missing(s) };
  return {
    phase: s.phase, t: s.t, seed: s.seed, vessel: s.vessel, tide: s.tide, act: Math.floor(i / 4) + 1,
    money: s.money, best: s.best, rate: last.reduce((a, r) => a + r[1], 0) / Math.max(1, Math.min(5, s.t / 1000)),
    stall: E.stallWorth(s), ringBase: E.ringValue(s, 1), crowd: s.crowd, away: s.away,
    leg: { i, n: LEGS.length, boss: !!LEGS[i].boss, left, dur: L ? L.dur : LEGS[0].dur, waiting: L ? L.waiting : true },
    toll: { due, have: s.money, share: Math.min(1, s.money / due), canPay: s.phase === 'stall' && s.money >= due, left, pearlsIfNow: E.pearlsFor(left), mercyCost: TUNE.mercyCost, canMercy: s.phase === 'stall' && !L.mercy && s.pearls >= TUNE.mercyCost },
    lamps: s.lamps, lampsMax: s.lampsMax, pearls: s.pearls,
    bottle: bottle(s),
    customer: c && { seq: c.seq, kind: c.kind, line: c.hidden ? null : c.line, hidden: !!c.hidden, lineHeight: c.line && !c.hidden ? c.line / (s.rings + 1) : null,
      lo: c.line && !c.hidden ? c.line - c.window : null, hi: c.line && !c.hidden ? c.line + c.window : null, trueLo: c.line && !c.hidden ? c.line - c.trueWindow : null, trueHi: c.line && !c.hidden ? c.line + c.trueWindow : null, face: c.face },
    next: s.nextCust ? [{ kind: s.nextCust.kind, line: s.nextCust.hidden ? null : s.nextCust.line }] : [],
    copy: s.copy && { ring: s.copy.ring, value: E.ringValue(s, s.copy.ring), verdict: s.copy.verdict },
    wares: wares(s),
    shelf: { open: s.shelf.open, places: E.places(s), doublesIn: dbl, cap, slots: s.shelf.slots.map(b => b && { ware: b.ware, ring: b.ringN, age: b.age, maxAge: cap, share: b.age >= cap ? 1 : b.ms / dbl, value: E.bottleValue(s, b) }) },
    debt: { open: s.debt.open, owed: s.debt.owed, canBorrow: s.phase === 'stall' && E.canBorrow(s), offer: terms.offer, costs: terms.costs, dueLeg: Math.floor(i / 4) * 4 + 3 },
    field: s.field.map(f => ({ id: f.id, kind: f.kind, x: f.x, y: f.y, value: f.value, left: f.until - s.t })),
    streak: s.streak,
    perks: s.perks.map(p => { const d = PERK_BY_ID[p.id], x = ctxOf(s, p.id); return { id: p.id, name: d.name, backer: d.backer || null, backers: d.backers || null, text: d.text, gilded: p.gilded, gildText: d.gild, pact: !!d.backers, counter: d.counter ? d.counter(x) : null, button: d.button ? d.button(x) : null }; }),
    favour: Object.fromEntries(BACKERS.map(b => [b.id, E.favourLevel(s, b.id)])),
    sum: s.sum, bigSum: s.t - s.sumAt <= 4000 ? s.bigSum : null,
    ledger: Object.entries(s.ledger).map(([src, total]) => ({ src, total, share: total / lsum })).sort((a, b) => b.total - a.total),
    forecast: fc && !s.boss ? { id: fc, name: BOSS_BY_ID[fc].name, tell: BOSS_BY_ID[fc].tell } : null,
    weather: wd ? { id: wd.id, name: wd.name, text: wd.text } : null,
    boss: bossView('boss'), boss2: bossView('boss2'),
    draft: s.phase === 'draft' ? { backer: s.draft.backer, line: BACKERS.find(b => b.id === s.draft.backer).line, cards: s.draft.cards.map(card), rerollCost: E.rerollCost(s), canReroll: s.pearls >= E.rerollCost(s), skipPearls: TUNE.skipPearls, gildCost: TUNE.gildCost, gildable: s.pearls >= TUNE.gildCost ? s.perks.filter(p => !p.gilded).map(p => p.id) : [], extra: s.draft.extra } : null,
    lane: s.phase === 'lane' || s.phase === 'stop' ? { row: i, at: s.lane.at, choices: s.phase === 'lane' ? E.laneChoices(s) : [], rows: s.lane.rows.map(row => row.map(n => {
      const d = STOP_BY_ID[n.kind], clear = n.row < i + sight;
      return clear ? { id: n.id, row: n.row, col: n.col, kind: n.kind, name: d.name, text: d.text, colour: d.colour, backer: n.backer, backer2: ['table', 'rivals'].includes(n.kind) ? n.backer2 : null, weather: n.weather ? (({ id, name, text }) => ({ id, name, text }))(WEATHERS.find(w => w.id === n.weather)) : null, clear, to: n.to }
        : { id: n.id, row: n.row, col: n.col, kind: null, name: null, text: null, colour: d.colour, backer: null, backer2: null, weather: null, clear, to: n.to };
    })) } : null,
    stop: s.phase === 'stop' ? { kind: s.stop.kind, name: STOP_BY_ID[s.stop.kind].name, text: STOP_BY_ID[s.stop.kind].text, who: STOP_BY_ID[s.stop.kind].who || null, options: s.stop.options, data: s.stop.data } : null,
    result: s.phase === 'tollResult' ? s.result : null,
    over: over || null,
    stats: { pours: { honest: s.stats.honest, true: s.stats.true, greedy: s.stats.greedy, under: s.stats.under, crack: s.stats.crack }, sales: s.stats.sales, earned: s.earned, bySrc: { ...s.stats.bySrc }, legTimes: s.stats.legTimes.slice() },
  };
}
// The perk you nearly had: the backer you own most of, and one of theirs you do not.
function missing(s) {
  const n = {}; for (const p of s.perks) { const b = PERK_BY_ID[p.id].backer; if (b) n[b] = (n[b] || 0) + 1; }
  const b = Object.keys(n).sort((x, y) => n[y] - n[x])[0]; if (!b) return null;
  const p = Object.values(PERK_BY_ID).find(q => q.backer === b && !s.perks.some(x => x.id === q.id));
  return p ? { backer: b, id: p.id, name: p.name } : null;
}
