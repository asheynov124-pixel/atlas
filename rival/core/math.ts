// Deterministic maths: only + - * / floor and tables, so Node and Safari agree bit for bit.
export function rng(seed: number): () => number {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** One random number in [0,1) for a named purpose. No hidden state, so skipping time cannot change it. */
export function hash01(seed: number, day: number, purpose: number): number {
  return rng(Math.imul(seed | 0, 73856093) ^ Math.imul(day | 0, 19349663) ^ Math.imul(purpose | 0, 83492791))()
}
const LN2 = 0.6931471805599453
/** e^x by halving and a Taylor series. */
export function exp(x: number): number {
  if (x !== x) return 1
  if (x > 700) x = 700
  if (x < -700) return 0
  let k = Math.floor(x / LN2 + 0.5)
  const r = x - k * LN2
  let t = 1, s = 1
  for (let i = 1; i < 16; i++) { t = (t * r) / i; s += t }
  while (k > 0) { s *= 2; k-- }
  while (k < 0) { s *= 0.5; k++ }
  return s
}
/** Natural log for x > 0. */
export function ln(x: number): number {
  if (!(x > 0)) return -700
  let k = 0
  while (x > 1024) { x /= 1024; k += 10 }
  while (x > 1.5) { x *= 0.5; k++ }
  while (x < 0.75) { x *= 2; k-- }
  const y = (x - 1) / (x + 1), y2 = y * y
  let t = y, s = 0
  for (let i = 1; i < 30; i += 2) { s += t / i; t *= y2 }
  return 2 * s + k * LN2
}
export const pow = (b: number, e: number): number => exp(e * ln(b))
/** Squash an amount of money into roughly 0..1. */
export const lg = (x: number): number => ln(1 + (x > 0 ? x : 0)) / 20
const S = new Float64Array(1025)
for (let i = 0; i <= 1024; i++) {
  let x = (i / 1024) * 1.5707963267948966, t = x, s = x
  for (let n = 1; n < 12; n++) { t = (-t * x * x) / ((2 * n) * (2 * n + 1)); s += t }
  S[i] = s
}
/** Sine from a table; a is in turns (1 = full circle). */
export function sinTurn(a: number): number {
  a = a - Math.floor(a)
  const q = Math.floor(a * 4), f = (a * 4 - q) * 1024
  const at = (z: number) => { const i = Math.floor(z); return i >= 1024 ? S[1024] : S[i] + (S[i + 1] - S[i]) * (z - i) }
  return q === 0 ? at(f) : q === 1 ? at(1024 - f) : q === 2 ? -at(f) : -at(1024 - f)
}
