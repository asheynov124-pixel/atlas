// The first minutes: nobody explains anything, one place at a time simply asks to be touched.
// The everyday interface keeps doing the work (taps, deeds, routes); this only lights the next thing and says one line about it.
import { el, markup, isCalm, isWide } from '../kit.ts'
import { type App, Layer, later, paint, price, style, host, subtitle } from './common.ts'
import { portrait, rivalName, epithet, say, castOf } from './speak.ts'
import { nameOf, district } from './names.ts'
import type { UI } from '../ui.ts'
import * as S from '../../../core/solo.ts'
import * as E from '../../../core/engine.ts'
import { N, HOME } from '../../../core/map.ts'
import type { Game } from '../../types.ts'

/** People who live or stop within two streets of a plot. */
export function peopleNear(g: Game, p: number): number { const { ballI, ball } = g.s.map; let x = g.s.P[p]; for (let i = ballI[p]; i < ballI[p + 1]; i++) if (ball[i] !== p) x += g.s.P[ball[i]]; return Math.round(x) }
/** What would the whole street earn more, a second, if this stood here? */
const worth = (g: Game, p: number, k: number): number => S.preview(g, p, k, 1).reduce((a, x) => a + x[1], 0)
function free(g: Game): number[] { const a: number[] = []; for (let p = 0; p < N; p++) if (!S.canBuy(g, p)) a.push(p); return a }

interface Lit { p: number; text: string; sub?: string }
interface Step { key: string; line: string | ((g: Game) => string); show(g: Game): Lit[] | HTMLElement | null; done(g: Game): boolean; ready?(g: Game): boolean }
export interface FirstRun { done: Promise<void>; stop(): void }

/** Starts the lessons (or picks them up where they stopped) and resolves when the last is learned. Safe to call on any city: it ends at once on a grown one. */
export function firstRun(app: App, ui?: UI): FirstRun {
  style()
  const end = later<void>(), g0 = app.game
  const root = el('div.coach', { 'aria-live': 'polite' }); host().appendChild(root)
  const hinted = (ui as any)?.hinted as Record<string, number> | undefined
  if (hinted) for (const k of ['collect', 'build', 'runners']) hinted[k] = 1 // said here instead
  let pair: number[] = [], at = -1, stopped = false, last: Element[] = [], shown = '', quiet = 0, since = 0
  const count = (g: Game): number => g.s.cnt[0]
  const cafe = (g: Game): number => { let b = -1, v = 0; for (const p of free(g)) { const x = worth(g, p, 2) / S.buildCost(g, p, 2); if (x > v) { v = x; b = p } } return b }
  const steps: Step[] = [ // `at` is where the one being taught points
    { key: 'tap', line: 'Tap your kiosk to empty the till.', show: () => [{ p: HOME[0], text: '' }], done: g => g.s.earn[0] > 0, ready: g => E.peekTill(g.s, HOME[0], app.now) > 1 },
    { key: 'buy', line: 'Dark ground next door. Make it yours.', ready: g => free(g).some(p => S.buildCost(g, p, 0) <= g.s.cash[0]),
      show: g => { if (at < 0 || S.canBuy(g, at)) { let v = 0; at = -1; for (const p of free(g)) { const c = S.buildCost(g, p, 0); if (c <= g.s.cash[0]) { const x = worth(g, p, 0); if (x > v) { v = x; at = p } } } } return at < 0 ? null : [{ p: at, text: price(S.buildCost(g, at, 0)) }] }, done: g => count(g) >= 2 },
    { key: 'choose', line: 'A busy corner costs more. A quiet one leaves money over.',
      ready: g => { const [a, b] = two(g); return a >= 0 && b >= 0 && g.s.cash[0] >= S.buildCost(g, a, 0) },
      show: g => { if (pair.length !== 2 || pair.some(p => S.canBuy(g, p))) pair = two(g); return pair.some(p => p < 0) ? null : pair.map((p, i) => ({ p, text: peopleNear(g, p) + ' people', sub: (i ? 'quiet, ' : 'busy, ') + price(S.buildCost(g, p, 0)) })) }, done: g => count(g) >= 3 },
    { key: 'cafe', line: g => (g.s.cash[0] >= S.buildCost(g, at, 2) ? 'Your first café. It wants people, and no other café beside it.' : 'Save up for a café here. Every bright lamp is money waiting for you.'),
      ready: g => { if (!S.unlocked(g, 2)) return false; if (at < 0 || S.canBuy(g, at)) at = cafe(g); return at >= 0 },
      show: g => (at < 0 || S.canBuy(g, at) ? null : [{ p: at, text: 'Café', sub: price(S.buildCost(g, at, 2)) }]), done: g => { for (let p = 0; p < N; p++) if (g.s.own[p] === 0 && g.s.ty[p] === 2) return true; return false } },
    { key: 'runner', line: 'Somebody wants to do the rounds for you. Open Runners.', ready: g => S.runners(g) > 0,
      show: () => (ui ? (ui.hud as any).doors?.runners || null : null), done: g => !!g.s.run[0][0] && g.s.run[0][0].stops.length > 1 },
  ]
  // the busiest and the quietest plot a kiosk would pay for
  function two(g: Game): number[] {
    const a = free(g).map(p => [p, peopleNear(g, p), S.buildCost(g, p, 0)]); if (a.length < 2) return [-1, -1]
    const hi = a.slice().sort((x, y) => y[1] - x[1] || x[2] - y[2])[0], far = (p: number): number => Math.hypot(p % 12 - hi[0] % 12, ((p / 12) | 0) - ((hi[0] / 12) | 0)), lo = a.filter(x => x[2] < hi[2] && x[0] !== hi[0]).sort((x, y) => x[2] - y[2] || far(x[0]) - far(y[0]))[0]
    return [hi[0], lo ? lo[0] : -1]
  }
  const idle: { inv: number; panel: unknown; t: number } = { inv: 0, panel: null, t: 0 }
  const grown = (): boolean => app.game.era > 1 || app.game.s.t > 3600
  let i = app.game.flags.lesson || 0
  const quit = (): void => { if (stopped) return; stopped = true; root.classList.remove('in'); setTimeout(() => root.remove(), 500); end.done() }
  const clear = (): void => { if (!shown) return; shown = ''; const old = last; last = []; for (const e of old) e.classList.add('off'); setTimeout(() => { for (const e of old) e.remove() }, 420) }
  let told = '', toldAt = 0, flown = '', lost = 0, savedUp = false; let spots: { p: number; el: HTMLElement }[] = [], door: HTMLElement | null = null
  function light(s: Step, x: Lit[] | HTMLElement): void {
    clear(); shown = s.key; spots = []; door = null; told = typeof s.line === 'string' ? s.line : s.line(app.game); toldAt = performance.now()
    const say = el('p.lesson', el('span', told))
    if (Array.isArray(x)) {
      for (const l of x) {
        const e = el('div.spot', markup('<svg viewBox="-60 -32 120 64" aria-hidden="true"><ellipse class="a" rx="30" ry="15"/><ellipse class="b" rx="30" ry="15"/><ellipse class="b two" rx="30" ry="15"/></svg>'), l.text ? el('div.flag', el('b', l.text), l.sub ? el('i', l.sub) : null) : null)
        spots.push({ p: l.p, el: e }); root.appendChild(e); last.push(e)
      }
      const kiosk = s.key === 'tap'
      // stand where every lit place fits: over the plot nearest to their middle
      const c = x.map(l => [l.p % 12, (l.p / 12) | 0]), mx = c.reduce((a, q) => a + q[0], 0) / c.length, my = c.reduce((a, q) => a + q[1], 0) / c.length
      const wide = Math.max(...c.map(q => Math.hypot(q[0] - mx, q[1] - my)))
      // the camera is moved once for each lesson, and again only when what it speaks of has gone out of sight
      if (flown !== s.key || !x.some(l => inSight(l.p))) app.view.flyTo(Math.round(my) * 12 + Math.round(mx), { ms: isCalm() ? 0 : kiosk ? 900 : 750, zoom: kiosk ? 1.5 : isWide() ? 1.35 : Math.max(0.75, 1.3 - wide * 0.24), pad: { t: 130, r: 0, b: isWide() ? 60 : 190, l: 0 } })
      flown = s.key
    } else { door = x; const e = el('div.spot.door', el('i')); root.appendChild(e); last.push(e); spots.push({ p: -1, el: e }) }
    // 'save up' is said once; coming back from a paper only lights the place again
    if (typeof s.line !== 'string' && app.game.s.cash[0] < S.buildCost(app.game, at, 2)) { if (savedUp) say.classList.add('off'); savedUp = true }
    root.appendChild(say); last.push(say); void say.offsetHeight; for (const e of last) e.classList.add('in')
    app.sound('lamp')
  }
  const inSight = (p: number): boolean => { const a = app.view.anchor(p); return a.on && a.x > 30 && a.x < innerWidth - 30 && a.y > (isWide() ? 90 : 215) && a.y < innerHeight - (isWide() ? 60 : 170) }
  function place(): void {
    for (const s of spots) {
      if (s.p >= 0) { const a = app.view.anchor(s.p), k = Math.max(0.7, Math.min(1.9, a.k)); s.el.style.transform = `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px)`; s.el.style.setProperty('--k', k.toFixed(2)) }
      else if (door) { const r = door.getBoundingClientRect(); s.el.style.transform = `translate(${(r.left + r.width / 2).toFixed(1)}px,${(r.top + r.height / 2).toFixed(1)}px)`; s.el.style.setProperty('--w', r.width + 'px') }
    }
    // two labels never sit on one another
    if (spots.length === 2) { const [a, b] = spots.map(s => app.view.anchor(s.p)); const near = Math.abs(a.x - b.x) < 130 && Math.abs(a.y - b.y) < 62; spots[0].el.classList.toggle('left', near && a.x <= b.x); spots[0].el.classList.toggle('right', near && a.x > b.x); spots[1].el.classList.toggle('left', near && b.x < a.x); spots[1].el.classList.toggle('right', near && b.x >= a.x) }
  }
  const tick = (now: number): void => {
    if (stopped) return
    requestAnimationFrame(tick)
    const g = app.game
    if (g !== g0 && app.mode === 'city' && g.s.t < g0.s.t) { quit(); return } // another city was put on the table
    if (app.mode !== 'city') { clear(); return }
    if (shown) place()
    if (now - since < 150) return
    since = now
    if (i >= steps.length || grown()) { clear(); quit(); return }
    const s = steps[i]
    if (s.done(g)) { clear(); i++; at = -1; flown = ''; g.flags.lesson = i; quiet = now + (s.key === 'tap' ? 500 : 1100); return }
    // a paper left lying open should not end the lesson: after a while without an order it is put away
    if (ui?.panel && !document.documentElement.classList.contains('in-moment')) {
      const inv = g.s.inv.reduce((a, x) => a + x, 0) + (ui.panel.kind === 'deed' ? 0 : 1e-3)
      if (inv !== idle.inv || ui.panel !== idle.panel) { idle.inv = inv; idle.panel = ui.panel; idle.t = now }
      else if (ui.panel.kind === 'deed' && now - idle.t > 12000 && (!s.ready || s.ready(g))) ui.close()
    }
    const busy = document.documentElement.classList.contains('in-moment') || !!ui?.panel
    if (busy) { clear(); quiet = Math.max(quiet, now + 1200); return } // time to tap something of his own before the camera is moved again
    if (now < quiet) { clear(); return } // only a paper pushes the wait on: pushing it from here would never end on a fast phone
    if (shown === s.key) {
      if (!s.show(g) || spots.some(q => q.p >= 0 && s.key !== 'tap' && !!S.canBuy(g, q.p))) clear()
      else if (typeof s.line !== 'string') { if (s.line(g) !== told) clear(); else if (now - toldAt > 8000 && g.s.cash[0] < S.buildCost(g, at, 2)) last[last.length - 1]?.classList.add('off') } // while he saves, the lit place is enough
      // wandered off: after a while the lesson comes and finds him
      if (spots.some(q => q.p >= 0) && !spots.some(q => q.p >= 0 && app.view.anchor(q.p).on)) { if (!lost) lost = now; else if (now - lost > 7000) { lost = 0; flown = ''; clear() } } else lost = 0
      return
    }
    if (s.ready && !s.ready(g)) return
    const x = s.show(g); if (x) light(s, x)
  }
  root.classList.add('in'); requestAnimationFrame(tick)
  return { done: end.p, stop: quit }
}

/** Somebody has taken the far bank. The first cold window, then a telegram. Used for the first rival and for every successor. */
export async function arrival(app: App, x: { who: number; key: string; a: number; b: number; t?: number }): Promise<void> {
  const g = app.game, L = new Layer('arrive', { label: rivalName(x.who) + ' arrives' }), end = later<void>()
  const t = say(app, x.key, x.who, x.a, x.b, x.t) || 'So this is the half that is still for sale.'
  L.onescape = () => { L.skip(); end.done() }
  L.el.append(el('div.bars'))
  L.el.addEventListener('click', () => L.nudge())
  let home = HOME[1]; if (g.s.own[home] !== 1) for (let p = N - 1; p >= 0; p--) if (g.s.own[p] === 1) { home = p; break }
  app.view.select(-1)
  app.view.overlay({ dim: 0.55, marks: [{ p: home, as: 'his' }] })
  app.view.flyTo(home, { zoom: isWide() ? 1.7 : 1.9, ms: isCalm() ? 0 : 2100, pad: { t: 60, r: isWide() ? innerWidth * 0.36 : 0, b: isWide() ? 60 : innerHeight * 0.42, l: 0 } })
  const cap = el('div.caption', subtitle('Across the river, a light goes on.')); L.el.appendChild(cap)
  await paint(); cap.classList.add('in')
  await L.wait(isCalm() ? 500 : 1500)
  app.view.burst('lamp', home); app.sound('arrive')
  await L.wait(1500)
  cap.classList.add('out')
  const c = castOf(x.who)
  const card = el('article.wire.paper', { 'aria-label': 'Telegram' },
    el('header', el('span', 'Telegram'), el('span', district(g.s.map.dis[home]) + ', day ' + (S.dayOf(g) + 1))),
    el('div.who', el('div.oval', markup(portrait(x.who))), el('div', el('h2', rivalName(x.who)), el('p.ep', epithet(x.who)))),
    el('div.strips', strips(t)),
    el('p.how', c.builds),
    el('button.btn.ice', { onclick: (e: Event) => { e.stopPropagation(); end.done() } }, 'Good evening'))
  L.el.appendChild(card); await paint(); card.classList.add('in'); app.sound('letter')
  L.resume()
  await end.p
  app.view.overlay(null); app.sound('close')
  if (!isCalm()) app.view.flyOver({ ms: 1300 })
  void nameOf
  await L.close(420)
}
/** Words as they leave the machine: pasted on in short strips. */
export function strips(t: string, max = 27): HTMLElement[] {
  const out: string[] = []; let l = ''
  for (const w of t.split(' ')) { if ((l + ' ' + w).length > max && l) { out.push(l); l = w } else l = l ? l + ' ' + w : w }
  if (l) out.push(l)
  return out.map((s, i) => el('span.strip', { style: `--i:${i};--r:${[-0.5, 0.35, -0.2, 0.6, -0.35][i % 5]}deg;--x:${[0, 3, 1, 5, 2][i % 5]}px` }, s))
}
