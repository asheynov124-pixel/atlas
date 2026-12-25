// What every moment shares: a full-screen layer over the living city, a clock that can be hurried, and words for money and time.
import { el, isCalm, markup } from '../kit.ts'
import css from './moments.css'
export { fig, money, short, price, signed, cap, list, ordinal, share, an, span, tiny } from '../format.ts'
import type { App } from '../../app-api.ts'
export type { App }

let styled = false
export function style(): void {
  if (styled) return
  styled = true
  const s = document.createElement('style'); s.dataset.from = 'moments'; s.textContent = css
  document.head.appendChild(s)
}
export const host = (): HTMLElement => document.getElementById('ui') || document.body

let open = 0
/** A full-screen layer. While one stands, <html> carries .in-moment so the everyday interface can step back. */
export class Layer {
  el: HTMLElement; skipped = false; closed = false
  private wake: (() => void)[] = []; private keys: (e: KeyboardEvent) => void
  /** Escape, or whatever the moment decides it means */
  onescape: (() => void) | null = null
  private quiet: boolean
  constructor(name: string, o: { label?: string; quiet?: boolean; parent?: HTMLElement } = {}) {
    style()
    this.quiet = !!o.quiet
    this.el = el('div.mo.' + name, { role: 'dialog', 'aria-label': o.label || name })
    ;(o.parent || host()).appendChild(this.el)
    if (!this.quiet && ++open === 1) document.documentElement.classList.add('in-moment')
    this.keys = e => { if (this.closed) return; if (e.key === 'Escape' && this.onescape) { e.stopPropagation(); this.onescape() } }
    addEventListener('keydown', this.keys, true)
    void this.el.offsetHeight
    this.el.classList.add('in')
  }
  /** Wait that a skip cuts short. */
  wait(ms: number): Promise<void> {
    if (this.skipped || this.closed) return Promise.resolve()
    return new Promise(res => { const go = (): void => { clearTimeout(t); this.wake = this.wake.filter(w => w !== go); res() }; const t = setTimeout(go, ms); this.wake.push(go) })
  }
  /** fn(0..1) every frame for ms; a skip jumps to 1. */
  run(ms: number, fn: (k: number) => void): Promise<void> {
    if (this.skipped || this.closed) { fn(1); return Promise.resolve() }
    return new Promise(res => {
      let t0 = 0, ended = false
      const end = (): void => { if (ended) return; ended = true; this.wake = this.wake.filter(w => w !== end); fn(1); res() }
      const tick = (t: number): void => { if (ended) return; if (!t0) t0 = t; const k = (t - t0) / ms; if (k >= 1) { end(); return } fn(k); requestAnimationFrame(tick) }
      this.wake.push(end); requestAnimationFrame(tick)
    })
  }
  /** Hurry everything that is waiting. With `on`, the rest of the moment runs without waits until calm() is called again. */
  skip(): void { this.skipped = true; for (const w of this.wake.slice()) w() }
  nudge(): void { for (const w of this.wake.slice()) w() }
  resume(): void { this.skipped = false }
  async close(ms = 500): Promise<void> {
    if (this.closed) return
    this.closed = true; for (const w of this.wake.slice()) w()
    removeEventListener('keydown', this.keys, true)
    if (!this.quiet && --open === 0) document.documentElement.classList.remove('in-moment')
    this.el.classList.remove('in'); this.el.classList.add('out')
    await new Promise(r => setTimeout(r, isCalm() ? Math.min(ms, 200) : ms))
    this.el.remove()
  }
}
/** A promise with its key on the outside. */
export function later<T>(): { p: Promise<T>; done: (v: T) => void } { let done!: (v: T) => void; const p = new Promise<T>(r => { done = r }); return { p, done } }
export const paint = (): Promise<void> => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
export const out3 = (k: number): number => 1 - Math.pow(1 - k, 3)
export const inout = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
/** Numbers in prose: forty-one. */
export const count = (n: number): string => (n <= 20 ? SMALL[Math.max(0, n)] : n < 100 ? TENS[(n / 10) | 0] + (n % 10 ? '-' + SMALL[n % 10] : '') : n.toLocaleString('en-GB'))
export const many = (n: number, one: string, more = one + 's'): string => count(n) + ' ' + (n === 1 ? one : more)
/** 'eight hours', 'two days', 'forty minutes' of real time, for titles and prose. */
export function hours(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60))
  if (m < 60) return many(m, 'minute')
  const h = Math.round(m / 60)
  if (h < 36) return h === 1 ? 'an hour' : many(h, 'hour')
  return many(Math.round(h / 24), 'day')
}
export const clockTime = (d: Date): string => { const h = d.getHours(), m = d.getMinutes(); return ((h + 11) % 12) + 1 + ':' + String(m).padStart(2, '0') + (h < 12 ? ' in the morning' : h < 18 ? ' in the afternoon' : ' at night') }

/** The clock of the approved picture, larger. set(minutes since midnight). */
export function clockFace(): { el: SVGElement; set(min: number): void } {
  let ticks = ''
  for (let i = 0; i < 60; i++) { const a = (i * Math.PI) / 30, big = i % 5 === 0, r0 = big ? (i % 15 === 0 ? 14.2 : 15.6) : 17.4, x = Math.sin(a), y = -Math.cos(a); ticks += `<path d="M${(x * r0).toFixed(2)} ${(y * r0).toFixed(2)}L${(x * 18.4).toFixed(2)} ${(y * 18.4).toFixed(2)}" stroke-width="${big ? (i % 15 === 0 ? 1.1 : 0.7) : 0.22}"/>` }
  const e = markup<SVGElement>(`<svg class="clockface" viewBox="-24 -24 48 48" aria-hidden="true"><defs><radialGradient id="mocf" cx=".4" cy=".35"><stop offset="0" stop-color="#fff0cb"/><stop offset=".7" stop-color="#f3c67c"/><stop offset="1" stop-color="#b87732"/></radialGradient></defs><circle r="22.500" fill="#0b101a" opacity=".8"/><circle r="20.500" fill="url(#mocf)"/><circle r="19.200" fill="none" stroke="#3a2512" stroke-width=".25"/><g stroke="#3a2512">${ticks}</g><path class="hh" d="M-1.300 3-1 -8.200 0-11.200 1-8.200 1.300 3Z" fill="#23150a"/><path class="mh" d="M-.8 4.200-.45-15.800H.45L.8 4.200Z" fill="#23150a"/><circle r="1.500" fill="#7a2c12"/></svg>`)
  const hh = e.querySelector('.hh')!, mh = e.querySelector('.mh')!
  return { el: e, set(min) { hh.setAttribute('transform', `rotate(${((min / 2) % 360).toFixed(2)})`); mh.setAttribute('transform', `rotate(${((min * 6) % 360).toFixed(2)})`) } }
}
/** Letter by letter would be a typewriter; words arrive like subtitles instead. */
export function subtitle(text: string, cls = ''): HTMLElement {
  const e = el('p.sub-title' + (cls ? '.' + cls : ''), { 'aria-label': text })
  text.split(' ').forEach((w, i) => { e.appendChild(el('span', { style: `--i:${i}`, 'aria-hidden': 'true' }, w)); e.appendChild(document.createTextNode(' ')) })
  return e
}
export const store = {
  get(k: string): string | null { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string): boolean { try { localStorage.setItem(k, v); return true } catch { return false } },
  del(k: string): void { try { localStorage.removeItem(k) } catch { /* private window */ } },
}
