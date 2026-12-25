// Everything between the buildings: ground, quays, bridges, pavements, trees, squares, parks, the outer city,
// lamps, cars, people, elevated rails, festival and roadworks dressing.
import { Mesh, M, CITY, YOU, RIVAL, type Poly, type V2, type Rnd, TAU, rng, mix, clamp, clip, tidy, ccw, cen, area, inset, inrad, inside, outN, frame, frameAt, VIEW } from './geom.ts'
import { type Layout, type Seg, type Gap, type Track, warp, warpP, RW, EMB, riverZ, track, along, nodeId } from './layout.ts'
import { C, split, house, type Emit } from './buildings.ts'

export type Emitters = Emit[]
export interface Chunk { mesh: Mesh; box: number[] } // box: x0,x1,z0,z1,height
const boxOf = (m: Mesh): number[] => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9, h = 0; for (let i = 0; i < m.n; i++) { const x = m.f[i * 8], y = m.f[i * 8 + 1], z = m.f[i * 8 + 2]; if (x < a) a = x; if (x > b) b = x; if (z < c) c = z; if (z > d) d = z; if (y > h) h = y } return [a, b, c, d, h] }
export const chunk = (mesh: Mesh): Chunk => ({ mesh, box: boxOf(mesh) })
export function walk(pts: Poly, step: number, fn: (x: number, z: number, nx: number, nz: number, d: number) => void): void { let acc = step / 2, tot = 0; for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6, dx = (q[0] - p[0]) / L, dz = (q[1] - p[1]) / L; while (acc < L) { fn(p[0] + dx * acc, p[1] + dz * acc, -dz, dx, tot + acc); acc += step } acc -= L; tot += L } }
const HALF = 1250
function strip(b: Mesh, z0: number, z1: number, y: number, m: number, nx: number, dz: number): void { const nz = Math.max(1, Math.round(Math.abs(z1 - z0) / dz)), s = b.n; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const p = warp(mix(-HALF, HALF, i / nx), mix(z0, z1, j / nz)); b.v(p[0], y, p[1], 0, 1, 0, p[0], p[1], m) } for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = s + j * (nx + 1) + i; b.ix.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1) } }
const dens = (P: Poly, step: number): Poly => { const E: Poly = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let j = 0; j < n; j++) E.push([mix(p[0], q[0], j / n), mix(p[1], q[1], j / n)]) } return E }

export function buildWater(): Mesh { const b = new Mesh(1 << 9); b.t = [0.02, 0.03, 0.04]; strip(b, -RW - 1, RW + 1, -4, M.WATER, 64, 60); return b }
/** Asphalt, quays, bridges, pavements, squares, promenade. */
export function buildGround(L: Layout, emits: Emit[]): Mesh[] {
  const b = new Mesh(1 << 15), r = rng(31 + L.key); b.t = [0.035, 0.037, 0.042]; strip(b, -1720, -RW, 0, M.ROAD, 40, 160); strip(b, RW, 1010, 0, M.ROAD, 40, 160)
  b.t = C.stone; const NQ = 110
  for (const s of [-1, 1]) for (let i = 0; i < NQ; i++) { const x0 = mix(-HALF, HALF, i / NQ), x1 = mix(-HALF, HALF, (i + 1) / NQ), p = warp(x0, s * RW), q = warp(x1, s * RW), p2 = warp(x0, s * (RW + 1.4)), q2 = warp(x1, s * (RW + 1.4)); b.quad([p[0], -4, p[1]], [q[0], -4, q[1]], [q[0], 1.2, q[1]], [p[0], 1.2, p[1]], M.PLAIN, 16, 5); b.quad([p[0], 1.2, p[1]], [q[0], 1.2, q[1]], [q2[0], 1.2, q2[1]], [p2[0], 1.2, p2[1]], M.PLAIN, 16, 1); b.quad([p2[0], 0, p2[1]], [q2[0], 0, q2[1]], [q2[0], 1.2, q2[1]], [p2[0], 1.2, p2[1]], M.PLAIN, 16, 1)
    if (Math.abs(x0) < 620) { const a = warp(x0, s * (RW + 1.4)), c = warp(x1, s * (RW + 1.4)), e = warp(x1, s * (RW + 7.6)), f = warp(x0, s * (RW + 7.6)); b.t = [0.13, 0.126, 0.12]; b.quad([a[0], 0.24, a[1]], [c[0], 0.24, c[1]], [e[0], 0.24, e[1]], [f[0], 0.24, f[1]], M.WALK); if (s === 1 || r() < 0.6) { const t = warp(x0 + 8, s * (RW + 6)); if (r() < 0.75) b.tree(t[0], t[1], 1.9 + r() * 0.7) } b.t = C.stone } }
  // bridges
  for (const B of L.bridges) {
    const n0 = L.node[nodeId(0, B.i, 0)], n1 = L.node[nodeId(1, B.i, 0)], pts = B.pts, w = B.w / 2, main = B.w > 18, T = track(pts), out = [0, 0, 0, 0]; void n0; void n1
    const N = 10, at = (t: number, o: number): V2 => { along(T, T.len * t, out); return [out[0] - out[3] * o, out[1] + out[2] * o] }, tr = (z: number) => (T.len / 2 + z) / T.len, z0 = -RW - 5, z1 = RW + 5
    for (let i = 0; i < N; i++) { const t0 = tr(mix(z0, z1, i / N)), t1 = tr(mix(z0, z1, (i + 1) / N)), a = at(t0, -w), c = at(t0, w), d = at(t1, w), e = at(t1, -w); b.t = [0.05, 0.05, 0.055]; b.quad([a[0], 0.06, a[1]], [c[0], 0.06, c[1]], [d[0], 0.06, d[1]], [e[0], 0.06, e[1]], M.ROAD); b.t = main ? C.lime : C.stone; for (const [p, q] of [[a, e], [c, d]]) { b.quad([p[0], -1.8, p[1]], [q[0], -1.8, q[1]], [q[0], 1.4, q[1]], [p[0], 1.4, p[1]], M.PLAIN, 8, 2); b.own = 3; b.lit = 1; b.quad([p[0], 1.4, p[1]], [q[0], 1.4, q[1]], [q[0], main ? 1.9 : 1.65, q[1]], [p[0], main ? 1.9 : 1.65, p[1]], M.EM); b.own = 0 } }
    const np = main ? 4 : 3; b.t = C.stone; for (let i = 1; i < np; i++) { const z = mix(-RW, RW, i / np), P = [at(tr(z - 2.4), -w - 1.5), at(tr(z - 2.4), w + 1.5), at(tr(z + 2.4), w + 1.5), at(tr(z + 2.4), -w - 1.5)]; b.box(ccw(P), -4, -1.4, M.PLAIN) }
    if (main) for (const z of [-RW * 0.5, RW * 0.5]) for (const s of [-1, 1]) { const P = ccw([at(tr(z - 2.8), s * w - 2.6), at(tr(z - 2.8), s * w + 2.6), at(tr(z + 2.8), s * w + 2.6), at(tr(z + 2.8), s * w - 2.6)]), c = cen(P); b.own = z < 0 ? 3 : 3; b.lit = 0.8; b.t = C.lime; b.box(P, -4, 16, M.PLAIN); b.wall(inset(P, 0.4), 16, 21, M.COL); b.cornice(P, 21, 0.4); b.band(P, 21.4, 0.6); b.t = C.copper; b.loft(P, 22, inset(P, 2.4), 29, M.COPPER); b.beam([c[0], 28, c[1]], [c[0], 33, c[1]], 0.35); b.own = 0 }
  }
  // pavements under every lot
  const pave: RGBT = [0.12, 0.118, 0.115]
  for (const l of L.lots) { const W = dens(l.poly, 24); b.own = CITY; b.lit = 0.1; b.t = pave; b.wall(W, 0, 0.25, M.PLAIN); b.cap(W, 0.25, M.WALK) }
  // squares at the busy crossings
  for (const q of L.squares) { const [x, z] = q.c, R = q.r * 0.55; b.t = C.stone; b.cyl(x, z, R, R, 0, 0.4, 20, M.PLAIN, 0); b.t = q.kind === 1 ? [0.035, 0.055, 0.03] : pave; b.cap(b.ring(x, z, R, 20), 0.4, q.kind === 1 ? M.GRASS : M.WALK); b.own = 3; b.lit = 0.8
    if (q.kind === 0) { b.t = C.stone; b.cyl(x, z, R * 0.62, R * 0.62, 0.4, 1.3, 16, M.PLAIN, 0); b.t = [0.04, 0.08, 0.1]; b.cap(b.ring(x, z, R * 0.58, 16), 1.15, M.GLASS); b.t = C.lime; b.cyl(x, z, 0.8, 0.5, 0.4, 3.4, 8, M.PLAIN); b.cyl(x, z, 2, 2, 3.2, 3.6, 10, M.PLAIN); b.cyl(x, z, 0.4, 0.3, 3.6, 5.2, 6, M.EM) }
    else if (q.kind === 1) { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; b.own = 0; b.tree(x + Math.cos(a) * R * 0.6, z + Math.sin(a) * R * 0.6, 2 + r() * 0.5, 0.4) } }
    else { b.t = C.lime; const s = b.ring(x, z, 2.2, 4, 0.5); b.box(s, 0.4, 3, M.PLAIN); if (q.kind === 2) { b.cyl(x, z, 1, 0.8, 3, 17, 8, M.PLAIN); b.cyl(x, z, 1.5, 1.5, 17, 17.7, 8, M.PLAIN); b.t = C.gold; b.cyl(x, z, 0.8, 0.2, 17.7, 20.6, 6, M.EM) } else { b.loft(b.ring(x, z, 1.5, 4, 0.5), 3, b.ring(x, z, 0.9, 4, 0.5), 16, M.PLAIN); b.t = C.gold; b.loft(b.ring(x, z, 0.9, 4, 0.5), 16, b.ring(x, z, 0.05, 4, 0.5), 18.4, M.EM) } }
    b.own = 0 }
  for (const g of L.gaps) gap(b, L, g, r)
  // trees and centre lines on the wide streets
  const t = new Mesh(1 << 14)
  for (const s of L.segs) { if (s.kind) continue; if (s.w >= 16) walk(s.pts, 13, (x, z, nx, nz) => { for (const k of [-1, 1]) if (r() < 0.82) t.tree(x + nx * k * (s.w / 2 - 1.6), z + nz * k * (s.w / 2 - 1.6), 1.6 + r() * 0.7, 0, 3, 5) }); if (s.w >= 13) { b.t = [0.3, 0.29, 0.26]; walk(s.pts, 9, (x, z, nx, nz) => { b.quad([x - nx * 0.13, 0.05, z - nz * 0.13], [x - nx * 0.13 + nz * 4, 0.05, z - nz * 0.13 - nx * 4], [x + nx * 0.13 + nz * 4, 0.05, z + nz * 0.13 - nx * 4], [x + nx * 0.13, 0.05, z + nz * 0.13], M.PAINT) }) } }
  // river steamers at their moorings
  for (const [x, z, l, o] of [[250, 30, 34, YOU], [-180, 31, 26, YOU], [390, -30, 28, RIVAL], [-20, -31, 30, RIVAL], [70, 8, 22, 3]]) boat(b, x, z, l, o, emits)
  return [b, t]
}
type RGBT = number[]
function boat(b: Mesh, x: number, z: number, l: number, o: number, emits: Emit[]): void { const p = warp(x, z), q = warp(x + 4, z), a = Math.atan2(q[1] - p[1], q[0] - p[0]), A = [Math.cos(a), Math.sin(a)], f = frameAt(p, A, [-A[1], A[0]], l / 2, 3.4), H = [f.at(-l / 2, -3), f.at(l * 0.3, -3.6), f.at(l / 2, 0), f.at(l * 0.3, 3.6), f.at(-l / 2, 3)]; b.own = o; b.lit = 0.8; b.seed = Math.abs(x) & 255; b.t = C.soot; b.loft(inset(H, 0.8), -4, H, -0.4, M.PLAIN); b.t = [0.2, 0.13, 0.08]; b.cap(H, -0.5, M.PLAIN); b.t = C.cream; const K = f.rect(-l * 0.34, l * 0.16, -2, 2); b.wall(K, -0.5, 2.6, M.RES, 1); b.cap(K, 2.6, M.PLAIN); b.wall(inset(K, 0.7), 2.6, 5, M.RES, 1); b.cap(inset(K, 0.7), 5, M.PLAIN); b.t = [0.3, 0.08, 0.05]; const c = f.at(-l * 0.1, 0); b.cyl(c[0], c[1], 1.2, 1.1, 5, 10, 8, M.PLAIN); emits.push({ t: 1, x: c[0], y: 10, z: c[1], s: 0.6 }); b.t = C.steel; for (const u of [-0.42, 0.3]) { const m = f.at(l * u, 0); b.beam([m[0], -0.5, m[1]], [m[0], 13, m[1]], 0.25); b.cyl(m[0], m[1], 0.4, 0.4, 12.6, 13.4, 5, M.EM) } b.own = 0 }
/** What stands where a street is missing: a garden, a glass arcade, a walled yard. */
function gap(b: Mesh, L: Layout, g: Gap, r: Rnd): void {
  const P = g.P; b.own = 0; b.lit = 0.4; if (Math.abs(area(P)) < 12) return
  const f = frame(P), long = g.len / 2 - 2, n = [-g.ax[1], g.ax[0]]
  if (g.kind === 0) { b.t = [0.12, 0.118, 0.115]; b.wall(P, 0, 0.24, M.PLAIN); b.t = [0.035, 0.055, 0.03]; b.cap(P, 0.24, M.GRASS); const at = (u: number, v: number): V2 => [g.mid[0] + g.ax[0] * u + n[0] * v, g.mid[1] + g.ax[1] * u + n[1] * v]; b.t = [0.15, 0.14, 0.12]; for (let u = -long; u < long - 4; u += 6) { const o = Math.sin(u * 0.2) * 1.4, o2 = Math.sin((u + 6) * 0.2) * 1.4, a = at(u, o - 1.1), c = at(u + 6, o2 - 1.1), d = at(u + 6, o2 + 1.1), e = at(u, o + 1.1); b.quad([a[0], 0.3, a[1]], [c[0], 0.3, c[1]], [d[0], 0.3, d[1]], [e[0], 0.3, e[1]], M.WALK) } for (let u = -long + 2; u < long; u += 6.2) for (const s of [-1, 1]) if (r() < 0.8) { const q = at(u + r() * 2, s * 4.6); if (inside(P, q[0], q[1])) b.tree(q[0], q[1], 1.9 + r() * 1.1, 0.2, 3, 7) } }
  else if (g.kind === 1) { b.t = [0.12, 0.118, 0.115]; b.wall(P, 0, 0.24, M.PLAIN); b.cap(P, 0.24, M.WALK); b.own = 0; b.lit = 0.4; b.seed = (r() * 255) | 0; b.t = C.steel; const F = frameAt(g.mid, g.ax, n, long, 4), w = Math.min(4.6, Math.abs(area(P)) / g.len / 2 + 0.6); b.wall(F.rect(-long, long, -w, w), 0.2, 5.4, M.SHOP, 1); b.vault(F, -long, long, -w, w, 5.4, w * 0.95, M.GLASS); b.own = 0 }
  else { b.t = C.dbrick; b.box(P, 0, 3.6, M.PLAIN); void f; void L }
}
/** Low-detail city to the haze, in sectors so the camera can skip them. */
export function buildOuter(L: Layout): Mesh[] {
  const S = new Map<number, Mesh>(), r = rng(77 + L.key)
  for (const o of L.outer) {
    const k = (o.h ? 100 : 0) + Math.floor((o.c[0] + 1400) / 460) + (Math.abs(o.c[1]) > 760 ? 20 : 0); let b = S.get(k); if (!b) S.set(k, b = new Mesh(1 << 13)); b.own = 0; b.lit = 0.1
    b.t = o.park ? [0.035, 0.055, 0.03] : [0.12, 0.118, 0.115]; const W = o.far ? o.W : dens(o.W, 26); if (!o.far) b.wall(W, 0, 0.25, M.PLAIN); b.cap(W, 0.25, o.park ? M.GRASS : M.WALK)
    if (o.park) { park(b, o.W, o.park, r); continue }
    for (const f of split(inset(o.P, 2.4), o.far === 2 ? 2300 : o.far ? 1000 : 620, r)) { b.lit = 0.05 + r() * 0.16; if (r() < 0.07) { const q = warpP([cen(f)])[0]; b.tree(q[0], q[1], 4 + r() * 2, 0, 3, 7); continue } house(b, warpP(inset(f, 0.2 + r() * 1.2)), r, o.far) }
  }
  return [...S.values()]
}
function park(b: Mesh, W: Poly, kind: number, r: Rnd): void {
  const F = frame(W), c = F.c, R = Math.min(F.hd, F.hw) * 0.62; b.t = [0.14, 0.13, 0.11]; b.loft(b.ring(c[0], c[1], R, 24), 0.32, b.ring(c[0], c[1], R - 3.2, 24), 0.32, M.WALK)
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.3, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], l = R * 1.5; b.quad([c[0] + n[0] * 1.4, 0.31, c[1] + n[1] * 1.4], [c[0] + d[0] * l + n[0] * 1.4, 0.31, c[1] + d[1] * l + n[1] * 1.4], [c[0] + d[0] * l - n[0] * 1.4, 0.31, c[1] + d[1] * l - n[1] * 1.4], [c[0] - n[0] * 1.4, 0.31, c[1] - n[1] * 1.4], M.WALK) }
  b.own = 3; b.lit = 0.7; b.seed = 9; b.t = C.steel
  if (kind === 1) { const hw = Math.min(14, F.hw * 0.35); b.vault(F, -hw, hw, -5, 5, 0.3, 6.5, M.GLASS); b.cyl(c[0], c[1], 7, 7, 0.3, 7, 14, M.GLASS, 0); b.dome(c[0], c[1], 7, 7, 7.5, 14, M.GLASS); b.cyl(c[0], c[1], 0.6, 0.4, 14.3, 17, 6, M.EM) } else { b.t = [0.03, 0.05, 0.06]; b.cap(b.ring(c[0], c[1], R * 0.62, 20), 0.36, M.WATER); b.t = C.stone; b.loft(b.ring(c[0], c[1], R * 0.66, 20), 0.5, b.ring(c[0], c[1], R * 0.62, 20), 0.5, M.PLAIN); b.t = C.lime; b.cyl(c[0], c[1], 1.4, 1, 0.3, 4, 8, M.PLAIN); b.cyl(c[0], c[1], 0.5, 0.3, 4, 6, 6, M.EM) }
  b.own = 0; const n = (Math.abs(area(W)) / 105) | 0; for (let i = 0; i < n; i++) { const u = (r() * 2 - 1) * F.hw * 1.3, v = (r() * 2 - 1) * F.hd * 1.3, p = F.at(u, v), d = Math.hypot(p[0] - c[0], p[1] - c[1]); if (!inside(inset(W, 3), p[0], p[1]) || d < R * 0.68 || Math.abs(d - R + 1.6) < 4) continue; b.tree(p[0], p[1], 2.6 + r() * 2, 0, 3, 7) }
}

/** Fixed positions that take their colour and strength from the places around them. */
export interface Near { p: Int16Array; w: Float32Array; at: Int32Array } // for item i: entries at[i]..at[i+1]
export class NearBuilder { P: number[] = []; Wt: number[] = []; A: number[] = [0]; L: Layout; constructor(L: Layout) { this.L = L } add(x: number, z: number): void { for (const l of this.L.lots) { const d = (x - l.c[0]) ** 2 + (z - l.c[1]) ** 2; if (d < 14500) { const w = Math.exp(-d / 4600); this.P.push(l.p); this.Wt.push(w) } } this.A.push(this.P.length) } done(): Near { return { p: Int16Array.from(this.P), w: Float32Array.from(this.Wt), at: Int32Array.from(this.A) } } }
export interface Lamps { x: Float32Array; near: Near; far: Uint8Array; n: number } // x: x,y,z,base
export function buildLamps(L: Layout): Lamps {
  const o: number[] = [], far: number[] = [], nb = new NearBuilder(L), r = rng(5), add = (x: number, y: number, z: number, I: number, f: number) => { o.push(x, y, z, I); far.push(f); nb.add(x, z) }
  for (const s of L.segs) walk(s.pts, s.w >= 20 ? 22 : s.w > 12 ? 26 : 31, (x, z, nx, nz) => { for (const k of s.w > 12 ? [-1, 1] : [r() < 0.5 ? 1 : -1]) add(x + nx * k * (s.w / 2 - 0.7), s.w >= 17 ? 8.5 : 6.4, z + nz * k * (s.w / 2 - 0.7), 0.5, 0) })
  for (const u of L.runs) if (u.far) walk(u.pts, 42, (x, z, nx, nz) => { if (r() < 0.62) add(x + nx * 4, 6.4, z + nz * 4, 0.55 + r() * 0.3, 1) })
  for (const s of [-1, 1]) for (let x = -560; x < 560; x += 21) { const p = warp(x, s * (RW + 2.6)); add(p[0], 5.4, p[1], 0.62, 0) }
  for (const g of L.gaps) if (g.kind === 0) for (const u of [-0.55, 0, 0.55]) add(g.mid[0] + g.ax[0] * g.len * 0.5 * u, 4.4, g.mid[1] + g.ax[1] * g.len * 0.5 * u, 0.55, 0)
  for (const q of L.squares) for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.5; add(q.c[0] + Math.cos(a) * q.r * 0.62, 5.6, q.c[1] + Math.sin(a) * q.r * 0.62, 0.72, 0) }
  for (const b of L.outer) if (b.park) { const F = frame(b.W), R = Math.min(F.hd, F.hw) * 0.62; for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; add(b.c[0] + Math.cos(a) * R, 4.5, b.c[1] + Math.sin(a) * R, 0.7, 0) } }
  return { x: Float32Array.from(o), near: nb.done(), far: Uint8Array.from(far), n: far.length }
}
export interface Ribbons { v: Float32Array; ix: Uint32Array; near: Near; base: Float32Array; seg: Int32Array; n: number } // v: 11 floats a vertex; near one entry per vertex pair
/** Car and people streams. Densities live in a separate buffer and follow the money. */
export function buildTraffic(L: Layout): Ribbons {
  const d: number[] = [], ix: number[] = [], base: number[] = [], seg: number[] = [], nb = new NearBuilder(L)
  for (const s of L.runs) {
    const lanes = s.w >= 20 ? [2.4, 5.4] : s.w >= 16 ? [2.1, 4.8] : s.w > 12 ? [2.2] : [1.6], n = s.pts.length, N = s.pts.map((p, i) => { const a = s.pts[Math.max(0, i - 1)], b = s.pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] })
    const S = track(s.pts).d
    const rib = (off: number, dir: number, hw: number, kind: number, sp: number, seed: number, dm: number) => { const b = d.length / 11; for (let i = 0; i < n; i++) { const p = s.pts[i], q = N[i], face = -((q[1] * dir) * VIEW[0] + (-q[0] * dir) * VIEW[1]), lift = s.bridge[i] ? 0.12 : 0; for (const k of [-1, 1]) d.push(p[0] + q[0] * (off + hw * k), (kind ? 0.5 : 0.3) + lift, p[1] + q[1] * (off + hw * k), S[i] * dir, hw * k, 0, face, seed, sp, kind, 0); nb.add(p[0], p[1]); base.push(kind ? 0.05 * dm : (s.far ? 0.10 : s.w >= 20 ? 0.24 : s.w > 12 ? 0.13 : 0.05) * dm); seg.push(s.seg[i]); if (i) { const a = b + i * 2; ix.push(a - 2, a - 1, a + 1, a - 2, a + 1, a) } } }
    for (const l of lanes) for (const k of [-1, 1]) rib(l * k, k, 1.7, 0, 9 + ((s.seed * l * 7) % 5), ((s.seed * 3.1 + l * k * 1.7) % 50) + 50, 1)
    if (!s.far) for (const k of [-1, 1]) rib(k * (s.w / 2 + 0.3), k, 1.6, 1, 1.1, ((s.seed * 1.7 + k * 3) % 50) + 50, 1)
  }
  return { v: Float32Array.from(d), ix: Uint32Array.from(ix), near: nb.done(), base: Float32Array.from(base), seg: Int32Array.from(seg), n: base.length }
}
/** Elevated railway along a smoothed street path. */
export function buildRail(b: Mesh, paths: Track[][], stations: { p: V2; dir: V2; line: number }[]): void {
  const col = [[0.3, 0.2, 0.09], [0.1, 0.22, 0.17], [0.28, 0.1, 0.07]]
  const drawn = new Set<number>()
  paths.forEach((ts, li) => { for (const T of ts) {
    const out = [0, 0, 0, 0], step = 9, n = Math.max(1, Math.ceil(T.len / step)), P: { p: V2; n: V2 }[] = []; for (let i = 0; i <= n; i++) { along(T, (T.len * i) / n, out); P.push({ p: [out[0], out[1]], n: [-out[3], out[2]] }) }
    for (let i = 0; i < n; i++) { const a = P[i], c = P[i + 1], w = 2.1, y = 8.6, L0 = [a.p[0] - a.n[0] * w, a.p[1] - a.n[1] * w], R0 = [a.p[0] + a.n[0] * w, a.p[1] + a.n[1] * w], L1 = [c.p[0] - c.n[0] * w, c.p[1] - c.n[1] * w], R1 = [c.p[0] + c.n[0] * w, c.p[1] + c.n[1] * w]; const key = (Math.round((a.p[0] + c.p[0]) / 8) * 4096 + Math.round((a.p[1] + c.p[1]) / 8)); if (drawn.has(key)) continue; drawn.add(key)
      b.own = 0; b.t = col[li % 3]; b.quad([L0[0], y, L0[1]], [L1[0], y, L1[1]], [R1[0], y, R1[1]], [R0[0], y, R0[1]], M.STEEL); b.t = C.steel; b.quad([L0[0], y - 1.2, L0[1]], [L1[0], y - 1.2, L1[1]], [L1[0], y + 0.5, L1[1]], [L0[0], y + 0.5, L0[1]], M.PLAIN); b.quad([R0[0], y - 1.2, R0[1]], [R1[0], y - 1.2, R1[1]], [R1[0], y + 0.5, R1[1]], [R0[0], y + 0.5, R0[1]], M.PLAIN); b.own = 3; b.lit = 1; for (const s of [-1, 1]) { const q0 = [a.p[0] + a.n[0] * w * s, a.p[1] + a.n[1] * w * s], q1 = [c.p[0] + c.n[0] * w * s, c.p[1] + c.n[1] * w * s]; b.quad([q0[0], y + 0.5, q0[1]], [q1[0], y + 0.5, q1[1]], [q1[0], y + 1.1, q1[1]], [q0[0], y + 1.1, q0[1]], M.EM) } b.own = 0
      if (i % 2 === 0) for (const s of [L0, R0]) b.beam([s[0], 0, s[1]], [s[0], y - 1, s[1]], 0.6, M.PLAIN) } } })
  for (const s of stations) { const F = frameAt(s.p, s.dir, [-s.dir[1], s.dir[0]], 9, 4.6); b.own = 0; b.t = C.stone; b.box(F.rect(-9, 9, -4.6, 4.6), 7.4, 8.9, M.PLAIN); b.own = 3; b.lit = 0.9; b.seed = 40 + s.line; b.t = C.steel; b.vault(F, -9, 9, -4.6, 4.6, 11.4, 4, M.GLASS); for (const u of [-8, 0, 8]) for (const v of [-4.4, 4.4]) { const q = F.at(u, v); b.beam([q[0], 0, q[1]], [q[0], 11.6, q[1]], 0.5, M.PLAIN) } b.band(F.rect(-9, 9, -4.6, 4.6), 11.2, 0.6, 0.1, M.BULB); b.own = 0 }
}
/** Lights strung over a festival district, barriers and red lamps over a closed street, tunnel mouths. */
export function buildDressing(b: Mesh, L: Layout, festival: number, cuts: number[][], tunnel: number[] | null, dis: Int32Array): void {
  if (festival >= 0) for (const s of L.segs) { if (!s.edge || dis[s.edge[0]] !== festival) continue; let i = 0; walk(s.pts, 17, (x, z, nx, nz) => { const w = s.w / 2 + 1.5, sl = i % 2 ? 4 : -4, tx = nz * sl, tz = -nx * sl, n = 7; b.own = 3; b.lit = 1; for (let k = 0; k <= n; k++) { const u = (k / n) * 2 - 1, y = 9.6 - 2.6 * (1 - u * u), X = x + nx * w * u + tx * u, Z = z + nz * w * u + tz * u; b.quad([X - 0.28, y, Z], [X + 0.28, y, Z], [X + 0.28, y + 0.56, Z], [X - 0.28, y + 0.56, Z], M.EM); b.t = C.steel; if (k) { const v = ((k - 1) / n) * 2 - 1, y2 = 9.6 - 2.6 * (1 - v * v); b.quad([X, y + 0.5, Z], [x + nx * w * v + tx * v, y2 + 0.5, z + nz * w * v + tz * v], [x + nx * w * v + tx * v, y2 + 0.62, z + nz * w * v + tz * v], [X, y + 0.62, Z], M.PLAIN) } } if (i++ % 2) { b.t = [C.red, C.gold, [0.1, 0.3, 0.24]][i % 3]; b.cyl(x, z, 0.9, 0.7, 5.8, 7.6, 6, M.CLOTH) } }) }
  for (const c of cuts) for (const s of L.segs) { if (!s.edge || !((s.edge[0] === c[0] && s.edge[1] === c[1]) || (s.edge[0] === c[1] && s.edge[1] === c[0]))) continue; const T = track(s.pts), o = [0, 0, 0, 0]; for (const t of [0.16, 0.84]) { along(T, T.len * t, o); for (let k = -2; k <= 2; k++) { const x = o[0] - o[3] * k * s.w * 0.19, z = o[1] + o[2] * k * s.w * 0.19; b.own = 0; b.t = k & 1 ? C.red : C.cream; b.box(frameAt([x, z], [-o[3], o[2]], [o[2], o[3]], 1, 0.3).rect(-1, 1, -0.3, 0.3), 0.8, 2, M.PLAIN); b.own = 0; b.lit = 1; b.cyl(x, z, 0.45, 0.35, 2.1, 3, 5, M.HOT) } } along(T, T.len * 0.5, o); b.own = 0; b.t = [0.2, 0.14, 0.08]; for (let i = -2; i <= 2; i++) { along(T, T.len * (0.5 + i * 0.1), o); b.loft(b.ring(o[0], o[1], 2.4, 7, i), 0, b.ring(o[0] + 0.3, o[1], 0.4, 7, i), 1.5 + (i & 1), M.PLAIN) } along(T, T.len * 0.62, o); b.t = [0.35, 0.22, 0.05]; b.box(frameAt([o[0], o[1]], [o[2], o[3]], [-o[3], o[2]], 2, 1.4).rect(-2, 2, -1.4, 1.4), 0.6, 3, M.PLAIN); b.beam([o[0], 3, o[1]], [o[0] + o[2] * 5, 8.4, o[1] + o[3] * 5], 0.7, M.PLAIN); b.beam([o[0] + o[2] * 5, 8.4, o[1] + o[3] * 5], [o[0] + o[2] * 7, 2, o[1] + o[3] * 7], 0.5, M.PLAIN) }
  if (tunnel) for (const p of tunnel) { const l = L.lots[p], h = p < 60 ? 1 : -1, x = l.plan.reduce((a, q) => a + q[0], 0) / l.plan.length, m = warp(x, h * (RW + 6)), a = warp(x - 4, h * (RW + 6)), d = Math.hypot(m[0] - a[0], m[1] - a[1]), ax = [(m[0] - a[0]) / d, (m[1] - a[1]) / d], F = frameAt(m, ax, [-ax[1], ax[0]], 7, 6); b.own = 3; b.lit = 1; b.t = C.lime; b.vault(frameAt(m, F.az, [-ax[0], -ax[1]], 6, 6), -5, 5, -6.4, 6.4, 0.3, 6.6, M.PLAIN, M.GLASS); b.band(F.rect(-7.4, 7.4, -5.4, 5.4), 0.3, 0.9, 0.2, M.BULB); b.cyl(m[0], m[1], 0.7, 0.5, 6.6, 9.4, 6, M.EM) }
  b.own = 0
}
export { ccw, clip, tidy, clamp, inrad, split, riverZ, EMB }
export type { Seg }
