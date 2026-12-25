// One thing worth fixing, found by weighing what is really being lost. Reads the core; changes nothing until apply().
import * as S from '../../../core/solo.ts'
import * as E from '../../../core/engine.ts'
import { N } from '../../../core/map.ts'
import type { App } from '../../app-api.ts'
import { short, price, list, span, ordinal, word } from '../format.ts'
import { nameOf } from './names.ts'

export interface Advice { kind: 'idle' | 'loop' | 'calm' | 'depot' | 'spend'; line: string; button: string; plots: number[]; closed: boolean; gain: number; apply(app: App): string | null }
type Loops = number[][]
/** What escapes every second with these rounds, by plot. `roomy` pretends a depot stands there. */
function lost(g: S.Game, loops: Loops, roomy: Set<number> | null = null): { sum: number; at: Float64Array } {
  const s = g.s, at = new Float64Array(N), beats = loops.map(l => (l.length ? S.loopBeats(s, l) * E.BEAT : 0))
  let sum = 0
  for (let p = 0; p < N; p++) {
    if (s.own[p] !== 0 || s.rate[p] <= 0) continue
    const c = roomy && roomy.has(p) ? Math.max(s.cap[p], 360 * (s.charter === 3 ? 3 : 1)) : s.cap[p]
    let b = 1
    for (let i = 0; i < loops.length; i++) if (loops[i].includes(p)) b = Math.min(b, Math.max(0, 1 - c / beats[i]))
    at[p] = s.rate[p] * b; sum += at[p]
  }
  return { sum, at }
}
/** The round that saves most, given what the other runners already do. */
function round(g: S.Game, others: Loops): number[] {
  const s = g.s, own: number[] = []
  for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.rate[p] > 0) own.push(p)
  if (!own.length) return []
  const a = lost(g, others).at
  own.sort((x, y) => a[y] - a[x])
  let r = [own[0]], best = lost(g, others.concat([r])).sum
  while (r.length < 10) {
    let nr: number[] | null = null
    for (const p of own.slice(0, 26)) {
      if (r.includes(p) || !(a[p] > 0)) continue
      for (let i = 1; i <= r.length; i++) { const t = r.slice(0, i).concat([p], r.slice(i)), v = lost(g, others.concat([t])).sum; if (v < best * 0.9995) { best = v; nr = t } }
    }
    if (!nr) break
    r = nr
  }
  return r
}
const some = (g: S.Game, a: number[]): string => list(a.slice().sort((x, y) => g.s.rate[y] - g.s.rate[x]).slice(0, 2).map(p => nameOf(g, p)))
export function advise(g: S.Game): Advice | null {
  const s = g.s, inc = E.income(s, 0), out: Advice[] = []
  if (!(inc > 0)) return null
  const loops: Loops = s.run[0].map(r => r.stops.filter(p => s.own[p] === 0)), n = S.runners(g), now = lost(g, loops)
  const cards = (i: number): E.Card[] => (s.run[0][i] && s.run[0][i].cards) || S.DEFAULT_CARDS
  let idle = -1
  for (let i = 0; i < n; i++) if (!loops[i] || !loops[i].length) { idle = i; break }
  if (idle >= 0) {
    const r = round(g, loops.filter((_, i) => i !== idle)), gain = now.sum - lost(g, loops.concat([r])).sum
    if (r.length) out.push({ kind: 'idle', gain, plots: r, closed: true, button: 'Send them out', line: `Your ${ordinal(idle + 1)} runner has no round. ${word(r.length)[0].toUpperCase() + word(r.length).slice(1)} stops, starting with ${some(g, r)}, would keep ${short(gain)} more a second.`, apply: a => a.do.setRunner(idle, r, cards(idle)) })
  } else if (n) {
    let bi = -1, bg = 0, br: number[] = []
    for (let i = 0; i < n; i++) { const o = loops.filter((_, j) => j !== i), r = round(g, o), x = now.sum - lost(g, o.concat([r])).sum; if (x > bg) { bg = x; bi = i; br = r } }
    if (bi >= 0) {
      const long = S.loopBeats(s, loops[bi]) * E.BEAT, i = bi, r = br, t = S.loopBeats(s, r) * E.BEAT
      out.push({ kind: 'loop', gain: bg, plots: r, closed: true, button: t < long ? 'Shorten it' : 'Redraw it', line: `Your ${ordinal(i + 1)} runner takes ${span(long)} to come round, and a till is full in ${span(s.cap[loops[i][0]] || 120)}. A ${t < long ? 'shorter' : 'better'} round, past ${some(g, r)}, keeps ${short(bg)} more a second.`, apply: a => a.do.setRunner(i, r, cards(i)) })
    }
  }
  { // shouting on the stairs
    let b = -1, bg = 0
    const STAGE = [1, 0.8, 0.5, 0]
    for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.trb[p] >= 10 && s.ty[p] >= 0 && s.ty[p] !== 6) {
      const k = STAGE[(s.trb[p] / 10) | 0], x = k > 0 ? s.rate[p] * (STAGE[Math.max(0, ((s.trb[p] / 10) | 0) - 1)] / k - 1) : 0
      if (x > bg && E.calmCost(s, p) <= s.cash[0]) { bg = x; b = p }
    }
    if (b >= 0) { const p = b; out.push({ kind: 'calm', gain: bg * 1.5, plots: [p], closed: false, button: 'Settle it', line: `There is shouting on the stairs at ${nameOf(g, p)}. ${price(E.calmCost(s, p))} settles it, and brings back ${short(bg)} a second before it turns into a fire.`, apply: a => a.do.calm(p) }) }
  }
  if (S.unlocked(g, 6) && n) {
    let b = -1, bg = 0
    const m = s.map
    for (let p = 0; p < N; p++) {
      if (S.canBuy(g, p) || s.own[p] >= 0 || S.buildCost(g, p, 6) > s.cash[0]) continue
      const roomy = new Set<number>(); for (let q = m.ballI[p]; q < m.ballI[p + 1]; q++) roomy.add(m.ball[q])
      const x = now.sum - lost(g, loops, roomy).sum
      if (x > bg) { bg = x; b = p }
    }
    if (b >= 0) { const p = b; out.push({ kind: 'depot', gain: bg, plots: [p], closed: false, button: 'Build it', line: `A depot on the empty plot by ${near(g, p)} costs ${price(S.buildCost(g, p, 6))}. The tills around it would hold three times as much, worth ${short(bg)} more a second.`, apply: a => a.do.build(p, 6) }) }
  }
  out.sort((a, b) => b.gain - a.gain)
  if (out.length && out[0].gain > inc * 0.02) return out[0]
  // nothing leaks: then money lying about is the waste
  const keep = s.act[0]
  s.act[0] = E.decodeAction([])
  const h = E.chooseHand(s, 0)
  s.act[0] = keep
  if (!h) return out[0] || null
  const p = h.p, k = h.k
  if (k < 0) { const t = 10 - (s.lv[p] % 10), x = S.levelsFor(g, p, t), y = x.n === t && x.cost <= s.cash[0] ? t : 1, c = S.levelsFor(g, p, y).cost, gain = s.rate[p] * (E.FL[s.lv[p] + y] / E.FL[s.lv[p]] - 1); return { kind: 'spend', gain, plots: [p], closed: false, button: 'Raise it', line: `Nothing much is leaking. ${nameOf(g, p)} would take ${y === 1 ? 'another level' : word(y) + ' more levels'} for ${price(c)}, and earn ${short(gain)} more a second.`, apply: a => a.do.upgrade(p, y) } }
  const gain = S.preview(g, p, k).filter(x => x[2] === 0).reduce((a, x) => a + x[1], 0)
  return { kind: 'spend', gain, plots: [p], closed: false, button: 'Build it', line: `Nothing much is leaking. There is room for ${['a kiosk', 'homes', 'a café', 'a workshop', 'a market', 'a theatre', 'a depot', 'a hotel', 'a tower'][k]} by ${near(g, p)}: ${price(h.c)}, for ${short(gain)} more a second.`, apply: a => a.do.build(p, k) }
}
function near(g: S.Game, p: number): string { const m = g.s.map; let b = -1; for (let q = m.ballI[p]; q < m.ballI[p + 1]; q++) { const j = m.ball[q]; if (j !== p && g.s.own[j] === 0 && (b < 0 || g.s.rate[j] > g.s.rate[b])) b = j } return b >= 0 ? nameOf(g, b) : nameOf(g, p) }
