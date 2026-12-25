// One door to the writer's lines (game/voices.ts).
import { MOGULS, type Game, type Report } from '../../../core/solo.ts'
export const rivalName = (m: number): string => (MOGULS[m] ? MOGULS[m].name : 'The Club')
export function returnLine(g: Game, r: Report): { who: number; text: string } | null { return g.phase === 1 ? { who: g.mogul, text: r.lost.length ? 'You left a door open. I am a polite woman, I closed it behind me.' : 'All those lamps, and nobody home. I nearly wrote to you.' } : null }
