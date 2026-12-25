// HALF THE CITY, drawn. Reads the game, never changes it.
import type { Game, Frame, Overlay, Burst, Anchor, CityView } from '../types.ts'
import { peekTill, capOf } from '../../core/engine.ts'
import { N, HOME, DISTRICTS } from '../../core/map.ts'
import { Mesh, M, PLOT, type Poly, type V2, clamp, mix, sstep, rng, VIEW, inset, outN, cen, area, inside, frameAt } from './geom.ts'
import { makeLayout, findPath, track, along, type Layout, type Track } from './layout.ts'
import { buildPlot, stageOf, type Built, type Spec } from './buildings.ts'
import * as St from './streets.ts'
import { Camera, type Pad } from './camera.ts'
import { Gfx, type Buf, type Item, type Layers } from './render.ts'
import { Ribbon, Sparks, vanMesh, trainMesh, scaffold, matrix } from './fx.ts'

interface Plot { p: number; key: number; spec: Spec; item: Item; built: Built | null; own: number; lit: number; want: number; up: number; dirty: boolean; pick: number }
interface Anim { p: number; kind: Burst; t: number; ms: number; from: number; to: number; k: number; scaf: Buf | null; own: number }
interface World { seed: number; L: Layout; items: Item[]; plots: Plot[]; lamps: St.Lamps; traf: St.Ribbons; traffic: Buf; water: Buf; lampBuf: Buf | null; stamps: Buf | null; dress: Item | null; rail: Item | null; emits: St.Emitters; paths: Map<number, Track>; closed: Set<number>; mapX: unknown; dressKey: string; rails: { T: Track; line: number; stops: number[] }[] }
const NOPAD: Pad = { t: 0, r: 0, b: 0, l: 0 }
const LCOL = [[0.62, 0.36, 0.2], [1.12, 0.49, 0.12], [0.36, 0.66, 1.02]]
const AMBER = [1, 0.55, 0.16], ICE = [0.42, 0.74, 1], RED = [1, 0.16, 0.05], WHITE = [1, 0.9, 0.7]
const nap = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms))
const still = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

export class City implements CityView {
  gfx!: Gfx; cam = new Camera(); canvas!: HTMLCanvasElement; g!: Game; now = 0; time = 0; W!: World; ready = false; lost = false; private other: World | null = null; private raising: Generator<number, World> | null = null
  private q = 1; private lvl = 3; private stale = true; private rects: number[][] = []; private wasMoving = false; private lightDue = true; private lightAt = -9; private litAt = -9; private version = -1; private lastS: unknown = null; private phase = -1
  private anims: Anim[] = []; private spark = new Sparks(1400); private rib = new Ribbon(); private stat = new Ribbon(); private ovl = new Ribbon(); private L!: Layers; private dynRib!: Buf; private loopRib!: Buf; private ovlRib: Buf | null = null; private ovlMesh: Item | null = null
  private sel = -1; private ov: Overlay | null = null; private dimTo = 0; private frameR: Frame | null = null; private van: Buf[] = []; private train!: Buf; private mats = Array.from({ length: 24 }, () => new Float32Array(16)); private loopKey = ''; private coins = new Float32Array(N * 8); private fires = new Map<number, number>(); private hot = ''; private scratch = new Mesh(1 << 14); private lastMs = 0; private rebuilt = 0; private flights: { p: number[]; t: number; ms: number; c: number; s: number }[] = []; private rings: { x: number; z: number; r: number; t: number; ms: number; c: number }[] = []; private calmMotion = still(); private touch1 = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches; private smokeDue = true; private nightAt = 0; private ghostKey = ''; private lastFlick = 0; private r = rng(4242); private maxP = 1
  /** Where the coins fly, CSS px. The interface may move it to its own ledger. */
  ledger = { x: -1, y: 64 }
  timings: Record<string, number> = {}
  /** Why there is no picture, once there is no more to try. Empty while all is well. */
  dead = ''
  private small = this.touch1; private starting = false; private reviving = false; private lostAt = 0; private top = 3
  private hooked = new WeakSet<HTMLCanvasElement>()

  async start(canvas: HTMLCanvasElement, g: Game, progress?: (f: number) => void): Promise<void> {
    this.canvas = canvas; this.g = g; this.now = g.s.t
    await this.room(); this.starting = true
    let why: unknown = null
    // A phone just back from another app may refuse, or take the surface away half way. Ask again, for less each time.
    for (let go = 0; go < 4; go++) {
      try { await this.surface(go); await this.boot(progress); if (this.gfx.gl.isContextLost()) throw new Error('the picture was interrupted'); why = null; break }
      catch (e) { why = e; this.ready = false; if (/offered/.test(String(e)) || (go && /refused/.test(String(e)))) break; this.lighten(); await nap(250 + go * 500) }
    }
    this.starting = false; if (why) throw why; this.lost = false; this.home()
  }
  /** Nothing is measured until the page has a size: inside a frame that may take a moment. */
  private async room(): Promise<void> { for (let i = 0; i < 60 && !(this.canvas.clientWidth > 1 && this.canvas.clientHeight > 1); i++) await nap(50) }
  private lighten(): void { this.small = true; this.top = Math.max(0, Math.min(this.top, this.lvl) - 1); this.lvl = Math.min(this.lvl, this.top) }
  /** A drawing surface. One that is lost and not handed back is replaced by a new one in the same place. */
  private async surface(go: number): Promise<void> {
    let c = this.canvas, old = this.gfx?.gl
    if (old && old.canvas === c && (go || old.isContextLost())) { old.getExtension('WEBGL_lose_context')?.loseContext(); const n = c.cloneNode(false) as HTMLCanvasElement; n.width = n.height = 2; c.replaceWith(n); c.width = c.height = 1; this.canvas = c = n; old = undefined as unknown as WebGL2RenderingContext }
    let gl: WebGL2RenderingContext | null = old || null
    for (let i = 0; i < 4 && !gl && typeof WebGL2RenderingContext !== 'undefined'; i++) { gl = c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: this.small || go || i ? 'default' : 'high-performance', preserveDrawingBuffer: false }); if (!gl) await nap(200 + i * 300) }
    if (!gl) throw new Error(typeof WebGL2RenderingContext === 'undefined' ? 'WebGL 2 is not offered here' : 'the drawing surface was refused')
    this.gfx = new Gfx(gl); this.gfx.cam = this.cam; this.gfx.small = this.small
    if (this.hooked.has(c)) return; this.hooked.add(c)
    c.addEventListener('webglcontextlost', e => { e.preventDefault(); if (c !== this.canvas) return; this.lost = true; this.ready = false; this.lostAt = performance.now(); if (!document.hidden && !this.starting) this.lighten() })
    c.addEventListener('webglcontextrestored', () => { if (c === this.canvas) void this.revive() })
  }
  /** Draw everything again after the surface was taken away. */
  private async revive(): Promise<void> {
    if (this.starting || this.reviving) return; this.reviving = true; this.other = null; this.raising = null
    for (let go = 0; go < 4; go++) {
      try { await this.surface(go); await this.boot(); if (this.gfx.gl.isContextLost()) throw new Error('the picture was interrupted'); this.lost = false; this.dead = ''; this.reviving = false; return }
      catch { this.ready = false; this.lighten(); await nap(400 + go * 800) }
    }
    this.reviving = false; this.dead = 'the drawing surface did not come back'
  }
  /** Called while the picture is missing: wait a little for it to be handed back, then fetch a new one. */
  private waitForLight(): void { if (this.starting || this.reviving || this.dead || document.hidden) return; if (performance.now() - this.lostAt > 2500) void this.revive() }
  /** The note's button. */
  again(): void { this.dead = ''; this.lost = true; void this.revive() }
  private async boot(progress: (f: number) => void = () => { /* nobody is watching */ }): Promise<void> {
    const t0 = performance.now(), wait = () => new Promise<void>(r => setTimeout(r, 0)); await this.gfx.compile(f => progress(f * 0.4)); this.timings.shaders = performance.now() - t0
    const G = this.gfx, t1 = performance.now(), it = this.raise(this.g); let last = performance.now()
    for (;;) { const s = it.next(); if (s.done) { this.W = s.value; break } if (performance.now() - last > 14) { progress(0.4 + s.value * 0.58); await wait(); last = performance.now() } }
    this.timings.city = performance.now() - t1
    this.van = [0, 1].map(k => G.mesh(vanMesh(k))); this.train = G.mesh(trainMesh()); const none = new Float32Array(0), no = new Uint32Array(0); this.dynRib = G.rib(none, no, none, null, true); this.loopRib = G.rib(none, no, none); this.ovlRib = G.rib(none, no, none); this.ovlMesh = null
    this.L = { traffic: this.W.traffic, water: this.W.water, lamps: this.W.lampBuf!, smoke: G.inst(new Float32Array(8), 0), mon: [this.loopRib, this.ovlRib, this.dynRib], sparks: G.inst(this.spark.out, 0, null, true), coins: G.inst(this.coins, 0, null, true), dyn: [], ghost: null, dim: 0, night: this.L?.night ?? 0, frost: 0 }
    this.loopKey = ''; this.ghostKey = ''; this.anims.length = 0; this.seat(); this.ready = true; if (this.ov) this.overlay(this.ov); this.stale = true; progress(1); this.timings.total = performance.now() - t0
  }
  /** After a world is in place: everything that depends on it is due. */
  private seat(): void { const W = this.W; this.L.traffic = W.traffic; this.L.water = W.water; this.version = -1; this.lightDue = this.smokeDue = this.stale = true; this.lightAt = this.litAt = -9; this.loopKey = ''; const b = W.L.bounds; this.cam.bounds = [b[0] + 30, b[1] - 30, b[2] + 30, b[3] - 20]; this.resize(); this.differ(true); this.streets() }
  private home(): void { const p = this.g.s.own[HOME[0]] === 0 ? HOME[0] : Math.max(0, Array.from(this.g.s.own).indexOf(0)); this.cam.d = this.cam.base / 1.3; this.flyTo(p, { zoom: this.g.s.cnt[0] < 4 ? 1.7 : 1.3, ms: 0 }) }

  /** Build a whole city a little at a time. */
  private *raise(g: Game): Generator<number, World> {
    const G = this.gfx, L = makeLayout(g.s.seed); yield 0.05
    const nil = () => ({ own: 0, pl: new Float32Array([0.1, 0, 1, 1]), an: new Float32Array([9999, -99, 0, 0]) }), items: Item[] = [], fixed: { t: 0 | 1; x: number; y: number; z: number; s: number }[] = []
    const put = (m: Mesh): Item => { const c = St.chunk(m), it: Item = { buf: G.mesh(m), box: c.box, plot: false, ...nil() }; items.push(it); return it }
    for (const m of St.buildGround(L, fixed)) { put(m); yield 0.12 }
    const wm = St.buildWater(), water = G.mesh(wm); put(wm); for (const m of St.buildOuter(L)) { put(m); yield 0.3 }
    const lamps = St.buildLamps(L); yield 0.35; const traf = St.buildTraffic(L), traffic = G.rib(traf.v, traf.ix, new Float32Array(traf.n * 2)); yield 0.42
    const plots: Plot[] = L.lots.map(l => ({ p: l.p, key: -2, spec: { ty: -1, stage: 0, up: -1, landmark: false, special: 0 }, item: { buf: null as unknown as Buf, box: [0, 0, 0, 0, 0], plot: true, ...nil() }, built: null, own: -1, lit: 0, want: 0, up: 0, dirty: true, pick: 12 }))
    const W: World = { seed: g.s.seed, L, items, plots, lamps, traf, traffic, water, lampBuf: null, stamps: null, dress: null, rail: null, emits: fixed, paths: new Map(), closed: new Set(), mapX: null, dressKey: '', rails: [] }
    const was = this.W; this.W = W; this.differ(true); this.W = was
    for (const q of plots) { this.mesh(W, q); items.push(q.item); if (q.p % 4 === 3) { yield 0.42 + (q.p / N) * 0.58 } this.W = was }
    return W
  }
  private mesh(W: World, q: Plot): void { const m = this.scratch.reset(); q.built = buildPlot(m, W.L.lots[q.p], q.spec); q.item.buf = this.gfx.mesh(m, q.item.buf || null); q.item.box = St.chunk(m).box; q.pick = q.spec.ty >= 0 ? Math.min(q.built.h, 26) : 11; q.dirty = false; this.rebuilt++ }

  // ── reading the game ──
  sync(g: Game, now: number): void {
    this.g = g; this.now = now; if (!this.ready) return
    const s = g.s
    if (s.seed !== this.W.seed && !this.raising) { if (this.other && this.other.seed === s.seed) { const o = this.other; this.other = this.W; this.W = o; this.anims.length = 0; this.seat() } else this.raising = this.raise(g) }
    if (this.raising || s.seed !== this.W.seed) return
    if (this.lastS !== s) { this.lastS = s; this.version = -1 }
    if (s.version !== this.version || s.phase !== this.phase || this.time - this.litAt > 0.5) { this.version = s.version; this.phase = s.phase; this.litAt = this.time; this.differ(false) }
    if (s.mapX !== this.W.mapX || this.W.dressKey !== s.festival + '/' + s.crowd) this.streets()
  }
  /** What every place should look like now; marks what has to be rebuilt. */
  private differ(first: boolean): void {
    const s = this.g.s, W = this.W, f = this.frameR; let max = 1e-9, mp = 1; for (let p = 0; p < N; p++) { if (s.own[p] >= 0 && s.rate[p] > max) max = s.rate[p]; if (s.P[p] > mp) mp = s.P[p] } this.maxP = mp; let moved = 0
    for (const q of W.plots) {
      const p = q.p, own = f ? f.own[p] : s.own[p]; let ty = -1, tier = 0, up = -1, lit = 0, ul = 0
      if (f) { ty = own < 0 ? -1 : f.ty[p]; tier = f.tier[p]; lit = ty < 0 ? 0 : clamp(0.4 + tier * 0.03, 0, 0.9) }
      else if (own >= 0) { const alt = s.ty2[p], day = s.phase ? alt : s.ty[p], nite = s.phase ? s.ty[p] : alt, base = day >= 0 ? day : nite; ty = base; tier = ((base === s.ty[p] && !(s.phase && day >= 0) ? s.lv[p] : s.lv2[p]) / 10) | 0; if (s.phase && day >= 0) tier = (s.lv2[p] / 10) | 0; up = s.night && day >= 0 && nite >= 0 ? nite : -1; const a = s.ty[p] === 6 ? 0.6 : s.rate[p] > 0 ? 0.3 + 0.62 * Math.pow(s.rate[p] / max, 0.33) : 0.12, on = day < 0 || !s.phase; lit = on ? a : 0.22; ul = up < 0 ? 0 : on ? 0.25 : Math.max(0.6, a) }
      const sp = p === s.extraSite && own < 0 ? 2 : p === this.g.lamp && own < 0 ? 1 : 0, st = ty < 0 ? 0 : stageOf(tier), lm = s.landmark === p && ty >= 0, key = (ty + 1) | (st << 4) | ((up + 1) << 8) | (lm ? 1 << 12 : 0) | (sp << 13)
      const gh = f ? null : this.ov?.ghost; if (gh && gh.p === p && own < 0 && !sp) { const k2 = (gh.type + 1) | (1 << 15); if (q.key !== k2) { q.key = k2; q.spec = { ty: gh.type, stage: 0, up: -1, landmark: false, special: 0, ghost: true }; q.dirty = true } q.own = own; q.want = 0; continue }
      const t = f ? 0 : s.trb[p]; if (own >= 0 && t >= 20) { lit = 0.04; ul = 0.02 } if (this.fires.has(p)) { lit = 0.02; ul = 0 }
      if (key !== q.key) { q.key = key; q.spec = { ty, stage: st, up, landmark: lm, special: sp }; q.dirty = true; if (!first) moved++ }
      if (own !== q.own) { if (!first && this.ready && !f && this.busy() < 6 && !this.anims.some(a => a.p === p)) this.anims.push({ p, kind: q.own >= 0 ? 'take' : 'build', t: 0, ms: 900, from: 0, to: 0, k: 0.7, scaf: null, own }); q.own = own; this.lightDue = true; if (!q.dirty) this.touch(q) }
      q.want = Math.round(lit * 20) / 20; q.up = Math.round(ul * 20) / 20; if (first) { q.lit = q.want; this.paint(q) }
    }
    if (!first && moved > 12) this.anims.length = 0
    this.hotSpots()
  }
  private busy(): number { return this.anims.length }
  private paint(q: Plot): void { const i = q.item; i.own = q.own === 0 ? 1 : q.own === 1 ? 2 : 0; i.pl[0] = q.lit; i.pl[1] = q.up }
  private touch(q: Plot): void { if (this.rects.length < 8) this.rects.push(q.item.box); else this.stale = true }
  /** Strikes, fires and chimneys share one buffer of smoke and flame. */
  private hotSpots(): void { const s = this.g.s; let k = ''; if (!this.frameR) for (let p = 0; p < N; p++) if (s.own[p] >= 0 && s.trb[p] >= 20) k += p + ','; for (const p of this.fires.keys()) k += 'f' + p; if (k !== this.hot) { this.hot = k; this.smokeDue = this.lightDue = true } }
  /** Roadworks, rails, tunnels, festivals: whatever the map says beyond the streets themselves. */
  private streets(): void {
    const s = this.g.s, W = this.W, G = this.gfx, x = s.mapX, L = W.L; W.mapX = x; W.dressKey = s.festival + '/' + s.crowd; W.closed.clear(); W.paths.clear(); this.loopKey = ''
    for (const c of x.cuts || []) for (const e of L.segs) if (e.edge && ((e.edge[0] === c[0] && e.edge[1] === c[1]) || (e.edge[0] === c[1] && e.edge[1] === c[0]))) W.closed.add(e.id)
    const drop = (it: Item | null) => { if (it) { G.free(it.buf); W.items.splice(W.items.indexOf(it), 1) } }, put = (m: Mesh): Item | null => { if (!m.ix.length) return null; const it: Item = { buf: G.mesh(m), box: St.chunk(m).box, own: 0, plot: false, pl: new Float32Array([1, 1, 1, 1]), an: new Float32Array([9999, -99, 0, 0]) }; W.items.push(it); return it }
    drop(W.dress); drop(W.rail); const d = new Mesh(1 << 11); St.buildDressing(d, L, s.festival, x.cuts || [], x.adds && x.adds.length ? x.adds[0] : null, s.map.dis); W.dress = put(d)
    W.rails = []; const st: { p: V2; dir: V2; line: number }[] = [], tr: Track[][] = []
    ;(x.rails || []).forEach((stops, line) => { tr[line] = []; for (let i = 0; i < stops.length; i++) { const e = L.segs[L.lots[stops[i]].seg], m = e.mid, a = e.pts[0], b = e.pts[e.pts.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); st.push({ p: m, dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], line }); if (i) tr[line].push(track(findPath(L, stops[i - 1], stops[i]))) } if (tr[line].length) { const P: Poly = []; for (const T of tr[line]) for (const q of T.pts) P.push(q); W.rails.push({ T: track(P), line, stops }) } })
    for (let i = 0; i < tr.length; i++) if (!tr[i]) tr[i] = []
    const r = new Mesh(1 << 12); St.buildRail(r, tr, st); W.rail = put(r); this.stale = this.lightDue = true; this.density()
  }
  private path(a: number, b: number): Track { const k = a * N + b, P = this.W.paths; let T = P.get(k); if (!T) P.set(k, T = track(findPath(this.W.L, a, b, this.W.closed))); return T }
  /** How strongly places shine on something that stands near them. */
  private shine(): { you: Float32Array; him: Float32Array } { const you = new Float32Array(N), him = new Float32Array(N); for (const q of this.W.plots) { const v = q.own < 0 ? 0 : (0.35 + 0.75 * q.want) * (0.72 + 0.07 * q.spec.stage); if (q.own === 0) you[q.p] = v; else if (q.own === 1) him[q.p] = v } return { you, him } }
  private density(): void {
    const { you, him } = this.shine(), T = this.W.traf, n = T.n, d = new Float32Array(n * 2), P = this.g.s.P, f = this.g.s.festival, cr = this.g.s.crowd, dis = this.g.s.map.dis
    for (let i = 0; i < n; i++) { let a = 0, h = 0; for (let k = T.near.at[i]; k < T.near.at[i + 1]; k++) { const p = T.near.p[k], w = T.near.w[k]; a += w * (you[p] + him[p] + 0.12 * Math.min(1, P[p] / this.maxP)); if (dis[p] === f || dis[p] === cr) h += w } const b = T.base[i], walk = b < 0.045; let v = b + (1 - Math.exp(-a * 0.55)) * (walk ? 0.8 : b > 0.2 ? 0.55 : b > 0.11 ? 0.44 : 0.26) + Math.min(0.5, h * 0.2); if (this.W.closed.has(T.seg[i])) v = walk ? 0.1 : 0; d[i * 2] = d[i * 2 + 1] = clamp(v, 0, 0.94) } this.gfx.strength(this.W.traffic, d)
  }
  private light(): void {
    const W = this.W, G = this.gfx, l = W.lamps, { you, him } = this.shine(), spr = new Float32Array(l.n * 8), st: number[] = []
    for (let i = 0; i < l.n; i++) {
      let a = 0, b = 0; for (let k = l.near.at[i]; k < l.near.at[i + 1]; k++) { const p = l.near.p[k], w = l.near.w[k]; a += w * you[p]; b += w * him[p] } const tot = a + b, k = sstep(0.05, 0.3, tot), m = tot > 0 ? sstep(0.3, 0.7, b / tot) : 0, I = mix(l.x[i * 4 + 3] * 1.05, 0.85 + 1.05 * Math.min(1, tot * 0.5), k), c = [0, 1, 2].map(j => mix(LCOL[0][j], mix(LCOL[1][j], LCOL[2][j], m), k)), x = l.x[i * 4], y = l.x[i * 4 + 1], z = l.x[i * 4 + 2], g = (0.85 + 0.4 * k) * I * 1.3
      spr.set([x, y, z, 1.25 + 0.25 * k, c[0] * g, c[1] * g, c[2] * g, 0], i * 8); st.push(x, z, 16 + 5 * k, (0.21 + 0.07 * k) * I, c[0], c[1], c[2], 1)
    }
    for (const q of W.plots) {
      const B = q.built; if (!B) continue; const P = B.foot
      if (q.spec.special) { st.push(B.c[0], B.c[1], q.spec.special === 2 ? 60 : 46, 0.5, 1.1, 0.62, 0.26, 1); continue } if (q.own < 0) continue
      const hot = this.fires.has(q.p), s = this.g.s; if (hot) { st.push(B.c[0], B.c[1], 78, 0.75, 1.2, 0.3, 0.05, 1); continue } if (!this.frameR && s.trb[q.p] >= 20) { st.push(B.door[0], B.door[1], 26, 0.4, 1.2, 0.32, 0.06, 1); continue }
      const c = LCOL[q.own + 1], o = q.want * (0.9 + 0.09 * q.spec.stage); if (q.spec.stage === 0) st.push(B.c[0], B.c[1], 30, 0.36, c[0], c[1], c[2], 1)
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], n = outN(a, b); for (let d = 5; d < n[2]; d += 9) st.push(mix(a[0], b[0], d / n[2]) + n[0] * 2, mix(a[1], b[1], d / n[2]) + n[1] * 2, 13 + q.spec.stage * 1.3, 0.16 * o, c[0], c[1], c[2], 1) }
    }
    W.lampBuf = G.inst(spr, l.n, W.lampBuf); W.stamps = G.inst(Float32Array.from(st), st.length / 8, W.stamps); this.L.lamps = W.lampBuf; G.paintLight(W.stamps); this.density(); this.stale = true
  }
  private smoke(): void {
    const o: number[] = [], r = rng(77), s = this.g.s, em = (e: { t: number; x: number; y: number; z: number; s: number }) => { const n = e.t ? 7 : 11; for (let i = 0; i < n; i++) o.push(e.x, e.y, e.z, e.s * (e.t ? 0.9 : 1.5), (i + r() * 0.5) / n, e.t, 0, 0) }
    for (const e of this.W.emits) em(e)
    for (const q of this.W.plots) {
      const B = q.built; if (!B || q.own < 0) { if (B) for (const e of B.emits) em(e); continue }
      const fire = this.fires.has(q.p), strike = !this.frameR && s.trb[q.p] >= 20
      if (fire) { const c = B.c, h = B.h * 0.55, R = Math.sqrt(Math.abs(area(B.foot))) * 0.36; for (let i = 0; i < 18; i++) o.push(c[0] + r() * 14 - 7, h - 3, c[1] + r() * 14 - 7, 3.6, i / 18, 0, 0, 1); for (let i = 0; i < 80; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * R; o.push(c[0] + Math.cos(a) * d, h * (0.5 + r() * 0.8), c[1] + Math.sin(a) * d, 1, r(), 2, 0, 0) } for (let i = 0; i < 26; i++) o.push(c[0], h, c[1], 1.4, r(), 3, 0, 0) }
      else if (strike) { const f = this.W.L.lots[q.p].door, n = [f[0] - B.c[0], f[1] - B.c[1]], l = Math.hypot(n[0], n[1]) || 1; for (const k of [-5.5, 0.5, 6]) { const x = f[0] + (n[0] / l) * 1.6 - (n[1] / l) * k, z = f[1] + (n[1] / l) * 1.6 + (n[0] / l) * k; for (let i = 0; i < 6; i++) o.push(x + (r() - 0.5) * 0.4, 1.3, z + (r() - 0.5) * 0.4, 0.4, r(), 2, 0, 0); for (let i = 0; i < 3; i++) o.push(x, 2, z, 0.8, r(), 3, 0, 0) } } else for (const e of B.emits) em(e)
    }
    this.L.smoke = this.gfx.inst(Float32Array.from(o), o.length / 8, this.L.smoke)
  }

  // ── the frame ──
  frame(dt: number): void {
    if (this.lost) { this.waitForLight(); return } if (!this.ready) return
    const t0 = performance.now(), G = this.gfx, W = this.W, cam = this.cam; dt = Math.min(dt, 100); this.time += dt / 1000; G.draws = 0; G.tris = 0
    if (this.raising) { const s = performance.now(); let r = this.raising.next(); while (!r.done && performance.now() - s < 14) r = this.raising.next(); if (r.done) { this.raising = null; if (this.other) this.discard(this.other); this.other = this.W; this.W = r.value; this.anims.length = 0; this.L.dim = 1; this.seat(); this.home() } else { this.L.dim = Math.min(1, this.L.dim + dt / 400) } G.frame(this.L, this.time); return }
    cam.reduced = this.calmMotion; const moving = cam.step(dt)
    for (const [p, t] of this.fires) if (this.time > t) { this.fires.delete(p); this.litAt = -9; this.hotSpots(); const q = W.plots[p]; this.touch(q) }
    this.animate(dt); this.rebuild(); this.relight(dt)
    if (this.lightDue && this.time - this.lightAt > 0.35) { this.lightDue = false; this.lightAt = this.time; this.light() }
    if (this.smokeDue) { this.smokeDue = false; this.smoke() }
    if (G.letters(t0)) this.stale = true
    const sd = this.L.night, s = this.g.s, day = (this.now % 240) / 240, target = s.night ? (s.phase ? 1 : 0.05) : 0.32 - 0.32 * Math.cos(day * Math.PI * 2); this.L.night = Math.abs(sd - target) < 0.002 ? target : sd + (target - sd) * Math.min(1, dt / 1500)
    this.L.dim += (this.dimTo - this.L.dim) * Math.min(1, dt / 130); if (Math.abs(this.L.dim - this.dimTo) < 0.004) this.L.dim = this.dimTo
    if (moving || cam.moved) { cam.moved = false; this.wasMoving = moving; G.still(W.items, this.L.lamps, moving, moving && this.touch1 ? Math.min(2, this.lvl) : this.lvl, null); this.rects.length = 0; this.stale = false }
    else if (this.stale || this.wasMoving) { this.wasMoving = this.stale = false; this.rects.length = 0; G.still(W.items, this.L.lamps, false, this.lvl, null) }
    else if (this.rects.length) { const R: number[][] = []; let a = 0; for (const b of this.rects) { const r = cam.sees(b) ? G.rect(b) : null; if (r && !R.some(o => o[0] <= r[0] && o[1] <= r[1] && o[0] + o[2] >= r[0] + r[2] && o[1] + o[3] >= r[1] + r[3])) { R.push(r); a += r[2] * r[3] } } this.rects.length = 0; if (a > G.W * G.H * 0.7) G.still(W.items, this.L.lamps, false, this.lvl, null); else for (const r of R) G.still(W.items, this.L.lamps, false, this.lvl, r) }
    this.movers(dt); G.frame(this.L, this.time); this.lastMs = performance.now() - t0
  }
  private discard(w: World): void { const G = this.gfx; for (const i of w.items) G.free(i.buf); G.free(w.traffic); G.free(w.water); G.free(w.lampBuf); G.free(w.stamps) }
  /** Put up everything that is due, without drawing any of it. False if it was not done in time. */
  async finish(ms: number): Promise<boolean> {
    const t0 = performance.now(); let last = t0
    for (const q of this.W.plots) { if (!q.dirty) continue; if (!this.ready) return false; this.mesh(this.W, q); this.paint(q); const t = performance.now(); if (t - t0 > ms) return false; if (t - last > 14) { await nap(0); last = performance.now() } }
    this.smokeDue = this.lightDue = this.stale = true; return true
  }
  /** At most a few milliseconds of new geometry per frame, what is in view first. */
  private rebuild(): void {
    const W = this.W, t = performance.now(); let any = false
    for (let pass = 0; pass < 2; pass++) for (const q of W.plots) { if (!q.dirty) continue; const see = this.cam.sees(q.item.box); if (!pass && !see) continue; const old = q.item.box; this.mesh(W, q); this.paint(q); any = true; if (see) { this.touch(q); this.rects.push(old) } if (performance.now() - t > (this.L.dim > 0.9 ? 45 : this.frameR ? 9 : 4)) { pass = 2; break } }
    if (any) { this.smokeDue = this.lightDue = true }
  }
  /** Windows come on and go out a few at a time; trouble makes them stutter. */
  private relight(dt: number): void {
    const s = this.g.s, slow = Math.min(1, dt / 420), tick = this.time - this.lastFlick > 0.07; if (tick) this.lastFlick = this.time; let n = 0
    for (const q of this.W.plots) {
      const i = q.item, own = q.own === 0 ? 1 : q.own === 1 ? 2 : 0; let l = q.lit; if (l !== q.want) { l += (q.want - l) * slow; if (Math.abs(l - q.want) < 0.02) l = q.want; q.lit = l }
      let v = l, u = q.up; if (own && !this.frameR && !this.calmMotion && s.trb[q.p] >= 10 && s.trb[q.p] < 20) { if (tick) { const k = Math.sin(this.time * 7.3 + q.p) + Math.sin(this.time * 17.7 + q.p * 3.1); v = l * (k > 0.9 ? 0.25 : k > 0.4 ? 0.7 : 1); u *= k > 0.9 ? 0.3 : 1 } else { v = i.pl[0]; u = i.pl[1] } }
      if (i.own !== own || Math.abs(i.pl[0] - v) > 0.045 || Math.abs(i.pl[1] - u) > 0.045 || (v === q.want && i.pl[0] !== v)) { i.own = own; i.pl[0] = v; i.pl[1] = u; if (n++ < 4 && this.cam.sees(i.box)) this.touch(q); else if (n > 4) this.stale = true }
    }
  }
  private animate(dt: number): void {
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i], q = this.W.plots[a.p], an = q.item.an
      if (a.t < 0) { a.t += dt; if (a.t < 0) continue; a.t = 0 }
      if (a.t === 0) { const h0 = q.built && q.spec.ty >= 0 && a.kind !== 'build' ? q.built.h : 0; if (q.dirty) { this.mesh(this.W, q); this.paint(q); this.smokeDue = this.lightDue = true; a.from = Math.min(h0, q.built!.h) } else a.from = a.kind === 'build' ? 0 : q.built!.h; a.to = q.built!.h; if (a.to - a.from > 12 && a.ms >= 700 && !this.calmMotion && !this.frameR) a.scaf = this.gfx.mesh(scaffold(q.built!.foot, a.to, Math.max(0, a.from - 7))); this.ignite(a, q) }
      a.t += dt; const u = clamp(a.t / a.ms, 0, 1), rise = a.to - a.from > 1, H = a.to + 6
      if (this.calmMotion) { an[2] = 0.35 * a.k * (1 - u); an[1] = H; an[0] = 9999 }
      else if (rise) { const e = 1 - Math.pow(1 - clamp(u / 0.72, 0, 1), 2.4); an[0] = u > 0.72 ? 9999 : mix(a.from - 1, H, e); an[1] = u < 0.6 ? -99 : mix(0, H, (u - 0.6) / 0.4); an[2] = u < 0.6 ? 0 : a.k * Math.sin(((u - 0.6) / 0.4) * Math.PI) }
      else { an[0] = 9999; const down = a.kind === 'lost' || a.kind === 'fire'; an[1] = down ? mix(H, 0, u) : mix(-2, H, u); an[2] = a.k * Math.min(1, (1 - u) * 4) }
      if (this.cam.sees(q.item.box)) this.touch(q)
      if (u >= 1) { an[0] = 9999; an[1] = -99; an[2] = 0; if (a.scaf) this.gfx.free(a.scaf); this.anims.splice(i, 1) }
    }
  }
  /** Sparks that belong to the first moment of an animation. */
  private ignite(a: Anim, q: Plot): void {
    const B = q.built!, S = this.spark, r = this.r, c = q.own === 1 ? ICE : AMBER, F = B.foot, quiet = this.calmMotion || !this.cam.sees(q.item.box); if (quiet) return
    if (a.scaf) for (let i = 0; i < 26; i++) { const e = (r() * F.length) | 0, p = F[e], o = F[(e + 1) % F.length], t = r(); S.add(mix(p[0], o[0], t), 0.8, mix(p[1], o[1], t), (r() - 0.5) * 9, 2 + r() * 3, (r() - 0.5) * 9, 0.9 + r() * 0.5, 3.4, [0.3, 0.24, 0.17], 0.16, 2, 0.6, 1) }
    const n = a.kind === 'tier' ? 34 : a.kind === 'take' ? 40 : a.kind === 'build' ? 16 : 7; for (let i = 0; i < n; i++) { const g = r() * 6.283, v = 5 + r() * 12; S.add(B.c[0], a.to + 1, B.c[1], Math.cos(g) * v, 9 + r() * 15, Math.sin(g) * v, 0.8 + r() * 0.9, 0.75, c, 2.4 + r() * 2, 26); if (rise(a)) S.life[S.n] += a.ms * 0.0006 }
  }
  private movers(dt: number): void {
    const G = this.gfx, W = this.W, s = this.g.s, L = this.L, cam = this.cam, R = this.rib, S = this.spark, o = [0, 0, 0, 0]; R.reset(); L.dyn.length = 0; let m = 0, head = 0; const far = cam.d
    for (const a of this.anims) if (a.scaf && a.t > 0) L.dyn.push({ buf: a.scaf, m: null, own: 1, lit: 1, clip: a.t / a.ms < 0.75 ? W.plots[a.p].item.an[0] + 7 : mix(a.to + 8, -2, (a.t / a.ms - 0.75) * 4) })
    if (this.ovlMesh) L.dyn.push({ buf: this.ovlMesh.buf, m: null, own: 1, lit: 1, clip: 9999 })
    const glow = (x: number, y: number, z: number, size: number, c: number[], k: number) => { if (head >= 79) return; const q = head++ * 8, u = S.out; u[q] = x; u[q + 1] = y; u[q + 2] = z; u[q + 3] = size; u[q + 4] = c[0] * k; u[q + 5] = c[1] * k; u[q + 6] = c[2] * k; u[q + 7] = 0 }
    if (!this.frameR) for (let side = 0; side < 2; side++) for (let i = 0; i < s.run[side].length; i++) {
      const r = s.run[side][i], n = r.stops.length; if (!n || m >= 16) continue; const b = r.stops[r.i % n], a = r.stops[(r.i - 1 + n) % n], T = this.path(a, b), D = s.map.dist[a * N + b], ms = (D < 1 ? 1 : D) * 10 * (s.charter === 3 ? 2 : 1), u = clamp(1 - (r.next - this.now) / ms, 0, 1), e = mix(u, sstep(0, 1, u), 0.5), d = T.len * e; along(T, d, o)
      const x = o[0] - o[3] * 2.6, z = o[1] + o[2] * 2.6, c = side ? ICE : AMBER, k = clamp(far / 420, 1, 2.6); L.dyn.push({ buf: this.van[side], m: matrix(this.mats[m++], x, 0.1, z, o[2], o[3], k), own: side + 1, lit: 1, clip: 9999 }); glow(x - o[2] * 1.2 * k, 4.5 * k, z - o[3] * 1.2 * k, Math.max(2.4 * k, far * 0.0062), c, 1.5); R.piece(T, Math.max(0, d - 95), d, 0.8, 2.6, 0, side ? 0.8 : 1.15, side ? 2 : 3, 26, 1, 2.6)
    }
    for (const r of W.rails) { const u = (this.time * 0.6 * (26 / Math.max(60, r.T.len)) + r.line * 0.37) % 2, e = u < 1 ? u : 2 - u, d = 24 + (r.T.len - 48) * sstep(0, 1, e), f = u < 1 ? 1 : -1; for (let k = 0; k < 3 && m < 24; k++) { along(r.T, d - f * k * 13.8, o); L.dyn.push({ buf: this.train, m: matrix(this.mats[m++], o[0], 8.9, o[1], o[2] * f, o[3] * f), own: 1, lit: 1, clip: 9999 }); if (!k) glow(o[0] + o[2] * f * 7, 10.4, o[1] + o[3] * f * 7, Math.max(2.2, far * 0.004), WHITE, 1.2) } }
    for (let i = this.rings.length - 1; i >= 0; i--) { const q = this.rings[i]; q.t += dt; const u = q.t / q.ms; if (u >= 1) { this.rings.splice(i, 1); continue } if (u > 0) R.circle(q.x, q.z, q.r * (1 - Math.pow(1 - u, 3)), 0.8, 7 + 16 * u, 2 * (1 - u) * (1 - u), q.c) }
    if (this.sel >= 0) { const l = W.L.lots[this.sel], q = W.plots[this.sel]; R.outline(inset(l.poly, -1.2), 0.7, 1.8, 0.95 + 0.25 * Math.sin(this.time * 3), q.own === 1 ? 2 : q.own === 0 ? 3 : 11, 0, 2) }
    if (!this.calmMotion) this.wonders(dt)
    for (let i = this.flights.length - 1; i >= 0; i--) { const f = this.flights[i]; f.t += dt; const u = f.t / f.ms; if (u >= 1) { this.flights.splice(i, 1); continue } if (u < 0) continue; const a = cam.project(f.p[0], f.p[1], f.p[2], this.tmp), lx = this.ledger.x < 0 ? cam.w * 0.5 : this.ledger.x, ax = a[0], ay = a[1]; for (let j = 0; j < 4; j++) { const v = u - j * 0.035; if (v < 0) break; const e = v * v * (2.2 - 1.2 * v), X = mix(ax, lx, e) + f.c * Math.sin(v * Math.PI) * 46, Y = mix(ay, this.ledger.y, e) - Math.sin(v * Math.PI) * 18, D = cam.d * 0.5, y = cam.ray(X, Y), z = (f.s * 2 * D) / cam.K / cam.h; glow(cam.eye[0] + y[0] * D, cam.eye[1] + y[1] * D, cam.eye[2] + y[2] * D, z * (1.1 - 0.4 * e) * (1 - j * 0.2), j ? AMBER : WHITE, j ? 1.6 / j : 3) } }
    const n = S.step(dt / 1000, head); G.inst(S.out, n, L.sparks, true); this.tills(); this.threads(); G.rib(R.v.subarray(0, R.nv * 11), R.ix.subarray(0, R.ni), R.d.subarray(0, R.nv), this.dynRib, true)
  }
  /** Fireworks over a festival, water on a fire. */
  private wonders(dt: number): void {
    const s = this.g.s, S = this.spark, r = this.r, W = this.W; if (this.frameR) return
    if (s.festival >= 0 && r() < dt / 1700) { const c = W.plots.filter(q => s.map.dis[q.p] === s.festival), q = c[(r() * c.length) | 0]; if (q && q.built) this.firework(q.built.c[0], 62 + r() * 30, q.built.c[1], [[1, 0.6, 0.2], [1, 0.3, 0.12], [0.5, 0.85, 1], [1, 0.9, 0.7]][(r() * 4) | 0], 1) }
    for (const p of this.fires.keys()) { const B = W.plots[p].built!, d = W.L.lots[p].door, n = [d[0] - B.c[0], d[1] - B.c[1]], l = Math.hypot(n[0], n[1]) || 1; if (!this.cam.sees(W.plots[p].item.box)) continue; for (const k of [-9, 9]) for (let i = 0; i < 2; i++) { const x = d[0] + (n[0] / l) * 5 - (n[1] / l) * k, z = d[1] + (n[1] / l) * 5 + (n[0] / l) * k, h = Math.min(30, B.h * 0.6), T = 1.05, g = 24; S.add(x, 2, z, (B.c[0] - x) / T * 1.35 + (r() - 0.5) * 3, h / T + 0.5 * g * T + (r() - 0.5) * 3, (B.c[1] - z) / T * 1.35 + (r() - 0.5) * 3, T, 1.1, [0.55, 0.78, 1], 0.5, g, 0.6, 1) } }
  }
  private firework(x: number, y: number, z: number, c: number[], k: number): void { const S = this.spark, r = this.r; for (let i = 0; i < 54 * k; i++) { const a = r() * 6.283, b = Math.acos(2 * r() - 1), v = 15 + r() * 4; S.add(x, y, z, Math.sin(b) * Math.cos(a) * v, Math.cos(b) * v + 4, Math.sin(b) * Math.sin(a) * v, 1.3 + r() * 0.7, 0.8, c, 3.4, 9) } }
  /** A coin lantern over every till of yours that has something in it. */
  private tills(): void {
    const s = this.g.s, a = this.coins; let n = 0; if (!this.frameR && this.sel === -1 || !this.frameR && !this.ov) for (let p = 0; p < N; p++) {
      if (s.own[p] !== 0 || s.rate[p] <= 0 || this.fires.has(p)) continue; const c = capOf(s, p), f = c > 0 ? clamp(peekTill(s, p, this.now) / c, 0, 1) : 0, min = this.cam.d > 1150 ? 0.97 : this.cam.d > 760 ? 0.6 : 0.12; if (f < min) continue; const q = this.W.plots[p], B = q.built; if (!B || !this.cam.sees(q.item.box)) continue
      const o = n++ * 8, d = B.door; a[o] = d[0]; a[o + 1] = Math.min(B.h + 4, 15); a[o + 2] = d[1]; a[o + 3] = 2.5; a[o + 4] = f; a[o + 5] = (p * 0.37) % 1; a[o + 6] = 0; a[o + 7] = sstep(min, min + 0.08, f) * (this.sel >= 0 && this.sel !== p ? 0.45 : 1)
    } this.gfx.inst(a, n, this.L.coins, true)
  }
  /** The standing loops of the runners, as faint threads of money. */
  private threads(): void {
    const s = this.g.s; let k = this.frameR ? 'f' : ''; if (!this.frameR) for (let i = 0; i < 2; i++) for (const r of s.run[i]) k += r.stops.join('.') + '|'; if (k === this.loopKey) return; this.loopKey = k; const R = this.stat; R.reset()
    if (!this.frameR) for (let i = 0; i < 2; i++) for (const r of s.run[i]) for (let j = 0; j < r.stops.length; j++) { if (r.stops.length < 2) continue; const T = this.path(r.stops[j], r.stops[(j + 1) % r.stops.length]); R.path(T.pts, 0.75, 2.2, i ? 0.26 : 0.34, i ? 2 : 3, 13, 1, j * 0.31, 2.6) }
    if (!this.frameR) for (const r of this.W.rails) R.path(r.T.pts, 9.8, 2.4, 0.42, 14, 9, 3)
    if (s.crowd >= 0 && !this.frameR) for (const e of this.W.L.segs) if (e.edge && s.map.dis[e.edge[0]] === s.crowd) for (const o of [-2.4, 0, 2.4]) R.path(e.pts, 2.4, 1.6, 0.55, 3, 2.2 + o * 0.1, 3, 0, o)
    this.gfx.rib(R.v.subarray(0, R.nv * 11), R.ix.subarray(0, R.ni), R.d.subarray(0, R.nv), this.loopRib)
  }

  // ── what the player is deciding ──
  select(p: number): void { if (p === this.sel) return; this.sel = p; this.mask(); this.dimTo = this.ov?.dim ?? (p >= 0 ? 0.28 : 0) }
  overlay(o: Overlay | null): void { this.ov = o; if (!this.ready) return; this.dimTo = o?.dim ?? (this.sel >= 0 ? 0.28 : 0); this.draft(); this.mask(); this.haunt() }
  private mask(): void {
    if (!this.ready) return; const m = this.scratch.reset(), on = new Set<number>(); if (this.sel >= 0) on.add(this.sel); const o = this.ov; if (o) { for (const k of o.marks || []) if (k.as !== 'cannot') on.add(k.p); for (const d of o.deltas || []) on.add(d[0]); for (const l of o.loops || []) for (const p of l.stops) on.add(p); for (const l of o.rails || []) for (const p of l.stops) on.add(p); if (o.ghost) on.add(o.ghost.p) }
    for (const p of on) { m.t = [1, 1, 1]; m.cap(inset(this.W.L.lots[p].poly, -2.5), 0) } const b = on.size ? this.gfx.mesh(m) : null; this.gfx.paintMask(b); this.gfx.free(b)
  }
  /** Marks, loops, lines and consequences as light on the ground. */
  private draft(): void {
    const o = this.ov, R = this.ovl, W = this.W, G = this.gfx; R.reset(); if (this.ovlMesh) { G.free(this.ovlMesh.buf); this.ovlMesh = null }
    if (o) {
      const CI = { can: 11, cannot: 12, yours: 3, his: 2, take: 13, stop: 15, station: 14, warn: 4 }, F = { can: 0.5, cannot: 0.35, yours: 0.75, his: 0.8, take: 1.15, stop: 0.95, station: 0.95, warn: 1.2 }, sign = new Mesh(1 << 10)
      for (const m of o.marks || []) { const l = W.L.lots[m.p]; R.outline(inset(l.poly, -0.9), 0.6, 1.7, F[m.as], CI[m.as], m.as === 'warn' || m.as === 'take' ? 5 : 0, 2)
        if (m.as === 'can') { const d = l.door, c = l.c, n = [d[0] - c[0], d[1] - c[1]], k = Math.hypot(n[0], n[1]) || 1, x = d[0] - (n[0] / k) * 0.5, z = d[1] - (n[1] / k) * 0.5, f = frameAt([x, z], [-VIEW[1], VIEW[0]], [-VIEW[0], -VIEW[1]], 5, 1), a = f.at(-8, 0), b = f.at(8, 0); sign.own = 0; sign.t = [0.03, 0.03, 0.035]; sign.beam([x, 0, z], [x, 9, z], 0.5, M.PLAIN); sign.box(f.rect(-8.6, 8.6, -0.5, -0.1), 9, 15, M.PLAIN); sign.own = 1; sign.lit = 1; sign.quad([a[0], 9.4, a[1]], [b[0], 9.4, b[1]], [b[0], 14.6, b[1]], [a[0], 14.6, a[1]], M.SIGN, 1, 11 / 16, 0, 10 / 16) } }
      if (sign.ix.length) this.ovlMesh = { buf: G.mesh(sign), box: [], own: 1, plot: false, pl: new Float32Array(4), an: new Float32Array(4) }
      for (const l of o.loops || []) { const n = l.stops.length, ci = l.bad ? 10 : 5 + (l.runner % 5); for (let i = 0; i < (l.closed ? n : n - 1); i++) { const a = l.stops[i], b = l.stops[(i + 1) % n]; if (a === b) continue; R.path(this.path(a, b).pts, 1, 2.8, l.active === false ? 0.4 : 1, ci, 15, 3, 0, (l.runner % 3) * 1.6 - 1.6) } for (const p of l.stops) R.outline(inset(W.L.lots[p].poly, -0.4), 0.7, 1.6, l.active === false ? 0.3 : 0.7, ci, 0, 2) }
      for (const l of o.rails || []) for (let i = 1; i < l.stops.length; i++) R.path(track(findPath(W.L, l.stops[i - 1], l.stops[i])).pts, 9.6, 3.2, l.active === false ? 0.4 : 1.1, 14, 22, 3)
      const D = (o.deltas || []).slice().sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), src = o.ghost ? o.ghost.p : this.sel >= 0 ? this.sel : D.length ? D[0][0] : -1, top = D.length ? Math.abs(D[0][1]) : 1
      D.slice(0, 18).forEach((d, i) => { const up = d[1] > 0, f = 0.35 + 0.65 * Math.sqrt(Math.abs(d[1]) / top), ci = up ? 3 : 4; if (d[0] !== src) R.path(up ? this.path(src, d[0]).pts : this.path(d[0], src).pts, 1.1, 2.4 + 1.2 * f, f, ci, 24, 1, i * 0.173, (i % 3) * 1.3 - 1.3); R.outline(inset(W.L.lots[d[0]].poly, 0.6), 0.65, 1.8, 0.5 + 0.7 * f, ci, 0, 2) })
    }
    G.rib(R.v.subarray(0, R.nv * 11), R.ix.subarray(0, R.ni), R.d.subarray(0, R.nv), this.ovlRib)
  }
  private haunt(): void {
    const h = this.ov?.ghost, k = h ? h.p + '/' + h.type : ''; if (k === this.ghostKey) return; this.ghostKey = k; if (this.L.ghost) { this.gfx.free(this.L.ghost.buf); this.L.ghost = null } this.litAt = -9; if (!h) return
    const q = this.W.plots[h.p], m = this.scratch.reset(), same = q.spec.ty === h.type, B = buildPlot(m, this.W.L.lots[h.p], { ty: h.type, stage: same ? Math.min(7, q.spec.stage + 1) : q.own === 0 ? q.spec.stage : 0, up: -1, landmark: false, special: 0 }); this.L.ghost = { buf: this.gfx.mesh(m, null, B.i0), off: 0, col: [1, 0.66, 0.3], g: 1.7 }
  }

  // ── moments ──
  burst(kind: Burst, p: number, amount = 0): void {
    if (!this.ready || p < 0 && kind !== 'era' && kind !== 'defeat' && kind !== 'unlock') return
    const W = this.W, q = W.plots[Math.max(0, p)], B = q.built!, c = B.c, S = this.spark, r = this.r, calm = this.calmMotion, add = (ms: number, k: number, delay = 0, who = q.p) => { this.anims = this.anims.filter(a => a.p !== who || (a.scaf !== null)); this.anims.push({ p: who, kind, t: -delay, ms, from: 0, to: 0, k, scaf: null, own: q.own }) }, ring = (ci: number, R: number, ms: number) => { if (!calm) this.rings.push({ x: c[0], z: c[1], r: R, t: 0, ms, c: ci }) }
    const rain = (n: number, col: number[], v: number, y: number, k = 3) => { if (!calm) for (let i = 0; i < n; i++) { const a = r() * 6.283, u = v * (0.4 + r() * 0.6); S.add(c[0], y, c[1], Math.cos(a) * u, u * 1.1 + 6, Math.sin(a) * u, 0.9 + r() * 0.8, 0.8, col, k) } }
    if (kind === 'collect') { const n = calm ? 3 : Math.round(clamp(6 + amount * 14, 6, 20)); for (let i = 0; i < n; i++) this.flights.push({ p: [B.door[0] + (r() - 0.5) * 7, Math.min(B.h + 4, 15) + (r() - 0.5) * 3, B.door[1] + (r() - 0.5) * 7], t: -i * 24, ms: 520 + r() * 160, c: (r() - 0.5) * 2, s: 3.4 + r() * 1.8 }); if (!calm) for (let i = 0; i < 10; i++) { const a = r() * 6.283; S.add(B.door[0], 12, B.door[1], Math.cos(a) * 9, 10 + r() * 10, Math.sin(a) * 9, 0.6 + r() * 0.4, 0.7, AMBER, 3) } }
    else if (kind === 'build' || kind === 'renovate') { add(950, 1.2); ring(3, 62, 900) }
    else if (kind === 'upgrade') add(380, 0.75)
    else if (kind === 'tier') { add(1250, 1.6); ring(3, 80, 1100) }
    else if (kind === 'take') { add(1050, 2); ring(q.own === 1 ? 2 : 3, 110, 1200); rain(40, q.own === 1 ? ICE : AMBER, 18, 10) }
    else if (kind === 'lost') { add(1100, 1.3); ring(4, 90, 1100) }
    else if (kind === 'fire') { this.fires.set(p, this.time + 22); this.litAt = -9; this.lightDue = this.smokeDue = true; q.want = 0.02; q.up = 0; add(900, 1.2); rain(50, [1, 0.42, 0.1], 20, B.h * 0.7, 4) }
    else if (kind === 'calm') { this.fires.delete(p); this.litAt = -9; this.smokeDue = this.lightDue = true; add(800, 0.8); ring(15, 60, 900); if (!calm) for (let i = 0; i < 22; i++) { const a = r() * 6.283; S.add(c[0] + Math.cos(a) * 16, 3, c[1] + Math.sin(a) * 16, -Math.cos(a) * 3, 7 + r() * 6, -Math.sin(a) * 3, 1.1, 2.6, [0.7, 0.85, 1], 0.22, 4, 0.6, 1) } }
    else if (kind === 'lamp' || kind === 'square') { ring(3, kind === 'lamp' ? 150 : 210, 2000); rain(kind === 'lamp' ? 30 : 60, WHITE, 13, 16); add(900, 1); if (kind === 'square' && !calm) for (let i = 0; i < 4; i++) this.firework(c[0] + (r() - 0.5) * 50, 50 + r() * 30, c[1] + (r() - 0.5) * 50, i & 1 ? AMBER : WHITE, 0.8) }
    else if (kind === 'tunnel') { ring(15, 130, 1600); rain(40, WHITE, 14, 6) }
    else if (kind === 'unlock') { ring(11, 90, 1200); rain(18, WHITE, 11, B.h) }
    else if (kind === 'era' || kind === 'defeat') { const o = p >= 0 ? c : [0, 0]; for (const x of W.plots) { if (x.own < 0 || (kind === 'defeat' && x.own !== 1)) continue; const d = Math.hypot(x.built!.c[0] - o[0], x.built!.c[1] - o[1]); this.anims = this.anims.filter(a => a.p !== x.p); this.anims.push({ p: x.p, kind: kind === 'defeat' ? 'lost' : 'era', t: -d * 2.6 - 1, ms: 900, from: 0, to: 0, k: 1.3, scaf: null, own: x.own }) } if (!calm) { this.rings.push({ x: o[0], z: o[1], r: 900, t: 0, ms: 3000, c: kind === 'era' ? 3 : 2 }); if (kind === 'era') for (let i = 0; i < 5; i++) this.firework(o[0] + (r() - 0.5) * 180, 70 + r() * 40, o[1] + (r() - 0.5) * 180, [AMBER, WHITE, RED][i % 3], 0.9) } }
  }
  replay(f: Frame | null): void { if (!this.ready) { this.frameR = f; return } if (f === this.frameR) return; const was = this.frameR; this.frameR = f; if (!f || !was) { this.loopKey = ''; this.hot = '?'; this.anims.length = 0 } this.differ(false); this.litAt = f ? this.time + 1e6 : -9 }

  // ── the camera ──
  resize(): void {
    const c = this.canvas, w = c.clientWidth || innerWidth || this.cam.w || 390, h = c.clientHeight || innerHeight || this.cam.h || 844; if (!this.gfx?.pr.comp) return
    this.cam.size(w, h); this.stale = true
    for (;;) {
      const k = Math.min(devicePixelRatio || 1, 2) * [0.55, 0.72, 0.86, 1][this.lvl], W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)); if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
      if (this.gfx.targets(W, H, this.lvl > (this.small ? 2 : 0) ? 4 : 2) || this.lvl === 0 || this.gfx.gl.isContextLost()) return
      this.lvl--; this.top = this.lvl
    }
  }
  pan(dx: number, dy: number): void { this.cam.pan(dx, dy) }
  zoomAt(x: number, y: number, f: number): void { this.cam.zoomAt(x, y, f) }
  flyTo(p: number, o: { zoom?: number; ms?: number; pad?: Pad } = {}): void { const W = this.W; if (!W || p < 0) return; const c = W.L.lots[p].c, h = Math.min(70, W.plots[p].built?.h ?? 10), d = o.zoom ? this.cam.base / o.zoom : Math.min(this.cam.d, this.cam.base * 1.1); this.cam.flyTo(c[0] + VIEW[0] * h * 0.45, c[1] + VIEW[1] * h * 0.45, d, this.calmMotion && (o.ms ?? 600) > 0 ? 1 : o.ms ?? 600, o.pad ?? NOPAD) }
  flyOver(o: { ms?: number } = {}): void { if (!this.W) return; const b = this.W.L.bounds; this.cam.flyTo((b[0] + b[1]) / 2, (b[2] + b[3]) / 2 + 20, this.cam.maxD, this.calmMotion ? 0 : o.ms ?? 1200, NOPAD) }
  pick(x: number, y: number): number {
    if (!this.ready || this.raising) return -1; const o = [0, 0, 0], W = this.W, cam = this.cam; let best = -1, bd = 24
    for (let i = 0; i < this.L.coins.n; i++) { const a = this.coins, k = i * 8; if (a[k + 4] < 0.3) continue; cam.project(a[k], a[k + 1], a[k + 2], o); const d = Math.hypot(o[0] - x, o[1] - y); if (d < bd) { bd = d; best = this.near(a[k], a[k + 2]) } } if (best >= 0) return best
    const r = cam.ray(x, y), e = cam.eye; let bt = 1e9
    for (const l of W.L.lots) { const P = l.poly, h = W.plots[l.p].pick; let a = 0, b = -e[1] / r[1]; for (let i = 0; i < P.length && a < b; i++) { const p = P[i], n = outN(p, P[(i + 1) % P.length]), c = n[0] * (p[0] - e[0]) + n[1] * (p[1] - e[2]), v = n[0] * r[0] + n[1] * r[2]; if (Math.abs(v) < 1e-9) { if (c < 0) b = -1 } else if (v > 0) b = Math.min(b, c / v); else a = Math.max(a, c / v) } a = Math.max(a, (h - e[1]) / r[1]); if (a <= b && a < bt) { bt = a; best = l.p } }
    if (best < 0) { const g = cam.ground(x, y); let m = 44; for (const l of W.L.lots) { const d = Math.hypot(l.c[0] - g[0], l.c[1] - g[1]); if (d < m) { m = d; best = l.p } } } return best
  }
  private near(x: number, z: number): number { let b = -1, m = 1e9; for (const q of this.W.plots) { if (!q.built || q.own !== 0) continue; const d = Math.abs(q.built.door[0] - x) + Math.abs(q.built.door[1] - z); if (d < m) { m = d; b = q.p } } return b }
  private tmp = [0, 0, 0]
  anchor(p: number, out: Anchor = { x: 0, y: 0, on: false, k: 1 }): Anchor { const q = this.W?.plots[p], B = q?.built; if (!B || p < 0) { out.on = false; return out } const o = this.cam.project(B.c[0], B.h + 3, B.c[1], this.tmp); out.x = o[0]; out.y = o[1]; out.k = this.cam.base / Math.max(1, o[2]); out.on = o[2] > 0 && o[0] > 0 && o[0] < this.cam.w && o[1] > 0 && o[1] < this.cam.h; return out }
  photo(p: number, canvas: HTMLCanvasElement, as?: { type: number; level: number }): void {
    if (!this.ready || p < 0) return; const W = this.W, q = W.plots[p], cam = new Camera(); let B = q.built!, items = W.items, tmp: Buf | null = null
    if (as) { const m = new Mesh(1 << 12); B = buildPlot(m, W.L.lots[p], { ty: as.type, stage: stageOf((as.level / 10) | 0), up: -1, landmark: false, special: 0 }); tmp = this.gfx.mesh(m); const it: Item = { buf: tmp, box: St.chunk(m).box, own: 1, plot: true, pl: new Float32Array([0.8, 0, 1, 1]), an: new Float32Array([9999, -99, 0, 0]) }; items = W.items.map(i => (i === q.item ? it : i)) }
    cam.w = canvas.width; cam.h = canvas.height; cam.fov = 0.36; cam.tilt = 0.5; items = items.filter(i => { if (!i.plot || i.buf === tmp || i === q.item) return true; const b = i.box, x = (b[0] + b[1]) / 2 - B.c[0], z = (b[2] + b[3]) / 2 - B.c[1]; return x * VIEW[0] + z * VIEW[1] > -8 || Math.hypot(x, z) > 190 }); const R = Math.sqrt(Math.abs(area(B.foot))) * 0.56, asp = cam.w / cam.h; cam.d = Math.max((R * 1.5 + 5) / Math.min(1, asp), B.h * 0.74 + 11) / Math.tan(0.18) * 0.92; cam.x = B.c[0] + VIEW[0] * B.h * 0.8; cam.z = B.c[1] + VIEW[1] * B.h * 0.8; cam.update(); this.gfx.photo(items, cam, canvas); this.gfx.free(tmp)
  }
  quality(): number { return this.q }
  setQuality(q: number): void { this.q = q; const l = Math.min(this.top, q >= 0.93 ? 3 : q >= 0.75 ? 2 : q >= 0.55 ? 1 : 0); if (l !== this.lvl) { this.lvl = l; if (this.ready) this.resize() } }
  stats(): Record<string, number> { return { draws: this.gfx.draws, triangles: Math.round(this.gfx.tris), ms: +this.lastMs.toFixed(2), rebuilt: this.rebuilt, todo: this.W ? this.W.plots.reduce((a, q) => a + (q.dirty ? 1 : 0), 0) : 0, d: Math.round(this.cam.d), level: this.lvl, w: this.gfx.W, h: this.gfx.H, sparks: this.spark.live, ...this.timings } }
}
const rise = (a: Anim): boolean => a.to - a.from > 1
export { DISTRICTS, inside, cen, PLOT }
