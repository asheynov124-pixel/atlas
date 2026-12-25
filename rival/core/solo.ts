// The long game: one city that grows for weeks. Same economy as the duel, plus eras, rivals, events and secrets.
import { N, W, HOME, makeMap, BRIDGES } from './map.ts'
import { exp, hash01, ln } from './math.ts'
import * as E from './engine.ts'
import { type State, type Runner, type Card, DAY, BEAT, COST } from './engine.ts'
import { observe } from './duel.ts'
import { decodeAction } from './engine.ts'

export const SAVE_VERSION = 1
export const START_CASH = 40
export const UNLOCKS = [0, 60, 600, 6e3, 3e4, 2e5, 11e4, 15e5, 8e6]
/** Money taken in the first era before each runner asks for work; and before builders offer to renovate. Later eras start with all of them. */
export const RUNNERS_AT = [2000, 13e3, 65e3, 6e5, 5e6], RENOVATE_AT = 3e5
/** Seconds: if you have drawn no loop by then, or left every loop empty and gone for so long, your first runner makes up his own. */
export const ALONE = 7200
/** Seconds without a word from you after which a neighbour empties your tills, as long as no runner has ever walked for you. */
export const MINDED = 120
/** Money taken in an era before it can turn (the last one: before the finale). gateOf lowers it when an era drags on. */
export const GATES = [1e10, 4e13, 1.5e15, 6e16]
/** People move in with every era: each resident on the map counts for this many. */
export const FOLK = [0, 1, 3, 6, 10]
export const ERAS = ['The Street', 'The Dig', 'The Night', 'The Procession']
export const CHARTERS = ['None', 'Guild City', 'Carnival', 'Deep Tills']
export const FIRST_GUEST = 380, OLD_MAN = 255, FREE_LOT = 440, FIRST_QUESTION = 550, GUEST_PAYS = 60 // four times in seconds; seconds of income
export const FIRST_CONTACT = 300, TAKEOVERS = 1800
/** hand: how much his places earn next to yours. might: the size, next to yours, that the bank will lend him up to.
 *  stay: game days his lease runs; before that he cannot be driven out, after it the bank wants its money back. */
export interface Mogul { id: string; name: string; hand: number; need: number; stay: number; might: number; v: Record<number, number> }
export const MOGULS: Mogul[] = [
  { id: 'pia', name: 'Nonna Pia', hand: 0.6, need: 5, stay: 20, might: 0.5, v: { 2: 0.8, 14: 0.5, 15: -1 } },
  { id: 'bruno', name: 'Bruno Kladd', hand: 0.7, need: 5, stay: 60, might: 0.9, v: { 3: 0.8, 4: 0.5, 14: -1, 15: 0 } },
  { id: 'vale', name: 'The Vale Twins', hand: 0.8, need: 5, stay: 150, might: 1.25, v: { 5: 0.8, 2: 0.5, 12: 0.8 } },
  { id: 'odile', name: 'Odile Marchetti', hand: 0.9, need: 5, stay: 240, might: 1.4, v: { 1: 0.6, 7: 0.7, 10: 0.5, 14: 1 } },
  { id: 'cass', name: 'Cass Orlov', hand: 0.95, need: 5, stay: 360, might: 1.5, v: { 13: 1, 15: 1 } },
  { id: 'sable', name: 'Mr. Sable', hand: 1, need: 5, stay: 480, might: 1.6, v: { 11: 0.7, 8: 0.6, 10: 0.6, 14: 1 } },
  { id: 'ida', name: 'Ida Quill', hand: 1.05, need: 5, stay: 900, might: 1.7, v: { 14: 1 } },
]
export interface Memory { mogul: number; type: number; district: number; how: number; day: number } // how: 0 out-earned 1 takeover 2 neglect
export interface Say { t: number; who: number; key: string; a: number; b: number }
export interface Event { kind: number; target: number; other: number; day: number; until: number; choice: number; done: number } // kind 0 festival 1 roadworks 2 walkout 3 estate offer 4 defector 5 tenant 6 vault 7 flood
export interface Game {
  v: number; s: State; era: number; eraStart: number; life: number; lifeTime: number
  legacy: number[]; mogul: number; phase: number // 0 nobody yet, 1 rival here, 2 between rivals
  arrive: number; rivalSince: number; hold: number; hisHold: number; grudge: number; beaten: number; lead: number[]
  mem: Memory[]; say: Say[]; event: Event | null; nextEvent: number; dayEarn: number; toll: number
  lamp: number; crossings: number; tunnel: number; defector: number; tenant: number; letters: number
  takesAt: number; firesAt: number; champion: number; flags: Record<string, number>
  peak: number; cardUse: number[]
  floors: number[][] // income of both moguls as last seen by day [0] and by night [1]
  sale: number; saleUntil: number // his place now for sale (-1 none), and the day that ends
  seen: number; eye: number // when you last gave an order, and whether your people still feel your eye on them
  debt: number; grip: number // what the bank has lent this rival, and the share of his tills it now takes back
  guest: number; nextGuest: number // place where an important customer waits (-1 none); earliest time of the next
  lot: number // empty plot City Hall gives you for nothing (-1 none, -2 taken or gone): only the building costs money
  dog: number; walked: number[] // runner the stray follows (-1 none); when each of your routes was last redrawn
  vault: number; vaultWas: number // plot of the vault under the Dig (-1 none yet); 0 undecided 1 open to the public 2 emptied
  heirloom: number // your first kiosk: 0 nothing yet 1 somebody has noticed it 2 a landmark for visitors 3 you rebuilt it too soon
  flood: number // 0 not yet 1 warned 2 water in the streets 3 gone, gardens left behind 4 held back by sandbags
  bot: string // name of a league bot steering the current rival, '' for its own style
}
/** League bots register here; the city asks once a day. */
export const brains: Record<string, (obs: Float64Array) => ArrayLike<number>> = {}

export function createGame(seed: number): Game {
  const s = E.newState(seed, START_CASH)
  s.soft = true; s.mult[0] = EYE[1]; s.unlocks = UNLOCKS.slice(); s.takeoverFrom = TAKEOVERS
  E.place(s, 0, HOME[0], 0); E.full(s)
  s.log.length = 0
  return {
    v: SAVE_VERSION, s, era: 1, eraStart: 0, life: 0, lifeTime: 0, legacy: [], mogul: 0, phase: 0, arrive: FIRST_CONTACT, rivalSince: 0,
    hold: 0, hisHold: 0, grudge: 0, beaten: 0, lead: [0, 0], mem: [], say: [], event: null, nextEvent: 3, dayEarn: 0, toll: 0, lamp: -1, crossings: 0, tunnel: 0,
    defector: 0, tenant: 0, letters: 0, takesAt: 0, firesAt: 0, champion: 0, flags: {}, peak: 0, cardUse: [], bot: '',
    floors: [[0, 0], [0, 0]], seen: 0, eye: 1, sale: -1, saleUntil: 0, debt: 0, grip: 0, guest: -1, nextGuest: FIRST_GUEST, lot: -1, dog: -1, walked: [], vault: -1, vaultWas: 0, heirloom: 0, flood: 0,
  }
}
export const dayOf = (g: Game): number => Math.floor(g.s.t / DAY)
export const legacyMult = (g: Game): number => g.legacy.reduce((a, b) => a * b, 1)
function say(g: Game, key: string, a = -1, b = -1, who = g.mogul): void { g.say.push({ t: g.s.t, who, key, a, b }); if (g.say.length > 60) g.say.shift() }
/** A line that could come up all the time: at most once in so many game days, unless it is about something else (same) than last time. */
function sayNow(g: Game, key: string, a: number, days: number, same = -1): void {
  const at = 'at ' + key, was = 'was ' + key
  if (g.s.t - (g.flags[at] ?? -9e9) < days * DAY && (g.flags[was] ?? -1) === same) return
  g.flags[at] = g.s.t; g.flags[was] = same; say(g, key, a)
}
export const unlocked = (g: Game, k: number): boolean => !g.s.unlocks || g.s.earn[0] >= g.s.unlocks[k]

// ---------- the rival ----------
const COUNTER = [5, 3, 2, 5, 4, 1, 5, 1, 5]
function rivalVector(g: Game): number[] {
  const v = new Array(16).fill(0), mo = MOGULS[g.mogul]
  for (const k in mo.v) v[+k] = mo.v[k]
  if (mo.id === 'ida') { const inv = new Array(9).fill(0); let t = 0; for (let p = 0; p < N; p++) if (g.s.own[p] === 0 && g.s.ty[p] >= 0) { inv[g.s.ty[p]] += g.s.inv[p]; t += g.s.inv[p] } if (t) for (let k = 0; k < 9; k++) v[k] = Math.min(1, (inv[k] / t) * 2.5 - 0.2) }
  const m = g.mem[g.mem.length - 1]
  if (m) { const c = COUNTER[m.type]; v[c] = Math.min(1, v[c] + 0.4); if (m.how === 1) v[14] = 1; else if (m.how === 2) v[12] = Math.max(v[12], 0.5); else v[15] = Math.min(1, v[15] + 0.5) }
  return v
}
function rivalMult(g: Game): void { g.s.mult[0] = legacyMult(g) * (g.tenant === 1 ? 1.05 : 1) * (g.eye ? eyeOf(g) : 1); g.s.mult[1] = legacyMult(g) * (MOGULS[g.mogul].hand + 0.05 * g.grudge + (g.tenant === 2 ? 0.05 : 0)) * (1 - g.grip) }
/** Income over a whole day and night, for either mogul. */
export const dayIncome = (g: Game, side: number): number => (g.s.night ? (g.floors[0][side] + g.floors[1][side]) / 2 : E.income(g.s, side))
/** Days his lease runs. Every place you take from him shortens it, to no less than two fifths. */
export const leaseOf = (g: Game): number => Math.max(0.4 * MOGULS[g.mogul].stay, MOGULS[g.mogul].stay - HEART * (g.s.takes[0] - g.takesAt))
/** The owner's eye: everybody works harder while you are about, and for some hours after. Seconds left of it. */
export const eyeLeft = (g: Game): number => (g.eye ? Math.max(0, g.seen + EYE_FOR - g.s.t) : 0)
export const EYE = [0, 1.5, 1.6, 1.7, 1.8], EYE_FOR = 4 * 3600 // by era: your name weighs more every time
export const eyeOf = (g: Game): number => EYE[g.era]
/** Any word from the player. Every command calls it; the screen may call it when it opens. */
export function touch(g: Game): void {
  g.seen = g.s.t
  if (g.eye) return
  g.eye = 1; rivalMult(g); E.full(g.s)
  if (!g.flags.eyeSaid) { g.flags.eyeSaid = 1; say(g, 'eye', -1, -1, -1) }
}
export const leaseLeft = (g: Game): number => (g.phase === 1 ? Math.max(0, leaseOf(g) - (g.s.t - g.rivalSince) / DAY) : 0)
/** LOAN: what the bank lends in a day at most, in days of your own takings. HEART: days a takeover takes off his lease. BROKE: below this share of your income the bank closes him. */
export const LOAN = 3, HEART = 8, BROKE = 0.3
/** Every mogul lives on borrowed money. While his lease runs the bank lends until he is a match for you; after it, or when he is far too big, it helps itself to his tills. */
function bank(g: Game, earned: number): void {
  const s = g.s, stay = leaseOf(g), age = (s.t - g.rivalSince) / DAY, a = dayIncome(g, 0), r = a > 0 ? dayIncome(g, 1) / a : 0
  const over = age - stay, want = MOGULS[g.mogul].might * (over < 0 ? Math.min(1, 0.4 + (1.2 * age) / stay) : stay / (stay + over)), g0 = g.grip
  if (over < 0 && r < want) { const x = Math.max(0, earned) * LOAN * Math.min(1, (2 * (want - r)) / want); if (x > 0) { if (!g.debt) say(g, 'bank-lends'); s.cash[1] += x; g.debt += x } g.grip = Math.max(0, g.grip - 0.01) }
  else if (over >= 0 || r > 1.2 * want) g.grip = Math.min(0.9, g.grip + 0.005)
  if (g0 < 0.1 && g.grip >= 0.1) say(g, 'bank-calls')
  if (g.grip !== g0) { rivalMult(g); s.dirty = true }
  // short of money, he has to sell: one place at a time, for what he put in
  if (g.sale >= 0 && (s.own[g.sale] !== 1 || dayOf(g) >= g.saleUntil)) { g.sale = -1; g.saleUntil = dayOf(g) + 2 }
  if (g.sale < 0 && g.grip >= 0.1 && dayOf(g) >= g.saleUntil) {
    let b = -1
    for (let p = 0; p < N; p++) if (s.own[p] === 1 && s.map.dis[p] !== s.map.dis[HOME[1]] && E.inReach(s, 0, p) && (b < 0 || s.inv[p] > s.inv[b])) b = p
    if (b >= 0) { g.sale = b; g.saleUntil = dayOf(g) + 10; if (g.flags.saleSaid !== g.rivalSince) { g.flags.saleSaid = g.rivalSince; say(g, 'he-sells', b) } }
  }
}
export const salePrice = (g: Game): number => (g.sale >= 0 ? g.s.inv[g.sale] : 0)
/** Buy the place he has to sell. No waiting, no conditions. */
export function buySale(g: Game): string | null {
  const s = g.s, p = g.sale, c = salePrice(g)
  if (p < 0 || s.own[p] !== 1) return 'nothing is for sale'
  if (s.cash[0] < c) return 'not enough money'
  s.cash[0] -= c; s.cash[1] += c; change(g, p, c); s.takes[0]++; g.sale = -1; g.saleUntil = dayOf(g) + 2
  return done(g)
}
/** One of his places becomes yours. */
function change(g: Game, p: number, c: number): void {
  const s = g.s
  E.settle(s, p); s.own[p] = 0; s.cnt[0]++; s.cnt[1]--; s.till[p] = 0; s.vis[p] = s.t; s.version++; s.dirty = true
  E.note(s, 2, 0, p, s.ty[p], c); say(g, 'sold', p)
}
function rivalArrives(g: Game): void {
  const s = g.s
  g.phase = 1; g.rivalSince = s.t; g.debt = 0; g.grip = 0; g.sale = -1; g.saleUntil = 0; g.hold = 0; g.hisHold = 0; g.takesAt = s.takes[0]; g.firesAt = s.fires[1]
  rivalMult(g)
  if (!s.cnt[1]) {
    let p = HOME[1]
    if (s.own[p] === 0) for (let i = N - 1; i >= 0; i--) if (s.own[i] < 0) { p = i; break }
    E.place(s, 1, p, 0)
  }
  s.cash[1] = Math.max(s.cash[1], 300, E.income(s, 0) * 1200 * MOGULS[g.mogul].hand)
  s.act[1] = decodeAction(rivalVector(g)); s.cool = 6 * DAY
  E.full(s)
  s.run[1] = E.planRoutes(s, 1).map(stops => ({ stops, i: 0, next: s.t, cards: null }))
  const m = g.mem[g.mem.length - 1]
  say(g, m ? 'arrive-memory' : 'arrive', m ? m.type : -1, m ? m.district : -1)
}
function rivalFalls(g: Game): void {
  const s = g.s, inv = new Array(9).fill(0), dis = new Array(8).fill(0)
  for (let p = 0; p < N; p++) if (s.own[p] === 0) { if (s.ty[p] >= 0) inv[s.ty[p]] += s.inv[p]; dis[s.map.dis[p]] += s.rate[p] }
  const best = (a: number[]) => a.reduce((b, x, i) => (x > a[b] ? i : b), 0)
  const how = s.takes[0] - g.takesAt >= 3 ? 1 : s.fires[1] - g.firesAt >= 5 ? 2 : 0
  say(g, 'defeat', best(inv), best(dis))
  g.mem.push({ mogul: g.mogul, type: best(inv), district: best(dis), how, day: dayOf(g) })
  E.note(s, 7, 0, -1, g.mogul, how)
  g.beaten = Math.min(g.beaten + 1, g.era * 2); g.phase = 2; g.arrive = s.t + REST[g.era] * DAY; s.act[1] = null; s.run[1] = []; s.bid[1] = null; s.cool = DAY; g.sale = -1
  const last = g.era * 2 - 1
  if (g.mogul < Math.min(last, MOGULS.length - 1)) { g.mogul++; g.grudge = 0 } else { g.grudge++; g.arrive += 5 * REST[g.era] * DAY } // the last of an era comes back, but he takes his time
}
/** Quiet days between two rivals, by era. */
export const REST = [0, 5, 15, 30, 30]
/** Real days an era may take before the bar comes down, by two fifths every further day. Nobody is ever stuck. */
export const WAIT = [0, 1.5, 3.5, 5, 6]
export const gateOf = (g: Game): number => { const x = (g.s.t - g.eraStart) / 86400 - WAIT[g.era]; return GATES[g.era - 1] * (x > 0 ? exp(-0.5108256237659907 * x) : 1) }
/** Both of this era's moguls have fallen, or you have simply grown past the city. */
export function canTurn(g: Game): boolean {
  if (g.era > 3) return false
  const e = g.s.earn[0], gate = gateOf(g)
  return e >= gate && (g.beaten >= g.era * 2 || e >= 30 * gate)
}
export const legacyFor = (g: Game): number => { const x = ln(g.s.earn[0] / GATES[g.era - 1]) / ln(10); return 1 + 2 * (1 + Math.max(0, Math.min(2, x))) }
/** The finale opens in the last era once its mogul has fallen. */
export const canFinale = (g: Game): boolean => g.era === 4 && g.s.earn[0] >= gateOf(g) && (g.beaten >= 7 || g.s.earn[0] >= 30 * gateOf(g))

/** Turn the era. The city is rebuilt, never wiped: every address stays yours, floors come down to the foundations. */
export function turnEra(g: Game, landmark: number, charter: number): string | null {
  const s = g.s
  if (!canTurn(g)) return 'not yet'
  if (s.own[landmark] !== 0) return 'choose a place you own'
  // nothing half finished crosses into the new era
  if (g.event) { if (g.event.done) eventEnds(g); else if (g.event.kind === 6) decide(g, 1); else if (g.event.kind === 7) g.flood = 0; else if (g.event.kind === 4) g.defector = 0; else if (g.event.kind === 5) g.tenant = 0 }
  g.legacy.push(legacyFor(g)); g.era++; s.folk = FOLK[g.era]; g.eraStart = s.t
  const low = (k: number, L: number) => (k < 0 ? 0 : 1 + Math.min(9, (L / 10) | 0))
  for (let p = 0; p < N; p++) {
    if (s.own[p] < 0) continue
    E.settle(s, p); s.till[p] = 0; s.trb[p] = 0; s.vis[p] = s.t
    if (p !== landmark) s.lv[p] = low(s.ty[p], s.lv[p]); else s.lv[p] = Math.max(20, Math.min(40, s.lv[p]))
    s.lv2[p] = low(s.ty2[p], s.lv2[p])
    s.inv[p] = 25 + (s.ty[p] >= 0 ? E.invested(s.ty[p], s.lv[p]) : 0) + (s.ty2[p] >= 0 ? E.invested(s.ty2[p], s.lv2[p]) : 0)
  }
  s.landmark = landmark; s.unlocks = null; s.earn = [0, 0]; s.bid = [null, null]; s.charter = charter
  s.mapX = { ...s.mapX, reach: charter === 1 ? 1 : 2 }
  rebuildMap(g)
  if (g.era >= 3) { s.handEvery = 12; if (!s.night) { s.night = true; s.phase = 0; if (Math.floor(s.t / 120) & 1) E.swapFloor(s) } } // only once: a city that already has nights keeps its floors where they are
  if (g.era >= 4) s.crowd = crowdOn(g, dayOf(g))
  rivalMult(g)
  s.cash = [500 * s.mult[0], 500 * s.mult[1]]
  g.beaten = Math.max(g.beaten, (g.era - 1) * 2); g.mogul = Math.min(MOGULS.length - 1, (g.era - 1) * 2); g.grudge = 0
  g.phase = 2; g.arrive = s.t + 5 * DAY; s.act[1] = null; s.run[1] = []; s.cool = DAY; g.event = null; g.nextEvent = dayOf(g) + 20
  E.full(s); s.version++
  say(g, 'era', g.era)
  return null
}
/** People for good (or for a while) on one plot. */
function addSite(g: Game, ps: number[], n: number): void {
  const m = new Map<number, number>((g.s.mapX.sites || []).map(([p, d]) => [p, d]))
  for (const p of ps) { const x = (m.get(p) || 0) + n; if (x) m.set(p, x); else m.delete(p) }
  g.s.mapX = { ...g.s.mapX, sites: [...m].sort((a, b) => a[0] - b[0]) }; rebuildMap(g)
}
/** The two rows of plots along the water: under water in the flood, busy after dark. */
export const RIVERSIDE = Array.from({ length: 24 }, (_, i) => 48 + i)
/** EVENT_DAYS: a festival or a dug-up street lasts three hours. LICENCE: seconds of income City Hall pays if you let a festival go elsewhere. */
export const EVENT_DAYS = 45, LICENCE = 300
/** The flood: game days it lasts, and people each plot along the water keeps for good afterwards. */
export const FLOOD_DAYS = 45, SILT_PEOPLE = 1
const FLOOD_SINK = 1000
/** The vault: people it draws for good if opened, seconds of income if emptied. The old kiosk: people it draws if you kept it. */
export const VAULT_PEOPLE = 40, VAULT_CASH = 1200, KIOSK_PEOPLE = 40
/** Seconds after which a stray joins a runner whose loop has not changed. */
export const DOG_AFTER = 43200
function rebuildMap(g: Game): void { const s = g.s; s.map = makeMap(s.seed, s.mapX); s.dirty = true; s.version++ }
export function setCharter(g: Game, c: number): string | null {
  const s = g.s
  if (g.era < 2) return 'charters begin with the second era'
  if (c === s.charter) return null
  if (dayOf(g) - (g.flags.charterDay || -99) < 30) return 'a charter stands for thirty days'
  s.charter = c; g.flags.charterDay = dayOf(g); s.mapX = { ...s.mapX, reach: c === 1 ? 1 : 2 }; rebuildMap(g); E.full(s)
  return null
}
/** Which district hosts the procession on a given day (last era). */
export const crowdOn = (g: Game, day: number): number => { const k = Math.floor(day / CROWD_DAYS), b = (k >> 3) * 8, h = (i: number) => hash01(g.s.seed, b + i, 5); return [0, 1, 2, 3, 4, 5, 6, 7].sort((x, y) => h(x) - h(y))[k & 7] }
/** It stays this many days in one district, six hours, and visits all eight before it comes back. */
export const CROWD_DAYS = 90
/** Where it goes next, and in how many days. */
export const crowdNext = (g: Game): { district: number; days: number } => { const d = dayOf(g), k = Math.floor(d / CROWD_DAYS) + 1; return { district: crowdOn(g, k * CROWD_DAYS), days: k * CROWD_DAYS - d } }

// ---------- events ----------
export const eventPrice = (g: Game): number => { const e = g.event; if (!e) return 0; const inc = dayIncome(g, 0); return e.kind === 1 || e.kind === 7 ? inc * 300 : e.kind === 2 ? inc * 180 : e.kind === 3 ? 2 * g.s.inv[e.target] : 0 }
function announce(g: Game): void {
  const s = g.s, d = dayOf(g), h = hash01(s.seed, d, 11), h2 = hash01(s.seed, d, 12)
  let kind = g.flags.asked ? Math.floor(h * 4) : 0, // the first question is always a festival
    target = Math.floor(h2 * 8), other = -1
  if (kind === 1) { const e = s.map.edges.filter(([a, b]) => s.own[a] === 0 && s.own[b] === 0 && !(b - a === W && ((a / W) | 0) === 4) && b - a <= W); if (!e.length) kind = 0; else [target, other] = e.sort((x, y) => s.rate[y[0]] + s.rate[y[1]] - s.rate[x[0]] - s.rate[x[1]] || x[0] - y[0] || x[1] - y[1])[Math.floor(h2 * Math.min(6, e.length))] }
  if (kind === 2) { let b = -1; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] >= 0 && p !== s.landmark && (b < 0 || s.trb[p] > s.trb[b] || (s.trb[p] === s.trb[b] && s.rate[p] > s.rate[b]))) b = p; target = b }
  if (kind === 3) { let b = -1; for (let p = 0; p < N; p++) if (s.own[p] === 1 && s.map.dis[p] !== s.map.dis[HOME[1]] && E.inReach(s, 0, p) && (b < 0 || s.rate[p] > s.rate[b])) b = p; if (b < 0 || g.phase !== 1) { kind = 0 } else target = b }
  g.flags.asked = 1
  g.event = { kind, target, other, day: d + 1, until: d + 1 + (kind < 2 ? EVENT_DAYS : kind === 2 ? 15 : 1), choice: -1, done: 0 }
  g.nextEvent = d + 24 + Math.floor(hash01(s.seed, d, 13) * 24)
}
function eventStarts(g: Game): void {
  const s = g.s, e = g.event!, alt = e.choice === 1
  e.done = 1
  if (e.kind === 0 && !alt) { s.festival = e.target; for (let p = 0; p < N; p++) if (s.map.dis[p] === e.target && s.own[p] >= 0) s.trb[p] = Math.min(29, s.trb[p] + 10); s.dirty = true }
  if (e.kind === 1) {
    let cut = [e.target, e.other]
    if (alt) { const c = s.map.edges.filter(([a, b]) => s.own[a] === 1 && s.own[b] === 1 && b - a <= W && !(b - a === W && ((a / W) | 0) === 4)); if (c.length) cut = c[Math.floor(hash01(s.seed, e.day, 14) * c.length)] }
    s.mapX = { ...s.mapX, cuts: [cut] }; e.target = cut[0]; e.other = cut[1]; rebuildMap(g)
    if (s.map.dist[cut[0] * N + cut[1]] > 9) { s.mapX = { ...s.mapX, cuts: [] }; rebuildMap(g) } // never cut a street people cannot walk around
  }
  if (e.kind === 7) { g.flood = 2; for (const p of RIVERSIDE) s.lock[p] = Math.max(s.lock[p], e.until * DAY); addSite(g, RIVERSIDE, -FLOOD_SINK); say(g, 'flood') }
  if (e.kind === 2 && !alt && e.target >= 0 && s.own[e.target] === 0) { e.other = s.ty[e.target]; say(g, 'walkout', e.target, e.other) }
  unrest(g)
}
/** While it lasts: the dug-up street, the trade that walked out, the wet rows by the river. Set again every morning, so calming only buys a few hours. */
function unrest(g: Game): void {
  const s = g.s, e = g.event
  if (!e || !e.done) return
  const hit = (p: number) => { if (s.own[p] >= 0 && s.trb[p] < 24) { s.trb[p] = 24; s.dirty = true } }
  if (e.kind === 1) { hit(e.target); hit(e.other) }
  else if (e.kind === 2) { for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] === e.other) hit(p) }
  else if (e.kind === 7) for (const p of RIVERSIDE) hit(p)
}
function eventEnds(g: Game): void {
  const s = g.s, e = g.event!
  if (e.kind === 0) { s.festival = -1; s.dirty = true }
  if (e.kind === 7) { g.flood = 3; addSite(g, RIVERSIDE, FLOOD_SINK + SILT_PEOPLE); say(g, 'silt') }
  if (e.kind === 1) { const { cuts: _, ...r } = s.mapX; s.mapX = r; rebuildMap(g) }
  g.event = null
}
/** Answer the open question. 0 accepts the default, 1 takes the alternative. */
export function answer(g: Game, choice: number): string | null { const e = decide(g, choice); if (!e) { touch(g); E.full(g.s) } return e }
function gift(g: Game, seconds: number): void { const x = dayIncome(g, 0) * seconds; g.s.cash[0] += x; g.s.earn[0] += x }
function decide(g: Game, choice: number): string | null {
  const s = g.s, e = g.event
  if (!e || e.done || e.choice >= 0) return 'nothing to answer'
  if (choice === 1 && (e.kind < 4 || e.kind === 7)) {
    if (e.kind === 3 && s.own[e.target] !== 1) return 'it is no longer his'
    if (e.kind === 2 && s.own[e.target] !== 0) return 'it is no longer yours'
    const c = eventPrice(g)
    if (s.cash[0] < c) return 'not enough money'
    s.cash[0] -= c
    if (e.kind === 2) s.trb[e.target] = 0
    if (e.kind === 3) { s.cash[1] += c; change(g, e.target, c) }
  }
  e.choice = choice
  if (e.kind === 0 && choice === 1) { gift(g, LICENCE); g.event = null; say(g, 'festival-sold', e.target) }
  else if (e.kind === 4) { g.defector = choice === 0 ? 1 : 2; if (g.defector === 2) g.flags.truce = dayOf(g) + 30; g.event = null }
  else if (e.kind === 5) { g.tenant = choice === 0 ? 1 : 2; rivalMult(g); g.event = null }
  else if (e.kind === 6) { g.vaultWas = choice === 0 ? 2 : 1; if (choice === 0) { gift(g, VAULT_CASH); say(g, 'vault-emptied', g.vault) } else { addSite(g, [g.vault], VAULT_PEOPLE); say(g, 'vault-open', g.vault) } g.event = null }
  else if (e.kind === 7) { if (choice === 1) { g.flood = 4; g.event = null; say(g, 'flood-held') } }
  else if (e.kind === 3 || (e.kind === 2 && choice === 1)) g.event = null
  s.dirty = true
  return null
}

// ---------- the day ----------
function daily(g: Game): void {
  const s = g.s, d = dayOf(g), h = E.districts(s), inc = E.income(s, 0)
  const earned = s.earn[0] - g.dayEarn
  if (inc > g.peak) g.peak = inc
  if (g.phase === 1) {
    const mo = MOGULS[g.mogul], up = leaseLeft(g) <= 0, small = dayIncome(g, 1) < BROKE * dayIncome(g, 0)
    g.hold = up && (h[0] >= mo.need || small) ? g.hold + 1 : 0
    g.hisHold = h[1] >= 5 ? g.hisHold + 1 : 0
    if (g.hisHold === 3) sayNow(g, 'toll', -1, 60)
    if (g.hisHold >= 3 && earned > 0) { const x = Math.min(s.cash[0], earned * 0.1); s.cash[0] -= x; s.cash[1] += x; g.toll += x }
    if (h[0] > g.lead[0] && h[0] >= 3) sayNow(g, 'you-gain', h[0], 60); else if (h[1] > g.lead[1] && h[1] >= 3) sayNow(g, 'he-gains', h[1], 60)
    if (g.hold >= 3) rivalFalls(g)
    else {
      bank(g, earned)
      const f = g.bot && brains[g.bot]
      const v = f ? Array.from(f(observe(s, 1))) : rivalVector(g)
      if ((g.flags.truce || 0) > d) v[15] = -1; else if (g.defector === 1) v[15] = Math.min(1, v[15] + 0.5)
      s.act[1] = decodeAction(v)
    }
  }
  g.lead = h; g.dayEarn = s.earn[0]
  if (g.era >= 4) { const c = crowdOn(g, d); if (c !== s.crowd) { s.crowd = c; s.dirty = true } }
  if (g.event) { if (!g.event.done && d >= g.event.day && (g.event.kind < 4 || g.event.kind === 7)) eventStarts(g); else if (g.event.done && d >= g.event.until) eventEnds(g); else if (g.event.done) unrest(g); else if (g.event.kind >= 4 && g.event.kind < 7 && d >= g.event.day + 30) decide(g, 1) }
  // things nobody told you about
  if (g.lamp < 0 && s.t >= 7200) { let b = -1, bs = 99; for (let p = 0; p < N; p++) if (s.own[p] < 0 && p !== g.lot) { const x = Math.abs(s.map.dist[HOME[0] * N + p] - 4) + hash01(s.seed, p, 21); if (x < bs) { bs = x; b = p } } if (b >= 0) { g.lamp = b; s.lock[b] = 2e9; say(g, 'lamp', b) } }
  if (g.lamp >= 0 && s.extraSite < 0) { let mask = 0; for (let n = s.map.adjI[g.lamp]; n < s.map.adjI[g.lamp + 1]; n++) { const j = s.map.adj[n]; if (s.own[j] === 0 && s.ty[j] >= 0) mask |= 1 << s.ty[j] } let c = 0; while (mask) { c += mask & 1; mask >>= 1 } if (c >= Math.min(3, s.map.adjI[g.lamp + 1] - s.map.adjI[g.lamp])) { s.extraSite = g.lamp; s.dirty = true; s.version++; say(g, 'square', g.lamp) } }
  if (!g.tunnel && g.crossings >= 100 && s.t > 43200) { const x = [0, 2, 3, 5, 6, 8, 9, 11][Math.floor(hash01(s.seed, 0, 31) * 8)]; g.tunnel = 48 + x; s.mapX = { ...s.mapX, adds: [[g.tunnel, g.tunnel + W]] }; rebuildMap(g); say(g, 'tunnel', g.tunnel) }
  if (g.heirloom === 1 && s.t >= 259200) {
    const p = HOME[0], still = s.own[p] === 0 && s.ty[p] === 0 && s.phase === 0
    g.heirloom = still ? 2 : 3
    if (still) addSite(g, [p], KIOSK_PEOPLE)
    say(g, still ? 'heirloom' : 'heirloom-lost', p)
  }
  if (g.dog < 0 && s.run[0].length) { let b = -1; for (let i = 0; i < s.run[0].length; i++) if (s.run[0][i].stops.length > 1 && s.t - (g.walked[i] ?? s.t) >= DOG_AFTER && (b < 0 || g.walked[i] < g.walked[b])) b = i; if (b >= 0) { g.dog = b; say(g, 'dog', b) } }
  // nobody walks: no loop was ever drawn, or every loop was left empty and nobody has said a word for as long
  if (!s.run[0].some(r => r.stops.length) && runners(g) > 0 && s.t >= (s.run[0].length ? g.seen + ALONE : ALONE)) { const b = s.run[0].length ? -1 : 1; s.run[0][0] = { stops: E.planRoutes(s, 0)[0] || [], i: 0, next: s.t, cards: DEFAULT_CARDS.map(c => ({ ...c })) }; g.walked[0] = s.t; say(g, 'runner-alone', 0, b, -1) } // b 1: a neighbour minded the tills until now
  if (g.letters < 1 && s.t > 86400) { g.letters = 1; say(g, 'letter', 1, -1, 7) }
  if (g.letters < 2 && g.era >= 3) { g.letters = 2; say(g, 'letter', 2, -1, 7) }
  if (!g.event) {
    if (!g.defector && s.t >= 18000 && g.phase === 1) { g.defector = 3; g.event = { kind: 4, target: g.mogul, other: -1, day: d, until: d, choice: -1, done: 0 } }
    else if (!g.tenant && s.t >= 345600 && g.mem.length) { g.tenant = 3; g.event = { kind: 5, target: g.mem[0].mogul, other: -1, day: d, until: d, choice: -1, done: 0 } }
    else if (g.era === 2 && g.vault < 0 && s.t - g.eraStart >= 14400 && (s.mapX.rails || []).some(l => l.length > 1)) {
      // the diggers strike something at the first station that is yours
      const at = (s.mapX.rails || []).flat().find(p => s.own[p] === 0) ?? -1
      if (at >= 0) { g.vault = at; g.event = { kind: 6, target: at, other: -1, day: d, until: d, choice: -1, done: 0 }; say(g, 'vault', at) }
    } else if (!g.flood && s.t >= 432000 && g.era >= 2) { g.flood = 1; g.event = { kind: 7, target: 48, other: 71, day: d + 30, until: d + 30 + FLOOD_DAYS, choice: -1, done: 0 }; say(g, 'flood-warn') }
    else if (d >= g.nextEvent) announce(g)
  }
  if (s.dirty) E.full(s)
}
const crossesRiver = (a: number, b: number) => a < 60 !== b < 60
function gameBeat(g: Game): void {
  const s = g.s, ph = s.phase, f0 = s.fires[0], t1 = s.takes[1], t0 = s.takes[0], f1 = s.fires[1], b0 = s.bid[1], at = s.run[0].map(r => r.stops[r.i])
  E.beat(s)
  if (s.night && s.phase !== ph) g.floors[s.phase] = [E.income(s, 0), E.income(s, 1)]
  if (g.dog >= 0 && g.dog < at.length) { const r = s.run[0][g.dog], p = at[g.dog]; if (p !== undefined && r.stops[r.i] !== p && s.own[p] === 0 && s.trb[p] > 0) { s.trb[p]--; if (s.trb[p] % 10 === 9) s.dirty = true } }
  if (g.guest >= 0 && s.own[g.guest] !== 0) g.guest = -1
  if (g.guest < 0 && s.t >= g.nextGuest) { const mine: number[] = []; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.rate[p] > 0) mine.push(p); if (mine.length) { g.guest = mine[Math.floor(hash01(s.seed, s.t / BEAT, 41) * mine.length)]; if (!g.flags.guestSaid) { g.flags.guestSaid = 1; say(g, 'guest', g.guest, -1, -1) } } }
  if (g.lot === -1 && s.t >= FREE_LOT) {
    // the plot with the most people that you can reach
    let b = -2
    for (let p = 0; p < N; p++) if (s.own[p] < 0 && s.lock[p] <= s.t && E.inReach(s, 0, p) && (b < 0 || s.map.site[p] > s.map.site[b])) b = p
    g.lot = b; if (b >= 0) say(g, 'lot', b, -1, -1)
  }
  if (g.lot >= 0 && s.own[g.lot] >= 0) { say(g, s.own[g.lot] ? 'lot-lost' : 'lot-taken', g.lot); g.lot = -2 } // his, or built on by one of your runners
  if (!g.flags.asked && !g.event && s.t >= FIRST_QUESTION) announce(g)
  if (!g.heirloom && s.t >= OLD_MAN) { g.heirloom = s.own[HOME[0]] === 0 && s.ty[HOME[0]] === 0 ? 1 : 3; if (g.heirloom === 1) say(g, 'heirloom-hint', HOME[0], -1, -1) }
  for (let i = 0; i < at.length; i++) { const r = s.run[0][i]; if (at[i] !== undefined && crossesRiver(at[i], r.stops[r.i])) g.crossings++ }
  for (const [side, , c] of E.fired) if (side === 0) g.cardUse[c] = (g.cardUse[c] || 0) + 1
  if (g.phase === 1) {
    const last = s.log[s.log.length - 1]
    if (s.takes[1] > t1) say(g, 'he-took', last ? last.p : -1)
    if (s.takes[0] > t0) say(g, 'you-took', last ? last.p : -1)
    if (s.fires[0] > f0 && s.t - (g.flags.fireSaid || -9e9) > 15 * DAY) { g.flags.fireSaid = s.t; say(g, 'your-fire') }
    if (s.fires[1] > f1 && s.t - (g.flags.hisFireSaid || -9e9) > 30 * DAY) { g.flags.hisFireSaid = s.t; say(g, 'his-fire') }
    if (s.bid[1] && s.bid[1] !== b0) sayNow(g, 'he-bids', s.bid[1]!.p, 30, s.bid[1]!.p)
  }
  // nobody to empty the tills yet, and you are out: a neighbour does it, until the first runner walks
  if (!s.run[0].length && s.t % MINDED === 0 && s.t - g.seen >= MINDED) for (let p = 0; p < N; p++) if (s.own[p] === 0) E.collect(s, 0, p)
  if (g.eye && s.t > g.seen + EYE_FOR) { g.eye = 0; rivalMult(g); s.dirty = true }
  if (g.phase !== 1 && s.t >= g.arrive) rivalArrives(g)
  if (s.t % DAY === 0) daily(g)
}
export interface Report { from: number; to: number; earned: number; wasted: number; fires: number; lost: number[]; won: number[]; built: number; upgrades: number; bestIncome: number; cards: number[]; says: Say[]; frames: Frame[] }
export interface Frame { t: number; own: number[]; ty: number[]; tier: number[]; inc: number[] }
export const frameOf = (s: State): Frame => ({ t: s.t, own: Array.from(s.own), ty: Array.from(s.ty), tier: Array.from(s.lv, l => (l / 10) | 0), inc: [E.income(s, 0), E.income(s, 1)] })
/** Let time pass. advance(a) then advance(b) equals advance(b), bit for bit. */
export function advance(g: Game, to: number): void {
  to = Math.floor(to)
  while (Math.floor(g.s.t / BEAT) * BEAT + BEAT <= to) gameBeat(g)
  if (to > g.s.t) g.s.t = to
}
/** Time away, with a story to show afterwards. Same result as advance. */
export function fastForward(g: Game, to: number, frames = 40, progress?: (f: number) => void): Report {
  const s = g.s, from = s.t, c0 = g.cardUse.slice(), life0 = s.earn[0], w0 = s.waste[0], f0 = s.fires[0], own0 = Array.from(s.own), n0 = g.say.length ? g.say[g.say.length - 1].t : -1, d0 = Math.floor(from / DAY)
  const r: Report = { from, to, earned: 0, wasted: 0, fires: 0, lost: [], won: [], built: 0, upgrades: 0, bestIncome: 0, cards: [], says: [], frames: [frameOf(s)] }
  for (let i = 1; i <= frames; i++) { advance(g, from + Math.floor(((to - from) * i) / frames)); r.frames.push(frameOf(s)); if (progress) progress(i / frames) }
  r.earned = s.earn[0] - life0; r.wasted = s.waste[0] - w0; r.fires = s.fires[0] - f0
  for (let p = 0; p < N; p++) { if (own0[p] === 0 && s.own[p] === 1) r.lost.push(p); if (own0[p] === 1 && s.own[p] === 0) r.won.push(p); if (own0[p] < 0 && s.own[p] === 0) r.built++ }
  for (const l of s.log) if (l.day >= d0 && l.side === 0 && l.kind === 1) r.upgrades++
  for (const f of r.frames) r.bestIncome = Math.max(r.bestIncome, f.inc[0])
  r.cards = g.cardUse.map((x, i) => x - (c0[i] || 0)); r.says = g.say.filter(x => x.t > n0)
  return r
}

// ---------- what the player can do ----------
const own = (g: Game, p: number) => g.s.own[p] === 0
const done = (g: Game): null => { touch(g); if (g.s.dirty) E.full(g.s); return null }
export function tap(g: Game, p: number): number {
  touch(g)
  if (!own(g, p)) return 0
  let x = E.collect(g.s, 0, p)
  if (p === g.guest) { const y = dayIncome(g, 0) * GUEST_PAYS; g.s.cash[0] += y; g.s.earn[0] += y; x += y; g.guest = -1; g.nextGuest = g.s.t + 3600 + Math.floor(hash01(g.s.seed, Math.floor(g.s.t), 42) * 3600) }
  return x
}
export function canBuy(g: Game, p: number): string | null {
  const s = g.s
  if (s.own[p] === 1) return 'his'
  if (s.own[p] === 0 && s.ty[p] >= 0) return 'yours'
  if (s.lock[p] > s.t) return p !== g.lamp && g.flood === 2 && RIVERSIDE.includes(p) ? 'under water' : p === g.lamp ? 'nobody can buy this one' : 'City Hall is undecided'
  if (s.own[p] < 0 && !E.inReach(s, 0, p)) return 'too far from your places'
  return null
}
export const buildCost = (g: Game, p: number, k: number): number => (g.s.own[p] < 0 && p !== g.lot ? E.landCost(g.s, 0, p) : 0) + COST[k]
export function build(g: Game, p: number, k: number): string | null {
  const s = g.s, e = canBuy(g, p), c = buildCost(g, p, k)
  if (e) return e
  if (!unlocked(g, k)) return 'not unlocked'
  if (s.cash[0] < c) return 'not enough money'
  const land = c - COST[k]
  if (p === g.lot) { g.lot = -2; say(g, 'lot-taken', p, -1, -1) }
  s.cash[0] -= c; E.place(s, 0, p, k); s.inv[p] += land; s.dirty = true; E.note(s, 0, 0, p, k, c)
  return done(g)
}
export function levelsFor(g: Game, p: number, n: number): { n: number; cost: number } { // n<=0: as many as affordable
  const s = g.s, L = s.lv[p], C = COST[s.ty[p]]
  let c = 0, i = 0
  while ((n > 0 ? i < n : i < 500) && L + i < E.MAXL) { const x = C * E.GP[L + i]; if (n <= 0 && c + x > s.cash[0]) break; c += x; i++ }
  return { n: i, cost: c }
}
export function upgrade(g: Game, p: number, n = 1): string | null {
  const s = g.s
  if (!own(g, p) || s.ty[p] < 0 || s.ty[p] === 6) return 'cannot grow this'
  const x = levelsFor(g, p, n)
  if (!x.n || x.cost > s.cash[0]) return 'not enough money'
  for (let i = 0; i < x.n; i++) E.upgrade(s, 0, p)
  if (s.cash[0] < 0) s.cash[0] = 0 // rounding, when it took the last penny
  return done(g)
}
export function calm(g: Game, p: number): string | null { const s = g.s; if (!own(g, p) || s.trb[p] < 1) return 'nothing to calm'; if (s.cash[0] < E.calmCost(s, p)) return 'not enough money'; E.calm(s, 0, p); return done(g) }
export function renovate(g: Game, p: number, k: number): string | null {
  const s = g.s
  if (!own(g, p) || s.ty[p] < 0 || s.ty[p] === k || p === s.landmark) return 'cannot change this'
  if (!unlocked(g, k) || (s.unlocks && s.earn[0] < RENOVATE_AT)) return 'not unlocked'
  const L = E.levelFor(k, 0.7 * E.putIn(s, p))
  if (L < 1) return 'not enough put into this place yet'
  E.renovate(s, 0, p, k, k === 6 ? 1 : L); return done(g)
}
export function bid(g: Game, p: number): string | null {
  const s = g.s
  if (s.bid[0]) return 'you already have an offer open'
  if (s.t - s.lastTake[0] < s.cool) return 'the banks want you to wait'
  if (!E.takeable(s, 0, p)) return 'he will not sell'
  const c = E.takePrice(s, p)
  if (s.cash[0] < c) return 'not enough money'
  s.bid[0] = { p, c }; E.note(s, 5, 0, p, s.ty[p], c); return null
}
export const runners = (g: Game): number => Math.min(E.maxRunners(g.s, 0), g.s.unlocks ? RUNNERS_AT.filter(x => g.s.earn[0] >= x).length : 5)
export const cardSlots = (g: Game): number => (g.era >= 2 ? 3 : 2)
export const DEFAULT_CARDS: Card[] = [{ when: 3, do: 2, type: 0, keep: 0 }, { when: 2, do: 0, type: 0, keep: 0 }]
/** Beats a loop takes to walk. */
export function loopBeats(s: State, stops: number[]): number { let x = 0; for (let i = 0; i < stops.length; i++) { const d = s.map.dist[stops[i] * N + stops[(i + 1) % stops.length]]; x += d < 1 ? 1 : d } return x * (s.charter === 3 ? 2 : 1) }
export function setRunner(g: Game, i: number, stops: number[], cards: Card[]): string | null {
  const s = g.s
  if (i < 0 || i >= runners(g)) return 'no such runner'
  const st = stops.filter((p, j) => own(g, p) && stops.indexOf(p) === j).slice(0, 10)
  touch(g)
  while (s.run[0].length <= i) s.run[0].push({ stops: [], i: 0, next: s.t, cards: DEFAULT_CARDS.map(c => ({ ...c })) })
  const old = s.run[0][i]
  if (old.stops.join() !== st.join()) { g.walked[i] = s.t; if (g.dog === i) { g.dog = -1; say(g, 'dog-gone', i) } }
  s.run[0][i] = { stops: st, i: 0, next: Math.max(s.t, Math.min(old.next, s.t + BEAT)), cards: cards.slice(0, cardSlots(g)).map(c => ({ when: c.when | 0, do: c.do | 0, type: c.type | 0, keep: Math.max(0, Math.min(3, c.keep | 0)) })) }
  return null
}
export const RAILS = 3, STATIONS = 4
/** Digging a line again costs five minutes of the whole day's income; the first time is free. */
export const railPrice = (g: Game, line: number): number => { const r = (g.s.mapX.rails || [])[line]; return r && r.length ? dayIncome(g, 0) * 300 : 0 }
export function drawRail(g: Game, line: number, stops: number[]): string | null {
  const s = g.s
  if (g.era < 2) return 'the Dig has not begun'
  if (line < 0 || line >= RAILS) return 'no such line'
  const st = stops.filter((p, j) => p >= 0 && p < N && stops.indexOf(p) === j).slice(0, STATIONS)
  if (st.length === 1) return 'a line needs two stations'
  const old = s.mapX.rails || [], c = railPrice(g, line)
  if (s.cash[0] < c) return 'not enough money'
  s.cash[0] -= c
  const rails = old.slice(); while (rails.length < RAILS) rails.push([])
  rails[line] = st; s.mapX = { ...s.mapX, rails }; rebuildMap(g); E.full(s)
  return null
}
function copy(s: State): State {
  const c: any = { ...s, logOn: false, log: [] }
  for (const k in c) if (ArrayBuffer.isView(c[k])) c[k] = (c[k] as any).slice(); else if (Array.isArray(c[k]) && k !== 'log') c[k] = c[k].slice()
  return c
}
/** What a purchase would do to every place in the city: pairs [plot, change per second, owner]. */
export function preview(g: Game, p: number, k: number, n = 1): number[][] {
  const s = g.s, c = copy(s), before = s.rate.slice()
  if (s.dirty) { E.full(c); before.set(c.rate) }
  if (c.own[p] === 0 && c.ty[p] >= 0 && c.ty[p] === k) c.lv[p] += n
  else if (c.own[p] === 0 && c.ty[p] >= 0) { c.lv[p] = k === 6 ? 1 : Math.max(1, E.levelFor(k, 0.7 * E.putIn(c, p))); c.ty[p] = k }
  else E.place(c, 0, p, k)
  E.full(c)
  const out: number[][] = []
  for (let i = 0; i < N; i++) { const d = c.rate[i] - before[i]; if (d !== 0 && Math.abs(d) > 1e-9) out.push([i, d, c.own[i]]) }
  return out
}
/** What a new or redrawn line would change in your income per second, on the floor now open. */
export function previewRail(g: Game, line: number, stops: number[]): number {
  const s = g.s, c = copy(s), rails = (s.mapX.rails || []).slice()
  while (rails.length < RAILS) rails.push([])
  rails[line] = stops.slice(0, STATIONS); c.mapX = { ...s.mapX, rails }; c.map = makeMap(s.seed, c.mapX)
  E.full(c)
  return E.income(c, 0) - E.income(s, 0)
}
/** Share of a place's income that is lost because nobody comes in time. 0 none, 1 all. */
export function leak(g: Game, p: number): number {
  const s = g.s
  if (!own(g, p) || s.rate[p] <= 0) return 0
  let best = 1
  for (const r of s.run[0]) if (r.stops.includes(p)) best = Math.min(best, Math.max(0, 1 - s.cap[p] / (loopBeats(s, r.stops) * BEAT)))
  return best
}

// ---------- saving ----------
const ARR = ['own', 'ty', 'lv', 'trb', 'ty2', 'lv2', 'rate', 'till', 'since', 'inv', 'vis', 'lock', 'V', 'Q', 'P', 'cap'] as const
export function pack(g: Game): string {
  const { s, ...rest } = g, o: any = { ...s, map: undefined, act: s.act.map(a => (a ? a.v : null)) }
  for (const k of ARR) o[k] = Array.from(s[k] as ArrayLike<number>)
  return JSON.stringify({ ...rest, s: o })
}
export function unpack(text: string): Game {
  const o = JSON.parse(text)
  if (!o || !o.s || o.v !== SAVE_VERSION || !Array.isArray(o.s.own) || o.s.own.length !== N) throw new Error('This is not a save from this city.')
  const fresh = E.newState(o.s.seed, 0), s: State = { ...fresh, ...o.s }
  for (const k of ARR) (s as any)[k] = ((fresh as any)[k].constructor as any).from(o.s[k])
  s.soft = true; if (o.s.folk === undefined) s.folk = FOLK[o.era] || 1
  s.act = o.s.act.map((v: number[] | null) => (v ? decodeAction(v) : null)); s.map = makeMap(s.seed, s.mapX)
  return { ...createGame(o.s.seed), ...o, s }
}
