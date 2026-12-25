// Simulated players: used to prove the pacing, and to make test cities. They only use what a person could do.
import * as E from './engine.ts'
import * as S from './solo.ts'
import { N, HOME } from './map.ts'
import { hash01 } from './math.ts'

/** How somebody plays: what they like to build and which parts of the game they use. */
export interface Style {
  id: string; name: string
  taste: number[]        // per type, 0 = never builds it
  press: number          // above 1 likes building against the rival's walls
  spread: number         // above 1 likes new places, below 1 likes tall ones
  most: number           // never owns more places than this
  routes: boolean; rails: boolean; hunt: number // hunt: share of cash a buy-out may cost
  cards: E.Card[]; charter: number[]
  greedy?: boolean       // buys whatever it can afford this second, never saves
}
const T = (o: Record<number, number>, rest = 1): number[] => Array.from({ length: 9 }, (_, k) => o[k] ?? rest)
export const CARDS: E.Card[] = [{ when: 3, do: 2, type: 0, keep: 0 }, { when: 1, do: 0, type: 0, keep: 1 }, { when: 2, do: 1, type: 4, keep: 2 }]
const mk = (id: string, name: string, o: Partial<Style> = {}): Style => ({ id, name, taste: T({}), press: 1, spread: 2, most: 120, routes: true, rails: true, hunt: 0.35, cards: CARDS, charter: [0, 2, 3, 0], ...o })
export const STYLES: Record<string, Style> = {
  mixed: mk('mixed', 'A bit of everything'),
  shops: mk('shops', 'Shops only', { taste: T({ 1: 0, 3: 0, 6: 0, 7: 0, 8: 0 }) }),
  homes: mk('homes', 'Homes and cafés', { taste: T({ 0: 1, 1: 1, 2: 1 }, 0) }),
  towers: mk('towers', 'Towers', { taste: T({ 8: 6 }, 0.6) }),
  sprawl: mk('sprawl', 'Everywhere at once', { spread: 6 }),
  tall: mk('tall', 'Few and tall', { spread: 0.4, most: 24 }),
  hunter: mk('hunter', 'Buys the rival out', { hunt: 0.95, press: 2.5 }),
  magpie: mk('magpie', 'Buys on sight, never saves', { greedy: true }),
  tapper: mk('tapper', 'Never draws a route', { routes: false, rails: false }),
}
/** When somebody plays. on(t) with t in seconds since the first launch. */
export interface Habit { id: string; name: string; on: (t: number) => boolean }
const win = (t: number, w: number[][]): boolean => { const h = (t / 3600) % 24; for (const [a, m] of w) if (h >= a && h < a + m / 60) return true; return false }
export const HABITS: Record<string, Habit> = {
  // starts 10:00; plays two hours; then five visits a day, asleep from 23:00
  eager: { id: 'eager', name: 'Eager', on: t => t < 7200 || win(t, [[0, 15], [3, 15], [7, 15], [10, 20], [12, 15]]) },
  commuter: { id: 'commuter', name: 'Commuter', on: t => win(t, [[0, 8], [4.5, 8], [10, 8]]) },
  evening: { id: 'evening', name: 'Evening', on: t => win(t, [[0, 30]]) },
  idler: { id: 'idler', name: 'Idler', on: t => win(t, [[0, 2], [12, 2]]) },
}
export interface Choice { kind: 'build' | 'grow' | 'change'; p: number; k: number; n: number; cost: number; gain: number; score: number }
/** Everything worth buying now or soon, best first. Judged the way a person does: what do I get, what does it cost, how long do I wait. */
export function choices(g: S.Game, st: Style, patience: number): Choice[] {
  const s = g.s, cash = s.cash[0], out: Choice[] = [], inc = Math.max(0.5, E.income(s, 0))
  const have = new Array(9).fill(0)
  for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] >= 0) have[s.ty[p]]++
  const push = (kind: Choice['kind'], p: number, k: number, n: number, cost: number, gain: number, like: number) => {
    const wait = Math.max(0, cost - cash) / inc
    if (gain <= 0 || wait > patience || like <= 0) return
    out.push({ kind, p, k, n, cost, gain, score: (gain / cost) * like / (1 + (2 * wait) / patience) })
  }
  const purse = Math.max(cash, inc * 60)
  for (let p = 0; p < N; p++) {
    const k0 = s.ty[p]
    if (s.own[p] === 0 && k0 >= 0) {
      if (k0 === 6 || !s.rate[p]) continue
      const L = s.lv[p], n = 10 - (L % 10), like = st.taste[k0] ? 1 : 0.7
      let c = 0; for (let i = 0; i < n; i++) c += E.COST[k0] * E.GP[L + i]
      push('grow', p, k0, n, c, s.rate[p] * (E.FL[L + n] / E.FL[L] - 1) * (E.NEED[k0] ? 0.85 : 1), like)
      push('grow', p, k0, 1, E.COST[k0] * E.GP[L], s.rate[p] * (E.FL[L + 1] / E.FL[L] - 1), like)
      if ((!s.unlocks || s.earn[0] >= ((S as any).RENOVATE_AT || 15e4)) && p !== s.landmark && !(g.heirloom === 1 && p === HOME[0]) && ((s.t / 10 | 0) + p) % 6 === 0) {
        const { out: o, ext } = E.estimate(s, 0, p), old = s.rate[p] + ext[k0] * (E.EMIT[k0] ? 1 + ((L / 10) | 0) : 1)
        for (let k = 0; k < 9; k++) {
          if (k === k0 || k === 6 || !st.taste[k] || !S.unlocked(g, k)) continue
          const l = E.levelFor(k, 0.7 * ((E as any).putIn ? (E as any).putIn(s, p) : s.inv[p])); if (l < 1) continue
          const t = (l / 10) | 0, v = (o[k] * E.FL[l]) / (E.NEED[k] ? 1 + t * 0.35 : 1) + ext[k] * (E.EMIT[k] ? 1 + t : 1)
          if (v * st.taste[k] > 1.5 * old) push('change', p, k, 0, Math.max(1, s.inv[p] * 0.3), v - old, st.taste[k])
        }
      }
      continue
    }
    if (S.canBuy(g, p) || (s.own[p] < 0 && s.cnt[0] >= st.most)) continue
    const land = s.own[p] < 0 && p !== (g as any).lot ? E.landCost(s, 0, p) : 0
    if (land > cash + inc * patience) continue
    const { out: o, ext } = E.estimate(s, 0, p)
    let by = 1; if (st.press !== 1) for (let n = s.map.adjI[p]; n < s.map.adjI[p + 1]; n++) if (s.own[s.map.adj[n]] === 1) by = st.press
    for (let k = 0; k < 9; k++) {
      if (!st.taste[k] || !S.unlocked(g, k)) continue
      const base = land + E.COST[k]
      if (k === 6) { push('build', p, k, 1, base, o[6] * (st.routes ? 1 : 3), st.taste[k]); continue }
      // a place is judged at the size it will soon have, so a cheap type does not win only because it is cheap
      const L = Math.max(1, E.levelFor(k, Math.max(E.COST[k], purse * 0.5))), t = (L / 10) | 0
      const v = (o[k] * E.FL[L]) / (E.NEED[k] ? 1 + t * 0.35 : 1) + ext[k] * (E.EMIT[k] ? 1 + t : 1)
      const fresh = have[k] ? 1 : 2.5 // everybody wants to try the new thing
      if (L > 1 && base > purse * 0.05) push('build', p, k, 1, base, o[k] + ext[k], st.taste[k] * st.spread * by * fresh)
      push('build', p, k, L, base + (L > 1 ? E.invested(k, L) - E.COST[k] : 0), v, st.taste[k] * st.spread * by * fresh)
    }
  }
  return out.sort((a, b) => b.score - a.score || a.p - b.p || a.k - b.k)
}
/** What a choice really brings to me, using the same preview the player sees. */
function truth(g: S.Game, c: Choice): number { let x = 0; for (const [, d, o] of S.preview(g, c.p, c.k)) if (o === 0) x += d; return x }
export type Seen = (what: string, p: number, k: number) => void
export interface Player { g: S.Game; st: Style; want: Choice | null; since: number; redraw: number; lines: number; era: number }
export const player = (g: S.Game, st: Style): Player => ({ g, st, want: null, since: -1, redraw: -1, lines: 0, era: g.era })

function drawRoutes(P: Player, see?: Seen): void {
  const { g, st } = P, s = g.s, n = S.runners(g)
  if (!st.routes || !n) return
  const R = E.planRoutes(s, 0)
  const cards = st.cards.map(c => (c.do === 1 ? { ...c, type: bestType(g, st) } : c))
  for (let i = 0; i < Math.min(R.length, n); i++) {
    const cur = s.run[0][i]
    if (cur && cur.stops.slice().sort().join() === R[i].slice().sort().join()) continue
    if (!cur && see) see('route', R[i][0], i)
    S.setRunner(g, i, R[i], cards)
  }
}
function bestType(g: S.Game, st: Style): number { let b = 0, v = 0; for (let k = 0; k < 9; k++) if (k !== 6 && st.taste[k] && S.unlocked(g, k) && E.TILT[k] * st.taste[k] >= v && E.COST[k] * 40 < Math.max(g.s.cash[0], 600)) { v = E.TILT[k] * st.taste[k]; b = k } return b }
/** Three lines, each joining good places in different parts of town. Tries a few and keeps the best. */
function drawRails(P: Player, see?: Seen): void {
  const { g } = P, s = g.s
  if (g.era < 2 || P.lines >= S.RAILS) return
  const mine: number[] = []; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] >= 0) mine.push(p)
  if (mine.length < 8) return
  mine.sort((a, b) => s.rate[b] - s.rate[a])
  let best: number[] = [], bv = 0
  const old = s.mapX, map = s.map
  for (let i = 0; i < 8; i++) {
    const st: number[] = []
    for (let j = 0; j < 4; j++) { const p = mine[Math.floor(hash01(s.seed, i * 8 + j + P.lines * 100, 77) * Math.min(mine.length, 24))]; if (!st.includes(p) && st.every(q => map.dist[p * N + q] > 2)) st.push(p) }
    if (st.length < 2) continue
    const v = (S as any).previewRail ? (S as any).previewRail(g, P.lines, st) : i === 0 ? 1 : 0
    if (v > bv) { bv = v; best = st }
  }
  s.mapX = old
  if (best.length > 1 && !S.drawRail(g, P.lines, best)) { if (see) see('rail', best[0], P.lines) }
  P.lines++
}
function buy(P: Player, c: Choice, see?: Seen): boolean {
  const { g } = P
  let e: string | null
  if (c.kind === 'grow') e = S.upgrade(g, c.p, c.n)
  else if (c.kind === 'change') e = S.renovate(g, c.p, c.k)
  else { e = S.build(g, c.p, c.k); if (!e && c.k !== 6 && c.n > 1) { const x = S.levelsFor(g, c.p, 0); if (x.n) S.upgrade(g, c.p, Math.min(x.n, c.n - 1)) } }
  if (!e && see) see(c.kind, c.p, c.k)
  return !e
}
/** One look at the city: `hands` purchases at most. Returns how many purchases were made. */
export function look(P: Player, hands: number, see?: Seen): number {
  const { g, st } = P, s = g.s
  if (P.era !== g.era) { P.era = g.era; P.lines = 0; P.want = null }
  if (g.event && g.event.choice < 0 && !g.event.done) {
    const k = g.event.kind, pay = S.eventPrice(g)
    // pays to stop a walkout or to buy an estate when it is cheap; hosts festivals; hires the defector
    const c = (k === 1 || k === 2 || k === 3) && pay < s.cash[0] * 0.3 ? 1 : k > 5 && pay < s.cash[0] * 0.3 ? 1 : 0
    if (see) see('answer', g.event.target, k)
    S.answer(g, c)
  }
  if (S.canTurn(g)) {
    let b = -1; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] >= 0 && s.ty[p] !== 6 && (b < 0 || s.rate[p] > s.rate[b])) b = p
    if (b >= 0 && !S.turnEra(g, b, st.charter[g.era])) { if (see) see('era', b, g.era); P.era = g.era; P.lines = 0; P.want = null }
  }
  // the fullest tills first, a handful per look
  const t: number[] = []
  for (let p = 0; p < N; p++) if (s.own[p] === 0 && E.peekTill(s, p, s.t) > s.cash[0] * 0.02) t.push(p)
  t.sort((a, b) => E.peekTill(s, b, s.t) - E.peekTill(s, a, s.t))
  if (g.guest >= 0) { if (see) see('guest', g.guest, 0); S.tap(g, g.guest) }
  for (const p of t.slice(0, 6)) S.tap(g, p)
  for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.trb[p] >= 10 && E.calmCost(s, p) < s.cash[0] * 0.2) { S.calm(g, p); break }
  const B = S as any
  if (st.hunt && g.sale >= 0 && B.salePrice(g) < s.cash[0] * Math.max(0.5, st.hunt)) { const p = g.sale; if (!B.buySale(g) && see) see('sale', p, s.ty[p]) }
  if (st.hunt && !s.bid[0] && s.t - s.lastTake[0] >= s.cool) { let b = -1; for (let p = 0; p < N; p++) if (s.own[p] === 1 && E.takeable(s, 0, p) && E.takePrice(s, p) < s.cash[0] * st.hunt && (b < 0 || s.rate[p] > s.rate[b])) b = p; if (b >= 0 && !S.bid(g, b) && see) see('bid', b, s.ty[b]) }
  const patience = s.t < 60 ? 12 : s.t < 180 ? 16 : s.t < 600 ? 35 : s.t < 3600 ? 90 : 300
  let made = 0
  if (st.greedy) {
    s.act[0] = E.decodeAction([])
    for (; made < hands * 3; made++) { const m = E.chooseHand(s, 0); if (!m) break; E.applyHand(s, 0, m); if (s.dirty) E.full(s); if (see) see(m.k < 0 ? 'grow' : 'build', m.p, m.k) }
    s.act[0] = null
  } else for (let i = 0; i < hands; i++) {
    let cs = choices(g, st, patience)
    if (!cs.length) break
    // look closer at the best few before spending: this is what the preview is for
    const top = cs.slice(0, 4).map(c => (c.kind === 'build' && c.k !== 6 ? { ...c, score: c.score * Math.min(1.5, Math.max(0.05, truth(g, c) / Math.max(1e-9, c.gain) * E.FL[c.n])) } : c)).sort((a, b) => b.score - a.score)
    const c = top[0]
    if (c.cost > s.cash[0]) {
      if (P.since < 0) P.since = s.t
      P.want = c
      // tired of saving: take the best thing within reach
      const now = s.t - P.since >= patience ? cs.find(x => x.cost <= s.cash[0]) : undefined
      if (now) { P.since = -1; if (!buy(P, now, see)) break; made++; continue }
      // while saving, small change still goes to small things
      const small = cs.find(x => x.cost < s.cash[0] * 0.15 && x.score > 0.4 * c.score)
      if (!small || !buy(P, small, see)) break
      made++; continue
    }
    P.want = null; P.since = -1
    if (!buy(P, c, see)) break
    made++
  }
  if (P.redraw !== s.cnt[0] + g.era * 1000 + S.runners(g) * 1e5) { P.redraw = s.cnt[0] + g.era * 1000 + S.runners(g) * 1e5; drawRoutes(P, see) }
  if (st.rails) drawRails(P, see)
  return made
}
/** Seconds between looks: quick at first, relaxed later. */
export const tickOf = (t: number): number => (t < 600 ? 2 : t < 7200 ? 5 : 10)
/** Play a whole career. `each` is called after every look or idle stretch. */
export function career(seed: number, habit: Habit, st: Style, seconds: number, each?: (P: Player, online: boolean) => boolean | void, see?: Seen): S.Game {
  const g = S.createGame(seed), P = player(g, st)
  while (g.s.t < seconds) {
    const on = habit.on(g.s.t)
    if (on) { look(P, g.s.t < 600 ? 1 : 4, see); S.advance(g, g.s.t + tickOf(g.s.t)) } else { P.redraw = -1; S.advance(g, g.s.t + 60) }
    if (each && each(P, on)) break
  }
  return g
}
/** A test city: always present, looking every `every` seconds. */
export function autoplay(seed: number, seconds: number, every: number, st: Partial<Style> = {}): S.Game {
  const g = S.createGame(seed), P = player(g, { ...STYLES.mixed, ...st })
  while (g.s.t < seconds) { look(P, every < 5 ? 1 : 4); S.advance(g, g.s.t + every) }
  return g
}
