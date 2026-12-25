// The city's paper. frontPage() prints an Edition on newsprint; openPaper() lays it on the table on its own (the ledger uses this).
import { el, markup, isCalm } from '../kit.ts'
import { type App, Layer, later, paint, count, cap } from './common.ts'
import { type Edition, edition, todays } from './press.ts'
import { nameOf } from './names.ts'
export { edition, todays, type Edition }

export const names = { place: (g: App['game'], p: number): string => nameOf(g, p) }
/** A street lantern, cut in wood, for the masthead. */
export const LANTERN = '<svg viewBox="0 0 40 60" class="lantern" aria-hidden="true"><path d="M20 1.500V6M14.500 9.500C15.500 7 17.500 6 20 6S24.500 7 25.500 9.500L28 13H12ZM10 13H30V15.200H10ZM12 17 15 45H25L28 17Z" fill="currentColor"/><path d="M14.300 19 16.700 43H19.200V19ZM20.800 19V43H23.300L25.700 19Z" class="glow"/><path d="M20 24.500C22.600 28.500 23.600 31 23.600 33.600 23.600 36 22 37.600 20 37.600S16.400 36 16.400 33.600C16.400 31 17.400 28.500 20 24.500Z" fill="currentColor"/><path d="M20 30C21.300 32 21.800 33.300 21.800 34.500 21.800 35.700 21 36.500 20 36.500S18.200 35.700 18.200 34.500C18.200 33.300 18.700 32 20 30Z" class="glow"/><path d="M12.500 45H27.500V47.500H12.500ZM16 47.500H24L22 52H18ZM19 52H21V59H19Z" fill="currentColor"/></svg>'

function story(s: { head: string; body: string }, cls = ''): HTMLElement { return el('article.st' + (cls ? '.' + cls : ''), el('h3', s.head), el('p', s.body)) }
/** The printed page. The photograph is taken after the page is in the document: call the returned `expose()`. */
export function frontPage(app: App, e: Edition, o: { foot?: HTMLElement | null } = {}): HTMLElement & { expose(): void } {
  const photo = el<HTMLCanvasElement>('canvas.plate', { width: 640, height: 400, 'aria-hidden': 'true' })
  const day = cap(count(e.day)), when = e.day < 100 ? 'Day ' + day.toLowerCase() : 'Day ' + e.day.toLocaleString('en-GB')
  const page: any = el('article.press', { 'aria-label': 'The Lantern, ' + e.edition },
    el('header.mast', el('p.ear.l', 'Printed', el('br'), 'on both', el('br'), 'banks'), el('h1', el('span', 'The '), markup(LANTERN), el('span', 'Lantern')), el('p.ear.r', 'Late', el('br'), 'city', el('br'), 'final')),
    el('p.dateline', el('span', when), el('span', e.edition), el('span', e.era)),
    el('h2.head', e.head),
    el('p.deck', e.deck),
    el('div.lead' + (e.p < 0 ? '.bare' : ''),
      e.p >= 0 ? el('figure', el('div.shot', photo), el('figcaption', nameOf(app.game, e.p) + ', last night')) : null,
      el('p.body', e.body)),
    el('div.cols', e.stories.map(s => story(s))),
    el('table.figs', el('caption', 'The night in figures'), el('tbody', e.figures.map(f => el('tr' + (f.bad ? '.bad' : ''), el('th', { scope: 'row' }, f.name), el('td', f.value, f.note ? el('small', f.note) : null))))),
    o.foot || null)
  page.expose = () => { if (e.p >= 0) try { app.view.photo(e.p, photo); photo.classList.add('dry') } catch { (photo.closest('figure') as HTMLElement).hidden = true } }
  return page
}
/** Today's paper, on its own. Resolves when it is put away. */
export async function openPaper(app: App, frames = app.throughTime()): Promise<void> {
  const L = new Layer('desk', { label: 'The Lantern' }), end = later<void>()
  const page = frontPage(app, todays(app.game, frames, names))
  const shut = (): void => end.done()
  L.el.append(el('div.veil', { onclick: shut }), el('div.table', { onclick: (e: Event) => { if (e.target === e.currentTarget) shut() } }, page, el('div.under', el('button.word', { onclick: shut }, 'Put it down'))))
  L.onescape = shut
  app.sound('page')
  await paint(); page.expose(); page.classList.add('down')
  await end.p
  app.sound('close')
  await L.close(isCalm() ? 150 : 420)
}
