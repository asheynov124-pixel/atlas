// The economy of the city: one set of rules for the short duel and the long game.
import { N, HOME, makeMap, type CityMap, type MapExtra } from './map.ts'
import { exp, ln } from './math.ts'

export const BEAT = 10, DAY = 240, DAY_BEATS = 24
export const G = 1.12
export const K = { KIOSK: 0, HOMES: 1, CAFE: 2, WORKSHOP: 3, MARKET: 4, THEATRE: 5, DEPOT: 6, HOTEL: 7, TOWER: 8 } as const
export const TYPES = ['Kiosk', 'Homes', 'Café', 'Workshop', 'Market', 'Theatre', 'Depot', 'Hotel', 'Tower']
export const COST = [15, 60, 400, 2500, 15e3, 8e4, 5e4, 5e5, 3e6]
export const TILT = [1, 0.35, 1.25, 0.9, 1.5, 1.25, 0, 0.7, 1]
export const DRAW = [1, 0, 2, 0, 3, 3, 0, 0, 0]
export const NEED = [2, 0, 4, 0, 7, 7, 0, 0, 0]
export const EMIT = [0, 6, 0, 0, 0, 2, 0, 3, 0]
export const EMIT_NIGHT = [0, 1, 0, 4, 0, 5, 0, 6, 0]
export const TROUBLE = [0, 0, 0, 2, 1, 3, 0, 0, 0]
const EXPO = ln(2) / (10 * ln(G))
export const BASE = COST.map((c, i) => 2 * exp(EXPO * ln(c / 15)) * TILT[i])
export const MAXL = 2000
/** Output of a level: doubles every ten. */
export const FL = new Float64Array(MAXL + 1)
/** 1.12^L */
export const GP = new Float64Array(MAXL + 1)
const LAND = new Float64Array(N + 2)
{ let d = 1; for (let l = 0; l <= MAXL; l++) { if (l && l % 10 === 0) d *= 2; FL[l] = l ? d * (1 + 0.05 * (l % 10)) : 0; GP[l] = l ? GP[l - 1] * G : 1 } for (let i = 0; i < N + 2; i++) LAND[i] = i ? LAND[i - 1] * 1.35 : 1 }
/** Highest level that `v` of money buys from nothing. */
export function levelFor(k: number, v: number): number {
  if (v < COST[k]) return 0
  const need = (v / COST[k]) * (G - 1) + 1
  let lo = 1, hi = MAXL
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (GP[m] <= need) lo = m; else hi = m - 1 }
  return lo
}
export const invested = (k: number, L: number): number => COST[k] * (GP[L] - 1) / (G - 1)

export interface Card { when: number; do: number; type: number; keep: number }
export interface Runner { stops: number[]; i: number; next: number; cards: Card[] | null }
export interface Bid { p: number; c: number }
/** kind: 0 build 1 tier-up 2 takeover 3 fire 4 renovate 5 bid 6 contested 7 district won 8 result */
export interface LogEntry { day: number; kind: number; side: number; p: number; type: number; amount: number }
export interface Act { v: number[]; taste: number[]; up: number[]; build: number; patience: number }
export interface State {
  seed: number; t: number; duel: boolean; over: boolean; winner: number // -1 draw/none
  mapX: MapExtra; map: CityMap
  own: Int8Array; ty: Int8Array; lv: Int32Array; trb: Int32Array
  ty2: Int8Array; lv2: Int32Array // the other floor (Night era); -1 when empty
  rate: Float64Array; till: Float64Array; since: Int32Array; inv: Float64Array; vis: Int32Array; lock: Int32Array
  V: Float64Array; Q: Float64Array; P: Float64Array; cap: Int32Array
  cash: number[]; earn: number[]; cnt: number[]; mult: number[]; waste: number[]; takes: number[]; fires: number[]; lastTake: number[]
  run: Runner[][]; act: (Act | null)[]; bid: (Bid | null)[]; hold: number[]
  handEvery: number; cool: number; takeoverFrom: number; unlocks: number[] | null
  charter: number; night: boolean; phase: number; crowd: number // crowd: district hosting the procession, -1 none
  landmark: number; festival: number // district, -1 none
  extraSite: number // plot of the Square, -1 none
  version: number // bumps when buildings change; for the renderer
  dirty: boolean; log: LogEntry[]; logOn: boolean
  folk: number // how many people each resident of the map stands for; 1 in a duel, grows with the eras of the long game
  soft: boolean // the long game's gentler fire rules; never set in a duel
}

export function newState(seed: number, cash: number): State {
  const f = () => new Float64Array(N), n = () => new Int32Array(N), b = () => new Int8Array(N).fill(-1)
  return {
    seed, t: 0, duel: false, over: false, winner: -1, mapX: {}, map: makeMap(seed), own: b(), ty: b(), lv: n(), trb: n(), ty2: b(), lv2: n(),
    rate: f(), till: f(), since: n(), inv: f(), vis: n(), lock: n(), V: f(), Q: f(), P: f(), cap: n().fill(120),
    cash: [cash, cash], earn: [0, 0], cnt: [0, 0], mult: [1, 1], waste: [0, 0], takes: [0, 0], fires: [0, 0], lastTake: [-99999, -99999],
    run: [[], []], act: [null, null], bid: [null, null], hold: [0, 0], handEvery: 24, cool: 1440, takeoverFrom: 0, unlocks: null,
    charter: 0, night: false, phase: 0, crowd: -1, landmark: -1, festival: -1, extraSite: -1, version: 1, dirty: false, log: [], logOn: true, soft: false, folk: 1,
  }
}
export function note(s: State, kind: number, side: number, p: number, type: number, amount: number): void {
  if (!s.logOn) return
  s.log.push({ day: Math.floor(s.t / DAY), kind, side, p, type, amount })
  if (s.log.length > 600) s.log.splice(0, 200)
}
/** Sixteen numbers in -1..1 become an action. Extra numbers are ignored, bad ones are 0. */
export function decodeAction(a: ArrayLike<number>): Act {
  const v: number[] = []
  for (let i = 0; i < 16; i++) { const x = +a[i]; v.push(x > 1 ? 1 : x < -1 ? -1 : x === x ? x : 0) }
  const L4 = 1.3862943611198906
  return { v, taste: v.slice(0, 9).map(x => exp(L4 * x)), up: v.slice(0, 9).map(x => exp(L4 * 0.5 * x)), build: exp(1.0986122886681098 * v[9]), patience: exp(2.302585092994046 * (v[11] + 1.5)) }
}

/** Bring one till up to date. Only on a visit or a rate change, so splitting time cannot change the result. */
export function settle(s: State, p: number): void {
  const r = s.rate[p], dt = s.t - s.since[p]
  if (r > 0 && dt > 0) {
    const c = r * s.cap[p], x = s.till[p] + r * dt, top = s.till[p] > c ? s.till[p] : c
    if (x > top) { s.till[p] = top; s.waste[s.own[p]] += x - top } else s.till[p] = x
  }
  s.since[p] = s.t
}
/** What a till holds right now, without touching state. now may be fractional. */
export function peekTill(s: State, p: number, now: number): number {
  const r = s.rate[p], c = r * s.cap[p]
  return Math.min(s.till[p] + r * Math.max(0, now - s.since[p]), Math.max(s.till[p], c))
}
export const capOf = (s: State, p: number): number => s.rate[p] * s.cap[p]
export function place(s: State, side: number, p: number, k: number): void {
  if (s.own[p] < 0) { s.cnt[side]++; s.inv[p] = 0; s.trb[p] = 0; s.till[p] = 0; s.since[p] = s.t; s.vis[p] = s.t; s.ty2[p] = -1; s.lv2[p] = 0; s.rate[p] = 0 }
  s.own[p] = side; s.ty[p] = k; s.lv[p] = 1; s.inv[p] += COST[k]; s.version++
}
/** How much busier the two rows along the river are at night (long game, third era on). */
export const QUAY = 5
/** People, pull and shares for the whole city, then every rate. */
export function full(s: State): void {
  const m = s.map, { adjI, adj, ballI, ball, bw, site, dis } = m, { ty, lv, trb, V, Q, P, cap } = s
  const deep = s.charter === 3 ? 3 : 1, emit = s.night && s.phase ? EMIT_NIGHT : EMIT, em = s.charter === 2 ? 1.5 : 1
  const dark = s.night && s.phase === 1
  V.fill(0)
  for (let i = 0; i < N; i++) if (cap[i] !== 120 * deep) { settle(s, i); cap[i] = 120 * deep }
  for (let i = 0; i < N; i++) if (ty[i] === 6 || (s.night && s.ty2[i] === 6)) for (let n = ballI[i]; n < ballI[i + 1]; n++) { const j = ball[n]; if (cap[j] !== 360 * deep) { settle(s, j); cap[j] = 360 * deep } }
  for (let j = 0; j < N; j++) DR[j] = ty[j] >= 0 ? DRAW[ty[j]] * (1 + ((lv[j] / 10) | 0)) : 0
  for (let i = 0; i < N; i++) {
    let pe = (i === s.extraSite ? 9 : site[i]) * s.folk
    if (dark) pe = i >= 48 && i < 72 ? pe * QUAY : pe * 0.5 // after dark people drift to the lanterns along the water
    if (s.crowd >= 0) pe = dis[i] === s.crowd ? pe * 5 : s.folk
    const k = ty[i]
    if (k >= 0 && emit[k]) {
      let e = emit[k] * (1 + ((lv[i] / 10) | 0)) * em
      if ((k === 1 || k === 7)) for (let n = adjI[i]; n < adjI[i + 1]; n++) if (ty[adj[n]] === 3) { e *= 0.6; break }
      if (trb[i] >= 20) e *= 0.5
      pe += e
    }
    if (s.festival === dis[i]) pe *= 3
    P[i] = pe
    let q = 8
    const a = ballI[i], b = ballI[i + 1]
    for (let n = a; n < b; n++) q += bw[n] * DR[ball[n]]
    Q[i] = q
    const f = (pe * 4096) / q
    for (let n = a; n < b; n++) { const j = ball[n], d = DR[j]; if (d) V[j] += Math.floor(f * (bw[n] * d) + 0.5) }
  }
  for (let i = 0; i < N; i++) V[i] /= 4096
  for (let i = 0; i < N; i++) one(s, i)
  s.dirty = false
}
const DR = new Float64Array(N)
export function neighbours(s: State, p: number, k: number, L: number): number {
  const { adjI, adj } = s.map, { ty, lv } = s
  let same = 0, ws = 0, th = 0, mask = 0, tm = 0
  for (let n = adjI[p]; n < adjI[p + 1]; n++) {
    const j = adj[n], y = ty[j]
    if (y < 0) continue
    if (y === k) same++; else { mask |= 1 << y; if (lv[j] >= L) tm |= 1 << y }
    if (y === 3) ws++; else if (y === 5) th++
  }
  const sm = (s.charter === 1 ? 0.15 : -0.15) * same
  let x = 1 + sm
  if (k === 2) x += 0.3 * (ws > 2 ? 2 : ws) + 0.25 * (th > 2 ? 2 : th)
  else if (k === 4) x += 0.3 * (ws > 2 ? 2 : ws)
  else if (k === 5) { let c = 0; while (mask) { c += mask & 1; mask >>= 1 } x += 0.2 * c }
  else if (k === 7) x += 0.4 * (th > 2 ? 2 : th)
  else if (k === 8) { let c = 0; while (tm) { c += tm & 1; tm >>= 1 } x = 0.4 + 0.35 * c + sm }
  return x < 0.4 ? 0.4 : x > 2.5 ? 2.5 : x
}
const STAGE = [1, 0.8, 0.5, 0]
export function rateOf(s: State, p: number): number {
  const k = s.ty[p]
  if (k < 0 || k === 6) return 0
  const L = s.lv[p]
  let f = 1
  if (NEED[k]) { const v = s.V[p]; f = (2 * v) / (v + NEED[k] * (1 + ((L / 10) | 0))) }
  return BASE[k] * FL[L] * f * neighbours(s, p, k, L) * STAGE[(s.trb[p] / 10) | 0] * s.mult[s.own[p]]
}
export function one(s: State, p: number): void { const r = rateOf(s, p); if (r !== s.rate[p]) { settle(s, p); s.rate[p] = r } }
export function collect(s: State, side: number, p: number): number {
  settle(s, p)
  const x = s.till[p]
  s.till[p] = 0; s.cash[side] += x; s.earn[side] += x; s.vis[p] = s.t
  return x
}
export const upCost = (s: State, p: number): number => COST[s.ty[p]] * GP[s.lv[p]]
export const landCost = (s: State, side: number, p: number): number => 25 * s.map.site[p] * LAND[s.cnt[side] > 0 ? s.cnt[side] - 1 : 0]
export const calmCost = (s: State, p: number): number => 20 * (BASE[s.ty[p]] || BASE[0]) * FL[s.lv[p]] * s.mult[s.own[p]]
export function upgrade(s: State, side: number, p: number): void {
  const c = upCost(s, p), k = s.ty[p]
  s.cash[side] -= c; s.inv[p] += c
  const T = (s.lv[p] / 10) | 0
  s.lv[p]++
  const T2 = (s.lv[p] / 10) | 0
  if (T2 !== T) { s.version++; note(s, 1, side, p, k, T2); if (DRAW[k] || EMIT[k] || EMIT_NIGHT[k]) s.dirty = true }
  one(s, p)
  const { adjI, adj } = s.map
  for (let n = adjI[p]; n < adjI[p + 1]; n++) if (s.ty[adj[n]] === 8) one(s, adj[n])
}
export function calm(s: State, side: number, p: number): void {
  s.cash[side] -= calmCost(s, p)
  s.trb[p] = Math.max(0, s.trb[p] - 10); s.dirty = true; one(s, p)
}
/** Majority of the neighbours, a troubled or unvisited plot, outside his home district. */
export function takeable(s: State, side: number, p: number): boolean {
  if (s.own[p] !== 1 - side || p === s.landmark || s.t < s.takeoverFrom) return false
  if (s.soft && s.lock[p] > s.t) return false
  if (s.trb[p] < 10 && s.t - s.vis[p] < DAY) return false
  if (s.map.dis[p] === s.map.dis[HOME[1 - side]]) return false
  const { adjI, adj } = s.map
  let x = 0
  for (let n = adjI[p]; n < adjI[p + 1]; n++) { const o = s.own[adj[n]]; if (o >= 0) x += o === side ? 1 : -1 }
  return x > 0
}
export const takePrice = (s: State, p: number): number => 1.5 * s.inv[p]
export function inReach(s: State, side: number, p: number): boolean {
  const { ballI, ball } = s.map
  for (let n = ballI[p]; n < ballI[p + 1]; n++) if (s.own[ball[n]] === side) return true
  return false
}
export const maxRunners = (s: State, side: number): number => Math.min(5, 1 + ((s.cnt[side] / 8) | 0))

// ---------- the planner every computer mogul shares ----------
const OUT = new Float64Array(9), EXT = new Float64Array(9)
/** Income each type would make on p at level 1 (OUT) and what it would add to your other shops (EXT). */
export function estimate(s: State, side: number, p: number): { out: Float64Array; ext: Float64Array } {
  const m = s.map, { ballI, ball, bw, adjI, adj } = m, a = ballI[p], b = ballI[p + 1], { P, Q, V, rate, own, ty, lv } = s
  let v1 = 0, v2 = 0, v3 = 0, ev = 0, near = 0
  for (let q = a; q < b; q++) {
    const n = side ? a + b - 1 - q : q, i = ball[n], w = bw[n], pe = P[i] * w * 4096, qi = Q[i]
    v1 += Math.floor(pe / (qi + w) + 0.5); v2 += Math.floor((pe * 2) / (qi + w * 2) + 0.5); v3 += Math.floor((pe * 3) / (qi + w * 3) + 0.5)
    if (own[i] === side) {
      near += rate[i]
      const k = ty[i]
      if (k >= 0 && DRAW[k] && V[i] > 0) { const T = 1 + ((lv[i] / 10) | 0), nd = NEED[k] * T; ev += ((((rate[i] / V[i]) * nd) / (V[i] + nd)) * w * DRAW[k] * T) / Q[p] }
    }
  }
  const emit = s.night && s.phase ? EMIT_NIGHT : EMIT
  let ws = 0, th = 0
  for (let q = adjI[p]; q < adjI[p + 1]; q++) { const j = adj[side ? adjI[p] + adjI[p + 1] - 1 - q : q]; if (own[j] !== side) continue; const y = ty[j]; if (y === 2) { ws += rate[j]; th += rate[j] } else if (y === 4) ws += rate[j] }
  const M = s.mult[side]
  for (let k = 0; k < 9; k++) {
    if (k === 6) { OUT[6] = s.cap[p] > 120 ? 0 : near * 0.05; EXT[6] = 0; continue }
    let f = 1
    if (NEED[k]) { const v = (DRAW[k] === 1 ? v1 : DRAW[k] === 2 ? v2 : v3) / 4096; f = (2 * v) / (v + NEED[k]) }
    OUT[k] = BASE[k] * f * neighbours(s, p, k, 1) * M
    EXT[k] = ev * emit[k] + (k === 3 ? 0.25 * ws : k === 5 ? 0.2 * th : 0)
  }
  return { out: OUT, ext: EXT }
}
export interface Move { p: number; k: number; c: number }
export function chooseHand(s: State, side: number): Move | null {
  const a = s.act[side]!, m = s.map, cash = s.cash[side] * (1 - 0.2 * (a.v[10] + 1))
  let best = 0, bp = -1, bk = -1, bc = 0
  for (let i = 0; i < N; i++) {
    const p = side ? N - 1 - i : i, o = s.own[p]
    if (o === 1 - side) continue
    const k0 = s.ty[p]
    if (o === side && k0 >= 0) {
      if (k0 === 6) continue
      const c = COST[k0] * GP[s.lv[p]]
      if (c > cash || s.lv[p] >= MAXL) continue
      const v = ((0.0718 * s.rate[p]) / c) * a.up[k0]
      if (v > best) { best = v; bp = p; bk = -1; bc = c }
      continue
    }
    if (o < 0 && (s.lock[p] > s.t || !inReach(s, side, p))) continue
    const lc = o < 0 ? landCost(s, side, p) : 0
    if (lc + 15 > cash) continue
    estimate(s, side, p)
    let near = 0
    for (let q = m.adjI[p]; q < m.adjI[p + 1]; q++) { const w = s.own[m.adj[q]]; if (w === side) near += 1; else if (w === 1 - side) near += 64 }
    const nm = 1 + 0.2 * ((near & 63) * a.v[12] + (near >> 6) * a.v[13])
    for (let k = 0; k < 9; k++) {
      const c = lc + COST[k]
      if (c > cash) continue
      if (s.unlocks && s.earn[side] < s.unlocks[k]) continue
      const v = ((OUT[k] + EXT[k]) / c) * a.build * a.taste[k] * nm
      if (v > best) { best = v; bp = p; bk = k; bc = c }
    }
  }
  return bp < 0 ? null : { p: bp, k: bk, c: bc }
}
export function applyHand(s: State, side: number, h: Move | null): void {
  if (!h) return
  if (h.k < 0) { upgrade(s, side, h.p); return }
  const land = s.own[h.p] < 0 ? h.c - COST[h.k] : 0
  s.cash[side] -= h.c; place(s, side, h.p, h.k); s.inv[h.p] += land
  s.dirty = true; note(s, 0, side, h.p, h.k, h.c)
}
function chooseReno(s: State, side: number): { p: number; k: number; L: number } | null {
  const a = s.act[side]!
  let bs = 1.4, bp = -1, bk = -1, bL = 0
  for (let i = Math.floor(s.t / DAY) & 3; i < N; i += 4) {
    const p = side ? N - 1 - i : i, k0 = s.ty[p]
    if (s.own[p] !== side || k0 === 6 || k0 < 0 || p === s.landmark) continue
    estimate(s, side, p)
    const oc = s.rate[p] + EXT[k0] * (EMIT[k0] ? 1 + ((s.lv[p] / 10) | 0) : 1) || 1e-9
    for (let k = 0; k < 9; k++) {
      if (k === k0 || k === 6 || (s.unlocks && s.earn[side] < s.unlocks[k])) continue
      const L = levelFor(k, 0.7 * putIn(s, p))
      if (L < 1) continue
      const T = (L / 10) | 0
      let v = OUT[k] * FL[L]
      if (NEED[k]) v /= 1 + T * 0.35
      v += EXT[k] * (EMIT[k] ? 1 + T : 1)
      const g = (v * a.up[k]) / a.up[k0] / oc
      if (g > bs) { bs = g; bp = p; bk = k; bL = L }
    }
  }
  return bp < 0 ? null : { p: bp, k: bk, L: bL }
}
/** Money a renovation can draw on. With two floors, only what went into this one. */
export const putIn = (s: State, p: number): number => (s.night ? invested(s.ty[p], s.lv[p]) : s.inv[p])
export function renovate(s: State, side: number, p: number, k: number, L: number): void {
  settle(s, p)
  if (s.night) s.inv[p] -= 0.3 * putIn(s, p); else s.inv[p] *= 0.7
  s.ty[p] = k; s.lv[p] = L; s.dirty = true; s.version++
  note(s, 4, side, p, k, L)
}
/** Lay loops through the richest places. Used by computer moguls and by the player's "suggest a route". */
export function planRoutes(s: State, side: number): number[][] {
  const own: number[] = [], D = s.map.dist, cov = new Uint8Array(N)
  for (let j = 0; j < N; j++) { const i = side ? N - 1 - j : j; if (s.own[i] === side && s.ty[i] !== 6) own.push(i) }
  own.sort((a, b) => s.rate[b] - s.rate[a])
  const R: number[][] = [], max = maxRunners(s, side)
  for (let r = 0; r < max; r++) {
    let st = -1
    for (const p of own) if (!cov[p]) { st = p; break }
    if (st < 0) break
    const rt = [st]
    cov[st] = 1
    let len = 0
    while (rt.length < 10) {
      const c = rt[rt.length - 1] * N
      let b = -1, bs = -1, bd = 0
      for (const p of own) if (!cov[p]) { const d = D[c + p]; if (d <= 3) { const v = s.rate[p] / (d * d); if (v > bs) { bs = v; b = p; bd = d } } }
      if (b < 0 || len + bd > 12) break
      len += bd; cov[b] = 1; rt.push(b)
    }
    R.push(rt)
  }
  return R
}
function bestTakeNear(s: State, side: number, p: number, cash: number): number {
  const { adjI, adj } = s.map
  let b = -1, bv = 0
  for (let n = adjI[p]; n < adjI[p + 1]; n++) { const j = adj[n]; if (s.rate[j] > bv && takeable(s, side, j) && takePrice(s, j) <= cash) { bv = s.rate[j]; b = j } }
  return b
}
/** The first standing order that can act, acts. Returns its index or -1. */
function runCards(s: State, side: number, r: Runner, p: number): number {
  const { adjI, adj } = s.map, k = s.ty[p]
  for (let ci = 0; ci < r.cards!.length; ci++) {
    const c = r.cards![ci], budget = s.cash[side] * (1 - 0.25 * c.keep), price = upCost(s, p)
    let ok = false
    if (c.when === 0) ok = true
    else if (c.when === 1) ok = s.cash[side] >= 5 * price
    else if (c.when === 2) ok = s.cash[side] >= 30 * price
    else if (c.when === 3) ok = s.trb[p] >= 10
    else if (c.when === 4) { for (let n = adjI[p]; n < adjI[p + 1]; n++) if (s.own[adj[n]] === 1 - side) ok = true }
    else if (c.when === 5) ok = s.phase === 1
    if (!ok) continue
    if (c.do === 0) { if (k === 6 || price > budget || s.lv[p] >= MAXL) continue; upgrade(s, side, p); return ci }
    if (c.do === 1) {
      if (s.unlocks && s.earn[side] < s.unlocks[c.type]) continue
      let b = -1, bc = 0
      for (let n = adjI[p]; n < adjI[p + 1]; n++) { const j = adj[n]; if (s.own[j] < 0 && s.lock[j] <= s.t) { const lc = landCost(s, side, j); if (b < 0 || lc < bc) { b = j; bc = lc } } }
      if (b < 0 || bc + COST[c.type] > budget) continue
      s.cash[side] -= bc + COST[c.type]; place(s, side, b, c.type); s.inv[b] += bc; s.dirty = true; note(s, 0, side, b, c.type, bc + COST[c.type])
      return ci
    }
    if (c.do === 2) { if (s.trb[p] < 1 || calmCost(s, p) > budget) continue; calm(s, side, p); return ci }
    if (c.do === 3) { if (s.bid[side] || s.t - s.lastTake[side] < s.cool) continue; const b = bestTakeNear(s, side, p, budget); if (b < 0) continue; s.bid[side] = { p: b, c: takePrice(s, b) }; note(s, 5, side, b, s.ty[b], takePrice(s, b)); return ci }
  }
  return -1
}
export const fired: number[][] = [] // [side, runner, card, plot] this beat, for reports and drawing
/** One ten-second beat. Everything the city does by itself happens here. */
export function beat(s: State): void {
  s.t = (Math.floor(s.t / BEAT) + 1) * BEAT
  const t = s.t, b = t / BEAT, slow = s.charter === 3 ? 2 : 1
  fired.length = 0
  if (s.night && b % 12 === 0) { swapFloor(s); full(s) }
  for (let side = 0; side < 2; side++) {
    const rs = s.run[side], a = s.act[side]
    for (let ri = 0; ri < rs.length; ri++) {
      const r = rs[ri]
      if (r.next > t || !r.stops.length) continue
      if (r.i >= r.stops.length) r.i = 0
      const p = r.stops[r.i]
      if (s.own[p] === side) {
        collect(s, side, p)
        const k = s.ty[p]
        if (k >= 0) {
          if (r.cards) { const c = runCards(s, side, r, p); if (c >= 0) fired.push([side, ri, c, p]) }
          else if (a) {
            if (s.trb[p] >= (a.v[14] > 0 ? 10 : 20)) { if (s.cash[side] >= calmCost(s, p)) calm(s, side, p) }
            else if (k !== 6 && s.lv[p] < MAXL && upCost(s, p) * (a.patience > 1 ? a.patience : 1) <= s.cash[side]) upgrade(s, side, p)
          }
        }
      }
      r.i = (r.i + 1) % r.stops.length
      const d = s.map.dist[p * N + r.stops[r.i]]
      r.next = t + BEAT * slow * (d < 1 ? 1 : d)
    }
  }
  if (b % s.handEvery === 0) {
    let h0 = s.act[0] ? chooseHand(s, 0) : null, h1 = s.act[1] ? chooseHand(s, 1) : null
    if (h0 && h1 && h0.p === h1.p) {
      const p = h0.p, { adjI, adj } = s.map
      let x = 0
      for (let n = adjI[p]; n < adjI[p + 1]; n++) { const o = s.own[adj[n]]; if (o === 0) x++; else if (o === 1) x-- }
      if (x > 0) h1 = null; else if (x < 0) h0 = null; else { h0 = h1 = null; s.lock[p] = t + 3 * DAY; note(s, 6, -1, p, -1, 0) }
    }
    applyHand(s, 0, h0); applyHand(s, 1, h1)
  }
  // The crowd re-sorts itself every eight beats, after both moguls have moved.
  if (s.dirty && b % 8 === 0) full(s)
  if (b % DAY_BEATS === 0) {
    dayChange(s)
    if (b % (3 * DAY_BEATS) === 0) {
      const r0 = s.act[0] ? chooseReno(s, 0) : null, r1 = s.act[1] ? chooseReno(s, 1) : null
      if (r0) renovate(s, 0, r0.p, r0.k, r0.L)
      if (r1) renovate(s, 1, r1.p, r1.k, r1.L)
    }
    for (let side = 0; side < 2; side++) if (s.act[side]) {
      const old = s.run[side]
      s.run[side] = planRoutes(s, side).map((stops, i) => ({ stops, i: 0, next: old[i] ? old[i].next : t, cards: null }))
    }
  }
  if (s.dirty && b % DAY_BEATS === 0) full(s)
}
export function swapFloor(s: State): void {
  s.phase = Math.floor(s.t / (12 * BEAT)) & 1
  for (let p = 0; p < N; p++) {
    if (s.own[p] >= 0) settle(s, p)
    const a = s.ty[p], l = s.lv[p]
    s.ty[p] = s.ty2[p]; s.lv[p] = s.lv2[p]; s.ty2[p] = a; s.lv2[p] = l
  }
  s.dirty = true; s.version++
}
const D = new Int32Array(N)
function dayChange(s: State): void {
  const { adjI, adj } = s.map, { ty, trb } = s, x2 = s.charter === 2 ? 2 : 1
  for (let i = 0; i < N; i++) {
    if (s.own[i] < 0) continue
    let g = (ty[i] >= 0 ? TROUBLE[ty[i]] * x2 : 0) - 1
    let hot = 0
    for (let n = adjI[i]; n < adjI[i + 1]; n++) { const j = adj[n]; if (trb[j] >= 20) hot += 2; if (ty[j] === 6) g -= 1 }
    g += s.soft && hot ? 1 : hot
    if (s.soft && g > 1 && s.t - s.vis[i] >= DAY) g = 1 // nobody there to quarrel with
    // in the long game any number of unruly neighbours add one a day, not two each
    D[i] = g
  }
  for (let i = 0; i < N; i++) {
    if (s.own[i] < 0) continue
    if (trb[i] >= 30) { trb[i] = s.soft ? 0 : 10; s.dirty = true; continue }
    const o = trb[i]
    let n = Math.max(0, Math.min(30, o + D[i]))
    if (s.soft && n >= 30 && s.t - s.vis[i] < DAY) n = 29 // a place somebody looks in on may strike, but it never burns
    if (n >= 30) { if (ty[i] >= 0) { const L = Math.max(1, s.lv[i] - 2); if (((L / 10) | 0) !== ((s.lv[i] / 10) | 0)) s.version++; s.lv[i] = L } s.fires[s.own[i]]++; note(s, 3, s.own[i], i, ty[i], 0) }
    if (((n / 10) | 0) !== ((o / 10) | 0)) s.dirty = true
    trb[i] = n
  }
  const win: (Bid | null)[] = [null, null]
  for (let side = 0; side < 2; side++) { const B = s.bid[side]; if (B) { if (takeable(s, side, B.p) && s.cash[side] >= B.c) win[side] = B; s.bid[side] = null } }
  const pay0 = win[0] ? win[0].c : 0, pay1 = win[1] ? win[1].c : 0
  if (pay0 || pay1) { s.cash[0] = s.cash[0] - pay0 + pay1; s.cash[1] = s.cash[1] - pay1 + pay0 }
  for (let side = 0; side < 2; side++) {
    const B = win[side]
    if (!B) continue
    const p = B.p
    settle(s, p)
    s.own[p] = side; s.cnt[side]++; s.cnt[1 - side]--; s.till[p] = 0; s.vis[p] = s.t; s.takes[side]++; s.lastTake[side] = s.t; s.dirty = true; s.version++
    note(s, 2, side, p, ty[p], B.c)
  }
  const nb: (Bid | null)[] = [null, null]
  for (let side = 0; side < 2; side++) {
    const a = s.act[side]
    if (!a || a.v[15] <= -0.5 || s.t - s.lastTake[side] < s.cool) continue
    const cash = s.cash[side] * (0.5 + 0.5 * a.v[15])
    let v = 0, bp = -1
    for (let i = 0; i < N; i++) { const p = side ? N - 1 - i : i; if (s.rate[p] > v && s.own[p] === 1 - side && takePrice(s, p) <= cash && takeable(s, side, p)) { v = s.rate[p]; bp = p } }
    if (bp >= 0) nb[side] = { p: bp, c: takePrice(s, bp) }
  }
  for (let side = 0; side < 2; side++) if (nb[side]) { s.bid[side] = nb[side]; note(s, 5, side, nb[side]!.p, ty[nb[side]!.p], nb[side]!.c) }
}
export function income(s: State, side: number): number { let x = 0; for (let i = 0; i < N; i++) { const p = side ? N - 1 - i : i; if (s.own[p] === side) x += s.rate[p] } return x }
/** Districts where a side makes over half the income. */
export function districts(s: State): number[] {
  const a = [0, 0, 0, 0, 0, 0, 0, 0], b = a.slice(), r = [0, 0]
  for (let i = 0; i < N; i++) { if (s.own[i] === 0) a[s.map.dis[i]] += s.rate[i]; const q = N - 1 - i; if (s.own[q] === 1) b[s.map.dis[q]] += s.rate[q] }
  for (let d = 0; d < 8; d++) { if (a[d] > b[d]) r[0]++; else if (b[d] > a[d]) r[1]++ }
  return r
}
