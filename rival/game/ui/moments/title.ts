// The title over the living city. The first touch both begins and lets the sound in.
import { el, markup, isCalm } from '../kit.ts'
import { type App, Layer, later, money, paint } from './common.ts'
import { titleMark } from './lettering.ts'
import { income } from '../../../core/engine.ts'
import { dayOf } from '../../../core/solo.ts'

/** Shows the title and resolves the moment the player has begun (the mark is still dissolving over the city). */
export async function title(app: App, o: { returning?: boolean } = {}): Promise<void> {
  const g = app.game, back = o.returning ?? g.s.t > 60
  const L = new Layer('title', { label: 'Half the City' }), end = later<void>()
  const mark = el('div.mark', markup(titleMark()))
  const begin = el('button.begin', el('span', back ? 'Return to the city' : 'Begin'))
  const rate = income(g.s, 0)
  const line = back ? el('p.where', `Day ${dayOf(g).toLocaleString('en-GB')}. ${money(g.s.cash[0])} in hand${rate > 0 ? `, ${money(rate)} more every second` : ''}.`) : el('p.where', 'Two of you want it. There is one river.')
  L.el.append(el('div.dusk'), mark, el('div.foot', begin, line))
  const go = (): void => end.done()
  L.el.addEventListener('click', go)
  const key = (e: KeyboardEvent): void => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } }
  addEventListener('keydown', key)
  try { app.view.flyOver({ ms: 0 }) } catch { /* a city still being built */ }
  await paint(); L.el.classList.add('lit'); begin.focus({ preventScroll: true })
  await end.p
  removeEventListener('keydown', key)
  app.sound(back ? 'open' : 'lamp')
  L.el.classList.add('gone')
  void L.close(isCalm() ? 200 : 900)
}
