// A flat stand-in for the city, for the interface's own tests only. Same methods as the real one.
import { N, W } from '../../core/map.ts'
import type { CityView, Game, Overlay, Anchor, Burst, Frame } from '../types.ts'
const H = [10, 16, 18, 22, 20, 26, 14, 34, 52]
export class StubCity implements CityView {
  c!: HTMLCanvasElement; g!: Game; x = 0; y = 60; z = 1; o: Overlay | null = null; s = -1; w = 0; h = 0; d = 1; rf: Frame | null = null; fl: any = null
  async start(canvas: HTMLCanvasElement, g: Game): Promise<void> { this.c = canvas; this.g = g; this.resize() }
  sync(g: Game): void { this.g = g }
  resize(): void { this.d = Math.min(2, devicePixelRatio || 1); this.w = innerWidth; this.h = innerHeight; this.c.width = this.w * this.d; this.c.height = this.h * this.d }
  private pos(p: number): number[] { const col = p % W - 5.5, row = ((p / W) | 0) - 4.5 + (p >= 60 ? 0.55 : -0.55); const a = 74 * this.z; return [this.w / 2 + (col - row * 0.55) * a * 0.95 - this.x * this.z, this.h / 2 + (row * 0.62 + col * 0.3) * a - this.y * this.z] }
  private tall(p: number): number { const s = this.g.s; return s.ty[p] < 0 ? 5 : (H[s.ty[p]] + Math.min(70, s.lv[p] * 1.1)) * this.z }
  frame(dt: number): void {
    if (this.fl) { const f = this.fl; f.t += dt; const k = Math.min(1, f.t / f.ms), e = 1 - Math.pow(1 - k, 3); this.x = f.x0 + (f.x1 - f.x0) * e; this.y = f.y0 + (f.y1 - f.y0) * e; this.z = f.z0 + (f.z1 - f.z0) * e; if (k === 1) this.fl = null }
    const c = this.c.getContext('2d')!, s = this.g.s, dim = this.o?.dim || 0
    c.setTransform(this.d, 0, 0, this.d, 0, 0); c.fillStyle = '#0b1322'; c.fillRect(0, 0, this.w, this.h)
    const a = this.pos(48), b = this.pos(71); c.strokeStyle = '#1c3560'; c.lineWidth = 60 * this.z; c.beginPath(); c.moveTo(a[0] - 300, a[1] - 60); c.lineTo(b[0] + 300, b[1] + 20); c.stroke()
    c.lineWidth = 3 * this.z; c.strokeStyle = 'rgba(255,170,80,.3)'; c.beginPath(); for (const [p, q] of s.map.edges) { const A = this.pos(p), B = this.pos(q); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]) } c.stroke()
    for (let p = 0; p < N; p++) {
      const [x, y] = this.pos(p), h = this.tall(p), w = 25 * this.z, o = s.own[p]
      if (x < -60 || x > this.w + 60 || y < -20 || y > this.h + 140) continue
      const col = o === 0 ? ['#ffc069', '#b06a22', '#ffe2ae'] : o === 1 ? ['#8cc4ee', '#35638c', '#dff2ff'] : ['#27344d', '#1a2438', '#3a4a68']
      c.globalAlpha = 1 - dim * (o === 0 ? 0.35 : 0.75)
      const poly = (P: number[][], f: string) => { c.fillStyle = f; c.beginPath(); P.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.fill() }
      const F = [[x - w, y], [x, y + w * 0.45], [x + w, y], [x, y - w * 0.45]]
      poly([F[0], F[1], [F[1][0], F[1][1] - h], [F[0][0], F[0][1] - h]], col[0]); poly([F[1], F[2], [F[2][0], F[2][1] - h], [F[1][0], F[1][1] - h]], col[1]); poly(F.map(q => [q[0], q[1] - h]), col[2])
      if (p === this.s) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke() }
      c.globalAlpha = 1
    }
    const line = (stops: number[], closed: boolean, st: string, lw: number) => { c.strokeStyle = st; c.lineWidth = lw; c.lineJoin = 'round'; c.beginPath(); stops.forEach((p, i) => { const q = this.pos(p); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]) }); if (closed && stops.length > 2) c.closePath(); c.stroke() }
    for (const l of this.o?.loops || []) line(l.stops, l.closed, l.active ? (l.bad ? '#ff9a5a' : '#fff0c8') : 'rgba(255,200,120,.4)', l.active ? 5 : 3)
    for (const l of this.o?.rails || []) line(l.stops, false, l.active ? '#e8f4ff' : 'rgba(170,210,245,.5)', 5)
    for (const m of this.o?.marks || []) { const q = this.pos(m.p); c.strokeStyle = m.as === 'cannot' ? '#667' : m.as === 'take' || m.as === 'his' ? '#a9d5f5' : m.as === 'warn' ? '#ff9a6a' : '#ffd48a'; c.lineWidth = 2; c.beginPath(); c.ellipse(q[0], q[1], 27 * this.z, 14 * this.z, 0, 0, 7); c.stroke() }
  }
  pick(x: number, y: number): number { let b = -1, bd = 34 * Math.max(0.7, this.z); for (let p = 0; p < N; p++) { const q = this.pos(p), h = this.tall(p), d = Math.hypot(x - q[0], y - Math.max(q[1] - h, Math.min(q[1], y))); if (d < bd) { bd = d; b = p } } return b }
  anchor(p: number, out: Anchor = { x: 0, y: 0, on: false, k: 1 }): Anchor { const q = this.pos(p); out.x = q[0]; out.y = q[1] - this.tall(p) - 6; out.on = out.x > -20 && out.x < this.w + 20 && out.y > -20 && out.y < this.h + 20; out.k = this.z; return out }
  pan(dx: number, dy: number): void { this.fl = null; this.x = Math.max(-420, Math.min(420, this.x - dx / this.z)); this.y = Math.max(-330, Math.min(330, this.y - dy / this.z)) }
  zoomAt(x: number, y: number, f: number): void { this.fl = null; const z = Math.max(0.45, Math.min(2.4, this.z * f)), wx = (x - this.w / 2) / this.z + this.x, wy = (y - this.h / 2) / this.z + this.y; this.z = z; this.x = wx - (x - this.w / 2) / z; this.y = wy - (y - this.h / 2) / z }
  flyTo(p: number, o: any = {}): void { const pad = o.pad || { t: 0, r: 0, b: 0, l: 0 }, z = o.zoom || this.z, q = this.pos(p), wx = (q[0] - this.w / 2) / this.z + this.x, wy = (q[1] - this.h / 2) / this.z + this.y; this.fl = { t: 0, ms: o.ms ?? 600, x0: this.x, y0: this.y, z0: this.z, z1: z, x1: wx - (pad.l - pad.r) / 2 / z, y1: wy - (pad.t - pad.b) / 2 / z } }
  flyOver(): void { this.fl = { t: 0, ms: 800, x0: this.x, y0: this.y, z0: this.z, x1: 0, y1: 0, z1: 0.55 } }
  select(p: number): void { this.s = p }
  overlay(o: Overlay | null): void { this.o = o }
  burst(_k: Burst, _p: number, _a?: number): void {}
  photo(p: number, canvas: HTMLCanvasElement, as?: { type: number; level: number }): void {
    const c = canvas.getContext('2d')!, w = canvas.width, h = canvas.height, k = as ? as.type : this.g.s.ty[p], L = as ? as.level : this.g.s.lv[p], his = !as && this.g.s.own[p] === 1
    const gr = c.createRadialGradient(w * 0.5, h * 0.3, 4, w * 0.5, h * 0.5, h); gr.addColorStop(0, his ? '#28486b' : '#6b4520'); gr.addColorStop(1, '#090d16'); c.fillStyle = gr; c.fillRect(0, 0, w, h)
    const bw = w * 0.5, bh = h * (0.2 + Math.max(0, H[k] || 6) / 90 + Math.min(0.2, L / 300)); c.fillStyle = his ? '#9ccdf0' : '#ffc168'; c.fillRect((w - bw) / 2, h * 0.86 - bh, bw, bh)
    c.fillStyle = his ? '#22405c' : '#7d4712'; for (let y = h * 0.86 - bh + 6; y < h * 0.82; y += 14) for (let x = (w - bw) / 2 + 6; x < (w + bw) / 2 - 8; x += 13) c.fillRect(x, y, 5, 7)
  }
  replay(f: Frame | null): void { this.rf = f }
  quality(): number { return 1 } setQuality(): void {} stats(): Record<string, number> { return {} }
}
