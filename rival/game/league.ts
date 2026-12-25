// The members of the Club, taken in from the league (rival/champions, which belongs to that team and is not edited here).
// Strongest first, by the league's own table; the stand-in's place was measured against all eight.
import data from '../champions/bots.json' with { type: 'json' }
import { makeBot } from '../champions/bots.ts'
import { makeMirror } from '../champions/mirror.ts'
import type { LeagueBot } from './champions.ts'

const bred = (data as any).bots.map((b: any): LeagueBot => { const bot = makeBot(b); return { id: b.key, name: b.name, style: b.style, sit: () => o => bot.act(o) } }).reverse() as LeagueBot[]
/** Mirror remembers what it has seen of you, so every duel, and every replay of one, needs a Mirror that has seen nothing yet. */
const boss: LeagueBot = { id: 'mirror', name: 'Mirror', style: makeMirror().style, sit: () => { const m = makeMirror(); return o => m.act(o) } }
export const league: LeagueBot[] = [boss, ...bred]
/** The stand-in loses to Magpie (2 of 24) and beats Grand Hotel (16 of 24). */
export const STAND_IN_AFTER = 'magpie'
