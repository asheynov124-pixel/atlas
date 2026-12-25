// The score and the sound effects. Everything is synthesised here: no files, no network, no dependencies.
//
// Three layers, top to bottom:
//   CityAudio  the game's door: unlocking, volume, sleep and wake. Safe to call before unlock().
//   Band       composes bar by bar and plays through any BaseAudioContext, so tests render it offline.
//   notes      pure functions that turn (instrument, pitch) into samples, made on first use and kept.
//
// The music is composed, not random: seven small songs share one motif (up a sixth, then two steps down).
// Chance only picks who plays, what is left out, and how long the room stays quiet.

export interface Mood { era: number; mogul: number; lead: number; heat: number; wealth: number; night: number; duel: boolean; title: boolean }
export interface SfxOpts { pitch?: number; gain?: number; pan?: number }
/** What a test sees of every note: bus 0 music, 1 effects; pcs is the chord under a music note. */
export interface NoteLog { t: number; d: number; end: number; m: number; inst: string; v: number; bus: number; role: string; pcs: number[] }

const clamp = (x: number, a = 0, b = 1): number => (x > a ? (x < b ? x : b) : a) // NaN becomes a
const hz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12)
const mod12 = (m: number): number => ((m % 12) + 12) % 12
function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

// ---------- notes: samples from arithmetic ----------
const SR = 24000 // plenty for soft instruments, and half the work and memory of 48k
interface Sample { data: Float32Array; root: number; loop: boolean } // root: the exact pitch of the data, as fractional midi

/** Decaying partials, each a two-term recurrence: [frequency, amplitude, seconds to fall 60 dB]. */
function ring(sec: number, parts: number[][], attack: number): Float32Array {
  const out = new Float32Array((sec * SR) | 0)
  for (const [f, amp, t60] of parts) {
    if (f > SR * 0.45 || amp < 1e-4) continue
    const w = 2 * Math.PI * f / SR, r = Math.pow(0.001, 1 / (t60 * SR)), a = 2 * r * Math.cos(w), b = r * r
    const n = Math.min(out.length, (t60 * 1.3 * SR) | 0)
    let y1 = 0, y2 = -Math.sin(w) * amp / r
    for (let i = 0; i < n; i++) { const y = a * y1 - b * y2; out[i] += y; y2 = y1; y1 = y }
  }
  const A = (attack * SR) | 0
  for (let i = 0; i < A; i++) out[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / A)
  return out
}
/** Low-passed noise burst added in place: the hammer, the finger, the felt. */
function thump(out: Float32Array, rnd: () => number, sec: number, cut: number, amp: number): void {
  const n = Math.min(out.length, (sec * SR) | 0), k = 1 - Math.exp(-2 * Math.PI * cut / SR)
  let a = 0, b = 0
  for (let i = 0; i < n; i++) { a += (rnd() * 2 - 1 - a) * k; b += (a - b) * k; const e = 1 - i / n; out[i] += b * e * e * Math.min(1, i / 24) * amp }
}
/** A plucked string: noise going round a delay line. The root is whatever pitch the whole-sample line gives. */
function pluck(f: number, sec: number, bright: number, t60: number, rnd: () => number): { data: Float32Array; f: number } {
  const L = Math.max(4, Math.round(SR / f - 0.5)), line = new Float32Array(L), out = new Float32Array((sec * SR) | 0)
  let lp = 0, mean = 0
  for (let i = 0; i < L; i++) { lp += (rnd() * 2 - 1 - lp) * bright; line[i] = lp; mean += lp / L }
  const comb = Math.max(1, (L * 0.21) | 0), src = line.slice()
  for (let i = 0; i < L; i++) line[i] = src[i] - mean - 0.7 * (src[(i + comb) % L] - mean) // where the finger sits
  const g = Math.pow(0.001, 1 / (t60 * f))
  let p = 0, last = 0
  for (let i = 0; i < out.length; i++) { const x = line[p]; out[i] = x; line[p] = g * 0.5 * (x + last); last = x; if (++p === L) p = 0 }
  for (let i = 0; i < 40; i++) out[i] *= i / 40
  return { data: out, f: SR / (L + 0.5) }
}
const turns = new Map<number, Float32Array>()
function ifft(re: Float32Array, im: Float32Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b }
  }
  let w = turns.get(n)
  if (!w) { w = new Float32Array(2 * n); for (let h = 1; h < n; h <<= 1) for (let k = 0; k < h; k++) { w[2 * (h + k)] = Math.cos(Math.PI * k / h); w[2 * (h + k) + 1] = Math.sin(Math.PI * k / h) } turns.set(n, w) }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const c = w[2 * (h + k)], s = w[2 * (h + k) + 1], a = i + k, b = a + h, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
    }
  }
}
/** A held note drawn as a spectrum, then turned into a perfect loop. Wide harmonics make a section; narrow ones a soloist. */
function held(f: number, bits: number, cents: number, amp: (h: number, f: number) => number, breath: number, rnd: () => number): { data: Float32Array; f: number } {
  const n = 1 << bits, re = new Float32Array(n), im = new Float32Array(n), k0 = Math.max(1, Math.round(f * n / SR)), f0 = k0 * SR / n
  const put = (k: number, a: number) => { if (k < 1 || k >= n / 2) return; const p = rnd() * 2 * Math.PI; re[k] += a * Math.cos(p); im[k] += a * Math.sin(p) }
  for (let h = 1; h * f0 < 8000; h++) {
    const a = amp(h, h * f0), k = h * k0
    if (cents <= 0) { put(k, a); put(k - 1, a * 0.05); put(k + 1, a * 0.05); continue }
    const w = Math.max(1.2, k * (Math.pow(2, cents / 1200) - 1)), R = Math.ceil(w * 2.2)
    for (let d = -R; d <= R; d++) put(k + d, a * Math.exp(-(d * d) / (w * w)) / Math.sqrt(w))
  }
  // breath or bow hair: a soft hump of noise, so many decibels under the note
  let tone = 0; for (let k = 0; k < n / 2; k++) tone += re[k] * re[k] + im[k] * im[k]
  const at = (k: number): number => { const x = Math.log2(k * SR / n / 1700) / 0.8; return Math.exp(-x * x) }
  let hump = 0; for (let k = (300 * n / SR) | 0; k < 9000 * n / SR; k++) hump += at(k) * at(k)
  const air = Math.sqrt(tone / hump) * Math.pow(10, breath / 20)
  for (let k = (300 * n / SR) | 0; k < 9000 * n / SR; k++) put(k, air * at(k))
  ifft(re, im)
  return { data: re, f: f0 }
}

interface Inst {
  step: number; lo: number; hi: number // semitones between samples; the range that is sampled
  make: (f: number, rnd: () => number) => { data: Float32Array; f: number }
  loop?: boolean; attack?: number; release: number; gain: number; pan: number; send: number
  bright: number // low-pass at full strength, Hz; soft notes are darker
}
const bump = (f: number, at: number, wide: number): number => { const x = Math.log2(f / at) / wide; return Math.exp(-x * x) }
export const INST: Record<string, Inst> = {
  piano: { step: 3, lo: 33, hi: 93, release: 0.22, gain: 0.9, pan: -0.12, send: 0.3, bright: 5200, make: (f, rnd) => {
    const parts: number[][] = [], long = 5.5 * Math.pow(261 / f, 0.55), B = 0.00035 * Math.pow(f / 261, 1.2)
    for (let h = 1; h <= 14; h++) {
      const g = f * h * Math.sqrt(1 + B * h * h), a = Math.exp(-0.37 * (h - 1)) * (h % 7 === 0 ? 0.3 : 1) * Math.exp(-g / 4600), t = long / (1 + 0.45 * (h - 1))
      parts.push([g, a * 0.7, t * 0.35], [g * 1.0006, a * 0.4, t])
    }
    const data = ring(3.2, parts, 0.005); thump(data, rnd, 0.05, 420, 1.3)
    return { data, f }
  } },
  keys: { step: 3, lo: 36, hi: 90, release: 0.2, gain: 0.8, pan: 0.14, send: 0.32, bright: 3600, make: (f, rnd) => {
    const L = 4.2 * Math.pow(261 / f, 0.4), data = ring(3, [[f, 1, L], [f * 1.001, 0.25, L * 0.8], [f * 2, 0.22, L * 0.45], [f * 3, 0.1, L * 0.3], [f * 4.02, 0.04, L * 0.2], [f * 7.1, 0.07, 0.18]], 0.004)
    thump(data, rnd, 0.02, 900, 0.5)
    return { data, f }
  } },
  vibes: { step: 3, lo: 48, hi: 93, release: 0.5, gain: 0.72, pan: 0.24, send: 0.42, bright: 5200, make: (f, rnd) => {
    const L = 4.5 * Math.pow(261 / f, 0.35), data = ring(3.4, [[f, 1, L], [f * 3.98, 0.2, L * 0.28], [f * 10.2, 0.04, 0.2]], 0.003)
    for (let i = 0; i < data.length; i++) data[i] *= 1 - 0.13 * (1 - Math.cos(2 * Math.PI * 4.6 * i / SR)) // the slow fans
    thump(data, rnd, 0.025, 600, 0.6)
    return { data, f }
  } },
  celesta: { step: 3, lo: 60, hi: 101, release: 0.35, gain: 0.5, pan: 0.32, send: 0.5, bright: 7000, make: (f, rnd) => {
    const data = ring(2, [[f, 1, 1.9], [f * 2.003, 0.18, 0.9], [f * 4.05, 0.16, 0.45], [f * 6.8, 0.05, 0.12]], 0.002)
    thump(data, rnd, 0.012, 1600, 0.35)
    return { data, f }
  } },
  coin: { step: 1, lo: 60, hi: 100, release: 0.05, gain: 0.62, pan: 0, send: 0.12, bright: 9000, make: (f, rnd) => { // a till note, two coins and the felt they land on, in one voice
    const data = ring(0.34, [[f, 1, 0.42], [f * 2.76, 0.16, 0.14], [3150 + 260 * rnd(), 0.09, 0.09], [5230 + 380 * rnd(), 0.07, 0.07]], 0.002)
    const late = ring(0.1, [[3980 + 300 * rnd(), 0.06, 0.07], [6410, 0.035, 0.05]], 0.001), at = (0.034 * SR) | 0
    for (let i = 0; i < late.length; i++) data[i + at] += late[i]
    thump(data, rnd, 0.045, 380, 2.2)
    return { data, f }
  } },
  bass: { step: 3, lo: 27, hi: 55, release: 0.09, gain: 1.05, pan: 0, send: 0.08, bright: 1500, make: (f, rnd) => {
    const p = pluck(f, 2.4, 0.22, 2.6, rnd), body = ring(1.2, [[p.f, 0.5, 1.6]], 0.012)
    let peak = 0; for (let i = 0; i < 4000; i++) peak = Math.max(peak, Math.abs(p.data[i]))
    for (let i = 0; i < p.data.length; i++) p.data[i] = p.data[i] / peak * 0.6 + (i < body.length ? body[i] : 0)
    thump(p.data, rnd, 0.05, 260, 1.4)
    return p
  } },
  pizz: { step: 3, lo: 43, hi: 88, release: 0.08, gain: 0.62, pan: -0.3, send: 0.36, bright: 3400, make: (f, rnd) => {
    const p = pluck(f, 0.9, 0.5, 0.55 * Math.pow(261 / f, 0.3), rnd)
    thump(p.data, rnd, 0.03, 500, 0.5)
    return p
  } },
  strings: { step: 4, lo: 40, hi: 88, loop: true, attack: 0.55, release: 0.38, gain: 0.5, pan: -0.06, send: 0.5, bright: 2600, make: (f, rnd) => held(f, 16, 26, (h, g) => Math.pow(h, -1.15) * (0.55 + bump(g, 420, 0.8) + 0.5 * bump(g, 1100, 0.6)) * Math.exp(-g / 3200), -36, rnd) },
  clarinet: { step: 3, lo: 48, hi: 88, loop: true, attack: 0.055, release: 0.07, gain: 0.55, pan: 0.2, send: 0.34, bright: 3400, make: (f, rnd) => held(f, 15, 0, (h, g) => (h % 2 ? 1 / Math.pow(h, 1.05) : 0.07 / Math.sqrt(h)) * Math.exp(-g / 2600), -38, rnd) },
  brass: { step: 3, lo: 40, hi: 86, loop: true, attack: 0.07, release: 0.08, gain: 0.5, pan: -0.2, send: 0.42, bright: 3800, make: (f, rnd) => held(f, 15, 0, (h, g) => Math.pow(h, -0.75) * (0.35 + bump(g, 1250, 0.55)) * Math.exp(-g / 2800), -40, rnd) },
  timp: { step: 4, lo: 36, hi: 55, release: 0.5, gain: 0.8, pan: 0.1, send: 0.4, bright: 1400, make: (f, rnd) => { const data = ring(1.8, [[f, 1, 1.9], [f * 1.5, 0.5, 1.2], [f * 1.99, 0.3, 0.8], [f * 2.44, 0.15, 0.5]], 0.004); thump(data, rnd, 0.06, 300, 1.6); return { data, f } } },
  // Unpitched: one sample each, played at its own pitch.
  kick: { step: 99, lo: 60, hi: 60, release: 0.1, gain: 0.6, pan: 0, send: 0.06, bright: 1200, make: (f, rnd) => { const data = ring(0.4, [[58, 1, 0.3], [87, 0.4, 0.12]], 0.004); thump(data, rnd, 0.03, 300, 1); return { data, f } } },
  tap: { step: 99, lo: 60, hi: 60, release: 0.1, gain: 0.34, pan: 0.1, send: 0.16, bright: 8000, make: (f, rnd) => brushed(f, rnd, 0.16, 0.004, 0.9, 190) },
  sweep: { step: 99, lo: 60, hi: 60, release: 0.1, gain: 0.26, pan: 0.16, send: 0.14, bright: 7000, make: (f, rnd) => brushed(f, rnd, 0.62, 0.22, 0.75, 0) },
  ride: { step: 99, lo: 60, hi: 60, release: 0.2, gain: 0.16, pan: 0.34, send: 0.22, bright: 9500, make: (f, rnd) => {
    const parts: number[][] = []; for (let i = 0; i < 16; i++) parts.push([2300 + 8000 * rnd(), 0.1 + 0.2 * rnd(), 0.3 + 0.9 * rnd()])
    const data = ring(1.1, parts, 0.002); thump(data, rnd, 0.02, 4000, 0.8); return { data, f }
  } },
  wood: { step: 99, lo: 60, hi: 60, release: 0.05, gain: 0.3, pan: -0.24, send: 0.26, bright: 5000, make: (f, rnd) => { const data = ring(0.16, [[640, 1, 0.09], [1010, 0.5, 0.06], [1720, 0.2, 0.04]], 0.001); thump(data, rnd, 0.015, 1200, 0.8); return { data, f } } },
}
function brushed(f: number, rnd: () => number, sec: number, rise: number, dull: number, body: number): { data: Float32Array; f: number } {
  const data = body ? ring(sec, [[body, 0.35, 0.09], [body * 1.7, 0.15, 0.06]], 0.002) : new Float32Array((sec * SR) | 0)
  let a = 0, b = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / SR, e = t < rise ? Math.sin(Math.PI / 2 * t / rise) : Math.pow(1 - (t - rise) / (sec - rise), 2.4)
    const x = rnd() * 2 - 1; a += (x - a) * dull; b += (a - b) * 0.2; data[i] += (a - b) * e * 0.55 // wires: noise without its low end
  }
  return { data, f }
}
/** One sample, levelled so that every instrument starts out equally loud. */
export function makeNote(name: string, root: number): Sample {
  const ins = INST[name], rnd = dice(root * 7919 + name.length * 104729 + name.charCodeAt(0)), { data, f } = ins.make(hz(root), rnd)
  const n = ins.loop ? data.length : Math.min(data.length, (0.3 * SR) | 0)
  let e = 0, peak = 0; for (let i = 0; i < n; i++) { const x = Math.abs(data[i]); e += x * x; if (x > peak) peak = x }
  const g = Math.min(0.16 / Math.sqrt(e / n + 1e-9), 0.8 / (peak + 1e-9))
  for (let i = 0; i < data.length; i++) data[i] *= g
  if (!ins.loop) { const z = Math.min(data.length, 1200); for (let i = 0; i < z; i++) data[data.length - 1 - i] *= i / z }
  return { data, root: ins.step === 99 ? 60 : 69 + 12 * Math.log2(f / 440), loop: !!ins.loop }
}

// ---------- the songs, written in C and moved to their keys ----------
interface Section { ch: string; mel: string }
export interface Song {
  name: string; keys: number[]; bpm: number; swing: number; minor: boolean; A: Section; B: Section; C: Section
  day: string[]; night: string[]; comp: string[]; feel: 'two' | 'dig' | 'slow' | 'march' | 'tango' | 'free'; breath: number; rest: number
}
// The city's motif opens nearly every song: G up to E, then D, C.
export const SONGS: Song[] = [
  { name: 'Title', keys: [5], bpm: 63, swing: 0.5, minor: false, feel: 'free', day: ['piano'], night: ['piano'], comp: ['piano', 'piano'], breath: 3, rest: 7,
    A: { ch: 'Cadd9 | Am9 | Fmaj9 | Gsus | Em7 | Am9 | Dm9 | G13',
      mel: 'r/1 G4/1 E5/2 | D5/1 C5/1 B4/2 | r/1 A4/1 E5/2 | D5/3 r/1 | r/1 B4/1 G5/2 | E5/2 C5/2 | F5/1 E5/1 D5/1 A4/1 | B4/3 r/1' },
    B: { ch: 'Fmaj9 | Fm6 | Em7 | Am9 | Dm9 | G13 | Cadd9 | Cadd9',
      mel: 'r/1 C5/1 A5/2 | G5/1 F5/1 D5/2 | r/1 D5/1 B4/2 | C5/3 r/1 | r/1 A4/1 F5/1.5 E5/.5 | D5/2 E5/1 B4/1 | G4/3 r/1 | r/4' },
    C: { ch: 'Cadd9 | Fmaj9 | Cadd9 | Gsus', mel: 'r/4 | r/4 | r/4 | r/4' } },
  { name: 'The Street', keys: [5, 3, 5, 7], bpm: 92, swing: 0.62, minor: false, feel: 'two', day: ['piano', 'clarinet', 'piano', 'pizz'], night: ['vibes', 'brass', 'piano'], comp: ['piano', 'keys'], breath: 4, rest: 15,
    A: { ch: 'C6 | Am7 | Dm7 | G13 | Em7 | A7b9 | Dm7 G13 | C6',
      mel: 'r/1 G4/1 E5/1.5 D5/.5 | C5/2 r/2 | r/1 A4/1 F5/1.5 E5/.5 | D5/2 B4/1 r/1 | r/1 B4/1 G5/1.5 E5/.5 | C#5/2 r/2 | F5/1.5 E5/.5 D5/1 B4/1 | C5/3 r/1' },
    B: { ch: 'Fmaj7 | Fm6 | Em7 | Ebdim7 | Dm7 | Db7#11 | C6 | Gsus',
      mel: 'A4/1.5 C5/.5 E5/2 | D5/3 r/1 | r/1 B4/.5 D5/.5 G5/2 | F#5/3 r/1 | F5/1.5 E5/.5 D5/1 A4/1 | G4/1 B4/1 F5/2 | E5/3 r/1 | r/4' },
    C: { ch: 'C6 | F9 | C6 | Gsus | C6 | F9 | Dm7 | G13', mel: '' } },
  { name: 'The Dig', keys: [2, 0, 2, -3], bpm: 82, swing: 0.5, minor: true, feel: 'dig', day: ['clarinet', 'piano', 'clarinet'], night: ['clarinet', 'vibes', 'brass'], comp: ['piano', 'keys'], breath: 4, rest: 14,
    A: { ch: 'Cm9 | F9 | Cm9 | F9 | Abmaj7 | Gm7 | Fm9 | Gsus',
      mel: 'r/1 G3/1 Eb4/1.5 D4/.5 | C4/2 r/2 | r/1 G3/.5 C4/.5 G4/1.5 F4/.5 | Eb4/2 C4/1 r/1 | r/1 Eb4/1 C5/1.5 Bb4/.5 | G4/2 F4/1 D4/1 | Ab4/1.5 G4/.5 F4/1 C4/1 | D4/3 r/1' },
    B: { ch: 'Ebmaj7 | Dm7b5 | G7b9 | Cm9 | Abmaj7 | Fm9 | Dm7b5 | G7b9',
      mel: 'Bb4/1.5 G4/.5 D5/2 | C5/1 Ab4/1 F4/2 | r/1 F4/.5 Ab4/.5 B4/2 | D5/1 G4/2 r/1 | C5/1.5 Bb4/.5 G4/2 | Ab4/1 G4/1 F4/1 Eb4/1 | D4/1 F4/1 Ab4/2 | G4/3 r/1' },
    C: { ch: 'Cm9 | Cm9 | F9 | F9 | Cm9 | Cm9 | Abmaj7 | Gsus', mel: '' } },
  { name: 'The Night', keys: [1, 3, 1, -2], bpm: 66, swing: 0.64, minor: false, feel: 'slow', day: ['piano', 'vibes', 'clarinet'], night: ['brass', 'vibes', 'piano', 'brass'], comp: ['keys', 'keys'], breath: 5, rest: 16,
    A: { ch: 'Cmaj9 | Bm7b5 E7b9 | Am9 | Gm9 C13 | Fmaj9 | Fm9 Bb13 | Em7 A7b9 | Dm9 G13',
      mel: 'r/1 G4/1 E5/2 | D5/2 B4/1 G#4/1 | C5/3 r/1 | r/1 Bb4/1 D5/1 A4/1 | E5/3 C5/1 | Eb5/2 D5/1 G4/1 | B4/2 C#5/1 Bb4/1 | A4/2 r/2' },
    B: { ch: 'Fmaj9 | Em7 A7b9 | Dm9 | Db7#11 | Cmaj9 | Abmaj7 | Dm9 G13 | C6',
      mel: 'r/1 C5/1 A5/1.5 G5/.5 | E5/2 C#5/1 r/1 | r/1 A4/1 F5/1.5 E5/.5 | F5/1 Eb5/1 B4/2 | D5/1 B4/1 G4/2 | r/1 Eb4/1 C5/1.5 Bb4/.5 | A4/2 B4/1 E5/1 | D5/1 C5/2 r/1' },
    C: { ch: 'Am9 | Fmaj9 | Am9 | E7b9 | Am9 | Fmaj9 | Dm9 | G13', mel: '' } },
  { name: 'The Procession', keys: [3, 3, 5, 0], bpm: 74, swing: 0.5, minor: false, feel: 'march', day: ['clarinet', 'brass', 'piano'], night: ['brass', 'strings', 'vibes'], comp: ['piano', 'keys'], breath: 4, rest: 13,
    A: { ch: 'C | G/B | Am7 | Fadd9 | C/E | Fadd9 | Gsus | G',
      mel: 'G4/1 E5/2 D5/1 | D5/1 B4/1 G4/2 | A4/1 C5/1 G5/1.5 E5/.5 | F5/2 C5/1 r/1 | G4/1 E5/2 D5/1 | C5/1 A4/1 F5/2 | D5/1 C5/1 F5/1 D5/1 | D5/2 B4/1 r/1' },
    B: { ch: 'Abmaj7 | Bb6 | C | Am7 | Fmaj7 | Fm6 | C/G | Gsus G',
      mel: 'C5/1 Eb5/2 C5/1 | D5/1 F5/2 D5/1 | E5/1 G5/2 E5/1 | C5/3 r/1 | A4/1 F5/2 E5/1 | D5/2 C5/1 Ab4/1 | G4/1 E5/2 C5/1 | D5/2 B4/2' },
    C: { ch: 'C | F/C | Cadd9 | F/C | Am7 | Fadd9 | Gsus | G', mel: '' } },
  { name: 'The Duel', keys: [-3, -1, -3, 2], bpm: 104, swing: 0.5, minor: true, feel: 'tango', day: ['pizz', 'clarinet', 'piano'], night: ['piano', 'brass', 'pizz'], comp: ['piano', 'piano'], breath: 2.4, rest: 5,
    A: { ch: 'Cm | Cm7 | Abmaj7 | G7b9 | Cm | Fm6 | Dm7b5 | G7b9',
      mel: 'G4/1 Eb5/1.5 D5/.5 C5/1 | G4/2 r/2 | Ab4/1 Eb5/1.5 C5/.5 Bb4/1 | B4/2 r/2 | C5/1 G5/1.5 F5/.5 Eb5/1 | D5/2 C5/1 Ab4/1 | F4/1 Ab4/1 C5/1 F5/1 | D5/1 B4/1 G4/1 r/1' },
    B: { ch: 'Fm9 | Bb13 | Ebmaj7 | Abmaj7 | Dm7b5 | G7b9 | Cm | Cm7',
      mel: 'r/1 C5/1 Ab4/1.5 G4/.5 | D5/2 Bb4/1 r/1 | r/1 Bb4/1 G4/1.5 F4/.5 | C5/2 Eb5/1 r/1 | F5/1.5 D5/.5 C5/1 Ab4/1 | B4/1 D5/1 F5/1 r/1 | Eb5/1 D5/1 C5/2 | r/4' },
    C: { ch: 'Cm | Fm6 | Cm | G7b9 | Cm | Fm6 | Dm7b5 | G7b9', mel: '' } },
]
/** One signature per mogul: who plays it, how fast, and the tune. E and A bend flat when the song is in minor. */
export const LEITMOTIFS: { inst: string; bpm: number; tune: string; second?: number }[] = [
  { inst: 'clarinet', bpm: 92, tune: 'G4/.67 A4/.33 C5/.67 A4/.33 G4/1 E4/1.5' }, // Nonna Pia: a kitchen lilt
  { inst: 'brass', bpm: 84, tune: 'C3/.4 r/.6 C3/.4 r/.6 C3/.5 D3/.5 G2/1.6' }, // Bruno Kladd: boots
  { inst: 'pizz', bpm: 112, tune: 'E5/.5 G5/.5 E5/.5 r/.5 C5/.5 E5/.5 C5/1', second: 0.5 }, // the Vale Twins: one finishes the other
  { inst: 'strings', bpm: 76, tune: 'E4/1.5 C5/1 B4/.5 A4/1.25 G4/1.75' }, // Odile Marchetti: a cello at the good table
  { inst: 'pizz', bpm: 100, tune: 'G3/.25 G3/.25 r/.5 C4/.25 D4/.25 E4/.5 G4/.5 r/.5 F4/.5 D4/1' }, // Cass Orlov: on tiptoe
  { inst: 'brass', bpm: 60, tune: 'C4/1.5 B3/.5 E4/1 D4/1 G3/2' }, // Mr. Sable: no hurry at all
  { inst: 'vibes', bpm: 88, tune: 'C5/1 E4/1.5 F4/.5 G4/2' }, // Ida Quill: your own motif, upside down
  { inst: 'brass', bpm: 88, tune: 'G3/.5 C4/.5 F4/1 E4/.5 D4/.5 G4/2' }, // the champion
]
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const pcOf = (s: string): number => LETTER[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0)
export const QUALITY: Record<string, number[]> = { // what the hands play; the bass has the root
  '': [0, 4, 7], add9: [0, 4, 7, 2], '6': [4, 7, 9, 2], maj7: [4, 7, 11, 2], maj9: [4, 7, 11, 2], m: [0, 3, 7], m7: [3, 7, 10, 0], m9: [3, 7, 10, 2], m6: [3, 7, 9, 0],
  '9': [4, 10, 2, 7], '13': [4, 10, 2, 9], '7b9': [4, 10, 1, 7], '7#11': [4, 10, 6, 2], sus: [5, 10, 2, 7], dim7: [0, 3, 6, 9], m7b5: [3, 6, 10, 0],
}
export interface Chord { root: number; bass: number; pcs: number[]; beat: number; beats: number }
export interface Note { b: number; m: number; d: number }
export function parseChords(text: string): Chord[][] {
  return text.split('|').map(bar => { const w = bar.trim().split(/\s+/); return w.map((c, i) => {
    const x = /^([A-G][b#]?)([^/]*)(?:\/([A-G][b#]?))?$/.exec(c), q = x && QUALITY[x[2]]
    if (!x || !q) throw new Error('chord ' + c)
    const root = mod12(pcOf(x[1]))
    return { root, bass: x[3] ? mod12(pcOf(x[3])) : root, pcs: q.map(p => (p + root) % 12), beat: i * 4 / w.length, beats: 4 / w.length }
  }) })
}
export function parseTune(text: string): Note[][] {
  return text.split('|').map(bar => { let b = 0; const out: Note[] = []; for (const w of bar.trim().split(/\s+/)) {
    if (!w) continue
    const [n, len] = w.split('/'), d = +len
    if (n !== 'r') out.push({ b, m: pcOf(n) + 12 * (+n.slice(-1) + 1), d })
    b += d
  } return out })
}
const songCache = new Map<Section, { ch: Chord[][]; mel: Note[][] }>()
function parsed(s: Section): { ch: Chord[][]; mel: Note[][] } { let x = songCache.get(s); if (!x) songCache.set(s, x = { ch: parseChords(s.ch), mel: s.mel ? parseTune(s.mel) : [] }); return x }

// ---------- the band ----------
interface Ev { t: number; inst: string; m: number; d: number; v: number; role: string; pcs: number[]; late?: boolean }
interface Voice { t0: number; off: number; t1: number; log: NoteLog | null; g: GainNode; src: AudioBufferSourceNode; rank: number }
interface Strip { dry: GainNode; send: GainNode }
interface Plan { lead: string; tune: 'full' | 'front' | 'back' | 'riff' | 'none'; trade: string; octave: number; comp: string; pattern: number; arc: number; shine: boolean }
const MUSIC_VOICES = 15, SFX_VOICES = 9
// The mix, by role: the tune sits a few decibels clear of everything.
const LEVEL: Record<string, number> = { tune: 1.32, motif: 1.15, bass: 0.86, comp: 0.84, counter: 1, pad: 0.62, drum: 1.4, glint: 1 }
const RANK: Record<string, number> = { tune: 5, motif: 6, bass: 4, comp: 2, counter: 3, pad: 1, drum: 2, glint: 1 }
export const DEFAULT_MOOD: Mood = { era: 1, mogul: 0, lead: 0, heat: 0, wealth: 0, night: 0, duel: false, title: false }

export class Band {
  ctx: BaseAudioContext
  mood: Mood = { ...DEFAULT_MOOD }
  log: NoteLog[] | null = null
  clock: (() => number) | null = null // tests drive time themselves
  playing = true
  key = 5
  song: Song = SONGS[1]
  master: GainNode; musicVol: GainNode; sfxVol: GainNode
  private duckG: GainNode; private tone: BiquadFilterNode; private room: ConvolverNode; private wobble: GainNode
  private strips = new Map<string, Strip>()
  private samples = new Map<string, { buf: AudioBuffer; root: number; loop: boolean }>()
  private noiseBuf: AudioBuffer | null = null
  private voices: Voice[][] = [[], []]
  private queue: Ev[] = []
  private wanted: string[] = []; private spare: string[] = [] // samples to prepare: the music's first, then likely effects
  private rnd: () => number
  private next = -1 // when the next bar starts
  private last = 0 // start time of the latest note already handed to the audio thread
  private order: ('A' | 'B' | 'C')[] = []
  private sec: 'A' | 'B' | 'C' | null = null
  private bar = 0; private plan: Plan | null = null; private turn = 0; private cycles = 0
  private hand: number[] = []; private low = 36; private breath = 0
  private under: { t: number; pcs: number[] }[] = []
  private cue = false // the rival did something: let them be heard in the next gap
  private taps: number[] = []; private lastAt: Record<string, number> = {}

  constructor(ctx: BaseAudioContext, out: AudioNode, seed: number) {
    this.ctx = ctx; this.rnd = dice(seed)
    const gain = (v: number, to: AudioNode): GainNode => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g }
    // last in line: a limiter that normally sleeps, then the volume knob
    this.master = gain(1, out)
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -5; limit.knee.value = 3; limit.ratio.value = 18; limit.attack.value = 0.002; limit.release.value = 0.12
    limit.connect(gain(0.8, this.master)) // gives back the make-up gain browsers add
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -22; glue.knee.value = 14; glue.ratio.value = 2.2; glue.attack.value = 0.02; glue.release.value = 0.35
    glue.connect(limit)
    this.sfxVol = gain(1.2, limit); this.musicVol = gain(1, glue)
    this.duckG = gain(1, this.musicVol)
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 9000; this.tone.Q.value = 0.4; this.tone.connect(this.duckG)
    this.room = ctx.createConvolver(); this.room.buffer = this.hall(); this.room.connect(gain(0.5, this.musicVol))
    const lfo = ctx.createOscillator(); lfo.frequency.value = 4.9; this.wobble = ctx.createGain(); this.wobble.gain.value = 1; lfo.connect(this.wobble); lfo.start()
  }
  get now(): number { return this.clock ? this.clock() : this.ctx.currentTime }

  /** A small hall: a few early walls, then noise that darkens as it dies. */
  private hall(): AudioBuffer {
    const sr = this.ctx.sampleRate, n = (2.3 * sr) | 0, buf = this.ctx.createBuffer(2, n, sr), rnd = dice(77)
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c), pre = (0.017 * sr) | 0; let lp = 0, hp = 0
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr, k = 0.5 * Math.exp(-t * 1.6) + 0.05
        lp += (rnd() * 2 - 1 - lp) * k * (48000 / sr); hp += (lp - hp) * 0.02
        d[i] = (lp - hp) * Math.exp(-t * 3) * Math.min(1, t / 0.03)
      }
      for (let e = 0; e < 5; e++) d[((0.011 + 0.0093 * e + 0.004 * rnd()) * sr) | 0] += (rnd() < 0.5 ? -1 : 1) * 0.35 / (1 + e)
    }
    return buf
  }
  private strip(name: string, bus: number): Strip {
    const id = name + bus; let s = this.strips.get(id); if (s) return s
    const ins = INST[name], ctx = this.ctx, dry = ctx.createGain(), send = ctx.createGain()
    dry.gain.value = ins ? ins.gain : 1; send.gain.value = ins ? ins.send : 0.2
    let tail: AudioNode = dry
    if (ctx.createStereoPanner && ins && ins.pan) { const p = ctx.createStereoPanner(); p.pan.value = ins.pan; dry.connect(p); tail = p }
    tail.connect(bus ? this.sfxVol : this.tone); tail.connect(send); send.connect(this.room)
    s = { dry, send }; this.strips.set(id, s); return s
  }
  private rootFor(name: string, m: number): number { const i = INST[name]; return i.step === 99 ? 60 : clamp(i.lo + Math.round((m - i.lo) / i.step) * i.step, i.lo, i.hi) }
  private sample(name: string, root: number): { buf: AudioBuffer; root: number; loop: boolean } {
    const id = name + root; let s = this.samples.get(id)
    if (s) { this.samples.delete(id); this.samples.set(id, s); return s } // newest last
    const x = makeNote(name, root), buf = this.ctx.createBuffer(1, x.data.length, SR)
    buf.getChannelData(0).set(x.data)
    s = { buf, root: x.root, loop: x.loop }; this.samples.set(id, s)
    if (this.samples.size > 110) for (const k of this.samples.keys()) { this.samples.delete(k); break }
    return s
  }
  /** Ask for a sample ahead of time; warm() makes one per call, so no frame pays for more than one. */
  want(name: string, m: number, list = this.wanted): void { const id = name + this.rootFor(name, m); if (!this.samples.has(id) && !list.includes(id)) list.push(id) }
  warm(): boolean {
    const id = this.wanted.shift() || this.spare.shift(); if (!id) return false
    if (this.samples.has(id)) return true
    const x = /^([a-z]+)(\d+)$/.exec(id)!; this.sample(x[1], +x[2]); return this.wanted.length + this.spare.length > 0
  }
  get cached(): number { let n = 0; for (const s of this.samples.values()) n += s.buf.length * 4; return n }

  /** Room for one more voice from t to end, made if need be by ending something that matters less. */
  private room4(bus: number, t: number, end: number, rank: number): boolean {
    const now = this.now, all = this.voices[bus] = this.voices[bus].filter(v => v.t1 > now), cap = bus ? (t < this.stage ? 12 : SFX_VOICES) : MUSIC_VOICES
    const at = (x: number): Voice[] => all.filter(v => v.t0 <= x && v.t1 > x), live = at(t)
    if (bus) for (const v of all) if (v.t0 > t && v.t0 < end && at(v.t0).length >= cap) return false // a big moment ahead has the seats
    if (live.length < cap) return true
    let out: Voice | null = null, low = 99
    for (const v of live) if (v.t0 < t - 0.05) { const r = v.off <= t ? 0 : v.rank; if (!out || r < low || (r === low && v.t0 < out.t0)) { out = v; low = r } } // fading tails go first
    if (!out || low > rank) return false
    out.g.gain.setTargetAtTime(0, t - 0.03, 0.008); out.t1 = t; if (out.log) out.log.end = t; try { out.src.stop(t + 0.03) } catch { /* already over */ }
    return true
  }
  private enter(bus: number, src: AudioBufferSourceNode, g: GainNode, t0: number, off: number, t1: number, rank: number, nodes: AudioNode[], log: NoteLog): void {
    this.voices[bus].push({ t0, off, t1, g, src, rank, log: this.log ? log : null }); src.stop(t1); if (this.log) this.log.push(log)
    src.onended = () => { src.disconnect(); for (const n of nodes) n.disconnect() }
  }
  private play(name: string, m: number, t: number, d: number, v: number, bus: number, role: string, pcs: number[], pan = 0): void {
    const ins = INST[name], ctx = this.ctx, rank = bus ? Math.round(v * 5) : RANK[role]
    if (v <= 0 || !this.room4(bus, t, t + d + ins.release * 5, rank)) return
    const s = this.sample(name, this.rootFor(name, m)), rate = ins.step === 99 ? 1 : Math.pow(2, (m - s.root) / 12)
    const src = ctx.createBufferSource(); src.buffer = s.buf; src.playbackRate.value = rate
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.3; const top = Math.min(ins.bright * (0.35 + 0.9 * v) + hz(m) * (ins.step === 99 ? 0 : 0.8), ctx.sampleRate * 0.45)
    const g = ctx.createGain(), nodes: AudioNode[] = [f, g]
    src.connect(f); f.connect(g)
    let len = s.buf.duration / rate, att = 0.001
    if (s.loop) {
      att = Math.min(ins.attack!, d * 0.6, bus ? 0.13 : 1) * (v < 0.4 ? 1.3 : 1); len = d + ins.release * 5
      src.loop = true
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.setTargetAtTime(v * 0.86, t + att, 0.6)
      f.frequency.setValueAtTime(top * 0.5, t); f.frequency.linearRampToValueAtTime(top, t + att * 1.8)
      if (name !== 'strings' && d > 0.7) { const w = ctx.createGain(); w.gain.setValueAtTime(0, t); w.gain.setValueAtTime(0, t + 0.35); w.gain.linearRampToValueAtTime(rate * 0.0035, t + 0.35 + Math.min(0.7, d * 0.5)); this.wobble.connect(w); w.connect(src.playbackRate); nodes.push(w) }
    } else { g.gain.setValueAtTime(v, t); f.frequency.value = top }
    const off = t + Math.max(d, att + 0.01), end = Math.min(t + len, off + ins.release * 5)
    if (s.loop || end < t + len) g.gain.setTargetAtTime(0, off, ins.release)
    let tail: AudioNode = g
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); tail = p; nodes.push(p) }
    tail.connect(this.strip(name, bus).dry)
    src.start(t, s.loop ? this.rnd() * s.buf.duration * 0.9 : 0)
    this.enter(bus, src, g, t, off, end, rank, nodes, { t, d, end, m, inst: name, v, bus, role, pcs })
  }
  /** Air: filtered noise that opens or closes. */
  private air(t: number, d: number, from: number, to: number, q: number, v: number, rise: number, pan = 0): void {
    const ctx = this.ctx; if (!this.room4(1, t, t + d, 1)) return
    if (!this.noiseBuf) { const b = ctx.createBuffer(1, SR * 2, SR), x = b.getChannelData(0), r = dice(5); for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1; this.noiseBuf = b }
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    src.buffer = this.noiseBuf; src.loop = true; f.type = 'bandpass'; f.Q.value = q
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + d)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + rise); g.gain.setTargetAtTime(0, t + rise, (d - rise) / 4)
    src.connect(f); f.connect(g); const nodes: AudioNode[] = [f, g]; let tail: AudioNode = g
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); tail = p; nodes.push(p) }
    tail.connect(this.strip('air', 1).dry); src.start(t, this.rnd() * 1.5); this.enter(1, src, g, t, t + rise, t + d + 0.1, 1, nodes, { t, d, end: t + d + 0.1, m: 0, inst: 'air', v, bus: 1, role: 'air', pcs: [] })
  }

  // ----- composing -----
  private songFor(m: Mood): Song { return m.title ? SONGS[0] : m.duel ? SONGS[5] : SONGS[clamp(Math.round(m.era), 1, 4)] }
  set(m: Mood): void {
    const was = this.mood
    this.mood = { era: +m.era || 1, mogul: clamp(Math.round(m.mogul), 0, 7), lead: Number.isFinite(m.lead) ? clamp(m.lead, -1, 1) : 0, heat: clamp(m.heat), wealth: clamp(m.wealth), night: clamp(m.night), duel: !!m.duel, title: !!m.title }
    if (was.lead > -0.2 && this.mood.lead <= -0.2) this.cue = true // they have just gone ahead
    const song = this.songFor(this.mood)
    if (song !== this.song) { this.song = song; this.flush(this.next < 0 ? 0 : 0.9); this.order = []; this.key = song.keys[0]; this.cycles = 0; this.prewarm() }
    // trouble closes the window; night draws the curtain a little
    const want = 9000 * Math.pow(0.27, this.mood.heat) * (1 - 0.25 * this.mood.night)
    if (Math.abs(want - this.toneAt) > 150) { this.toneAt = want; this.tone.frequency.setTargetAtTime(want, this.now, 1.2) }
  }
  private toneAt = 9000
  /** Forget what is planned but not yet handed over, and begin afresh after a pause. */
  private flush(pause: number): void { this.queue.length = 0; this.sec = null; this.plan = null; this.breath = 0; this.next = Math.max(this.now, this.last) + 0.1 + pause; this.hand = [] }
  /** Clear the stage for a big moment. */
  private hush(sec: number): void {
    const t = this.now, g = this.duckG.gain
    g.setTargetAtTime(0.06, t, 0.09); g.setTargetAtTime(1, t + sec, 0.6)
    for (const v of this.voices[0]) if (v.t1 > t + 0.45) { v.t1 = t + 0.45; if (v.log) v.log.end = v.t1; try { v.src.stop(v.t1) } catch { /* already over */ } }
    this.last = t; this.flush(0); this.next = t + sec + 0.8; this.stage = t + sec
  }
  private stage = 0 // until then the effects have the stage to themselves
  /** Call often. Everything starting before now + ahead goes to the audio thread. */
  pump(ahead = 1.6): void {
    const now = this.now
    if (!this.playing) return
    if (this.next < now) this.next = now + 0.25 // first bar, or back from a long sleep
    while (this.next < now + ahead + 1.2) this.compose()
    let i = 0
    for (; i < this.queue.length && this.queue[i].t < now + ahead; i++) {
      const e = this.queue[i]; if (e.t < now) continue
      if (e.t > now + 0.4 && !this.samples.has(e.inst + this.rootFor(e.inst, e.m))) break // still being made; there is time
      this.play(e.inst, e.m, e.t, e.d, e.v, 0, e.role, e.pcs); this.last = Math.max(this.last, e.t)
    }
    if (i) this.queue.splice(0, i)
  }
  private add(inst: string, m: number, t: number, d: number, v: number, role: string, pcs: number[] = []): void {
    this.queue.push({ inst, m, t: Math.max(this.now + 0.02, t + (this.rnd() - 0.5) * 0.012), d, v: v * LEVEL[role] * (0.93 + 0.14 * this.rnd()), role, pcs }); this.want(inst, m)
  }
  private pick<T>(a: T[]): T { return a[(this.rnd() * a.length) | 0] }
  private secs(beats: number): number { return beats * 60 / (this.song.bpm * (1 - 0.05 * this.mood.night)) }
  /** Beat to seconds within a bar, with the off-beats leaning back when the song swings. */
  private at(b: number): number { const w = Math.floor(b), f = b - w, s = this.song.swing; return this.secs(w + (f <= 0.5 ? f * 2 * s : s + (f - 0.5) * 2 * (1 - s))) }

  private begin(): void {
    const m = this.mood, poor = m.wealth < 0.2
    if (!this.order.length) {
      const forms: ('A' | 'B' | 'C')[][] = [['A', 'B'], ['A', 'C', 'B'], ['C', 'A', 'B'], ['A', 'B', 'C'], ['B', 'A']]
      this.order = m.title ? ['A', 'B'] : this.cycles === 0 ? ['A', 'B'] : this.pick(forms).slice()
      if (this.cycles) { this.key = this.song.keys[this.cycles % this.song.keys.length]; this.prewarm() }
      this.cycles++
    }
    this.sec = this.order.shift()!; this.bar = 0; this.turn++
    const cast = m.night > 0.5 ? this.song.night : this.song.day, r = this.rnd()
    const written = this.sec !== 'C'
    this.plan = {
      lead: cast[(this.turn - 1) % cast.length], trade: cast[this.turn % cast.length], octave: 0, comp: this.song.comp[m.night > 0.5 ? 1 : 0],
      tune: this.cycles <= 1 && written ? 'full' : !written ? (r < 0.65 ? 'riff' : 'none') : r < 0.5 ? 'full' : r < 0.66 ? 'front' : r < 0.82 ? 'back' : poor ? 'none' : 'riff',
      pattern: (this.rnd() * 4) | 0, arc: 0.1 + 0.1 * this.rnd(), shine: this.rnd() < 0.45,
    }
    if (this.rnd() < 0.45) this.plan.trade = this.plan.lead
  }
  private compose(): void {
    const T = this.next, song = this.song, m = this.mood
    if (this.breath > 0) { // the long breath between phrases, where the rival may speak
      const him = !m.title && (this.cue || (m.lead < -0.2 && this.rnd() < 0.25 - 0.6 * m.lead))
      if (him) { this.cue = false; const len = this.motif(T + 0.4, 0.5 + 0.2 * Math.max(0, -m.lead), (i, n, t, d, v) => this.add(i, n, t, d, v, 'motif')); this.breath = Math.max(this.breath, len + 1.6) }
      else if (this.breath > 9 && this.rnd() < 0.6) { const p = [0, 7, 14][(this.rnd() * 3) | 0]; this.add(m.night > 0.5 ? 'vibes' : 'celesta', 72 + mod12(this.key) + p - 12, T + this.breath * 0.55, 2, 0.26, 'glint') }
      this.next = T + this.breath; this.breath = 0; return
    }
    if (!this.sec || !this.plan) this.begin()
    const sec = parsed(song[this.sec!]), plan = this.plan!, bar = this.bar, bars = sec.ch.length, K = this.key
    const up = (p: number[]): number[] => p.map(x => mod12(x + K))
    const nextCh = sec.ch[(bar + 1) % bars][0], chords = sec.ch[bar]
    // prosperity brings players in; trouble sends them home
    const W = clamp(m.wealth * (1 - 0.75 * m.heat) + 0.12 * Math.max(0, m.lead)), calm = m.heat < 0.55
    const swell = 0.88 + plan.arc * Math.sin(Math.PI * (bar + 0.5) / bars), hush = 1 - 0.18 * m.night

    // the tune, or a riff on the city's motif, or nothing
    let line: Note[] = []
    if (plan.tune === 'full' || (plan.tune === 'front' && bar < bars / 2) || (plan.tune === 'back' && bar >= bars / 2)) line = sec.mel[bar] || []
    else if (plan.tune === 'riff' && bar % 4 < 2) line = this.riff(chords, nextCh, bar % 4)
    if (m.heat > 0.7) line = line.filter(n => n.d >= 1)
    const lead = bar % 4 < 2 ? plan.lead : plan.trade, lift = lead === 'vibes' || lead === 'pizz' ? (song.minor && song.feel === 'dig' ? 12 : 0) : 0
    for (const n of line) {
      const c = chords[chords.length > 1 && n.b >= chords[1].beat ? 1 : 0], v = (0.6 + 0.09 * Math.min(2, n.d) + (n.b === 0 ? 0.04 : 0)) * swell * hush
      const loop = INST[lead].loop, d = this.secs(n.d) * (loop ? 0.94 : 1)
      this.add(lead, n.m + K + lift, T + this.at(n.b), d, v * (loop ? 0.88 : 1), 'tune', up(c.pcs))
      if (plan.shine && (W > 0.82 || m.lead > 0.5) && n.d >= 1 && calm && n.m + K + 12 < 96 && !m.title) this.add('celesta', n.m + K + 12, T + this.at(n.b) + 0.012, 0.9, 0.3 * swell, 'tune', up(c.pcs))
    }

    chords.forEach((c, ci) => {
      const t = T + this.at(c.beat), len = this.secs(c.beats), pcs = up(c.pcs), mel = line.filter(n => n.d >= 1 && n.b < c.beat + c.beats && n.b + n.d > c.beat).map(n => mod12(n.m + K))
      this.under.push({ t, pcs: pcs.concat(mod12(c.bass + K)) }); if (this.under.length > 24) this.under.shift()
      this.hand = this.voicing(pcs)
      const clash = (n: number): boolean => mel.some(x => { const d = mod12(x - n); return d === 1 || d === 11 })
      const hand = this.hand.filter(n => !clash(n))
      this.bassLine(c, ci + 1 < chords.length ? chords[ci + 1] : nextCh, T, W, swell, up(c.pcs))
      this.comping(hand, c, T, W, plan, swell * hush, pcs)
      // held strings when there is money, or a low worry when there is trouble
      const grand = song.feel === 'march' ? 0.3 : song.feel === 'free' ? 0 : 0.62
      if (W >= grand && calm && (song.feel !== 'free' || this.sec === 'B' || bar >= 4)) for (const n of this.spread(hand)) this.add('strings', n, t, len * 0.96, (0.3 + 0.2 * W) * swell, 'pad', pcs)
      else if (!calm && ci === 0 && bar % 2 === 0) this.add('strings', 48 + mod12(c.bass + K) - (mod12(c.bass + K) > 6 ? 12 : 0), t, this.secs(6), 0.34 + 0.16 * m.heat, 'pad', pcs)
      // a second voice fills the holes the tune leaves
      if (W > 0.45 && calm && ci === 0 && plan.pattern !== 3 && !m.title) {
        const busy = line.reduce((a, n) => a + n.d, 0), who = lead === 'clarinet' ? 'keys' : m.night > 0.5 ? 'strings' : 'clarinet'
        if (busy <= 2 && hand.length > 1) {
          const b = line.length && line[0].b === 0 ? 2 : 0, a = hand[hand.length - 1], z = hand[hand.length - 2] // guide tones, already sounding in the hand
          this.add(who, a, T + this.at(b + 0.5), this.secs(1.4), 0.42 * swell, 'counter', pcs); if (c.beats === 4) this.add(who, z, T + this.at(b + 2), this.secs(1.6), 0.38 * swell, 'counter', pcs)
        }
      }
    })
    if (calm) this.drums(T, W, bar, plan.pattern)
    this.queue.sort((a, b) => a.t - b.t)
    this.next = T + this.secs(4)
    if (++this.bar >= bars) {
      this.sec = null; this.plan = null
      const k = (0.8 + 0.7 * this.rnd()) * (1.25 - 0.4 * W)
      this.breath = song.breath * k + this.secs(1) + (this.order.length ? 0 : song.rest * k)
    }
  }
  /** Two bars made of the motif: a chord tone, up about a sixth, step down, land on the next chord. */
  private riff(ch: Chord[], nx: Chord, half: number): Note[] {
    const c = ch[0], tones = (p: number[], lo: number, hi: number): number[] => { const o: number[] = []; for (let n = lo; n <= hi; n++) if (p.includes(mod12(n))) o.push(n); return o }
    const near = (a: number[], x: number): number => a.reduce((b, n) => (Math.abs(n - x) < Math.abs(b - x) ? n : b), a[0])
    if (half) { const l = near(tones(c.pcs, 62, 79), 70 + 4 * this.rnd()); return this.rnd() < 0.5 ? [{ b: 0, m: l, d: 3 }] : [{ b: 0, m: l, d: 1.5 }, { b: 2, m: near(tones(c.pcs.filter(p => p !== mod12(l)), 60, 79), l - 3), d: 1 }] }
    if (ch.length > 1) return []
    const a = near(tones(c.pcs, 60, 72), 62 + 6 * this.rnd()), b = near(tones(c.pcs, a + 5, a + 11), a + 9), z = near(tones(c.pcs, b - 7, b - 1), b - 2)
    return this.rnd() < 0.6 ? [{ b: 1, m: a, d: 1 }, { b: 2, m: b, d: 1.5 }, { b: 3.5, m: z, d: 0.5 }] : [{ b: 1.5, m: a, d: 0.5 }, { b: 2, m: b, d: 2 }]
  }
  /** The nearest comfortable shape for these pitch classes: small moves, no mud, no semitone rubs. */
  private voicing(pcs: number[]): number[] {
    const lo = 51, hi = 70, prev = this.hand; let best: number[] = [], cost = 1e9
    const walk = (i: number, got: number[]): void => {
      if (i === pcs.length) {
        const v = got.slice().sort((a, b) => a - b); let c = 0
        for (let j = 1; j < v.length; j++) { const d = v[j] - v[j - 1]; if (d === 1) c += 9; else if (d === 2 && v[j - 1] < 56) c += 3; else if (d > 8) c += 2; for (let i = 0; i < j; i++) if (v[j] - v[i] === 13) c += 14 }
        if (prev.length === v.length) for (let j = 0; j < v.length; j++) c += Math.abs(v[j] - prev[j]); else for (const n of v) c += Math.abs(n - 60) * 0.5
        c += Math.abs(v.reduce((a, b) => a + b, 0) / v.length - 60.5) * 0.8
        if (c < cost) { cost = c; best = v }
        return
      }
      for (let n = lo + mod12(pcs[i] - lo); n <= hi; n += 12) { got.push(n); walk(i + 1, got); got.pop() }
    }
    walk(0, []); return best
  }
  /** Three strings from the hand's shape, opened out by an octave where that makes no rub. */
  private spread(hand: number[]): number[] {
    const out: number[] = []
    for (const n of hand.slice(0, 3)) { const u = n < 58 ? n + 12 : n, bad = (x: number): boolean => hand.concat(out).some(h => { const d = Math.abs(h - x); return d === 1 || d === 11 || d === 13 }); if (!bad(u)) out.push(u); else if (!bad(n)) out.push(n) }
    return out
  }
  private bassLine(c: Chord, nx: Chord, T: number, W: number, swell: number, pcs: number[]): void {
    const feel = this.song.feel, K = this.key, m = this.mood
    const near = (pc: number, to: number): number => { let n = 28 + mod12(pc - 28); if (Math.abs(n + 12 - to) < Math.abs(n - to) && n + 12 <= 46) n += 12; return n }
    const root = near(mod12(c.bass + K), (this.low + 35) / 2), fifth = c.pcs.includes(mod12(c.root + 7)) && c.bass === c.root ? (root + 7 <= 46 ? root + 7 : root - 5) : root
    const put = (b: number, n: number, d: number, v: number) => this.add('bass', n, T + this.at(b), this.secs(d), v * swell, 'bass', pcs)
    this.low = root
    const b = c.beat, half = c.beats < 4
    if (W < 0.07 && feel !== 'free' && feel !== 'tango') { if (this.bar % 2 === 0 || half) this.add('piano', root + 12, T + this.at(b), this.secs(c.beats) * 1.4, 0.36 * swell, 'bass', pcs); return } // one pianist, alone
    if (feel === 'free') { this.add('piano', root + (root < 34 ? 12 : 0), T + this.at(b), this.secs(c.beats) * 1.1, 0.42 * swell, 'bass', pcs); return }
    if (m.heat > 0.55) { put(b, root, c.beats * 0.9, 0.6); return } // trouble: only the floor
    if (feel === 'two') {
      if (W > 0.66 && !half) { // walking: root, a chord tone, the fifth, then a step into the next bar
        const goal = near(mod12(nx.bass + K), root), mid = near(mod12(c.pcs[0] + K), root + 4), step = goal > root ? -2 : 2
        put(0, root, 0.9, 0.72); put(1, mid, 0.85, 0.6); put(2, fifth, 0.9, 0.68); put(3, goal + step, 0.8, 0.56)
      } else { put(b, root, half ? 1.7 : 1.8, 0.7); if (!half && W > 0.2) put(2, fifth, 1.6, 0.58) }
    } else if (feel === 'dig') { put(0, root, 1.3, 0.72); if (W > 0.18) { put(1.5, root, 0.4, 0.5); put(3, fifth, 0.8, 0.58) } }
    else if (feel === 'slow') { put(b, root, c.beats * 0.92, 0.66); if (!half && W > 0.5) put(3, fifth, 0.9, 0.46) }
    else if (feel === 'march') { put(b, root, half ? 1.8 : 1.8, 0.68); if (!half) put(2, W > 0.4 ? fifth : root, 1.6, 0.56) }
    else { put(0, root, 1.2, 0.76); put(1.5, fifth, 0.9, 0.58); put(3, root, 0.8, 0.64) } // tango: 3 + 3 + 2
  }
  private comping(hand: number[], c: Chord, T: number, W: number, plan: Plan, amp: number, pcs: number[]): void {
    const feel = this.song.feel, m = this.mood, who = plan.comp
    const hit = (b: number, d: number, v: number, roll: number, notes = hand) => notes.forEach((n, i) => this.add(who, n, T + this.at(b) + i * roll, this.secs(d), v * amp * (i === notes.length - 1 ? 1.08 : 0.92), 'comp', pcs))
    const b = c.beat, full = c.beats === 4
    if (m.heat > 0.55) { if (this.bar % 2 === 0 && b === 0) hit(0, 3, 0.36, 0.03, hand.slice(0, 2)); return }
    if (feel === 'free') { hand.forEach((n, i) => { this.add(who, n, T + this.at(b + 0.5 * i + (this.bar % 2 ? 0 : 0.5)), this.secs(2.8), 0.36 * amp, 'comp', pcs) }); return }
    if (W < 0.28) { if (this.bar % 2 === 0 || !full) hit(b, full ? 3.2 : 1.8, 0.38, 0.018, hand.slice(0, 2)); return } // two fingers
    if (feel === 'two') {
      const p = full ? [[[0, 1.4], [2.5, 0.9]], [[1.5, 1.6]], [[0, 0.4], [1.5, 1.8]], [[1, 0.35], [3, 0.35]]][plan.pattern] : [[b + 0.5, 1.2]]
      for (const [x, d] of p) hit(x, d, 0.42, 0.009)
    } else if (feel === 'dig') { // the pump: a broken chord on plucked strings, with holes
      const open = !hand.some(a => hand.some(b => Math.abs(a + 12 - b) === 1 || Math.abs(a + 12 - b) === 13))
      const o = [[0, 2, 1, -1, 2, 1, -1, 0], [0, -1, 1, 2, -1, 1, 2, -1], [-1, 0, -1, 1, -1, 2, -1, 1], [0, 1, 2, -1, -1, -1, 2, 1]][plan.pattern]
      if (W > 0.4) o.forEach((k, i) => { if (k >= 0 && hand.length) this.add('pizz', hand[k % hand.length] + (i > 4 && open ? 12 : 0), T + this.at(i / 2), 0.3, (i % 4 ? 0.36 : 0.46) * amp, 'comp', pcs) })
      if (this.bar % 2 === 0 || W > 0.6) hit(0, 3.4, 0.34, 0.02)
    } else if (feel === 'slow') { hit(b, full ? 3.6 : 1.9, 0.44, 0.034); if (full && plan.pattern === 1 && W > 0.4) hit(2.5, 1.2, 0.3, 0.02, hand.slice(1)) }
    else if (feel === 'march') { // the bells and the footsteps
      if (full && plan.pattern < 2) hand.concat(hand.length ? hand[Math.abs(hand[0] + 12 - hand[hand.length - 1]) === 1 ? 1 : 0] + 12 : []).forEach((n, i) => this.add(who, n, T + this.at(i < 4 ? i : 3.5), this.secs(1.6), 0.38 * amp, 'comp', pcs)); else hit(b, c.beats * 0.9, 0.42, 0.022)
    } else for (const x of plan.pattern % 2 ? [1, 3] : [1.5, 3]) if (full) hit(x, 0.35, 0.4, 0.005)
  }
  private drums(T: number, W: number, bar: number, pat: number): void {
    const f = this.song.feel; if (f === 'free' || W < (f === 'tango' ? 0.08 : 0.2)) return
    const p = (name: string, b: number, v: number) => this.add(name, 60, T + this.at(b), 1.2, v, 'drum'), hot = W > 0.6
    if (f === 'two') { p('sweep', 0, 0.55); p('sweep', 2, 0.5); if (W > 0.32) { p('tap', 1, 0.42); p('tap', 3, 0.5) } if (hot) { p('ride', 0, 0.4); p('ride', 1.5, 0.28); p('ride', 2, 0.36); if (bar % 4 === 3) p('tap', 3.5, 0.34) } }
    else if (f === 'dig') { p('kick', 0, 0.6); p('wood', 2.5, 0.42); if (hot) { p('wood', 3.5, 0.3); p('sweep', 1, 0.4); p('sweep', 3, 0.4) } if (pat === 2 && bar % 4 === 1) p('tap', 3, 0.4) }
    else if (f === 'slow') { p('sweep', 0, 0.5); p('sweep', 1, 0.4); p('sweep', 2, 0.48); p('sweep', 3, 0.4); if (W > 0.45) p('tap', 3, 0.3); if (hot && bar % 2 === 0) p('ride', 0, 0.42) }
    else if (f === 'march') { if (bar % 2 === 0) this.add('timp', 36 + mod12(this.key), T, 1.4, 0.5 + 0.2 * W, 'drum'); if (W > 0.35) { p('tap', 0, 0.42); p('tap', 1, 0.3); p('tap', 2, 0.4); p('tap', 3, 0.3); if (hot) { p('tap', 2.5, 0.2); p('tap', 3.5, 0.24) } } }
    else { p('kick', 0, 0.6); p('wood', 1.5, 0.4); p('tap', 3, 0.44); if (hot || bar % 4 === 3) p('tap', 3.5, 0.3) }
  }
  /** The rival's signature, in the present key. Returns its length in seconds. */
  private motif(t: number, v: number, put: (inst: string, m: number, t: number, d: number, v: number) => void, slow = 1, only = 99): number {
    const L = LEITMOTIFS[this.mood.mogul], beat = 60 / L.bpm * slow, minor = this.song.minor
    const bend = (m: number): number => (minor && (m % 12 === 4 || m % 12 === 9) ? m - 1 : m)
    let shift = this.key; if (shift > 5) shift -= 12
    const notes = parseTune(L.tune)[0].slice(0, only); let end = 0
    for (const n of notes) {
      const d = n.d * beat * (INST[L.inst].loop ? 0.93 : 1); put(L.inst, bend(n.m) + shift, t + n.b * beat, d, v); end = Math.max(end, (n.b + n.d) * beat)
      if (L.second) { const third = bend(n.m % 12 === 4 || n.m % 12 === 9 || n.m % 12 === 11 ? n.m - 4 : n.m - 3); put('celesta', (n.m % 12 === 0 ? bend(n.m - 3) : third) + shift, t + (n.b + L.second / 2) * beat, d, v * 0.7) }
    }
    return end
  }

  // ----- effects -----
  /** Pentatonic steps of the present key that sit well on the chord sounding now, low to high. */
  rungs(lo: number, hi: number): number[] {
    const now = this.now, scale = (this.song.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]).map(p => mod12(p + this.key))
    let pcs: number[] = []; for (const u of this.under) if (u.t <= now + 0.05 && u.t > now - 5) pcs = u.pcs
    let ok = scale.filter(p => !pcs.some(c => { const d = mod12(p - c); return d === 1 || d === 11 })); if (ok.length < 3) ok = pcs
    const out: number[] = []; for (let n = lo; n <= hi; n++) if (ok.includes(mod12(n))) out.push(n)
    return out
  }
  sfx(name: string, o: SfxOpts = {}): void {
    const t = this.now + 0.004, G = clamp(o.gain ?? 1, 0, 1.5), pan = o.pan || 0, pitch = o.pitch ?? 0
    const gap = name === 'collect' ? 0.03 : name === 'tick' ? 0.04 : 0.06
    if (t - (this.lastAt[name] ?? -9) < gap) return
    this.lastAt[name] = t
    const minor = this.song.minor, third = minor ? 3 : 4, k = 60 + mod12(this.key) - (mod12(this.key) > 7 ? 12 : 0) // the tonic near middle C
    const todo: [number, () => void][] = [] // played in order of time, so the voice limit sees them as they fall
    const mine = (inst: string, m: number, at: number, d: number, v: number) => { todo.push([at, () => this.play(inst, m, at, d, v, 1, name, [], pan)]) }
    const n = (inst: string, m: number, dt: number, d: number, v: number) => mine(inst, m, t + dt, d, v * G)
    const z = (dt: number, d: number, f0: number, f1: number, q: number, v: number, rise = 0.008) => { todo.push([t + dt, () => this.air(t + dt, d, f0, f1, q, v * G, rise, pan)]) }
    const rung = (x: number, lo = 67, hi = 96): number => { const r = this.rungs(lo, hi); return r[clamp(Math.round(x * (r.length - 1)), 0, r.length - 1)] ?? k + 12 }
    switch (name) {
      case 'collect': { // busy hands get quieter coins, so a flurry shimmers instead of hammering
        this.taps = this.taps.filter(x => x > t - 0.6); this.taps.push(t)
        n('coin', rung(clamp(pitch)), 0, 0.26, 0.62 / (1 + 0.09 * (this.taps.length - 1))); break
      }
      case 'build': n('wood', 60, 0, 0.1, 0.8); n('timp', k - 12 - (k > 62 ? 12 : 0), 0.01, 0.35, 0.5); n('piano', rung(0, k, k + 9), 0.03, 0.4, 0.5); n('piano', rung(0.6, k, k + 14), 0.13, 0.7, 0.55); break
      case 'upgrade': n('pizz', rung(clamp(pitch) * 0.8, 64, 86), 0, 0.2, 0.85); n('celesta', rung(clamp(pitch) * 0.8 + 0.2, 69, 91), 0.06, 0.4, 0.62); break
      case 'tier': [0, 7, 12 + third].forEach((x, i) => n('strings', k - 12 + x, 0.012 * i, 1.1, 0.62)); n('piano', k - 12, 0, 1.2, 0.5);[0, 7, 12, 12 + third, 19].forEach((x, i) => n(i < 3 ? 'keys' : 'celesta', k + x, 0.05 + 0.1 * i, 0.9, 0.4 + 0.03 * i)); break
      case 'unlock': n('wood', 60, 0, 0.1, 0.6); [0, third, 7, 14].forEach((x, i) => n('vibes', k + 12 + x, 0.05 + 0.085 * i, i === 3 ? 1.2 : 0.35, 0.5)); break
      case 'runner': [0, 0.09, 0.17].forEach((dt, i) => n('tap', 60, dt, 0.1, 0.5 - 0.1 * i)); n('pizz', rung(0.2, 60, 79), 0, 0.15, 0.5); n('pizz', rung(0.45, 60, 79), 0.17, 0.2, 0.5); break
      case 'card': z(0, 0.09, 2200, 5200, 1.2, 0.34, 0.004); n('wood', 60, 0.045, 0.05, 0.42); break
      case 'bid': // pitch below zero: it is the rival's bid, and you hear whose
        n('wood', 60, 0, 0.1, 1); n('wood', 60, 0.13, 0.1, 0.7)
        if (pitch < 0) { this.motif(t + 0.24, 0.6 * G, mine, 1, 4); this.cue = true } else { n('pizz', k - 5, 0.02, 0.2, 0.6); n('pizz', k, 0.15, 0.3, 0.65) }
        break
      case 'take': n('timp', k - 12 - (k > 62 ? 12 : 0), 0, 0.5, 0.42); n('brass', k - 5, 0, 0.16, 0.6); n('brass', k, 0.18, 0.6, 0.7); [third, 7, 12].forEach(x => n('piano', k + x, 0.18, 0.9, 0.48)); break
      case 'lost': this.cue = true; n('piano', k - 12, 0, 0.9, 0.5); n('brass', k + third, 0, 0.26, 0.5); n('brass', k + 2, 0.3, 0.26, 0.46); n('brass', k - (minor ? 0 : 3), 0.6, 0.8, 0.44); break
      case 'fire': z(0, 0.9, 900, 380, 0.7, 0.32, 0.02); for (let i = 0; i < 4; i++) z(0.04 + 0.15 * i + 0.06 * this.rnd(), 0.05, 2600 + 1800 * this.rnd(), 1800, 2.5, 0.42, 0.002); n('strings', k - 12, 0, 0.7, 0.55); n('strings', k - 9, 0, 0.7, 0.45); break
      case 'calm': z(0, 0.7, 2600, 420, 0.6, 0.22, 0.025); n('keys', rung(0.7, 62, 79), 0.02, 0.5, 0.42); n('keys', rung(0.3, 62, 79), 0.2, 0.9, 0.42); break
      case 'event': [7, 12, 14].forEach((x, i) => n('vibes', k + x, 0.13 * i, i === 2 ? 1.3 : 0.5, 0.56)); break
      case 'letter': z(0, 0.16, 1500, 3800, 0.8, 0.26, 0.02); z(0.14, 0.14, 3200, 1700, 0.8, 0.2, 0.02); n('piano', k + 7, 0.02, 0.5, 0.4); n('piano', k + 12 + (minor ? 3 : 2), 0.2, 1, 0.42); break
      case 'lamp': n('celesta', k + 24, 0, 0.8, 0.4); n('strings', k, 0.05, 0.9, 0.4); n('strings', k + 7, 0.05, 0.9, 0.34); break
      case 'tunnel': z(0, 1.6, 150, 90, 0.7, 0.9, 0.12); n('timp', k - 12 - (k > 62 ? 12 : 0), 0, 0.8, 0.6); n('clarinet', k - 12, 0.1, 1, 0.42); [0.45, 0.8, 1.1].forEach((dt, i) => n('wood', 60, dt, 0.1, 0.45 / (i + 1))); break
      case 'page': z(0, 0.2, 1300, 3400, 0.7, 0.24, 0.05); break
      case 'open': z(0, 0.12, 900, 2400, 0.8, 0.16, 0.03); n('keys', rung(0.4, 64, 79), 0, 0.25, 0.32); n('keys', rung(0.7, 64, 79), 0.055, 0.35, 0.3); break
      case 'close': z(0, 0.12, 2200, 800, 0.8, 0.14, 0.02); n('keys', rung(0.7, 62, 77), 0, 0.2, 0.28); n('keys', rung(0.35, 62, 77), 0.055, 0.3, 0.28); break
      case 'deny': n('pizz', k - 12, 0, 0.09, 0.8); n('pizz', k - 12, 0.11, 0.09, 0.66); break
      case 'tick': n('wood', 60, 0, 0.03, 0.34); break
      case 'headline': n('tap', 60, 0, 0.1, 0.8); n('tap', 60, 0.1, 0.1, 0.6); [-5, 0, third, 7].forEach(x => { n('brass', k + x, 0.1, 0.16, 0.5) }); n('brass', k + 12, 0.36, 0.42, 0.62); break
      case 'arrive': { this.hush(4.6); n('timp', k - 24 + (k < 60 ? 12 : 0), 0, 1.6, 0.6); n('strings', k - 12, 0, 3.6, 0.4); n('strings', k - 5, 0, 3.6, 0.32); this.motif(t + 0.02, 0.85 * G, mine); break }
      case 'defeat': { // the signature sags, then the city resolves without them
        this.hush(6.2); const len = Math.min(3.4, this.motif(t, 0.6 * G, (i, m, at, d, v) => { if (at < t + 3.2) mine(i, m - 12 < 40 ? m : m - 12, at, d, v) }, 1.15)); n('piano', k - 12, 0, 1.4, 0.5)
        const a = Math.max(1.6, len + 0.1);[-12, 0, 4, 7].forEach((x, i) => n('strings', k + x, a, 1.9, 0.46 - 0.03 * i)); n('timp', k - 12 - (k > 62 ? 12 : 0), a, 1.4, 0.55); [7, 16, 14, 12].forEach((x, i) => n('piano', k + x, a + [0, 0.3, 0.75, 0.95][i], i === 3 ? 1.6 : 0.5, 0.58)); break
      }
      case 'win': this.hush(4.6); n('piano', k - 7, 0, 0.6, 0.55); n('timp', k - 12 - (k > 62 ? 12 : 0), 0, 0.4, 0.45); [[5, 9, 12], [7, 11, 14], [7, 12, 16]].forEach((c, i) => c.forEach(x => n('strings', k - 12 + x, [0, 0.62, 1.24][i], i === 2 ? 2 : 0.56, 0.5))); [7, 16, 14, 12].forEach((x, i) => n('brass', k + x, 1.24 + [0, 0.3, 0.82, 1.02][i], [0.27, 0.48, 0.18, 1.3][i], 0.56)); n('piano', k - 12, 1.24, 2, 0.6); n('celesta', k + 24, 1.24, 1, 0.4); n('timp', k - 12 - (k > 62 ? 12 : 0), 1.24, 1.2, 0.6); break
      case 'lose': this.hush(4.6); n('piano', k - 7, 0, 1, 0.45); [[5, 8, 12], [3, 7, 12]].forEach((c, i) => c.forEach(x => n('strings', k - 12 + x, 1.1 * i, i ? 2 : 1.05, 0.48))); [7, 3, 2, 0].forEach((x, i) => n('clarinet', k + x, [0, 0.55, 1.1, 1.6][i], [0.5, 0.5, 0.45, 1.5][i], 0.5)); n('piano', k - 12, 1.1, 2, 0.5); break
      case 'era': { // six seconds: the ground, the whole motif, the lights coming on
        this.hush(6)
        const root = k - 12 - (k > 62 ? 12 : 0); [0, 0.5, 0.9, 1.2, 1.42].forEach((dt, i) => n('timp', root, dt, 0.5, 0.36 + 0.07 * i))
        ;[[0, 7, 16], [5, 9, 17], [0, 7, 16]].forEach((c, i) => c.forEach(x => n('strings', k - 12 + x, [0, 1.66, 3.3][i], [1.6, 1.6, 2.3][i], 0.5)))
        ;[7, 16, 14, 12].forEach((x, i) => n('brass', k + x, [0.04, 0.55, 1.45, 1.66][i], [0.48, 0.86, 0.2, 1.1][i], 0.62))
        ;[12, 19, 24, 28, 31].forEach((x, i) => n('celesta', k + x, 3.3 + 0.13 * i, 1.4, 0.46)); n('piano', k - 12, 3.3, 2.2, 0.62); n('piano', k + 4, 3.3, 2.2, 0.5); n('timp', root, 3.3, 1.8, 0.7); break
      }
    }
    todo.sort((a, b) => a[0] - b[0]).forEach(x => x[1]())
  }
  /** Samples the effects reach for, made in idle moments whenever the key moves. */
  prewarm(): void {
    const w = (name: string, ms: number[]) => { for (const m of ms) this.want(name, m, this.spare) }, k = 60 + mod12(this.key) - (mod12(this.key) > 7 ? 12 : 0), third = this.song.minor ? 3 : 4
    this.spare.length = 0
    w('wood', [60]); w('tap', [60]); w('coin', this.rungs(67, 96)); w('piano', [k - 12, k, k + third, k + 7, k + 12]); w('pizz', [k - 12, k, k + 7, k + 12]); w('keys', [k, k + 7, k + 12]); w('celesta', [k + 12, k + 12 + third, k + 19, k + 24])
    w('strings', [k - 12, k - 5, k, k + 4, k + 7]); w('brass', [k - 5, k, k + third, k + 7, k + 12, k + 16]); w('timp', [k - 12 - (k > 62 ? 12 : 0)]); w('vibes', [k + 7, k + 12, k + 19]); w(LEITMOTIFS[this.mood.mogul].inst, [k - 5, k, k + 4, k + 7])
  }
}

// ---------- the game's door ----------
export class CityAudio {
  private ctx: AudioContext | null = null
  private band: Band | null = null
  private mood: Mood = { ...DEFAULT_MOOD }
  private wantMusic = true; private wantSfx = true; private vol = 0.8
  private held = false // the game asked for quiet; only resume() lifts it
  private timer: ReturnType<typeof setTimeout> | 0 = 0
  private seenAt = 0; private seenWall = 0; private stuck = false
  private wired = false; private seed: number
  constructor(seed = (Date.now() / 1000) | 0) { this.seed = seed }

  /** Call inside a tap or key press. Cheap when already running, so call it on every one if you like. */
  unlock(): void {
    try {
      if (this.ctx && (this.stuck || this.ctx.state === 'closed')) { this.ctx.close().catch(() => {}); this.ctx = null; this.band = null; this.stuck = false }
      if (!this.ctx) {
        const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext; navigator?: { audioSession?: { type: string } } }
        const Make = g.AudioContext || g.webkitAudioContext; if (!Make) return
        try { if (g.navigator?.audioSession) g.navigator.audioSession.type = 'ambient' } catch { /* older iOS */ } // plays along with the owner's own music
        this.ctx = new Make({ latencyHint: 'interactive' }); this.band = new Band(this.ctx, this.ctx.destination, this.seed++)
        this.band.set(this.mood); this.band.prewarm(); this.levels(0.01)
        const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(0) // what iOS wants to see
        this.ctx.onstatechange = () => this.loop()
      }
      this.wire(); this.wake()
    } catch { /* no sound is better than no game */ }
  }
  set(m: Mood): void { this.mood = { ...m }; this.band?.set(this.mood) }
  sfx(name: string, o?: SfxOpts): void { if (this.wantSfx && !this.held && this.band && (this.ctx!.state === 'running' || Date.now() - this.woke < 400)) this.band.sfx(name, o) }
  music(on: boolean): void { this.wantMusic = on; this.levels(on ? 1 : 0.25) }
  effects(on: boolean): void { this.wantSfx = on; this.levels(0.05) }
  volume(v: number): void { this.vol = clamp(v); this.levels(0.05) }
  suspend(): void { this.held = true; this.ctx?.suspend().catch(() => {}); this.loop() }
  resume(): void { this.held = false; this.wake() }

  private levels(ease: number): void {
    const b = this.band, t = this.ctx?.currentTime ?? 0; if (!b) return
    b.master.gain.setTargetAtTime(this.vol * this.vol * 1.25, t, 0.04); b.musicVol.gain.setTargetAtTime(this.wantMusic ? 1 : 0, t, ease); b.sfxVol.gain.setTargetAtTime(this.wantSfx ? 1.2 : 0, t, ease)
    b.playing = this.wantMusic
  }
  private hidden(): boolean { return typeof document !== 'undefined' && document.hidden }
  private woke = 0 // the very first tap may ask for a sound before the context has started
  private wake(): void { if (this.held || !this.ctx || this.hidden()) return; if (this.ctx.state !== 'running') { this.woke = Date.now(); this.ctx.resume().catch(() => {}) } this.loop() }
  private wire(): void {
    if (this.wired || typeof document === 'undefined') return
    this.wired = true
    // Hidden: the context's own clock stops, so the score picks up mid-bar on return. A call or Siri leaves the context
    // interrupted; the next touch wakes it.
    document.addEventListener('visibilitychange', () => { if (this.hidden()) this.ctx?.suspend().catch(() => {}); else this.wake() })
    for (const e of ['touchend', 'pointerup', 'keydown']) document.addEventListener(e, () => { if (this.stuck || (this.ctx && this.ctx.state !== 'running' && !this.held)) this.unlock() }, { passive: true })
  }
  private loop(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = 0 }
    const c = this.ctx, b = this.band; if (!c || !b || c.state !== 'running' || this.held) return
    const wall = Date.now() // some iOS versions say "running" after a call while time stands still
    if (c.currentTime !== this.seenAt || wall - this.seenWall > 8000) { this.seenAt = c.currentTime; this.seenWall = wall } else if (wall - this.seenWall > 3000) this.stuck = true
    b.pump(); const more = b.warm()
    this.timer = setTimeout(() => { this.timer = 0; this.loop() }, more ? 40 : 220)
  }
}
