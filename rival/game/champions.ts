// Who sits across the table. League bots are taken in at build time from rival/champions (virtual module 'league', see build.mjs);
// until they arrive, a small evolved schedule from fallback-champion.json plays the last duel.
import { brains } from '../core/solo.ts'
import { DUEL_DAYS } from '../core/duel.ts'
import type { Brain } from '../core/finale.ts'

/** A day schedule: one 16-vector per knot, blended by the day, leaning on how the money is split and how the map is split. */
export interface Schedule { days: number[]; knots: number[][]; behind: number[]; crowded: number[] }
export interface Rival { id: string; name: string; style: string; brain: Brain; wins: Record<string, number>; league: boolean }
export interface LeagueBot { id: string; name?: string; style?: string; act: (obs: ArrayLike<number>) => ArrayLike<number>; wins?: Record<string, number> }

const clamp = (x: number): number => (x > 1 ? 1 : x < -1 ? -1 : x === x ? x : 0)
/** Plain arithmetic only, so Safari and Node agree and a recorded duel replays exactly. */
export function scheduleBrain(c: Schedule): Brain {
  return obs => {
    const day = clamp(obs[160]) * DUEL_DAYS, lead = clamp((obs[183] - 0.5) * 4), room = clamp((obs[167] - obs[168]) * 4), v: number[] = []
    let k = 0
    while (k < c.days.length - 2 && day >= c.days[k + 1]) k++
    const f = Math.max(0, Math.min(1, (day - c.days[k]) / (c.days[k + 1] - c.days[k])))
    for (let i = 0; i < 16; i++) v.push(clamp(c.knots[k][i] + (c.knots[k + 1][i] - c.knots[k][i]) * f + lead * c.behind[i] + room * c.crowded[i]))
    return v
  }
}
/** League brains may be strangers to the long game: hand them clean numbers and accept only clean numbers. */
function careful(act: LeagueBot['act']): Brain {
  return obs => { const a = act(obs), v: number[] = []; for (let i = 0; i < 16; i++) v.push(clamp(+a[i])); return v }
}

export function gather(league: LeagueBot[], fallback: { id: string; name: string; style: string; wins: Record<string, number>; schedule: Schedule } | null): Rival[] {
  const out: Rival[] = []
  for (const b of league) {
    if (!b || !b.id || typeof b.act !== 'function') continue
    out.push({ id: b.id, name: b.name || b.id, style: b.style || '', brain: careful(b.act), wins: b.wins || {}, league: true })
  }
  if (fallback) out.push({ id: fallback.id, name: fallback.name, style: fallback.style, brain: scheduleBrain(fallback.schedule), wins: fallback.wins, league: false })
  for (const r of out) brains[r.id] = r.brain
  return out
}
