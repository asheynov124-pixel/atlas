// One door to the writer and the portraits: whose face, which words.
import * as V from '../../voices.ts'
import type { Game, Report } from '../../../core/solo.ts'
import { portrait as draw } from '../portraits.ts'
import { ID, nameOf, shortOf, sayLine } from '../words.ts'
import type { App } from '../../app-api.ts'
export { CLOSING, LETTERS, CHARTER_TEXT, ERA_TEXT, PAPER, duelLine, headline, nameIn, plotNickname, districtName } from '../../voices.ts'
/** Seat of the one who learned the city by itself. */
export const CHAMPION = V.CHAMPION
const seat = (m: number): number => (m < 0 || m > CHAMPION ? CHAMPION : m)
export const rivalName = (m: number): string => (m >= CHAMPION ? V.championName() : nameOf(m))
export const rivalShort = (m: number): string => (m >= CHAMPION ? V.championName() : shortOf(m))
export const epithet = (m: number): string => V.CAST[seat(m)].epithet
export const castOf = (m: number): V.Cast => V.CAST[seat(m)]
/** An SVG string: large for the moments. */
export const portrait = (m: number, size: string = 'large'): string => (draw as any)(ID[seat(m)], size)
export function say(app: App, key: string, who: number, a = -1, b = -1, t = app.game.s.t): string { const l = sayLine(app.game, { who, key, a, b, t }, app); return l ? l.text : '' }
/** What is said when you come home, and by whom. Nobody speaks when nobody is there. */
export function returnLine(g: Game, r: Report): { who: number; text: string } | null {
  try { const who = V.returnSpeaker(g, r), text = who >= 0 ? V.returnLine(g, r) : ''; return text ? { who, text } : null } catch { return null }
}
/** A rival's id in app.rivals ('pia', 'moss', …) to a face: moguls have their own, league players share the last one. */
export function seatOf(id: string): number { const i = ID.indexOf(id); return i < 0 ? CHAMPION : i }
