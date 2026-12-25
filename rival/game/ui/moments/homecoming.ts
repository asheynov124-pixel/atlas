// Coming home. The hours run past over the real city, somebody has a remark, and the morning paper has all of it.
import { el, markup, isCalm, isWide } from '../kit.ts'
import { type App, Layer, later, paint, hours, fig, money, clockFace, clockTime, subtitle, inout, cap } from './common.ts'
import { edition, frontPage, names } from './newspaper.ts'
import { advise, type Advice } from './advice.ts'
import { portrait, returnLine, rivalName } from './speak.ts'
import { nameOf } from './names.ts'
import type { Report } from '../../types.ts'

export interface Homecoming { fixed: boolean; advice: Advice | null }
/** Before the first runner walks a neighbour empties the tills (MINDED in core/solo.ts). Say so, or the money looks like magic. */
const minded = (app: App, r: Report): string => r.earned <= 0 ? '' : r.says.some(x => x.key === 'runner-alone' && x.b === 1) ? 'A neighbour minded your tills until your runner set out' : app.mode === 'city' && !app.game.s.run[0].length ? 'A neighbour emptied your tills for you' : ''
const SLIP = 600 // seconds; shorter than this is not worth a newspaper
export async function homecoming(app: App, r: Report): Promise<Homecoming> { return r.to - r.from < SLIP ? slip(app, r) : lapse(app, r) }

/** A small receipt: gone for a few minutes. */
async function slip(app: App, r: Report): Promise<Homecoming> {
  const L = new Layer('receipt', { label: 'While you were out', quiet: true }), end = later<void>()
  const s = el('button.stub.paper', { onclick: () => end.done(), 'aria-label': 'Put away' },
    el('span.gone', cap(hours(r.to - r.from)) + ' away'), el('b', money(r.earned)), el('span.soft', r.wasted > r.earned * 0.03 ? money(r.wasted) + ' more was lost to full tills' : minded(app, r) || 'taken while you were out'),
    r.lost.length ? el('span.bad', nameOf(app.game, r.lost[0]) + ' was taken from you') : r.fires ? el('span.bad', 'There was a fire') : null)
  L.el.classList.add('quiet'); L.el.appendChild(s)
  await paint(); s.classList.add('down'); app.sound('page')
  await Promise.race([end.p, new Promise(res => setTimeout(res, 7000))])
  await L.close(320)
  return { fixed: false, advice: null }
}

async function lapse(app: App, r: Report): Promise<Homecoming> {
  const g = app.game, away = r.to - r.from, F = r.frames, n = F.length - 1
  const L = new Layer('home', { label: 'While you were away' })
  const now = new Date(), then = new Date(now.getTime() - away * 1000), m0 = then.getHours() * 60 + then.getMinutes()
  const face = clockFace(), figure = el('b'), unit = el('i'), day = el('span.num'), times = el('p.times', el('span', clockTime(then)))
  const share = el('i'), captions = el('div.caps')
  const top = el('header.gone', el('div.dial', face.el), el('p.small', 'You were away'), el('h1', hours(away)), times)
  const bot = el('footer.sum', el('p.small', 'Day ', day), el('p.fig.num', figure, ' ', unit), el('p.small.tk', 'taken'), minded(app, r) ? el('p.small', minded(app, r)) : null, el('div.tide', share))
  const skip = el('button.word.skip', { onclick: (e: Event) => { e.stopPropagation(); L.skip() } }, 'Skip')
  L.el.append(el('div.scrim'), captions, top, bot, skip)
  L.el.addEventListener('click', () => L.nudge())
  L.onescape = () => L.skip()
  // what to call out over the roofs as it happens
  const calls: { f: number; p: number; text: string; bad: boolean }[] = []
  for (let i = 1; i <= n && calls.length < 40; i++) for (const p of r.lost.concat(r.won)) if (F[i].own[p] !== F[i - 1].own[p] && F[i].own[p] >= 0) calls.push({ f: i, p, text: F[i].own[p] === 0 ? nameOf(g, p) + ' is yours' : nameOf(g, p) + ' is lost', bad: F[i].own[p] === 1 })
  for (const x of r.says) if (x.key === 'defeat' || x.key === 'arrive' || x.key === 'arrive-memory') { const i = F.findIndex(f => f.t >= x.t); if (i > 0) calls.push({ f: i, p: -1, text: rivalName(x.who) + (x.key === 'defeat' ? ' is finished' : ' comes to town'), bad: x.key !== 'defeat' }) }
  const areas = [0]; for (let i = 1; i <= n; i++) areas.push(areas[i - 1] + (F[i].inc[0] + F[i - 1].inc[0]) / 2)
  const total = areas[n] || 1
  let shown = -1, text = 0
  const show = (k: number): void => {
    const x = k * n, i = Math.min(n, Math.floor(x)), u = x - i, j = Math.min(n, i + 1)
    if (i !== shown) {
      for (let q = shown + 1; q <= i; q++) for (const c of calls) if (c.f === q) callout(app, captions, c.p, c.text, c.bad)
      shown = i; app.view.replay(F[i]); if (i % 4 === 0) app.sound('tick', i / n)
    }
    face.set(m0 + k * (away / 60))
    const t = performance.now()
    if (t - text > 55 || k === 1) {
      text = t
      const v = fig(r.earned * ((areas[i] + (areas[j] - areas[i]) * u) / total))
      figure.textContent = v[0]; unit.textContent = v[1]
      day.textContent = (Math.floor((r.from + k * away) / 240) + 1).toLocaleString('en-GB')
      const a = F[i].inc[0], b = F[i].inc[1]; share.style.width = ((a / Math.max(1e-9, a + b)) * 100).toFixed(1) + '%'
    }
  }
  app.view.select(-1); app.view.overlay(null); app.view.flyOver({ ms: isCalm() ? 0 : 1400 })
  show(0); await paint(); L.el.classList.add('s1'); app.sound('open')
  await L.wait(1100)
  const ms = Math.min(10500, 6500 + n * 90)
  // the hours start slowly, race, and settle on this morning
  await L.run(isCalm() ? 2400 : ms, k => show(inout(k) * 0.55 + k * 0.45))
  show(1); app.view.replay(null)
  times.append(el('i', ' to '), el('span', clockTime(now))); L.el.classList.add('s2'); app.sound('lamp')
  await L.wait(1500)
  // somebody noticed
  const line = returnLine(g, r)
  if (line && !L.skipped) {
    L.el.classList.add('s3'); await L.wait(520)
    const who = el('div.remark', markup(portrait(line.who)), el('div', subtitle(line.text), el('p.by', rivalName(line.who))))
    L.el.appendChild(who); await paint(); who.classList.add('in'); app.sound('letter')
    await L.wait(1700 + line.text.length * 42)
    who.classList.add('out')
    await L.wait(320)
  }
  L.resume(); L.el.classList.add('s4')
  // the paper
  const end = later<boolean>(), tip = advise(g)
  const fixed = el('p.fixed', { hidden: true })
  const foot = el('aside.note' + (tip ? '' : '.fine'), tip ? el('p', tip.line) : el('p', 'Nothing is leaking worth the walk. Enjoy the view.'),
    tip ? el('button.btn.ox', { onclick: (e: MouseEvent) => {
      const b = e.currentTarget as HTMLButtonElement, no = tip.apply(app)
      if (no) { app.sound('deny'); fixed.textContent = cap(no) + '.'; fixed.hidden = false; return }
      b.replaceWith(el('span.stamp', 'Done')); app.sound('take'); setTimeout(() => end.done(true), isCalm() ? 500 : 950)
    } }, tip.button) : null, fixed)
  const page = frontPage(app, edition(g, r, names))
  const go = (): void => end.done(false)
  L.el.append(el('div.table.docked', page), el('div.dock', foot, el('button.word', { onclick: go }, 'To the city')))
  L.onescape = go
  await paint(); page.expose(); page.classList.add('down'); L.el.classList.add('s5'); app.sound('headline')
  const ok = await end.p
  if (ok && tip) app.view.flyTo(tip.plots[0], { ms: 900, pad: { t: 120, r: 0, b: isWide() ? 0 : 120, l: 0 } })
  app.sound('close')
  await L.close(isCalm() ? 160 : 460)
  return { fixed: ok, advice: tip }
}
/** A few words over a roof, gone in a moment. Without a place they stand in the sky. */
export function callout(app: App, into: HTMLElement, p: number, text: string, bad = false): void {
  const c = el('p.call' + (bad ? '.bad' : ''), el('span', text))
  if (p >= 0) { const a = app.view.anchor(p); if (!a.on) return; c.style.left = Math.max(84, Math.min(innerWidth - 84, a.x)) + 'px'; c.style.top = Math.max(innerHeight * 0.3, a.y) + 'px' } else { c.classList.add('sky') }
  for (const o of Array.from(into.children)) if (p < 0 && o.classList.contains('sky')) o.remove()
  into.appendChild(c); setTimeout(() => c.remove(), 1900)
}
