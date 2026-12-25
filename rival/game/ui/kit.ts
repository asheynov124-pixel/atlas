// The kit: small helpers every piece of the interface (and every full-screen moment) is made from.
// Tokens live in style.css as CSS variables. Import from here; never build a control by hand twice.
export type Child = Node | string | number | null | undefined | false | Child[]
export type Props = Record<string, any>

/** el('button.btn.ox', { onclick, 'aria-label': 'x', style: 'left:4px' }, 'Buy ', el('b', 'now'))
 *  tag.class.class ; props are optional. Functions starting with "on" become listeners, the rest attributes. */
export function el<T extends HTMLElement = HTMLElement>(spec: string, a?: Props | Child, ...kids: Child[]): T {
  const [tag, ...cls] = spec.split('.')
  const e = document.createElement(tag || 'div') as T
  if (cls.length) e.className = cls.join(' ')
  if (a !== null && typeof a === 'object' && !(a instanceof Node) && !Array.isArray(a)) props(e, a as Props)
  else if (a !== undefined) kids.unshift(a as Child)
  add(e, kids)
  if (tag === 'button' && !e.hasAttribute('type')) e.setAttribute('type', 'button')
  return e
}
export function props(e: Element, a: Props): void {
  for (const k in a) {
    const v = a[k]
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v)
    else if (k === 'html') e.innerHTML = v
    else if (k === 'text') e.textContent = v
    else if (k === 'class') e.setAttribute('class', ((e.getAttribute('class') || '') + ' ' + v).trim())
    else e.setAttribute(k, v === true ? '' : String(v))
  }
}
export function add(e: Node, kids: Child[]): void {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue
    if (Array.isArray(k)) add(e, k)
    else e.appendChild(k instanceof Node ? k : document.createTextNode(String(k)))
  }
}
export function clear(e: Node): void { while (e.firstChild) e.removeChild(e.firstChild) }
export function swap(e: Node, ...kids: Child[]): void { clear(e); add(e, kids) }
/** Set text only when it changed: no layout for nothing. */
export function put(e: Element, t: string): boolean { const x = e as any; if (x._t === t) return false; x._t = t; e.textContent = t; return true }
export function cls(e: Element, name: string, on: boolean): void { if (e.classList.contains(name) !== on) e.classList.toggle(name, on) }
/** Parse a piece of trusted SVG or HTML into one element. */
export function markup<T extends Element = HTMLElement>(html: string): T { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as T }

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
let forced: boolean | null = null
/** The player's own setting wins over the system's. null = follow the system. */
export function setCalm(v: boolean | null): void { forced = v; if (typeof document !== 'undefined') document.documentElement.classList.toggle('calm', isCalm()) }
/** True when motion should be kept to fades. */
export const isCalm = (): boolean => (forced === null ? !!mq && mq.matches : forced)
/** Side panels instead of bottom sheets. */
export const isWide = (): boolean => innerWidth >= 700
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x)
export const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms))

/** A button that buys once on a tap and keeps buying, faster and faster, while it is held.
 *  `fire(n)` gets the count so far and returns false to stop. */
export function holdButton(b: HTMLElement, fire: (n: number) => boolean | void): void {
  let timer = 0, n = 0, down = false, held = false
  const stop = () => { down = false; clearTimeout(timer); b.classList.remove('held') }
  const again = () => { if (!down) return; held = true; b.classList.add('held'); if (fire(n++) === false) { stop(); return } timer = setTimeout(again, Math.max(45, 190 * Math.pow(0.9, n))) as any }
  b.addEventListener('pointerdown', e => { if ((e as PointerEvent).button) return; down = true; held = false; n = 0; clearTimeout(timer); timer = setTimeout(again, 380) as any; try { b.setPointerCapture((e as PointerEvent).pointerId) } catch {} })
  b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('lostpointercapture', stop)
  b.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); return } fire(0) })
  b.addEventListener('contextmenu', e => e.preventDefault())
}

export interface SheetOptions {
  /** extra class on the paper: 'deed' 'dossier' 'ledger' 'plan' 'slip' or your own */
  kind?: string
  title?: string
  /** small line under the title */
  sub?: string
  /** called once when the sheet has been told to go, however it was closed */
  onclose?: () => void
  /** no grip, no drag, no close mark: the content has its own way out */
  bare?: boolean
  label?: string
}
/** A piece of paper that comes up from the bottom of a phone, or stands at the right of a wide screen.
 *  Drag the head down to put it away. Put your content in `.body`. */
export class Sheet {
  el: HTMLElement; body: HTMLElement; head: HTMLElement; open = false
  private o: SheetOptions; private gone = false
  constructor(host: HTMLElement, o: SheetOptions = {}) {
    this.o = o
    this.body = el('div.sheet-body')
    this.head = el('header.sheet-head', o.bare ? { hidden: true } : {}, el('i.grip', { 'aria-hidden': 'true' }),
      o.title ? el('h2', o.title) : null, o.sub ? el('p.sub', o.sub) : null,
      o.bare ? null : el('button.shut', { 'aria-label': 'Close', onclick: () => this.close() }, markup(CROSS)))
    this.el = el('section.sheet.paper' + (o.kind ? '.' + o.kind.split(' ').join('.') : ''), { role: 'dialog', 'aria-label': o.label || o.title || '' }, this.head, this.body)
    host.appendChild(this.el)
    if (!o.bare) this.drag()
  }
  show(): this { if (this.open) return this; this.open = true; void this.el.offsetHeight; this.el.classList.add('in'); return this }
  close(): void {
    if (this.gone) return
    this.gone = true; this.open = false; this.el.classList.remove('in'); this.el.classList.add('out'); this.el.style.transform = ''
    this.o.onclose && this.o.onclose()
    setTimeout(() => this.el.remove(), isCalm() ? 160 : 340)
  }
  /** Height covered on a phone, width covered on a wide screen. */
  covers(): { b: number; r: number } { const r = this.el.getBoundingClientRect(); return isWide() ? { b: 0, r: innerWidth - this.el.offsetLeft } : { b: r.height, r: 0 } }
  private drag(): void {
    let y0 = 0, on = false, dy = 0, t0 = 0
    this.head.addEventListener('pointerdown', e => { if (isWide() || (e.target as Element).closest('button')) return; on = true; y0 = e.clientY; dy = 0; t0 = e.timeStamp; this.head.setPointerCapture(e.pointerId); this.el.style.transition = 'none' })
    this.head.addEventListener('pointermove', e => { if (!on) return; dy = Math.max(0, e.clientY - y0); this.el.style.transform = `translateY(${dy}px)` })
    const up = (e: PointerEvent) => { if (!on) return; on = false; this.el.style.transition = ''; const v = dy / Math.max(1, e.timeStamp - t0); if (dy > 110 || (dy > 30 && v > 0.6)) this.close(); else this.el.style.transform = '' }
    this.head.addEventListener('pointerup', up); this.head.addEventListener('pointercancel', up)
  }
}
const CROSS = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5.5 5.2C9 9 14.500 14.300 18.800 18.600M18.600 5.400C14 9.600 9.400 14.500 5.300 18.900" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round"/></svg>'

/** The same cross on the larger papers, where a thumb expects it. */
export const shutMark = (shut: () => void): HTMLElement => el('button.shut', { 'aria-label': 'Close', onclick: shut }, markup(CROSS))
/** The oxblood price plate. kind: 'ox' (yours) 'ice' (against the rival) 'plain' (ink outline). */
export function button(text: Child, onclick: (() => void) | null, kind = 'ox', p: Props = {}): HTMLButtonElement {
  return el<HTMLButtonElement>('button.btn.' + kind, { ...p, ...(onclick ? { onclick } : {}) }, text)
}
/** A phrase inside a sentence that can be tapped to change it. */
export function phrase(text: string, onclick: (e: MouseEvent) => void, label?: string): HTMLButtonElement { return el<HTMLButtonElement>('button.phrase', { onclick, 'aria-label': label }, text) }
/** Words side by side, one of them chosen. Not a pill row: the chosen one is underlined in ink. */
export function choice(words: string[], at: number, pick: (i: number) => void, label = ''): HTMLElement & { set(i: number): void } {
  const bs = words.map((w, i) => el('button', { role: 'radio', onclick: () => { box.set(i); pick(i) } }, w))
  const box: any = el('div.choice', { role: 'radiogroup', 'aria-label': label }, bs)
  box.set = (i: number) => bs.forEach((b, j) => { b.setAttribute('aria-checked', j === i ? 'true' : 'false'); b.classList.toggle('on', j === i) })
  box.set(at)
  return box
}
/** A dashed perforation with punched ends, for tear-off stubs. */
export const perforation = (): HTMLElement => el('div.perf', { 'aria-hidden': 'true' })
