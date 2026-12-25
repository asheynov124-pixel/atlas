// The rule system: who is listening, in what order, and the helpers they get.
import { rnd } from './rng.js';
import { PERK_BY_ID } from './perks/index.js';
import { WEATHERS, TIDES, VESSELS } from './content.js';
import { BOSS_BY_ID } from './bosses.js';
import * as E from './engine.js';

const byId = arr => Object.fromEntries(arr.map(x => [x.id, x]));
const WEATHER = byId(WEATHERS), VESSEL = byId(VESSELS);
const cache = new WeakMap();

export function emit(s, e, data) {
  s.ev.push({ e, t: s.t, ...data });
  if (s.ev.length > 600) s.ev.splice(0, s.ev.length - 600);
}
export const touch = s => { s.rv++; };

function ruleList(s) {
  const out = [];
  for (const t of TIDES) if (t.n <= s.tide && t.hooks) out.push([t, s.tideMe, false, 'tide.' + t.id]);
  const v = VESSEL[s.vessel]; if (v && v.hooks) out.push([v, s.vesselMe, false, 'vessel.' + v.id]);
  const w = s.weather && WEATHER[s.weather.id]; if (w && w.hooks) out.push([w, s.weather.me, false, 'weather.' + w.id]);
  for (const k of ['boss', 'boss2']) if (s[k]) out.push([BOSS_BY_ID[s[k].id], s[k].me, false, 'boss.' + s[k].id]);
  for (const p of s.perks) { const d = PERK_BY_ID[p.id]; if (d) out.push([d, p.me, !!p.gilded, p.id]); }
  return out;
}
function compiled(s) {
  let c = cache.get(s);
  if (c && c.rv === s.rv) return c;
  c = { rv: s.rv, hooks: {}, ctx: {} };
  for (const [def, me, g, id] of ruleList(s)) {
    const ctx = { s, me, g, id, h: helpers(s, id) };
    c.ctx[id] = ctx;
    for (const k in def.hooks || {}) (c.hooks[k] || (c.hooks[k] = [])).push([def.hooks[k], ctx]);
  }
  cache.set(s, c);
  return c;
}
export function run(s, hook, e) {
  const list = compiled(s).hooks[hook];
  if (list) for (let i = 0; i < list.length; i++) list[i][0](list[i][1], e);
  return e;
}
export const hears = (s, hook) => !!compiled(s).hooks[hook];
export const ctxOf = (s, id) => compiled(s).ctx[id];
export function runOne(s, id, hook, e) {
  const c = ctxOf(s, id); if (!c) return e;
  const def = id.startsWith('boss.') ? BOSS_BY_ID[id.slice(5)] : PERK_BY_ID[id];
  if (def && def.hooks && def.hooks[hook]) def.hooks[hook](c, e);
  return e;
}

export function helpers(s, id) {
  return {
    rng: () => rnd(s, 'perk'),
    int: (a, b) => a + Math.floor(rnd(s, 'perk') * (b - a + 1)),
    pick: arr => arr[Math.floor(rnd(s, 'perk') * arr.length)],
    chance: p => rnd(s, 'perk') < p,
    emit: (e, data) => emit(s, e, data),
    fire: (note, x) => emit(s, 'perkFired', { id, note, x }),
    sell: o => E.extraSale(s, o),
    money: (n, src = 'perk') => E.earn(s, n, src),
    crowd: (n, why = 'perk') => E.changeCrowd(s, n, why),
    stall: () => E.stallWorth(s),
    ringValue: n => E.ringValue(s, n),
    price: n => E.stallWorth(s) * E.ringValue(s, n) * s.crowd,
    lose: slot => E.loseBottle(s, slot),
    shelve: o => E.shelveBottle(s, o),
    places: () => E.places(s),
    free: () => E.freePlace(s),
    cap: () => E.ageCap(s),
    age: (years, past = 0, slot = -1) => E.ageBottles(s, years, past, slot),
    sellShelf: (slot, o) => E.sellBottle(s, slot, o),
    setCopy: (ringN, verdict = 'honest') => E.setCopy(s, ringN, verdict),
    gain: (ware, n) => E.gain(s, ware, n),
    handGo: ware => E.handSale(s, ware),
    handSell: (ware, o = {}) => (s.wares[ware].n && s.wares[ware].hand ? E.extraSale(s, { src: 'hand', ware, ringN: s.copy ? s.copy.ring : 1, stall: E.handStall(s, ware), ...o }) : null),
    cellar: () => ({ places: E.places(s), ms: E.agedMs(s), cap: E.ageCap(s), full: s.shelf.open && E.freePlace(s) < 0 }),
    tollBase: () => E.tollBase(s),
    debt: n => E.addDebt(s, n),
    pearls: (n, why = 'perk') => E.addPearls(s, n, why),
    lamp: n => E.addLamp(s, n),
    serve: t => E.serveHeld(s, t),
    left: () => E.timeLeft(s),
    toll: () => E.tollDue(s),
    time: ms => E.addTime(s, ms, 'perk'),
    has: pid => s.perks.some(p => p.id === pid),
    perk: pid => s.perks.find(p => p.id === pid),
    drop: (kind, o) => E.dropThing(s, kind, o),
    newCustomer: o => E.nextCustomer(s, o),
    after: (ms, data) => { s.timers.push({ at: s.t + ms, id, data }); },
    smash: () => E.smash(s),
    hang: (from, to, ware = s.fill) => E.hangPour(s, from, to, ware),
    alsoBreak: o => E.alsoBreak(s, o),
    isHolding: () => !!s.pour && s.pour.t0 <= s.t,
    idleMs: () => (s.pour ? 0 : s.t - s.lastTouch),
    // stops only
    draft: (backer, o = {}) => { s.queueDrafts.push({ backer, ...o }); },
    gild: pid => E.gildPerk(s, pid),
    losePerk: pid => E.removePerk(s, pid),
    givePerk: pid => E.addPerk(s, pid),
    next: o => Object.assign(s.nextLeg, o),
  };
}
