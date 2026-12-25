// The deed of one of your places: what it earns, why, and what the next floor would bring.
import { el, swap, put, cls, holdButton, choice, markup, Sheet, isWide } from './kit.ts'
import { money, price, short, signed, span, ordinal, word, share, cap } from './format.ts'
import { TITLE, why, visits, RUNNER } from './reasons.ts'
import { chevron } from './glyphs.ts'
import { TypeStrip } from './build.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import type { UI, Panel } from './ui.ts'
import type { Overlay } from '../types.ts'

/** The building through its storeys: those it has, filled with light; the one it is growing into, rising; the next, dashed. */
const SHAPE = ['M0 0V-11L7-16.500L14-11V0', 'M0 0V-20H3V-23H12V-20H15V0', 'M0 0V-28H4V-32H7.500V-36H9.500V-32H13V-28H17V0', 'M0 0V-33H4V-38L9-44L14-38V-33H18V0']
const WIDE = [14, 15, 17, 18], HIGH = [16.5, 23, 36, 44], WALL = [11, 20, 28, 33]
export function stages(L: number, side = 0): string {
  const T = (L / 10) | 0, f = (L % 10) / 10, first = Math.max(0, T - 2), c = side ? ['#5d9fcf', '#1f3f5a', '#eaf6ff', '#d3dcde'] : ['#e8942f', '#6a3d12', '#fff0c4', '#ecd9b0'], id = 'st' + side + L
  let x = 1, out = ''
  for (let i = 0; i < 4; i++) {
    const t = first + i, d = SHAPE[i], w = WIDE[i], lit = t < T ? 1 : t === T ? Math.max(0.05, f) : 0
    let win = ''
    for (let y = 4.5; y < WALL[i] - 2; y += 5) for (let q = 3; q < w - 2; q += 4) if (t < T || (t === T && y < HIGH[i] * f)) win += `M${q + (w % 2 ? 0 : 0.5)} ${-y}v-2.200`
    out += `<g transform="translate(${x} 46)">` + (t > T ? `<path d="${d}" fill="none" stroke="${c[1]}" stroke-width="1" stroke-dasharray="2.400 2.200" opacity=".75"/>`
      : `<path d="${d}" fill="${c[3]}"/><clipPath id="${id}_${i}"><rect x="-1" y="${(-(HIGH[i] + 1) * lit).toFixed(1)}" width="22" height="60"/></clipPath><path d="${d}" fill="${c[0]}" clip-path="url(#${id}_${i})"/><path d="${win}" stroke="${c[2]}" stroke-width="1.700"/><path d="${d}" fill="none" stroke="${c[1]}" stroke-width="1.100" stroke-linejoin="round"/>`) + '</g>'
    x += w + 6
  }
  return `<svg class="stages" viewBox="0 0 84 48" aria-hidden="true">${out}<path d="M0 46.500H84" stroke="${c[1]}" stroke-width="1.100"/></svg>`
}
const AMOUNT = [1, 10, 0]
let amount = 0, unfolded = false // which of x1, x10, most; kept while the game is open

export class Deed implements Panel {
  kind = 'deed'; sheet: Sheet; p: number; changing = false
  private ui: UI; private photo = el<HTMLCanvasElement>('canvas.photo', { width: 236, height: 300 }); private shot = ''; private left = 0
  private name = el('h2'); private what = el('p.kind'); private inc = el('b.inc.num'); private incl = el('span.incl'); private pic = el('div.pic'); private pk = ''
  private why = el('p.why'); private more = el('div.more'); private wk = ''
  private stub: HTMLElement; private a1 = el('b.a1'); private a2 = el('span.a2'); private plate: HTMLElement; private cost = el('span.num'); private fill = el('i.fill'); private pick: HTMLElement
  private main: HTMLElement; private fold: HTMLElement
  constructor(ui: UI, p: number) {
    this.ui = ui; this.p = p
    this.sheet = ui.sheet('deed', { bare: true, label: 'Deed', onclose: () => ui.closed(this) })
    this.sheet.el.classList.remove('paper')
    this.plate = el('span.btn.ox', this.fill, this.cost)
    this.stub = el('button.dact', { 'aria-label': 'Raise this place' }, el('span', this.a1, this.a2), this.plate)
    holdButton(this.stub, () => this.raise())
    this.pick = choice(['\u00d71', '\u00d710', 'Most'], amount, i => { amount = i; ui.app.sound('tick'); this.refresh() }, 'How many floors')
    this.fold = el('button.foldmark', { 'aria-label': 'More about this place', onclick: () => this.unfold(!unfolded) }, markup(chevron(20)))
    this.main = el('div.top.paper', this.photo, el('div.tx', { onclick: () => this.unfold(!unfolded) }, this.name, this.what, el('div.ln', el('div', this.inc, this.incl), this.pic)), this.fold, el('div.dunder', this.why, this.more))
    this.sheet.body.append(this.main, el('div.dstub.paper', this.pick, this.stub))
    this.swipe(); this.set(p)
  }
  private swipe(): void {
    let y = 0, on = false
    this.main.addEventListener('pointerdown', e => { y = e.clientY; on = true })
    this.main.addEventListener('pointerup', e => { if (!on) return; on = false; const d = e.clientY - y; if (d < -34) this.unfold(true); else if (d > 34) { if (unfolded && !isWide()) this.unfold(false); else this.ui.close() } })
  }
  private unfold(on: boolean): void { unfolded = on; this.ui.app.sound('tick'); this.wk = ''; this.refresh() }
  set(p: number): void { this.p = p; this.shot = ''; this.pk = ''; this.wk = ''; this.refresh() }
  private n(): { n: number; cost: number } { const g = this.ui.g, x = S.levelsFor(g, this.p, AMOUNT[amount]); return x.n ? x : S.levelsFor(g, this.p, 1) }
  private raise(): boolean {
    const { ui, p } = this, s = ui.g.s, x = this.n(), t = (s.lv[p] / 10) | 0
    if (x.cost > s.cash[0]) { ui.sorry('not enough money', x.cost - s.cash[0]); return false }
    const e = ui.app.do.upgrade(p, x.n)
    if (e) { ui.sorry(e); return false }
    ui.buzz(((s.lv[p] / 10) | 0) > t ? 22 : 7)
    if (((s.lv[p] / 10) | 0) > t) ui.fx.float(p, cap(ordinal((s.lv[p] / 10) | 0)) + ' storey', '#fff0cc', 21)
    this.refresh(); return true
  }
  refresh(): void {
    const { ui, p } = this, g = ui.g, s = g.s, k = s.ty[p], L = s.lv[p]
    if (s.own[p] !== 0 || k < 0) { this.sheet.close(); return }
    if (this.changing) { this.change?.refresh(); return }
    const key = p + ':' + k + ':' + ((L / 10) | 0) + ':' + (s.trb[p] >= 30)
    if (key !== this.shot) { this.shot = key; ui.app.view.photo(p, this.photo) }
    put(this.name, ui.name(p)); put(this.what, TITLE[k] + ', ' + ui.district(p))
    const dead = s.trb[p] >= 30
    if (k === 6) { put(this.inc, cap(word(near(ui, p)))); put(this.incl, 'tills nearby hold more') }
    else { put(this.inc, dead ? 'Nothing' : money(s.rate[p])); put(this.incl, dead ? 'while it burns' : 'earned every second') }
    cls(this.inc, 'long', (this.inc.textContent || '').length > 12)
    const pk = L + ':' + k; if (pk !== this.pk) { this.pk = pk; this.pic.hidden = k === 6; this.pic.innerHTML = stages(L) }
    this.words()
    // the stub
    if (k === 6) { this.pick.hidden = true; put(this.a1, 'A depot does not grow'); put(this.a2, 'Build another where tills run over'); this.plate.hidden = true; return }
    this.pick.hidden = false; this.plate.hidden = false
    const x = this.n(), can = x.cost <= s.cash[0], inc = ui.income()
    if (this.left-- <= 0 || this.gk !== p + ':' + L + ':' + x.n) { this.left = 8; this.gk = p + ':' + L + ':' + x.n; this.gain = 0; for (const [, d, o] of S.preview(g, p, k, x.n)) if (o === 0) this.gain += d }
    put(this.a1, 'Raise ' + (x.n === 1 ? 'one floor' : word(x.n) + ' floors')); put(this.a2, can ? signed(this.gain, short) + ' a second' : 'Ready in ' + span((x.cost - s.cash[0]) / Math.max(1e-9, inc)))
    put(this.cost, price(x.cost)); cls(this.plate, 'long', (this.cost.textContent || '').length > 13)
    this.stub.setAttribute('aria-disabled', String(!can)); cls(this.plate, 'wait', !can)
    this.fill.style.transform = `scaleX(${can ? 1 : Math.min(1, s.cash[0] / x.cost).toFixed(3)})`
  }
  private gain = 0; private gk = ''
  private words(): void {
    const { ui, p } = this, g = ui.g, s = g.s, k = s.ty[p], L = s.lv[p], w = why(g, p, k, L, ui.rivalIn()), v = visits(g, p), left = 10 - (L % 10), T = (L / 10) | 0, more = E.FL[Math.min(E.FL.length - 1, L + left)] / E.FL[L]
    const ok = E.calmCost(s, p) <= s.cash[0], reno = s.unlocks ? s.earn[0] >= S.RENOVATE_AT : true
    const key = [unfolded, w.line, v.line, left, s.trb[p] >= 10, s.trb[p] >= 20, ok, reno, w.factors.map(f => f.note).join()].join('|')
    if (key === this.wk) return
    this.wk = key
    cls(this.sheet.el, 'open', unfolded)
    const trb = s.trb[p]
    const line = trb >= 30 ? 'It is burning. The engines are on their way.' : trb >= 20 ? 'Trouble has halved what it earns, and it spreads.' : trb >= 10 ? 'Trouble at the door keeps a fifth of the customers away.' : v.warn && v.lost > 0.2 && s.run[0].some(r => r.stops.length) ? (v.who.length ? v.line : v.lost > 0.95 ? 'The till is full, and nobody comes for it.' : cap(share(v.lost)) + ' is lost: nobody comes in time.') : w.line
    put(this.why, line); cls(this.why, 'ill', trb >= 10)
    const calm = trb >= 10 && trb < 30 ? el('button.inkword.hot', { 'aria-disabled': String(!ok), onclick: () => this.calm() }, 'Calm it for ' + price(E.calmCost(s, p))) : null
    if (!unfolded) { swap(this.more, calm); this.more.hidden = !calm; return }
    this.more.hidden = false
    const idle = S.runners(g) > 0 && !v.who.length && k !== 6
    swap(this.more,
      line !== w.line ? el('p.why', w.line) : null,
      el('ul.factors', w.factors.map(f => el('li' + (f.good ? '.good' : '.ill'), el('span', f.text), el('i.num', f.note)))),
      k !== 6 ? el('p.row', `${cap(word(L))} floor${L === 1 ? '' : 's'}. ${cap(word(left))} more to the ${ordinal(T + 1)} storey, and it earns ${more >= 1.9 ? 'twice as much' : share(more - 1) + ' more'}.`) : null,
      k !== 6 ? el('p.row' + (v.warn && v.lost > 0.05 ? '.ill' : ''), v.line) : null,
      el('div.quiets', calm, idle ? el('button.inkword', { onclick: () => this.join() }, 'Send a runner') : v.who.length ? el('button.inkword', { onclick: () => ui.open('runners') }, 'Change the round') : null, reno && p !== s.landmark ? el('button.inkword', { onclick: () => this.renovate() }, 'Make it something else') : null))
  }
  private calm(): void { const { ui, p } = this, c = E.calmCost(ui.g.s, p), e = ui.app.do.calm(p); if (e) ui.sorry(e, c - ui.cash); else { ui.buzz(10); this.wk = ''; this.refresh(); ui.redraw() } }
  /** Put this place on the round that loses least by it. */
  private join(): void {
    const { ui, p } = this, g = ui.g, s = g.s, n = S.runners(g)
    let b = -1, bs = 1e9, at: number[] = []
    for (let i = 0; i < n; i++) {
      const st = s.run[0][i]?.stops || []
      if (st.length >= 10) continue
      const best = insert(g, st, p), beats = S.loopBeats(s, best)
      if (beats < bs) { bs = beats; b = i; at = best }
    }
    if (b < 0) { ui.toast('Every round is full. Ten stops is all one runner can hold.'); return }
    const cards = s.run[0][b]?.cards || S.DEFAULT_CARDS.map(c => ({ ...c })), e = ui.app.do.setRunner(b, at, cards.map(c => ({ ...c })))
    if (e) ui.sorry(e); else { ui.toast(RUNNER[b] + ' comes by from now on.'); this.wk = ''; this.refresh() }
  }
  // ---------- making it something else ----------
  private change: TypeStrip | null = null
  private renovate(): void {
    const { ui, p } = this
    this.changing = true; ui.app.sound('page')
    const back = () => { this.changing = false; this.change = null; ui.fx.deltas = []; swap(this.sheet.body, this.main, el('div.dstub.paper', this.pick, this.stub)); this.wk = ''; this.shot = ''; this.refresh(); ui.redraw(); ui.mode = 'city' }
    this.change = new TypeStrip(ui, p, true, () => ui.redraw(), back)
    ui.mode = 'build'
    swap(this.sheet.body, el('div.change.paper', el('header', el('h2', 'A new trade'), el('p.softly', ui.name(p) + ' keeps seven tenths of what went into it.')), this.change.el)); this.refresh(); ui.redraw()
  }
  overlay(): Overlay | null { return this.change ? this.change.overlay() : null }
  gone(): void { this.ui.fx.deltas = [] }
  frame(): void { this.change?.frame() }
  key(k: string): boolean {
    if (this.changing) return this.change!.key(k)
    if (k === 'u') { this.raise(); return true }
    if (k === 'm') { const a = amount; amount = 2; this.raise(); amount = a; this.refresh(); return true }
    if (k === 'x') { amount = (amount + 1) % 3; (this.pick as any).set(amount); this.refresh(); return true }
    if (k === 'k') { this.calm(); return true }
    if (k === 'e' || k === 'Enter') { this.unfold(!unfolded); return true }
    return false
  }
}
function near(ui: UI, p: number): number { const s = ui.g.s, m = s.map; let n = 0; for (let i = m.ballI[p]; i < m.ballI[p + 1]; i++) { const j = m.ball[i]; if (j !== p && s.own[j] === 0 && s.ty[j] >= 0 && s.ty[j] !== 6) n++ } return n }
/** The cheapest place in a loop to put one more stop. */
export function insert(g: UI['g'], st: number[], p: number): number[] {
  if (st.includes(p)) return st
  let best = st.concat(p), bb = S.loopBeats(g.s, best)
  for (let i = 1; i < st.length; i++) { const a = st.slice(0, i).concat(p, st.slice(i)), b = S.loopBeats(g.s, a); if (b < bb) { bb = b; best = a } }
  return best
}
