// One transparent canvas over the city: coins flying home, numbers over places, full tills, captions, the sweep of a thumb.
import { el, isCalm, clamp } from './kit.ts'
import type { Anchor, CityView } from '../types.ts'

interface Coin { x: number; y: number; cx: number; cy: number; t: number; d: number; s: number; live: boolean; last: boolean }
interface Float { p: number; x: number; y: number; t: number; d: number; text: string; col: string; size: number }
export interface Caption { p: number; text: string; col: string; italic?: boolean }
export interface Till { p: number; f: number }
const FONT = '"Hoefler Text","Baskerville","Bitstream Charter","Caladea",Georgia,serif'
const DID = '"Didot","Bodoni 72","Bitstream Charter","Caladea",Georgia,serif'
const NIGHT = 'rgba(5,9,18,.86)'

export class Fx {
  c: HTMLCanvasElement; g: CanvasRenderingContext2D; w = 0; h = 0; d = 1
  coins: Coin[] = []; floats: Float[] = []; trail: number[] = []; trailT = 0
  /** what each place gains or loses if the player goes ahead: [plot, change, owner] */
  deltas: { p: number; text: string; col: string; big: boolean }[] = []
  captions: Caption[] = []; tills: Till[] = []; numbers: { p: number; n: string; warn: boolean }[] = []
  safe = { t: 0, r: 0, b: 0, l: 0 }
  home: () => { x: number; y: number } = () => ({ x: 60, y: 60 })
  arrive: (last: boolean) => void = () => {}
  private a: Anchor = { x: 0, y: 0, on: false, k: 1 }; private dirty = false; private time = 0; private askAt = 0
  constructor(host: HTMLElement) { this.c = el<HTMLCanvasElement>('canvas.fx'); host.appendChild(this.c); this.g = this.c.getContext('2d') as CanvasRenderingContext2D; this.resize() }
  resize(): void { this.d = Math.min(2, devicePixelRatio || 1); this.w = innerWidth; this.h = innerHeight; this.c.width = this.w * this.d; this.c.height = this.h * this.d }
  /** Coins leave a roof and arc to the ledger in the corner. */
  pay(x: number, y: number, n: number): void {
    if (isCalm()) { this.arrive(true); return }
    for (let i = 0; i < n; i++) {
      let c = this.coins.find(k => !k.live)
      if (!c) { if (this.coins.length > 90) return; c = { live: false } as Coin; this.coins.push(c) }
      const a = (i / n) * 6.28 + x
      c.x = x + Math.cos(a) * 9; c.y = y + Math.sin(a) * 6; c.cx = x + Math.cos(a) * 60 + 40; c.cy = y - 90 - 30 * Math.sin(a * 2); c.t = -i * 38; c.d = 560 + i * 24; c.s = 4.6 + (i % 3) * 0.7; c.live = true; c.last = i === n - 1
    }
  }
  float(p: number, text: string, col = '#ffe2ae', size = 19): void { for (const f of this.floats) if (f.p === p && f.t < 500) f.y -= 20; this.floats.push({ p, x: 0, y: 0, t: 0, d: isCalm() ? 900 : 1250, text, col, size }); if (this.floats.length > 24) this.floats.shift() }
  sweep(x: number, y: number): void { this.trail.push(x, y); if (this.trail.length > 44) this.trail.splice(0, 2); this.trailT = 260 }
  frame(dt: number, view: CityView): void {
    this.time += dt
    // a phone short of memory may refuse this layer at first: go without, and ask again
    if (!this.g) { if (this.time > this.askAt) { this.askAt = this.time + 1500; this.g = this.c.getContext('2d') as CanvasRenderingContext2D } if (!this.g) { for (const c of this.coins) if (c.live) { c.live = false; if (c.last) this.arrive(true) } this.floats.length = 0; this.trail.length = 0; return } }
    const { g, a } = this
    const busy = this.deltas.length || this.captions.length || this.tills.length || this.numbers.length || this.floats.length || this.trail.length || this.coins.some(c => c.live)
    if (!busy && !this.dirty) return
    g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, this.w, this.h); this.dirty = !!busy
    if (!busy) return
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
    const S = this.safe, inside = (m = 0) => a.on && a.x > S.l + m && a.x < this.w - S.r - m && a.y > S.t && a.y < this.h - S.b
    // full tills: a small lamp on a stem that fills with gold
    for (const t of this.tills) {
      view.anchor(t.p, a)
      if (!inside()) continue
      const k = clamp(a.k, 0.62, 1.15), r = 7.5 * k, full = t.f >= 0.995, y = a.y - 13 * k - (full && !isCalm() ? Math.abs(Math.sin(this.time / 330 + t.p)) * 3.5 : 0)
      g.strokeStyle = 'rgba(255,214,150,.75)'; g.lineWidth = 1; g.beginPath(); g.moveTo(a.x, a.y + 3); g.lineTo(a.x, y + r); g.stroke()
      g.beginPath(); g.arc(a.x, y, r + 2, 0, 6.2832); g.fillStyle = 'rgba(8,12,22,.82)'; g.fill()
      if (full) { g.beginPath(); g.arc(a.x, y, r, 0, 6.2832); g.fillStyle = '#f7bd5c'; g.fill(); g.beginPath(); g.arc(a.x, y, r * 0.66, 0, 6.2832); g.strokeStyle = '#8a4c12'; g.lineWidth = 1.1 * k; g.stroke(); g.beginPath(); g.arc(a.x - r * 0.25, y - r * 0.3, r * 0.75, 3.5, 4.9); g.strokeStyle = '#fff3d2'; g.stroke() }
      else { g.beginPath(); g.arc(a.x, y, r - 1, -1.5708, -1.5708 + 6.2832 * t.f); g.strokeStyle = '#ffc474'; g.lineWidth = 2.6 * k; g.stroke() }
    }
    for (const c of this.captions) {
      view.anchor(c.p, a)
      if (!inside()) continue
      g.font = (c.italic ? 'italic ' : '') + '14px ' + FONT
      const w = g.measureText(c.text).width / 2 + 8, x = clamp(a.x, S.l + w, this.w - S.r - w)
      g.strokeStyle = c.col; g.globalAlpha = 0.6; g.lineWidth = 1; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x, a.y - 17); g.stroke(); g.globalAlpha = 1
      this.text(c.text, x, a.y - 22, c.col, 3.4)
    }
    for (const n of this.numbers) {
      view.anchor(n.p, a)
      if (!inside()) continue
      g.beginPath(); g.arc(a.x, a.y - 9, 11, 0, 6.2832); g.fillStyle = n.warn ? '#8f2a12' : 'rgba(9,14,25,.9)'; g.fill(); g.strokeStyle = n.warn ? '#ffb48f' : '#ffd79a'; g.lineWidth = 1.2; g.stroke()
      g.font = '14px ' + DID; g.fillStyle = '#fff0d0'; g.fillText(n.n, a.x, a.y - 4.3)
    }
    for (const n of this.deltas) {
      view.anchor(n.p, a)
      if (!inside()) continue
      g.font = (n.big ? '22px ' : '17px ') + DID
      this.text(n.text, a.x, a.y - 8, n.col, n.big ? 5 : 4.4)
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i]; f.t += dt
      if (f.t > f.d) { this.floats.splice(i, 1); continue }
      view.anchor(f.p, a)
      const k = f.t / f.d, e = 1 - Math.pow(1 - k, 3)
      g.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3; g.font = f.size + 'px ' + DID
      this.text(f.text, clamp(a.x, 40, this.w - 40), Math.max(S.t + 14, a.y - 14 - (isCalm() ? 0 : e * 40) + f.y), f.col, 4); g.globalAlpha = 1
    }
    if (this.trail.length > 3) {
      this.trailT -= dt
      g.lineCap = 'round'
      for (let i = 2; i < this.trail.length; i += 2) { const f = i / this.trail.length; g.globalAlpha = f * clamp(this.trailT / 260, 0, 1) * 0.85; g.strokeStyle = '#ffd99a'; g.lineWidth = 1 + 7 * f; g.beginPath(); g.moveTo(this.trail[i - 2], this.trail[i - 1]); g.lineTo(this.trail[i], this.trail[i + 1]); g.stroke() }
      g.globalAlpha = 1
      if (this.trailT <= 0) this.trail.length = 0
    }
    const to = this.home()
    for (const c of this.coins) {
      if (!c.live) continue
      c.t += dt
      if (c.t < 0) continue
      const k = Math.min(1, c.t / c.d), e = k * k * (3 - 2 * k), u = 1 - e, x = u * u * c.x + 2 * u * e * c.cx + e * e * to.x, y = u * u * c.y + 2 * u * e * c.cy + e * e * to.y
      if (k >= 1) { c.live = false; this.arrive(c.last); continue }
      const flip = Math.abs(Math.cos(c.t / 74 + c.x)), r = c.s * (1 - 0.25 * e)
      g.beginPath(); g.ellipse(x, y, Math.max(1.1, r * flip), r, 0.2, 0, 6.2832); g.fillStyle = flip > 0.75 ? '#ffe9b4' : '#f2aa3c'; g.fill(); g.lineWidth = 0.9; g.strokeStyle = '#7d4510'; g.stroke()
    }
  }
  private text(t: string, x: number, y: number, col: string, edge: number): void { const g = this.g; g.strokeStyle = NIGHT; g.lineWidth = edge; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y) }
}
