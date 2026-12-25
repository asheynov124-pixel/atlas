// Simulated players: used to prove the pacing, and to make test cities.
import * as E from './engine.ts'
import * as S from './solo.ts'
import { N } from './map.ts'
export interface Habit { every: number; vec?: number[]; routes?: boolean; cards?: E.Card[]; hours?: (t: number) => boolean; turn?: boolean; rails?: boolean }
/** One visit: tap everything, answer, build and upgrade while anything is worth it, redraw routes. */
export function visit(g: S.Game, h: Habit, on?: (kind: number, p: number, k: number) => void): void {
  const s = g.s, act = E.decodeAction(h.vec || [])
  for (let p = 0; p < N; p++) if (s.own[p] === 0) S.tap(g, p)
  for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.trb[p] >= 10 && E.calmCost(s, p) < s.cash[0] * 0.2) S.calm(g, p)
  if (g.event && g.event.choice < 0 && !g.event.done) S.answer(g, 0)
  if (h.turn !== false && S.canTurn(g)) { let b = -1; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] >= 0 && s.ty[p] !== 6 && (b < 0 || s.rate[p] > s.rate[b])) b = p; S.turnEra(g, b, 0); if (on) on(9, b, g.era) ; return }
  s.act[0] = act
  for (let i = 0; i < 40; i++) { const m = E.chooseHand(s, 0); if (!m) break; E.applyHand(s, 0, m); if (s.dirty) E.full(s); if (on) on(m.k < 0 ? 1 : 0, m.p, m.k) }
  s.act[0] = null
  if (!s.bid[0] && s.t - s.lastTake[0] >= s.cool) { let b = -1; for (let p = 0; p < N; p++) if (s.own[p] === 1 && E.takeable(s, 0, p) && E.takePrice(s, p) < s.cash[0] && (b < 0 || s.rate[p] > s.rate[b])) b = p; if (b >= 0) S.bid(g, b) }
  if (h.routes !== false) { const R = E.planRoutes(s, 0); for (let i = 0; i < Math.min(R.length, S.runners(g)); i++) { const cur = s.run[0][i]; if (!cur || cur.stops.join() !== R[i].join()) S.setRunner(g, i, R[i], h.cards || S.DEFAULT_CARDS) } }
}
export function autoplay(seed: number, seconds: number, every: number, h: Partial<Habit> = {}): S.Game {
  const g = S.createGame(seed)
  while (g.s.t < seconds) { if (!h.hours || h.hours(g.s.t)) visit(g, { every, ...h }); S.advance(g, g.s.t + (h.hours && !h.hours(g.s.t) ? 60 : every)) }
  return g
}
