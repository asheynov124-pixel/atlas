// Things that move: ribbons of light, sparks and coins, the vans with the lanterns, trains, scaffolding.
import { Mesh, M, PLOT, type Poly, type V2, inset, frameAt, clamp, rng } from './geom.ts'
import { C } from './buildings.ts'
import { type Track, along } from './layout.ts'

/** Reusable ribbon writer: 11 floats a vertex, a strength stream, triangles. */
export class Ribbon {
  v = new Float32Array(11 * 4096); d = new Float32Array(4096); ix = new Uint32Array(6 * 4096); nv = 0; ni = 0
  reset(): void { this.nv = 0; this.ni = 0 }
  private room(n: number): void { if (this.nv + n > this.d.length) { const g = (a: Float32Array, k: number) => { const b = new Float32Array(k); b.set(a); return b }, k = this.d.length * 2; this.v = g(this.v, 11 * k); this.d = g(this.d, k) } if (this.ni + n * 3 > this.ix.length) { const b = new Uint32Array(this.ix.length * 2); b.set(this.ix); this.ix = b } }
  /** One cross-section; join draws the band back to the one before. */
  row(x: number, y: number, z: number, nx: number, nz: number, hw: number, s: number, f: number, ci: number, sp: number, kind: number, ph: number, join: boolean): void {
    this.room(2); const v = this.v; for (let k = -1; k < 2; k += 2) { const o = this.nv * 11; v[o] = x + nx * hw * k; v[o + 1] = y; v[o + 2] = z + nz * hw * k; v[o + 3] = s; v[o + 4] = hw * k; v[o + 5] = 0; v[o + 6] = hw; v[o + 7] = ci; v[o + 8] = sp; v[o + 9] = kind; v[o + 10] = ph; this.d[this.nv++] = f }
    if (join) { const a = this.nv - 2, q = this.ix; q[this.ni++] = a - 2; q[this.ni++] = a - 1; q[this.ni++] = a + 1; q[this.ni++] = a - 2; q[this.ni++] = a + 1; q[this.ni++] = a }
  }
  path(P: Poly, y: number, hw: number, f: number | ((s: number, len: number) => number), ci: number, sp: number, kind: number, ph = 0, off = 0): void {
    const n = P.length; if (n < 2) return; let len = 0; if (typeof f !== 'number') for (let i = 1; i < n; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); let s = 0
    for (let i = 0; i < n; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; if (i) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); this.row(P[i][0] + nx * off, y, P[i][1] + nz * off, nx, nz, hw, s, typeof f === 'number' ? f : f(s, len), ci, sp, kind, ph, i > 0) }
  }
  /** The part of a track between two distances. */
  piece(T: Track, s0: number, s1: number, y: number, hw: number, f0: number, f1: number, ci: number, sp: number, kind: number, off = 0): void { const o = SC, n = Math.max(1, Math.ceil((s1 - s0) / 6)); for (let i = 0; i <= n; i++) { const s = s0 + ((s1 - s0) * i) / n; along(T, s, o); this.row(o[0] - o[3] * off, y, o[1] + o[2] * off, -o[3], o[2], hw, s, f0 + ((f1 - f0) * i) / n, ci, sp, kind, 0, i > 0) } }
  outline(P: Poly, y: number, hw: number, f: number, ci: number, sp: number, kind: number): void { const n = P.length, I = inset(P, hw), O = inset(P, -hw); let s = 0; for (let i = 0; i <= n; i++) { const j = i % n; if (i) s += Math.hypot(P[j][0] - P[i - 1][0], P[j][1] - P[i - 1][1]); const mx = (I[j][0] + O[j][0]) / 2, mz = (I[j][1] + O[j][1]) / 2, dx = (O[j][0] - I[j][0]) / 2 / hw, dz = (O[j][1] - I[j][1]) / 2 / hw; this.row(mx, y, mz, dx, dz, hw, s, f, ci, sp, kind, 0, i > 0) } }
  circle(x: number, z: number, r: number, y: number, hw: number, f: number, ci: number): void { const n = 40; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, c = Math.cos(a), k = Math.sin(a); this.row(x + c * r, y, z + k * r, c, k, hw, a * r, f, ci, 0, 4, 0, i > 0) } }
}
const SC = [0, 0, 0, 0]
/** Sparks: a fixed pool, no garbage. */
export class Sparks {
  max: number; x: Float32Array; life: Float32Array; out: Float32Array; n = 0; live = 0; r = rng(99)
  constructor(max: number) { this.max = max; this.x = new Float32Array(max * 12); this.life = new Float32Array(max); this.out = new Float32Array((max + 80) * 8) }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: number[], k: number, grav = 22, drag = 0.6, soft = 0): void { const i = this.n = (this.n + 1) % this.max, o = i * 12, a = this.x; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = vx; a[o + 4] = vy; a[o + 5] = vz; a[o + 6] = size * (soft ? -1 : 1); a[o + 7] = c[0] * k; a[o + 8] = c[1] * k; a[o + 9] = c[2] * k; a[o + 10] = grav; a[o + 11] = life; this.life[i] = life; void drag }
  /** Move everything and write instances after the first `at` slots; returns how many are alive. */
  step(dt: number, at: number): number {
    let m = at; const a = this.x, o = this.out
    for (let i = 0; i < this.max; i++) { let l = this.life[i]; if (l <= 0) continue; const q = i * 12; l -= dt; this.life[i] = l; if (l <= 0) continue; if (l > a[q + 11]) continue; const d = 1 - 0.7 * dt; a[q + 3] *= d; a[q + 5] *= d; a[q + 4] = a[q + 4] * d - a[q + 10] * dt; a[q] += a[q + 3] * dt; a[q + 1] += a[q + 4] * dt; a[q + 2] += a[q + 5] * dt; if (a[q + 1] < 0.4) { a[q + 1] = 0.4; a[q + 4] *= -0.35; a[q + 3] *= 0.6; a[q + 5] *= 0.6 } const f = clamp(l / a[q + 11] * 1.6, 0, 1), w = m * 8; if (m >= this.max + 80) break; const s = a[q + 6]; o[w] = a[q]; o[w + 1] = a[q + 1]; o[w + 2] = a[q + 2]; o[w + 3] = Math.abs(s) * (s < 0 ? 1.4 - f * 0.5 : 0.5 + f * 0.5); o[w + 4] = a[q + 7] * f; o[w + 5] = a[q + 8] * f; o[w + 6] = a[q + 9] * f; o[w + 7] = s < 0 ? 1 : 0; m++ }
    this.live = m - at; return m
  }
}
/** A delivery van with a lantern on its roof, 1 unit = 1 metre, nose along +x. */
export function vanMesh(kind: number): Mesh {
  const b = new Mesh(1 << 9), F = frameAt([0, 0], [1, 0], [0, 1], 4, 1.6); b.own = 0; b.t = [0.02, 0.02, 0.025]; b.box(F.rect(-3.6, 3.7, -1.5, 1.5), 0.45, 1.1, M.PLAIN)
  for (const u of [-2.3, 2.3]) for (const v of [-1.55, 1.55]) { const c = F.at(u, v); b.box(b.ring(c[0], c[1], 0.62, 6), 0.05, 1.2, M.PLAIN) }
  b.t = kind ? [0.16, 0.22, 0.3] : [0.34, 0.1, 0.05]; b.box(F.rect(-3.7, 1.2, -1.6, 1.6), 1.1, 3.5, M.PLAIN); b.t = kind ? [0.3, 0.36, 0.42] : [0.5, 0.38, 0.2]; b.box(F.rect(-3.75, 1.25, -1.65, 1.65), 3.5, 3.75, M.PLAIN); b.t = kind ? [0.16, 0.22, 0.3] : [0.34, 0.1, 0.05]; b.box(F.rect(1.25, 3.5, -1.4, 1.4), 1.1, 1.9, M.PLAIN); b.own = PLOT; b.lit = 1; b.wall(F.rect(1.3, 2.7, -1.3, 1.3), 1.9, 2.9, M.EM); b.t = [0.05, 0.05, 0.06]; b.cap(F.rect(1.2, 2.8, -1.4, 1.4), 2.95, M.PLAIN)
  b.box(F.rect(-1.9, -0.5, -0.7, 0.7), 3.75, 5.1, M.EM); b.t = [0.3, 0.2, 0.08]; b.loft(F.rect(-2.1, -0.3, -0.9, 0.9), 5.1, F.rect(-1.25, -1.15, -0.05, 0.05), 5.9, M.PLAIN); b.box(F.rect(3.5, 3.75, -1.2, 1.2), 1.2, 1.55, M.EM); return b
}
export function trainMesh(): Mesh { const b = new Mesh(1 << 8), F = frameAt([0, 0], [1, 0], [0, 1], 7, 1.6); b.own = 0; b.t = [0.12, 0.1, 0.08]; b.box(F.rect(-6.6, 6.6, -1.5, 1.5), 0.3, 1.2, M.PLAIN); b.own = PLOT; b.lit = 1; b.wall(F.rect(-6.6, 6.6, -1.5, 1.5), 1.2, 2.9, M.EM); b.t = [0.2, 0.12, 0.06]; b.own = 0; b.loft(F.rect(-6.8, 6.8, -1.7, 1.7), 2.9, F.rect(-6.4, 6.4, -0.8, 0.8), 3.7, M.PLAIN); b.cap(F.rect(-6.4, 6.4, -0.8, 0.8), 3.7, M.PLAIN); b.own = 3; b.box(F.rect(6.6, 6.8, -1, 1), 1, 1.6, M.EM); return b }
/** Poles, boards and a hoist round a rising building. */
export function scaffold(P: Poly, h: number, y0 = 0): Mesh {
  const b = new Mesh(1 << 10), Q = inset(P, -1.4), O = inset(P, -2.6); b.own = 0; b.t = [0.26, 0.18, 0.09]; h += 1; const lv = Math.max(1, Math.min(12, Math.round((h - y0) / 6))), dy = (h - y0) / lv, Y = (k: number) => y0 + k * dy
  Q.forEach((p, i) => { const q = Q[(i + 1) % Q.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / 9)); for (let k = 0; k < n; k++) { const x = p[0] + ((q[0] - p[0]) * k) / n, z = p[1] + ((q[1] - p[1]) * k) / n; b.beam([x, y0, z], [x, h + 2, z], 0.3, M.PLAIN) } for (let k = 1; k <= lv; k++) { const r = O[i], s = O[(i + 1) % O.length]; b.quad([p[0], Y(k), p[1]], [q[0], Y(k), q[1]], [s[0], Y(k), s[1]], [r[0], Y(k), r[1]], M.PLAIN); if (k & 1) b.beam([p[0], Y(k - 1), p[1]], [q[0], Y(k), q[1]], 0.2, M.PLAIN); if (k % 2 === 1) { b.own = 3; b.lit = 1; const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; b.cyl(m[0], m[1], 0.5, 0.4, Y(k) + 0.6, Y(k) + 1.6, 5, M.EM); b.own = 0 } } })
  return b
}
export const matrix = (o: Float32Array, x: number, y: number, z: number, dx: number, dz: number, s = 1): Float32Array => { o[0] = dx * s; o[1] = 0; o[2] = dz * s; o[3] = 0; o[4] = 0; o[5] = s; o[6] = 0; o[7] = 0; o[8] = -dz * s; o[9] = 0; o[10] = dx * s; o[11] = 0; o[12] = x; o[13] = y; o[14] = z; o[15] = 1; return o }
export { C }
export type { V2 }
