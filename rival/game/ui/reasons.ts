// Why a place earns what it earns, in plain sentences, worked out from the core's own numbers.
import { N, HOME } from '../../core/map.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import type { Game } from '../types.ts'
import { word, Word, share, list, span, cap, clock } from './format.ts'

export const ONE = ['kiosk', 'house', 'café', 'workshop', 'market', 'theatre', 'depot', 'hotel', 'tower']
export const MANY = ['kiosks', 'homes', 'cafés', 'workshops', 'markets', 'theatres', 'depots', 'hotels', 'towers']
export const A = ['a kiosk', 'homes', 'a café', 'a workshop', 'a market', 'a theatre', 'a depot', 'a hotel', 'a tower']
export const TITLE = ['Kiosk', 'Homes', 'Café', 'Workshop', 'Market', 'Theatre', 'Depot', 'Hotel', 'Tower']
/** What each kind of business is for, in one line. */
export const USE = [
  'Lives on people walking past.',
  'Earns little, but the people inside shop within two streets.',
  'Busiest beside workshops and theatres.',
  'Steady money without a single customer. Spoils homes next door.',
  'Draws a crowd from two streets away. Likes workshops.',
  'Better for every different neighbour, and fills cafés and hotels. Makes trouble.',
  'Earns nothing itself. Tills within two streets hold three times as much.',
  'Sends guests into the streets. Wants a theatre next door.',
  'Worth little alone. Wants tall neighbours, each of a different kind.',
]
const num = (n: number, k: number): string => (n === 1 ? A[k].replace(/^homes$/, 'homes') : word(n) + ' ' + MANY[k])
export interface Factor { text: string; note: string; good: boolean; weight: number }
export interface Why { line: string; factors: Factor[] }
/** Explain plot p as if it held type k at level L (defaults: what stands there now). */
export function why(g: Game, p: number, k = g.s.ty[p], L = Math.max(1, g.s.lv[p]), rival = 'the rival'): Why {
  const s = g.s, m = s.map, T = (L / 10) | 0, me = s.own[p] === 1 ? 1 : 0, now = s.ty[p] === k && s.own[p] >= 0
  const f: Factor[] = [], next = new Array(9).fill(0), tall = new Set<number>(), kinds = new Set<number>()
  let same = 0
  for (let n = m.adjI[p]; n < m.adjI[p + 1]; n++) { const j = m.adj[n], y = s.ty[j]; if (y < 0) continue; next[y]++; if (y === k) same++; else { kinds.add(y); if (s.lv[j] >= L) tall.add(y) } }
  const pct = (x: number): string => (x < 0 ? '\u2212' : '+') + Math.round(Math.abs(x) * 100) + '%'
  const door = (n: number, y: number): string => cap(num(n, y)) + ' next door'
  if (k === 6) return { line: USE[6], factors: depot(g, p) }
  const guild = s.charter === 1
  if (same) f.push({ text: door(same, k), note: pct((guild ? 0.15 : -0.15) * same), good: guild, weight: 0.15 * same })
  if (k === 2 || k === 4) { const w = Math.min(2, next[3]); if (w) f.push({ text: door(next[3], 3), note: pct(0.3 * w), good: true, weight: 0.3 * w }) }
  if (k === 2 || k === 7) { const w = Math.min(2, next[5]), x = k === 2 ? 0.25 : 0.4; if (w) f.push({ text: door(next[5], 5), note: pct(x * w), good: true, weight: x * w }) }
  if (k === 5) { const c = kinds.size; if (c) f.push({ text: Word(c) + ' different neighbour' + (c > 1 ? 's' : ''), note: pct(0.2 * c), good: true, weight: 0.2 * c }); else f.push({ text: 'No different neighbours yet', note: 'each one adds 20%', good: false, weight: 0.3 }) }
  if (k === 8) { const c = tall.size; f.push(c ? { text: Word(c) + ' tall neighbour' + (c > 1 ? 's of different kinds' : ''), note: pct(0.35 * c - 0.6), good: c >= 2, weight: Math.abs(0.35 * c - 0.6) + 0.1 } : { text: 'No neighbour as tall as this', note: '\u221260%', good: false, weight: 0.6 }) }
  if (E.NEED[k]) {
    // people: how full the room is, and who else is after them
    let fill: number
    if (now) { const v = s.V[p]; fill = (2 * v) / (v + E.NEED[k] * (1 + T)) }
    else { const o = E.estimate(s, 0, p).out[k]; fill = o / Math.max(1e-9, E.BASE[k] * E.neighbours(s, p, k, 1) * s.mult[0]) }
    const foes: { k: number; his: number; mine: number; w: number }[] = []
    let send = 0
    const sender = new Array(9).fill(0)
    for (let n = m.ballI[p]; n < m.ballI[p + 1]; n++) {
      const j = m.ball[n], y = s.ty[j]
      if (j === p || y < 0) continue
      if (E.DRAW[y]) { let e = foes.find(x => x.k === y); if (!e) foes.push((e = { k: y, his: 0, mine: 0, w: 0 })); if (s.own[j] === 1 - me) e.his++; else e.mine++; e.w += m.bw[n] * E.DRAW[y] * (1 + ((s.lv[j] / 10) | 0)) }
      const em = s.night && s.phase ? E.EMIT_NIGHT : E.EMIT
      if (em[y]) { sender[y]++; send += em[y] }
    }
    foes.sort((a, b) => b.w - a.w)
    const who = foes.slice(0, 2).map(x => (x.his && !x.mine && me === 0 ? (x.his === 1 ? rival + '\u2019s ' + ONE[x.k] : rival + '\u2019s ' + MANY[x.k]) : num(x.his + x.mine, x.k)))
    const src = [1, 7, 5, 3].filter(y => sender[y])
    if (src.length && send >= 6) f.push({ text: cap(list(src.slice(0, 2).map(y => num(sender[y], y)))) + (sender[src[0]] + (src[1] ? sender[src[1]] : 0) === 1 && src[0] !== 1 ? ' nearby sends people' : ' nearby send people'), note: 'more customers', good: true, weight: Math.min(0.5, send / 40) })
    if (foes.length) f.push({ text: cap(list(who)) + (foes[0].his + foes[0].mine === 1 && foes.length === 1 && foes[0].k !== 1 ? ' competes' : ' compete') + ' for the same people', note: Math.round(Math.min(1, fill / 2) * 100) + '% full', good: false, weight: Math.max(0.12, 0.9 - fill) })
    else if (fill < 0.75) f.push({ text: 'Few people walk past here', note: Math.round((fill / 2) * 100) + '% full', good: false, weight: 0.8 - fill + 0.2 })
    else f.push({ text: 'Plenty of people and nobody else after them', note: Math.round(Math.min(1, fill / 2) * 100) + '% full', good: true, weight: 0.3 })
  }
  if (now && s.trb[p] >= 10) f.push({ text: s.trb[p] >= 30 ? 'On fire' : 'Trouble at the door', note: s.trb[p] >= 30 ? 'earns nothing' : s.trb[p] >= 20 ? '\u221250%' : '\u221220%', good: false, weight: 2 })
  if (k === 1 || k === 7) if (next[3]) f.push({ text: door(next[3], 3), note: k === 1 ? 'fewer people move in' : 'fewer guests', good: false, weight: 0.3 })
  if (s.festival === m.dis[p]) f.push({ text: 'The festival is in this district', note: 'three times the people', good: true, weight: 1 })
  f.sort((a, b) => b.weight - a.weight)
  const g1 = f.find(x => x.good), b1 = f.find(x => !x.good), say: string[] = []
  const good = (x: Factor): string => (/next door$/.test(x.text) ? x.text + (/^(A|Homes) ?/.test(x.text) && !/^Homes/.test(x.text) ? ' helps.' : ' help.') : /different neighbours?$/.test(x.text) ? x.text + (/s$/.test(x.text) ? ' draw a crowd.' : ' draws a crowd.') : /different kinds$/.test(x.text) ? x.text + ' keep it company.' : x.text + '.')
  const bad = (x: Factor): string => { if (!/next door$/.test(x.text)) return x.text + '.'; const one = /^(A|An) /.test(x.text); if (x.text === door(same, k)) return (same === 1 ? 'Another ' + ONE[k] : cap(word(same)) + ' more ' + MANY[k]) + ' next door split' + (same === 1 && k !== 1 ? 's' : '') + ' the trade.'; return x.text + (one ? ' keeps people away.' : ' keep people away.') }
  if (b1 && b1.weight >= 0.6 && (!g1 || b1.weight > g1.weight)) { say.push(bad(b1)); if (g1) say.push(good(g1)) } else { if (g1) say.push(good(g1)); if (b1) say.push(bad(b1)) }
  if (!say.length) say.push(k === 1 || k === 3 ? USE[k] : USE[k])
  return { line: say.join(' '), factors: f }
}
function depot(g: Game, p: number): Factor[] { const s = g.s, m = s.map; let n = 0; for (let i = m.ballI[p]; i < m.ballI[p + 1]; i++) { const j = m.ball[i]; if (j !== p && s.own[j] === 0 && s.ty[j] >= 0 && s.ty[j] !== 6) n++ } return [{ text: n ? cap(word(n)) + ' of your tills hold more' : 'None of your tills is near enough', note: n ? 'six minutes instead of two' : '', good: n > 0, weight: 1 }] }

export const RUNNER = ['Bess', 'Otto', 'Wren', 'Jory', 'Mabel']
export const LINE = ['Crosstown', 'River', 'Night']
/** Which runners come here and how much is lost while nobody does. */
export function visits(g: Game, p: number): { who: number[]; lost: number; line: string; warn: boolean; every: number } {
  const s = g.s, who: number[] = []
  let every = 1e9
  s.run[0].forEach((r, i) => { if (r.stops.includes(p)) { who.push(i); every = Math.min(every, S.loopBeats(s, r.stops) * E.BEAT) } })
  const lost = S.leak(g, p)
  let line: string
  if (s.ty[p] === 6) line = ''
  else if (!who.length) line = S.runners(g) ? 'On nobody\u2019s round. The till is full after ' + span(s.cap[p]) + '.' : 'The till is full after ' + span(s.cap[p]) + ', then it stops.'
  else if (lost < 0.01) line = list(who.map(i => RUNNER[i])) + (who.length > 1 ? ' come by. ' : ' comes by every ' + clock(every) + '. ') + 'Nothing is lost.'
  else line = cap(share(lost)) + ' is lost: ' + RUNNER[who[0]] + ' needs ' + clock(every) + ' to come round.'
  return { who, lost, line, warn: who.length ? lost >= 0.05 : S.runners(g) > 0, every }
}
/** Everything that decides whether a rival's place can be bought, each as something true or not yet true. */
export interface Rule { ok: boolean; text: string }
export function takeRules(g: Game, p: number, rival: string): Rule[] {
  const s = g.s, m = s.map, r: Rule[] = []
  let mine = 0, his = 0
  for (let n = m.adjI[p]; n < m.adjI[p + 1]; n++) { const o = s.own[m.adj[n]]; if (o === 0) mine++; else if (o === 1) his++ }
  const home = m.dis[p] === m.dis[HOME[1]]
  if (home) return [{ ok: false, text: 'This is home ground. Nothing here is ever for sale.' }]
  if (s.t < s.takeoverFrom) r.push({ ok: false, text: 'The banks start lending for this in ' + span(s.takeoverFrom - s.t) + '.' })
  r.push({ ok: mine > his, text: mine > his ? 'You own ' + word(mine) + ' of the places next door, ' + rival + ' ' + word(his) + '.' : 'You need more places next door than ' + rival + '. You own ' + word(mine) + ' against ' + word(his) + '.' })
  const alone = s.t - s.vis[p]
  r.push(s.trb[p] >= 10 ? { ok: true, text: 'There is trouble here, and nobody has dealt with it.' } : alone >= E.DAY ? { ok: true, text: 'Nobody has come for the till in over a day.' } : { ok: false, text: 'It is well kept. Wait for trouble, or for a day without a visit.' })
  const cool = s.cool - (s.t - s.lastTake[0])
  if (cool > 0) r.push({ ok: false, text: 'The banks lend again in ' + span(cool) + '.' })
  if (s.bid[0]) r.push({ ok: false, text: s.bid[0]!.p === p ? 'Your offer is on the desk until the day ends.' : 'You already have an offer open elsewhere.' })
  return r
}
/** The core's short reasons, as something a person would say. */
export function sorry(e: string, need = 0, rate = 0): string {
  if (e === 'not enough money') return need > 0 && rate > 0 ? 'Not enough yet. Ready in ' + span(need / rate) + '.' : 'Not enough money yet.'
  const M: Record<string, string> = {
    'too far from your places': 'Too far out. Build within two streets of a place you own.', 'City Hall is undecided': 'You both wanted this one. City Hall is still deciding.', 'nobody can buy this one': 'Nobody can buy this one.',
    'not unlocked': 'You do not know how to run one of these yet.', 'you already have an offer open': 'One offer at a time. The first is still on his desk.', 'the banks want you to wait': 'The banks want a rest before the next purchase.',
    'he will not sell': 'He will not sell this one.', 'nothing to calm': 'All quiet here.', 'cannot grow this': 'This one does not grow.', 'cannot change this': 'This one stays what it is.', 'not enough put into this place yet': 'Put more into this place first.',
  }
  return M[e] || cap(e) + (/[.!?]$/.test(e) ? '' : '.')
}
export const mine = (g: Game): number[] => { const a: number[] = []; for (let p = 0; p < N; p++) if (g.s.own[p] === 0 && g.s.ty[p] >= 0) a.push(p); return a }
