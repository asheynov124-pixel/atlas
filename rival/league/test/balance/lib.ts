import fs from 'node:fs'; import * as C from '../../../core/index.ts'
const x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(new URL('./city_var.wasm', import.meta.url))), {}).exports as any, B = x.memory.buffer
const f = (p: number, n: number) => new Float64Array(B, p, n)
export const E = x, ACT = [f(x.pAct(), 16), f(x.pAct() + 128, 16)], ST = [f(x.pStats(), 40), f(x.pStats() + 320, 40)], X = f(x.pX(), 32), BAN = new Int32Array(B, x.pBan(), 32), TR = f(x.pTr(), 488), TILT = f(x.pTilt(), 9), TAKEN = f(x.pTaken(), 2)
export const X0 = X.slice(), TILT0 = TILT.slice(); export const reset = () => { X.set(X0); TILT.set(TILT0); BAN.fill(0) }
export type V = number[]
export const NAMES = ['Kiosk', 'Homes', 'Cafe', 'Workshop', 'Market', 'Theatre', 'Depot', 'Hotel', 'Tower', 'build-new', 'reserve', 'patience', 'cluster', 'press rival', 'calm early', 'takeovers']
export const seeds = (n: number, from: number) => Array.from({ length: n }, (_, i) => Math.imul(from + i, 2246822519) | 0)
export function play(a: ArrayLike<number>, b: ArrayLike<number>, seed: number) { ACT[0].set(a); ACT[1].set(b); const w = x.fixed(seed); const p = x.earn(0), q = x.earn(1); return { win: w < 0 ? .5 : 1 - w, share: (p - q) / (p + q || 1), ratio: Math.log(p / q), days: x.days(), early: !!x.bydist() } }
export function vs(a: ArrayLike<number>, foes: V[], S: number[]) { let w = 0, s = 0, e = 0, r = 0; for (const b of foes) for (const q of S) { const m = play(a, b, q); w += m.win; s += m.share; r += m.ratio; e += +m.early } const n = foes.length * S.length; return { win: w / n, share: s / n, early: e / n, ratio: r / n, n } }
const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
export const clip = (v: V) => v.map(t => Math.max(-1, Math.min(1, t)))
/** Same strategy as fast/lab.ts evolve(), on plain 16-vectors and on the knob engine. fix pins numbers. */
export function es(o: { x0: V; foes: () => V[]; sec: number; fix?: Record<number, number>; sigma?: number; maps?: number; lambda?: number; early?: number }) {
  const n = 16, L = o.lambda ?? 20, mu = L / 2 | 0; let m = o.x0.slice(), d = new Array(n).fill(1), sig = o.sigma ?? .3, ps = new Array(n).fill(0); const pin = (v: V) => { const y = clip(v); for (const k in o.fix) y[+k] = o.fix[k as any]; return y }
  const w0 = Array.from({ length: mu }, (_, i) => Math.log(mu + .5) - Math.log(i + 1)), sw = w0.reduce((a, b) => a + b), w = w0.map(v => v / sw), me = 1 / w.reduce((a, b) => a + b * b, 0), cs = (me + 2) / (n + me + 5), cc = .12, chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n)), end = Date.now() + o.sec * 1000; let gen = 0
  while (Date.now() < end) { gen++; const F = o.foes(), S = seeds(o.maps ?? 6, Math.random() * 4e9 | 0); const pop = Array.from({ length: L }, () => { const z = Array.from({ length: n }, g), y = m.map((v, i) => v + sig * d[i] * z[i]), r = vs(pin(y), F, S); return { z, f: r.win + 1.5 * r.share } }).sort((a, b) => b.f - a.f); let q = 0
    for (let i = 0; i < n; i++) { let y = 0, v = 0; for (let k = 0; k < mu; k++) { y += w[k] * pop[k].z[i]; v += w[k] * pop[k].z[i] ** 2 } m[i] = Math.max(-1.2, Math.min(1.2, m[i] + sig * d[i] * y)); ps[i] = (1 - cs) * ps[i] + Math.sqrt(cs * (2 - cs) * me) * y; q += ps[i] ** 2; d[i] *= Math.sqrt(1 - cc + cc * v) } sig = Math.min(.6, sig * Math.exp(cs / (1 + cs) * (Math.sqrt(q) / chi - 1))) }
  return { v: pin(m).map(t => +t.toFixed(3)), gen, sig } }
export function core(a: ArrayLike<number>, b: ArrayLike<number>, seed: number) { const s = C.createMatch(seed); s.logOn = false; while (!s.over) C.step(s, [a, b]); return { s, r: C.result(s) } }
export const wr = (p: number, n: number) => `${(100 * p).toFixed(0)}% ±${(196 * Math.sqrt(Math.max(p * (1 - p), .25 / n) / n)).toFixed(0)}`
export const sv = (v: V) => v.map(t => t.toFixed(2)).join(' ')
