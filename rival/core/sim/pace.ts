// Pacing report. node rival/core/sim/pace.ts <habits|styles|first|one|layout|events> [options]
//   habits [days=20] [seeds=5]          every habit with the mixed player
//   styles [habit=evening] [days] [seeds]   every way of playing, same habit
//   first  [seeds=5]                    the first ten minutes and the first hour
//   one    <habit> <style> <seed> [days]    one career, hour by hour then day by day
//   layout [seeds=5]                    do Night and the Procession change which plots are best?
//   events [seeds=3]                    what each answer to each question is worth
import * as E from '../engine.ts'
import * as S from '../solo.ts'
import { N } from '../map.ts'
import { career, choices, HABITS, STYLES, type Habit, type Style } from '../autoplay.ts'

export interface Run { seed: number; era: number[]; finale: number; fires: number[]; takes: number[]; falls: number; behind: number; share: number; life: number; waste: number; plots: number; rivals: string[]; news: string[] }
export const DAYS = 86400
export function run(seed: number, h: Habit, st: Style, days: number, toEnd = false): Run {
  const r: Run = { seed, era: [0, 0, 0], finale: 0, fires: [0, 0], takes: [0, 0], falls: 0, behind: 0, share: 0, life: 0, waste: 0, plots: 0, rivals: [], news: [] }
  let era = 1, next = 0, since = -1, ahead = 0, seen = 0, mem = 0, came = 0, life = 0
  const g = career(seed, h, st, days * DAYS, P => {
    const g = P.g, s = g.s
    if (g.era !== era) { r.era[g.era - 2] = s.t / DAYS; era = g.era; since = -1; }
    if (g.mem.length > mem) { mem = g.mem.length; r.rivals.push(S.MOGULS[g.mem[mem - 1].mogul].id + ' ' + ((s.t - came) / 3600).toFixed(1) + 'h') }
    if (g.phase === 1) came = g.rivalSince
    if (s.t >= next) {
      next = s.t + 600
      life = s.earn[0]
      if (g.phase === 1) {
        // a whole day's worth, so that night and day even out
        const a = (S as any).dayIncome ? (S as any).dayIncome(g, 0) : E.income(s, 0), b = (S as any).dayIncome ? (S as any).dayIncome(g, 1) : E.income(s, 1)
        seen++; if (b > a) { ahead++; if (since < 0) since = s.t; r.behind = Math.max(r.behind, (s.t - since) / DAYS) } else since = -1
      } else since = -1
    }
    if (!r.finale && S.canFinale(g)) { r.finale = s.t / DAYS; if (toEnd) return true }
  })
  const s = g.s
  r.fires = s.fires.slice(); r.takes = s.takes.slice(); r.falls = g.mem.length; r.share = seen ? ahead / seen : 0; r.life = life; r.plots = s.cnt[0]; r.waste = s.waste[0] / (s.waste[0] + s.earn[0] || 1)
  r.news = [...new Set(g.say.map(x => x.key))]
  return r
}
const d = (x: number) => (x ? x.toFixed(1) : '-').padStart(5)
export const row = (n: string, r: Run) => `${n.padEnd(10)} ${String(r.seed).padStart(2)} | ${r.era.map(d).join(' ')} ${d(r.finale)} | falls ${r.falls} [${r.rivals.join(', ')}] | he leads ${(r.share * 100).toFixed(0).padStart(3)}% longest ${r.behind.toFixed(1)}d | fires ${r.fires.join('/')} took ${r.takes.join('/')} plots ${r.plots} waste ${(r.waste * 100).toFixed(0)}% life ${r.life.toExponential(1)}`
const mid = (a: number[]) => { const b = a.map(x => x || 99).sort((x, y) => x - y); return b[b.length >> 1] === 99 ? 0 : b[b.length >> 1] }
export const median = (n: string, rs: Run[]) => `${n.padEnd(10)} ** | ${[0, 1, 2].map(i => d(mid(rs.map(r => r.era[i])))).join(' ')} ${d(mid(rs.map(r => r.finale)))} | median of ${rs.length}; he leads ${(rs.reduce((a, r) => a + r.share, 0) / rs.length * 100).toFixed(0)}%, longest ${Math.max(...rs.map(r => r.behind)).toFixed(1)}d; reached ${rs.filter(r => r.finale).length}/${rs.length}`
const HEAD = 'who       seed |  era2  era3  era4 final | (days since first launch)'

export interface First { buys: number; gaps: number[]; idle: number[]; news: { t: number; what: string }[]; drought: number }
/** The first hour, seen by a careful newcomer who does not leave. */
export function first(seed: number, seconds = 3600): First {
  const f: First = { buys: 0, gaps: [0, 0, 0], idle: [0, 0, 0], news: [{ t: 0, what: 'start' }], drought: 0 }
  let run = 0, able = 0
  const seen = new Set<string>()
  const add = (t: number, what: string) => { if (!seen.has(what)) { seen.add(what); f.news.push({ t, what }) } }
  career(seed, { id: 'x', name: '', on: () => true }, STYLES.mixed, seconds, P => {
    const g = P.g, s = g.s, t = s.t
    // is there anything at all worth buying with the money at hand?
    if (choices(g, STYLES.mixed, 0.001).some(c => c.cost <= s.cash[0])) able = t
    else { const z = t < 180 ? 0 : t < 600 ? 1 : 2; f.idle[z] = Math.max(f.idle[z], t - able) }
    for (let k = 1; k < 9; k++) if (S.unlocked(g, k)) add(t, E.TYPES[k])
    if (S.runners(g) > run) { const run0 = run; run = S.runners(g); for (let i = run0 + 1; i <= run; i++) add(t, 'runner ' + i) }
    let m = 0; for (let p = 0; p < N; p++) if (s.own[p] === 0) { m = Math.max(m, s.lv[p]); if (s.trb[p] >= 10) add(t, 'first trouble') }
    for (const x of [10, 20]) if (m >= x) add(t, 'level ' + x)
    for (const x of g.say) add(x.t, 'say ' + x.key)
    if (s.earn[0] >= ((S as any).RENOVATE_AT || 15e4)) add(t, 'renovate')
    if (g.event) add(t, 'question ' + g.event.kind)
  })
  // gaps between things done, taps not counted
  const g2: number[] = [0]
  let now = 0
  career(seed, { id: 'x', name: '', on: () => true }, STYLES.mixed, seconds, P => { now = P.g.s.t }, () => { g2.push(now) })
  g2.push(seconds)
  f.buys = g2.filter(t => t < 30).length - 1
  for (let i = 1; i < g2.length; i++) { const a = g2[i - 1], b = g2[i], w = b - a, z = a < 180 ? 0 : a < 600 ? 1 : 2; f.gaps[z] = Math.max(f.gaps[z], w) }
  f.news.sort((a, b) => a.t - b.t)
  for (let i = 1; i < f.news.length; i++) if (f.news[i - 1].t < 600) f.drought = Math.max(f.drought, Math.min(600, f.news[i].t) - f.news[i - 1].t)
  return f
}
/** How the same city ranks its plots under different rules. Values are what a fresh Kiosk, Café, Market or Theatre would take there. */
export interface Layout { seed: number; name: string; overlap: number; moved: number; loss: number }
export function layout(seed: number, days = 5): Layout[] {
  const g = career(seed, HABITS.evening, STYLES.mixed, days * DAYS), s = g.s, out: Layout[] = []
  if (s.phase) { s.phase = 0; E.swapFloor(s); s.phase = 0 }
  const rank = (f: () => void): { v: number[]; k: number[] } => {
    const keep = { night: s.night, phase: s.phase, crowd: s.crowd, festival: s.festival }
    f(); E.full(s)
    const v: number[] = [], k: number[] = []
    for (let p = 0; p < N; p++) { const o = E.estimate(s, 0, p).out; let b = 0; for (const t of [0, 2, 4, 5, 7]) if (o[t] / E.BASE[t] > o[b] / E.BASE[b]) b = t; v.push(o[b] / E.BASE[b]); k.push(b) }
    Object.assign(s, keep); E.full(s)
    return { v, k }
  }
  const top = (v: number[]) => v.map((_, i) => i).sort((a, b) => v[b] - v[a] || a - b).slice(0, 12)
  const cmp = (name: string, a: { v: number[]; k: number[] }, b: { v: number[]; k: number[] }) => {
    const A = top(a.v), B = top(b.v), sum = (x: number[]) => x.reduce((q, p) => q + b.v[p], 0)
    out.push({ seed, name, overlap: A.filter(p => B.includes(p)).length / 12, moved: a.k.filter((x, i) => x !== b.k[i]).length / N, loss: 1 - sum(A) / sum(B) })
  }
  const day = rank(() => { s.night = false; s.phase = 0; s.crowd = -1 }), night = rank(() => { s.night = true; s.phase = 1; s.crowd = -1 })
  const c1 = S.crowdOn(g, 1000); let c2 = c1, i = 1000; while (c2 === c1) c2 = S.crowdOn(g, i += 90)
  const pa = rank(() => { s.night = false; s.phase = 0; s.crowd = c1 }), pb = rank(() => { s.night = false; s.phase = 0; s.crowd = c2 }), f = rank(() => { s.night = false; s.phase = 0; s.crowd = -1; s.festival = c1 })
  cmp('day to night', day, night); cmp('day to procession', day, pa); cmp('one procession to the next', pa, pb); cmp('day to festival', day, f)
  return out
}
/** What an answer is worth: takings over the next hours, in minutes of ordinary income, against a city where nothing was asked. */
export function events(seed: number): string[] {
  const at = 2.2, g0 = career(seed, HABITS.evening, STYLES.mixed, at * DAYS); g0.event = null; g0.nextEvent = 1e9; g0.flood = 4; S.touch(g0)
  const names: [number, string, number][] = [[0, 'festival', 8], [1, 'roadworks', 8], [2, 'walkout', 8], [3, 'estate offer', 24], [6, 'vault', 72], [7, 'flood', 24]]
  const worth = (g: S.Game, h: number) => { const e = g.s.earn[0]; S.advance(g, g.s.t + h * 3600); return g.s.earn[0] - e }
  const out: string[] = []
  for (const [kind, name, h] of names) {
    const pay = S.dayIncome(g0, 0) * 60, base = worth(S.unpack(S.pack(g0)), h), r: string[] = []
    for (const c of [0, 1]) {
      const g = S.unpack(S.pack(g0)), s = g.s, d = S.dayOf(g)
      let target = kind === 0 ? E.districts(s) && s.map.dis[HOME0] : HOME0, other = -1
      if (kind === 1) { const e = s.map.edges.filter(([a, b]) => s.own[a] === 0 && s.own[b] === 0).sort((x, y) => s.rate[y[0]] + s.rate[y[1]] - s.rate[x[0]] - s.rate[x[1]])[0]; [target, other] = e }
      if (kind === 2 || kind === 6) { target = 0; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.rate[p] > (s.own[target] === 0 ? s.rate[target] : -1)) target = p }
      if (kind === 3) { target = -1; for (let p = 0; p < N; p++) if (s.own[p] === 1 && s.map.dis[p] !== 7 && E.inReach(s, 0, p) && (target < 0 || s.rate[p] > s.rate[target])) target = p; if (target < 0) { r.push('  -  '); continue } }
      if (kind === 6) g.vault = target
      g.event = { kind, target, other, day: d + 1, until: d + 1 + (kind === 7 ? S.FLOOD_DAYS : kind < 2 ? S.EVENT_DAYS : kind === 2 ? 15 : 1), choice: -1, done: 0 }
      const cost = c ? S.eventPrice(g) : 0; s.cash[0] += cost; const e = s.earn[0]; if (S.answer(g, c)) { r.push('  -  '); continue }
      const gift = s.earn[0] - e; r.push(((worth(g, h) + gift - cost - base) / pay).toFixed(1).padStart(6))
    }
    out.push(`${name.padEnd(13)} seed ${seed} over ${h} h: answer 0 is worth ${r[0]} min, answer 1 ${r[1]} min`)
  }
  return out
}
const HOME0 = 25
const show = (x: number) => (x < 1e4 ? x.toFixed(0) : x.toExponential(1))
function one(h: string, st: string, seed: number, days: number): void {
  let next = 0, mem = 0, era = 1
  career(seed, HABITS[h], STYLES[st], days * DAYS, P => {
    const g = P.g, s = g.s
    if (g.era !== era) { era = g.era; console.log(`   ERA ${era} at ${(s.t / DAYS).toFixed(2)}d, x${S.legacyMult(g).toFixed(1)}`) }
    if (g.mem.length > mem) { mem = g.mem.length; console.log(`   ${S.MOGULS[g.mem[mem - 1].mogul].name} fell at ${(s.t / DAYS).toFixed(2)}d`) }
    if (s.t < next) return
    next = s.t < 600 ? s.t + 60 : s.t < 7200 ? s.t + 900 : s.t < DAYS ? s.t + 7200 : s.t + 21600
    const inc = (i: number) => ((S as any).dayIncome ? (S as any).dayIncome(g, i) : E.income(s, i))
    const c = [new Array(9).fill(0), new Array(9).fill(0)]; let tr = [0, 0]
    for (let p = 0; p < N; p++) if (s.own[p] >= 0) { if (s.ty[p] >= 0) c[s.own[p]][s.ty[p]]++; if (s.trb[p] >= 20) tr[s.own[p]]++ }
    console.log(`${s.t < 7200 ? (s.t + 's').padEnd(6) : ((s.t / DAYS).toFixed(2) + 'd').padEnd(6)} inc ${show(inc(0)).padStart(7)} his ${show(inc(1)).padStart(7)} earned ${show(s.earn[0]).padStart(7)} cash ${show(s.cash[0]).padStart(7)} plots ${s.cnt.join('/')} dist ${E.districts(s).join('/')} mine ${c[0].join(' ')} | his ${c[1].join(' ')} | fires ${s.fires.join('/')} strikes ${tr.join('/')} took ${s.takes.join('/')} waste ${(100 * s.waste[0] / (s.waste[0] + s.earn[0] || 1)).toFixed(0)}% ${g.phase === 1 ? S.MOGULS[g.mogul].id : '-'} grip ${(g.grip || 0).toFixed(2)} ${s.phase ? 'night' : ''}`)
  })
}
async function main(): Promise<void> {
  const [cmd = 'habits', ...a] = process.argv.slice(2), t0 = performance.now()
  if (cmd === 'habits') {
    const days = +a[0] || 20, seeds = +a[1] || 5, only = a[2]
    console.log(HEAD)
    for (const h of Object.values(HABITS)) { if (only && only !== h.id) continue; const rs = []; for (let i = 1; i <= seeds; i++) { const r = run(i, h, STYLES.mixed, days, true); rs.push(r); console.log(row(h.id, r)) } console.log(median(h.id, rs)) }
  } else if (cmd === 'styles') {
    const h = HABITS[a[0] || 'evening'], days = +a[1] || 20, seeds = +a[2] || 3, only = a[3]
    console.log(HEAD)
    for (const st of Object.values(STYLES)) { if (only && !only.split(',').includes(st.id)) continue; const rs = []; for (let i = 1; i <= seeds; i++) { const r = run(i, h, st, days, true); rs.push(r); console.log(row(st.id, r)) } console.log(median(st.id, rs)) }
  } else if (cmd === 'first') {
    const seeds = +a[0] || 5
    for (let i = 1; i <= seeds; i++) { const f = first(i); console.log(`seed ${i}: ${f.buys} things done in 30 s; longest wait 0-3 min ${f.gaps[0]} s, to 10 min ${f.gaps[1]} s, first hour ${f.gaps[2]} s; nothing worth buying in reach for at most ${f.idle.join("/")} s; longest without news ${f.drought} s`); console.log('   ' + f.news.map(n => `${Math.floor(n.t / 60)}:${String(Math.floor(n.t % 60)).padStart(2, '0')} ${n.what}`).join(', ')) }
  } else if (cmd === 'layout') {
    const seeds = +a[0] || 5, all: Layout[] = []
    for (let i = 1; i <= seeds; i++) all.push(...layout(i))
    for (const n of [...new Set(all.map(x => x.name))]) { const r = all.filter(x => x.name === n), av = (f: (x: Layout) => number) => (100 * r.reduce((q, x) => q + f(x), 0) / r.length).toFixed(0); console.log(`${n.padEnd(28)} same best twelve plots ${av(x => x.overlap)}%, best kind of shop changes on ${av(x => x.moved)}% of plots, old layout is ${av(x => x.loss)}% worse`) }
  } else if (cmd === 'events') { for (let i = 1; i <= (+a[0] || 3); i++) console.log(events(i).join('\n'))
  } else if (cmd === 'one') one(a[0] || 'evening', a[1] || 'mixed', +a[2] || 1, +a[3] || 14)
  console.log(`(${((performance.now() - t0) / 1000).toFixed(1)} s)`)
}
if (process.argv[1] && process.argv[1].endsWith('pace.ts')) await main()
