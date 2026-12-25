// The automation you design: rounds drawn with a thumb, and standing orders that read like sentences.
import { el, swap, put, cls, Sheet, button, phrase, markup } from './kit.ts'
import { short, clock, word, share, cap, price, signed } from './format.ts'
import { RUNNER, LINE, A, TITLE, mine } from './reasons.ts'
import { up, bin, plus } from './glyphs.ts'
import { insert } from './place.ts'
import { N } from '../../core/map.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import type { UI, Panel, Tool } from './ui.ts'
import type { Overlay } from '../types.ts'
type Card = E.Card

const WHEN = ['always', 'cash is five times the price', 'cash is thirty times the price', 'there is trouble', 'the rival is next door', 'the night shift is on']
const KEEP = ['nothing', 'a quarter', 'half', 'three quarters']
const DO = ['raise this place', 'build next door', 'calm it down', 'buy the rival out next door']
let last = 0 // the runner looked at most recently

/** What a round is worth: time to walk it, what comes home, what spills over. */
export function reckon(ui: UI, stops: number[]): { sec: number; rate: number; kept: number; lost: number; worst: number } {
  const s = ui.g.s, sec = stops.length ? S.loopBeats(s, stops) * E.BEAT : 0
  let rate = 0, kept = 0, worst = -1, w = 0
  for (const p of stops) { const l = Math.max(0, 1 - s.cap[p] / Math.max(1, sec)); rate += s.rate[p]; kept += s.rate[p] * (1 - l); if (l * s.rate[p] > w) { w = l * s.rate[p]; worst = p } }
  return { sec, rate, kept, lost: rate > 0 ? 1 - kept / rate : 0, worst }
}

export class Route implements Panel {
  kind = 'runners'; sheet: Sheet; tool: Tool; ri: number
  private ui: UI; private seen = false; private stops: number[] = []; private drawing: number[] | null = null; private before: { i: number; stops: number[] } | null = null
  private names = el('div.names', { role: 'tablist' }); private read = el('div.read'); private big = el('b.num'); private low = el('span'); private warn = el('p.warnline'); private orders = el('ol.orders'); private foot = el('div.quiets'); private ask = el('div.askbox', { hidden: true }); private keyO = ''; private keyN = ''
  constructor(ui: UI) {
    this.ui = ui; this.ri = Math.min(last, Math.max(0, S.runners(ui.g) - 1))
    this.sheet = ui.sheet('slip runners', { title: 'Runners', label: 'Runners', onclose: () => ui.closed(this) })
    this.sheet.head.append(this.names)
    this.read.append(this.big, this.low)
    this.sheet.body.append(this.read, this.warn, this.orders, this.ask, this.foot)
    this.tool = { start: p => this.begin(p), over: p => this.over(p), end: () => this.finish(), tap: p => this.tap(p) }
    this.load()
  }
  private run(): E.Runner | undefined { return this.ui.g.s.run[0][this.ri] }
  private cards(): Card[] { return (this.run()?.cards || S.DEFAULT_CARDS).map(c => ({ ...c })) }
  private load(): void { this.stops = (this.run()?.stops || []).slice(); last = this.ri; this.keyO = this.keyN = ''; this.before = null; this.refresh(); if (this.seen) this.gather() }
  /** Called once the slip lies on the table: the round, or the places that still need one, in the free part of the screen. */
  laid(): void { this.seen = true; this.gather() }
  private gather(): void { const g = this.ui.g, own = mine(g).filter(p => g.s.ty[p] !== 6), near = own.sort((a, b) => g.s.map.dist[own[0] * N + a] - g.s.map.dist[own[0] * N + b]).slice(0, 10); this.ui.gather(this.stops.length > 1 ? this.stops : near) }
  private save(stops: number[], cards = this.cards()): boolean {
    const old = this.stops.slice(), e = this.ui.app.do.setRunner(this.ri, stops, cards)
    if (e) { this.ui.sorry(e); return false }
    if (old.join() !== stops.join()) this.before = { i: this.ri, stops: old }
    this.stops = (this.run()?.stops || []).slice(); this.keyO = ''; this.refresh(); this.ui.redraw(); return true
  }
  // ---------- the thumb ----------
  private own(p: number): boolean { const s = this.ui.g.s; return p >= 0 && s.own[p] === 0 && s.ty[p] >= 0 }
  private begin(p: number): boolean { if (!this.own(p) || !S.runners(this.ui.g)) return false; this.drawing = [p]; cls(this.sheet.el, 'tucked', true); this.show(); return true }
  private over(p: number): void {
    const d = this.drawing
    if (!d || !this.own(p) || d[d.length - 1] === p) return
    // going back over the place before takes the last one off again
    if (d.length > 1 && d[d.length - 2] === p) { d.pop(); this.ui.app.sound('tick'); this.show(); return }
    if (d.includes(p)) return
    if (d.length >= 10) { this.ui.toast('Ten stops is all one runner can hold.'); return }
    d.push(p); this.ui.buzz(8); this.ui.app.sound('tick'); this.show()
  }
  private finish(): void { const d = this.drawing; this.drawing = null; cls(this.sheet.el, 'tucked', false); if (d && d.length > 1) this.save(d); this.show() }
  private tap(p: number): void {
    if (p < 0) return
    if (!this.own(p)) { this.ui.sorry(this.ui.g.s.own[p] === 1 ? 'Runners only go where you own the door' : 'Nothing of yours stands here'); return }
    if (!S.runners(this.ui.g)) return
    if (this.stops.includes(p)) this.save(this.stops.filter(x => x !== p))
    else if (this.stops.length >= 10) this.ui.toast('Ten stops is all one runner can hold.')
    else { this.save(insert(this.ui.g, this.stops, p)); this.ui.buzz(8) }
  }
  private show(): void { this.refresh(); this.ui.redraw() }
  overlay(): Overlay {
    const g = this.ui.g, cur = this.drawing || this.stops, r = reckon(this.ui, cur), sec = r.sec, n = S.runners(g)
    const loops: Overlay['loops'] = []
    g.s.run[0].forEach((q, i) => { if (i !== this.ri && q.stops.length && i < n) loops!.push({ stops: q.stops, closed: true, runner: i }) })
    if (cur.length) loops!.push({ stops: cur, closed: !this.drawing, runner: this.ri, active: true, bad: r.lost > 0.1 })
    const on = new Set(cur), all = new Set(g.s.run[0].flatMap((q, i) => (i === this.ri ? [] : q.stops))), marks: Overlay['marks'] = []
    for (const p of cur) marks!.push({ p, as: g.s.cap[p] < sec ? 'warn' : 'stop' })
    for (const p of mine(g)) if (!on.has(p) && !all.has(p) && g.s.ty[p] !== 6) marks!.push({ p, as: 'yours' })
    this.ui.fx.numbers = cur.map((p, i) => ({ p, n: String(i + 1), warn: !this.drawing && g.s.cap[p] < sec * 0.95 }))
    return { loops, marks, dim: 0.72 }
  }
  gone(): void { this.ui.fx.numbers = [] }
  // ---------- the slip ----------
  refresh(): void {
    const { ui } = this, g = ui.g, n = S.runners(g), cur = this.drawing || this.stops, r = reckon(ui, cur)
    const kn = n + ':' + this.ri + ':' + g.s.run[0].map(x => x.stops.length).join()
    if (kn !== this.keyN) {
      this.keyN = kn
      swap(this.names, Array.from({ length: Math.max(n, 1) }, (_, i) => { const idle = !g.s.run[0][i]?.stops.length; return el('button.r' + i + (i === this.ri ? '.on' : '') + (idle ? '.idle' : ''), { role: 'tab', 'aria-selected': String(i === this.ri), onclick: () => { this.ri = i; ui.app.sound('tick'); this.load(); ui.redraw() } }, RUNNER[i], el('i')) }))
      this.names.hidden = n < 1
    }
    if (!n) { put(this.big, 'Nobody yet'); put(this.low, 'Your first runner asks for work once you have earned two thousand.'); put(this.warn, ''); this.orders.hidden = true; swap(this.foot); return }
    this.orders.hidden = false
    if (!cur.length) { put(this.big, RUNNER[this.ri] + ' is waiting'); put(this.low, 'Draw a round: slide your thumb through your places. A tap adds or drops one.'); put(this.warn, '') }
    else {
      put(this.big, cur.length === 1 ? 'One stop' : cap(word(cur.length)) + ' stops in ' + clock(r.sec)); put(this.low, 'Brings home ' + short(r.kept) + ' of ' + short(r.rate) + ' a second')
      const hint = r.lost < 0.005 ? 'Nothing is lost on the way.' : cap(share(r.lost)) + ' spills: the tills are full before ' + RUNNER[this.ri] + ' is back. ' + (cur.length > 3 ? 'Drop a stop, or build a depot along the way.' : 'A depot along the way would help.')
      put(this.warn, hint + (g.dog === this.ri && !this.drawing ? ' A stray dog walks along.' : '')); cls(this.warn, 'ill', r.lost >= 0.05)
    }
    this.sentences()
  }
  private sentences(): void {
    const { ui } = this, g = ui.g, cs = this.cards(), slots = S.cardSlots(g), t = ui.tally[this.ri] || [], idle = mine(g).filter(p => g.s.ty[p] !== 6 && !g.s.run[0].some(r => r.stops.includes(p))).length
    const key = JSON.stringify([cs, slots, t, this.ri, idle, !!this.before, g.era])
    if (key === this.keyO) return
    this.keyO = key
    const set = (i: number, c: Partial<Card>) => { const a = this.cards(); a[i] = { ...a[i], ...c }; this.ask.hidden = true; this.save(this.stops, a) }
    const rows = cs.slice(0, slots).map((c, i) => {
      const s = el('p.order')
      s.append(c.when === 0 ? '' : 'When ', phrase(c.when === 0 ? 'Always' : WHEN[c.when], () => this.choose('When should it happen?', WHEN.map((w, j) => (j === 5 && g.era < 3 ? '' : cap(w))), c.when, j => set(i, { when: j }))), c.when === 0 ? ' ' : ', ')
      s.append(phrase(c.do === 1 ? 'build ' + A[c.type] + ' next door' : DO[c.do], () => this.choose('What should be done?', DO.map((d, j) => cap(d) + (j === 1 ? ' \u2026' : '')), c.do, j => (j === 1 ? this.choose('Build what?', TITLE.map((x, k) => (S.unlocked(g, k) ? cap(A[k]) : '')), c.do === 1 ? c.type : -1, k => set(i, { do: 1, type: k })) : set(i, { do: j })))))
      s.append(c.keep ? ', keeping ' : ', spending ', phrase(c.keep ? KEEP[c.keep] : 'whatever it takes', () => this.choose('How much stays in the bank?', KEEP.map(cap), c.keep, j => set(i, { keep: j }))), c.keep ? ' in the bank.' : '.')
      const did = t[i] || 0
      return el('li', el('span.nth', String(i + 1)), el('div', s, el('small', did ? 'Done ' + (did === 1 ? 'once' : did === 2 ? 'twice' : word(did) + ' times') + ' since you sat down' : 'Not needed yet')),
        el('span.tools', i ? el('button', { 'aria-label': 'Move this order up', onclick: () => { const a = this.cards(); [a[i - 1], a[i]] = [a[i], a[i - 1]]; ui.app.sound('card'); this.save(this.stops, a) } }, markup(up())) : null, el('button', { 'aria-label': 'Strike this order out', onclick: () => { const a = this.cards(); a.splice(i, 1); ui.app.sound('card'); this.save(this.stops, a) } }, markup(bin()))))
    })
    if (cs.length < slots) rows.push(el('li.new', el('button.inkword', { onclick: () => { ui.app.sound('card'); this.save(this.stops, this.cards().concat({ when: 1, do: 0, type: 0, keep: 1 })) } }, markup(plus(16)), ' Give another order')))
    swap(this.orders, rows)
    swap(this.foot,
      el('button.inkword', { onclick: () => this.suggest(false) }, this.stops.length ? 'Suggest a better round' : 'Suggest a round'),
      S.runners(g) > 1 ? el('button.inkword', { onclick: () => this.suggest(true) }, 'Suggest for everybody') : null,
      this.before && this.before.i === this.ri ? el('button.inkword', { onclick: () => { const b = this.before!; this.before = null; this.save(b.stops); this.before = null; this.keyO = ''; this.refresh() } }, 'Put the old round back') : null,
      g.era >= 2 ? el('button.inkword', { onclick: () => ui.open('rail') }, 'Rail lines') : null,
      idle ? el('p.softly', cap(word(idle)) + (idle === 1 ? ' place is' : ' places are') + ' on nobody\u2019s round.') : null)
  }
  /** A question with a handful of answers, asked on the slip itself. */
  private choose(q: string, a: string[], at: number, pick: (i: number) => void): void {
    this.ui.app.sound('tick'); this.ask.hidden = false
    swap(this.ask, el('h3', q), a.map((w, i) => (w ? el('button' + (i === at ? '.on' : ''), { onclick: () => { this.ui.app.sound('card'); this.ask.hidden = true; pick(i) } }, w) : null)), el('button.inkword', { onclick: () => { this.ask.hidden = true } }, 'Leave it as it is'))
    this.ask.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  /** Rounds from the same planner the rivals use, handed to whoever they suit. */
  private suggest(everybody: boolean): void {
    const { ui } = this, g = ui.g, R = E.planRoutes(g.s, 0), n = S.runners(g)
    if (!R.length) { ui.toast('There is nothing to walk to yet.'); return }
    if (everybody) { for (let i = 0; i < n; i++) if (R[i]) ui.app.do.setRunner(i, R[i], (g.s.run[0][i]?.cards || S.DEFAULT_CARDS).map(c => ({ ...c }))); this.load(); ui.redraw(); ui.toast('Everybody has a round.'); return }
    // the round that adds most to what the others already bring
    const other = new Set(g.s.run[0].flatMap((r, i) => (i === this.ri ? [] : r.stops)))
    let best = R[0], bv = -1
    for (const r of R.concat([this.near(other)])) { if (!r.length) continue; const k = reckon(ui, r); let v = 0; for (const p of r) if (!other.has(p)) v += g.s.rate[p]; v *= 1 - k.lost; if (v > bv) { bv = v; best = r } }
    if (best.slice().sort().join() === this.stops.slice().sort().join()) { ui.toast('This one is already the best round for ' + RUNNER[this.ri] + '.'); return }
    this.save(best)
  }
  /** Start from the richest place nobody visits and pick up neighbours while nothing spills. */
  private near(other: Set<number>): number[] {
    const { ui } = this, s = ui.g.s, free = mine(ui.g).filter(p => !other.has(p) && s.ty[p] !== 6).sort((a, b) => s.rate[b] - s.rate[a])
    if (!free.length) return []
    let r = [free[0]], v = reckon(ui, r).kept
    for (;;) { let bb: number[] | null = null, bv = v; for (const p of free) { if (r.includes(p) || r.length >= 10 || s.map.dist[r[0] * N + p] > 6) continue; const t = insert(ui.g, r, p), k = reckon(ui, t).kept; if (k > bv * 1.0001) { bv = k; bb = t } } if (!bb) return r; r = bb; v = bv }
  }
  key(k: string): boolean { const n = S.runners(this.ui.g); if (k >= '1' && k <= '5' && +k <= n) { this.ri = +k - 1; this.load(); this.ui.redraw(); return true } if (k === 'g') { this.suggest(false); return true } return false }
}

/** Rail lines: up to four stations that become neighbours of each other. */
export class Rail implements Panel {
  kind = 'rail'; sheet: Sheet; tool: Tool; li = 0
  private ui: UI; private st: number[] = []; private drawing = false; private names = el('div.names', { role: 'tablist' }); private big = el('b'); private low = el('span'); private yes: HTMLButtonElement
  constructor(ui: UI) {
    this.ui = ui
    const r = ui.g.s.mapX.rails || [], e = [0, 1, 2].find(i => !(r[i] && r[i].length)); this.li = e ?? 0
    this.sheet = ui.sheet('slip rail', { title: 'Rail lines', label: 'Rail lines', onclose: () => ui.closed(this) }); this.sheet.head.append(this.names)
    this.yes = button('', () => this.dig(), 'ox', { class: 'wide' })
    this.sheet.body.append(el('div.read', this.big, this.low), el('div.duo', button('Rub it out', () => { this.st = []; this.show() }, 'plain'), this.yes), el('p.softly', { style: 'margin-top:12px' }, 'Stations on one line count as next door to each other. People, runners and rivals ride for free.'))
    this.tool = { start: p => { if (p < 0) return false; this.drawing = true; this.st = [p]; cls(this.sheet.el, 'tucked', true); this.show(); return true }, over: p => this.add(p), end: () => { this.drawing = false; cls(this.sheet.el, 'tucked', false); this.show() }, tap: p => { if (p < 0) return; const old = this.old(); if (this.st.length < 2 && this.st[0] === p && old.length > 1) this.st = old.slice(); if (this.st.includes(p) && this.st.length > 1) this.st = this.st.filter(x => x !== p); else this.add(p); this.show() } }
    this.load()
  }
  /** Stand back far enough to draw a line: the line that is there, or the places it could join. */
  laid(): void { const g = this.ui.g, old = this.old(); this.ui.gather(old.length > 1 ? old : mine(g).slice(0, 40)) }
  private old(): number[] { return (this.ui.g.s.mapX.rails || [])[this.li] || [] }
  private load(): void { this.st = this.old().slice(); this.refresh() }
  private add(p: number): void { if (p < 0 || this.st.includes(p)) return; if (this.st.length >= S.STATIONS) { this.ui.toast('Four stations to a line.'); return } this.st.push(p); this.ui.buzz(8); this.ui.app.sound('tick'); this.show() }
  private show(): void { this.refresh(); this.ui.redraw() }
  private pk = ''; private gain = 0
  refresh(): void {
    const { ui } = this, g = ui.g, st = this.st, old = this.old(), same = st.join() === old.join(), cost = S.railPrice(g, this.li)
    swap(this.names, LINE.map((l, i) => el('button.l' + i + (i === this.li ? '.on' : '') + (((g.s.mapX.rails || [])[i] || []).length ? '' : '.idle'), { role: 'tab', onclick: () => { this.li = i; ui.app.sound('tick'); this.load(); ui.redraw() } }, l, el('i'))))
    const k = this.li + st.join()
    if (k !== this.pk && !this.drawing) { this.pk = k; const f = (S as any).previewRail; try { this.gain = f && st.length > 1 && !same ? f(g, this.li, st) : 0 } catch { this.gain = 0 } }
    put(this.big, st.length < 2 ? (old.length ? 'Draw it again' : 'Not dug yet') : cap(word(st.length)) + ' stations')
    put(this.low, st.length < 2 ? 'Slide through up to four places, anywhere in the city.' : same ? st.map(p => (g.s.own[p] < 0 ? ui.district(p) : ui.name(p))).join(', ') : this.gain ? signed(this.gain, short) + ' a second for you' : 'Lines work best between places that want each other as neighbours.')
    this.yes.disabled = false
    put(this.yes, same && st.length ? 'Running' : cost ? 'Move it for ' + price(cost) : 'Dig it, for free'); this.yes.setAttribute('aria-disabled', String(same || st.length === 1 || cost > ui.cash))
  }
  private dig(): void { const { ui } = this; if (this.st.join() === this.old().join()) return; const c = S.railPrice(ui.g, this.li), e = ui.app.do.drawRail(this.li, this.st); if (e) ui.sorry(e, c - ui.cash); else { ui.buzz(24); ui.toast('The ' + LINE[this.li] + ' line is running.'); this.load(); ui.redraw() } }
  overlay(): Overlay { const r = this.ui.g.s.mapX.rails || [], rails: Overlay['rails'] = []; r.forEach((x, i) => { if (i !== this.li && x.length > 1) rails!.push({ stops: x, line: i }) }); if (this.st.length) rails!.push({ stops: this.st, line: this.li, active: true }); return { rails, marks: this.st.map(p => ({ p, as: 'station' as const })), dim: 0.7 } }
  key(k: string): boolean { if (k >= '1' && k <= '3') { this.li = +k - 1; this.load(); this.ui.redraw(); return true } if (k === 'Enter') { this.dig(); return true } return false }
}
