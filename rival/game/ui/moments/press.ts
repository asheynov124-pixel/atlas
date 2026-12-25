// The night desk: turns what really happened into a front page. Pure text, no DOM, so it can be tested in Node.
import { districtName } from '../../voices.ts'
import { type Game, type Report, MOGULS, ERAS, dayOf } from '../../../core/solo.ts'
import { N } from '../../../core/map.ts'
import { districts, income } from '../../../core/engine.ts'
import { money, short, cap, list, share } from '../format.ts'

export interface Story { head: string; body: string; p: number; w: number; tag: string; who?: number }
export interface Edition {
  day: number; edition: string; era: string
  head: string; deck: string; body: string; p: number; tag: string
  who: number // somebody's portrait instead of a place, -1 none
  stories: Story[]
  figures: { name: string; value: string; note?: string; bad?: boolean }[]
}
export interface Names { place(g: Game, p: number): string }
const LAST = ['Nonna Pia', 'Kladd', 'the Vales', 'Marchetti', 'Orlov', 'Mr. Sable', 'Ida Quill']
export const surname = (m: number): string => LAST[m] || 'the rival'
const BIZ = ['kiosk', 'house', 'café', 'workshop', 'market', 'theatre', 'depot', 'hotel', 'tower']
const BIZS = ['kiosks', 'homes', 'cafés', 'workshops', 'markets', 'theatres', 'depots', 'hotels', 'towers']
const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'], TEENS = ['thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const n2w = (n: number): string => SMALL[n] || TEENS[n - 13] || (n < 100 ? TENS[(n / 10) | 0] + (n % 10 ? '-' + SMALL[n % 10] : '') : n.toLocaleString('en-GB'))
const have = (m: number): string => (m === 2 ? 'have' : 'has')
/** Same night, same words: choices come from the city's own numbers, never from chance. */
const pick = <T>(a: T[], k: number): T => a[Math.abs(Math.floor(k)) % a.length]

export function edition(g: Game, r: Report, names: Names): Edition {
  const s = g.s, d0 = Math.floor(r.from / 240), d1 = Math.floor(r.to / 240), days = Math.max(1, d1 - d0), nights = days
  const A = r.frames[0], Z = r.frames[r.frames.length - 1], log = s.log.filter(l => l.day >= d0 && l.day <= d1)
  const at = (p: number): string => names.place(g, p)
  const where = (p: number): string => districtName(s.map.dis[p]) || 'the river'
  const says = (k: string) => r.says.filter(x => x.key === k)
  const pool: Story[] = []
  const add = (w: number, tag: string, p: number, head: string, body: string, who = -1): void => { pool.push({ w, tag, p, head, body, who }) }
  const rival = g.phase === 1 ? g.mogul : -1

  const fell = log.filter(l => l.kind === 7), HOW = ['Five districts out of eight, three days running, and the lamps on the far bank went out one street at a time.', 'Place after place was bought from under them, until there was nothing left to sign for.', 'Nobody had to push. The far bank burned, and nobody came to put it out.']
  for (const f of fell) {
    const m = f.type, last = surname(m)
    add(100, 'fall', -1, `${cap(last)} ${m === 2 ? 'are' : 'is'} finished`, `${HOW[f.amount] || HOW[0]} ${cap(last)} ${m === 2 ? 'leave' : 'leaves'} an estate that nobody is minding.`, m)
  }
  const arrived = says('arrive').concat(says('arrive-memory')).pop()
  if (arrived) add(82, 'rival', -1, `${MOGULS[arrived.who].name} ${arrived.who === 2 ? 'take' : 'takes'} the far bank`, `A cold light was seen over the river in the small hours. ${cap(surname(arrived.who))} ${have(arrived.who)} money, a list of addresses, and no wish to share the city.`, arrived.who)
  if (r.lost.length) {
    const p = r.lost.slice().sort((a, b) => s.inv[b] - s.inv[a])[0], many = r.lost.length
    const who = surname(says('he-took').pop()?.who ?? g.mogul)
    add(90 + many, 'lost', p, many > 1 ? `${cap(who)} ${who === 'the Vales' ? 'take' : 'takes'} ${n2w(many)} places` : `${at(p)} changes hands`, `${cap(who)} paid half as much again as was ever spent on ${at(p)}, and got it, because nobody had been round to ask after it.${many > 1 ? ` ${cap(list(r.lost.filter(x => x !== p).slice(0, 2).map(at)))} went the same way.` : ' The windows were blue by breakfast.'}`)
  }
  if (r.won.length) {
    const p = r.won.slice().sort((a, b) => s.rate[b] - s.rate[a])[0]
    add(84 + r.won.length, 'won', p, r.won.length > 1 ? `${cap(n2w(r.won.length))} cold windows turn amber` : `${at(p)} comes over`, `The offer stood for a day and nobody on the far bank answered it. ${at(p)} in ${where(p)} opened this morning under new colours.`)
  }
  const mine = log.filter(l => l.kind === 3 && l.side === 0), his = log.filter(l => l.kind === 3 && l.side === 1)
  if (r.fires || mine.length) {
    const p = mine.length ? mine[mine.length - 1].p : -1, n = Math.max(r.fires, mine.length)
    add(76 + Math.min(10, n), 'fire', p, n > 1 ? `${cap(n2w(n))} fires in ${n2w(nights)} nights` : `Fire at ${p >= 0 ? at(p) : 'the works'}`, `Two floors lost${p >= 0 ? ` at ${at(p)}` : ''}. ${n > 1 ? 'The brigade asks owners to settle a quarrel before it reaches the curtains.' : 'Neighbours say there had been shouting on the stairs for days.'}`)
  }
  const i0 = A.inc[0], i1 = Z.inc[0], x = i0 > 0 ? i1 / i0 : 0
  if (x >= 1.5) add(60 + Math.min(18, x * 2), 'grew', -1, x >= 3 ? `The amber bank grows ${x >= 95 ? 'past all counting' : n2w(x < 12 ? Math.round(x) : Math.floor(x / 10) * 10) + 'fold'}` : x >= 1.9 ? 'Takings double while the owner is out' : 'Takings climb by half', `Every second now brings ${short(i1)}, against ${short(i0)} when the owner was last seen. ${pick(['Glaziers report they have run out of glass, and candle-makers have begun to ask what the world is coming to.', 'The lamplighters have asked for longer ladders, and for danger money, and have been given the ladders.', 'Pilots coming in from the sea say they can read by it, and have complained about the paper.'], d1)}`)
  let best = -1, up = -1
  for (let p = 0; p < N; p++) if (Z.own[p] === 0) { if (best < 0 || s.rate[p] > s.rate[best]) best = p; if (A.own[p] === 0 && Z.tier[p] > A.tier[p] && A.ty[p] === Z.ty[p] && (up < 0 || Z.tier[p] - A.tier[p] > Z.tier[up] - A.tier[up])) up = p }
  if (up >= 0) { const t = Z.tier[up] - A.tier[up]; add(44 + t, 'tier', up, `${at(up)} puts on ${t === 1 ? 'a floor' : n2w(t) + ' floors'}`, `The ${BIZ[s.ty[up]] || 'place'} in ${where(up)} ${t > 1 ? 'would not stop growing' : 'grew overnight'}. Runners raised it from their own purse, a landing at a time, and swept up after themselves.`) }
  if (best >= 0 && i1 > 0) { const q = s.rate[best] / i1; if (q > 0.12) add(36 + q * 20, 'best', best, `All roads lead to ${at(best)}`, `${cap(share(q))} of everything the amber bank earns now comes through one ${BIZ[s.ty[best]] || 'door'} in ${where(best)}. A friend would call that success. An insurer would call it something else.`) }
  if (his.length) { const p = his[his.length - 1].p; add(40 + Math.min(20, his.length * 3), 'hisfire', p, his.length > 1 ? `Smoke over the far bank, ${his.length > 12 ? 'again' : n2w(his.length) + ' times'}` : 'Smoke over the far bank', `${cap(surname(g.mogul))} ${have(g.mogul)} trouble in ${where(p)}. Places left to burn do not hold their value, as readers with money will know.`) }
  const hisB = log.filter(l => l.kind === 0 && l.side === 1)
  if (hisB.length >= 2 && rival >= 0) {
    const by = new Array(9).fill(0); for (const l of hisB) by[l.type]++
    const k = by.indexOf(Math.max(...by)), p = hisB[hisB.length - 1].p
    add(42 + Math.min(14, hisB.length), 'hebuilds', p, `${cap(surname(rival))} ${have(rival) === 'have' ? 'open' : 'opens'} ${hisB.length > 12 ? 'a whole street' : n2w(hisB.length) + ' new doors'}`, `Mostly ${BIZS[k]}, the latest in ${where(p)}. Both banks draw on the same crowd, and a crowd has only two feet.`)
  }
  const j0 = A.inc[1], j1 = Z.inc[1]
  if (rival >= 0 && j0 > 0 && j1 / j0 > 1.6 && j1 > i1 * 0.15) add(50, 'hegrows', -1, 'The cold lights spread', `${cap(surname(rival))} now ${rival === 2 ? 'take' : 'takes'} ${short(j1)} a second, up from ${short(j0)}. ${j1 > i1 ? 'That is more than anybody on this side of the river.' : 'It is still the smaller figure. It is not the smaller ambition.'}`)
  if (says('tunnel').length) add(70, 'secret', says('tunnel')[0].a, 'Workmen break through into nothing', 'A cellar wall gave way and behind it ran a passage, dry, tiled, and older than either bank, going under the river and out the other side.')
  if (says('square').length) add(70, 'secret', says('square')[0].a, 'A square where there was none', 'People have begun to stop by the old lamp, for no reason they can give. By midnight there was a man selling chestnuts.')
  if (says('lamp').length) add(58, 'secret', says('lamp')[0].a, 'Who lights the lamp?', `City Hall cannot say who owns the empty plot in ${where(says('lamp')[0].a)}, or who comes to light the lamp on it.`)
  if (says('toll').length) add(64, 'toll', -1, 'A toll on every honest door', `With five districts in hand, ${surname(rival)} ${have(rival)} begun to take a tenth of what this side earns, and calls it upkeep of the bridges.`)
  const reno = log.filter(l => l.kind === 4 && l.side === 1)
  if (reno.length > 1 && rival >= 0) add(30, 'reno', reno[reno.length - 1].p, `${cap(surname(rival))} ${rival === 2 ? 'change their minds' : 'thinks again'}`, `${cap(n2w(reno.length))} places on the far bank came down and went up as something else. ${cap(BIZS[reno[reno.length - 1].type])} are the fashion now, it seems.`)
  const steps = r.cards.reduce((a, b) => a + b, 0)
  if (steps > 4) add(24, 'runners', -1, 'In praise of the runners', `While others slept they stopped ${steps.toLocaleString('en-GB')} times to raise a floor or settle a quarrel. Not one has asked for the evening off.`)
  add(6, 'quiet', best, pick(['A quiet night, and a rich one', 'Nothing burned', 'The river behaves'], d1), 'Both banks kept their lamps lit and their doors open. The bridges carried who they always carry. This paper has seldom had less to report, or been happier about it.')
  add(3, 'weather', -1, pick(['Fog by the bridges', 'Clear over the hill', 'A wind from the harbour'], d1 * 7), `${pick(['Lamps were lit early.', 'Ferries ran by the bell.', 'Washing is not advised.'], d1 * 3)} The city glows on the underside of the cloud, more amber than last week.`)
  add(1, 'notice', -1, 'Lost and found', pick(['One glove, left on the second bridge. One umbrella, nobody has admitted to it.', 'A key that fits nothing. Apply at the desk.', 'A top hat, blue lining. The owner knows where to come.'], d1 * 5))

  pool.sort((a, b) => b.w - a.w)
  const lead = pool[0], stories: Story[] = [], seen = new Set([lead.tag])
  for (const x of pool) { if (stories.length === 3) break; if (seen.has(x.tag) || (lead.p >= 0 && x.p === lead.p)) continue; seen.add(x.tag); stories.push(x) }
  const h = districts(s), kept = r.earned + r.wasted > 0 ? r.wasted / (r.earned + r.wasted) : 0
  const figures: Edition['figures'] = [
    { name: 'Taken home', value: money(r.earned) },
    { name: 'Lost to full tills', value: money(r.wasted), note: kept > 0.02 ? share(kept) + ' of it' : undefined, bad: kept > 0.12 },
    { name: 'Floors raised', value: r.upgrades.toLocaleString('en-GB') },
  ]
  if (r.fires) figures.push({ name: 'Fires', value: String(r.fires), bad: true })
  if (r.won.length || r.lost.length) figures.push({ name: 'Places won and lost', value: `${r.won.length} and ${r.lost.length}`, bad: r.lost.length > r.won.length })
  figures.push({ name: 'Districts, yours and ' + (rival >= 0 ? 'theirs' : 'theirs'), value: `${h[0]} and ${h[1]}` })
  const deck = lead.tag === 'grew' || lead.tag === 'quiet' ? `${cap(money(r.earned))} taken in ${days === 1 ? 'a single day' : days.toLocaleString('en-GB') + ' days'}` : `While the owner was out: ${money(r.earned)} taken, ${r.fires ? n2w(r.fires) + (r.fires === 1 ? ' fire' : ' fires') : 'nothing burned'}`
  const tail = lead.tag === 'grew' || lead.tag === 'quiet' ? '' : ` Takings on this side came to ${money(r.earned)}${kept > 0.05 ? ', with ' + money(r.wasted) + ' more left lying in full tills' : ''}.`
  // names that begin with The lose their capital inside a sentence
  const mid = (t: string): string => t.replace(/([a-z,;] )The (?=[A-Z])/g, '$1the ')
  for (const x of stories) { x.head = mid(x.head); x.body = mid(x.body) }
  return { day: d1 + 1, edition: 'Morning edition', era: ERAS[g.era - 1], head: mid(lead.head), deck: mid(deck), body: mid(lead.body + tail), p: lead.p >= 0 ? lead.p : best, tag: lead.tag, who: lead.who ?? -1, stories, figures }
}
/** For the ledger, any time: today's page from the last days in the log. */
export function todays(g: Game, frames: Report['frames'], names: Names, back = 5): Edition {
  const s = g.s, to = s.t, from = Math.max(0, to - back * 240), d0 = Math.floor(from / 240)
  const L = s.log.filter(l => l.day >= d0), f = frames.length > 1 ? frames : [{ t: to, own: Array.from(s.own), ty: Array.from(s.ty), tier: Array.from(s.lv, l => (l / 10) | 0), inc: [income(s, 0), income(s, 1)] }]
  const e = edition(g, { from, to, earned: Math.max(0, income(s, 0)) * (to - from), wasted: 0, fires: L.filter(l => l.kind === 3 && l.side === 0).length, lost: L.filter(l => l.kind === 2 && l.side === 1).map(l => l.p), won: L.filter(l => l.kind === 2 && l.side === 0).map(l => l.p), built: L.filter(l => l.kind === 0 && l.side === 0).length, upgrades: L.filter(l => l.kind === 1 && l.side === 0).length, bestIncome: income(s, 0), cards: [], says: g.say.filter(x => x.t >= from), frames: f }, names)
  e.edition = 'Evening edition'; e.day = dayOf(g) + 1
  e.deck = `The city on day ${e.day.toLocaleString('en-GB')}`
  const h = districts(s)
  e.figures = [{ name: 'Earned every second', value: short(income(s, 0)) }, { name: 'And across the river', value: short(income(s, 1)) }, { name: 'Places, yours and theirs', value: `${s.cnt[0]} and ${s.cnt[1]}` }, { name: 'Districts, yours and theirs', value: `${h[0]} and ${h[1]}` }]
  return e
}
