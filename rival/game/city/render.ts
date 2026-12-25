// The WebGL2 side: programs, targets, the cached picture of the city and the cheap passes that move on top of it.
import * as S from './shaders.ts'
import { Mesh } from './geom.ts'
import { SIGNS, type Spec } from './buildings.ts'
import type { Camera } from './camera.ts'
export type { Spec }

export interface Buf { va: WebGLVertexArrayObject; vb: WebGLBuffer; ib: WebGLBuffer | null; n: number; db?: WebGLBuffer; cap?: number }
export interface Tex { t: WebGLTexture | null; f: WebGLFramebuffer; w: number; h: number; r?: WebGLRenderbuffer; c?: WebGLRenderbuffer }
export interface Item { buf: Buf; box: number[]; own: number; pl: Float32Array; an: Float32Array; plot: boolean } // one cullable piece of the city
interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
export interface Layers { traffic: Buf; water: Buf; lamps: Buf; smoke: Buf; mon: Buf[]; sparks: Buf; coins: Buf; dyn: { buf: Buf; m: Float32Array | null; own: number; lit: number; clip: number }[]; ghost: { buf: Buf; off: number; col: number[]; g: number } | null; dim: number; night: number; frost: number }

export const PALETTE = new Float32Array([
  0.3, 0.3, 0.34, 1, 0.47, 0.1, 0.36, 0.7, 1, 1, 0.66, 0.24, /* 4 loss */ 1, 0.13, 0.05,
  /* 5-9 runners */ 1, 0.62, 0.2, 0.42, 0.92, 0.72, 1, 0.42, 0.34, 0.78, 0.84, 0.36, 1, 0.82, 0.62,
  /* 10 wasted */ 1, 0.4, 0.02, /* 11 can */ 1, 0.8, 0.52, /* 12 cannot */ 0.32, 0.4, 0.55, /* 13 take */ 1, 0.24, 0.09, /* 14 station */ 0.36, 0.95, 0.72, /* 15 white */ 1, 0.94, 0.82])

export class Gfx {
  gl: WebGL2RenderingContext; W = 0; H = 0; T: Record<string, Tex> = {}; pr: Record<string, Prog> = {}; cur!: Prog; tLight: Tex | null = null; tMask: Tex | null = null; tSign: WebGLTexture | null = null; empty!: WebGLVertexArrayObject; /** A small machine: maps and lettering at half size. */ small = false; private signsDue = 0
  msaa = 4; hdr = true; draws = 0; tris = 0; float = 0; cam!: Camera; pending: (() => void)[] = []
  constructor(gl: WebGL2RenderingContext) { this.gl = gl }
  /** Compile everything; the driver may do it in parallel, so ask first and look later. */
  async compile(tick: (f: number) => void): Promise<void> {
    const gl = this.gl, L: [string, string, string][] = [
      ['city', S.VS_CITY, S.FS_CITY], ['fast', S.VS_CITY, S.FS_CITY.replace('//DEFS', '#define FAST')], ['dyn', S.VS_CITY, S.FS_CITY.replace('//DEFS', '#define FAST\n#define DYN')], ['water', S.VS_CITY, S.FS_WATER], ['traf', S.VS_RIB, S.FS_TRAF], ['mon', S.VS_RIB, S.FS_MON], ['lamp', S.VS_SPR, S.FS_LAMP], ['smoke', S.VS_SPR, S.FS_SMOKE], ['spark', S.VS_SPR, S.FS_SPARK], ['coin', S.VS_COIN, S.FS_COIN], ['ghost', S.VS_CITY, S.FS_GHOST], ['copy', S.QUADVS, S.FS_COPY], ['down', S.QUADVS, S.FS_DOWN], ['up', S.QUADVS, S.FS_UP], ['comp', S.QUADVS, S.FS_COMP], ['stamp', S.VS_STAMP, S.FS_STAMP], ['mask', S.VS_MASK, S.FS_MASK]]
    this.float = gl.getExtension('EXT_color_buffer_float') ? 2 : gl.getExtension('EXT_color_buffer_half_float') ? 1 : 0; this.hdr = this.float > 0; gl.getExtension('OES_texture_float_linear')
    const par = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null
    const P = L.map(([n, v, f]) => { const p = gl.createProgram()!, sh = [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].map(([t, s]) => { const h = gl.createShader(t as number)!; gl.shaderSource(h, s as string); gl.compileShader(h); gl.attachShader(p, h); return h }); gl.linkProgram(p); return { n, p, sh } })
    for (let i = 0; i < P.length; i++) {
      const { n, p, sh } = P[i]
      if (par) for (let k = 0; k < 600 && !gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR) && !gl.isContextLost(); k++) await new Promise(r => setTimeout(r, 6))
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (gl.isContextLost()) throw new Error('the picture was interrupted'); throw new Error('shader ' + n + ': ' + (sh.map(h => gl.getShaderInfoLog(h)).join(' ') || gl.getProgramInfoLog(p))) }
      const u: Prog['u'] = {}; for (let k = 0, m = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k < m; k++) { const a = gl.getActiveUniform(p, k)!; u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name) } this.pr[n] = { p, u }
      for (const h of sh) gl.deleteShader(h)
      tick((i + 1) / P.length); if (!par && i % 3 === 2) await new Promise(r => setTimeout(r, 0))
    }
    this.empty = gl.createVertexArray()!; this.T = {}; this.W = this.H = 0; const m = this.small ? 1024 : 2048; this.tLight = this.tex(m, m, gl.RGBA8, this.small ? 11 : 12); this.tMask = this.tex(m / 2, m / 2, gl.RGBA8); this.signs()
  }
  use(n: string): void { this.cur = this.pr[n]; this.gl.useProgram(this.cur.p) }
  f1(n: string, v: number): void { this.gl.uniform1f(this.cur.u[n] ?? null, v) }
  f2(n: string, a: number, b: number): void { this.gl.uniform2f(this.cur.u[n] ?? null, a, b) }
  f3(n: string, v: number[]): void { this.gl.uniform3f(this.cur.u[n] ?? null, v[0], v[1], v[2]) }
  mt(n: string, m: Float32Array): void { this.gl.uniformMatrix4fv(this.cur.u[n] ?? null, false, m) }
  tx(n: string, t: WebGLTexture | null, i: number): void { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(this.cur.u[n] ?? null, i) }
  mesh(m: Mesh, o?: Buf | null, from = 0): Buf {
    const gl = this.gl, b: Buf = o || { va: gl.createVertexArray()!, vb: gl.createBuffer()!, ib: gl.createBuffer()!, n: 0 }; gl.bindVertexArray(b.va); gl.bindBuffer(gl.ARRAY_BUFFER, b.vb); gl.bufferData(gl.ARRAY_BUFFER, m.u.subarray(0, m.n * 32), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib)
    const ix = m.n < 65536 ? new Uint16Array(m.ix.length - from) : new Uint32Array(m.ix.length - from); for (let i = from; i < m.ix.length; i++) ix[i - from] = m.ix[i]; gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); b.cap = m.n < 65536 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT
    if (!o) { for (let i = 0; i < 5; i++) gl.enableVertexAttribArray(i); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 32, 12); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 16); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 32, 24); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 32, 28) }
    gl.bindVertexArray(null); b.n = ix.length; return b
  }
  /** Ribbons: 11 floats a vertex and a separate strength stream. */
  rib(v: Float32Array, ix: Uint32Array, d: Float32Array, o?: Buf | null, dyn = false): Buf {
    const gl = this.gl, b: Buf = o || { va: gl.createVertexArray()!, vb: gl.createBuffer()!, ib: gl.createBuffer()!, db: gl.createBuffer()!, n: 0 }, u = dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW; gl.bindVertexArray(b.va); gl.bindBuffer(gl.ARRAY_BUFFER, b.vb); gl.bufferData(gl.ARRAY_BUFFER, v, u)
    if (!o) [[3, 0], [4, 12], [4, 28]].forEach((a, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, a[0], gl.FLOAT, false, 44, a[1]) })
    gl.bindBuffer(gl.ARRAY_BUFFER, b.db!); gl.bufferData(gl.ARRAY_BUFFER, d, u); if (!o) { gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 4, 0) }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, u); b.cap = gl.UNSIGNED_INT; gl.bindVertexArray(null); b.n = ix.length; return b
  }
  strength(b: Buf, d: Float32Array): void { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, b.db!); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW) }
  /** Instanced quads, 8 floats each. */
  inst(d: Float32Array, n: number, o?: Buf | null, dyn = false): Buf {
    const gl = this.gl, b: Buf = o || { va: gl.createVertexArray()!, vb: gl.createBuffer()!, ib: null, n: 0 }; gl.bindVertexArray(b.va); gl.bindBuffer(gl.ARRAY_BUFFER, b.vb)
    if (dyn && b.cap === d.length) { if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * 8) } else { gl.bufferData(gl.ARRAY_BUFFER, d, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); b.cap = d.length }
    if (!o) for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1) } gl.bindVertexArray(null); b.n = n; return b
  }
  free(b: Buf | null | undefined): void { if (!b) return; const gl = this.gl; gl.deleteVertexArray(b.va); gl.deleteBuffer(b.vb); if (b.ib) gl.deleteBuffer(b.ib); if (b.db) gl.deleteBuffer(b.db) }
  el(b: Buf): void { if (!b.n) return; const gl = this.gl; gl.bindVertexArray(b.va); gl.drawElements(gl.TRIANGLES, b.n, b.cap!, 0); this.draws++; this.tris += b.n / 3 }
  quads(b: Buf): void { if (!b.n) return; const gl = this.gl; gl.bindVertexArray(b.va); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n); this.draws++; this.tris += b.n * 2 }
  tex(w: number, h: number, fmt?: number, mips = 1): Tex {
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, mips, fmt ?? (this.hdr ? gl.RGBA16F : gl.RGBA8), w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); for (const [a, b] of [[gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b)
    const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }
  }
  depth(o: Tex, s = 0): void { const gl = this.gl, r = gl.createRenderbuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.bindRenderbuffer(gl.RENDERBUFFER, r); if (s) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, s, gl.DEPTH_COMPONENT24, o.w, o.h); else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, o.w, o.h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); o.r = r }
  kill(o: Tex | null): void { if (!o) return; const gl = this.gl; if (o.t) gl.deleteTexture(o.t); if (o.r) gl.deleteRenderbuffer(o.r); if (o.c) gl.deleteRenderbuffer(o.c); gl.deleteFramebuffer(o.f) }
  /** The pictures everything is painted into. False when the machine had no room for them: ask for less. */
  targets(W: number, H: number, msaa: number): boolean {
    const gl = this.gl; if (W === this.W && H === this.H && msaa === this.msaa && this.T.A) return true
    for (let i = 0; i < 9 && gl.getError(); i++) { /* old news */ }
    for (const k in this.T) this.kill(this.T[k]); this.T = {}; this.W = W; this.H = H; this.msaa = msaa
    const T = this.T; T.refl = this.tex(Math.max(2, W >> 1), Math.max(2, H >> 1)); this.depth(T.refl); T.A = this.tex(W, H); this.depth(T.A); T.B = this.tex(W, H); this.depth(T.B)
    if (msaa > 1) {
      for (const n of [msaa, 2]) { const f = gl.createFramebuffer()!, c = gl.createRenderbuffer()!, o: Tex = { t: null, f, c, w: W, h: H }; gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, this.hdr ? gl.RGBA16F : gl.RGBA8, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); this.depth(o, n); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) { T.ms = o; break } this.kill(o) }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.A.f); if (this.hdr && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { this.hdr = false; this.W = 0; return this.targets(W, H, msaa) }
    for (let i = 0, a = W >> 1, b = H >> 1; i < 6; i++) { T['d' + i] = this.tex(Math.max(a, 2), Math.max(b, 2)); a >>= 1; b >>= 1 }
    for (let i = 0; i < 9; i++) { const e = gl.getError(); if (!e) break; if (e === gl.OUT_OF_MEMORY) { this.W = 0; return false } }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.B.f); const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; if (!ok) this.W = 0; return ok
  }
  /** The lettering needs a drawing surface of its own. A phone short of memory may refuse one: blank boards, and ask again later. */
  letters(now: number): boolean { if (!this.signsDue || now < this.signsDue) return false; this.signs(); return !this.signsDue }
  signs(): void {
    const gl = this.gl, c = document.createElement('canvas'); let x: CanvasRenderingContext2D | null = null, k = this.small ? 0.5 : 1; if (this.tSign) gl.deleteTexture(this.tSign)
    for (; k >= 0.25 && !x; k /= 2) { c.width = 1024 * k; c.height = 2048 * k; x = c.getContext('2d') } this.signsDue = x ? 0 : performance.now() + 2500
    if (!x) { const t = this.tSign = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); c.width = c.height = 1; return }
    const X = x; x.scale(c.width / 1024, c.width / 1024); x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 2048); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'
    SIGNS.forEach((t, i) => { const x = X; x.font = '700 112px "Copperplate","Futura","Avenir Next Condensed","Bodoni 72","Noto Serif Display",Georgia,serif'; const w = x.measureText(t).width; x.save(); x.translate(512, 2048 - (i + 0.5) * 128 + 4); x.scale(Math.min(3.2, 950 / w), 1); x.fillText(t, 0, 0); x.restore() })
    const t = this.tSign = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); c.width = c.height = 1
  }
  /** Street light as a map of the ground: every lamp and every shop front leaves a stain. */
  paintLight(b: Buf): void { const gl = this.gl, L = this.tLight!; gl.bindFramebuffer(gl.FRAMEBUFFER, L.f); gl.viewport(0, 0, L.w, L.h); gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.use('stamp'); this.quads(b); gl.disable(gl.BLEND); gl.bindTexture(gl.TEXTURE_2D, L.t); gl.generateMipmap(gl.TEXTURE_2D) }
  paintMask(b: Buf | null): void { const gl = this.gl, L = this.tMask!; gl.bindFramebuffer(gl.FRAMEBUFFER, L.f); gl.viewport(0, 0, L.w, L.h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); if (b) { this.use('mask'); this.el(b) } }
  private pieces(items: Item[], prog: string, flip: number, w: number, h: number, photo = 0, sees?: (b: number[]) => boolean): void {
    const c = this.cam, gl = this.gl; this.use(prog); this.mt('VP', c.VP); this.f1('uFlip', flip); this.f3('uEye', c.eye); this.f2('uRes', w, h); this.f1('uTick', 0); this.f1('uPhoto', photo); this.f1('uUseM', 0); this.tx('uL', this.tLight!.t, 0); this.tx('uS', this.tSign, 2); this.tx('uR', flip || photo ? this.tMask!.t : this.T.refl.t, 1)
    const uo = this.cur.u.uOwn ?? null, up = this.cur.u.uPl ?? null, ua = this.cur.u.uAnim ?? null; let first = true
    for (const it of items) { if (!it.buf.n || (sees && !sees(it.box))) continue; if (it.plot || first) { gl.uniform1i(uo, it.own); gl.uniform4fv(up, it.pl); gl.uniform4fv(ua, it.an); first = !it.plot ? false : true } this.el(it.buf) }
  }
  /** Draw the whole city into the cache, or only a rectangle of it (device pixels, bottom-left origin). */
  still(items: Item[], lamps: Buf, moving: boolean, q: number, rect: number[] | null): void {
    const gl = this.gl, T = this.T, c = this.cam, W = this.W, H = this.H, sees = (b: number[]) => c.sees(b), prog = moving ? 'fast' : 'city'
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND)
    if (!rect && (!moving || q > 0)) { const d = moving && q < 3 ? 2 : 1, w = Math.max(2, (T.refl.w / d) | 0), h = Math.max(2, (T.refl.h / d) | 0); void w; void h; gl.bindFramebuffer(gl.FRAMEBUFFER, T.refl.f); gl.viewport(0, 0, T.refl.w, T.refl.h); gl.clearColor(0.016, 0.024, 0.044, 3.4); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.pieces(items, 'fast', 1, T.refl.w, T.refl.h, 0, sees) }
    const ms = T.ms && !(moving && q < 3), O = ms ? T.ms : T.A
    gl.bindFramebuffer(gl.FRAMEBUFFER, O.f); gl.viewport(0, 0, W, H)
    if (rect) { gl.enable(gl.SCISSOR_TEST); gl.scissor(rect[0], rect[1], rect[2], rect[3]) }
    gl.clearColor(0.03, 0.045, 0.08, 9); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    this.pieces(items, prog, 0, W, H, 0, rect ? b => sees(b) && this.over(b, rect) : sees)
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); gl.depthMask(false); this.use('lamp'); this.mt('VP', c.VP); this.f2('uRes', W, H); this.f3('uEye', c.eye); this.f1('uK', c.K); this.f1('uFoc', c.d); this.f1('uSm', 0); this.quads(lamps); gl.depthMask(true); gl.disable(gl.BLEND)
    if (ms) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.A.f); const r = rect || [0, 0, W, H]; gl.blitFramebuffer(r[0], r[1], r[0] + r[2], r[1] + r[3], r[0], r[1], r[0] + r[2], r[1] + r[3], gl.COLOR_BUFFER_BIT, gl.NEAREST) }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST)
  }
  /** Screen rectangle of a box in device pixels, or null when it is out of view. */
  rect(b: number[], pad = 6): number[] | null {
    const c = this.cam, o = [0, 0, 0], k = this.H / c.h; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
    for (let i = 0; i < 8; i++) { c.project(i & 1 ? b[0] : b[1], i & 2 ? 0 : b[4], i & 4 ? b[2] : b[3], o); if (o[2] <= 0) return [0, 0, this.W, this.H]; x0 = Math.min(x0, o[0]); x1 = Math.max(x1, o[0]); y0 = Math.min(y0, o[1]); y1 = Math.max(y1, o[1]) }
    const X0 = Math.max(0, Math.floor(x0 * k) - pad), X1 = Math.min(this.W, Math.ceil(x1 * k) + pad), Y0 = Math.max(0, Math.floor(this.H - y1 * k) - pad), Y1 = Math.min(this.H, Math.ceil(this.H - y0 * k) + pad); return X1 > X0 && Y1 > Y0 ? [X0, Y0, X1 - X0, Y1 - Y0] : null
  }
  private over(b: number[], r: number[]): boolean { const q = this.rect(b, 0); return !!q && q[0] < r[0] + r[2] && q[0] + q[2] > r[0] && q[1] < r[1] + r[3] && q[1] + q[3] > r[1] }
  private ribbons(name: string, b: Buf, t: number): void { const c = this.cam; if (!b.n) return; this.use(name); this.mt('VP', c.VP); this.f3('uEye', c.eye); this.f2('uRes', this.W, this.H); this.f1('uT', t); this.tx('uD', this.T.A.t, 0); if (this.cur.u.uL) this.tx('uL', this.tLight!.t, 1); if (this.cur.u.uPal) this.gl.uniform3fv(this.cur.u.uPal, PALETTE); this.el(b) }
  private sprites(name: string, b: Buf, t: number, sm: number): void { const c = this.cam; if (!b.n) return; this.use(name); this.mt('VP', c.VP); this.f2('uRes', this.W, this.H); this.f3('uEye', c.eye); this.f1('uK', c.K); this.f1('uSm', sm); this.f1('uT', t); this.f1('uFoc', c.d); this.f1('uMin', 0); this.tx('uD', this.T.A.t, 0); this.quads(b) }
  /** Everything that moves, over the cached picture, and the lens. */
  frame(L: Layers, t: number): void {
    const gl = this.gl, T = this.T, c = this.cam, W = this.W, H = this.H, full = () => { gl.drawArrays(gl.TRIANGLES, 0, 3); this.draws++ }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.viewport(0, 0, W, H); gl.bindFramebuffer(gl.FRAMEBUFFER, T.B.f); gl.bindVertexArray(this.empty); this.use('copy'); this.tx('uD', T.A.t, 0); this.tx('uMask', this.tMask!.t, 1); this.f1('uDim', L.dim); this.mt('uIV', c.IV); this.f3('uEye', c.eye); full()
    this.use('water'); this.mt('VP', c.VP); this.f1('uFlip', 0); this.f1('uUseM', 0); this.f3('uEye', c.eye); this.f2('uRes', W, H); this.f1('uT', t); this.tx('uL', this.tLight!.t, 1); this.tx('uR', T.refl.t, 2); this.tx('uD', T.A.t, 0); this.el(L.water)
    if (L.dyn.length) {
      gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); this.use('dyn'); this.mt('VP', c.VP); this.f1('uFlip', 0); this.f3('uEye', c.eye); this.f2('uRes', W, H); this.f1('uTick', 0); this.f1('uPhoto', 0); this.tx('uL', this.tLight!.t, 0); this.tx('uR', T.refl.t, 1); this.tx('uS', this.tSign, 2); this.tx('uD', T.A.t, 3)
      for (const d of L.dyn) { this.f1('uUseM', d.m ? 1 : 0); if (d.m) this.mt('uM', d.m); gl.uniform1i(this.cur.u.uOwn ?? null, d.own); gl.uniform4f(this.cur.u.uPl ?? null, d.lit, d.lit, 1, 1); gl.uniform4f(this.cur.u.uAnim ?? null, d.clip, -99, 0, 0); this.el(d.buf) } gl.disable(gl.DEPTH_TEST)
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.ribbons('traf', L.traffic, t)
    if (L.ghost) { const g = L.ghost; gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); gl.colorMask(false, false, false, false); for (const pass of [0, 1]) { if (pass) { gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL) } this.use('ghost'); this.mt('VP', c.VP); this.f1('uFlip', 0); this.f1('uUseM', 0); this.f3('uEye', c.eye); this.f2('uRes', W, H); this.f1('uT', t); this.f1('uG', g.g); this.f3('uC', g.col); this.tx('uD', T.A.t, 0); this.el(g.buf) } gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST) }
    for (const m of L.mon) this.ribbons('mon', m, t)
    this.sprites('smoke', L.smoke, t, 1); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); if (L.coins.n) { this.use('coin'); this.mt('VP', c.VP); this.f2('uRes', W, H); this.f1('uK', c.K); this.f1('uT', t); this.f1('uMin', (c.d > 1500 ? 3.4 : c.d > 1000 ? 5.5 : 8.5) * (H / c.h)); this.quads(L.coins) } this.sprites('spark', L.sparks, t, 0)
    gl.disable(gl.BLEND); gl.bindVertexArray(this.empty); this.use('down'); let s = T.B; for (let i = 0; i < 6; i++) { const d = T['d' + i]; gl.bindFramebuffer(gl.FRAMEBUFFER, d.f); gl.viewport(0, 0, d.w, d.h); this.tx('uD', s.t, 0); this.f2('uPx', 0.975 / s.w, 0.975 / s.h); this.f1('uFirst', i ? 0 : 1); full(); s = d }
    this.use('up'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = 5; i > 0; i--) { const a = T['d' + i], d = T['d' + (i - 1)]; gl.bindFramebuffer(gl.FRAMEBUFFER, d.f); gl.viewport(0, 0, d.w, d.h); this.tx('uD', a.t, 0); this.f2('uPx', 1 / a.w, 1 / a.h); this.f1('uK', i > 2 ? 0.85 : 0.7); full() } gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); this.use('comp'); this.tx('uD', T.B.t, 0); this.tx('uB2', T.d0.t, 1); this.tx('uB', T.d2.t, 2); this.tx('uDp', T.A.t, 3); this.tx('uL', this.tLight!.t, 4); this.mt('uIV', c.IV); this.f3('uEye', c.eye); this.f2('uRes', W, H); this.f1('uT', t); this.f1('uFoc', c.d); this.f1('uTop', c.h > c.w ? 0.42 : 0.24); this.f1('uNight', L.night); this.f1('uFar', c.d > 900 ? 0 : 1); full()
  }
  /** One building against the evening, straight into a 2D canvas. */
  photo(items: Item[], cam: Camera, out: HTMLCanvasElement): void {
    const gl = this.gl, k = 2, w = Math.max(2, out.width), h = Math.max(2, out.height), t = this.tex(w * k, h * k, gl.RGBA8), o = this.tex(w, h, gl.RGBA8), keep = this.cam; this.depth(t); this.cam = cam
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.viewport(0, 0, w * k, h * k); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.clearColor(0.10, 0.13, 0.2, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.pieces(items, 'city', 0, w * k, h * k, 1, b => cam.sees(b)); gl.disable(gl.DEPTH_TEST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, o.f); gl.blitFramebuffer(0, 0, w * k, h * k, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER, o.f)
    const px = new Uint8ClampedArray(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); const im = new ImageData(w, h); for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; out.getContext('2d')?.putImageData(im, 0, 0); this.kill(t); this.kill(o); this.cam = keep
  }
}
