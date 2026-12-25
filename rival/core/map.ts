import { rng } from './math.ts'
export const W = 12, H = 10, N = 120
export const BRIDGES = [1, 4, 7, 10]
export const DISTRICTS = ['Harbour', 'Old Town', 'Station', 'Hillside', 'Mills', 'Market Cross', 'Gardens', 'Lights']
export const HOME = [25, 94]
export interface CityMap {
  edges: number[][]          // streets, pairs of plots
  site: Int32Array           // resident walkers per plot
  dis: Int32Array            // district per plot
  adjI: Int32Array; adj: Int32Array         // neighbours of i: adj[adjI[i]..adjI[i+1]), ascending
  ballI: Int32Array; ball: Int32Array       // plots within two streets (including i), ascending
  bw: Int32Array                            // pull weight 4/3/2 for distance 0/1/2
  dist: Int32Array                          // N*N street distance
}
export interface MapExtra { rails?: number[][]; cuts?: number[][]; reach?: number; adds?: number[][]; sites?: number[][] } // sites: pairs of plot and extra residents
/** Rotating the city half a turn sends plot i to 119-i and leaves it unchanged. */
const cache = new Map<string, CityMap>()
export function makeMap(seed: number, x: MapExtra = {}): CityMap {
  const k = seed + JSON.stringify(x)
  let m = cache.get(k)
  if (!m) { if (cache.size > 63) cache.clear(); m = build(seed, x); cache.set(k, m) }
  return m
}
function build(seed: number, x: MapExtra): CityMap {
  const r = rng(seed)
  const key = (a: number, b: number) => (a < b ? a * N + b : b * N + a)
  const E = new Set<number>(), deg = new Int32Array(N)
  const add = (k: number) => { if (!E.has(k)) { E.add(k); deg[(k / N) | 0]++; deg[k % N]++ } }
  const del = (k: number) => { if (E.delete(k)) { deg[(k / N) | 0]--; deg[k % N]-- } }
  for (let y = 0; y < H; y++) for (let c = 0; c < W; c++) {
    const i = y * W + c
    if (c < W - 1) add(key(i, i + 1))
    if (y < H - 1 && (y !== 4 || BRIDGES.includes(c))) add(key(i, i + W))
  }
  const lists = () => { const A: number[][] = Array.from({ length: N }, () => []); for (const e of E) { A[(e / N) | 0].push(e % N); A[e % N].push((e / N) | 0) } return A }
  const connected = () => { const A = lists(), s = [0], v = new Uint8Array(N); v[0] = 1; let n = 1; while (s.length) for (const b of A[s.pop()!]) if (!v[b]) { v[b] = 1; n++; s.push(b) } return n === N }
  for (const e of [...E].filter(e => key(N - 1 - ((e / N) | 0), N - 1 - (e % N)) >= e)) {
    if (r() > 0.2) continue
    const a = (e / N) | 0, b = e % N, m = key(N - 1 - a, N - 1 - b)
    if (b - a === W && ((a / W) | 0) === 4) continue
    del(e); del(m)
    if (deg[a] < 2 || deg[b] < 2 || deg[N - 1 - a] < 2 || deg[N - 1 - b] < 2 || !connected()) { add(e); add(m) }
  }
  const site = new Int32Array(N), dis = new Int32Array(N)
  for (let i = 0; i < 60; i++) site[i] = site[N - 1 - i] = deg[i] >= 4 ? 3 : r() < 0.4 ? 2 : 1
  for (let i = 0; i < N; i++) dis[i] = (((i % W) / 3) | 0) + 4 * (((i / W) | 0) / 5 | 0)
  for (const [p, d] of x.sites || []) site[p] = Math.max(0, site[p] + d)
  for (const [a, b] of x.cuts || []) del(key(a, b))
  for (const [a, b] of x.adds || []) add(key(a, b))
  for (const line of x.rails || []) for (let i = 0; i < line.length; i++) for (let j = i + 1; j < line.length; j++) add(key(line[i], line[j]))
  const A = lists().map(a => a.sort((p, q) => p - q))
  const dist = new Int32Array(N * N).fill(99)
  for (let s = 0; s < N; s++) { dist[s * N + s] = 0; let q = [s]; while (q.length) { const n: number[] = []; for (const a of q) for (const b of A[a]) if (dist[s * N + b] === 99) { dist[s * N + b] = dist[s * N + a] + 1; n.push(b) } q = n } }
  const reach = x.reach || 2, adjI = new Int32Array(N + 1), ballI = new Int32Array(N + 1), adj: number[] = [], ball: number[] = [], bw: number[] = []
  for (let i = 0; i < N; i++) {
    for (const b of A[i]) adj.push(b)
    adjI[i + 1] = adj.length
    for (let j = 0; j < N; j++) { const d = dist[i * N + j]; if (d <= reach) { ball.push(j); bw.push(4 - d) } }
    ballI[i + 1] = ball.length
  }
  return { edges: [...E].map(e => [(e / N) | 0, e % N]), site, dis, adjI, adj: Int32Array.from(adj), ballI, ball: Int32Array.from(ball), bw: Int32Array.from(bw), dist }
}
