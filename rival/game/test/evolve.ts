// Breeds the fallback champion: node game/test/evolve.ts [seconds]. One process, a few minutes, writes game/fallback-champion.json.
import { writeFileSync, existsSync, readFileSync } from 'node:fs'
import * as C from '../../core/index.ts'
import { scheduleBrain, type Schedule } from '../champions.ts'
const secs = +(process.argv[2] || 240), OUT = new URL('../fallback-champion.json', import.meta.url)
const DAYS = [0, 8, 24, 60], KN = DAYS.length, D = 16 * (KN + 2)
const r = C.rng(20260707)
const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307 * r())
const toSchedule = (x: ArrayLike<number>): Schedule => { const a = Array.from(x, v => Math.round(v * 1000) / 1000); return { days: DAYS, knots: DAYS.map((_, k) => a.slice(k * 16, k * 16 + 16)), behind: a.slice(KN * 16, KN * 16 + 16), crowded: a.slice(KN * 16 + 16, KN * 16 + 32) } }
type Play = (s: C.State, side: number) => ArrayLike<number>
const player = (c: Schedule): Play => { const b = scheduleBrain(c); const p: Play = (s, side) => b(C.observe(s, side)); (p as any).c = c; return p }
let played = 0
function match(a: Play, b: Play, seed: number): { win: number; share: number } {
  const s = C.createMatch(seed); s.logOn = false
  while (!s.over) C.step(s, [a(s, 0), b(s, 1)])
  played++
  const x = C.result(s)
  return { win: x.winner === 0 ? 1 : x.winner < 0 ? 0.5 : 0, share: x.share }
}
// seats swap bit for bit, so one seat is enough while breeding; the final measure plays both
const fit = (a: Play, b: Play, seed: number) => { const m = match(a, b, seed); return m.win + 2 * (m.share - 0.5) }
let mean = new Float64Array(D), sig = new Float64Array(D).fill(0.35), step = 1
// begin as the reader
for (let k = 0; k < KN; k++) { const early = DAYS[k] < 21, v: Record<number, number> = { 1: 0.2, 9: early ? 0.6 : -0.1, 10: -1, 11: early ? 0.1 : -0.6, 12: 0.3, 13: 0.3, 14: 1, 15: 0.6 }; for (const i in v) mean[k * 16 + +i] = v[i] }
for (let i = KN * 16; i < D; i++) sig[i] = 0.12
const pool: Play[] = [player(toSchedule(mean))]
const LAM = 14, MU = 5, w = [0.4, 0.25, 0.16, 0.11, 0.08], t0 = Date.now()
let gen = 0
while (Date.now() - t0 < secs * 1000) {
  const seeds = [1000 + gen * 3, 1001 + gen * 3], foes: Play[] = [C.reader, pool[pool.length - 1], pool[Math.floor(r() * pool.length)]]
  if (gen % 4 === 0) foes.push(C.steady)
  const kids = Array.from({ length: LAM }, (_, i) => { const x = new Float64Array(D); for (let d = 0; d < D; d++) x[d] = Math.max(-1, Math.min(1, mean[d] + sig[d] * step * gauss())); let f = 0; const p = player(toSchedule(x)); for (const e of foes) for (const s of seeds) f += fit(p, e, s); return { x, f: f / foes.length / seeds.length } })
  kids.sort((a, b) => b.f - a.f)
  const old = mean; mean = new Float64Array(D)
  for (let i = 0; i < MU; i++) for (let d = 0; d < D; d++) mean[d] += w[i] * kids[i].x[d]
  for (let d = 0; d < D; d++) { let v = 0; for (let i = 0; i < MU; i++) v += w[i] * (kids[i].x[d] - old[d]) ** 2; sig[d] = Math.max(0.03, Math.min(0.5, Math.sqrt(0.88 * sig[d] ** 2 + 0.12 * v / (step * step)))) }
  gen++
  if (gen % 8 === 0) { const me = player(toSchedule(mean)); let v = 0; const last = pool.slice(-3); for (const e of last) for (let s = 0; s < 6; s++) v += match(me, e, 500000 + gen * 10 + s).win; v /= last.length * 6; if (v > 0.5) pool.push(me); console.log(gen, 'best', kids[0].f.toFixed(2), 'against own past', v.toFixed(2), 'pool', pool.length, 'matches', played, ((Date.now() - t0) / 1000).toFixed(0) + ' s') }
}
// Choose between the final mean and the last few of the pool on fresh seeds, then measure both seats on other fresh seeds.
const both = (a: Play, b: Play, from: number, n: number) => { let w = 0; for (let s = 0; s < n; s++) { w += match(a, b, from + s).win; w += 1 - match(b, a, from + s).win } return w / (2 * n) }
const finals = [player(toSchedule(mean)), ...pool.slice(-3)]
let bi = 0, bv = -1
finals.forEach((p, i) => { let v = both(p, C.reader, 7e6, 8); finals.forEach((q, j) => { if (j !== i) v += both(p, q, 71e5, 5) / (finals.length - 1) }); console.log('candidate', i, v.toFixed(3)); if (v > bv) { bv = v; bi = i } })
const mine = finals[bi], wins: Record<string, number> = {}
for (const [k, b] of Object.entries(C.BOTS)) wins[k] = +both(mine, b, 9e6, 25).toFixed(3)
console.log('wins', wins, 'matches', played, 'cpu', process.cpuUsage().user / 1e6)
const sched = bi === 0 ? toSchedule(mean) : (finals[bi] as any).c
if (!sched) throw new Error('lost the schedule')
writeFileSync(OUT, JSON.stringify({ id: 'understudy', name: 'The Understudy', style: 'Spreads early, then grows upward, and never lets a street go quiet.', core: C.hashState ? 'duel' : '', wins, matches: played, schedule: sched }, null, 1))
