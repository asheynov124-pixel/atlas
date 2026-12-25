// The building grammar. Every business is f(mesh, footprint, stage) and grows into something with another silhouette;
// everything nobody owns is ordinary night fabric.
import { Mesh, M, PLOT, type Poly, type V2, type Rnd, type Frame2, type RGB, rng, mix, clamp, clip, tidy, cen, area, inset, inrad, inside, outN, frame, frameAt, ccw, VIEW } from './geom.ts'
import type { Lot } from './layout.ts'

export const C: Record<string, RGB> = { lime: [0.36, 0.33, 0.28], stone: [0.27, 0.255, 0.23], soot: [0.13, 0.12, 0.115], brick: [0.25, 0.115, 0.075], dbrick: [0.16, 0.078, 0.058], terra: [0.33, 0.19, 0.12], cream: [0.42, 0.37, 0.28], slate: [0.085, 0.1, 0.125], zinc: [0.17, 0.195, 0.22], copper: [0.12, 0.25, 0.215], tar: [0.075, 0.078, 0.085], tile: [0.2, 0.09, 0.06], steel: [0.07, 0.078, 0.09], green: [0.05, 0.09, 0.075], granite: [0.2, 0.205, 0.22], red: [0.36, 0.08, 0.05], gold: [0.5, 0.34, 0.12] }
export interface Emit { t: 0 | 1; x: number; y: number; z: number; s: number } // 0 smoke, 1 steam
export interface Built { h: number; c: V2; door: V2; foot: Poly; emits: Emit[]; i0: number } // i0: first index of the business itself
let EM: Emit[] = []
const emit = (t: 0 | 1, x: number, y: number, z: number, s = 1) => { EM.push({ t, x, y, z, s }) }
/** Stage of a building from its tier, 0..7. */
export const stageOf = (tier: number): number => (tier < 3 ? tier : tier < 5 ? 3 : tier < 8 ? 4 : tier < 11 ? 5 : tier < 15 ? 6 : 7)
export const SIGNS = ['HOTEL', 'THEATRE', 'EMPORIUM', 'WORKS', 'CAFÉ', 'MARKET', 'DEPOT', 'ROOMS', 'EXCHANGE', 'NEWS', 'TO LET', 'GRAND', 'OPERA', 'BAZAAR', 'PALACE', 'CINEMA']
const SIGN2 = [9, 7, 4, 3, 5, 15, 6, 0, 8]

function chimney(b: Mesh, x: number, z: number, y: number, h: number, r = 0.9): void { b.t = C.brick; const R = b.ring(x, z, r * 1.3, 4, 0.78); b.box(R, y, y + h, M.PLAIN) }
function waterTower(b: Mesh, x: number, z: number, y: number, s = 1): void { b.t = C.steel; for (const k of b.ring(x, z, 1.9 * s, 4, 0.4)) b.beam([k[0], y, k[1]], [k[0], y + 4 * s, k[1]], 0.3); b.t = [0.17, 0.115, 0.075]; b.cyl(x, z, 2.4 * s, 2.3 * s, y + 4 * s, y + 8.5 * s, 8, M.PLAIN, 0); b.t = C.slate; b.cyl(x, z, 2.7 * s, 0.1, y + 8.5 * s, y + 10.6 * s, 8, M.TILE, 0) }
/** Everything a real roof carries. dens 0..1 */
function roofscape(b: Mesh, P: Poly, y: number, r: Rnd, keep: number[][] = [], dens = 1): void {
  const F = frame(P), I = inset(P, 2.6); let W = 0, D = 0
  for (const p of P) { const x = p[0] - F.c[0], z = p[1] - F.c[1]; W = Math.max(W, Math.abs(x * F.ax[0] + z * F.ax[1])); D = Math.max(D, Math.abs(x * F.az[0] + z * F.az[1])) }
  const lit = b.own ? 0.5 : 0.1
  for (let u = -W + 5; u < W; u += 10) for (let v = -D + 4.4; v < D; v += 8.4) {
    if (r() > dens || keep.some(k => u > k[0] * F.hw - 3 && u < k[1] * F.hw + 3 && v > k[2] * F.hd - 2 && v < k[3] * F.hd + 2)) continue
    const fits = (w: number, d: number) => [[-w, -d], [w, -d], [w, d], [-w, d]].every(c => { const q = F.at(u + c[0], v + c[1]); return inside(I, q[0], q[1]) })
    if (!fits(1.4, 1.2)) continue
    const k = r()
    if (k < lit && fits(2.8, 1.6)) b.vault(F, u - 2.8, u + 2.8, v - 1.6, v + 1.6, y, 1.5, M.GLASS, M.GLASS, 4)
    else if (k < 0.86) { const w = 1.3 + r() * 1.7, d = 1 + r() * 1.2, h = 1.4 + r() * 2.2; b.t = [C.zinc, C.stone, C.dbrick, C.cream][(r() * 4) | 0]; const R = F.rect(u - w, u + w, v - d, v + d); b.wall(R, y, y + h, M.PLAIN); b.t = C.slate; b.cap(R, y + h, M.PLAIN) }
    else if (fits(2.6, 2.6)) { const c = F.at(u, v); waterTower(b, c[0], c[1], y, 0.8) }
  }
}
function attic(b: Mesh, P: Poly, y: number, h: number, d: number, r: Rnd, keep: number[][] = []): Poly { const A = inset(P, d), t = b.t; b.wall(A, y, y + h, M.RES, 1); b.cornice(A, y + h, 0.3); b.t = C.tar; b.flat(A, y + h + 0.4); b.t = t; roofscape(b, A, y + h + 0.55, r, keep); return A }
function dormers(b: Mesh, P: Poly, y: number, ins: number, step = 6.5): void {
  const own = b.t
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], n = outN(p, q); if (n[0] * VIEW[0] + n[1] * VIEW[1] > -0.12) continue // the lens hardly sees these
    const k = Math.floor(n[2] / step)
    for (let j = 0; j < k; j++) {
      const t = (j + 0.5) / k, x = mix(p[0], q[0], t) - n[0] * (ins * 0.3 + 0.4), z = mix(p[1], q[1], t) - n[1] * (ins * 0.3 + 0.4), ax = [(q[0] - p[0]) / n[2], (q[1] - p[1]) / n[2]], f = frameAt([x, z], [n[0], n[1]], ax, 1, 1)
      b.t = C.cream; const a = f.at(0.3, -0.9), c = f.at(0.3, 0.9), a2 = f.at(-1.8, -0.9), c2 = f.at(-1.8, 0.9)
      b.quad([a[0], y + 0.6, a[1]], [c[0], y + 0.6, c[1]], [c[0], y + 2.7, c[1]], [a[0], y + 2.7, a[1]], M.RES, 1, 1)
      b.quad([a2[0], y + 0.6, a2[1]], [a[0], y + 0.6, a[1]], [a[0], y + 2.7, a[1]], [a2[0], y + 2.7, a2[1]], M.PLAIN); b.quad([c[0], y + 0.6, c[1]], [c2[0], y + 0.6, c2[1]], [c2[0], y + 2.7, c2[1]], [c[0], y + 2.7, c[1]], M.PLAIN)
      b.t = own; const m = f.at(0.45, 0), m2 = f.at(-2.4, 0), e = f.at(0.45, -1.1), e2 = f.at(-2.2, -1.1), g = f.at(0.45, 1.1), g2 = f.at(-2.2, 1.1)
      b.quad([e[0], y + 2.6, e[1]], [e2[0], y + 2.6, e2[1]], [m2[0], y + 3.7, m2[1]], [m[0], y + 3.7, m[1]], M.TILE, 2, 1); b.quad([g2[0], y + 2.6, g2[1]], [g[0], y + 2.6, g[1]], [m[0], y + 3.7, m[1]], [m2[0], y + 3.7, m2[1]], M.TILE, 2, 1)
    }
  }
}
function mansard(b: Mesh, P: Poly, y: number, h: number, ins: number, tint: RGB = C.slate, dorm = true): Poly { b.t = tint; const I = inset(P, ins); b.loft(P, y, I, y + h, M.TILE); if (dorm) dormers(b, P, y, ins); b.t = C.tar; b.cap(I, y + h); b.t = C.zinc; b.wall(inset(I, -0.12), y + h - 0.25, y + h + 0.3, M.PLAIN); return I }
function turret(b: Mesh, x: number, z: number, r: number, y0: number, y1: number, rh: number, tint: RGB = C.slate, m: number = M.RES): void { const w = b.t; b.cyl(x, z, r, r, y0, y1, 9, m, 0); b.t = C.zinc; b.cyl(x, z, r + 0.4, r + 0.4, y1 - 0.3, y1 + 0.3, 9, M.PLAIN); b.t = tint; b.cyl(x, z, r + 0.3, 0.12, y1 + 0.3, y1 + rh, 9, M.TILE, 0); b.t = C.steel; b.beam([x, y1 + rh - 0.5, z], [x, y1 + rh + 3, z], 0.25); b.t = w }
function colonnade(b: Mesh, P: Poly, y0: number, y1: number): void { b.wall(inset(P, 1.3), y0, y1, M.COL); const s = b.t; P.forEach((p, i) => { const q = P[(i + 1) % P.length], n = outN(p, q); if (n[0] * VIEW[0] + n[1] * VIEW[1] > 0.5) return; const k = Math.max(2, Math.round(n[2] / 4)); for (let j = 0; j < k; j++) { const t = (j + 0.5) / k; b.cyl(mix(p[0], q[0], t) - n[0] * 0.6, mix(p[1], q[1], t) - n[1] * 0.6, 0.65, 0.55, y0, y1, 5, M.PLAIN, 0) } }); b.t = s; b.cornice(P, y1, 0.5); b.wall(P, y1, y1 + 1.6, M.PLAIN) }
/** Striped shop awnings around the street faces. */
function awnings(b: Mesh, P: Poly, y: number, out = 2.4, step = 5, A: RGB = C.red, B: RGB = C.cream): void {
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], N = outN(p, q); if (N[0] * VIEW[0] + N[1] * VIEW[1] > 0.4) continue; const k = Math.floor(N[2] / step); for (let j = 0; j < k; j++) { const a = (j + 0.1) / k, c = (j + 0.9) / k; b.t = j & 1 ? A : B; const s = [mix(p[0], q[0], a), mix(p[1], q[1], a)], e = [mix(p[0], q[0], c), mix(p[1], q[1], c)]; b.quad([s[0] + N[0] * out, y - 1.5, s[1] + N[1] * out], [e[0] + N[0] * out, y - 1.5, e[1] + N[1] * out], [e[0], y, e[1]], [s[0], y, s[1]], M.CLOTH, 3, 1) } }
}
function umbrella(b: Mesh, x: number, z: number, r: number, t: RGB, y = 0): void { b.t = C.steel; b.beam([x, y + 0.2, z], [x, y + 3, z], 0.2); b.t = t; b.cyl(x, z, r, 0.05, y + 2.5, y + 3.6, 8, M.CLOTH, 0) }
/** People standing about, coats and hats, a few under the lights. */
function folk(b: Mesh, F: Frame2, n: number, u0: number, u1: number, v0: number, v1: number, r: Rnd, y = 0.45): void { const o = b.own; b.own = 0; for (let i = 0; i < n; i++) { const q = F.at(mix(u0, u1, r()) * F.hw, mix(v0, v1, r()) * F.hd), h = 1.55 + r() * 0.3; b.t = [[0.3, 0.17, 0.1], [0.12, 0.15, 0.2], [0.36, 0.31, 0.22], [0.24, 0.06, 0.05], [0.09, 0.1, 0.1]][(r() * 5) | 0]; b.cyl(q[0], q[1], 0.42, 0.26, y, y + h - 0.2, 5, M.PLAIN, 0); b.t = [0.34, 0.23, 0.17]; b.cyl(q[0], q[1], 0.2, 0.17, y + h - 0.25, y + h + 0.1, 5, M.PLAIN, 0); b.t = [0.07, 0.065, 0.06]; b.cyl(q[0], q[1], 0.33, 0.12, y + h + 0.05, y + h + 0.28, 6, M.PLAIN) } b.own = o }
/** A string of bulbs between two points. */
function bulbs(b: Mesh, p: number[], q: number[]): void { const n = 5; let a = p; for (let i = 1; i <= n; i++) { const t = i / n, c = [mix(p[0], q[0], t), mix(p[1], q[1], t) - Math.sin(t * Math.PI) * 1.2, mix(p[2], q[2], t)]; b.quad([a[0], a[1] - 0.25, a[2]], [c[0], c[1] - 0.25, c[2]], [c[0], c[1] + 0.25, c[2]], [a[0], a[1] + 0.25, a[2]], M.BULB, Math.hypot(c[0] - a[0], c[2] - a[2]), 1); a = c } }
function clockTower(b: Mesh, T: Poly, y: number, h: number, tint: RGB, s: number): number { b.t = tint; b.wall(T, y, h, M.OFF); b.cornice(T, h, 0.6); const K = inset(T, 0.3); b.wall(K, h + 0.6, h + 0.6 + 2 * s * 0.94, M.CLOCK, 1); const z = h + 0.6 + 2 * s * 0.94; b.cornice(K, z, 0.8); b.band(K, z + 0.6, 0.6, 0.5); b.t = C.copper; b.loft(inset(K, -0.4), z + 1.2, inset(K, s * 0.75), z + 9, M.COPPER); const c = cen(T); b.cyl(c[0], c[1], 1.2, 1, z + 8.8, z + 12, 7, M.EM); b.cyl(c[0], c[1], 1.4, 0.1, z + 12, z + 18, 7, M.COPPER, 0); return z + 18 }
function chamfer(R: Poly, ch: number): Poly { const n = R.length, O: Poly = []; R.forEach((q, i) => { const k = (m: V2) => { const l = Math.hypot(m[0] - q[0], m[1] - q[1]); return [q[0] + ((m[0] - q[0]) / l) * ch, q[1] + ((m[1] - q[1]) / l) * ch] }; O.push(k(R[(i + n - 1) % n]), k(R[(i + 1) % n])) }); return O }
/** A great block round a court: roof ring, inner windows, a garden or a glass hall in the middle. Returns the ring's inner edge. */
function court(b: Mesh, P: Poly, y: number, depth: number, hall: boolean, r: Rnd): Poly {
  const I = inset(P, depth), R = I.slice().reverse(), t = b.t; b.wall(R, 0.3, y, M.RES); b.wall(inset(I, 0.5), y, y + 0.9, M.PLAIN); if (hall) { const f = frame(I), h = y * 0.45; b.cap(I, h - 0.4); b.vault(f, -f.hw, f.hw, -f.hd, f.hd, h, f.hd * 0.55, M.GLASS) } else { b.t = [0.035, 0.055, 0.03]; b.cap(I, 0.4, M.GRASS); const o = b.own; b.own = 0; const c = cen(I); for (let i = 0; i < 4; i++) { const a = i * 1.57 + r(), k = inrad(I) * 0.6; b.tree(c[0] + Math.cos(a) * k, c[1] + Math.sin(a) * k, 2.3 + r(), 0.4, 3, 6) } b.own = o; b.t = C.lime; b.cyl(c[0], c[1], 1.6, 1.3, 0.4, 2, 8, M.PLAIN); b.cyl(c[0], c[1], 0.6, 0.4, 2, 3.4, 6, M.EM) } b.t = t; return I
}
/** Mansard round a court: slopes outside and in, a walk of slates between, dormers to the street. */
function crownRing(b: Mesh, P: Poly, y: number, h: number, ins: number, depth: number, tint: RGB): void { const O = inset(P, ins), I = inset(P, depth - ins), J = inset(P, depth); b.t = tint; b.loft(P, y, O, y + h, M.TILE); dormers(b, P, y, ins); b.t = C.tar; b.loft(O, y + h, I, y + h, M.ROOF); b.t = tint; b.loft(I, y + h, J, y, M.TILE); b.t = C.zinc; b.wall(inset(O, -0.12), y + h - 0.25, y + h + 0.3, M.PLAIN) }
/** Shrink towards the middle; keeps chamfered corners sound where a mitred inset would fold. */
const shrink = (P: Poly, d: number): Poly => { const c = cen(P), k = Math.max(0.04, 1 - d / Math.max(0.5, inrad(P))); return P.map(p => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]) }
/** A stepped office shaft with piers at the corners. */
function shaft(b: Mesh, R: Poly, y: number, h: number, steps: number[], tint: RGB, top: 0 | 1 | 2 | 3, m: number = M.OFF): number {
  let Q = chamfer(R, Math.min(3, inrad(R) * 0.3)); const H = h - y
  steps.forEach((f, i) => { b.t = tint; const hh = H * f; b.wall(Q, y, y + hh, m); for (let k = 0; k < Q.length; k += 1) { const c = Q[k]; b.beam([c[0], y, c[1]], [c[0], y + hh + 2, c[1]], 1, M.PLAIN) } y += hh; b.t = C.tar; b.cap(Q, y); { const O = shrink(Q, -0.3); b.wall(O, y, y + 1.1, M.PLAIN); b.wall(O, y + 1.1, y + 1.8, M.EM); b.loft(O, y + 1.8, shrink(Q, 0.5), y + 1.8, M.PLAIN) } if (i < steps.length - 1) Q = shrink(Q, Math.min(3, inrad(Q) * 0.22)) })
  const c = cen(Q), r = inrad(Q) * 0.85
  if (top === 0) { b.t = C.lime; b.cyl(c[0], c[1], r, r * 0.9, y, y + 6, 10, M.COL); b.t = C.copper; b.dome(c[0], c[1], r * 1.05, y + 6, r * 1.1, 10, M.COPPER); b.beam([c[0], y + 5 + r, c[1]], [c[0], y + 14 + r, c[1]], 0.5); return y + 8 + r }
  if (top === 1) { b.t = C.copper; b.loft(Q, y + 1, shrink(Q, inrad(Q) * 0.85), y + 4 + r * 1.8, M.COPPER); b.cyl(c[0], c[1], 0.8, 0.5, y + 4 + r * 1.8, y + 9 + r * 1.8, 6, M.EM); b.beam([c[0], y + 9 + r * 1.8, c[1]], [c[0], y + 20 + r * 2, c[1]], 0.5); return y + 9 + r * 1.8 }
  if (top === 2) { b.t = C.zinc; b.cyl(c[0], c[1], r, 0.4, y, y + r * 4, 8, M.COPPER, 0); b.band(b.ring(c[0], c[1], r * 0.72, 8), y + r * 1.1, 0.9, 0.2); b.band(b.ring(c[0], c[1], r * 0.45, 8), y + r * 2.2, 0.9, 0.2); b.beam([c[0], y + r * 3.8, c[1]], [c[0], y + r * 5.5, c[1]], 0.5); b.cyl(c[0], c[1], 0.8, 0.8, y + r * 5.4, y + r * 5.4 + 1.6, 6, M.EM); return y + r * 3 }
  b.t = C.lime; b.cyl(c[0], c[1], r, r * 0.94, y, y + 7, 12, M.COL); b.band(b.ring(c[0], c[1], r, 12), y + 7, 0.9, 0.4); b.t = C.gold; b.dome(c[0], c[1], r, y + 7.8, r * 1.5, 12, M.GLASS); b.cyl(c[0], c[1], 1.1, 0.8, y + 7 + r * 1.45, y + 13 + r * 1.5, 7, M.EM); b.beam([c[0], y + 13 + r * 1.5, c[1]], [c[0], y + 24 + r * 1.5, c[1]], 0.5); return y + 10 + r * 1.5
}
function rotunda(b: Mesh, c: V2, R: number, y: number, h: number, dm: number, lantern = true): number { b.t = C.lime; b.box(b.ring(c[0], c[1], R * 1.22, 8, 0.39), y, y + 2, M.PLAIN); b.cyl(c[0], c[1], R, R, y + 2, y + 2 + h, 14, M.COL, 0); b.band(b.ring(c[0], c[1], R, 14), y + 2 + h, 0.7, 0.3); b.t = C.copper; b.dome(c[0], c[1], R * 1.02, y + 2.6 + h, R * 0.95, 14, dm); const t = y + 2.4 + h + R * 0.93; if (lantern) { b.cyl(c[0], c[1], R * 0.18 + 0.3, R * 0.16 + 0.3, t, t + 3.2, 7, M.EM); b.t = C.copper; b.cyl(c[0], c[1], R * 0.22 + 0.4, 0.1, t + 3.2, t + 5 + R * 0.3, 7, M.COPPER, 0) } return t + 5 }

type Fn = (b: Mesh, P: Poly, S: number, r: Rnd, F: Frame2, seed: number) => number
/* 0 Kiosk: a lantern on a corner, then a bazaar, then a galleria */
const kiosk: Fn = (b, P, S, r, F, seed) => {
  if (S === 0) {
    const c = F.c, R = Math.min(5.4, Math.min(F.hw, F.hd) * 0.62); b.t = [0.16, 0.15, 0.14]; b.box(b.ring(c[0], c[1], R * 1.5, 8, 0.39), 0.25, 0.8, M.WALK)
    b.t = C.green; b.cyl(c[0], c[1], R * 0.92, R * 0.92, 0.8, 2.4, 8, M.PLAIN, 0); b.cyl(c[0], c[1], R * 0.86, R * 0.86, 2.4, 6.2, 8, M.GLASS, 0); for (const k of b.ring(c[0], c[1], R * 0.92, 8)) b.beam([k[0], 0.8, k[1]], [k[0], 6.6, k[1]], 0.45, M.PLAIN)
    const O = b.ring(c[0], c[1], R * 1.55, 16), I = b.ring(c[0], c[1], R * 0.92, 16); for (let i = 0; i < 16; i++) { const j = (i + 1) % 16; b.t = i & 1 ? C.red : [0.5, 0.45, 0.34]; b.quad([O[i][0], 4.6, O[i][1]], [O[j][0], 4.6, O[j][1]], [I[j][0], 6.4, I[j][1]], [I[i][0], 6.4, I[i][1]], M.CLOTH, 1, 1) }
    b.band(b.ring(c[0], c[1], R * 0.95, 8), 6.3, 0.8, 0.3, M.BULB); b.t = C.copper; b.cyl(c[0], c[1], R * 1.12, R * 0.36, 7, 9.4, 8, M.COPPER, 0); b.dome(c[0], c[1], R * 0.4, 9.4, R * 0.42, 8, M.COPPER, 2); b.cyl(c[0], c[1], 0.7, 0.5, 9.4 + R * 0.4, 11.2 + R * 0.4, 6, M.EM)
    folk(b, F, 5, -0.5, 0.5, 0.55, 0.95, r); folk(b, F, 4, 0.5, 0.95, -0.5, 0.6, r); folk(b, F, 3, -0.95, -0.5, -0.4, 0.8, r)
    b.t = C.soot; for (const s of [-1, 1]) { const q = F.at(s * R * 2, R * 0.9); if (inside(P, q[0], q[1])) { b.box(b.ring(q[0], q[1], 1.3, 4, 0.3), 0.25, 1.3, M.PLAIN); b.t = [0.4, 0.34, 0.24] } }
    return 12
  }
  if (S === 1) {
    const hw = F.hw * 0.86, d = Math.min(F.hd * 0.5, 7); b.t = C.green; const Q = F.rect(-hw, hw, -d, d); b.wall(Q, 0.25, 1.6, M.PLAIN); b.wall(Q, 1.6, 6.2, M.GLASS); awnings(b, Q, 6, 3, 4.2); b.band(Q, 6.2, 0.9, 0.3, M.BULB); b.t = C.copper; b.gable(F, -hw, hw, -d, d, 7.1, 3.6, M.TILE, M.GLASS, 0.9)
    for (const s of [-1, 0, 1]) { const c = F.at(s * hw * 0.66, 0); b.t = C.copper; b.cyl(c[0], c[1], 1.6, 1.4, 9.4, 12, 6, M.EM); b.cyl(c[0], c[1], 1.9, 0.1, 12, 14.4, 6, M.COPPER, 0) } return 15
  }
  if (S === 2) {
    const h = 12; b.t = C.lime; b.wall(P, 0.2, 6, M.SHOP); awnings(b, P, 5.6, 2.8, 5); b.t = C.lime; b.wall(P, 6, h, M.IND, 1); b.cornice(P, h, 0.8); b.band(P, h + 0.6, 0.6, 0.7, M.BULB); b.t = C.tar; b.flat(P, h + 0.6); b.vault(F, -F.hw * 0.9, F.hw * 0.9, -F.hd * 0.42, F.hd * 0.42, h + 0.8, F.hd * 0.4, M.GLASS); const w = F.hw * 0.6; b.sign(F, -w, w, F.hd * 0.8, h + 4, w * 0.36, 13); return h + 10
  }
  // emporium and galleria
  const L = S - 2, H = 12 + 7 * L; b.t = C.lime; b.wall(P, 0, 5.6, M.SHOP); awnings(b, P, 5.6, 2.2, 6); b.t = [C.lime, C.stone, C.cream][seed % 3]; b.wall(P, 5.6, H, M.IND); b.cornice(P, H, 0.9); b.band(P, H + 0.6, 0.6, 0.8, M.BULB); b.t = C.tar; b.flat(P, H + 0.6)
  b.t = C.lime; const At = S > 3 ? attic(b, P, H + 0.8, 3.6 + L, 5.5, r, [[-0.9, 0.9, -0.5, 0.5]]) : P, f = frame(At), y = S > 3 ? H + 5 + L : H + 0.9
  b.vault(f, -f.hw * 0.85, f.hw * 0.85, -f.hd * 0.36, f.hd * 0.36, y, f.hd * 0.4, M.GLASS); if (S > 4) b.vault(frameAt(f.c, f.az, f.ax, f.hd, f.hw), -f.hd * 0.95, f.hd * 0.95, -f.hw * 0.24, f.hw * 0.24, y, f.hd * 0.42, M.GLASS)
  if (S > 5) { const t = rotunda(b, f.c, f.hd * (S > 6 ? 0.52 : 0.42), y + 2, S > 6 ? 18 : 9, M.GLASS); if (S > 6) for (const s of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const c = f.at(s[0] * f.hw * 0.86, s[1] * f.hd * 0.86); rotunda(b, c, 4, y - 3, 7, M.COPPER) } corner(b, P, H, L); return t }
  const w = f.hw * 0.72; b.sign(f, -w, w, f.hd * 0.92, y + 2.2, w * 0.34, 2); return corner(b, P, H, L)
}
function corner(b: Mesh, P: Poly, H: number, L: number): number { let k = 0, best = -1e9; P.forEach((p, i) => { const s = -(p[0] * VIEW[0] + p[1] * VIEW[1]); if (s > best) { best = s; k = i } }); const c = inset(P, 3.4)[k]; b.t = C.lime; b.cyl(c[0], c[1], 4.6, 4.6, 0, H + 5 + L, 11, M.RES, 0); b.band(b.ring(c[0], c[1], 4.6, 11), H + 5 + L, 0.7, 0.3); b.t = C.copper; b.dome(c[0], c[1], 4.8, H + 5.6 + L, 6.6, 11, M.COPPER); b.cyl(c[0], c[1], 1, 0.9, H + 11.8 + L, H + 14.4 + L, 6, M.EM); b.cyl(c[0], c[1], 1.2, 0.1, H + 14.4 + L, H + 19 + L, 6, M.COPPER, 0); return H + 17 + L }
/* 1 Homes: a row of gables, a mansion block, then twin towers over the park */
const homes: Fn = (b, P, S, r, F, seed) => {
  if (S < 2) {
    const n = S ? 5 : 3, h = S ? 12 : 8, w = (F.hw * 2) / n, tints = [C.brick, C.cream, C.terra, C.stone, C.dbrick]
    for (let i = 0; i < n; i++) { const u = -F.hw + i * w, f = frameAt(F.at(u + w / 2, 0), F.az, [-F.ax[0], -F.ax[1]], F.hd, w / 2), hh = h + ((i * 7) % 3) * 1.1; b.seed = (b.seed + 37) & 255; b.t = tints[(i * 2 + seed) % 5]; const Q = F.rect(u + 0.1, u + w - 0.1, -F.hd, F.hd * 0.8); b.wall(Q, 0, hh, M.RES); b.t = i & 1 ? C.tile : C.slate; b.gable(f, -F.hd, F.hd * 0.8, -w / 2, w / 2, hh, w * 0.62, M.TILE, M.PLAIN, 0.4)
      const g = F.at(u + w / 2, F.hd * 0.8 + 0.12); b.t = C.gold; b.quad([g[0] - F.ax[0], hh + 0.5, g[1] - F.ax[1]], [g[0] + F.ax[0], hh + 0.5, g[1] + F.ax[1]], [g[0] + F.ax[0] * 0.8, hh + 2.4, g[1] + F.ax[1] * 0.8], [g[0] - F.ax[0] * 0.8, hh + 2.4, g[1] - F.ax[1] * 0.8], M.GLASS); const c = F.at(u + w * 0.85, -F.hd * 0.3); chimney(b, c[0], c[1], hh, 5, 0.7); if (!(i % 2)) emit(1, c[0], hh + 5, c[1], 0.45)
      const s = F.at(u + w * 0.5, F.hd * 0.8 + 1); b.t = C.stone; b.box(b.ring(s[0], s[1], 0.9, 4, 0.8), 0, 0.9, M.PLAIN); const t = F.at(u + w * 0.9, F.hd * 0.8 + 1.9); if (i % 2 === 0) b.tree(t[0], t[1], 1.1, 0.2, 3, 6) }
    return h + 7
  }
  if (S < 5) {
    const H = [0, 0, 17, 25, 34][S]; b.t = [C.terra, C.cream, C.brick][seed & 1]; b.wall(P, 0, 4.4, S > 2 ? M.SHOP : M.RES, 1); b.cornice(P, 4.4, 0.3); b.wall(P, 5, H, M.RES); b.cornice(P, H, 0.7); const big = S > 2 && inrad(P) > 20, dp = clamp(inrad(P) * 0.5, 10, 15); if (big) { court(b, P, H, dp, false, r); b.t = b.t } let I = P; if (big) crownRing(b, P, H + 0.6, 5.5, 2.8, dp, S === 3 ? C.zinc : C.slate); else I = mansard(b, P, H + 0.6, 5.5, 2.8, S === 3 ? C.zinc : C.slate); const f = frame(I)
    if (S > 2) { b.t = C.cream; inset(P, 1.4).forEach((c, i) => { if (i < S) turret(b, c[0], c[1], 2.6, 5, H + 4, 7) }) }
    for (let i = 0; i < 4; i++) { const c = f.at((i / 1.5 - 1) * f.hw * 0.75, (i & 1 ? 0.45 : -0.45) * f.hd); if (big) { const q = inset(P, dp * 0.5), a = q[i % q.length], e = q[(i + 1) % q.length], m = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2]; chimney(b, m[0], m[1], H + 6, 4.4, 1.3); if (i === 1) emit(1, m[0], H + 10, m[1], 0.5); continue } chimney(b, c[0], c[1], H + 6, 4, 1); if (i === 1) emit(1, c[0], H + 10, c[1], 0.5) } if (!big) roofscape(b, I, H + 6.2, r, [], 0.8); return H + 11
  }
  const H = [30, 42, 52][S - 5], T = [58, 84, 122][S - 5]; b.t = C.terra; b.wall(P, 0, 5.4, M.SHOP); b.cornice(P, 5.4, 0.4); b.wall(P, 6, H, M.RES); b.cornice(P, H, 0.8); b.t = C.tar; b.flat(P, H + 0.6); b.band(P, H + 1.7, 0.5, 0.2); roofscape(b, P, H + 0.8, r, [[-1, 1, -0.6, 0.6]], 0.7)
  let top = 0; for (const s of [-1, 1]) { const R = F.rect(s * F.hw * 0.54 - F.hw * 0.32, s * F.hw * 0.54 + F.hw * 0.32, -F.hd * 0.6, F.hd * 0.55); top = shaft(b, R, H + 0.6, T, S > 6 ? [0.5, 0.25, 0.15, 0.1] : [0.55, 0.27, 0.18], C.terra, 1, M.RES) } { const o = b.own, G = inset(P, 2.2); b.own = 0; for (let i = 0; i < G.length; i++) { const p = G[i], q = G[(i + 1) % G.length], n = Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / 7); for (let k = 0; k < n; k++) b.tree(mix(p[0], q[0], (k + 0.5) / n), mix(p[1], q[1], (k + 0.5) / n), 1.5 + r() * 0.6, H + 0.7, 3, 6) } b.own = o } return top
}
/* 2 Café: a glass bubble with tables, a grand corner, then a palace of domes */
const cafe: Fn = (b, P, S, r, F, seed) => {
  const tables = (Q: Poly, n: number) => { const e = inset(Q, 0); let k = 0; for (let i = 0; i < e.length && k < n; i++) { const p = e[i], q = e[(i + 1) % e.length], N = outN(p, q); if (N[0] * VIEW[0] + N[1] * VIEW[1] > -0.2) continue; for (let d = 3; d < N[2] - 2 && k < n; d += 5.4, k++) umbrella(b, mix(p[0], q[0], d / N[2]) + N[0] * 0.6, mix(p[1], q[1], d / N[2]) + N[1] * 0.6, 2.1, k & 1 ? C.cream : C.red) } }
  if (S === 0) {
    const w = Math.min(8.5, F.hw * 0.8), d = Math.min(5.6, F.hd * 0.6), Q = F.rect(-w, w, -d - 1, d - 1); b.t = C.dbrick; b.wall(Q, 0.25, 1.6, M.PLAIN); b.wall(Q, 1.6, 5.4, M.GLASS); b.t = C.copper; b.band(Q, 5.4, 0.7, 0.35, M.BULB); b.vault(F, -w, w, -d - 1, d - 1, 6, 4, M.GLASS); const e = F.at(0, -1); b.cyl(e[0], e[1], 0.8, 0.6, 9.8, 11.6, 6, M.EM)
    for (let i = 0; i < 4; i++) { const c = F.at((i - 1.5) * w * 0.62, d + 2.2); umbrella(b, c[0], c[1], 2, i & 1 ? C.cream : C.red) } const a = F.at(-w - 1, d + 4), c = F.at(w + 1, d + 4), g = F.at(0, d - 1); folk(b, F, 8, -0.9, 0.9, 0.45, 0.98, r); for (const q of [a, c]) { b.t = C.steel; b.beam([q[0], 0.2, q[1]], [q[0], 5.4, q[1]], 0.3); bulbs(b, [q[0], 5.3, q[1]], [g[0], 5.8, g[1]]) } bulbs(b, [a[0], 5.3, a[1]], [c[0], 5.3, c[1]]); return 13
  }
  if (S < 3) {
    const Q = inset(P, S === 1 ? 2.2 : 0.4), H = S === 1 ? 11 : 17; b.t = C.cream; b.wall(Q, 0, 5, M.SHOP); awnings(b, Q, 5, 3, 4.6, [0.07, 0.17, 0.13], C.cream); b.t = C.cream; b.wall(Q, 5, H, M.RES); b.cornice(Q, H, 0.6); b.band(Q, H + 0.5, 0.5, 0.6, M.BULB); const I = mansard(b, Q, H + 0.6, 4.6, 2.4, C.copper); tables(inset(P, -0.5), 6); let k = 0, s = -1e9; Q.forEach((p, i) => { const d = -(p[0] * VIEW[0] + p[1] * VIEW[1]); if (d > s) { s = d; k = i } }); const c = inset(Q, 1.8)[k]; b.t = C.cream; b.cyl(c[0], c[1], 3.2, 3.2, 0, H + 3, 10, M.RES, 0); b.t = C.copper; b.dome(c[0], c[1], 3.6, H + 3, 4.6, 10, S === 1 ? M.COPPER : M.GLASS); b.cyl(c[0], c[1], 0.5, 0.4, H + 7.4, H + 9.4, 6, M.EM); const f = frame(I); if (S === 2) { const w = f.hw * 0.7; b.sign(f, -w, w, f.hd * 0.7, H + 7, w * 0.36, 4) } return H + 11
  }
  const L = S - 2, H = 8 + 5 * L; b.t = C.lime; b.box(inset(P, -0.6), 0, 1.2, M.PLAIN); colonnade(b, P, 1.2, 9.5); let y = 11.1; const Q = inset(P, 1); if (L > 1) { b.t = [C.lime, C.cream, C.stone][seed % 3]; b.wall(Q, y, y + H - 8, M.RES); y += H - 8; b.cornice(Q, y) } b.t = C.zinc; b.flat(Q, y); b.band(Q, y + 1.1); const R = Math.min(F.hw, F.hd) * (0.42 + 0.05 * L)
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const q = F.at(s * F.hw * (0.62 + i * 0.14), F.hd * (0.1 + j * 0.3)); if (S < 5 && inside(inset(Q, 2.4), q[0], q[1])) { umbrella(b, q[0], q[1], 2, (i + j) & 1 ? C.cream : C.red, y) } } if (S > 3 || inrad(Q) > 18) { const g = F.hd * 0.86, k = F.hw * 0.9, y0 = y + 6.4; for (const s of [-1, 1]) { const a = F.at(s * k, g), c = F.at(s * k, -g * 0.1), o = F.at(0, 0); b.t = C.steel; for (const q of [a, c]) b.beam([q[0], y, q[1]], [q[0], y0, q[1]], 0.3); bulbs(b, [a[0], y0, a[1]], [o[0], y0 + 6, o[1]]); bulbs(b, [c[0], y0, c[1]], [o[0], y0 + 6, o[1]]); bulbs(b, [a[0], y0, a[1]], [c[0], y0, c[1]]) } } roofscape(b, Q, y + 0.2, r, [[-1, 1, -0.2, 1], [-0.7, 0.7, -0.9, 0.9]], 0.8); tables(inset(P, -0.7), 6); if (S > 4) for (const s of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const c = F.at(s[0] * F.hw * 0.76, s[1] * F.hd * 0.76); rotunda(b, c, S > 6 ? 5 : 4, y, S > 6 ? 12 : 6, S > 5 ? M.GLASS : M.COPPER) }
  if (S > 6) { b.t = C.lime; b.wall(b.ring(F.c[0], F.c[1], R * 1.25, 8, 0.39), y, y + 16, M.RES); return rotunda(b, F.c, R, y + 16, 12, M.GLASS) } return rotunda(b, F.c, R, y, 4 + L * 2, S > 3 ? M.GLASS : M.COPPER)
}
/* 3 Workshop: sawtooth sheds and chimneys, up to a four-stack powerhouse */
const workshop: Fn = (b, P, S, r, F) => {
  const hw = F.hw, hd = F.hd
  if (S > 5) {
    const H = S === 6 ? 40 : 56, T = S === 6 ? 86 : 124; b.t = C.dbrick; b.wall(P, 0, 12, M.IND); b.cornice(P, 12, 0.5); b.t = C.tar; b.flat(P, 12.6); const Q = F.rect(-hw * 0.72, hw * 0.72, -hd * 0.72, hd * 0.72); b.t = C.brick; b.wall(Q, 12.6, H, M.IND, 3); b.cornice(Q, H, 0.8); b.band(Q, H + 0.6, 0.8, 0.4); b.t = C.tar; b.flat(Q, H + 0.6); b.vault(F, -hw * 0.6, hw * 0.6, -hd * 0.26, hd * 0.26, H + 1, 7, M.GLASS)
    for (const s of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const c = F.at(s[0] * hw * 0.72, s[1] * hd * 0.72); b.t = C.brick; b.box(b.ring(c[0], c[1], 6.6, 4, 0.78), 0, H + 5, M.PLAIN); b.t = C.lime; b.cyl(c[0], c[1], 3.4, 2.5, H + 5, T, 10, M.PLAIN, 0); b.t = C.soot; b.cyl(c[0], c[1], 2.9, 2.9, T - 2, T, 10, M.PLAIN); b.band(b.ring(c[0], c[1], 2.9, 10), T - 5, 0.8, 0.2); emit(0, c[0], T, c[1], 1.7) } return T - 8
  }
  const L = Math.max(1, S), h = S === 0 ? 6.5 : 8 + L * 1.6; b.t = C.dbrick; b.wall(P, 0, h, M.IND, S > 2 ? 0 : 1); b.t = C.tar; b.cap(P, h); const n = S === 0 ? 2 : 2 + Math.min(4, L), sh = S === 0 ? 3.4 : 5, bk = S === 0 ? -0.9 : -0.35
  for (let i = 0; i < n; i++) { const u0 = -hw + (2 * hw * i) / n, u1 = -hw + (2 * hw * (i + 1)) / n - 0.3, a = F.at(u0, hd * bk), c = F.at(u0, hd), d = F.at(u1, hd), e = F.at(u1, hd * bk); b.t = C.steel; b.quad([a[0], h, a[1]], [c[0], h, c[1]], [c[0], h + sh, c[1]], [a[0], h + sh, a[1]], M.GLASS, Math.max(2, Math.round(hd / 1.6)), 2); b.t = C.slate; b.quad([d[0], h + 0.2, d[1]], [e[0], h + 0.2, e[1]], [a[0], h + sh, a[1]], [c[0], h + sh, c[1]], M.TILE, hd * 1.3, u1 - u0); b.t = C.dbrick; b.quad([c[0], h, c[1]], [d[0], h, d[1]], [d[0], h, d[1]], [c[0], h + sh, c[1]], M.PLAIN); b.quad([a[0], h, a[1]], [e[0], h, e[1]], [e[0], h, e[1]], [a[0], h + sh, a[1]], M.PLAIN) }
  const nc = S === 0 ? 1 : Math.min(4, L + 1); for (let i = 0; i < nc; i++) { const c = F.at(S === 0 ? hw * 0.72 : -hw * 0.8 + i * hw * 0.52, -hd * 0.7), H = S === 0 ? 17 : 24 + L * 6 - i * 3; b.t = C.brick; b.cyl(c[0], c[1], S ? 2.1 : 1.5, S ? 1.3 : 1, 0, H, 8, M.PLAIN, 0); b.t = C.soot; b.cyl(c[0], c[1], S ? 1.7 : 1.3, S ? 1.7 : 1.3, H - 1.6, H, 8, M.PLAIN); b.cap(b.ring(c[0], c[1], 1, 6), H + 0.05, M.HOT); emit(0, c[0], H, c[1], S ? 1 + 0.15 * L : 0.7) }
  const gw = S ? 3.5 : 2.4, gh = S ? 6.5 : 4.6; b.box(F.rect(-gw, gw, hd - 0.2, hd + 0.4), 0, gh, M.HOT)
  if (S > 1) { b.t = C.steel; const y = h + 9; for (const u of [-0.9, 0.9]) for (const v of [0, 0.9]) { const p = F.at(u * hw, v * hd); b.beam([p[0], 0, p[1]], [p[0], y, p[1]], 0.7) } for (const v of [0, 0.9]) { const p = F.at(-hw, v * hd), q = F.at(hw, v * hd); b.beam([p[0], y, p[1]], [q[0], y, q[1]], 0.9) } const p = F.at(hw * 0.3, 0), q = F.at(hw * 0.3, hd * 0.9); b.beam([p[0], y + 0.8, p[1]], [q[0], y + 0.8, q[1]], 1.5) }
  if (S > 3) { const c = F.at(hw * 0.6, -hd * 0.62); b.t = C.brick; b.cyl(c[0], c[1], 7, 7, 0, 22 + S * 3, 14, M.IND); b.t = C.tile; b.cyl(c[0], c[1], 7.4, 1.4, 22 + S * 3, 31 + S * 3, 14, M.TILE); emit(1, c[0], 32 + S * 3, c[1], 1) }
  if (S > 2) b.sign(F, -hw * 0.7, hw * 0.7, hd * 0.3, h + 9.6, 5.4, 3); return h + 13 + L * 3
}
/* 4 Market: canvas stalls, glass naves, a clock over Les Halles */
const market: Fn = (b, P, S, r, F) => {
  const hw = F.hw, hd = F.hd
  if (S === 0) {
    const n = 4; for (let i = 0; i < n; i++) { const u = -hw + ((i + 0.5) * 2 * hw) / n, v = i & 1 ? hd * 0.42 : -hd * 0.3, w = (hw / n) * 0.86, d = 3.4, Q = F.rect(u - w, u + w, v - d, v + d); b.t = [0.3, 0.2, 0.1]; b.wall(inset(Q, 0.8), 0.2, 1.7, M.PLAIN); b.cap(inset(Q, 0.8), 1.7, M.EM); for (const c of Q) b.beam([c[0], 0.2, c[1]], [c[0], 4.6, c[1]], 0.25)
      const k = 6; for (let j = 0; j < k; j++) { const a = u - w + (2 * w * j) / k, e = a + (2 * w) / k, m = v; b.t = j & 1 ? [[0.4, 0.09, 0.05], [0.08, 0.2, 0.15], [0.42, 0.26, 0.06], [0.1, 0.15, 0.3]][i] : [0.5, 0.45, 0.34]; for (const s of [-1, 1]) { const p = F.at(a, m + s * (d + 0.6)), q = F.at(e, m + s * (d + 0.6)), x = F.at(e, m), y = F.at(a, m); b.quad([p[0], 4.2, p[1]], [q[0], 4.2, q[1]], [x[0], 6.8, x[1]], [y[0], 6.8, y[1]], M.CLOTH, 1, 1) } } const c = F.at(u, v); b.cyl(c[0], c[1], 0.5, 0.5, 3, 4, 6, M.EM) }
    folk(b, F, 9, -0.95, 0.95, -0.1, 0.2, r); folk(b, F, 5, -0.9, 0.9, 0.7, 0.98, r)
    const a = F.at(-hw, hd * 0.05), c = F.at(hw, hd * 0.05); for (const q of [a, c]) { b.t = C.steel; b.beam([q[0], 0.2, q[1]], [q[0], 9, q[1]], 0.35) } const m = F.at(0, 0); bulbs(b, [a[0], 9, a[1]], [m[0], 8.2, m[1]]); bulbs(b, [m[0], 8.2, m[1]], [c[0], 9, c[1]]); return 10
  }
  const n = S === 1 ? 1 : S < 4 ? S : 3, h = S < 5 ? 6.4 : 10 + (S - 5) * 4, vh = S < 5 ? 0.5 : 0.62; b.t = C.dbrick; b.wall(P, 0, h, M.SHOP, S < 5 ? 1 : 2); b.t = C.cream; b.cornice(P, h, 0.5); b.band(P, h + 0.6, 0.5, 0.5, M.BULB); b.t = C.tar; b.flat(P, h + 0.6)
  for (let i = 0; i < n; i++) { const v0 = -hd + (2 * hd * i) / n + 0.5, v1 = -hd + (2 * hd * (i + 1)) / n - 0.5, big = n === 3 && i === 1 && S > 3 ? 1.5 : 1; b.vault(F, -hw * 0.97, hw * 0.97, v0, v1, h + 0.6, (v1 - v0) * vh * big, M.GLASS, M.GLASS, 7) }
  if (S > 2) [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(s => { const c = F.at(s[0] * hw * 0.93, s[1] * hd * 0.93); b.t = C.dbrick; turret(b, c[0], c[1], 2.4, 0, h + 5, 5, C.copper, M.PLAIN) })
  awnings(b, P, 4.2, 2.6, 5); let top = h + 12
  if (S > 3) { const c = F.c, R = 5 + (S - 4) * 1.5; b.t = C.steel; b.cyl(c[0], c[1], R, R, h + 4, h + 13 + S, 10, M.GLASS, 0); b.t = C.copper; b.dome(c[0], c[1], R * 1.06, h + 13 + S, R, 10, M.GLASS); b.cyl(c[0], c[1], 0.8, 0.6, h + 13 + S + R, h + 16 + S + R, 6, M.EM); top = h + 16 + S + R }
  if (S > 5) { const s = Math.min(6, hd * 0.24), T = F.rect(-hw + 1, -hw + 1 + 2 * s, hd - 2 * s - 1, hd - 1); top = clockTower(b, T, 0, S === 6 ? 52 : 86, C.dbrick, s) }
  else if (S > 1) { const w = hw * 0.5; b.sign(F, -w, w, hd * 0.95, h + 2.6, w * 0.3, 5) } return top
}
/* 5 Theatre: a painted front, a palace of bulbs, an opera house */
const theatre: Fn = (b, P, S, r, F, seed) => {
  const WALL = [C.terra, C.cream, C.brick, C.lime][seed & 3]
  const hw = F.hw, hd = F.hd, marquee = (w: number, v: number) => { const Mq = F.rect(-w, w, v - 1, v + 4); b.t = C.soot; b.box(Mq, 5.4, 6.3, M.PLAIN); b.wall(inset(Mq, -0.1), 6.3, 7.7, M.BULB); b.cap(inset(Mq, -0.1), 7.7, M.ROOF); b.cap(Mq, 5.2, M.EM) }
  if (S === 0) {
    const w = hw * 0.8, Q = F.rect(-w, w, -hd, hd * 0.6); b.t = WALL; b.wall(Q, 0, 9.5, M.RES); b.t = C.slate; b.gable(frameAt(F.c, F.az, [-F.ax[0], -F.ax[1]], hd, hw), -hd, hd * 0.6, -w, w, 9.5, w * 0.55, M.TILE, M.PLAIN, 0.3); const v = hd * 0.6 + 0.4, p = (u: number, y: number) => { const q = F.at(u, v); return [q[0], y, q[1]] }; b.t = C.cream
    b.quad(p(-w - 0.6, 0), p(w + 0.6, 0), p(w + 0.6, 12), p(-w - 0.6, 12), M.RES, 4, 3); b.quad(p(-w * 0.6, 12), p(w * 0.6, 12), p(w * 0.35, 15.5), p(-w * 0.35, 15.5), M.PLAIN); b.quad(p(-w * 0.5, 12.2), p(w * 0.5, 12.2), p(w * 0.3, 15), p(-w * 0.3, 15), M.BULB, w, 2.6); marquee(w * 0.7, v); for (const s of [-1, 1]) { b.quad(p(s * w, 0), p(s * w + 0.8, 0), p(s * w + 0.8, 14), p(s * w, 14), M.BULB, 1, 14) } return 17
  }
  const L = Math.min(4, S), h = 12 + 2.5 * L + (S > 4 ? (S - 4) * 6 : 0); b.t = WALL; b.wall(P, 0, 5.6, M.SHOP); b.wall(P, 5.6, h, M.RES, S > 4 ? 0 : 2); b.cornice(P, h, 0.9); b.band(P, h + 0.6, 0.5, 0.7, M.BULB); b.t = C.tar; b.flat(P, h + 0.5); const y = h + 0.6; roofscape(b, P, y, r, S < 5 ? [[-0.68, 0.68, -1, 0.95]] : [[-0.8, 0.8, -1, 0.9]], 1)
  marquee(hw * 0.6, hd); const c1 = F.at(hw * 0.98, hd + 1), q1 = F.at(hw * 0.98, hd + 4); if (S > 1) b.quad([c1[0], 7, c1[1]], [q1[0], 7, q1[1]], [q1[0], h + 8, q1[1]], [c1[0], h + 8, c1[1]], M.BULB, 2, h + 1)
  if (S < 5) {
    b.t = C.copper; b.vault(F, -hw * 0.62, hw * 0.62, -hd * 0.1, hd * 0.72, y, 5 + L, M.COPPER, M.GLASS); b.t = WALL; const fly = F.rect(-hw * 0.5, hw * 0.5, -hd * 0.92, -hd * 0.2); b.wall(fly, y, y + 9 + 2 * L, M.PLAIN); b.t = C.tar; b.flat(fly, y + 9 + 2 * L); b.band(fly, y + 8.2 + 2 * L, 0.7); b.sign(F, -hw * 0.62, hw * 0.62, hd + 0.8, h + 3.4, hw * 0.33, 1)
    if (S > 1) for (const s of [-1, 1]) { const c = F.at(s * hw * 0.84, hd * 0.82); b.t = WALL; b.cyl(c[0], c[1], 3, 3, y, y + 5 + L, 8, M.COL); b.band(b.ring(c[0], c[1], 3, 8), y + 5 + L, 0.6, 0.2); b.t = C.copper; b.dome(c[0], c[1], 3.2, y + 5.6 + L, 3.8, 9, M.COPPER) } return y + 12 + 2 * L
  }
  b.t = C.lime; const D = Math.min(hw, hd), t = rotunda(b, F.at(0, hd * 0.1), D * (S === 5 ? 0.6 : 0.68), y, (S === 7 ? 16 : 7) + (seed % 5), S === 7 || (seed >> 2) % 3 === 0 ? M.GLASS : M.COPPER); b.t = WALL; const fly = F.rect(-hw * 0.6, hw * 0.6, -hd * 0.98, -hd * 0.5); b.wall(fly, y, y + 20, M.RES); b.t = C.tar; b.flat(fly, y + 20); b.band(fly, y + 19, 0.8)
  for (const s of [-1, 1]) { const c = F.at(s * hw * 0.84, hd * 0.8); b.t = C.lime; b.cyl(c[0], c[1], 4, 3.8, y, y + (S > 6 ? 26 : 12), 9, M.COL); b.t = C.copper; b.dome(c[0], c[1], 4.3, y + (S > 6 ? 26 : 12), 5, 9, M.COPPER); b.cyl(c[0], c[1], 0.6, 0.5, y + (S > 6 ? 31 : 17), y + (S > 6 ? 34 : 20), 6, M.EM) } b.sign(F, -hw * 0.6, hw * 0.6, hd + 0.8, h + 3.4, hw * 0.33, 12); return t
}
/* 6 Depot: the runners' home: an arched shed, a clock, a yard of lanterns */
const depot: Fn = (b, P, S, r, F) => {
  if (S > 2) { // a terminus: three naves, a clock over the middle, wings of offices, cranes over the yard
    const hw = F.hw, hd = F.hd, L = S - 2, H = 9 + L * 2.2, n = Math.min(5, 2 + L); b.t = C.brick; const hall = F.rect(-hw, hw, -hd, hd * 0.52); b.wall(hall, 0, H, M.IND, 1); b.cornice(hall, H, 0.5); b.t = C.tar; b.cap(hall, H + 0.5); const G = frameAt(F.c, F.az, [-F.ax[0], -F.ax[1]], hd, hw)
    for (let i = 0; i < n; i++) { const a = -hw + (2 * hw * i) / n + 0.5, c = -hw + (2 * hw * (i + 1)) / n - 0.5; b.vault(G, -hd, hd * 0.52, -c, -a, H + 0.6, ((c - a) / 2) * 0.9, i % 2 ? M.COPPER : M.GLASS, M.GLASS); b.box(F.rect(a + 1.4, c - 1.4, hd * 0.52, hd * 0.52 + 0.4), 0, H * 0.62, M.EM) }
    const s = Math.min(6, 3.4 + L * 0.5); const top = clockTower(b, F.rect(-s, s, hd * 0.52 - 2 * s, hd * 0.52 + 0.6), 0, 30 + L * 13, C.brick, s)
    if (S > 4) for (const k of [-1, 1]) { const R = F.rect(k * hw * 0.8 - hw * 0.19, k * hw * 0.8 + hw * 0.19, -hd, hd * 0.6); b.t = C.brick; b.wall(R, 0, 5, M.SHOP); b.wall(R, 5, 22 + L * 5, M.OFF); b.cornice(R, 22 + L * 5, 0.6); mansard(b, R, 22.6 + L * 5, 6, 2.4, C.copper) }
    for (let i = 0; i < 16; i++) { const u = (r() * 1.8 - 0.9) * hw, v = hd * (0.68 + r() * 0.24), y = ((r() * 3) | 0) * 2.2; b.t = [C.tile, C.copper, C.gold, [0.3, 0.2, 0.08]][(r() * 4) | 0]; b.box(F.rect(u - 2.4, u + 2.4, v - 1.2, v + 1.2), y + 0.2, y + 2.4, M.PLAIN) }
    for (const k of S > 5 ? [-0.75, 0.75] : [0.7]) { const p = F.at(k * hw, hd * 0.86), e = F.at(k * hw * 0.4, hd * 1.02); b.t = [0.16, 0.06, 0.04]; for (const c of b.ring(p[0], p[1], 2.4, 4)) b.beam([c[0], 0, c[1]], [c[0], 16, c[1]], 0.55); b.box(b.ring(p[0], p[1], 2.5, 4), 16, 19.4, M.PLAIN); b.beam([p[0], 18, p[1]], [e[0], 30, e[1]], 1); b.beam([e[0], 30, e[1]], [e[0], 9, e[1]], 0.2); b.cyl(e[0], e[1], 0.7, 0.7, 30, 31.4, 6, M.EM) }
    const w = Math.min(hw * 0.7, 20); b.sign(F, -w, w, hd * 0.52 + 1, H + (hw / n) * 0.95 + 1, w * 0.26, 6); return top
  }
  const hw = F.hw, hd = F.hd, H = 8 + S * 1.5; b.t = C.brick; const w = hw * 0.62; b.wall(F.rect(-hw, -hw + 2 * w, -hd, hd * 0.55), 0, H, M.IND, 1); for (const k of [0, 1]) b.vault(F, -hw, -hw + 2 * w, -hd + k * hd * 0.77 + 0.3, -hd + (k + 1) * hd * 0.77 - 0.3, H, hd * 0.36, k ? M.GLASS : M.COPPER, M.GLASS)
  b.t = C.lime; const s = Math.min(4.2, hw * 0.2), T = F.rect(hw - 2 * s - 1, hw - 1, -hd * 0.3, -hd * 0.3 + 2 * s); const top = clockTower(b, T, 0, 21 + S * 4, C.brick, s); for (let i = 0; i < 3; i++) { const u = -hw + (i + 0.5) * ((2 * w) / 3), g = F.rect(u - w * 0.22, u + w * 0.22, hd * 0.55 - 0.2, hd * 0.55 + 0.3); b.box(g, 0, 5.6, M.EM) }
  for (let i = 0; i < 9; i++) { const u = (r() * 1.7 - 0.85) * hw, v = hd * (0.7 + r() * 0.24), y = (r() * 2 | 0) * 2.2; b.t = [C.tile, C.copper, C.gold, [0.3, 0.2, 0.08]][(r() * 4) | 0]; b.box(F.rect(u - 2.2, u + 2.2, v - 1.1, v + 1.1), y + 0.2, y + 2.4, M.PLAIN) }
  const p = F.at(hw * 0.55, hd * 0.75), e = F.at(hw * 0.1, hd * 1.02); b.t = [0.16, 0.06, 0.04]; for (const c of b.ring(p[0], p[1], 2.2, 4)) b.beam([c[0], 0, c[1]], [c[0], 13, c[1]], 0.5); b.box(b.ring(p[0], p[1], 2.2, 4), 13, 16, M.PLAIN); b.beam([p[0], 15, p[1]], [e[0], 24, e[1]], 0.9); b.beam([e[0], 24, e[1]], [e[0], 9, e[1]], 0.18); b.cyl(e[0], e[1], 0.6, 0.6, 24, 25.2, 6, M.EM)
  const yd = [F.at(-hw * 0.9, hd * 0.95), F.at(hw * 0.9, hd * 0.95)]; bulbs(b, [yd[0][0], 6, yd[0][1]], [yd[1][0], 6, yd[1][1]]); b.sign(F, -w * 0.9 - hw + w, w * 0.9 - hw + w, hd * 0.55, H + hd * 0.4, w * 0.4, 6); return top
}
/* 7 Hotel: an inn, a grand hotel, a chateau in the sky */
const hotel: Fn = (b, P, S, r, F, seed) => {
  const WALL = [C.cream, C.stone, C.terra, C.lime][seed & 3]
  if (S === 0) { const Q = inset(P, 0.8), H = 16; b.t = WALL; b.wall(Q, 0, 4.6, M.SHOP); awnings(b, Q, 4.6, 2, 5, [0.3, 0.06, 0.05], [0.3, 0.06, 0.05]); b.t = WALL; b.wall(Q, 4.6, H, M.RES); b.cornice(Q, H, 0.6); const I = mansard(b, Q, H + 0.6, 4.4, 2.2); const f = frame(I), w = Math.max(5, f.hw * 0.9); b.sign(f, -w, w, f.hd * 0.8, H + 6.4, w * 0.42, 0); for (const s of [-1, 1]) { const c = f.at(s * f.hw * 0.7, -f.hd * 0.5); chimney(b, c[0], c[1], H + 5, 3) } return H + 11 }
  const H = S < 5 ? 14 + 6.5 * S : [44, 54, 64][S - 5]; b.t = WALL; b.wall(P, 0, 5.4, M.SHOP); b.cornice(P, 5.4, 0.4); b.wall(P, 6, H, M.RES); b.cornice(P, H, 0.8); b.band(P, H + 0.6, 0.55, 0.7, M.BULB); const ring = S > 2 && S < 5 && inrad(P) > 21, dp = clamp(inrad(P) * 0.52, 11, 16); let top = P; if (ring) { court(b, P, H, dp, true, r); crownRing(b, P, H + 0.6, 6.5, 3, dp, C.slate) } else top = mansard(b, P, H + 0.6, 6.5, 3); b.t = WALL; inset(P, 1.2).forEach((c, i) => { if (i < 2 + S) turret(b, c[0], c[1], 2.9, 6, H + 5, 8.5) }); const f = frame(top)
  if (S < 5) { for (let i = 0; i < 3; i++) { const c = ring ? inset(P, dp * 0.5)[i] : f.at((i - 1) * f.hw * 0.7, -f.hd * 0.5); chimney(b, c[0], c[1], H + 7, 3.4) } const w = Math.min(f.hw * 0.92, 5 + 4 * S); b.sign(f, -w, w, f.hd * (ring ? 0.86 : 0.75), H + 9.6, w * 0.42, S > 2 ? 11 : 0); if (!ring) roofscape(b, top, H + 7.2, r, [[-1, 1, 0.5, 1]], 1); return H + 13 }
  const T = [70, 96, 132][S - 5], Q = f.rect(-f.hw * 0.62, f.hw * 0.62, -f.hd * 0.75, f.hd * 0.55); b.t = WALL; b.wall(Q, H + 7, T, M.RES); b.cornice(Q, T, 0.8); b.band(Q, T + 0.6, 0.7, 0.6, M.BULB); const I = mansard(b, Q, T + 0.6, 12, 4.4, C.copper); b.t = WALL; Q.forEach(c => turret(b, c[0], c[1], 3, H + 6, T + 5, 11, C.copper)); const g = frame(I), c = g.c; b.t = C.lime; b.cyl(c[0], c[1], 3, 3, T + 12, T + 18, 9, M.COL); b.t = C.copper; b.cyl(c[0], c[1], 3.4, 0.2, T + 18, T + 30, 9, M.COPPER, 0); b.beam([c[0], T + 29, c[1]], [c[0], T + 38, c[1]], 0.5); const w = f.hw * 0.86; b.sign(f, -w, w, f.hd * 0.88, H + 9.6, w * 0.3, 11); return T + 22
}
/* 8 Tower: always the tallest thing in its street */
const tower: Fn = (b, P, S, r, F, seed) => {
  if (S === 0) { const Q = inset(P, 1); b.t = C.granite; b.wall(Q, 0, 5.4, M.SHOP); b.cornice(Q, 5.4, 0.4); b.wall(Q, 6, 30, M.OFF); for (const c of Q) b.beam([c[0], 5, c[1]], [c[0], 33, c[1]], 1, M.PLAIN); b.cornice(Q, 30, 0.7); b.band(Q, 30.6, 0.8, 0.5); b.t = C.tar; b.flat(Q, 30.6); const c = cen(Q), R = inrad(Q) * 0.5; b.t = C.copper; b.cyl(c[0], c[1], R, R, 31, 34, 8, M.COL); b.cyl(c[0], c[1], R * 1.1, 0.2, 34, 34 + R * 1.6, 8, M.COPPER, 0); b.beam([c[0], 33 + R * 1.6, c[1]], [c[0], 43 + R, c[1]], 0.4); return 36 + R }
  const T = [0, 46, 64, 86, 108, 134, 162, 200][S], p = 12 + 2.4 * S, k = seed % 3; b.t = C.granite; b.wall(P, 0, 6.4, M.SHOP); b.t = C.granite; b.wall(P, 6.4, p, M.OFF); b.cornice(P, p, 0.6); b.t = C.tar; b.flat(P, p + 0.6); b.band(P, p + 1.7, 0.6, 0.3); roofscape(b, P, p + 0.8, r, [[-0.75, 0.75, -0.8, 0.8]], 0.7)
  const st = S < 3 ? [0.7, 0.3] : S < 5 ? [0.55, 0.28, 0.17] : S < 7 ? [0.45, 0.27, 0.17, 0.11] : [0.4, 0.25, 0.17, 0.11, 0.07], g = Math.min(F.hw, F.hd), W = S < 3 ? 0.62 : 0.8
  if (k === 2 && S > 1 && S < 7) { shaft(b, F.rect(F.hw * 0.08, F.hw * 0.9, -F.hd * 0.7, F.hd * 0.45), p + 0.6, T * 0.72, st, C.granite, 1); return shaft(b, F.rect(-F.hw * 0.9, -F.hw * 0.04, -F.hd * 0.85, F.hd * 0.4), p + 0.6, T, st, C.granite, 0) }
  return shaft(b, F.rect(-Math.min(F.hw * 0.86, g * W * 1.1), Math.min(F.hw * 0.86, g * W * 1.1), -g * W, g * W * 0.9), p + 0.6, T, st, k === 1 ? C.lime : C.granite, S === 7 ? 3 : k === 0 ? 2 : k === 1 ? 3 : 1)
}
export const TYPES: Fn[] = [kiosk, homes, cafe, workshop, market, theatre, depot, hotel, tower]

/** Split a lot into house plots. */
export function split(P: Poly, t: number, r: Rnd, o: Poly[] = []): Poly[] {
  P = tidy(P, 0.8); const A = Math.abs(area(P)); if (A < t || P.length < 3) { o.push(P); return o }
  let b = 0, a = 0; const c = cen(P); for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > b) { b = l; a = Math.atan2(q[1] - p[1], q[0] - p[0]) } }
  const k = (r() - 0.5) * b * 0.18, x = c[0] + Math.cos(a) * k, z = c[1] + Math.sin(a) * k, nx = Math.cos(a), nz = Math.sin(a), cc = nx * x + nz * z; split(clip(P, nx, nz, cc), t, r, o); split(clip(P, -nx, -nz, -cc), t, r, o); return o
}
/** Ordinary roofs, as a town collects them over two centuries: slate, fired clay, lead, a little copper gone green. */
const ROOFS: RGB[] = [[0.085, 0.1, 0.125], [0.1, 0.105, 0.13], [0.27, 0.118, 0.07], [0.235, 0.12, 0.085], [0.2, 0.085, 0.06], [0.17, 0.195, 0.22], [0.115, 0.17, 0.15], [0.145, 0.105, 0.095]]
/** One ordinary house. lod 0 near the player, 1 outer city, 2 the horizon. */
export function house(b: Mesh, P: Poly, r: Rnd, lod: number, low = 1): number {
  P = tidy(P, 1.5); const ir = inrad(P); if (ir < 2.4 || P.length < 3) return 0
  b.seed = (r() * 255) | 0; const k = r(), h = (8.5 + r() * 8.5) * low * (lod ? 0.72 : 1); b.t = [C.stone, C.cream, C.dbrick, C.terra, C.soot, C.brick][(r() * 6) | 0]
  if (lod) { b.wall(P, 0, h, M.RES); b.t = ROOFS[(r() * 8) | 0].map(x => x * 0.8) as RGB; if (k < 0.55 && lod < 2) b.hip(P, h, 2.5 + r() * 3, M.TILE); else b.cap(P, h); return h }
  b.wall(P, 0, 4.2, r() < 0.4 ? M.SHOP : M.RES, 1); b.wall(P, 4.2, h, M.RES); const Q = inset(P, -0.35); b.wall(Q, h, h + 0.6, M.PLAIN)
  if (k < 0.36) { const I = mansard(b, P, h + 0.6, 4.2, Math.min(2.2, ir * 0.4), ROOFS[[0, 1, 5, 6, 7, 2][(r() * 6) | 0]], r() < 0.6); const c = cen(I); chimney(b, c[0], c[1], h + 4, 2.6) }
  else if (k < 0.66) { b.t = ROOFS[(r() * 8) | 0]; const F = frame(P); if (P.length === 4 && r() < 0.6) { b.cap(P, h + 0.6, M.ROOF); b.gable(F, -F.hw, F.hw, -F.hd, F.hd, h + 0.6, F.hd * 0.7, M.TILE) } else b.hip(P, h + 0.6, 3.4, M.TILE); const c = F.at(F.hw * 0.6, F.hd * 0.3); chimney(b, c[0], c[1], h + 1, 4) }
  else if (k < 0.78 && ir > 4.4) { // somebody grows tomatoes up here, and has hung a lamp over the table
    b.t = C.tar; b.flat(P, h + 0.6); const G = inset(P, 1.5), c = cen(P); b.t = [0.07, 0.1, 0.05]; b.cap(G, h + 0.8, M.GRASS); for (let i = 0; i < 4; i++) { const a = r() * 6.283, q: V2 = [c[0] + Math.cos(a) * ir * 0.62, c[1] + Math.sin(a) * ir * 0.62]; if (inside(G, q[0], q[1])) b.tree(q[0], q[1], 1.1 + r() * 0.7, h + 0.8) }
    b.t = C.gold; b.cyl(c[0], c[1], 0.42, 0.42, h + 3.2, h + 4, 5, M.EM)
  }
  else { b.t = C.tar; b.flat(P, h + 0.6); roofscape(b, P, h + 0.75, r, [], 0.6); if (r() < 0.25) { const c = cen(P); waterTower(b, c[0], c[1], h + 0.7, 0.8) } }
  return h + 4
}
/** A golden crown for the landmark. */
function crown(b: Mesh, c: V2, y: number, R: number): number { b.t = C.gold; const o = b.ring(c[0], c[1], R, 8), t = b.ring(c[0], c[1], R * 1.22, 8); b.band(o, y, 1.4, 0.2, M.EM); for (let i = 0; i < 8; i++) { b.beam([o[i][0], y, o[i][1]], [t[i][0], y + R * 0.9, t[i][1]], 0.7, M.EM); b.cyl(t[i][0], t[i][1], 0.9, 0.9, y + R * 0.9, y + R * 0.9 + 1.6, 5, M.EM) } b.dome(c[0], c[1], R * 0.7, y + 1, R * 0.8, 8, M.GLASS, 3); return y + R * 0.9 + 3 }

export interface Spec { ty: number; stage: number; up: number; landmark: boolean; special: number; ghost?: boolean } // ghost: leave the business out, only what would stand round it. up: the other floor's type or -1; special 1 lamp, 2 square
/** Where the business stands on its lot, and what is left for ordinary houses. */
export function site(L: Lot, ty: number, S: number): { biz: Poly; rest: Poly[]; open: boolean } {
  const B = tidy(inset(L.poly, 2), 1.2), f = L.front, a = L.poly[f], c = L.poly[(f + 1) % L.poly.length], n = outN(a, c), ax = [(c[0] - a[0]) / n[2], (c[1] - a[1]) / n[2]]
  let d0 = 1e9, d1 = -1e9, u0 = 1e9, u1 = -1e9; for (const p of B) { const d = n[0] * p[0] + n[1] * p[1], u = ax[0] * p[0] + ax[1] * p[1]; d0 = Math.min(d0, d); d1 = Math.max(d1, d); u0 = Math.min(u0, u); u1 = Math.max(u1, u) }
  if (S > 2) return { biz: B, rest: [], open: false }
  if (ty === 6) S = 2
  const D = d1 - d0, U = u1 - u0, dep = S === 0 ? Math.min(27, D * 0.48) : S === 1 ? Math.max(27, D * 0.5) : D * 0.68, strip = clip(B, n[0], n[1], d1 - dep), back = clip(B, -n[0], -n[1], -(d1 - dep) + 0.3), rest: Poly[] = []
  if (Math.abs(area(back)) > 90) rest.push(back)
  if (S === 2) return { biz: tidy(strip, 1.2), rest, open: false }
  const near = -(ax[0] * VIEW[0] + ax[1] * VIEW[1]) > 0, w = S === 0 ? Math.min(33, U * 0.56) : U * 0.74, cut = near ? u1 - w : u0 + w, s = near ? 1 : -1
  const biz = clip(strip, ax[0] * s, ax[1] * s, cut * s), side = clip(strip, -ax[0] * s, -ax[1] * s, -cut * s + 0.3); if (Math.abs(area(side)) > 60) rest.push(side)
  return { biz: tidy(biz, 1.2), rest, open: S === 0 }
}
export function buildPlot(b: Mesh, L: Lot, s: Spec): Built {
  EM = []; const r = rng(L.seed * 77 + 3); b.own = 0; b.lit = 0.1
  const cam = cen(L.poly)
  if (s.special) { // the lamp nobody can buy, and the square that grows round it
    const c = cam, sq = s.special === 2, R = Math.min(22, inrad(L.poly) * 0.8); b.t = [0.12, 0.118, 0.115]; if (!sq) for (const f of split(clip(inset(L.poly, 2), VIEW[0], VIEW[1], VIEW[0] * c[0] + VIEW[1] * c[1] + 6), 560, r)) { b.lit = 0.03 + r() * 0.05; house(b, inset(f, 0.2), r, 0) }
    const ring = b.ring(c[0], c[1], R, 28), ri = b.ring(c[0], c[1], R - 2.6, 28); b.t = C.stone; b.lit = 1; b.own = 3; if (sq) { b.loft(ring, 0.34, ri, 0.34, M.WALK); b.cyl(c[0], c[1], 7, 7, 0.25, 1.4, 16, M.PLAIN, 0); b.t = [0.05, 0.1, 0.12]; b.cap(b.ring(c[0], c[1], 6.6, 16), 1.2, M.GLASS); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283 + 0.2, x = c[0] + Math.cos(a) * (R + 2), z = c[1] + Math.sin(a) * (R + 2); if (inside(inset(L.poly, 2), x, z)) b.tree(x, z, 2.4 + r()) } for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, q = [c[0] + Math.cos(a) * R * 0.8, 6, c[1] + Math.sin(a) * R * 0.8]; bulbs(b, [c[0], 12, c[1]], q) } }
    b.t = C.steel; b.cyl(c[0], c[1], 1.3, 0.8, 0.2, 3, 8, M.PLAIN); b.beam([c[0], 2, c[1]], [c[0], 14, c[1]], 0.6); for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.4, x = c[0] + Math.cos(a) * 1.8, z = c[1] + Math.sin(a) * 1.8; b.beam([c[0], 12.6, c[1]], [x, 13.4, z], 0.3); b.cyl(x, z, 0.8, 0.6, 13.4, 15.2, 6, M.EM) } b.cyl(c[0], c[1], 1, 0.8, 14, 16.6, 6, M.EM)
    return { h: 17, c, door: L.door, foot: L.poly, emits: EM, i0: 0 }
  }
  if (s.ty < 0) {
    let h = 0; for (const f of split(inset(L.poly, 2), 560, r)) { b.lit = 0.04 + r() * 0.15; if (r() < 0.06) { const q = cen(f); for (let i = 0; i < 3; i++) b.tree(q[0] + r() * 9 - 4, q[1] + r() * 9 - 4, 2.4 + r() * 1.6); continue } h = Math.max(h, house(b, inset(f, 0.05 + r() * 0.3), r, 0)) }
    return { h, c: cam, door: L.door, foot: L.poly, emits: EM, i0: 0 }
  }
  const S = s.stage, Z = site(L, s.ty, S); for (const q of Z.rest) for (const f of split(q, 480, r)) { b.lit = 0.05 + r() * 0.14; house(b, inset(f, 0.1 + r() * 0.3), r, 0, S === 0 ? 0.85 : 1) }
  const P = Z.open ? tidy(inset(Z.biz, 0.4)) : tidy(inset(Z.biz, S === 1 ? 0.6 : 0.3), 2.4), F = frame(P); b.own = PLOT; b.lit = 1; b.seed = L.seed & 255
  const i0 = b.ix.length
  if (Z.open) { b.own = 0; b.t = [0.17, 0.165, 0.155]; b.wall(P, 0.2, 0.45, M.PLAIN); b.cap(P, 0.45, M.WALK); b.own = PLOT }
  if (s.ghost) return { h: 14, c: cen(P), door: F.at(0, F.hd), foot: P, emits: [], i0 }
  let h = TYPES[s.ty](b, P, S, r, F, L.seed); const c = cen(P)
  if (s.up >= 0 && s.up !== s.ty) { const w = Math.min(F.hw * 0.8, 13), y = Math.min(h + 1, h * 0.92 + 4); b.own = 4; b.lit = 1; b.sign(F, -w, w, F.hd * (S > 4 ? 0.2 : 0.55), y, w * 0.36, SIGN2[s.up]); h = Math.max(h, y + w * 0.36) ; b.own = PLOT }
  if (s.landmark) h = crown(b, c, h + 2, clamp(inrad(P) * 0.42, 5, 10))
  const f = P.length ? F.at(0, F.hd) : L.door
  return { h, c, door: f, foot: P, emits: EM, i0 }
}
export { ccw }
