// Choosing what stands somewhere: photographs of what could be, what it would do to every street around, one big yes.
import { el, swap, put, cls, Sheet, button, markup } from './kit.ts'
import { money, price, short, signed, span, tiny } from './format.ts'
import { TITLE, A, why, takeRules } from './reasons.ts'
import { tick, cross } from './glyphs.ts'
import { stages } from './place.ts'
import { N } from '../../core/map.ts'
import * as V from './words.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import type { UI, Panel } from './ui.ts'
import type { Overlay } from '../types.ts'

interface Item { k: number; el: HTMLElement; photo: HTMLCanvasElement; cost: HTMLElement; gain: HTMLElement; net: number; price: number; open: boolean; level: number }
/** The row of photographs, shared by empty lots and by renovation. */
export class TypeStrip {
  el: HTMLElement; at = -1; items: Item[] = []
  private ui: UI; private p: number; private reno: boolean; private changed: () => void; private done: () => void
  private row = el('div.strip', { role: 'radiogroup', 'aria-label': 'What to build' }); private say = el('p.say'); private yes: HTMLButtonElement; private yesA = el('b'); private yesB = el('span.num'); private queue: Item[] = []; private vers = ''; private map: number[][] = []
  constructor(ui: UI, p: number, reno: boolean, changed: () => void, done: () => void) {
    this.ui = ui; this.p = p; this.reno = reno; this.changed = changed; this.done = done
    this.yes = el<HTMLButtonElement>('button.btn.ox.wide.yes', { onclick: () => this.go() }, this.yesA, this.yesB)
    this.el = el('div.typestrip', this.row, this.say, el('div.pair', reno ? button('Leave it', done, 'plain') : null, this.yes))
    this.make()
  }
  private make(): void {
    const { ui, p } = this, g = ui.g, s = g.s
    this.items = []; this.queue = []
    for (let k = 0; k < 9; k++) {
      if (this.reno && s.ty[p] === k) continue
      const open = S.unlocked(g, k), level = this.reno ? (k === 6 ? 1 : E.levelFor(k, 0.7 * s.inv[p])) : 1
      const it: Item = { k, open: open && level > 0, level, price: this.reno ? 0 : S.buildCost(g, p, k), net: 0, photo: el<HTMLCanvasElement>('canvas', { width: 168, height: 188 }), cost: el('span.cost.num'), gain: el('span.net.num'), el: el('button.snap', { role: 'radio', onclick: () => this.pick(k) }) }
      it.el.append(el('span.frame', it.photo), el('b', TITLE[k]), it.cost, it.gain)
      if (it.open) { for (const [, d, o] of S.preview(g, p, k)) if (o === 0) it.net += d; put(it.cost, this.reno ? 'level ' + level : price(it.price)); put(it.gain, k === 6 ? 'holds more' : signed(it.net, tiny)); cls(it.gain, 'minus', it.net < 0) }
      else { it.el.classList.add('locked'); put(it.cost, open ? 'not enough' : 'after ' + short(s.unlocks![k])); put(it.gain, open ? 'put in yet' : 'earned') }
      this.items.push(it)
      // one locked photograph is a promise, six are a wall
      if (it.open || this.items.filter(x => !x.open).length <= 2) { this.row.appendChild(it.el); this.queue.push(it) }
    }
    this.vers = s.version + ':' + g.era
    const cash = s.cash[0], open = this.items.filter(i => i.open)
    const can = open.filter(i => i.price <= cash && i.net > 0).sort((a, b) => (this.reno ? b.net - a.net : b.net / Math.max(1, b.price) - a.net / Math.max(1, a.price)))
    // what earns most for the money first, but never something tiny when a proper business is within reach
    const big = can.filter(i => i.price >= cash * 0.04)
    const later = open.filter(i => i.net > 0).sort((a, b) => b.net / Math.max(1, b.price) - a.net / Math.max(1, a.price))
    this.pick((big[0] || can[0] || later[0] || open[0])?.k ?? 0, true)
  }
  set(p: number): void { this.p = p; this.row.replaceChildren(); this.at = -1; this.make() }
  pick(k: number, quiet = false): void {
    const it = this.items.find(i => i.k === k)
    if (!it) return
    if (!quiet) this.ui.app.sound(it.open ? 'tick' : 'deny')
    if (this.at === k && !quiet && it.open) return
    this.at = k
    for (const i of this.items) { cls(i.el, 'on', i === it); i.el.setAttribute('aria-checked', String(i === it)) }
    const r = this.row, L = it.el.offsetLeft - r.clientWidth / 2 + it.el.offsetWidth / 2
    if (r.clientWidth) r.scrollTo({ left: L, behavior: quiet ? 'auto' : 'smooth' }); else requestAnimationFrame(() => { r.scrollLeft = it.el.offsetLeft - r.clientWidth / 2 + it.el.offsetWidth / 2 })
    this.map = it.open ? S.preview(this.ui.g, this.p, k) : []
    this.numbers(); this.refresh(); this.changed()
  }
  private numbers(): void {
    const { ui } = this, big = this.map.filter(m => m[0] !== this.p).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    const top = Math.max(1e-9, ...big.map(m => Math.abs(m[1])), 0), self = this.map.find(m => m[0] === this.p)
    ui.fx.deltas = big.filter(m => Math.abs(m[1]) > top * 0.02).slice(0, 16).map(([p, d, o]) => ({ p, text: signed(d, tiny), col: o === 0 ? (d > 0 ? '#ffdf9e' : '#ff9f7d') : d < 0 ? '#bfe3fb' : '#7fa9c8', big: false }))
    if (self && this.at !== 6) ui.fx.deltas.push({ p: this.p, text: signed(self[1], tiny), col: self[1] >= 0 ? '#fff0c8' : '#ff9f7d', big: true })
  }
  overlay(): Overlay { return { ghost: this.at >= 0 && this.items.find(i => i.k === this.at)?.open ? { p: this.p, type: this.at } : null, deltas: this.map, marks: [{ p: this.p, as: 'can' }] } }
  frame(): void { const it = this.queue.shift(); if (it) this.ui.app.view.photo(this.p, it.photo, { type: it.k, level: Math.max(1, it.level) }) }
  refresh(): void {
    const { ui, p } = this, g = ui.g, s = g.s
    if (this.vers !== s.version + ':' + g.era) { const k = this.at; this.row.replaceChildren(); this.at = -1; this.make(); if (this.items.some(i => i.k === k)) this.pick(k, true); return }
    for (const i of this.items) if (i.open) cls(i.el, 'dear', i.price > s.cash[0])
    const it = this.items.find(i => i.k === this.at)
    if (!it) return
    if (!it.open) { put(this.say, V.wants(it.k)); const u = s.unlocks ? s.unlocks[it.k] : 0; put(this.yesA, 'Not yet'); put(this.yesB, u > s.earn[0] ? short(u - s.earn[0]) + ' more to earn' : 'Put more in first'); this.yes.setAttribute('aria-disabled', 'true'); return }
    const w = why(g, p, it.k, it.level, ui.rivalIn()), others = it.net - (this.map.find(m => m[0] === p)?.[1] || 0)
    const extra = it.k !== 6 && Math.abs(others) > it.net * 0.06 ? (others > 0 ? ' Your other places gain ' + short(others) + '.' : ' Your other places lose ' + short(-others) + '.') : ''
    put(this.say, w.line + extra)
    const can = it.price <= s.cash[0]
    if (this.reno) { put(this.yesA, 'Make it ' + A[it.k]); put(this.yesB, signed(it.net, short) + ' a second'); this.yes.setAttribute('aria-disabled', 'false'); return }
    put(this.yesA, 'Build ' + A[it.k]); put(this.yesB, can ? price(it.price) : 'ready in ' + span((it.price - s.cash[0]) / Math.max(1e-9, ui.income()))); this.yes.setAttribute('aria-disabled', String(!can))
  }
  go(): void {
    const { ui, p } = this, it = this.items.find(i => i.k === this.at)
    if (!it) return
    if (!it.open) { ui.sorry('not unlocked'); return }
    const e = this.reno ? ui.app.do.renovate(p, it.k) : ui.app.do.build(p, it.k)
    if (e) { ui.sorry(e, it.price - ui.cash); return }
    ui.buzz(20); ui.fx.deltas = []
    if (this.reno) this.done(); else ui.openPlace(p)
  }
  key(k: string): boolean { if (k >= '1' && k <= '9') { this.pick(+k - 1); return true } if (k === 'Enter' || k === 'b') { this.go(); return true } return false }
}

export class Build implements Panel {
  kind = 'build'; sheet: Sheet; p: number; private ui: UI; private strip: TypeStrip; private title: HTMLElement; private sub: HTMLElement
  constructor(ui: UI, p: number) {
    this.ui = ui; this.p = p
    this.sheet = ui.sheet('build', { title: ' ', sub: ' ', label: 'Build', onclose: () => ui.closed(this) })
    this.title = this.sheet.head.querySelector('h2')!; this.sub = this.sheet.head.querySelector('.sub')!
    this.strip = new TypeStrip(ui, p, false, () => { if (ui.panel === (this as any)) ui.redraw() }, () => {})
    this.sheet.body.append(this.strip.el); this.head()
  }
  private head(): void { const { ui, p } = this, s = ui.g.s, land = s.own[p] < 0 ? E.landCost(s, 0, p) : 0; put(this.title, s.own[p] === 0 ? 'After dark at ' + ui.name(p) : 'Empty lot, ' + ui.district(p)); put(this.sub, land ? 'The land is ' + price(land) + ', and it is in every price below.' : 'The ground is already yours.') }
  set(p: number): void { this.p = p; this.strip.set(p); this.head() }
  refresh(): void { const no = S.canBuy(this.ui.g, this.p); if (no) { this.ui.openPlace(this.p); return } this.strip.refresh() }
  frame(): void { this.strip.frame() }
  overlay(): Overlay { return this.strip.overlay() }
  gone(): void { this.ui.fx.deltas = [] }
  key(k: string): boolean { return this.strip.key(k) }
}

/** The rival's paper: colder stock, his lights, and everything that must be true before he sells. */
export class HisDeed implements Panel {
  kind = 'his'; sheet: Sheet; p: number; private ui: UI
  private photo = el<HTMLCanvasElement>('canvas.photo', { width: 236, height: 300 }); private name = el('h2'); private what = el('p.kind'); private inc = el('b.inc.num'); private incl = el('span.incl', 'earned every second'); private pic = el('div.pic'); private rules = el('ul.rules'); private act: HTMLElement; private a1 = el('b.a1'); private a2 = el('span.a2'); private plate = el('span.btn.ice.num'); private key0 = ''; private shot = ''
  constructor(ui: UI, p: number) {
    this.ui = ui; this.p = p
    this.sheet = ui.sheet('deed his', { bare: true, label: 'His deed', onclose: () => ui.closed(this) }); this.sheet.el.classList.remove('paper')
    this.act = el('button.act', { onclick: () => this.offer() }, el('span', this.a1, this.a2), this.plate)
    const top = el('div.top.paper', this.photo, el('div.tx', this.name, this.what, el('div.ln', el('div', this.inc, this.incl), this.pic)), el('div.under', this.rules))
    let y = 0; top.addEventListener('pointerdown', e => { y = e.clientY }); top.addEventListener('pointerup', e => { if (e.clientY - y > 34) ui.close() })
    this.sheet.body.append(top, el('div.stub.paper', this.act)); this.set(p)
  }
  set(p: number): void { this.p = p; this.key0 = ''; this.shot = ''; this.refresh() }
  refresh(): void {
    const { ui, p } = this, g = ui.g, s = g.s
    if (s.own[p] !== 1) { ui.openPlace(p); return }
    const key = p + ':' + s.ty[p] + ':' + ((s.lv[p] / 10) | 0); if (key !== this.shot) { this.shot = key; ui.app.view.photo(p, this.photo); this.pic.innerHTML = s.ty[p] === 6 || s.ty[p] < 0 ? '' : stages(s.lv[p], 1) }
    put(this.name, ui.name(p)); put(this.what, (s.ty[p] < 0 ? 'Closed after dark' : TITLE[s.ty[p]]) + ', ' + ui.rivalName()); put(this.inc, money(s.rate[p])); cls(this.inc, 'long', (this.inc.textContent || '').length > 12)
    const sale = g.sale === p, r = sale ? [{ ok: true, text: 'The bank is making ' + V.they(g.mogul).obj + ' sell' }, { ok: true, text: 'At cost, no conditions, for ' + (g.saleUntil - S.dayOf(g)) + ' more days' }] : takeRules(g, p, ui.rivalIn()), all = r.every(x => x.ok), c = sale ? S.salePrice(g) : E.takePrice(s, p), can = all && c <= s.cash[0], key1 = JSON.stringify(r)
    if (key1 !== this.key0) { this.key0 = key1; swap(this.rules, r.map(x => el('li' + (x.ok ? '.ok' : ''), markup(x.ok ? tick() : cross()), x.text))) }
    const sent = s.bid[0]?.p === p
    put(this.a1, sale ? 'Buy it now' : sent ? 'Your offer is on the desk' : all ? 'Make an offer' : 'Not for sale yet'); put(this.a2, sale ? (can ? 'Yours the moment you sign' : 'Ready in ' + span((c - s.cash[0]) / Math.max(1e-9, ui.income()))) : sent ? 'It is settled when the day ends' : all ? (can ? V.nameOf(g.mogul) + ' hears of it a day ahead' : 'Ready in ' + span((c - s.cash[0]) / Math.max(1e-9, ui.income()))) : 'Half as much again as it cost')
    put(this.plate, price(c)); this.act.setAttribute('aria-disabled', String(!can || sent)); cls(this.plate, 'long', price(c).length > 13)
  }
  private offer(): void { const { ui, p } = this; if (ui.g.sale === p) { const c = S.salePrice(ui.g), x = ui.app.do.buySale(); if (x) ui.sorry(x, c - ui.cash); else { ui.buzz(24); ui.openPlace(p) } return } const e = ui.app.do.bid(p); if (e) { const bad = takeRules(ui.g, p, ui.rivalIn()).find(r => !r.ok); if (bad) { ui.app.sound('deny'); ui.toast(bad.text) } else ui.sorry(e, E.takePrice(ui.g.s, p) - ui.cash) } else { ui.buzz(16); ui.toast('The offer is with the bank until the day ends.'); this.refresh() } }
  overlay(): Overlay { const s = this.ui.g.s, m = s.map, marks: Overlay['marks'] = [{ p: this.p, as: 'take' }]; for (let n = m.adjI[this.p]; n < m.adjI[this.p + 1]; n++) { const j = m.adj[n]; marks!.push({ p: j, as: s.own[j] === 0 ? 'yours' : s.own[j] === 1 ? 'his' : 'can' }) } return { marks } }
  key(k: string): boolean { if (k === 'b' || k === 'Enter') { this.offer(); return true } return false }
}
/** A place nobody can have just now: too far out, undecided, or the lamp. */
export class NoDeed implements Panel {
  kind = 'none'; sheet: Sheet; p: number; private ui: UI; private text = el('p.big'); private title: HTMLElement
  constructor(ui: UI, p: number) { this.ui = ui; this.p = p; this.sheet = ui.sheet('none', { title: ' ', label: 'Empty lot', onclose: () => ui.closed(this) }); this.title = this.sheet.head.querySelector('h2')!; this.sheet.body.append(this.text); this.refresh() }
  set(p: number): void { this.p = p; this.refresh() }
  refresh(): void {
    const { ui, p } = this, g = ui.g, no = S.canBuy(g, p), s = g.s
    if (!no || no === 'his' || no === 'yours') { ui.openPlace(p); return }
    const wet = no === 'under water', wait = !wet && s.lock[p] > s.t && p !== g.lamp
    put(this.title, p === g.lamp ? 'The lamp' : wet ? 'Under water' : wait ? 'City Hall is undecided' : 'Empty lot, ' + ui.district(p))
    put(this.text, p === g.lamp ? (s.extraSite === p ? 'People gather here every evening. They shop at whatever stands around it.' : 'Somebody lights it every evening. It stands alone. It might like some company, of different kinds.') : wait ? 'You and ' + ui.rivalIn() + ' both asked for this lot at the same moment, with the same number of neighbours. Nobody gets it for ' + span(s.lock[p] - s.t) + '.' : wet ? 'The river is over its banks. The ground dries in ' + span(s.lock[p] - s.t) + ', and it will be better ground.' : ui.no(no))
  }
  overlay(): Overlay | null {
    const g = this.ui.g, marks: Overlay['marks'] = [{ p: this.p, as: 'cannot' }]
    if (S.canBuy(g, this.p) === 'too far from your places') for (let q = 0; q < N; q++) if (!S.canBuy(g, q) && g.s.own[q] < 0) marks!.push({ p: q, as: 'can' })
    return { marks, dim: 0.25 }
  }
}
