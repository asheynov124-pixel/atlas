// The last duel, played by hand against a bot: the frozen duel rules wrapped as a Game so every player command works.
import { createMatch, duelBeat, observe, setAction, DUEL_DAYS } from './duel.ts'
import { createGame, DEFAULT_CARDS, type Game } from './solo.ts'
import { BEAT, DAY } from './engine.ts'
export type Brain = (obs: Float64Array) => ArrayLike<number>
export function createFinale(seed: number, brain: Brain): Game {
  const g = createGame(seed)
  g.s = createMatch(seed); g.phase = 1; g.mogul = 7; g.flags.finale = 1
  for (const r of g.s.run[0]) r.cards = DEFAULT_CARDS.map(c => ({ ...c }))
  setAction(g.s, 1, brain(observe(g.s, 1)))
  return g
}
/** Let the duel run to a moment. The bot decides once a day, exactly as in the league. */
export function advanceFinale(g: Game, to: number, brain: Brain): void {
  const s = g.s
  to = Math.floor(to)
  while (!s.over && Math.floor(s.t / BEAT) * BEAT + BEAT <= to) { duelBeat(s); if (!s.over && s.t % DAY === 0) setAction(s, 1, brain(observe(s, 1))) }
  if (!s.over && to > s.t) s.t = to
}
export { DUEL_DAYS }
