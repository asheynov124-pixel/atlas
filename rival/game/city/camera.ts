// The aircraft: a fixed heading, a pitch that follows the height, inertia, soft limits, eased flights with padding.
import { VIEW, mix, sstep, clamp } from './geom.ts'
export type Mat = Float32Array
export const mul = (a: Mat, b: Mat): Mat => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s } return o }
export function invert(m: Mat): Mat { const a = Array.from(m), Q = [0, 1, 2, 3].map(i => [a[i], a[4 + i], a[8 + i], a[12 + i], ...[0, 1, 2, 3].map(j => +(i === j))]); for (let i = 0; i < 4; i++) { let p = i; for (let j = i; j < 4; j++) if (Math.abs(Q[j][i]) > Math.abs(Q[p][i])) p = j; [Q[i], Q[p]] = [Q[p], Q[i]]; const d = Q[i][i]; for (let k = 0; k < 8; k++) Q[i][k] /= d; for (let j = 0; j < 4; j++) if (j !== i) { const f = Q[j][i]; for (let k = 0; k < 8; k++) Q[j][k] -= f * Q[i][k] } } const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[j * 4 + i] = Q[i][4 + j]; return o }
export interface Pad { t: number; r: number; b: number; l: number }
export class Camera {
  x = 0; z = 0; d = 480; w = 390; h = 844; fov = 0.7; VP: Mat = new Float32Array(16); IV: Mat = new Float32Array(16); eye = [0, 0, 0]; K = 1; planes: number[][] = []
  bounds = [-460, 460, -460, 460]; moved = true; vx = 0; vz = 0; dragging = 0; lastPan = 0; minD = 150; reduced = false; tilt = 0 // a fixed pitch for photographs
  fly: { x0: number; z0: number; d0: number; x1: number; z1: number; d1: number; t: number; ms: number; arc: number } | null = null
  size(w: number, h: number): void { this.w = w; this.h = h; this.fov = h > w ? 0.7 : 0.46; this.update() }
  get maxD(): number { const asp = this.w / this.h; return Math.min(2500, 520 / (Math.tan(this.fov / 2) * Math.max(asp, 0.42)) * (asp < 1 ? 0.92 : 1.25)) }
  /** Distance at which k = 1. */
  get base(): number { return this.h > this.w ? 640 : 760 }
  update(aspect = this.w / this.h): void {
    const t = sstep(180, 1500, this.d), pitch = this.tilt || mix(0.60, 0.80, t), h = Math.sin(pitch) * this.d, g = Math.cos(pitch) * this.d, cp = Math.cos(pitch), sp = Math.sin(pitch); this.eye = [this.x - VIEW[0] * g, h, this.z - VIEW[1] * g]
    const f = [VIEW[0] * cp, -sp, VIEW[1] * cp], r = [-VIEW[1], 0, VIEW[0]], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], e = this.eye, dt = (a: number[]) => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2])
    const V = new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, dt(r), dt(u), -dt(f), 1]), n = Math.max(4, this.d * 0.12), F = Math.max(4200, this.d * 3), s = 1 / Math.tan(this.fov / 2); this.K = s
    this.VP = mul(new Float32Array([s / aspect, 0, 0, 0, 0, s, 0, 0, 0, 0, (F + n) / (n - F), -1, 0, 0, (2 * F * n) / (n - F), 0]), V); this.IV = invert(this.VP); this.moved = true
    const m = this.VP; this.planes = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(k => [m[3] + k[0] * m[0] + k[1] * m[1], m[7] + k[0] * m[4] + k[1] * m[5], m[11] + k[0] * m[8] + k[1] * m[9], m[15] + k[0] * m[12] + k[1] * m[13]])
  }
  /** Box [x0,x1,z0,z1,h] in view? */
  sees(b: number[]): boolean { for (const p of this.planes) { const x = p[0] > 0 ? b[1] : b[0], y = p[1] > 0 ? b[4] : -4, z = p[2] > 0 ? b[3] : b[2]; if (p[0] * x + p[1] * y + p[2] * z + p[3] < 0) return false } return true }
  /** CSS pixels and clip w. */
  project(x: number, y: number, z: number, o: number[]): number[] { const m = this.VP, w = m[3] * x + m[7] * y + m[11] * z + m[15]; o[0] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.w; o[1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * this.h; o[2] = w; return o }
  ray(px: number, py: number): number[] { const X = (px / this.w) * 2 - 1, Y = 1 - (py / this.h) * 2, I = this.IV, w = I[3] * X + I[7] * Y + I[11] + I[15], x = (I[0] * X + I[4] * Y + I[8] + I[12]) / w - this.eye[0], y = (I[1] * X + I[5] * Y + I[9] + I[13]) / w - this.eye[1], z = (I[2] * X + I[6] * Y + I[10] + I[14]) / w - this.eye[2], l = Math.hypot(x, y, z); return [x / l, y / l, z / l] }
  ground(px: number, py: number): number[] { const r = this.ray(px, py), t = r[1] < -0.02 ? -this.eye[1] / r[1] : 4000; return [this.eye[0] + r[0] * t, this.eye[2] + r[2] * t] }
  limit(soft = false): void { this.d = clamp(this.d, this.minD, this.maxD); const b = this.bounds, m = soft ? 60 : 0; this.x = clamp(this.x, b[0] - m, b[1] + m); this.z = clamp(this.z, b[2] - m, b[3] + m) }
  pan(dx: number, dy: number): void { this.fly = null; const cx = this.w / 2, cy = this.h * 0.55, a = this.ground(cx, cy), b = this.ground(cx + dx, cy + dy), X = a[0] - b[0], Z = a[1] - b[1]; this.x += X; this.z += Z; this.vx = this.vx * 0.55 + X * 0.45; this.vz = this.vz * 0.55 + Z * 0.45; this.lastPan = 0; this.dragging = 60; this.limit(true); this.update() }
  zoomAt(px: number, py: number, f: number): void { this.fly = null; const a = this.ground(px, py); this.d /= f; this.limit(true); this.update(); const b = this.ground(px, py); this.x += a[0] - b[0]; this.z += a[1] - b[1]; this.vx = this.vz = 0; this.limit(true); this.update() }
  /** Ground offset so that a point lands in the middle of the free part of the screen. */
  aim(x: number, z: number, d: number, pad: Pad): number[] { const s = { x: this.x, z: this.z, d: this.d }; this.x = x; this.z = z; this.d = d; this.update(); const g = this.ground(pad.l + (this.w - pad.l - pad.r) / 2, pad.t + (this.h - pad.t - pad.b) / 2); const r = [2 * x - g[0], 2 * z - g[1]]; Object.assign(this, s); this.update(); return r }
  flyTo(x: number, z: number, d: number, ms: number, pad: Pad): void { d = clamp(d, this.minD, this.maxD); const a = this.aim(x, z, d, pad), b = this.bounds; a[0] = clamp(a[0], b[0] - 80, b[1] + 80); a[1] = clamp(a[1], b[2] - 80, b[3] + 80); this.vx = this.vz = 0; if (ms <= 0) { this.fly = null; this.x = a[0]; this.z = a[1]; this.d = d; this.update(); return } const dist = Math.hypot(a[0] - this.x, a[1] - this.z); this.fly = { x0: this.x, z0: this.z, d0: this.d, x1: a[0], z1: a[1], d1: d, t: 0, ms, arc: this.reduced ? 0 : Math.max(0, dist - Math.max(this.d, d) * 0.55) * 0.55 } }
  /** Advance flight and inertia; true while the picture is moving. */
  step(dt: number): boolean {
    const F = this.fly
    if (F) { F.t += dt; const u = clamp(F.t / F.ms, 0, 1), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; this.x = mix(F.x0, F.x1, e); this.z = mix(F.z0, F.z1, e); this.d = Math.min(this.maxD, Math.exp(mix(Math.log(F.d0), Math.log(F.d1), e)) + F.arc * Math.sin(e * Math.PI)); if (u >= 1) this.fly = null; this.update(); return true }
    this.lastPan += dt; if (this.dragging > 0) { this.dragging -= dt; return true }
    const v = Math.hypot(this.vx, this.vz), k = Math.pow(0.94, dt / 16.7), b = this.bounds, ox = this.x - clamp(this.x, b[0], b[1]), oz = this.z - clamp(this.z, b[2], b[3])
    if (v * 900 / this.d < 0.12 && Math.abs(ox) + Math.abs(oz) < 0.2) { this.vx = this.vz = 0; return false }
    this.x += this.vx * (dt / 16.7) - ox * Math.min(1, dt * 0.009); this.z += this.vz * (dt / 16.7) - oz * Math.min(1, dt * 0.009); this.vx *= k; this.vz *= k; this.limit(true); this.update(); return true
  }
}
