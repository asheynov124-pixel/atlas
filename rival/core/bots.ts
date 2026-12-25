import { observe } from './duel.ts'
import type { State } from './engine.ts'
export type Bot = (s: State, side: number) => ArrayLike<number>
const V = (o: Record<number, number>): number[] => { const v = new Array(16).fill(0); for (const k in o) v[+k] = o[k]; return v }
/** Balanced: lets the city decide what to build. */
export const steady: Bot = () => V({})
/** Hoards cash and only builds kiosks. */
export const miser: Bot = () => V({ 0: 1, 1: -1, 2: -1, 3: -1, 4: -1, 5: -1, 6: -1, 7: -1, 8: -1, 9: -0.6, 10: 1, 11: 1, 15: -1 })
/** Puts everything into theatres and lets them burn. */
export const showman: Bot = () => V({ 5: 1, 0: -1, 3: -1, 1: -0.5, 14: -1 })
/** Reads the city: spreads early, then grows upward, calms trouble, buys out neglect. */
export const reader: Bot = (s, side) => {
  const o = observe(s, side), day = o[160]
  return V({ 1: 0.2, 9: day < 0.35 ? 0.6 : -0.1, 10: -1, 11: day < 0.3 ? 0.1 : -0.6, 12: 0.3, 13: 0.3, 14: 1, 15: 0.6 })
}
export const random = (seed: number): Bot => { const v = new Array(16).fill(0).map((_, i) => { const x = Math.imul(seed * 31 + i * 7919 + 1, 2654435761) >>> 0; return (x / 4294967296) * 2 - 1 }); return () => v }
export const BOTS: Record<string, Bot> = { steady, miser, showman, reader }
