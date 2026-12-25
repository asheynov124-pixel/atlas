// The door between the interface and the writer. Whatever voices.ts offers is used; plain sentences stand in for the rest.
import * as Voices from '../voices.ts'
import { DISTRICTS } from '../../core/map.ts'
import * as S from '../../core/solo.ts'
import type { Game } from '../types.ts'
import type { App } from '../app-api.ts'
import { TITLE, A as ANY } from './reasons.ts'
import { cap } from './format.ts'
const V = Voices as any
const tryIt = <T>(f: () => T | undefined | null | ''): T | null => { try { return f() || null } catch { return null } }
export const district = (d: number): string => DISTRICTS[d] || 'the river'
export function placeName(g: Game, p: number): string {
  const x = V.placeName && tryIt<string>(() => V.placeName(g, p))
  return x || district(g.s.map.dis[p]) + ' ' + (g.s.ty[p] < 0 ? 'lot' : TITLE[g.s.ty[p]])
}
const SHORT = ['Pia', 'Kladd', 'The Vales', 'Marchetti', 'Orlov', 'Sable', 'Quill', 'The Stranger']
export const ID = ['pia', 'bruno', 'vale', 'odile', 'cass', 'sable', 'ida', 'champion']
export function rivalName(g: Game, app: App): string { if (app.mode === 'finale' && g.mogul >= 7) return app.rivals[0]?.name || 'The Stranger'; return S.MOGULS[g.mogul]?.name || 'The Stranger' }
export function rivalShort(g: Game, app: App): string { if (g.mogul >= 7) { const n = rivalName(g, app); return n.length < 12 ? n : n.split(' ').pop()! } return SHORT[g.mogul] || 'The rival' }
export const shortOf = (m: number): string => SHORT[m] || 'The rival'
export const nameOf = (m: number): string => S.MOGULS[m]?.name || 'The Stranger'
export interface Cast { name: string; role: string; about: string; home: string; beat: string; line: string }
export function cast(m: number): Cast {
  const c = V.CAST && (Array.isArray(V.CAST) ? V.CAST.find((x: any) => x.id === ID[m]) || V.CAST[m] : V.CAST[ID[m]]) || {}
  const R = ['Cafés, and everybody\u2019s grandmother', 'Workshops', 'Theatres, two of everything', 'Landlady', 'Buys what you leave alone', 'Never raises his voice', 'Keeps the records', 'Learned the city overnight']
  const T = ['Keeps cafés on every corner and never lets trouble settle.', 'Workshops and markets. Lets trouble smoulder until something burns.', 'Theatres first, cafés around them, one street at a time.', 'Homes and hotels. Saves, waits, and keeps every doorstep swept.', 'Builds right beside you and buys whatever you neglect.', 'Hoards until the towers go up, all at once.', 'Has read everything you built, and builds the same.', 'Nobody taught it anything. It watched.']
  const B = ['Workshops lift your cafés too. Take her corners by building beside them.', 'His streets catch fire. When they do, his places are for sale.', 'They sit close together. Hold the streets around them and they cannot grow.', 'She is slow. Grow faster than she saves.', 'Leave nothing unvisited. A till nobody empties is an invitation.', 'He keeps his money too long. Lead in five districts before he spends it.', 'She copies what you lean on. Lean on something else.', '']
  return { name: c.name || nameOf(m), role: c.role || c.title || c.epithet || R[m] || '', about: c.about || c.bio || T[m] || '', home: c.home || '', beat: c.beat || c.how || B[m] || '', line: c.line || '' }
}
export interface Spoken { who: string; name: string; text: string }
/** A line for something in g.say. */
export function sayLine(g: Game, say: { who: number; key: string; a: number; b: number; t?: number }, app: App): Spoken | null {
  const f = V.lineFor || V.speak || V.line || V.sayText
  const x: any = f && tryIt(() => f(g, say))
  const letter = ['lamp', 'square', 'tunnel', 'letter', 'era'].includes(say.key)
  const who = letter ? 'city' : ID[say.who] || 'champion', name = letter ? 'The city' : say.who === g.mogul ? rivalName(g, app) : nameOf(say.who)
  if (x && typeof x === 'string') return { who, name, text: x }
  if (x && x.text) return { who: x.who || x.portrait || who, name: x.name || name, text: x.text }
  const T: Record<string, string> = { arrive: 'So this is the half that is still for sale.', 'arrive-memory': 'I heard how you did it last time. I brought a different plan.', 'you-gain': 'Enjoy the view from there. It changes.', 'he-gains': 'That was yours, was it not?', 'he-took': 'Nobody was home, so I bought it.', 'you-took': 'You paid too much. I would know.', 'he-bids': 'I have made an offer on something you forgot.', 'his-fire': 'It is only a small fire.', 'your-fire': 'I can see your smoke from here.', toll: 'A tenth of everything. For the bridges.', defeat: 'Keep the lights on. Somebody should.', sold: 'It was a good offer. I took it.', letter: 'A letter, without a stamp.', lamp: 'A lamp has been lit that nobody paid for.', square: 'People have started meeting under the lamp.', tunnel: 'Your runners found a way under the river.', era: 'The city turns over in its sleep.' }
  return T[say.key] ? { who, name, text: T[say.key] } : null
}
export interface Card { title: string; from: string; text: string; yes: string; no: string; who: string }
/** The open question. yes = choice 1 (usually costs money), no = choice 0. */
export function eventCard(g: Game): Card {
  const e = g.event!, d = e.kind < 1 ? district(e.target) : ''
  const F: Card[] = [
    { title: 'A festival in ' + d, from: 'City Hall asks', text: 'Tomorrow the whole city comes to ' + d + '. Three times the people for a day, and trouble with them.', yes: 'Not in my streets', no: 'Let them come', who: 'city' },
    { title: 'The road is coming up', from: 'City Hall asks', text: 'For three days the street between two of your places will be closed. A gift to the works office would move the digging to the other side of the river.', yes: 'Send the gift', no: 'Let them dig', who: 'city' },
    { title: 'A walkout', from: 'Your people say', text: 'Tomorrow they put down their tools at ' + (e.target >= 0 ? placeName(g, e.target) : 'your place') + '. Better pay would settle it tonight.', yes: 'Pay them', no: 'Let them walk', who: 'city' },
    { title: 'An estate is for sale', from: 'A quiet offer', text: (e.target >= 0 ? placeName(g, e.target) : 'One of his places') + ' could be yours tonight, at three times what he put into it. No conditions.', yes: 'Buy it', no: 'Leave it', who: 'city' },
    { title: 'Somebody wants to change sides', from: 'A visitor', text: 'His bookkeeper will tell you every evening what he means to buy. Or hold your tongue, and he leaves you alone for thirty days.', yes: 'Take the truce', no: 'Hire the bookkeeper', who: ID[e.target] || 'city' },
    { title: 'An old rival needs an office', from: nameOf(e.target), text: 'With a desk in your building they would work for you, a twentieth more on everything. Turn them away and somebody else will not.', yes: 'Turn them away', no: 'Give them the desk', who: ID[e.target] || 'city' },
  ]
  const f = F[Math.min(e.kind, F.length - 1)] || F[0], c: any = V.eventCard && tryIt(() => V.eventCard(g, e))
  if (!c) return f
  const ch = c.choices || c.options || []
  const t = (x: any): string => (typeof x === 'string' ? x : x?.label || x?.text || '')
  return { title: c.title || c.head || f.title, from: c.from || c.kicker || f.from, text: c.text || c.body || f.text, no: t(c.no) || t(ch[0]) || t(c.a) || f.no, yes: t(c.yes) || t(ch[1]) || t(c.b) || f.yes, who: c.who || f.who }
}
const HINTS: Record<string, string> = {
  collect: 'A gold lamp is a till worth emptying. Tap the place.', build: 'You have enough for a second place. Tap a street near your kiosk.', upgrade: 'Hold the price to keep raising. Every tenth floor is a leap.',
  sweep: 'Press the city, wait a breath, then slide over your places to empty every till on the way.', runners: 'You can pay somebody to walk round and empty the tills. Look under Runners.', 'runner-more': 'One more runner is looking for work.',
  trouble: 'There is trouble at one of your places. Calm it before it spreads.', takeover: 'A rival\u2019s place can be bought when it is troubled or forgotten, and more of its neighbours are yours.', keys: 'Press ? for the keys.', unlock: '',
}
export function hint(key: string): string {
  const h = V.HINTS
  if (h) { const x = Array.isArray(h) ? h.find((q: any) => q.id === key || q.key === key) : h[key]; const t = typeof x === 'string' ? x : x?.text; if (t) return t }
  return HINTS[key] || ''
}
export const unlockLine = (k: number): string => (V.unlockLine && tryIt<string>(() => V.unlockLine(k))) || cap(ANY[k]) + (k === 1 ? ' can be built now.' : ' can be built now.')
export const defeatLine = (m: number, how: number): string => (V.defeatLine && tryIt<string>(() => V.defeatLine(m, how))) || nameOf(m) + (how === 1 ? ' sold you the ground, one place at a time.' : how === 2 ? ' let it burn once too often.' : ' could not keep up.')
export const turnTitle = (g: Game): string => (S.ERAS[g.era] || 'The next era') + ' can begin'
export const ERA_TEXT = ['', 'One street, one till, one rival after another.', 'The city opens its ground. Rail lines join far places, and every company picks a charter.', 'Each address gets a second life after dark, with its own business and its own customers.', 'The crowd moves as one, a different district every two days. Be there before it.']
export const CHARTER_TEXT = ['No charter. The city as you know it.', 'Businesses of one kind help each other instead of competing. People walk only one street.', 'Half as many people again on every street, and twice the trouble.', 'Tills hold three times as much. Runners take twice as long.']
