// What is always there: the money, the hour, the balance of the city, the voice across the river, four words at the bottom.
import { el, swap, put, cls, markup, isCalm } from './kit.ts'
import { fig, evening } from './format.ts'
import { CLOCK, lamp } from './glyphs.ts'
import { portrait } from './portraits.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import { DISTRICTS } from '../../core/map.ts'
import type { UI } from './ui.ts'

export type Door = 'runners' | 'city' | 'rival' | 'ledger'
const DOORS: [Door, string][] = [['runners', 'Runners'], ['city', 'City'], ['rival', 'Rival'], ['ledger', 'Ledger']]
export interface Line { who: string; name: string; text: string; ms?: number; tap?: () => void }

export class Hud {
  el: HTMLElement; slips: HTMLElement; dock: HTMLElement
  private ui: UI
  private num = el('b.num'); private unit = el('i'); private rate = el('span.rate.num'); private purse: HTMLElement
  private time = el('b.num'); private day = el('span.num'); private dial = markup<SVGElement>(CLOCK); private hh: Element; private mh: Element
  private bal: HTMLElement; private bar = el('i'); private you = el('span.y', 'You'); private him = el('span.h'); private wins = el('span.wins', { 'aria-hidden': 'true' }); private wkey = ''
  private doors: Record<string, HTMLElement> = {}
  private shown = -1; private lines: Line[] = []; private gram: HTMLElement | null = null; private gramT = 0; private toastEl: HTMLElement | null = null; private toastT = 0
  private play: HTMLElement | null = null; private pulse = 0
  constructor(ui: UI, host: HTMLElement) {
    this.ui = ui; this.hh = this.dial.querySelector('.hh')!; this.mh = this.dial.querySelector('.mh')!
    this.purse = el('button.purse', { 'aria-label': 'Ledger', onclick: () => ui.door('ledger') }, el('span.fig', this.num, this.unit), this.rate)
    this.bal = el('button.balance', { 'aria-label': 'Your share of the city', onclick: () => ui.door('rival') }, el('div.bar', this.bar), this.you, this.wins, this.him)
    this.slips = el('div.slips')
    this.dock = el('nav.doors', DOORS.map(([k, w]) => (this.doors[k] = el('button', { onclick: () => ui.door(k), hidden: true }, markup(lamp('amber', 9, 14)), w))))
    this.el = el('div.hud', this.purse, el('button.when', { 'aria-label': 'The city', onclick: () => ui.door('city') }, el('p', this.time, this.day), this.dial), this.bal, this.slips, this.dock)
    host.prepend(el('div.nightfall.top'), el('div.nightfall.foot')); host.appendChild(this.el)
  }
  /** Where coins land. */
  home(): { x: number; y: number } { const r = this.num.getBoundingClientRect(); return { x: r.left + Math.min(r.width, 90) * 0.55, y: r.top + r.height * 0.55 } }
  bump(): void { this.pulse = 1 }
  /** Every frame: only the money moves. */
  frame(dt: number): void {
    const cash = this.ui.g.s.cash[0]
    if (this.shown < 0 || isCalm() || Math.abs(cash - this.shown) > Math.max(1e3, this.shown) * 1e3) this.shown = cash
    const d = cash - this.shown
    this.shown = Math.abs(d) < Math.max(0.05, cash * 1e-4) ? cash : this.shown + d * (1 - Math.exp(-dt / (d < 0 ? 90 : 260)))
    const f = fig(this.shown + 1e-6)
    put(this.num, f[0])
    if (put(this.unit, f[1])) this.unit.className = f[1].length > 12 ? 'xlong' : f[1].length > 9 ? 'long' : ''
    if (this.pulse > 0) { this.pulse = Math.max(0, this.pulse - dt / 260); this.num.style.transform = this.pulse ? `scale(${(1 + 0.05 * Math.sin(this.pulse * 3.14)).toFixed(4)})` : '' }
    if (this.gram && (this.gramT -= dt) <= 0) this.hush()
    if (this.toastEl && (this.toastT -= dt) <= 0) { const t = this.toastEl; this.toastEl = null; t.classList.remove('in'); setTimeout(() => t.remove(), 300) }
  }
  /** Five times a second. */
  refresh(): void {
    const { ui } = this, g = ui.g, s = g.s, a = E.income(s, 0), b = E.income(s, 1), fin = !!g.flags.finale
    const r = fig(a)
    const rt = '+ ' + (r[0] + (r[1] ? ' ' + r[1] : '')) + ' a second'
    if (put(this.rate, rt)) cls(this.rate, 'long', rt.length > 25)
    const t = evening(ui.app.now ?? s.t)
    put(this.time, t.text); put(this.day, 'Day ' + (S.dayOf(g) + 1) + (fin ? ' of 60' : ''))
    this.hh.setAttribute('transform', `rotate(${((t.h % 12) * 30 + t.m / 2).toFixed(0)})`); this.mh.setAttribute('transform', `rotate(${t.m * 6})`)
    const rival = s.cnt[1] > 0
    this.bal.hidden = !rival
    if (rival) {
      this.bar.style.transform = `scaleX(${(a + b > 0 ? a / (a + b) : 0.5).toFixed(3)})`
      put(this.him, ui.rivalShort())
      const hold = ui.holds(), key = hold.join('')
      if (key !== this.wkey) { this.wkey = key; const mine = hold.filter(x => x === 0).length, his = hold.filter(x => x === 1).length; swap(this.wins, hold.slice().sort((x, y) => rank(x) - rank(y)).map(x => markup(lamp(x === 0 ? 'amber' : x === 1 ? 'ice' : 'dark', 6, 10)))); this.bal.setAttribute('aria-label', `You lead ${mine} districts of ${DISTRICTS.length}, ${ui.rivalName()} ${his}`) }
    }
    this.show('runners', S.runners(g) > 0); this.show('city', s.cnt[0] > 1 || g.era > 1); this.show('rival', rival || g.mem.length > 0); this.show('ledger', s.earn[0] > 60 || g.era > 1)
    for (const [k] of DOORS) { cls(this.doors[k], 'lit', !!ui.badge(k)); cls(this.doors[k], 'on', ui.panel?.kind === k) }
    this.transport()
  }
  private show(k: Door, on: boolean): void { const d = this.doors[k]; if (d.hidden === on) { d.hidden = !on; if (on) d.classList.add('fresh') } }
  /** The voice from across the river: a portrait and one line, that arrives, waits to be read, and leaves. */
  speak(l: Line): void { if (this.lines.length > 2) this.lines.shift(); this.lines.push(l); if (!this.gram) this.next(); else this.gramT = Math.min(this.gramT, 2600) }
  private next(): void {
    const l = this.lines.shift()
    if (!l) return
    const e = el('button.telegram', { 'aria-live': 'polite', onclick: () => { this.hush(); if (l.tap) l.tap() } }, markup(portrait(l.who, 'small')), el('span.words', el('q', l.text), el('small', l.name)))
    this.gram = e; this.gramT = l.ms || 3600 + l.text.length * 62
    this.slips.prepend(e); void e.offsetHeight; e.classList.add('in')
  }
  hush(): void { const e = this.gram; if (!e) return; this.gram = null; e.classList.remove('in'); setTimeout(() => { e.remove(); if (!this.gram) this.next() }, 420) }
  toast(text: string, ms = 0): void {
    if (this.toastEl) { this.toastEl.remove(); this.toastEl = null }
    const e = el('p.toast', { role: 'status' }, text); this.slips.appendChild(e); void e.offsetHeight; e.classList.add('in'); this.toastEl = e; this.toastT = ms || 1900 + text.length * 45
  }
  /** Something waits for an answer: a folded paper slip that stays until it is opened. */
  notice(id: string, text: string, sub: string, open: () => void): void {
    if (this.slips.querySelector(`[data-id="${id}"]`)) return
    const e = el('button.notice.paper', { 'data-id': id, onclick: open }, el('b', text), el('small', sub)); this.slips.appendChild(e); void e.offsetHeight; e.classList.add('in')
  }
  unnotice(id: string): void { const e = this.slips.querySelector(`[data-id="${id}"]`); if (e) { e.classList.remove('in'); setTimeout(() => e.remove(), 300) } }
  /** Pause, speed and leaving, while a duel is on the table or time is being played back. */
  private transport(): void {
    const { app } = this.ui, m = app.mode
    if (m === 'city') { if (this.play) { this.play.remove(); this.play = null } return }
    if (!this.play || this.play.dataset.m !== m) {
      this.play?.remove()
      const quit = el('button.w', { onclick: () => (m === 'finale' ? this.ui.confirm('Leave the table?', 'The duel is given up and the city goes on.', 'Give it up', () => app.leaveFinale()) : app.stopWatching()) }, m === 'finale' ? 'Give up' : 'Back to the city')
      const stop = el('button.w.stop', { onclick: () => { app.pause(!app.paused); this.transport() } }, 'Pause')
      const seek = el<HTMLInputElement>('input.seek', { type: 'range', min: 0, max: 1000, 'aria-label': 'Time', oninput: () => app.seek(+seek.value / 1000) })
      const sp = [1, 3, 6, 12].map(x => el('button.w.sp', { 'data-x': x, onclick: () => { app.setSpeed(x); this.transport() } }, x + '\u00d7'))
      this.play = el('div.playbar', { 'data-m': m }, m === 'finale' ? [stop, sp, quit] : [stop, seek, quit]); this.el.appendChild(this.play)
    }
    const b = this.play.querySelector('.stop')!; put(b, app.paused || (app.playback && !app.playback.playing) ? 'Go on' : 'Pause')
    this.play.querySelectorAll('.sp').forEach(x => cls(x, 'on', +(x as HTMLElement).dataset.x! === app.speed))
    const k = this.play.querySelector<HTMLInputElement>('.seek'), pb = app.playback
    if (k && pb && document.activeElement !== k) k.value = String(Math.round((pb.frame / Math.max(1, pb.frames - 1)) * 1000))
  }
}
const rank = (x: number): number => (x === 0 ? 0 : x === 1 ? 2 : 1)
