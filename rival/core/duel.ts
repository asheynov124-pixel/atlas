import { N, HOME } from './map.ts'
import { lg } from './math.ts'
import { type State, type Act, newState, place, full, beat, decodeAction, districts, income, takeable, planRoutes, DAY, DAY_BEATS, note } from './engine.ts'
export const DUEL_DAYS = 60, OBS = 184, ACTIONS = 16
/** Two moguls, one shop and 500 each, sixty days. */
export function createMatch(seed: number): State {
  const s = newState(seed, 500)
  s.duel = true; s.handEvery = 8; s.cool = DAY
  for (const side of [0, 1]) place(s, side, HOME[side], 0)
  full(s)
  for (const side of [0, 1]) s.run[side] = planRoutes(s, side).map(stops => ({ stops, i: 0, next: 10, cards: null }))
  return s
}
export function setAction(s: State, side: number, a: ArrayLike<number> | Act | null): void {
  s.act[side] = a == null ? null : 'taste' in (a as object) ? (a as Act) : decodeAction(a as ArrayLike<number>)
}
/** One beat of a duel, with the day's score-keeping. The game screen calls this; bots call step. */
export function duelBeat(s: State): void {
  if (s.over) return
  beat(s)
  if (s.t % DAY) return
  const h = districts(s), day = s.t / DAY
  for (const side of [0, 1]) s.hold[side] = h[side] >= 7 ? s.hold[side] + 1 : 0
  if (day >= 15 && (s.hold[0] >= 3 || s.hold[1] >= 3)) { s.over = true; s.winner = s.hold[0] >= 3 ? 0 : 1 }
  else if (day >= DUEL_DAYS) { s.over = true; s.winner = s.earn[0] > s.earn[1] ? 0 : s.earn[1] > s.earn[0] ? 1 : -1 }
  if (s.over) note(s, 8, s.winner, -1, -1, 0)
}
/** One day. Mutates and returns the state. A null action leaves that side to commands. */
export function step(s: State, a: (ArrayLike<number> | Act | null)[]): State {
  if (s.over) return s
  setAction(s, 0, a[0]); setAction(s, 1, a[1])
  for (let i = 0; i < DAY_BEATS; i++) duelBeat(s)
  return s
}
export interface Result { over: boolean; winner: number; day: number; score: number[]; share: number; byDistricts: boolean }
/** winner: 0, 1 or -1. share: side 0's part of all money collected, 0..1. */
export function result(s: State): Result {
  const x = s.earn[0] + s.earn[1]
  return { over: s.over, winner: s.winner, day: s.t / DAY, score: s.earn.slice(), share: x > 0 ? s.earn[0] / x : 0.5, byDistricts: s.over && s.duel && (s.hold[0] >= 3 || s.hold[1] >= 3) }
}
/** 184 numbers from one mogul's own point of view. Side 1 sees the city turned half way round. */
export function observe(s: State, side: number, out: Float64Array = new Float64Array(OBS)): Float64Array {
  out.fill(0)
  const m = s.map, him = 1 - side
  const inv = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  let tot = 0
  for (let i = 0; i < N; i++) {
    const p = side ? N - 1 - i : i, d = side ? 7 - m.dis[p] : m.dis[p], o = s.own[p], b = d * 20
    out[b + 17] += m.site[p]
    if (o < 0) { out[b + 16] += 1; continue }
    const c = b + (o === side ? 0 : 8)
    out[c] += 1; out[c + 1] += s.rate[p]; out[c + 2] += s.inv[p]; out[c + 3] += s.V[p]; out[c + 4] += s.P[p] - m.site[p]; out[c + 5] += s.trb[p]
    if (s.t - s.vis[p] >= DAY) out[c + 6] += 1
    if (takeable(s, 1 - o, p)) out[c + 7] += 1
    if (o === side) { if (s.ty[p] >= 0) inv[s.ty[p]] += s.inv[p]; tot += s.inv[p] }
  }
  for (let d = 0; d < 8; d++) {
    const b = d * 20
    let people = 0, won = 0
    for (const c of [b, b + 8]) {
      const n = out[c]
      people += out[c + 4]; won += out[c + 3]
      out[c] = n / 15; out[c + 1] = lg(out[c + 1]); out[c + 2] = lg(out[c + 2]); out[c + 3] /= 100; out[c + 4] /= 100
      out[c + 5] = n ? out[c + 5] / n / 30 : 0; out[c + 6] /= 15; out[c + 7] /= 15
    }
    const site = out[b + 17], free = people + site - won
    out[b + 16] /= 15; out[b + 17] = site / 45; out[b + 18] = free > 0 ? free / 100 : 0
    const cx = (d % 4) * 3 + 1, cy = d < 4 ? 2 : 7
    out[b + 19] = m.dist[HOME[side] * N + (side ? N - 1 - (cy * 12 + cx) : cy * 12 + cx)] / 15
  }
  const h = districts(s), g = 160
  out[g] = s.t / DAY / DUEL_DAYS
  out[g + 1] = lg(s.cash[side]); out[g + 2] = lg(s.cash[him]); out[g + 3] = lg(income(s, side)); out[g + 4] = lg(income(s, him))
  out[g + 5] = lg(s.earn[side]); out[g + 6] = lg(s.earn[him]); out[g + 7] = s.cnt[side] / 60; out[g + 8] = s.cnt[him] / 60
  out[g + 9] = h[side] / 8; out[g + 10] = h[him] / 8; out[g + 11] = s.bid[side] ? 1 : 0; out[g + 12] = s.bid[him] ? 1 : 0
  out[g + 13] = s.t - s.lastTake[side] < s.cool ? 1 : 0
  for (let k = 0; k < 9; k++) out[g + 14 + k] = tot ? inv[k] / tot : 0
  out[g + 23] = s.earn[0] + s.earn[1] > 0 ? s.earn[side] / (s.earn[0] + s.earn[1]) : 0.5
  return out
}
const FB = new Float64Array(1), UB = new Uint32Array(FB.buffer)
export function hashState(s: State): string {
  let a = 0x811c9dc5, b = 0x1b873593
  const w = (x: number) => { FB[0] = x + 0; for (const u of [UB[0], UB[1]]) { a = Math.imul(a ^ u, 16777619); b = Math.imul(b ^ (u + (a >>> 13)), 0x5bd1e995) ; b ^= b >>> 15 } }
  w(s.t); w(s.over ? 1 : 0); w(s.winner)
  for (let i = 0; i < N; i++) { w(s.own[i]); w(s.ty[i]); w(s.lv[i]); w(s.trb[i]); w(s.ty2[i]); w(s.lv2[i]); w(s.rate[i]); w(s.till[i]); w(s.since[i]); w(s.inv[i]); w(s.vis[i]); w(s.lock[i]) }
  for (const v of [s.cash, s.earn, s.cnt, s.mult, s.takes, s.fires, s.lastTake, s.hold, s.waste]) for (const x of v) w(x)
  for (const r of s.run) for (const q of r) { w(q.i); w(q.next); for (const p of q.stops) w(p) }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
