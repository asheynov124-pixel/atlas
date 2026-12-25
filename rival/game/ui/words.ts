// The door between the interface and the writer: names, lines and questions come from voices.ts.
import * as V from '../voices.ts'
import { DISTRICTS } from '../../core/map.ts'
import * as S from '../../core/solo.ts'
import type { Game } from '../types.ts'
import type { App } from '../app-api.ts'
import { TITLE } from './reasons.ts'
export const district = (d: number): string => DISTRICTS[d] || 'the river'
/** Inside a sentence: 'the Harbour', 'Old Town'. */
export const inDistrict = (d: number): string => V.districtName(d) || 'the river'
export const placeName = (g: Game, p: number): string => V.placeName(g, p) || district(g.s.map.dis[p]) + ' ' + (TITLE[g.s.ty[p]] || 'lot')
const SHORT = ['Pia', 'Kladd', 'The Vales', 'Marchetti', 'Orlov', 'Sable', 'Quill']
export const ID = ['pia', 'bruno', 'vale', 'odile', 'cass', 'sable', 'ida', 'champion']
export const nameOf = (m: number): string => V.CAST[m]?.name || V.CAST[V.CHAMPION].name
export const shortOf = (m: number): string => SHORT[m] || V.championName()
export const rivalName = (g: Game, _app: App): string => (g.flags.finale ? V.championName() : nameOf(g.mogul))
export const rivalShort = (g: Game, app: App): string => { if (!g.flags.finale) return shortOf(g.mogul); const n = rivalName(g, app); return n.length < 13 ? n : n.split(' ').pop()! }
export const they = (m: number): { sub: string; obj: string; pos: string; plural: boolean } => (V.CAST[m] || V.CAST[V.CHAMPION]).they
/** is(m, 'has') -> 'she has' / 'they have' */
export const does = (m: number, one: string, many: string): string => they(m).sub + ' ' + (they(m).plural ? many : one)
export const cast = (m: number): (typeof V.CAST)[number] => V.CAST[m] || V.CAST[V.CHAMPION]
export interface Spoken { who: string; name: string; text: string }
/** A line for something in g.say. */
export function sayLine(g: Game, say: { t?: number; who: number; key: string; a: number; b: number }, app: App): Spoken | null {
  const text = V.speak(g, { t: g.s.t, ...say })
  if (!text) return null
  const m = V.CAST[say.who]
  return m ? { who: ID[say.who], name: say.who === V.CHAMPION ? rivalName(g, app) : m.name, text } : { who: 'city', name: '', text }
}
export interface Card { title: string; from: string; text: string; no: string; yes: string; who: string }
/** The open question. no answers 0, yes answers 1; a price is already in the words. */
export function eventCard(g: Game): Card { const c = V.eventCard(g); return c ? { title: c.title, from: c.from, text: c.body, no: c.accept, yes: c.alt, who: c.who } : { title: '', from: '', text: '', no: '', yes: '', who: 'city' } }
export const hint = (key: string): string => V.HINTS[key] || (key === 'build' ? V.HINTS.build : '')
export const unlockLine = (k: number): string => V.unlockLine(k)
export const defeatLine = (m: number, how: number): string => V.defeatLine(m, how)
export const turnTitle = (g: Game): string => (S.ERAS[g.era] || 'The next age') + ' can begin'
export const eraText = (e: number): (typeof V.ERA_TEXT)[number] => V.ERA_TEXT[Math.max(0, Math.min(3, e - 1))]
export const CHARTER_TEXT = V.CHARTER_TEXT
export const refusal = (g: Game, e: string): string => V.refusal(g, e)
export const wants = (k: number): string => V.TYPE_TEXT[k].wants
export const flavour = (k: number): string => V.TYPE_TEXT[k].line
export const milestone = (tier: number): string => V.milestone(tier)
