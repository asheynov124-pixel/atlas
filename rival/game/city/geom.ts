// Plan-space polygons (x,z; everything convex) and the mesh writer the whole city is built with.
export type V2 = number[]
export type Poly = V2[]
export const TAU = Math.PI * 2
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v)
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t
export const sstep = (a: number, b: number, x: number): number => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x) }
export type Rnd = () => number
export function rng(s: number): Rnd { return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
export const area = (P: Poly): number => { let a = 0; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }
export const cen = (P: Poly): V2 => { let x = 0, z = 0, a = 0; const o = P[0]; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n], c = (p[0] - o[0]) * (q[1] - o[1]) - (q[0] - o[0]) * (p[1] - o[1]); a += c; x += (p[0] + q[0] - 2 * o[0]) * c; z += (p[1] + q[1] - 2 * o[1]) * c } return a ? [x / (3 * a) + o[0], z / (3 * a) + o[1]] : [P[0][0], P[0][1]] }
/** Keep the side where nx*x + nz*z >= c. */
export function clip(P: Poly, nx: number, nz: number, c: number): Poly { const o: Poly = []; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n], a = nx * p[0] + nz * p[1] - c, b = nx * q[0] + nz * q[1] - c; if (a >= 0) o.push(p); if ((a >= 0) !== (b >= 0)) { const t = a / (a - b); o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]) } } return o }
export function tidy(P: Poly, m = 1.2): Poly {
  let o = P.filter((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > m })
  o = o.filter((p, i) => { const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]]; return Math.abs(u[0] * v[1] - u[1] * v[0]) > 0.03 * Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) })
  return o.length > 2 ? o : P
}
export const ccw = (P: Poly): Poly => (area(P) < 0 ? P.slice().reverse() : P)
/** Outward normal and length of an edge of a positively wound polygon. */
export const outN = (p: V2, q: V2): number[] => { const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1; return [dz / l, -dx / l, l] }
export function inrad(P: Poly): number { const c = cen(P); let r = 1e9; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], n = outN(p, q); r = Math.min(r, n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1])) } return r }
/** Mitred inset, keeps vertex count so tiers can be lofted. Where short corner edges would fold over, the shape shrinks towards its middle instead. */
export function inset(P: Poly, d: number): Poly {
  const n = P.length, ir = d > 0 ? inrad(P) : 1; if (d > 0) d = Math.min(d, ir * 0.93)
  const o = P.map((p, i) => { const a = outN(P[(i + n - 1) % n], p), b = outN(p, P[(i + 1) % n]); let k = 1 + a[0] * b[0] + a[1] * b[1]; k = Math.max(k, 0.35); return [p[0] - ((a[0] + b[0]) / k) * d, p[1] - ((a[1] + b[1]) / k) * d] })
  if (d > 0.8) for (let i = 0; i < n; i++) { const j = (i + 1) % n; if ((P[j][0] - P[i][0]) * (o[j][0] - o[i][0]) + (P[j][1] - P[i][1]) * (o[j][1] - o[i][1]) <= 0) { const c = cen(P), k = Math.max(0.06, 1 - d / Math.max(0.5, ir)); return P.map(p => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]) } }
  return o
}
export const inside = (P: Poly, x: number, z: number): boolean => { for (let i = 0; i < P.length; i++) { const p = P[i], n = outN(p, P[(i + 1) % P.length]); if (n[0] * (x - p[0]) + n[1] * (z - p[1]) > 0) return false } return true }
export interface Frame2 { c: V2; ax: V2; az: V2; hw: number; hd: number; at(u: number, v: number): V2; rect(u0: number, u1: number, v0: number, v1: number): Poly }
/** The heading the camera looks along, on the ground. Frontages are chosen to face it. */
export const YAW = 0.44
export const VIEW: V2 = [Math.sin(YAW), -Math.cos(YAW)]
export function frameAt(c: V2, ax: V2, az: V2, hw: number, hd: number): Frame2 {
  const at = (u: number, v: number): V2 => [c[0] + ax[0] * u + az[0] * v, c[1] + ax[1] * u + az[1] * v]
  return { c, ax, az, hw, hd, at, rect: (u0, u1, v0, v1) => ccw([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]) }
}
/** Biggest rectangle about the centroid, aligned to the frontage that faces the lens; +v is the front. */
export function frame(P: Poly): Frame2 {
  let b = 0, k = 0
  P.forEach((p, i) => { const e = outN(p, P[(i + 1) % P.length]), l = e[2] * (1 + 0.75 * -(e[0] * VIEW[0] + e[1] * VIEW[1])); if (l > b) { b = l; k = i } })
  const p = P[k], q = P[(k + 1) % P.length], n = outN(p, q), ax = [(q[0] - p[0]) / n[2], (q[1] - p[1]) / n[2]], az = [n[0], n[1]], c = cen(P)
  let W = 0, D = 0
  for (const p of P) { W = Math.max(W, Math.abs((p[0] - c[0]) * ax[0] + (p[1] - c[1]) * ax[1])); D = Math.max(D, Math.abs((p[0] - c[0]) * az[0] + (p[1] - c[1]) * az[1])) }
  let best = [4, 4], ba = 0
  for (let i = 1; i > 0.25; i -= 0.08) for (let j = 1; j > 0.25; j -= 0.08) { const w = W * i, d = D * j; if (w * d > ba && inside(P, c[0] + ax[0] * w + az[0] * d, c[1] + ax[1] * w + az[1] * d) && inside(P, c[0] + ax[0] * w - az[0] * d, c[1] + ax[1] * w - az[1] * d) && inside(P, c[0] - ax[0] * w + az[0] * d, c[1] - ax[1] * w + az[1] * d) && inside(P, c[0] - ax[0] * w - az[0] * d, c[1] - ax[1] * w - az[1] * d)) { ba = w * d; best = [w, d] } }
  return frameAt(c, ax, az, best[0], best[1])
}

export const M = { PLAIN: 0, ROOF: 1, RES: 2, OFF: 3, IND: 4, SHOP: 5, GLASS: 6, EM: 7, CLOCK: 8, WALK: 9, STEEL: 10, HOT: 11, GRASS: 12, TREE: 13, COPPER: 14, PAINT: 15, WATER: 16, COL: 17, SIGN: 18, ROAD: 19, TILE: 20, BULB: 21, CLOTH: 22 } as const
const CELL: Record<number, number[]> = { 2: [3.1, 3.5], 3: [2.7, 3.7], 4: [5.2, 6], 5: [4.6, 6], 17: [3.4, 99], 6: [2.2, 2.4] }
export type RGB = number[]
/** Who a surface belongs to: 0 the city, 1 you, 2 the rival, 9 whoever owns the plot being drawn. */
export const CITY = 0, YOU = 1, RIVAL = 2, PLOT = 9

export class Mesh {
  cz = 1 << 12; b: ArrayBuffer; f: Float32Array; u: Uint8Array; i8: Int8Array; n = 0; ix: number[] = []
  own = 0; lit = 0; seed = 0; t: RGB = [0.2, 0.2, 0.2]
  constructor(cz = 1 << 12) { this.cz = cz; this.b = new ArrayBuffer(cz * 32); this.f = new Float32Array(this.b); this.u = new Uint8Array(this.b); this.i8 = new Int8Array(this.b) }
  reset(): this { this.n = 0; this.ix.length = 0; this.own = 0; this.lit = 0; this.seed = 0; return this }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, m: number, g = 0): number {
    if (this.n >= this.cz) { this.cz *= 2; const b = new ArrayBuffer(this.cz * 32); new Uint8Array(b).set(this.u); this.b = b; this.f = new Float32Array(b); this.u = new Uint8Array(b); this.i8 = new Int8Array(b) }
    const o = this.n * 8, q = this.n * 32, f = this.f, B = this.u, I = this.i8
    f[o] = x; f[o + 1] = y; f[o + 2] = z; I[q + 12] = nx * 127; I[q + 13] = ny * 127; I[q + 14] = nz * 127; f[o + 4] = u; f[o + 5] = w
    B[q + 24] = m; B[q + 25] = this.own; B[q + 26] = this.lit * 255; B[q + 27] = this.seed; B[q + 28] = Math.sqrt(this.t[0]) * 255; B[q + 29] = Math.sqrt(this.t[1]) * 255; B[q + 30] = Math.sqrt(this.t[2]) * 255; B[q + 31] = g
    return this.n++
  }
  quad(a: number[], b: number[], c: number[], d: number[], m: number, U = 1, V = 1, u0 = 0, v0 = 0, g = 0): void {
    const e0 = b[0] - a[0], e1 = b[1] - a[1], e2 = b[2] - a[2]; let f0 = d[0] - a[0], f1 = d[1] - a[1], f2 = d[2] - a[2]
    if (Math.abs(f0) + Math.abs(f1) + Math.abs(f2) < 0.01) { f0 = c[0] - a[0]; f1 = c[1] - a[1]; f2 = c[2] - a[2] }
    let x = f1 * e2 - f2 * e1, y = f2 * e0 - f0 * e2, z = f0 * e1 - f1 * e0; const l = -(Math.hypot(x, y, z) || 1); x /= l; y /= l; z /= l
    const i = this.v(a[0], a[1], a[2], x, y, z, u0, v0, m, g); this.v(b[0], b[1], b[2], x, y, z, U, v0, m, g); this.v(c[0], c[1], c[2], x, y, z, U, V, m, g); this.v(d[0], d[1], d[2], x, y, z, u0, V, m, g)
    this.ix.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  loft(A: Poly, y0: number, B: Poly, y1: number, m: number, floors = 0): void {
    const n = A.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, p = A[i], q = A[j], r = B[j], s = B[i], L = Math.hypot(p[0] - q[0], p[1] - q[1]); if (L < 0.25) continue
      const C = CELL[m]; let mm = m, U = L, V = y1 - y0
      if (m === M.CLOCK) U = V = 100
      if (C) { if (L < C[0] * 0.8) mm = M.PLAIN; else { U = Math.max(1, Math.round(L / C[0])); V = floors || Math.max(1, Math.round((y1 - y0) / C[1])) } }
      this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [r[0], y1, r[1]], [s[0], y1, s[1]], mm, U, V, 0, 0, clamp(y0, 0, 255))
    }
  }
  wall(P: Poly, y0: number, y1: number, m: number, fl = 0): void { this.loft(P, y0, P, y1, m, fl) }
  cap(P: Poly, y: number, m: number = M.ROOF): void { const s = this.n; for (const p of P) this.v(p[0], y, p[1], 0, 1, 0, p[0], p[1], m); for (let i = 2; i < P.length; i++) this.ix.push(s, s + i - 1, s + i) }
  box(P: Poly, y0: number, y1: number, m: number, cm?: number): void { this.wall(P, y0, y1, m); this.cap(P, y1, cm ?? (m === M.EM || m === M.BULB ? m : M.PLAIN)) }
  flat(P: Poly, y: number): void { const I = inset(P, 0.7); this.loft(P, y, P, y + 1.1, M.PLAIN); this.loft(P, y + 1.1, I, y + 1.1, M.PLAIN); const R = I.slice().reverse(); this.loft(R, y + 0.1, R, y + 1.1, M.PLAIN); this.cap(I, y + 0.1) }
  band(P: Poly, y: number, h = 0.7, o = 0.25, m: number = M.EM): void { const Q = inset(P, -o); this.wall(Q, y, y + h, m); this.loft(Q, y + h, inset(P, 0.2), y + h, m) }
  cornice(P: Poly, y: number, o = 0.7): void { const Q = inset(P, -o); this.loft(P, y - 0.6, Q, y, M.PLAIN); this.wall(Q, y, y + 0.6, M.PLAIN); this.loft(Q, y + 0.6, P, y + 0.6, M.PLAIN) }
  ring(x: number, z: number, r: number, n: number, ph = 0): Poly { return Array.from({ length: n }, (_, i) => { const a = ph + (i / n) * TAU; return [x + Math.cos(a) * r, z + Math.sin(a) * r] }) }
  cyl(x: number, z: number, r0: number, r1: number, y0: number, y1: number, n: number, m: number, top = 1): void {
    const s = this.n, C = CELL[m], U = C ? Math.max(3, Math.round((TAU * r0) / C[0])) : TAU * r0, V = C ? Math.max(1, Math.round((y1 - y0) / C[1])) : y1 - y0, ny = (r0 - r1) / Math.hypot(y1 - y0, r0 - r1)
    for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, c = Math.cos(a), k = Math.sin(a); this.v(x + c * r0, y0, z + k * r0, c * (1 - ny), ny, k * (1 - ny), (i / n) * U, 0, m); this.v(x + c * r1, y1, z + k * r1, c * (1 - ny), ny, k * (1 - ny), (i / n) * U, V, m); if (i) this.ix.push(s + i * 2 - 2, s + i * 2, s + i * 2 + 1, s + i * 2 - 2, s + i * 2 + 1, s + i * 2 - 1) }
    if (top && r1 > 0.3) this.cap(this.ring(x, z, r1, n), y1, m === M.EM ? m : M.PLAIN)
  }
  dome(x: number, z: number, r: number, y: number, h: number, n: number, m: number, R = 4): void {
    const s = this.n, g = m === M.GLASS
    for (let j = 0; j <= R; j++) { const t = ((j / R) * Math.PI) / 2, c = Math.cos(t), k = Math.sin(t); for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; this.v(x + Math.cos(a) * r * c, y + h * k, z + Math.sin(a) * r * c, Math.cos(a) * c, k, Math.sin(a) * c, g ? (i / n) * Math.round((TAU * r) / 2) : (i / n) * TAU * r, g ? j * 1.5 : h * k, m) } }
    for (let j = 0; j < R; j++) for (let i = 0; i < n; i++) { const a = s + j * (n + 1) + i, b = a + n + 1; this.ix.push(a, a + 1, b + 1); if (j < R - 1) this.ix.push(a, b + 1, b) }
  }
  /** Barrel vault over a rectangle in frame coordinates, ridge along u. */
  vault(F: Frame2, u0: number, u1: number, v0: number, v1: number, y: number, h: number, m: number, end = m, n = 6): void {
    const mid = (v0 + v1) / 2, r = (v1 - v0) / 2, s = this.n, len = u1 - u0, g = m === M.GLASS
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI, c = -Math.cos(a), k = Math.sin(a), p = F.at(u0, mid + c * r), q = F.at(u1, mid + c * r), w = g ? (i * 9.6) / n : a * r; this.v(p[0], y + k * h, p[1], F.az[0] * c, k, F.az[1] * c, 0, w, m); this.v(q[0], y + k * h, q[1], F.az[0] * c, k, F.az[1] * c, g ? Math.max(1, Math.round(len / 2.2)) : len, w, m); if (i) this.ix.push(s + i * 2 - 2, s + i * 2, s + i * 2 + 1, s + i * 2 - 2, s + i * 2 + 1, s + i * 2 - 1) }
    if (h < 1) return
    for (const u of [u0, u1]) { const sg = u === u1 ? 1 : -1, c = F.at(u, mid), k = this.v(c[0], y, c[1], F.ax[0] * sg, 0, F.ax[1] * sg, 0, 0, end), s2 = this.n; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI, p = F.at(u, mid - Math.cos(a) * r); this.v(p[0], y + Math.sin(a) * h, p[1], F.ax[0] * sg, 0, F.ax[1] * sg, (-Math.cos(a) * r) / 2.2, (Math.sin(a) * h) / 2.4, end); if (i) this.ix.push(k, s2 + i - 1, s2 + i) } }
  }
  gable(F: Frame2, u0: number, u1: number, v0: number, v1: number, y: number, h: number, m: number, wm: number = M.PLAIN, over = 0.5): void {
    const mid = (v0 + v1) / 2, A = F.at(u0 - over, v0 - over), B = F.at(u1 + over, v0 - over), C = F.at(u1 + over, v1 + over), D = F.at(u0 - over, v1 + over), r0 = F.at(u0 - over, mid), r1 = F.at(u1 + over, mid), L = u1 - u0, W = (v1 - v0) / 2
    this.quad([B[0], y, B[1]], [A[0], y, A[1]], [r0[0], y + h, r0[1]], [r1[0], y + h, r1[1]], m, L, W); this.quad([D[0], y, D[1]], [C[0], y, C[1]], [r1[0], y + h, r1[1]], [r0[0], y + h, r0[1]], m, L, W)
    for (const u of [u0, u1]) { const a = F.at(u, v0), b = F.at(u, v1), r = F.at(u, mid); this.quad([a[0], y, a[1]], [b[0], y, b[1]], [r[0], y + h, r[1]], [r[0], y + h, r[1]], wm, wm === M.GLASS ? W : W * 2, h) }
  }
  hip(P: Poly, y: number, h: number, m: number, k = 0.8): void { const I = inset(P, inrad(P) * k); this.loft(inset(P, -0.5), y, I, y + h, m); this.cap(I, y + h, M.ROOF) }
  beam(p: number[], q: number[], w: number, m: number = M.STEEL): void {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(d[0], d[1], d[2]) || 1; let s = Math.abs(d[1] / l) > 0.9 ? [1, 0, 0] : [-d[2] / l, 0, d[0] / l]; const sl = Math.hypot(s[0], s[1], s[2]); s = s.map(v => ((v / sl) * w) / 2)
    const t = [(d[1] * s[2] - d[2] * s[1]) / l, (d[2] * s[0] - d[0] * s[2]) / l, (d[0] * s[1] - d[1] * s[0]) / l]
    const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(k => [s[0] * k[0] + t[0] * k[1], s[1] * k[0] + t[1] * k[1], s[2] * k[0] + t[2] * k[1]])
    for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; this.quad([p[0] + a[0], p[1] + a[1], p[2] + a[2]], [p[0] + b[0], p[1] + b[1], p[2] + b[2]], [q[0] + b[0], q[1] + b[1], q[2] + b[2]], [q[0] + a[0], q[1] + a[1], q[2] + a[2]], m, 1, l) }
  }
  tree(x: number, z: number, r: number, y = 0, R = 4, n = 7): void {
    const h = r * 1.5, s = this.n; this.seed = Math.abs(x * 7 + z * 13) & 255
    for (let j = 0; j <= R; j++) { const t = -1 + (j / R) * 2, c = Math.sqrt(Math.max(0, 1 - t * t)); for (let i = 0; i <= n; i++) { const a = (i / n) * TAU + j * 0.4, w = 1 + 0.22 * Math.sin((i % n) * 2.7 + j * 1.9 + x); this.v(x + Math.cos(a) * r * c * w, y + r * 0.9 + h * 0.62 * (t + 1), z + Math.sin(a) * r * c * w, Math.cos(a) * c, t, Math.sin(a) * c, x, z, M.TREE) } }
    for (let j = 0; j < R; j++) for (let i = 0; i < n; i++) { const a = s + j * (n + 1) + i, b = a + n + 1; if (j) this.ix.push(a, a + 1, b + 1); if (j < R - 1) this.ix.push(a, b + 1, b) }
  }
  /** Rooftop letters on a steel frame, always readable from the lens. row: line of the sign sheet. */
  sign(F: Frame2, u0: number, u1: number, v: number, y: number, h: number, row: number, m: number = M.SIGN): void {
    let a = F.at(u0, v), b = F.at(u1, v); const R = 16; if ((b[0] - a[0]) * -VIEW[1] + (b[1] - a[1]) * VIEW[0] < 0) [a, b] = [b, a]
    this.quad([a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], m, 1, (row + 1) / R, 0, row / R)
    const st = Math.max(4, (u1 - u0) / 5)
    for (let u = u0 + 1; u < u1; u += st) { const p = F.at(u, v - 0.4), q = F.at(u, v - 3); this.beam([p[0], y - 2.4, p[1]], [p[0], y + h, p[1]], 0.22); this.beam([q[0], y - 2.4, q[1]], [p[0], y + h * 0.8, p[1]], 0.18) }
  }
}
