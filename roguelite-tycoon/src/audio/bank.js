// The instrument makers. Every sound is computed here into plain Float32Arrays (no samples, no context needed),
// one small job at a time, so a phone can build the band between frames. Playing them back is then nearly free.
// It is all one closed function on purpose: index.js hands its source text to a worker, so nothing inside may refer to anything outside.
export function workshop() {
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const SR = 32000, HI = 44100, LO = 22050, TAU = Math.PI * 2;

/* ---------- small DSP kit ---------- */
function biquad(x, type, f, q, sr, gainDb = 0) {
  const w = TAU * Math.min(f, sr * 0.47) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const v = x[i]; const o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
  return y;
}
const noise = (n, r) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = r() * 2 - 1; return a; };
const mix = (a, b, g = 1) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) a[i] += b[i] * g; return a; };
function level(chs, target, how = 'peak') {
  let m = 0;
  if (how === 'peak') { for (const a of chs) for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; } }
  else { let n = 0; for (const a of chs) { for (let i = 0; i < a.length; i++) m += a[i] * a[i]; n += a.length; } m = Math.sqrt(m / n); }
  if (m > 0) for (const a of chs) { const g = target / m; for (let i = 0; i < a.length; i++) a[i] *= g; }
  return chs;
}
function fades(a, sr, inS, outS) {
  const n = Math.floor(inS * sr), m = Math.floor(outS * sr), L = a.length;
  for (let i = 0; i < n; i++) a[i] *= i / n;
  for (let i = 0; i < m; i++) a[L - 1 - i] *= i / m;
  return a;
}
/** Fold the tail over the head with equal power, so the loop has no seam. */
function seam(a, fade) {
  const N = a.length - fade, o = a.slice(0, N);
  for (let i = 0; i < fade; i++) { const t = (i / fade) * Math.PI / 2; o[i] = a[i] * Math.sin(t) + a[N + i] * Math.cos(t); }
  return o;
}
/** A second channel for nothing: the same loop, entered half way round. */
const turn = a => { const n = a.length, h = n >> 1, o = new Float32Array(n); o.set(a.subarray(h)); o.set(a.subarray(0, h), n - h); return o; };
const blep = (t, dt) => { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; };
/** A saw whose pitch wavers like a player, not a machine. */
function saw(n, f, sr, r, { vib = 0, rate = 5.3, drift = 0.0006, phase = r() } = {}) {
  const o = new Float32Array(n); let p = phase, d = 0, vp = r() * TAU, am = r() * TAU;
  for (let i = 0; i < n; i++) {
    if ((i & 255) === 0) d = d * 0.985 + (r() * 2 - 1) * drift * 0.3;
    vp += TAU * rate / sr; am += TAU * 0.9 / sr;
    const dt = f * (1 + d + vib * Math.sin(vp + 0.4 * Math.sin(am))) / sr;
    p += dt; if (p >= 1) p -= 1;
    o[i] = 2 * p - 1 - blep(p, dt);
  }
  return o;
}
/** Struck or rung things: a list of [ratio, amplitude, decay seconds]. */
function modes(sec, f, parts, sr, r, { attack = 0.001, bend = 0, bendT = 0.03 } = {}) {
  const n = Math.floor(sec * sr), o = new Float32Array(n);
  for (const [ratio, amp, dec] of parts) {
    const w = TAU * f * ratio / sr; if (w > Math.PI * 0.9) continue;
    const k = Math.exp(-1 / (dec * sr)); let e = amp, p = r() * TAU;
    for (let i = 0; i < n; i++) { p += bend ? w * (1 + bend * Math.exp(-i / (bendT * sr))) : w; o[i] += Math.sin(p) * e; e *= k; if (e < 1e-5) break; }
  }
  const a = Math.max(1, Math.floor(attack * sr)); for (let i = 0; i < a; i++) o[i] *= i / a;
  return fades(o, sr, 0, Math.min(0.05, sec / 4));
}

/* ---------- instruments ---------- */
function gut(midi, r, { sec = 2.4, bright = 0.5, pos = 0.17, body = 1 } = {}) { // plucked gut string (Karplus-Strong with a wooden body)
  const f = mtof(midi), n = Math.floor(sec * SR), per = SR / f - 0.5, L = Math.floor(per), fr = per - L;
  let ex = noise(L + 2, r); ex = biquad(ex, 'lp', 900 + 5200 * bright, 0.7, SR);
  const e2 = ex.slice(), pk = Math.max(1, Math.floor(L * pos)); for (let i = pk; i < ex.length; i++) ex[i] = e2[i] - 0.9 * e2[i - pk];
  let mean = 0; for (const v of ex) mean += v; mean /= ex.length; for (let i = 0; i < ex.length; i++) ex[i] -= mean;
  const o = new Float32Array(n), t60 = 1.1 + 2.6 * Math.exp(-(midi - 38) / 22), g = Math.pow(0.001, 1 / (f * t60)), damp = 0.5 + 0.28 * bright;
  const buf = new Float32Array(L + 2); buf.set(ex.subarray(0, L + 2)); let w = 0, last = 0, N = L + 1;
  for (let i = 0; i < n; i++) { const a = buf[w], b = buf[(w + 1) % N]; const v = a * fr + b * (1 - fr); const lp = damp * v + (1 - damp) * last; last = v; buf[w] = lp * g; o[i] = v; w = (w + 1) % N; }
  let y = o;
  if (body) { const b1 = biquad(o, 'bp', 210, 2.2, SR), b2 = biquad(o, 'bp', 430, 2.5, SR), b3 = biquad(o, 'bp', 900, 1.6, SR); y = o.slice(); mix(y, b1, 0.9 * body); mix(y, b2, 0.7 * body); mix(y, b3, 0.35 * body); }
  y = biquad(y, 'lp', 5200, 0.6, SR);
  const nail = biquad(noise(Math.floor(0.012 * SR), r), 'bp', 1500, 1, SR); for (let i = 0; i < nail.length; i++) y[i] += nail[i] * 0.25 * (1 - i / nail.length);
  fades(y, SR, 0.0008, 0.3); level([y], 0.8);
  return { sr: SR, ch: [y], root: midi };
}
function bassNote(midi, r) { // a big gut bass: string plus a rounded fundamental with enough upper partials for a phone speaker
  const s = gut(midi, r, { sec: 2.6, bright: 0.16, pos: 0.3, body: 0.6 }).ch[0], f = mtof(midi), o = new Float32Array(s.length);
  for (let i = 0; i < o.length; i++) { const t = i / SR, e = Math.exp(-t / 0.95) * Math.min(1, t / 0.006), p = TAU * f * t; o[i] = s[i] * 0.55 + e * Math.tanh(1.7 * (Math.sin(p) + 0.42 * Math.sin(2 * p) + 0.2 * Math.sin(3 * p + 0.5))) * 0.62; }
  level([o], 0.85); return { sr: SR, ch: [o], root: midi };
}
function bowed(midi, r) { // solo bowed saw/fiddle, slow and human
  const f = mtof(midi), n = Math.floor(3.2 * SR);
  let x = saw(n, f, SR, r, { vib: 0.0052, rate: 5.1, drift: 0.0012 }); const x2 = saw(n, f, SR, r, { vib: 0.0044, rate: 4.7, drift: 0.0012 }); mix(x, x2, 0.35);
  let y = biquad(x, 'lp', Math.min(3000, f * 6 + 500), 0.7, SR);
  y = biquad(y, 'pk', 480, 1.4, SR, 5); y = biquad(y, 'pk', 1150, 1.6, SR, 3); y = biquad(y, 'pk', 2900, 1.5, SR, -6); y = biquad(y, 'hp', f * 0.7, 0.7, SR);
  const br = biquad(noise(n, r), 'bp', Math.min(3000, f * 3), 1.4, SR); let ph = 0; for (let i = 0; i < n; i++) { ph += TAU * 5.1 / SR; y[i] = y[i] * (1 + 0.07 * Math.sin(ph)) + br[i] * 0.05; }
  y = seam(y, Math.floor(0.7 * SR)); level([y], 0.2, 'rms'); return { sr: SR, ch: [y], root: midi, loop: true };
}
function strings(midi, r) { // a dozen players in another room
  const f = mtof(midi), n = Math.floor(4 * LO), o = new Float32Array(n);
  for (let v = 0; v < 5; v++) mix(o, saw(n, f * Math.pow(2, (v - 2) * 4.5 / 1200 + (r() - 0.5) * 0.003), LO, r, { vib: 0.0028, rate: 4.4 + r() * 1.6, drift: 0.0014 }));
  let y = biquad(o, 'lp', Math.min(2300, 700 + f * 2.6), 0.6, LO); y = biquad(y, 'pk', 380, 1, LO, 3); y = biquad(y, 'hp', Math.max(70, f * 0.7), 0.7, LO); y = seam(y, Math.floor(0.9 * LO));
  const ch = [y, turn(y)]; level(ch, 0.18, 'rms'); return { sr: LO, ch, root: midi, loop: true };
}
const VOWEL = { ah: [[660, 1, 90], [1080, 0.5, 110], [2500, 0.12, 170], [3300, 0.05, 220]], oo: [[330, 1, 70], [760, 0.3, 100], [2250, 0.03, 180]], mm: [[250, 1, 70], [1150, 0.07, 200]] };
function choir(midi, r, vowel) {
  const f = mtof(midi), n = Math.floor(4.2 * LO); let o = new Float32Array(n);
  for (let v = 0; v < 5; v++) mix(o, saw(n, f * Math.pow(2, (r() - 0.5) * 22 / 1200), LO, r, { vib: 0.006 + r() * 0.003, rate: 4.6 + r() * 1.2, drift: 0.0022 }));
  o = biquad(o, 'lp', 900, 0.5, LO); mix(o, biquad(noise(n, r), 'hp', 500, 0.7, LO), 0.05);
  let y = new Float32Array(n); for (const [ff, a, bw] of VOWEL[vowel]) mix(y, biquad(o, 'bp', ff, ff / bw, LO), a * (ff > 900 ? 2.2 : 1));
  mix(y, biquad(o, 'lp', f * 1.4, 0.7, LO), 0.25); y = seam(y, Math.floor(LO));
  const ch = [y, turn(y)]; level(ch, 0.18, 'rms'); return { sr: LO, ch, root: midi, loop: true };
}
function reed(midi, r) { // hurdy-gurdy / shawm: the rival's instrument, and the drone when low
  const f = mtof(midi), n = Math.floor(2.8 * SR); let x = saw(n, f, SR, r, { vib: 0.0022, rate: 5.8, drift: 0.0008 }); mix(x, saw(n, f * 1.0035, SR, r, { drift: 0.0008 }), 0.7);
  const sq = new Float32Array(n); for (let i = 0; i < n; i++) sq[i] = Math.tanh(x[i] * 1.6);
  let y = biquad(sq, 'lp', Math.min(2600, f * 7), 0.8, SR); y = biquad(y, 'pk', 820, 2, SR, 5); y = biquad(y, 'hp', f * 0.8, 0.7, SR);
  y = seam(y, Math.floor(0.6 * SR)); level([y], 0.18, 'rms'); return { sr: SR, ch: [y], root: midi, loop: true };
}
function conch(midi, r) { // a horn blown a long way off
  const f = mtof(midi), n = Math.floor(3.4 * LO), o = new Float32Array(n), amps = [1, 0.62, 0.42, 0.24, 0.13, 0.07, 0.035];
  for (let h = 0; h < amps.length; h++) for (const d of [0.9988, 1.0013]) { let p = r() * TAU, vp = r() * TAU; const w = TAU * f * (h + 1) * d / LO; for (let i = 0; i < n; i++) { vp += TAU * 4.2 / LO; p += w * (1 + 0.0018 * Math.sin(vp)); o[i] += Math.sin(p) * amps[h]; } }
  mix(o, biquad(noise(n, r), 'bp', f * 2.5, 1.2, LO), 0.25);
  const y = seam(o, Math.floor(0.9 * LO)); level([y], 0.2, 'rms'); return { sr: LO, ch: [y], root: midi, loop: true };
}
function whistle(midi, r) { // her whistle: nearly a sine, breath round the edges
  const f = mtof(midi), n = Math.floor(3 * SR), o = new Float32Array(n); let p = 0, vp = 0, d = 0;
  for (let i = 0; i < n; i++) { if ((i & 255) === 0) d = d * 0.97 + (r() - 0.5) * 0.0016; vp += TAU * 5.6 / SR; p += TAU * f * (1 + d + 0.0062 * Math.sin(vp)) / SR; o[i] = (Math.sin(p) + 0.05 * Math.sin(2 * p) + 0.02 * Math.sin(3 * p)) * (1 + 0.1 * Math.sin(vp + 1)); }
  mix(o, biquad(noise(n, r), 'bp', f, 4, SR), 0.5); mix(o, biquad(noise(n, r), 'bp', f * 2.2, 1.2, SR), 0.05);
  const y = seam(o, Math.floor(0.6 * SR)); level([y], 0.2, 'rms'); return { sr: SR, ch: [y], root: midi, loop: true };
}
const box = (midi, r) => { const o = modes(1.9, mtof(midi), [[1, 1, 0.55], [2.0, 0.1, 0.3], [2.76, 0.16, 0.16], [5.4, 0.05, 0.05]], SR, r, { attack: 0.0015 }); level([o], 0.7); return { sr: SR, ch: [o], root: midi }; };
const glassHit = (midi, r) => { const o = modes(2.6, mtof(midi), [[1, 1, 0.8], [1.004, 0.5, 0.7], [2.32, 0.22, 0.35], [4.25, 0.08, 0.14], [6.63, 0.03, 0.06]], HI, r, { attack: 0.004 }); level([o], 0.7); return { sr: HI, ch: [o], root: midi }; };
function bell(midi, r, third) { // the deep struck bell; its inner third follows the mode
  const f = mtof(midi), P = [[0.5, 0.75, 3.2], [1, 1, 2.4], [third, 0.5, 1.7], [1.5, 0.3, 1.3], [2, 0.55, 1.4], [2.51, 0.18, 0.8], [2.67, 0.14, 0.7], [3.01, 0.16, 0.6], [4.1, 0.08, 0.35], [5.4, 0.04, 0.2]];
  const ch = [0, 1].map(() => { const o = modes(4.6, f, P, LO, r, { attack: 0.002 }); mix(o, modes(4.6, f * (1.0014 + r() * 0.001), P.slice(0, 5), LO, r, { attack: 0.002 }), 0.6); const c = biquad(noise(Math.floor(0.03 * LO), r), 'bp', 900, 0.8, LO); for (let i = 0; i < c.length; i++) o[i] += c[i] * 1.4 * (1 - i / c.length); return o; });
  level(ch, 0.85); return { sr: LO, ch, root: midi };
}

/* ---------- drums, hands, feet ---------- */
function skin(f, sec, dec, click, r, drive = 0) {
  const o = modes(sec, f, [[1, 1, dec], [1.59, 0.45, dec * 0.6], [2.14, 0.3, dec * 0.42], [2.65, 0.16, dec * 0.3], [3.16, 0.1, dec * 0.2]], SR, r, { attack: 0.0015, bend: 0.32, bendT: 0.022 });
  let k = biquad(noise(Math.floor(0.07 * SR), r), 'bp', 700, 0.6, SR); for (let i = 0; i < k.length; i++) o[i] += k[i] * click * Math.exp(-i / (0.012 * SR));
  level([o], 0.85); if (drive) { for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * drive); level([o], 0.85); } return { sr: SR, ch: [o] }; // drive: overtones, so a phone's speaker can hear a big drum
}
function burst(sec, r, { f, q = 1, type = 'bp', dec, attack = 0.001, taps = [0], sr = HI, peak = 0.7 }) {
  const n = Math.floor(sec * sr), o = new Float32Array(n);
  for (const t of taps) { const s = Math.floor(t * sr); for (let i = s; i < n; i++) { const u = (i - s) / sr; o[i] += (r() * 2 - 1) * Math.min(1, u / attack) * Math.exp(-u / dec); } }
  const y = fades(biquad(o, type, f, q, sr), sr, 0, 0.01); level([y], peak); return { sr, ch: [y] };
}
function snap(r, v) { const a = burst(0.16, r, { f: 1500 + v * 170, q: 2.2, dec: 0.013, taps: [0, 0.009] }).ch[0], b = modes(0.16, 620 + v * 60, [[1, 1, 0.012], [2.3, 0.6, 0.008]], HI, r); mix(a, b, 0.6); level([a], 0.6); return { sr: HI, ch: [a] }; }
function step(r, v) { // a foot in wet sand
  const n = Math.floor(0.26 * SR), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / SR; const e = Math.min(1, t / 0.02) * Math.exp(-t / 0.05) + 0.55 * Math.max(0, Math.min(1, (t - 0.09) / 0.015)) * Math.exp(-Math.max(0, t - 0.09) / 0.035); o[i] = (r() * 2 - 1) * e * (r() < 0.6 ? 1 : 0.3); }
  let y = biquad(o, 'bp', 620 + v * 130, 0.8, SR); y = fades(y, SR, 0, 0.02); level([y], 0.6); return { sr: SR, ch: [y] };
}

/* ---------- air, water, people ---------- */
function water(sec, r) { const n = Math.floor(sec * SR), ch = [0, 1].map(() => { const w = noise(n, r); let b = 0; const o = new Float32Array(n); for (let i = 0; i < n; i++) { b = b * 0.992 + w[i] * 0.09; o[i] = b + w[i] * 0.06; } return seam(o, Math.floor(1.2 * SR)); }); level(ch, 0.2, 'rms'); return { sr: SR, ch, loop: true }; }
function murmur(sec, r) { // a crowd with nothing legible in it
  const n = Math.floor(sec * LO), out = new Float32Array(n);
  for (let v = 0; v < 9; v++) {
    const f = 95 + r() * 130, s = new Float32Array(n); let p = r(), env = 0, tgt = 0, left = 0, pf = 1;
    for (let i = 0; i < n; i++) { if (--left <= 0) { left = Math.floor((0.07 + r() * 0.16) * LO); tgt = r() < 0.66 ? 0.4 + r() * 0.6 : 0; pf = 0.88 + r() * 0.3; } env += (tgt - env) * 0.0022; p += f * pf / LO; if (p >= 1) p -= 1; s[i] = (2 * p - 1) * env; }
    mix(out, biquad(s, 'bp', 380 + r() * 330, 3, LO)); mix(out, biquad(s, 'bp', 950 + r() * 700, 4, LO), 0.45);
  }
  const y = seam(biquad(out, 'lp', 1700, 0.6, LO), Math.floor(0.8 * LO)); level([y], 0.16, 'rms'); return { sr: LO, ch: [y], loop: true };
}

/* ---------- money ---------- */
const METAL = { // [base Hz, partials, brightness of the strike]
  copper: [1480, [[1, 1, 0.07], [1.62, 0.5, 0.05], [2.41, 0.4, 0.035], [3.3, 0.15, 0.02]], 0.5],
  silver: [2100, [[1, 1, 0.24], [1.51, 0.5, 0.17], [2.44, 0.3, 0.1], [3.7, 0.12, 0.05]], 0.35],
  gold: [1660, [[1, 1, 0.42], [1.502, 0.55, 0.3], [2.01, 0.35, 0.2], [2.83, 0.2, 0.12], [4.1, 0.07, 0.05]], 0.25],
  pearl: [1175, [[1, 1, 0.3], [2.0, 0.22, 0.16], [3.02, 0.06, 0.07]], 0.12],
  moonglass: [880, [[1, 1, 0.8], [1.006, 0.6, 0.75], [2.32, 0.3, 0.4], [4.25, 0.08, 0.14]], 0.06],
};
const METALS = Object.keys(METAL);
function coin(metal, v, r) {
  const [f0, P, strike] = METAL[metal], f = f0 * [1, 1.122, 0.944][v], o = modes(metal === 'moonglass' ? 1.8 : 1.1, f, P.map(([a, b, c]) => [a * (1 + (r() - 0.5) * 0.012), b, c]), HI, r, { attack: metal === 'moonglass' ? 0.004 : 0.0008 });
  const c = biquad(noise(Math.floor(0.008 * HI), r), 'bp', 2600, 0.7, HI); for (let i = 0; i < c.length; i++) o[i] += c[i] * strike * 1.6 * (1 - i / c.length);
  const y = biquad(o, 'pk', 3400, 0.9, HI, -4); level([y], 0.7); return { sr: HI, ch: [y] };
}
function shower(metal, r) { // a heap of coins as one texture that loops: cost of one voice, however many fall
  const hits = [0, 1, 2].map(v => coin(metal, v, r).ch[0]), n = Math.floor(2.6 * HI), ch = [new Float32Array(n), new Float32Array(n)];
  for (let k = 0; k < 64; k++) { const h = hits[k % 3], at = Math.floor(((k + r() * 0.9) / 64) * n), rate = 0.72 + r() * 0.62, g = 0.25 + r() * r() * 0.75, pan = r(), L = Math.min(Math.floor(h.length / rate) - 2, Math.floor(0.7 * HI));
    for (let i = 0; i < L; i++) { const x = i * rate, j = x | 0, s = (h[j] + (h[j + 1] - h[j]) * (x - j)) * g * (1 - i / L), q = (at + i) % n; ch[0][q] += s * (1 - pan); ch[1][q] += s * pan; } }
  level(ch, 0.13, 'rms'); for (const c of ch) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] * 1.2) / 1.2; return { sr: HI, ch, loop: true };
}
function shards(r, big) { // the crack: a tick, then the pieces landing
  const n = Math.floor((big ? 1.5 : 0.7) * HI), ch = [new Float32Array(n), new Float32Array(n)], cr = biquad(noise(Math.floor(0.09 * HI), r), 'hp', 900, 0.7, HI);
  for (let i = 0; i < cr.length; i++) { const e = Math.exp(-i / (0.014 * HI)) * 1.3; ch[0][i] += cr[i] * e; ch[1][i] += cr[cr.length - 1 - i] * e; }
  for (let k = 0; k < (big ? 26 : 9); k++) { const t = 0.01 + Math.pow(r(), 1.6) * (big ? 0.85 : 0.35), s = modes(0.35, 1150 + r() * 2300, [[1, 1, 0.05 + r() * 0.06], [2.32, 0.3, 0.03], [1.41, 0.3, 0.03]], HI, r), g = 0.42 * (1 - t * 0.7) * (0.4 + r()), pan = r(), at = Math.floor(t * HI); for (let i = 0; i < s.length && at + i < n; i++) { ch[0][at + i] += s[i] * g * (1 - pan); ch[1][at + i] += s[i] * g * pan; } }
  const o = ch.map(c => fades(biquad(biquad(c, 'pk', 3500, 0.8, HI, -5), 'lp', 8000, 0.6, HI), HI, 0, 0.1)); level(o, 0.8); return { sr: HI, ch: o };
}
function wave(sec, r) { // one sea wave: gathers, breaks, drains
  const n = Math.floor(sec * LO), ch = [0, 1].map(() => { const w = noise(n, r), o = new Float32Array(n); let b = 0, l = 0; for (let i = 0; i < n; i++) { const t = i / n, e = t < 0.42 ? Math.pow(t / 0.42, 2.4) : Math.pow(1 - (t - 0.42) / 0.58, 1.8), br = 0.015 + 0.3 * e * e; l += (w[i] - l) * br; b = b * 0.996 + w[i] * 0.05; o[i] = (l * 0.9 + b * 0.8) * e; } return o; }); level(ch, 0.8); return { sr: LO, ch };
}

/* ---------- voices: eight ways of mumbling ---------- */
const WHO = { // pitch, spread, vowel formants, roughness, breath, length, glide
  brack: [82, 0.16, [[420, 900], [560, 1000], [360, 760]], 0.9, 0.12, 0.13, -0.15], lees: [205, 0.2, [[480, 1700], [560, 1500], [420, 1900]], 0.5, 0.35, 0.15, -0.08],
  pim: [330, 0.25, [[620, 1900], [420, 2200], [700, 1500]], 0.1, 0.1, 0.075, 0.25], odd: [247, 0.22, [[520, 1100], [640, 1300], [430, 900]], 0.35, 0.1, 0.08, -0.25],
  crake: [150, 0.12, [[900, 2100], [760, 1800], [980, 2300]], 0.75, 0.2, 0.055, 0.1], tam: [118, 0.08, [[330, 760], [300, 700], [360, 860]], 0.02, 0.9, 0.17, -0.04],
  oriel: [262, 0.18, [[380, 1500], [440, 1250], [340, 1700]], 0.04, 0.5, 0.16, 0.12], hare: [196, 0.34, [[600, 1600], [480, 1900], [680, 1400]], 0.2, 0.12, 0.08, 0.3],
  moon: [98, 0.06, [[300, 640], [330, 700], [280, 600]], 0.0, 0.35, 0.3, -0.03], other: [170, 0.2, [[500, 1300], [420, 1500], [600, 1200]], 0.2, 0.2, 0.1, 0],
};
const VOICES = Object.keys(WHO);
function syllable(who, v, r) {
  const [f0, spread, vows, rough, breath, len, glide] = WHO[who], n = Math.floor((len + 0.05) * SR), x = new Float32Array(n), f = f0 * (1 + (r() * 2 - 1) * spread); let p = 0, j = 0;
  for (let i = 0; i < n; i++) { const t = i / SR; if ((i & 63) === 0) j = (r() - 0.5) * rough * 0.12; p += f * (1 + glide * t / len + j) / SR; if (p >= 1) p -= 1; const e = Math.min(1, t / 0.012) * (t < len ? 1 : Math.max(0, 1 - (t - len) / 0.05)); x[i] = ((1 - breath) * (2 * p - 1) + breath * (r() * 2 - 1) * 0.8) * e * (1 + rough * 0.5 * Math.sin(TAU * f * 0.5 * t)); }
  const [a, b] = vows[v % 3], y = new Float32Array(n); mix(y, biquad(x, 'bp', a, 4, SR)); mix(y, biquad(x, 'bp', b, 6, SR), 0.55); mix(y, biquad(x, 'lp', f * 1.5, 0.7, SR), 0.3);
  if (who === 'crake') { const c = burst(0.02, r, { f: 2300, q: 3, dec: 0.003, sr: SR }).ch[0]; mix(y, c, 0.6); }
  fades(y, SR, 0.002, 0.012); level([y], 0.6); return { sr: SR, ch: [y] };
}

function impulse(sr, sec = 2.3) { // the held-back sea as a room: a wide dark hall with no walls to slap
  const r = rng(77), n = Math.floor(sec * sr), ch = [0, 1].map(() => {
    const o = new Float32Array(n); let l1 = 0, l2 = 0;
    for (let i = 0; i < n; i++) { const t = i / sr, e = Math.min(1, t / 0.035) * Math.exp(-t * 3.05); const k = 0.5 * Math.exp(-t * 1.7) + 0.045; const w = r() * 2 - 1; l1 += (w - l1) * k; l2 += (l1 - l2) * Math.min(1, k * 1.8); o[i] = l2 * e / Math.sqrt(k); }
    for (let k = 0; k < 7; k++) { const i = Math.floor((0.011 + k * 0.0093 + r() * 0.007) * sr); o[i] += (r() < 0.5 ? -1 : 1) * 0.55 * Math.pow(0.78, k); }
    return biquad(o, 'hp', 170, 0.6, sr);
  });
  let e = 0; for (const c of ch) for (const v of c) e += v * v; const g = 1 / Math.sqrt(e / 2); for (const c of ch) for (let i = 0; i < n; i++) c[i] *= g * 0.5;
  return ch;
}

/** The whole workshop, most urgent things first. Each job is [name, maker]. */
function jobs() {
  const J = [], add = (name, fn) => J.push([name, fn]), zones = (name, roots, fn) => roots.forEach(m => add(name, r => fn(m, r)));
  for (let v = 0; v < 3; v++) add('coin.copper', r => coin('copper', v, r));
  for (const sr of [48000, 44100]) add('ir.' + sr, () => ({ sr, ch: impulse(sr) }));
  add('sea', r => water(6, r)); zones('gut', [62, 74], gut); zones('glass', [74], glassHit); for (let v = 0; v < 3; v++) add('coin.gold', r => coin('gold', v, r));
  add('bell.m', r => bell(50, r, 1.2)); add('crack', r => shards(r, true)); add('dum', r => skin(92, 0.7, 0.2, 0.5, r)); zones('reed', [50], reed);
  zones('gut', [50, 56, 68, 80, 86], gut); zones('bass', [40, 47, 34], bassNote); for (let v = 0; v < 3; v++) { add('snap', r => snap(r, v)); add('step', r => step(r, v)); }
  for (let v = 0; v < 3; v++) add('coin.silver', r => coin('silver', v, r)); for (const m of ['copper', 'gold', 'silver']) add('shower.' + m, r => shower(m, r));
  add('tek', r => { const a = skin(330, 0.25, 0.035, 1.2, r); return a; }); add('brush', r => burst(0.22, r, { f: 2400, q: 0.6, dec: 0.045, attack: 0.012, peak: 0.5 })); add('boom', r => skin(64, 1.4, 0.36, 0.45, r, 2.6));
  add('tick', r => burst(0.05, r, { f: 1900, q: 5, dec: 0.006 })); add('air', r => burst(0.5, r, { f: 900, q: 0.5, dec: 0.12, attack: 0.06, peak: 0.5 }));
  zones('box', [79, 91], box); zones('glass', [62, 86], glassHit); zones('bowed', [55, 62, 69, 76, 83], bowed); add('murmur', r => murmur(5, r));
  zones('strings', [43, 50, 57, 64, 71, 78], strings); add('wave', r => wave(5.5, r)); zones('whistle', [79, 86], whistle);
  add('shard', r => shards(r, false)); add('bell.M', r => bell(50, r, 1.25)); zones('conch', [45, 57], conch); zones('reed', [62, 72], reed);
  for (const w of VOICES) for (let v = 0; v < 4; v++) add('say.' + w, r => syllable(w, v, r));
  for (const m of ['pearl', 'moonglass']) { for (let v = 0; v < 3; v++) add('coin.' + m, r => coin(m, v, r)); add('shower.' + m, r => shower(m, r)); }
  zones('ooh', [50, 57, 64, 71], (m, r) => choir(m, r, 'oo')); zones('aah', [50, 57, 64, 71, 77], (m, r) => choir(m, r, 'ah')); zones('mmm', [45, 57], (m, r) => choir(m, r, 'mm'));
  return J;
}
return { jobs, impulse, rng, METALS, VOICES };
}
export const { jobs, impulse, METALS, VOICES } = workshop();
