// The real game map laid out as a river city: a fan of avenues and curved cross streets on each bank, nobody sees the grid.
// Near bank = rows 0-4 (your half), far bank = rows 5-9. Plots are lots; a street lies between two lots only where the core has an edge.
import { W, H, N, BRIDGES, makeMap } from '../../core/map.ts'
import { type Poly, type V2, rng, mix, clip, tidy, ccw, cen, area, outN, VIEW, clamp } from './geom.ts'

export const RW = 44, EMB = 15, SW = 95, SK = 0.0052, SP = 0.5
export const riverZ = (x: number): number => SW * Math.sin(x * SK + SP)
export const warp = (x: number, z: number): V2 => [x + 24 * Math.sin(z * 0.0075 + 0.6), z + riverZ(x) + 13 * Math.sin(x * 0.017 + z * 0.006)]
export const warpP = (P: Poly): Poly => P.map(p => warp(p[0], p[1]))
export interface Seg { id: number; a: number; b: number; pts: Poly; w: number; len: number; kind: 0 | 1 | 2; edge: number[] | null; mid: V2 } // kind 1 bridge, 2 outer
export interface Run { pts: Poly; w: number; seed: number; bridge: number[]; far: boolean; seg: number[] } // continuous street for traffic; bridge/seg per point
export interface Gap { P: Poly; a: number; b: number; kind: number; mid: V2; ax: V2; len: number } // between joined lots: 0 garden, 1 arcade, 2 yard wall
export interface Lot { p: number; plan: Poly; poly: Poly; build: Poly; c: V2; front: number; door: V2; seg: number; t: number; side: number; A: number; seed: number }
export interface Block { P: Poly; W: Poly; c: V2; far: number; park: number; h: number }
export interface Square { c: V2; r: number; kind: number }
export interface Layout { lots: Lot[]; segs: Seg[]; runs: Run[]; gaps: Gap[]; outer: Block[]; squares: Square[]; node: V2[]; adj: number[][]; alleys: Seg[]; alleyAt: number[][]; bridges: { i: number; w: number; pts: Poly }[]; bounds: number[]; key: number }

export const colOf = (p: number): number => p % W, rowOf = (p: number): number => (p / W) | 0
const HL = W + 1 // dual lines
export const nodeId = (h: number, i: number, k: number): number => (h ? HL * 6 : 0) + k * HL + i

export function makeLayout(seed: number): Layout {
  const R = rng(seed * 7919 + 17), map = makeMap(seed, {}), has = new Set(map.edges.map(e => e[0] * N + e[1]))
  const link = (a: number, b: number) => has.has(Math.min(a, b) * N + Math.max(a, b))
  // a bridge lands where an avenue runs inland, if the map has one there
  const AV = BRIDGES.map(b => { const sc = (i: number) => (link(48 + i - 1, 48 + i) ? 2 : 0) + (link(60 + i - 1, 60 + i) ? 2 : 0) + (link(36 + i - 1, 36 + i) ? 1 : 0) + (link(72 + i - 1, 72 + i) ? 1 : 0); return sc(b + 1) >= sc(b) ? b + 1 : b })
  // uneven columns and rows, different on each bank
  const cols = [0, 1].map(() => { const w = Array.from({ length: W }, (_, i) => 70 + R() * 15 + (i % 3 === 1 ? 6 : 0)), s = w.reduce((a, b) => a + b); let x = -s / 2; const o = [x]; for (const v of w) o.push(x += v); return o })
  // bridges must meet: both banks share the average position of the bridge avenues
  for (const b of AV) { const m = (cols[0][b] + cols[1][b]) / 2; cols[0][b] = cols[1][b] = m }
  const rows = [0, 1].map(() => { let z = 0; const o = [0]; for (let k = 0; k < 5; k++) o.push(z += 72 + R() * 14 + (k === 1 ? 8 : 0)); return o })
  const jit = new Map<number, V2>()
  for (let h = 0; h < 2; h++) for (let k = 1; k < 5; k++) for (let i = 1; i < W; i++) jit.set(nodeId(h, i, k), [(R() - 0.5) * 15, (R() - 0.5) * 15])
  const VM = 400
  const plan = (h: number, i: number, k: number): V2 => {
    const cx = cols[h], x0 = i < 0 ? cx[0] + i * 96 : i > W ? cx[W] + (i - W) * 96 : cx[i]
    const v = k <= 5 ? rows[h][Math.max(0, k)] : rows[h][5] + ((k - 5) * (88 + (k - 5) * 9)), u = clamp(x0 / 460, -2.6, 2.6), s = h ? -1 : 1
    const bar = 1 - 0.15 * Math.pow(Math.min(v, 900) / VM, 1.4) * Math.exp(-Math.abs(u) * 0.35)
    const j = jit.get(nodeId(h, i, k)); const inn = i >= 0 && i <= W && k <= 5
    return [x0 * bar + (h ? 0.13 : -0.10) * v + (inn && j ? j[0] : 0), s * (RW + EMB + v * (1 + 0.10 * Math.cos(clamp(u, -1.6, 1.6)) + (h ? 0.05 : -0.06) * u) + (inn && j ? j[1] : 0))]
  }
  const node: V2[] = [], pl: V2[] = []
  for (let h = 0; h < 2; h++) for (let k = 0; k < 6; k++) for (let i = 0; i < HL; i++) { const q = plan(h, i, k); pl.push(q); node.push(warp(q[0], q[1])) }
  const poly = (a: V2, b: V2, step = 15): Poly => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); return Array.from({ length: n + 1 }, (_, i) => warp(mix(a[0], b[0], i / n), mix(a[1], b[1], i / n))) }
  const segs: Seg[] = [], byKey = new Map<number, Seg>()
  const put = (a: number, b: number, w: number, kind: 0 | 1 | 2, edge: number[] | null) => { const pts = poly(pl[a], pl[b]); let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); const s: Seg = { id: segs.length, a, b, pts, w, len, kind, edge, mid: pts[pts.length >> 1] }; segs.push(s); byKey.set(a * 1000 + b, s) }
  const plotAt = (h: number, i: number, k: number) => (h ? 5 + k : 4 - k) * W + i
  const vW = (i: number) => (i === 0 || i === W ? 18 : AV.includes(i) ? 22 : i % 4 === 0 ? 15 : 11)
  const hW = (k: number) => (k === 0 ? 14 : k === 5 ? 18 : k === 2 ? 17 : 11)
  for (let h = 0; h < 2; h++) {
    for (let i = 0; i <= W; i++) for (let k = 0; k < 5; k++) { const rim = i === 0 || i === W, a = rim ? -1 : plotAt(h, i - 1, k), b = rim ? -1 : plotAt(h, i, k); if (rim || link(a, b)) put(nodeId(h, i, k), nodeId(h, i, k + 1), vW(i), 0, rim ? null : [a, b]) }
    for (let k = 0; k <= 5; k++) for (let i = 0; i < W; i++) { const rim = k === 0 || k === 5, a = rim ? -1 : plotAt(h, i, k - 1), b = rim ? -1 : plotAt(h, i, k); if (rim || link(a, b)) put(nodeId(h, i, k), nodeId(h, i + 1, k), hW(k), 0, rim ? null : [Math.min(a, b), Math.max(a, b)]) }
  }
  const bridges = BRIDGES.map((b, n) => { const i = AV[n], w = n === 1 ? 20 : n === 2 ? 17 : 14; put(nodeId(0, i, 0), nodeId(1, i, 0), w, 1, [48 + b, 60 + b]); return { i, w, pts: segs[segs.length - 1].pts } })
  const adj: number[][] = node.map(() => []); for (const s of segs) { adj[s.a].push(s.id); adj[s.b].push(s.id) }
  const squares: Square[] = [], sq = new Map<number, number>()
  for (let h = 0; h < 2; h++) for (let k = 1; k < 5; k++) for (let i = 1; i < W; i++) { const n = nodeId(h, i, k); if (adj[n].length === 4 && R() < 0.22 && ![...sq.keys()].some(m => Math.hypot(node[m][0] - node[n][0], node[m][1] - node[n][1]) < 120)) { const r = 13 + R() * 5; sq.set(n, r); squares.push({ c: node[n], r, kind: (R() * 4) | 0 }) } }
  // lots
  const lots: Lot[] = [], gaps: Gap[] = [], sideInfo: { off: number; seg: Seg | null }[][] = []
  const gapKind = new Map<number, number>()
  for (let p = 0; p < N; p++) {
    const h = p < 60 ? 0 : 1, i = colOf(p), k = h ? rowOf(p) - 5 : 4 - rowOf(p)
    const ids = [nodeId(h, i, k), nodeId(h, i + 1, k), nodeId(h, i + 1, k + 1), nodeId(h, i, k + 1)], C = ids.map(n => pl[n])
    const sg = (a: number, b: number) => byKey.get(a * 1000 + b) || byKey.get(b * 1000 + a) || null
    const S = [0, 1, 2, 3].map(e => { const s = sg(ids[e], ids[(e + 1) % 4]); let off = s ? s.w / 2 : 0; if (!s) { const a = Math.min(ids[e], ids[(e + 1) % 4]) * 1000 + Math.max(ids[e], ids[(e + 1) % 4]); let g = gapKind.get(a); if (g === undefined) { g = R() < 0.5 ? 0 : R() < 0.55 ? 1 : 2; gapKind.set(a, g) } off = g === 0 ? 8 : g === 1 ? 4 : 2.5 } return { off, seg: s } })
    sideInfo.push(S)
    const wn = area(C) < 0; const Q = wn ? C.slice().reverse() : C
    let P = Q
    for (let e = 0; e < 4; e++) { const a = C[e], b = C[(e + 1) % 4], o = outN(a, b), s = wn ? -1 : 1, nx = -o[0] * s, nz = -o[1] * s; P = clip(P, nx, nz, nx * a[0] + nz * a[1] + S[e].off) }
    // corners: cut back, more at a square
    for (let e = 0; e < 4; e++) {
      const s0 = S[(e + 3) % 4], s1 = S[e]; if (!s0.seg || !s1.seg) continue
      const c = C[e], prev = C[(e + 3) % 4], next = C[(e + 1) % 4], a = [prev[0] - c[0], prev[1] - c[1]], b = [next[0] - c[0], next[1] - c[1]], la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1])
      let nx = a[0] / la + b[0] / lb, nz = a[1] / la + b[1] / lb; const l = Math.hypot(nx, nz); nx /= l; nz /= l
      const r = sq.get(ids[e]); const reach = r ? r + 6 : (s0.off + s1.off) * 0.72 + 2.6 + (p * 7 + e) % 3
      P = clip(P, nx, nz, nx * c[0] + nz * c[1] + reach)
    }
    P = tidy(ccw(P), 1.2)
    const wp = tidy(ccw(warpP(P)), 1.2), bl = wp, c = cen(wp)
    // the front: the street side that looks at the lens
    let front = 0, best = -1e9, seg = -1, side = 0
    for (let e = 0; e < 4; e++) { const s = S[e].seg; if (!s) continue; const n = [s.mid[0] - c[0], s.mid[1] - c[1]], l = Math.hypot(n[0], n[1]), f = -(n[0] * VIEW[0] + n[1] * VIEW[1]) / l + (s.w > 15 ? 0.12 : 0); if (f > best) { best = f; seg = s.id; side = e } }
    { const s = segs[seg]; let bd = -2; for (let e = 0; e < wp.length; e++) { const o = outN(wp[e], wp[(e + 1) % wp.length]), n = [s.mid[0] - c[0], s.mid[1] - c[1]], l = Math.hypot(n[0], n[1]), f = (o[0] * n[0] + o[1] * n[1]) / l * Math.min(1, o[2] / 20); if (f > bd) { bd = f; front = e } } }
    const s = segs[seg], fa = wp[front], fb = wp[(front + 1) % wp.length]
    lots.push({ p, plan: P, poly: wp, build: bl, c, front, door: [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2], seg, t: 0.5, side, A: Math.abs(area(wp)), seed: p * 31 + seed % 997 })
  }
  // gaps between joined lots
  const edgeOf = (p: number, q: number): Poly => { const L = lots[p], c = lots[q].c; let b = 0, bd = -2; for (let e = 0; e < L.poly.length; e++) { const o = outN(L.poly[e], L.poly[(e + 1) % L.poly.length]), n = [c[0] - L.c[0], c[1] - L.c[1]], l = Math.hypot(n[0], n[1]), f = (o[0] * n[0] + o[1] * n[1]) / l * Math.min(1, o[2] / 24); if (f > bd) { bd = f; b = e } } return [L.poly[b], L.poly[(b + 1) % L.poly.length]] }
  for (let p = 0; p < N; p++) for (const q of [colOf(p) < W - 1 ? p + 1 : -1, rowOf(p) < H - 1 && rowOf(p) !== 4 ? p + W : -1]) {
    if (q < 0 || link(p, q)) continue
    const A = edgeOf(p, q), B = edgeOf(q, p), P = ccw([A[0], A[1], B[0], B[1]]), m = cen(P), d = [A[1][0] - A[0][0], A[1][1] - A[0][1]], l = Math.hypot(d[0], d[1])
    const wide = Math.hypot((A[0][0] + A[1][0] - B[0][0] - B[1][0]) / 2, (A[0][1] + A[1][1] - B[0][1] - B[1][1]) / 2)
    gaps.push({ P, a: p, b: q, kind: wide > 13 ? 0 : wide > 6.5 ? 1 : 2, mid: m, ax: [d[0] / l, d[1] / l], len: l })
  }
  // where no street runs a person can still slip through the garden or the arcade: only used when nothing else leads there
  const alleys: Seg[] = [], alleyAt: number[][] = node.map(() => [])
  for (let h = 0; h < 2; h++) for (let k = 0; k < 6; k++) for (let i = 0; i < HL; i++) for (const [a, b] of [[nodeId(h, i, k), i < W ? nodeId(h, i + 1, k) : -1], [nodeId(h, i, k), k < 5 ? nodeId(h, i, k + 1) : -1]]) { if (b < 0 || byKey.has(a * 1000 + b)) continue; const pts = poly(pl[a], pl[b]); let len = 0; for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]); alleyAt[a].push(alleys.length); alleyAt[b].push(alleys.length); alleys.push({ id: 10000 + alleys.length, a, b, pts, w: 5, len, kind: 0, edge: null, mid: pts[pts.length >> 1] }) }
  // continuous runs along every line, for cars and people
  const runs: Run[] = []
  const run = (list: (Seg | null)[], flips: boolean[], far = false) => {
    let pts: Poly = [], br: number[] = [], sg: number[] = [], w = 0, prev = -1
    const end = () => { if (pts.length > 1) runs.push({ pts, w, seed: (runs.length * 7.31 + 1.7) % 50, bridge: br, far, seg: sg }); pts = []; br = []; sg = [] }
    list.forEach((s, n) => { if (!s) { end(); return } if (pts.length && s.kind !== 1 && prev !== 1 && Math.abs(s.w - w) > 7) end(); const q = flips[n] ? s.pts.slice().reverse() : s.pts; q.forEach((v, m) => { if (pts.length && m === 0) return; pts.push(v); br.push(s.kind === 1 ? 1 : 0); sg.push(s.id) }); if (s.kind !== 1) w = s.w; prev = s.kind }); end()
  }
  const S2 = (a: number, b: number) => byKey.get(a * 1000 + b) || null
  for (let i = 0; i <= W; i++) { const L: (Seg | null)[] = [], f: boolean[] = []; for (let k = 4; k >= 0; k--) { L.push(S2(nodeId(0, i, k), nodeId(0, i, k + 1))); f.push(true) } L.push(S2(nodeId(0, i, 0), nodeId(1, i, 0))); f.push(false); for (let k = 0; k < 5; k++) { L.push(S2(nodeId(1, i, k), nodeId(1, i, k + 1))); f.push(false) } run(L, f) }
  for (let h = 0; h < 2; h++) for (let k = 0; k <= 5; k++) run(Array.from({ length: W }, (_, i) => S2(nodeId(h, i, k), nodeId(h, i + 1, k))), Array(W).fill(false))
  // the outer city: the same fan carried on to the haze
  const outer: Block[] = []
  const far = (a: V2, b: V2, w: number) => { const pts = poly(a, b, 34); runs.push({ pts, w, seed: (runs.length * 7.31 + 1.7) % 50, bridge: pts.map(() => 0), far: true, seg: pts.map(() => -1) }) }
  for (let h = 0; h < 2; h++) {
    const kmax = h ? 14 : 9
    for (let k = 0; k < kmax; k++) for (let i = -8; i < W + 8; i++) {
      if (i >= 0 && i < W && k < 5) continue
      const C = [plan(h, i, k), plan(h, i + 1, k), plan(h, i + 1, k + 1), plan(h, i, k + 1)], m = cen(C); if (Math.abs(m[0]) > 1180 || Math.hypot(m[0], m[1] + 250) > 1500) continue
      const rim = (i === -1 || i === W) && k < 5 || (k === 5 && i >= 0 && i < W), Q = ccw(C); let P = Q
      for (let e = 0; e < Q.length; e++) { const a = Q[e], b = Q[(e + 1) % Q.length], o = outN(a, b); let d = 5.5; const mz = Math.abs((a[1] + b[1]) / 2); if (rim) d = 9; if (k === 0 && mz < RW + EMB + 12) d = 7; P = clip(P, -o[0], -o[1], -o[0] * a[0] - o[1] * a[1] + d) }
      if (P.length < 3) continue
      const park = !h && k === 5 && (i === 3 || i === 4) ? 1 : !h && (i === -1 || i === -2) && (k === 1 || k === 2) ? 2 : 0
      outer.push({ P, W: ccw(warpP(P)), c: warp(m[0], m[1]), far: rim ? 0 : Math.hypot(m[0], m[1]) > 900 ? 2 : 1, park, h })
    }
    for (let i = -8; i <= W + 8; i += 1) far(plan(h, i, i >= 0 && i <= W ? 5 : 0), plan(h, i, kmax), i >= 0 && i <= W && AV.includes(i) ? 15 : 9)
    for (let k = 0; k < kmax; k++) { if (k <= 5) { far(plan(h, -8, k), plan(h, 0, k), k === 0 ? 12 : 9); far(plan(h, W, k), plan(h, W + 8, k), k === 0 ? 12 : 9) } else { far(plan(h, -8, k), plan(h, 2, k), 9); far(plan(h, 2, k), plan(h, 10, k), 9); far(plan(h, 10, k), plan(h, W + 8, k), 9) } }
  }
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const n of node) { x0 = Math.min(x0, n[0]); x1 = Math.max(x1, n[0]); z0 = Math.min(z0, n[1]); z1 = Math.max(z1, n[1]) }
  return { lots, segs, runs, gaps, outer, squares, node, adj, alleys, alleyAt, bridges, bounds: [x0, x1, z0, z1], key: seed }
}

/** Shortest way along the streets between two doors, as a polyline on the ground. closed: segment ids nobody may use. */
export function findPath(L: Layout, a: number, b: number, closed?: Set<number>): Poly {
  const A = L.lots[a], B = L.lots[b], sa = L.segs[A.seg], sb = L.segs[B.seg]
  if (a === b) return [mixP(sa, 0.5), mixP(sa, 0.5)]
  if (sa === sb) return [mixP(sa, 0.42), mixP(sa, 0.5), mixP(sa, 0.58)]
  const n = L.node.length, D = new Float64Array(n).fill(1e9), from = new Int32Array(n).fill(-1), done = new Uint8Array(n)
  D[sa.a] = sa.len / 2; D[sa.b] = sa.len / 2
  for (;;) {
    let u = -1; for (let i = 0; i < n; i++) if (!done[i] && D[i] < 1e8 && (u < 0 || D[i] < D[u])) u = i
    if (u < 0) break
    done[u] = 1; if (done[sb.a] && done[sb.b]) break
    for (const e of L.adj[u]) { if (closed && closed.has(e)) continue; const s = L.segs[e], v = s.a === u ? s.b : s.a, d = D[u] + s.len + (s.w < 12 ? 6 : 0); if (d < D[v]) { D[v] = d; from[v] = e } }
    for (const e of L.alleyAt[u]) { const s = L.alleys[e], v = s.a === u ? s.b : s.a, d = D[u] + s.len * 4 + 60; if (d < D[v]) { D[v] = d; from[v] = s.id } }
  }
  const end = D[sb.a] <= D[sb.b] ? sb.a : sb.b, out: Poly = []
  if (D[end] > 1e8) return [mixP(sa, 0.5), mixP(sb, 0.5)]
  // walk back
  const part = (s: Seg, to: number, half: boolean): Poly => { const q = s.b === to ? s.pts : s.pts.slice().reverse(); if (!half) return q; const m = mixP(s, 0.5); return [m, ...q.slice(Math.max(1, Math.ceil((q.length - 1) / 2 + 0.01)))] }
  const back: Poly[] = []; let u = end
  back.push(part(sb, end, true).slice().reverse())
  while (from[u] >= 0) { const s = from[u] >= 10000 ? L.alleys[from[u] - 10000] : L.segs[from[u]]; back.push(part(s, u, false)); u = s.a === u ? s.b : s.a }
  back.push(part(sa, u, true)); back.reverse()
  for (const q of back) for (const v of q) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - v[0], l[1] - v[1]) > 0.5) out.push(v) }
  return smooth(out)
}
function mixP(s: Seg, t: number): V2 { let d = s.len * t; for (let i = 1; i < s.pts.length; i++) { const a = s.pts[i - 1], b = s.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d <= l) return [mix(a[0], b[0], d / l), mix(a[1], b[1], d / l)]; d -= l } return s.pts[s.pts.length - 1] }
/** Round the corners so lights and vans sweep through a junction. */
export function smooth(P: Poly, r = 9): Poly {
  if (P.length < 3) return P
  const o: Poly = [P[0]]
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], b = P[i], c = P[i + 1], u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1])
    if ((u[0] * v[0] + u[1] * v[1]) / (lu * lv) < -0.93) { o.push(b); continue }
    const k = Math.min(r, lu * 0.45, lv * 0.45), p = [b[0] + (u[0] / lu) * k, b[1] + (u[1] / lu) * k], q = [b[0] + (v[0] / lv) * k, b[1] + (v[1] / lv) * k]
    for (let j = 0; j <= 4; j++) { const t = j / 4, s = 1 - t; o.push([s * s * p[0] + 2 * s * t * b[0] + t * t * q[0], s * s * p[1] + 2 * s * t * b[1] + t * t * q[1]]) }
  }
  o.push(P[P.length - 1]); return o
}
export interface Track { pts: Poly; d: number[]; len: number }
export function track(pts: Poly): Track { const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, d, len: d[d.length - 1] } }
/** Position and heading at a distance along a track. */
export function along(T: Track, s: number, out: number[]): number[] {
  const { pts, d } = T; let lo = 0, hi = d.length - 1; if (hi < 1) { out[0] = pts[0][0]; out[1] = pts[0][1]; out[2] = 1; out[3] = 0; return out }
  s = clamp(s, 0, T.len); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m] <= s) lo = m; else hi = m }
  const a = pts[lo], b = pts[hi], l = d[hi] - d[lo] || 1, t = (s - d[lo]) / l; out[0] = mix(a[0], b[0], t); out[1] = mix(a[1], b[1], t); out[2] = (b[0] - a[0]) / l; out[3] = (b[1] - a[1]) / l; return out
}
