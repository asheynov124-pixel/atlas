// The interface: gestures over the city, one paper at a time, and what is always there.
import css from './style.css'
import cssUi from './interface.css'
import { el, Sheet, button, isWide, isCalm, clamp, type SheetOptions } from './kit.ts'
import { money, tiny } from './format.ts'
import { Hud, type Door } from './hud.ts'
import { Fx, type Caption, type Till } from './fx.ts'
import { Deed } from './place.ts'
import { Build, HisDeed, NoDeed } from './build.ts'
import { Route, Rail } from './runners.ts'
import { CitySheet, RivalSheet, LedgerSheet, EventSheet, KeysSheet, TurnSheet } from './sheets.ts'
import { TITLE, sorry, mine } from './reasons.ts'
import * as V from './words.ts'
import { N } from '../../core/map.ts'
import * as E from '../../core/engine.ts'
import * as S from '../../core/solo.ts'
import type { App, Happening, UI as Face } from '../app-api.ts'
import type { Game, Overlay } from '../types.ts'
export type { App }

/** What a thumb does on the city while a paper wants it for itself (drawing a round, a rail line). */
export interface Tool { start(p: number): boolean; over(p: number): void; end(): void; tap(p: number): void }
export interface Panel { laid?(): void; kind: string; sheet: Sheet; p?: number; tool?: Tool; overlay?(): Overlay | null; refresh(): void; frame?(dt: number): void; gone?(): void; key?(k: string): boolean }
export type Mode = 'city' | 'build' | 'route' | 'rail'
/** A moment may take an event over: return true when it will show it itself. */
export type Taker = (h: Happening, ui: UI) => boolean | void | Promise<unknown>

let styled = false
export class UI {
  app: App; root: HTMLElement; touch: HTMLElement; hud: Hud; fx: Fx; panel: Panel | null = null; mode: Mode = 'city'; sel = -1; hover = -1
  /** the Club and the back room (files, spare copies, a new city), when the moments are there */
  club: (() => void) | null = null; backroom: (() => void) | null = null
  /** the moments lead adds takers here; the first that returns true (or a promise) has the event */
  takers: Taker[] = []
  private notch = 0; private tip: HTMLElement; private due = 0; private since = 0; private vx = 0; private vy = 0; private keys = new Set<string>(); private beat = 0
  /** what each runner's orders did since the game was opened: tally[runner][order] */
  tally: number[][] = []
  private pend: Happening[] = []; private hinted: Record<string, number>
  constructor(app: App, root?: HTMLElement) {
    this.app = app
    if (!styled) { styled = true; for (const t of [css, cssUi]) { const s = document.createElement('style'); s.textContent = t; document.head.appendChild(s) } }
    this.root = root || document.getElementById('ui') || document.body
    this.hinted = { ...((app.settings as any).seen || {}) }
    this.touch = el('div.touch', { 'aria-hidden': 'true' }); this.root.appendChild(this.touch)
    this.fx = new Fx(this.root)
    this.hud = new Hud(this, this.root)
    this.tip = el('div.tip', { hidden: true }); this.root.appendChild(this.tip)
    this.fx.home = () => this.hud.home()
    this.fx.arrive = last => { if (last) this.hud.bump() }
    this.gestures(); this.typing()
    this.resize(); this.refresh()
  }
  get g(): Game { return this.app.game }
  get cash(): number { return this.g.s.cash[0] }
  income(): number { return E.income(this.g.s, 0) }
  now(): number { return this.app.now }

  // ---------- names ----------
  rivalName(): string { return V.rivalName(this.g, this.app) }
  rivalShort(): string { return V.rivalShort(this.g, this.app) }
  /** The same inside a sentence: 'the Vales'. */
  rivalIn(): string { return this.rivalShort().replace(/^The /, 'the ') }
  name(p: number): string { return V.placeName(this.g, p) }
  district(p: number): string { return V.district(this.g.s.map.dis[p]) }
  /** Who leads each district: 0 you, 1 the rival, -1 nobody. */
  holds(): number[] {
    const s = this.g.s, a = new Array(8).fill(0), b = new Array(8).fill(0)
    for (let p = 0; p < N; p++) if (s.own[p] === 0) a[s.map.dis[p]] += s.rate[p]; else if (s.own[p] === 1) b[s.map.dis[p]] += s.rate[p]
    return a.map((x, i) => (x > b[i] ? 0 : b[i] > x ? 1 : -1))
  }

  // ---------- papers ----------
  sheet(kind: string, o: SheetOptions = {}): Sheet { return new Sheet(this.root, { ...o, kind }) }
  /** Put a paper on the table; the one before it goes. */
  lay(p: Panel, mode: Mode = 'city'): void {
    const old = this.panel
    this.panel = null
    if (old) { old.gone?.(); old.sheet.close() }
    this.panel = p; this.mode = mode; this.root.dataset.paper = p.kind; this.root.dataset.does = mode
    p.sheet.show(); this.redraw(); this.hud.refresh()
    this.safe(); p.laid?.()
  }
  /** Called by a sheet's onclose. */
  closed(p: Panel): void {
    if (this.panel !== p) return
    p.gone?.(); this.panel = null; this.mode = 'city'; delete this.root.dataset.paper; this.root.dataset.does = 'city'
    if (this.sel >= 0) { this.sel = -1; this.app.view.select(-1) }
    this.redraw(); this.hud.refresh(); this.safe()
  }
  close(): void { if (this.panel) { this.app.sound('close'); this.panel.sheet.close() } }
  /** CSS pixels the papers cover, so a place lands in the free part. */
  pad(): { t: number; r: number; b: number; l: number } {
    const wide = isWide(), q = this.panel?.sheet.el
    if (wide) return { t: 90, r: q ? (this.panel!.sheet.el.classList.contains('deed') ? 0 : q.offsetWidth + 28) : 0, b: 40, l: 0 }
    return { t: 120 + this.notch, r: 0, b: q ? Math.min(innerHeight * 0.62, q.offsetHeight + 10) : 76, l: 0 }
  }
  private safe(): void { const p = this.pad(); this.fx.safe = { t: isWide() ? 120 : (this.g.s.cnt[1] > 0 ? 148 : 104) + this.notch, r: p.r, b: p.b, l: 0 } }
  /** Say again what the city should show on top of itself. */
  redraw(): void { const v = this.app.view, o = this.panel?.overlay?.() ?? null; v.overlay(o) }
  open(kind: 'runners' | 'city' | 'rival' | 'ledger' | 'keys' | 'event' | 'turn' | 'rail'): void {
    this.app.sound(kind === 'ledger' || kind === 'rival' ? 'page' : 'open')
    this.app.view.select(-1); this.sel = -1
    if (kind === 'runners') this.lay(new Route(this), 'route')
    else if (kind === 'rail') this.lay(new Rail(this), 'rail')
    else if (kind === 'city') this.lay(new CitySheet(this))
    else if (kind === 'rival') this.lay(new RivalSheet(this))
    else if (kind === 'ledger') this.lay(new LedgerSheet(this))
    else if (kind === 'event') { if (this.g.event) this.lay(new EventSheet(this)) }
    else if (kind === 'turn') this.lay(new TurnSheet(this))
    else this.lay(new KeysSheet(this))
  }
  /** One of the four words was pressed. The same word again puts the paper away. */
  door(k: Door): void { if (this.panel?.kind === k) this.close(); else if (this.app.mode === 'city' || k === 'runners' || k === 'rival') this.open(k) }
  badge(k: Door): boolean {
    const g = this.g
    if (k === 'runners') { const n = S.runners(g); for (let i = 0; i < n; i++) if (!g.s.run[0][i] || !g.s.run[0][i].stops.length) return true; return g.era >= 2 && !(g.s.mapX.rails || []).some(r => r.length > 1) }
    if (k === 'city') return S.canTurn(g) || S.canFinale(g) && !g.flags.won
    if (k === 'rival') return g.hisHold > 0 || g.sale >= 0
    return false
  }
  /** Select a place and show its paper. */
  openPlace(p: number, fly = false): void {
    const g = this.g, s = g.s
    if (p < 0) { this.close(); return }
    this.sel = p; this.app.view.select(p)
    const now = this.panel as any, own = s.own[p] === 0 && s.ty[p] >= 0, his = s.own[p] === 1, no = S.canBuy(g, p)
    const Kind: any = own ? Deed : his ? HisDeed : no ? NoDeed : Build
    if (now && now.constructor === Kind && now.set && !now.changing) { now.set(p); this.redraw(); this.safe() }
    else { this.app.sound('open'); const n = new Kind(this, p); this.lay(n, Kind === Build ? 'build' : 'city'); this.sel = p; this.app.view.select(p) }
    this.bring(p, fly)
    // a tap while the camera was still moving may leave the place under the paper: look once more when all is still
    clearTimeout(this.again); this.again = setTimeout(() => { if (this.panel && this.sel === p && !this.held) this.bring(p) }, 900) as any
  }
  /** Move the camera only when the place would be hidden. */
  bring(p: number, always = false): void {
    const a = this.app.view.anchor(p), d = this.pad(), W = innerWidth, H = innerHeight
    if (always || !a.on || a.x < 48 || a.x > W - d.r - 48 || a.y < d.t + 30 || a.y > H - d.b - 44 || (isWide() && this.panel?.sheet.el.classList.contains('deed') && a.x > W - 460 && a.y > H - this.panel.sheet.el.offsetHeight - 60)) this.app.view.flyTo(p, { ms: isCalm() ? 1 : 520, pad: isWide() && this.panel?.sheet.el.classList.contains('deed') ? { ...d, r: 430 } : d })
  }
  /** Bring several places into the free part of the screen at once, stepping back only as far as they need. */
  gather(ps: number[]): void {
    if (!ps.length) return
    const xs = ps.map(p => p % 12), ys = ps.map(p => (p / 12) | 0), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mid = clamp(Math.round(my), 0, N / 12 - 1) * 12 + clamp(Math.round(mx), 0, 11), p0 = this.pad(), pad = { ...p0, t: p0.t + (isWide() ? 0 : 40) }
    const across = (innerWidth - pad.r) / (x1 - x0 + 1.6), down = (innerHeight - pad.t - pad.b) / (y1 - y0 + 1.6)
    let zoom = clamp(Math.min(across / 100, down / 90), 0.42, 1.3)
    const w = this.panel, ms = isCalm() ? 1 : 620
    this.app.view.flyTo(mid, { zoom, ms, pad })
    // the streets are not square to the screen: look where they really came to lie, and correct once or twice
    const look = (left: number): void => {
      if (this.panel !== w || this.held || !left) return
      const a = ps.map(p => this.app.view.anchor(p)), l = Math.min(...a.map(q => q.x)), r = Math.max(...a.map(q => q.x)), t = Math.min(...a.map(q => q.y)), b = Math.max(...a.map(q => q.y))
      const W = innerWidth - pad.r, H = innerHeight - pad.b
      if (l > 14 && r < W - 14 && t > pad.t && b < H - 14) return
      zoom = clamp(zoom * Math.min(1, (W - 60) / (r - l), (H - pad.t - 50) / (b - t)), 0.25, 1.3)
      const cx = (l + r) / 2, cy = (t + b) / 2; let at = mid, best = 1e9
      for (let p = 0; p < N; p++) { const q = this.app.view.anchor(p), d = Math.hypot(q.x - cx, q.y - cy); if (d < best) { best = d; at = p } }
      this.app.view.flyTo(at, { zoom, ms: ms * 0.7, pad }); setTimeout(() => look(left - 1), ms * 0.7 + 200)
    }
    setTimeout(() => look(2), ms + 200)
  }
  toast(t: string): void { this.hud.toast(t) }
  /** A core command refused: say why, kindly. */
  sorry(e: string, need = 0): void { this.app.sound('deny'); this.buzz(4); this.toast(this.no(e, need)) }
  no(e: string, need = 0): string { return e === 'not enough money' ? sorry(e, need, this.income()) : V.refusal(this.g, e) }
  buzz(ms = 8): void { if (this.app.settings.haptics && navigator.vibrate) try { navigator.vibrate(ms) } catch {} }
  speak(say: { t?: number; who: number; key: string; a: number; b: number }): void {
    const l = V.sayLine(this.g, say, this.app)
    if (l) this.hud.speak({ who: l.who, name: l.name, text: l.text, tap: say.who < 8 && this.app.mode === 'city' ? () => this.open('rival') : undefined })
  }
  /** Two buttons on a small paper. */
  confirm(title: string, text: string, yes: string, go: () => void, no = 'Not now'): void {
    const sh = this.sheet('ask', { title, label: title }), p: Panel = { kind: 'ask', sheet: sh, refresh() {} }
    ;(sh as any).o.onclose = () => this.closed(p)
    sh.body.append(el('p.large-print', text), el('div.duo', button(no, () => sh.close(), 'plain'), button(yes, () => { sh.close(); go() })))
    this.lay(p)
  }

  // ---------- money by hand ----------
  /** Empty one till. Taps close together make a chain whose notes climb. */
  collect(p: number): number {
    const x = this.app.do.tap(p)
    if (!(x > 0)) return 0
    const a = this.app.view.anchor(p), part = x / Math.max(1, this.income() * 20)
    this.fx.pay(a.x, a.y, clamp(Math.round(2 + part * 6), 3, 8)); this.fx.float(p, '+' + tiny(x))
    this.buzz(6)
    this.due = 0
    return x
  }

  // ---------- time ----------
  frame(dt: number, _now?: number): void {
    const v = this.app.view
    if (this.vx || this.vy) { if (!this.held) { v.pan(this.vx * dt, this.vy * dt); const f = Math.exp(-dt / 190); this.vx *= f; this.vy *= f; if (Math.hypot(this.vx, this.vy) < 0.02) this.vx = this.vy = 0 } }
    if (this.keys.size) { const k = (x: string) => (this.keys.has(x) ? 1 : 0), sp = 0.75 * dt; v.pan(sp * (k('ArrowLeft') + k('a') - k('ArrowRight') - k('d')), sp * (k('ArrowUp') + k('w') - k('ArrowDown') - k('s'))) }
    this.hud.frame(dt)
    this.since += dt; this.due -= dt
    if (this.due <= 0) { this.due = 200; this.refresh(); if (!this.hoverAt && !this.tip.hidden && v.pick(this.tipAt.x, this.tipAt.y) !== this.hover) this.hideTip() } // the city may have moved away under a mouse that lies still
    this.panel?.frame?.(dt)
    this.fx.frame(dt, v)
    if (this.hoverAt) this.point()
  }
  refresh(): void {
    const g = this.g, s = g.s, b = Math.floor(s.t / E.BEAT)
    if (b !== this.beat) { this.beat = b; for (const [side, r, c] of E.fired) if (side === 0) { const a = this.tally[r] || (this.tally[r] = []); a[c] = (a[c] || 0) + 1 } }
    this.safe(); this.hud.refresh(); this.panel?.refresh(); this.marks(); this.hints()
    if (this.pend.length && !this.busy()) this.show(this.pend.shift()!)
    if (g.event && g.event.choice < 0 && !g.event.done && this.app.mode === 'city' && this.panel?.kind !== 'event') this.hud.notice('event', V.eventCard(g).title, V.eventCard(g).from, () => this.open('event')); else this.hud.unnotice('event')
    if (this.app.mode === 'city' && S.canTurn(g) && this.panel?.kind !== 'turn') this.hud.notice('turn', V.turnTitle(g), 'Turn the era', () => this.turn()); else this.hud.unnotice('turn')
  }
  /** Things written over the roofs. */
  private marks(): void {
    const g = this.g, s = g.s, now = this.now(), caps: Caption[] = [], tills: Till[] = []
    if (this.mode === 'city') {
      const covered = new Set<number>()
      for (const r of s.run[0]) for (const p of r.stops) covered.add(p)
      for (const p of mine(g)) { if (s.ty[p] === 6 || s.rate[p] <= 0) continue; const f = E.peekTill(s, p, now) / Math.max(1e-9, E.capOf(s, p)); if (f >= (covered.has(p) ? 0.999 : 0.3)) tills.push({ p, f: Math.min(1, f) }) }
      if (tills.length > 26) { tills.sort((a, b) => s.rate[b.p] * b.f - s.rate[a.p] * a.f); tills.length = 26 }
      let fires = 0
      for (let p = 0; p < N; p++) if (s.own[p] >= 0 && s.trb[p] >= 30 && fires++ < 4) caps.push({ p, text: 'Fire at ' + this.name(p), col: '#ffab84', italic: true })
      if (s.bid[1]) caps.push({ p: s.bid[1].p, text: this.rivalShort() + ' is buying this', col: '#cbe7fb', italic: true })
      if (s.bid[0]) caps.push({ p: s.bid[0].p, text: 'Your offer', col: '#ffdca2', italic: true })
      if (s.landmark >= 0 && s.own[s.landmark] === 0) caps.push({ p: s.landmark, text: this.name(s.landmark), col: '#ffdca2' })
      if (g.guest >= 0 && s.own[g.guest] === 0) caps.push({ p: g.guest, text: 'A customer is waiting', col: '#fff0c8', italic: true })
      if (g.sale >= 0 && s.own[g.sale] === 1) caps.push({ p: g.sale, text: 'For sale', col: '#dcecf8' })
      const taken = new Set(caps.map(c => c.p)); this.fx.tills = tills.filter(t => !taken.has(t.p))
    } else this.fx.tills = []
    this.fx.captions = caps
  }
  private busy(): boolean { return document.documentElement.classList.contains('in-moment') }
  resize(): void { this.notch = parseFloat(getComputedStyle(this.hud.slips).top) - 146 || 0; this.fx.resize(); this.safe() }

  // ---------- things that happened ----------
  happen(h: Happening): void {
    for (const t of this.takers) { const r = t(h, this); if (r) return }
    this.pend.push(h); this.due = 0
  }
  private show(h: Happening): void {
    if (h.kind === 'say') this.speak(h.say)
    else if (h.kind === 'unlock') { this.toast(V.unlockLine(h.type)); this.hint('unlock') }
    else if (h.kind === 'runners') { this.hint(h.count === 1 ? 'runners' : 'runner-more') }
    else if (h.kind === 'defeat') this.toast(V.defeatLine(h.mogul, h.how))
    else if (h.kind === 'canFinale') this.toast('Somebody is at the door. Look under City.')
    else if (h.kind === 'era') this.toast(S.ERAS[h.era - 1] + ' begins.')
    else if (h.kind === 'return') this.toast('While you were away the city earned you ' + money(h.report.earned) + '.')
    else if (h.kind === 'finaleOver') this.toast(h.record.won === 0 ? 'The city is yours.' : 'Not tonight.')
  }
  turn(): void { for (const t of this.takers) if (t({ kind: 'canTurn' }, this)) return; this.open('turn') }
  away(f: number | null, _s: number): void { this.root.classList.toggle('away', f !== null) }
  appMode(m: App['mode']): void { this.panel?.sheet.close(); this.hud.hush(); this.root.dataset.mode = m; this.due = 0; this.fx.deltas = []; this.fx.numbers = []; this.fx.floats.length = 0 }
  note(t: string): void { this.toast(t) }

  // ---------- hints: once, and only when they matter ----------
  hint(key: string): boolean {
    if (this.hinted[key] || this.app.mode !== 'city') return false
    const t = V.hint(key)
    if (!t) return false
    this.hinted[key] = 1; (this.app.set as any)({ seen: { ...this.hinted } }); this.hud.toast(t, 4200 + t.length * 55)
    return true
  }
  private hintT = 0; private again = 0
  private hints(): void {
    if (this.busy() || this.since < this.hintT || this.app.mode !== 'city') return
    const g = this.g, s = g.s, now = this.now()
    const full = mine(g).some(p => s.rate[p] > 0 && E.peekTill(s, p, now) >= E.capOf(s, p) * 0.5)
    let hit = false
    if (full) hit = this.hint('collect')
    if (!hit && s.cnt[0] === 1 && s.cash[0] > 40) hit = this.hint('build')
    if (!hit && this.hinted.build && s.cnt[0] > 1 && this.panel?.kind === 'deed') hit = this.hint('upgrade')
    if (!hit && s.cnt[0] >= 5 && full) hit = this.hint('sweep')
    if (!hit && S.runners(g) > 0) hit = this.hint('runners')
    if (!hit && mine(g).some(p => s.trb[p] >= 10)) hit = this.hint('trouble')
    if (!hit && g.phase === 1 && s.t > s.takeoverFrom) hit = this.hint('takeover')
    if (!hit && g.guest >= 0) hit = this.hint('guest')
    if (!hit && g.sale >= 0) hit = this.hint('sale')
    if (!hit && g.phase === 1 && S.leaseLeft(g) <= 0) hit = this.hint('rival')
    if (!hit && g.era >= 2) hit = this.hint('rails')
    if (!hit && s.earn[0] > 4000) hit = this.hint('eye')
    if (!hit && isWide() && s.cnt[0] > 2) hit = this.hint('keys')
    if (hit) this.hintT = this.since + 16000
  }

  // ---------- gestures ----------
  private held = false; private hoverAt: { x: number; y: number } | null = null; private hoverT = 0; private tipAt = { x: 0, y: 0 }
  private gestures(): void {
    const t = this.touch, pts = new Map<number, { x: number; y: number }>(), v = () => this.app.view
    let moved = 0, t0 = 0, kind: 'none' | 'pan' | 'sweep' | 'draw' | 'pinch' = 'none', pd = 0, mx = 0, my = 0, timer = 0, lastT = 0, swept: Set<number> | null = null, sx = 0, sy = 0, aim = -1
    const over = (x: number, y: number) => { const p = v().pick(x, y); if (p >= 0 && this.g.s.own[p] === 0 && this.g.s.ty[p] >= 0 && !swept!.has(p)) { swept!.add(p); this.collect(p) } }
    const begin = (x: number, y: number) => { kind = 'sweep'; swept = new Set(); this.buzz(12); this.app.sound('tick'); this.fx.sweep(x, y); over(x, y) }
    t.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button) return
      e.preventDefault(); (document.activeElement as any)?.blur?.()
      try { t.setPointerCapture(e.pointerId) } catch {}
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.held = true; this.vx = this.vy = 0; this.hideTip()
      clearTimeout(timer)
      if (pts.size === 1) {
        moved = 0; t0 = lastT = e.timeStamp; kind = 'none'; sx = e.clientX; sy = e.clientY; aim = v().pick(sx, sy)
        const tool = this.panel?.tool
        if (tool) { const p = v().pick(sx, sy); if (p >= 0 && tool.start(p)) kind = 'draw' }
        else if (this.mode === 'city') timer = setTimeout(() => { if (kind === 'none' && pts.size === 1) begin(sx, sy) }, 300) as any
      } else { if (kind === 'draw') this.panel?.tool?.end(); kind = 'pinch'; const [a, b] = [...pts.values()]; pd = Math.hypot(a.x - b.x, a.y - b.y); mx = (a.x + b.x) / 2; my = (a.y + b.y) / 2 }
    })
    t.addEventListener('pointermove', e => {
      const q = pts.get(e.pointerId)
      if (!q) { if (e.pointerType === 'mouse') { this.hoverAt = { x: e.clientX, y: e.clientY }; this.hoverT = e.timeStamp } return }
      const dx = e.clientX - q.x, dy = e.clientY - q.y
      q.x = e.clientX; q.y = e.clientY; moved += Math.hypot(dx, dy)
      if (kind === 'pinch') {
        if (pts.size < 2) return
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), nx = (a.x + b.x) / 2, ny = (a.y + b.y) / 2
        if (pd > 0) v().zoomAt(nx, ny, d / pd)
        v().pan(nx - mx, ny - my); pd = d; mx = nx; my = ny
        return
      }
      if (kind === 'sweep') { const es = (e as any).getCoalescedEvents ? (e as any).getCoalescedEvents() : [e]; for (const c of es) { this.fx.sweep(c.clientX, c.clientY); over(c.clientX, c.clientY) } return }
      if (kind === 'draw') { this.fx.sweep(e.clientX, e.clientY); const p = v().pick(e.clientX, e.clientY); if (p >= 0 && moved > 8) this.panel?.tool?.over(p); return }
      if (kind === 'none' && moved > 8) { kind = 'pan'; clearTimeout(timer); v().pan(e.clientX - sx, e.clientY - sy); lastT = e.timeStamp; return }
      if (kind === 'pan') { v().pan(dx, dy); const dt = Math.max(1, e.timeStamp - lastT), k = Math.min(1, dt / 40); this.vx += (dx / dt - this.vx) * k; this.vy += (dy / dt - this.vy) * k; lastT = e.timeStamp }
    })
    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return
      clearTimeout(timer)
      if (pts.size) { if (kind === 'pinch') { const r = [...pts.values()][0]; sx = r.x; sy = r.y; kind = 'pan'; lastT = e.timeStamp } return }
      this.held = false
      if (kind === 'draw') { if (moved <= 8) { this.panel?.tool?.end(); this.panel?.tool?.tap(aim) } else this.panel?.tool?.end() }
      else if (kind === 'none' && e.type === 'pointerup') this.tapped(aim)
      else if (kind === 'pan' && e.timeStamp - lastT > 60) this.vx = this.vy = 0
      if (kind !== 'pan') this.vx = this.vy = 0
      kind = 'none'; swept = null; void t0
    }
    t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up)
    t.addEventListener('pointerleave', () => { this.hoverAt = null; this.hideTip() })
    t.addEventListener('contextmenu', e => e.preventDefault())
    // a mouse wheel zooms; two fingers on a trackpad move the city; a trackpad pinch (ctrl) zooms
    t.addEventListener('wheel', e => { e.preventDefault(); const mouse = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 60 && Number.isInteger(e.deltaY)); if (e.ctrlKey || mouse) v().zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY * (e.deltaMode ? 24 : 1), -120, 120) * (e.ctrlKey ? 0.012 : 0.0028))); else v().pan(-e.deltaX, -e.deltaY) }, { passive: false })
    for (const k of ['gesturestart', 'gesturechange']) document.addEventListener(k, e => e.preventDefault())
  }
  /** p: what was under the finger when it came down. The camera may have moved on since. */
  private tapped(p: number): void {
    const g = this.g, s = g.s
    if (this.panel?.tool) { this.panel.tool.tap(p); return }
    if (p < 0) { this.close(); return }
    const own = s.own[p] === 0 && s.ty[p] >= 0
    if (own && this.app.mode !== 'watch') this.collect(p)
    this.openPlace(p)
  }
  // ---------- mouse: a small label that follows the pointer ----------
  private hideTip(): void { this.tip.hidden = true; this.hover = -1 }
  private point(): void {
    const h = this.hoverAt!
    this.hoverAt = null; this.tipAt = h
    const p = this.app.view.pick(h.x, h.y)
    this.touch.style.cursor = p >= 0 ? 'pointer' : 'grab'
    if (p < 0) { this.hideTip(); return }
    if (p !== this.hover) {
      this.hover = p
      const g = this.g, s = g.s, k = s.ty[p], o = s.own[p], no = S.canBuy(g, p)
      const a = o >= 0 && k >= 0 ? this.name(p) : p === g.lamp ? 'The lamp' : 'Empty lot'
      const b = o === 0 && k >= 0 ? `${TITLE[k]}, level ${s.lv[p]}. ${k === 6 ? 'Keeps tills open' : money(s.rate[p]) + ' a second'}` : o === 1 ? `${this.rivalShort()}. ${money(s.rate[p])} a second` : no ? this.no(no) : 'Land for ' + money(E.landCost(s, 0, p))
      this.tip.className = 'tip ' + (o === 0 ? 'y' : o === 1 ? 'h' : '')
      this.tip.replaceChildren(el('b', a), el('span', b))
      this.tip.hidden = false
    }
    const w = this.tip.offsetWidth
    this.tip.style.transform = `translate(${clamp(h.x + 18, 8, innerWidth - w - 8)}px,${h.y + 190 > innerHeight ? h.y - 74 : h.y + 20}px)` // above the pointer near the foot, where the lesson is written
  }
  // ---------- keys ----------
  private typing(): void {
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || this.busy() || (e.target as any)?.matches?.('input,textarea')) return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's'].includes(k)) { this.keys.add(k); e.preventDefault(); return }
      if (k === 'Escape') { if (this.panel) this.close(); else this.app.view.flyOver({ ms: 700 }); return }
      if (this.panel?.key?.(k)) { e.preventDefault(); return }
      if (k === ' ') { e.preventDefault(); const p = this.hover >= 0 && this.g.s.own[this.hover] === 0 ? this.hover : this.sel; if (p >= 0 && this.g.s.own[p] === 0) this.collect(p); return }
      if (k === 'c') { this.sweepAll(); return }
      if (k === 'r') this.door('runners'); else if (k === 'o') this.door('city'); else if (k === 'v') this.door('rival'); else if (k === 'l') this.door('ledger'); else if (k === '?' || k === 'h') this.panel?.kind === 'keys' ? this.close() : this.open('keys')
      else if (k === '+' || k === '=') this.app.view.zoomAt(innerWidth / 2, innerHeight / 2, 1.2); else if (k === '-') this.app.view.zoomAt(innerWidth / 2, innerHeight / 2, 1 / 1.2)
      else if (k === 'p' && this.app.mode !== 'city') this.app.pause(!this.app.paused)
    })
    addEventListener('keyup', e => this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key)); addEventListener('blur', () => this.keys.clear())
  }
  /** Every till, richest first, with a coin from each. */
  sweepAll(): void { const s = this.g.s, now = this.now(), a = mine(this.g).filter(p => E.peekTill(s, p, now) > 0).sort((x, y) => E.peekTill(s, y, now) - E.peekTill(s, x, now)); const total = this.app.do.tapAll(); if (!total) return; a.slice(0, 14).forEach((p, i) => setTimeout(() => { const q = this.app.view.anchor(p); if (q.on) this.fx.pay(q.x, q.y, 3) }, i * 36)); this.toast('Collected ' + money(total) + '.') }
  dispose(): void { this.root.replaceChildren() }
}
/** What the app calls. */
export function createUI(app: App, root: HTMLElement): Face & { ui: UI } {
  const ui = new UI(app, root)
  return { ui, frame: (dt, now) => ui.frame(dt, now), happen: h => ui.happen(h), away: (f, s) => ui.away(f, s), mode: m => ui.appMode(m), note: t => ui.note(t), resize: () => ui.resize(), dispose: () => ui.dispose() }
}
