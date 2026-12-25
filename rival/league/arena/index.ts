// STAND-IN ARENA "Two Moguls" - same exports the studio's core will have.
// Two moguls, one 8x8 city, 120 days, one sealed order each per day. Richest empire wins.
// Only + - * / floor/sqrt are used, so every JavaScript engine replays it bit for bit.
export const VERSION = 'standin-1';
export const N = 8, L = 64, DAYS = 120;
export const SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4;
export const OPS = ['pass', 'build', 'upgrade', 'sell', 'takeover', 'price', 'borrow', 'repay', 'campaign'] as const;
export const TYPE_NAMES = ['empty', 'shop', 'housing', 'factory', 'tower'];
const BASE = [0, 40, 55, 70, 160];
export const MAXLV = 5;
const ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5];

export interface Action { op: number; lot: number; type: number; amount: number }
export interface State {
  seed: number; rng: number; day: number;
  pop: Float64Array; land: Float64Array; terrain: Uint8Array;
  owner: Int8Array; type: Uint8Array; level: Uint8Array; lock: Uint8Array; income: Float64Array;
  cash: [number, number]; debt: [number, number]; price: [number, number]; hype: [number, number]; owned: [number, number];
  net: [number, number]; earn: [number, number];
  evType: number; evLot: number; evStart: number; evEnd: number;
  bust: [boolean, boolean]; done: boolean;
  log: { d: number; s: number; k: string; lot: number; v: number }[];
}
function rnd(s: { rng: number }): number { // mulberry32
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const dist = (a: number, b: number) => { const dx = Math.abs((a & 7) - (b & 7)), dy = Math.abs((a >> 3) - (b >> 3)); return dx > dy ? dx : dy; };
const R1: number[][] = [], R2: number[][] = [], D: Uint8Array = new Uint8Array(L * L);
for (let a = 0; a < L; a++) { R1.push([]); R2.push([]); for (let b = 0; b < L; b++) { const d = dist(a, b); D[a * L + b] = d; if (d <= 1 && d > 0) R1[a].push(b); if (d <= 2) R2[a].push(b); } }

export const buildCost = (type: number, level: number) => Math.floor(BASE[type] * level * (0.7 + 0.3 * level));
export const landCost = (s: State, side: number, lot: number) => Math.floor(s.land[lot] * (1 + 0.07 * s.owned[side]));
export const assetValue = (s: State, l: number) => s.owner[l] < 0 ? 0 : s.land[l] + 0.75 * totalBuild(s.type[l], s.level[l]);
function totalBuild(t: number, lv: number) { let v = 0; for (let i = 1; i <= lv; i++) v += buildCost(t, i); return v; }

export function createMatch(seed: number): State {
  const s: State = {
    seed: seed >>> 0, rng: (seed ^ 0x9e3779b9) | 0, day: 0,
    pop: new Float64Array(L), land: new Float64Array(L), terrain: new Uint8Array(L),
    owner: new Int8Array(L).fill(-1), type: new Uint8Array(L), level: new Uint8Array(L), lock: new Uint8Array(L), income: new Float64Array(L),
    cash: [150, 150], debt: [0, 0], price: [1, 1], hype: [0, 0], owned: [1, 1], net: [0, 0], earn: [0, 0],
    evType: 0, evLot: 0, evStart: 0, evEnd: 0, bust: [false, false], done: false, log: [],
  };
  const c1 = 9 + Math.floor(rnd(s) * 22), c2 = Math.floor(rnd(s) * 32);
  for (let l = 0; l < 32; l++) {
    const m = 63 - l, d = Math.min(D[c1 * L + l], D[(63 - c1) * L + l], D[c2 * L + l] + 1);
    const p = Math.floor(14 + 46 / (1 + d) + rnd(s) * 16), v = Math.floor(18 + p * 0.55 + rnd(s) * 10);
    s.pop[l] = s.pop[m] = p; s.land[l] = s.land[m] = v;
    const r = rnd(s); if (l !== 11 && r < 0.13) { s.terrain[l] = s.terrain[m] = r < 0.07 ? 1 : 2; s.pop[l] = s.pop[m] = 0; }
  }
  s.owner[11] = 0; s.owner[52] = 1; for (const l of [11, 52]) { s.type[l] = SHOP; s.level[l] = 1; }
  economy(s, false); return s;
}

const supply = [0, 0], need = [0, 0], margin = [0, 0];
function economy(s: State, pay: boolean) {
  const { owner, type, level, income } = s;
  supply[0] = supply[1] = need[0] = need[1] = 0; income.fill(0);
  for (let l = 0; l < L; l++) if (owner[l] >= 0) { if (type[l] === FACTORY) supply[owner[l]] += 3 * level[l]; else if (type[l] === SHOP) need[owner[l]] += level[l]; }
  for (let i = 0; i < 2; i++) { const f = need[i] > 0 ? Math.min(1, supply[i] / need[i]) : 0; margin[i] = MARGIN[s.price[i]] * (0.6 + 0.4 * f); }
  const live = s.evType > 0 && s.day >= s.evStart && s.day < s.evEnd;
  for (let c = 0; c < L; c++) {
    if (s.terrain[c]) continue;
    let res = s.pop[c];
    if (type[c] === HOUSE) res += 38 * level[c];
    let smog = 0, park = 0; const near = R1[c];
    for (let k = 0; k < near.length; k++) { const n = near[k]; if (type[n] === FACTORY) smog++; if (s.terrain[n] === 2) park++; }
    res *= 1 - 0.14 * (smog > 4 ? 4 : smog);
    if (live && D[c * L + s.evLot] <= 2) res *= s.evType === 1 ? 2 : 0.35;
    if (type[c] === HOUSE) income[c] += res * 0.05 * (1 + (park ? 0.35 : 0));
    let tot = 1.2; const reach = R2[c];
    for (let k = 0; k < reach.length; k++) { const n = reach[k]; if (type[n] === SHOP) tot += w(s, n, c); }
    if (tot > 1.2) for (let k = 0; k < reach.length; k++) { const n = reach[k]; if (type[n] === SHOP) income[n] += res * 0.085 * margin[owner[n]] * w(s, n, c) / tot; }
  }
  let e0 = 0, e1 = 0; const boost = [0, 0];
  for (let l = 0; l < L; l++) {
    const o = owner[l]; if (o < 0) continue;
    if (type[l] === TOWER) { let g = 0; const near = R1[l]; for (let k = 0; k < near.length; k++) if (owner[near[k]] === o && type[near[k]] !== TOWER) g += income[near[k]]; boost[o] += g * 0.16 * level[l]; income[l] += g * 0.16 * level[l]; }
    income[l] -= level[l] * 0.7;
    if (o === 0) e0 += income[l]; else e1 += income[l];
  }
  for (let i = 0; i < 2; i++) { const x = supply[i] - need[i]; const extra = x > 0 ? 2.2 * Math.sqrt(x) : 0; const e = (i ? e1 : e0) + extra - s.debt[i] * 0.018; s.earn[i] = e; if (pay) s.cash[i] += e; }
  s.net[0] = s.cash[0] - s.debt[0]; s.net[1] = s.cash[1] - s.debt[1];
  for (let l = 0; l < L; l++) if (owner[l] >= 0) s.net[owner[l]] += assetValue(s, l);
}
function w(s: State, shop: number, c: number) { const o = s.owner[shop]; return s.level[shop] * ATTR[s.price[o]] * (s.hype[o] > 0 ? 1.6 : 1) / (1 + D[shop * L + c]); }

export function decodeAction(n: ArrayLike<number>): Action {
  const g = (i: number, hi: number) => { const v = Math.floor(+n[i]); return v >= 0 && v <= hi ? v : 0; };
  const a = +n[3];
  return { op: g(0, OPS.length - 1), lot: g(1, 63), type: g(2, 4), amount: a >= 0 && a <= 1e6 ? a : 0 };
}
const lotOf = (side: number, lot: number) => side ? 63 - lot : lot;
const gone = (s: State, l: number) => { s.owned[s.owner[l]]--; s.owner[l] = -1; s.type[l] = 0; s.level[l] = 0; };

export function step(s: State, acts: [Action, Action]): State {
  if (s.done) return s;
  const bids: (number | null)[] = [null, null];
  for (let i = 0; i < 2; i++) {
    const a = acts[i], l = lotOf(i, a.lot);
    if (a.op === 1 && a.type >= 1 && s.owner[l] < 0 && !s.terrain[l]) { const c = landCost(s, i, l) + buildCost(a.type, 1); if (s.cash[i] >= c) bids[i] = Math.min(s.cash[i] - c, Math.floor(a.amount)); }
    else if (a.op === 2 && s.owner[l] === i && s.level[l] < MAXLV) { const c = buildCost(s.type[l], s.level[l] + 1); if (s.cash[i] >= c) { s.cash[i] -= c; s.level[l]++; s.log.push({ d: s.day, s: i, k: 'upgrade', lot: l, v: s.level[l] }); } }
    else if (a.op === 3 && s.owner[l] === i) { s.cash[i] += Math.floor(assetValue(s, l) * 0.8); s.log.push({ d: s.day, s: i, k: 'sell', lot: l, v: s.type[l] }); gone(s, l); }
    else if (a.op === 5) s.price[i] = a.type > 2 ? 2 : a.type;
    else if (a.op === 6) { let as = 0; for (let k = 0; k < L; k++) if (s.owner[k] === i) as += assetValue(s, k); const v = Math.min(Math.floor(a.amount), Math.floor(0.6 * as + 40 - s.debt[i])); if (v > 0) { s.debt[i] += v; s.cash[i] += v; s.log.push({ d: s.day, s: i, k: 'borrow', lot: 0, v }); } }
    else if (a.op === 7) { const v = Math.min(Math.floor(a.amount), Math.floor(s.cash[i]), s.debt[i]); if (v > 0) { s.debt[i] -= v; s.cash[i] -= v; } }
    else if (a.op === 8 && s.hype[i] === 0) { const c = 20 + 5 * s.owned[i]; if (s.cash[i] >= c) { s.cash[i] -= c; s.hype[i] = 8; s.log.push({ d: s.day, s: i, k: 'campaign', lot: 0, v: c }); } }
  }
  if (bids[0] !== null && bids[1] !== null && lotOf(0, acts[0].lot) === lotOf(1, acts[1].lot)) { const t = rnd(s) < 0.5 ? 0 : 1; const lose = bids[0]! > bids[1]! ? 1 : bids[1]! > bids[0]! ? 0 : t; s.log.push({ d: s.day, s: 1 - lose, k: 'outbid', lot: lotOf(0, acts[0].lot), v: bids[1 - lose]! }); bids[lose] = null; if (true) bids[1 - lose] = bids[1 - lose]; } else { if (bids[0] !== null) bids[0] = 0; if (bids[1] !== null) bids[1] = 0; }
  for (let i = 0; i < 2; i++) if (bids[i] !== null) { const a = acts[i], l = lotOf(i, a.lot); s.cash[i] -= landCost(s, i, l) + buildCost(a.type, 1) + bids[i]!; s.owner[l] = i; s.type[l] = a.type; s.level[l] = 1; s.owned[i]++; s.lock[l] = 12; s.log.push({ d: s.day, s: i, k: 'build', lot: l, v: a.type }); }
  const tk = [false, false], tl = [0, 0];
  for (let i = 0; i < 2; i++) { const a = acts[i], l = lotOf(i, a.lot); if (a.op === 4 && s.owner[l] === 1 - i && s.lock[l] === 0 && s.cash[i] >= takeoverCost(s, l)) { tk[i] = true; tl[i] = l; } }
  for (let i = 0; i < 2; i++) if (tk[i]) { const l = tl[i], c = takeoverCost(s, l); s.cash[i] -= c; s.cash[1 - i] += Math.floor(c * 0.6); s.owner[l] = i; s.owned[i]++; s.owned[1 - i]--; s.lock[l] = 12; s.log.push({ d: s.day, s: i, k: 'takeover', lot: l, v: c }); }
  economy(s, true);
  for (let i = 0; i < 2; i++) { if (s.hype[i] > 0) s.hype[i]--; if (s.cash[i] < -60) s.bust[i] = true; }
  for (let l = 0; l < L; l++) if (s.lock[l] > 0) s.lock[l]--;
  s.day++;
  if (s.evEnd <= s.day && rnd(s) < 0.06) { s.evType = rnd(s) < 0.55 ? 1 : 2; s.evLot = Math.floor(rnd(s) * 64); s.evStart = s.day + 5; s.evEnd = s.evStart + 10; s.log.push({ d: s.day, s: -1, k: s.evType === 1 ? 'boom' : 'blight', lot: s.evLot, v: 0 }); }
  if (s.day >= DAYS || s.bust[0] || s.bust[1]) s.done = true;
  return s;
}
export const takeoverCost = (s: State, l: number) => Math.floor(assetValue(s, l) * 2.1 + Math.max(0, s.income[l]) * 12);

export const OBS_HEAD = 20, OBS_LOT = 8, OBS_SIZE = OBS_HEAD + L * OBS_LOT;
// head: day, daysLeft, cash, debt, myPrice, rivalPrice, myHype, rivalHype, myEarn, rivalLandEmpire(assets), myAssets, myOwned, rivalOwned, evType, evLot, evIn, evLeft, creditLeft, supplyBalance, 1
// lot: owner(1 me,-1 rival,0), type, level, pop, land, terrain, lock, income
export function observe(s: State, side: number): number[] {
  const o = new Array<number>(OBS_SIZE), r = 1 - side; let ma = 0, ra = 0, bal = 0;
  for (let l = 0; l < L; l++) {
    const g = lotOf(side, l), k = OBS_HEAD + l * OBS_LOT, w = s.owner[g], v = assetValue(s, g);
    if (w === side) { ma += v; if (s.type[g] === FACTORY) bal += 3 * s.level[g]; else if (s.type[g] === SHOP) bal -= s.level[g]; } else if (w === r) ra += v;
    o[k] = w < 0 ? 0 : w === side ? 1 : -1; o[k + 1] = s.type[g]; o[k + 2] = s.level[g]; o[k + 3] = s.pop[g]; o[k + 4] = s.land[g]; o[k + 5] = s.terrain[g]; o[k + 6] = s.lock[g]; o[k + 7] = s.income[g];
  }
  const ev = s.evEnd > s.day ? s.evType : 0;
  o[0] = s.day; o[1] = DAYS - s.day; o[2] = s.cash[side]; o[3] = s.debt[side]; o[4] = s.price[side]; o[5] = s.price[r]; o[6] = s.hype[side]; o[7] = s.hype[r]; o[8] = s.earn[side]; o[9] = ra; o[10] = ma; o[11] = s.owned[side]; o[12] = s.owned[r];
  o[13] = ev; o[14] = ev ? lotOf(side, s.evLot) : 0; o[15] = ev ? Math.max(0, s.evStart - s.day) : 0; o[16] = ev ? s.evEnd - s.day : 0; o[17] = Math.max(0, 0.6 * ma + 40 - s.debt[side]); o[18] = bal; o[19] = 1;
  return o;
}
export function result(s: State) {
  if (!s.done) return { done: false, winner: -1, score: [s.net[0], s.net[1]], reason: '' };
  let winner = -1, reason = 'wealth';
  if (s.bust[0] !== s.bust[1]) { winner = s.bust[0] ? 1 : 0; reason = 'bankrupt'; } else if (Math.abs(s.net[0] - s.net[1]) > 0.5) winner = s.net[0] > s.net[1] ? 0 : 1; else reason = 'draw';
  return { done: true, winner, score: [s.net[0], s.net[1]], reason };
}
const fb = new Float64Array(1), ib = new Uint32Array(fb.buffer);
export function hashState(s: State): string {
  let a = 0x811c9dc5, b = 0x01000193;
  const mix = (x: number) => { fb[0] = x + 0; a = Math.imul(a ^ ib[0], 0x01000193); a = Math.imul(a ^ ib[1], 0x01000193); b = Math.imul(b ^ ib[0] ^ (a >>> 13), 0x5bd1e995); };
  mix(s.rng); mix(s.day); for (const p of [s.cash, s.debt, s.price, s.hype, s.owned, s.net]) { mix(p[0]); mix(p[1]); }
  for (let l = 0; l < L; l++) { mix(s.owner[l]); mix(s.type[l] * 8 + s.level[l]); mix(s.pop[l]); mix(s.land[l]); mix(s.lock[l]); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
