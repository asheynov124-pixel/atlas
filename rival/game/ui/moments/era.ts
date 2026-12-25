// The turning of an age: what stays, under which charter, and then the whole city goes dark and comes back different.
import { el, isCalm, isWide, swap, clamp } from '../kit.ts'
import { type App, Layer, later, paint, money, count, price, cap } from './common.ts'
import { ERA_TEXT, CHARTER_TEXT } from './speak.ts'
import { nameOf } from './names.ts'
import * as S from '../../../core/solo.ts'
import * as E from '../../../core/engine.ts'
import { TITLE } from '../reasons.ts'
import { N } from '../../../core/map.ts'

const times = (x: number): string => (x < 10 ? x.toFixed(1).replace(/\.0$/, '') : Math.round(x).toLocaleString('en-GB'))
export const floors = (lv: number): string => { const n = Math.floor(lv / 10) + 1; return n === 1 ? 'one storey' : count(Math.min(n, 999)) + ' storeys' }
const ORD = ['first', 'second', 'third', 'fourth']

/** Best candidates for the place that crosses over, richest first. */
export function landmarks(app: App, n = 5): number[] { const s = app.game.s, a: number[] = []; for (let p = 0; p < N; p++) if (s.own[p] === 0 && s.ty[p] >= 0 && s.ty[p] !== 6) a.push(p); return a.sort((x, y) => s.inv[y] - s.inv[x]).slice(0, n) }

/** Three leaves of one paper, a signature, and the transformation. true when the age was turned. */
export async function eraTurn(app: App): Promise<boolean> {
  const g = app.game, L = new Layer('era', { label: 'The turning of an age' }), end = later<boolean>()
  const next = ERA_TEXT[g.era], old = ERA_TEXT[g.era - 1], picks = landmarks(app)
  let mark = picks[0] ?? -1, charter = 0, leaf = 0
  const page = el('article.act.paper'), shut = (): void => end.done(false)
  L.el.append(el('div.veil'), el('div.table', page))
  L.onescape = () => { if (leaf > 0) turn(leaf - 1); else shut() }
  const foot = (a: HTMLElement, back: string, onback: () => void): HTMLElement => el('footer', el('button.quietly', { onclick: onback }, back), a)
  const next_ = (t: string): HTMLElement => el('button.btn.ox', { onclick: () => turn(leaf + 1) }, t)
  function turn(i: number): void {
    leaf = i; app.sound('page')
    const body = i === 0 ? first() : i === 1 ? second() : third()
    page.classList.remove('leaf'); void page.offsetHeight; swap(page, el('p.folio', ['One', 'Two', 'Three'][i] + ' of three'), ...body); page.classList.add('leaf')
    ;(page.parentElement as HTMLElement).scrollTop = 0
    if (i === 1) shoot()
  }
  function first(): HTMLElement[] {
    const mult = S.legacyFor(g), all = S.legacyMult(g) * mult
    return [
      el('p.kick', `The ${ORD[g.era - 1]} age is over`), el('h1', next.name), el('p.prose', next.text),
      el('ul.changes', next.changes.map(x => el('li', x))),
      el('div.ledger2', el('div', el('h3', 'Stays'), el('p', 'Every address you own, its trade, and one place with all its floors.')), el('div', el('h3', 'Goes'), el('p', `The money in hand, and the storeys. Most places start again from the foundations.`))),
      el('p.mult', el('b.num', '\u00d7' + times(mult)), el('span', `Everything you earn from now on, because you took ${money(g.s.earn[0])} in ${old.name}.` + (g.legacy.length ? ` With the ages before it, ${times(all)} times.` : ''))),
      foot(next_('Choose what stays'), 'Not yet', shut)]
  }
  let plates: [number, HTMLCanvasElement][] = []
  function shoot(): void { requestAnimationFrame(() => { for (const [p, c] of plates) try { app.view.photo(p, c); c.classList.add('dry') } catch { /* the name will do */ } }) }
  function second(): HTMLElement[] {
    plates = []
    const big = el<HTMLCanvasElement>('canvas.plate2', { width: 720, height: 460, 'aria-hidden': 'true' }), name = el('h2'), about = el('p.soft')
    const strip = el('div.contact', { role: 'radiogroup', 'aria-label': 'Places' }, picks.map(p => {
      const c = el<HTMLCanvasElement>('canvas', { width: 180, height: 180 }); plates.push([p, c])
      return el('button', { role: 'radio', 'data-p': p, 'aria-label': nameOf(g, p), onclick: () => { mark = p; app.sound('tick'); show(); try { app.view.photo(mark, big) } catch { /* no picture */ } } }, c)
    }))
    const show = (): void => { name.textContent = nameOf(g, mark); about.textContent = `${TITLE[g.s.ty[mark]]}, ${floors(g.s.lv[mark])}. ${money(g.s.rate[mark])} a second.`; for (const b of Array.from(strip.children) as HTMLElement[]) { const on = +b.dataset.p! === mark; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)) } }
    show(); plates.push([mark, big])
    return [el('h1.small', 'One place crosses over'), el('p.prose', 'It keeps its floors, up to a point, and nobody can ever take it from you.'),
      el('figure.print', big, el('figcaption', name, about)), strip,
      foot(next_('Keep this one'), 'Back', () => turn(0))]
  }
  function third(): HTMLElement[] {
    const rows = el('div.charters', { role: 'radiogroup', 'aria-label': 'Charter' }, CHARTER_TEXT.map((c, i) => el('button', { role: 'radio', 'data-i': i, onclick: () => { charter = i; app.sound('tick'); show() } }, el('i.ring', { 'aria-hidden': 'true' }), el('span', el('b', c.name), el('em', c.line), el('span.does', c.does)))))
    const show = (): void => { for (const b of Array.from(rows.children) as HTMLElement[]) { const on = +b.dataset.i! === charter; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)) } }
    show()
    return [el('h1.small', 'Under which charter?'), el('p.prose', 'It can be changed again after thirty days.'), rows, sign(), foot(el('span'), 'Back', () => turn(1))]
  }
  // press and hold: the signature writes itself, and that is the point of no return
  function sign(): HTMLElement {
    const ink = 'M8 40C22 8 34 6 30 26 27 42 14 52 12 44 10 34 44 22 52 26 60 30 44 44 50 46 58 48 68 28 74 28 80 28 70 46 78 45 86 44 92 30 98 29 106 28 94 47 104 46 114 45 122 26 130 14 136 5 126 4 122 20 118 38 122 50 132 44 142 38 148 30 156 30 164 30 150 48 162 46 184 42 210 34 252 37'
    const b = el('button.sign', { 'aria-label': 'Hold to sign, and turn the city over' }); b.innerHTML = `<svg viewBox="0 0 264 58" aria-hidden="true"><path class="base" d="M2 52H262"/><path class="ink" pathLength="100" d="${ink}"/></svg><span>Hold here to sign</span>`
    const path = b.querySelector('.ink') as SVGPathElement; let k = 0, on = false, last = 0, done = false
    const step = (t: number): void => { if (done) return; const dt = last ? Math.min(60, t - last) : 16; last = t; k = clamp(k + (on ? dt / 1150 : -dt / 500), 0, 1); path.style.strokeDashoffset = String(100 - k * 100); if (k >= 1) { done = true; app.sound('card'); setTimeout(() => end.done(true), 260); return } if (on || k > 0) requestAnimationFrame(step); else last = 0 }
    const down = (e: Event): void => { e.preventDefault(); if (on) return; on = true; last = 0; app.sound('tick'); requestAnimationFrame(step) }, up = (): void => { on = false }
    b.addEventListener('pointerdown', down); for (const n of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) b.addEventListener(n, up)
    b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') down(e) }); b.addEventListener('keyup', up); b.addEventListener('contextmenu', e => e.preventDefault())
    return b
  }
  turn(0); await paint(); page.classList.add('down')
  let ok = await end.p
  if (!ok) { app.sound('close'); await L.close(420); return false }
  // the shot
  page.classList.remove('down'); page.classList.add('gone')
  const lid = el('div.lid', el('i.a'), el('i.b')); L.el.appendChild(lid); await paint(); L.el.classList.add('dusk2'); app.sound('lamp')
  app.view.overlay(null); app.view.select(-1); app.view.flyOver({ ms: isCalm() ? 0 : 1500 })
  await L.wait(isCalm() ? 500 : 1700)
  const no = app.do.turnEra(mark, charter)
  if (no) { await L.close(500); return false }
  ok = true
  const card = el('div.agecard', el('p', `The ${ORD[g.era - 1]} age`), el('h1', next.name), el('p.sh', next.short)); L.el.appendChild(card); await paint(); card.classList.add('in')
  await L.wait(isCalm() ? 1200 : 2300)
  L.el.classList.add('dawn')
  await L.wait(isCalm() ? 800 : 3000)
  card.classList.add('out')
  await L.close(900)
  return ok
}

/** The slip that says what the next age asks for, and what it will be worth. */
export async function eraPreview(app: App): Promise<void> {
  const g = app.game, L = new Layer('era.ask', { label: 'The next age' }), end = later<void>(), shut = (): void => end.done()
  L.onescape = shut
  if (g.era > 3) { await L.close(0); return }
  const next = ERA_TEXT[g.era], gate = S.GATES[g.era - 1], e = g.s.earn[0], need = g.era * 2, won = Math.min(need, g.beaten), inc = E.income(g.s, 0)
  const wait = e < gate && inc > 0 ? (gate - e) / inc : 0
  const row = (name: string, now: string, k: number, small: string): HTMLElement => el('div.ask', el('p', el('b', name), el('span.num', now)), el('i.rule', el('i', { style: `width:${(clamp(k, 0, 1) * 100).toFixed(1)}%` })), el('p.soft', small))
  const page = el('article.act.paper',
    el('p.kick', 'Not yet'), el('h1', next.name), el('p.prose', next.short), el('ul.changes', next.changes.map(x => el('li', x))),
    row('Money taken in this age', `${money(e)} of ${money(gate)}`, Math.log10(1 + e) / Math.log10(1 + gate), e >= gate ? 'Done.' : wait > 0 && wait < 86400 * 60 ? `About ${span2(wait)} more at today\u2019s pace.` : 'It grows faster than it looks.'),
    row('Rivals sent home', `${count(won)} of ${count(need)}`, won / need, won >= need ? 'Done.' : `Or take ${money(gate * 30)}, and the city will not ask about them.`),
    el('p.mult', el('b.num', '\u00d7' + times(e >= gate ? S.legacyFor(g) : 3)), el('span', e >= gate ? 'is what everything will earn afterwards, if you turned the page now. The more you take first, the more it is.' : 'at least, on everything you earn afterwards. The more you take first, the more it is.')),
    el('footer', el('button.btn.plain', { onclick: shut }, 'Put it down')))
  L.el.append(el('div.veil', { onclick: shut }), el('div.table', { onclick: (ev: Event) => { if (ev.target === ev.currentTarget) shut() } }, page))
  app.sound('page'); await paint(); page.classList.add('leaf', 'down')
  await end.p; app.sound('close'); await L.close(400)
  void price; void isWide
}
function span2(sec: number): string { const m = sec / 60; return m < 90 ? count(Math.max(1, Math.round(m))) + (Math.round(m) === 1 ? ' minute' : ' minutes') : m < 60 * 36 ? count(Math.round(m / 60)) + ' hours' : count(Math.round(m / 1440)) + ' days' }
