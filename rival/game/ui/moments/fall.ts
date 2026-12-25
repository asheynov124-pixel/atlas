// A rival falls: the lamp behind the portrait goes out, the last words stay, and the doors stand open.
import { el, markup, isCalm, isWide } from '../kit.ts'
import { type App, Layer, later, paint, subtitle, price, count, cap, inout } from './common.ts'
import { portrait, rivalName, rivalShort, say, districtName } from './speak.ts'
import { nameOf } from './names.ts'
import { arrival } from './firstrun.ts'
import type { Memory } from '../../../core/solo.ts'
import * as E from '../../../core/engine.ts'
import { MANY } from '../reasons.ts'
import { N } from '../../../core/map.ts'

/** The place left behind that is worth most and can be bought today, or -1. */
export function bestLeft(app: App): number {
  const s = app.game.s; let b = -1
  for (let p = 0; p < N; p++) if (s.own[p] === 1 && E.takeable(s, 0, p) && (b < 0 || s.inv[p] > s.inv[b])) b = p
  return b
}
const HOW = (m: string, x: Memory | undefined): string => !x ? '' : x.how === 1 ? `You bought ${m} out, one door at a time.` : x.how === 2 ? `The fires did it. Nobody on that side came with water.` : `You earned more than ${m} in five districts, three days running.`

/** how: 0 out-earned, 1 bought out, 2 neglect. Resolves when the player goes back to the city. */
export async function rivalFalls(app: App, mogul: number, how: number): Promise<void> {
  const g = app.game, L = new Layer('fall', { label: rivalName(mogul) + ' is finished' }), end = later<number>()
  const m = g.mem.filter(x => x.mogul === mogul).pop(), who = rivalName(mogul), short = rivalShort(mogul).replace(/^The /, 'the ')
  const words = say(app, 'defeat', mogul, m ? m.type : -1, m ? m.district : -1)
  let left = 0; for (let p = 0; p < N; p++) if (g.s.own[p] === 1) left++
  const days = Math.max(0, Math.round((g.arrive - g.s.t) / E.DAY))
  L.onescape = () => { L.skip(); end.done(-1) }
  L.el.addEventListener('click', () => L.nudge())
  const face = el('div.oval.big', markup(portrait(mogul))), quote = subtitle(words, 'last')
  L.el.append(el('div.dark'), el('div.stand', face, quote))
  app.view.select(-1); app.view.overlay(null); app.view.flyOver({ ms: isCalm() ? 0 : 1600 })
  await paint(); L.el.classList.add('s1'); app.sound('defeat')
  await L.wait(2100 + words.length * 46)
  // the light behind goes, and across the river the windows with it
  L.el.classList.add('s2'); app.sound('close')
  await L.wait(isCalm() ? 500 : 1500)
  L.resume()
  const best = bestLeft(app), plural = /Twins/.test(who)
  const slip = el('article.notice-of.paper',
    el('p.kick', 'Day ' + ((m ? m.day : Math.floor(g.s.t / E.DAY)) + 1).toLocaleString('en-GB')),
    el('h2', `${who} ${plural ? 'are' : 'is'} finished`),
    el('p.lede', HOW(short, m || { how } as Memory)),
    left ? el('div.keys', el('b.num', String(left)), el('p', left === 1 ? 'door on the far bank stands unwatched' : 'doors on the far bank stand unwatched', el('i', days > 0 ? ` for ${count(days)} ${days === 1 ? 'day' : 'days'}` : '')), el('p.soft', 'Nobody visits them now. A place that has been left alone for a day can be bought, if more of its neighbours are yours than not.')) : null,
    m ? el('p.soft.mem', `The next one will have heard about your ${MANY[m.type] || 'places'} in ${districtName(m.district)}.`) : null,
    el('div.pair', best >= 0 ? el('button.btn.ox', { onclick: () => end.done(best) }, 'Take me to the best one') : null, el('button.btn.plain', { onclick: () => end.done(-1) }, 'Back to the city')),
    best >= 0 ? el('p.soft.tiny', `${nameOf(g, best)}, for ${price(E.takePrice(g.s, best))}`) : null)
  L.el.appendChild(slip); await paint(); slip.classList.add('in'); app.sound('page')
  const go = await end.p
  if (go >= 0) app.view.flyTo(go, { ms: 1100, pad: { t: 110, r: 0, b: isWide() ? 40 : 320, l: 0 } })
  await L.close(480)
  if (go >= 0) app.view.select(go)
  void cap; void inout
}
/** The next one, who has asked around. */
export function successorArrives(app: App, x: { who: number; key: string; a: number; b: number; t?: number }): Promise<void> { return arrival(app, x) }
