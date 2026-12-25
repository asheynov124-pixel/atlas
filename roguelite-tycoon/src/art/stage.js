// The place: paper, Moon, the sea she is holding back, sand, queue, wrecked mast with its sail, plank, coins.
// geo(L) is the one source of positions; fx.js and stall.js use it too. Black climbs from the ground up as the acts pass.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, hypot, sqrt, atan2, round, sign, clamp, lerp, rng, spl, wedge, cut, key, halftone, goldGrad, txt, measure, sprite, put, NUM, LAB } from './ink.js';
import { kit, px } from '../ui/kit.js';
import { fmt } from '../core/fmt.js';
import { drawFolk, folkAt } from './folk.js';

// ---------- the print of each act
const COLD = '#DFE3E1', COLDP = '#F1F4F2', COLDD = '#BFC6C4', COLDD2 = '#98A1A1';
export const PALS = {
  1: { act: 1, paper: BONE, pale: PALE, dusk: DUSK, dusk2: DUSK2, ink: INK, gouge: '#5b5146', moon: INK, moonDot: BONE, sea: INK, foam: BONE, seaIn: PALE, seaInLine: INK, sand: BONE, sand2: PALE, g1: DUSK, g2: DUSK2, shade: DUSK, sail: RED, sailInk: PALE, dot: 3.1 },
  2: { act: 2, paper: COLD, pale: COLDP, dusk: COLDD, dusk2: COLDD2, ink: INK, gouge: '#565b5c', moon: INK, moonDot: COLD, sea: INK, foam: COLDP, seaIn: COLDP, seaInLine: INK, sand: INK, sand2: '#1f1c1b', g1: '#6d7272', g2: COLDD, shade: '#000', sail: RED2, sailInk: COLDP, dot: 4.3 },
  3: { act: 3, paper: '#0F0C0B', pale: '#1d1816', dusk: '#3a322c', dusk2: '#5b5046', ink: BONE, gouge: '#5b5146', moon: BONE, moonDot: INK, sea: BONE, foam: INK, seaIn: INK, seaInLine: BONE, sand: '#0F0C0B', sand2: '#1a1513', g1: '#4a4038', g2: '#7d705f', shade: '#000', sail: RED, sailInk: PALE, dot: 3.7 },
};
export const palOf = act => PALS[act] || PALS[1];

// ---------- positions
let GEO = null, GL = null;
export function geo(L = kit.L) {
  if (GL === L && GEO) return GEO; GL = L;
  const { W, H, top, bot, land } = L; let G;
  if (!land) {
    const py = H - bot - 172, s = min(.68, (py - top - 146) / 640), q = s / .68, my0 = top + 222, f = py - 214 * q, my = min(my0, f - 96);
    G = { land, k: 1, plank: { y: py, h: 48 }, g: { x: 168, y: py, s }, moon: { x: 98, y: my, r: 128 }, sea: { y: my + (q < 1 ? 66 : 82), f },
      sum: { x: 16, y: top + 20, s: 17.5 }, money: { x: 14, y: top + 107, w: min(420, W - 28), sy: 1.5, max: 98 }, lamps: { x: W - 71, y: top - 10, s: 1, gap: 25 },
      price: { x: 168, y: py + 39, s: 41, w: 132 }, heap: { x: W - 148, w: 152, h: 34, c: 27 },
      ban: { x: 9, y: py + 50, w: (W - 13.5) / 3 - 4.5, gap: 4.5, h: bot + 118, n: 3, x1: W - 4.5 },
      mast: { x: W - 9, top: top + 134, yard: py - 236 * q, w: 11 }, sail: { x: 243, y: py - 232 * q, w: W - 243 - 12, h: 176 * q }, shelf: { x: 238, y: py - 236 * q, w: W - 238 - 14, k: .185 },
      charms: { x: W - 40, y: top + 128, dx: -46, dy: 66, per: 3, s: .6, max: 9 },
      patron: { x: -34, y: py + 10, s: .42 }, q: [[98, 98, 66], [60, 122, 56], [104, 146, 43], [64, 163, 34], [20, 174, 27], [60, 188, 20], [112, 197, 14], [84, 205, 9], [56, 210, 7]].map(a => [a[0], py - a[1] * q, a[2] * q]), stamp: { x: 178, y: py - 300 * q, s: 46 } };
  } else {
    const py = H - 228, s = .95, gx = max(794, W * .545 + 14), sx = gx + 150;
    G = { land, k: 1.75, plank: { y: py, h: 62 }, g: { x: gx, y: py, s }, moon: { x: 448, y: 322, r: 216 }, sea: { y: 432, f: py - 160 },
      sum: { x: 44, y: 58, s: 27 }, money: { x: 40, y: 204, w: 680, sy: 1.36, max: 170 }, lamps: { x: W - 150, y: 0, s: 1.9, gap: 50 },
      price: { x: gx, y: py + 51, s: 56, w: 250 }, heap: { x: W - 330, w: 350, h: 74, c: 50 },
      ban: { x: 44, y: py + 66, w: (W - 88 - 22 * 3) / 4, gap: 22, h: 150, n: 4, x1: W - 44 },
      mast: { x: W - 34, top: 104, yard: py - 356, w: 22 }, sail: { x: sx, y: py - 350, w: W - sx - 46, h: 274 }, shelf: { x: sx - 6, y: py - 356, w: W - sx - 36, k: .3 },
      charms: { x: W - 112, y: 116, dx: -98, dy: 118, per: 5, s: 1, max: 5 },
      patron: { x: 60, y: py, s: .74 }, q: [[330, 24, 216], [452, 62, 158], [560, 96, 112], [610, 122, 78], [520, 138, 52], [380, 148, 36], [250, 154, 25], [160, 158, 17], [250, 162, 11], [330, 164, 8]].map(a => [a[0], py - a[1], a[2]]), stamp: { x: gx, y: py - 392, s: 84 } };
  }
  G.mouth = { x: G.g.x, y: G.g.y - 340 * G.g.s }; G.W = W; G.H = H; return GEO = G;
}

// ---------- coins: ray-cast reeded cylinders cut to six inks
function coinSprite(p, tilt, roll, spin) {
  const S = p * 2, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data;
  const st = sin(tilt), ct = cos(tilt), n = [st * cos(roll), st * sin(roll), ct], u0 = [-sin(roll), cos(roll), 0], v0 = [-ct * cos(roll), -ct * sin(roll), st], R = .94, H = .1, cs = cos(spin), ss = sin(spin);
  const hgt = (a, b) => { const A = a * cs - b * ss, B = a * ss + b * cs, r = hypot(A, B); let h = 0; if (r > .86) h = .06; else if (r > .8) h = -.02; const m = hypot(A + .06, B) - .5, m2 = hypot(A - .2, B + .05) - .44; if (m < 0 && m2 > 0) h += .07 * clamp(min(-m, m2) * 9); const an = atan2(B, A), q = ((an / TAU * 12) % 1 + 1) % 1 - .5; if (abs(r - .69) < .045 && abs(q) * r * TAU / 12 < .05) h += .04; return h };
  const ramp = [[34, 18, 6], [122, 70, 10], [190, 124, 22], [231, 174, 50], [250, 218, 120], [255, 248, 214]];
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const X = (i + .5) / S * 2 - 1, Y = (j + .5) / S * 2 - 1; let N = null, edge = 0; const s = ct >= 0 ? 1 : -1; let f = null;
    if (abs(n[2]) >= .02) { const z = (s * H - X * n[0] - Y * n[1]) / n[2], A = X - s * H * n[0], B = Y - s * H * n[1], C = z - s * H * n[2], a = A * u0[0] + B * u0[1], b = A * v0[0] + B * v0[1] + C * v0[2]; if (hypot(a, b) <= R) f = [a, b] }
    if (f) { const e = .02, h0 = hgt(f[0], f[1]), gx = (hgt(f[0] + e, f[1]) - h0) / e, gy = (hgt(f[0], f[1] + e) - h0) / e; N = [n[0] * s - gx * u0[0] * .7 - gy * v0[0] * .7, n[1] * s - gx * u0[1] * .7 - gy * v0[1] * .7, n[2] * s - gy * v0[2] * .7]; edge = hypot(f[0], f[1]) > .915 ? 1 : 0 }
    else { const w = X * n[0] + Y * n[1], A = [X - n[0] * w, Y - n[1] * w, -n[2] * w], B = [-n[0] * n[2], -n[1] * n[2], 1 - n[2] * n[2]], a = B[0] ** 2 + B[1] ** 2 + B[2] ** 2; if (a > 1e-5) { const b = A[0] * B[0] + A[1] * B[1] + A[2] * B[2], D = b * b - a * (A[0] ** 2 + A[1] ** 2 + A[2] ** 2 - R * R); if (D > 0) { const z = (-b + sqrt(D)) / a; if (abs(w + z * n[2]) <= H) { const q = [A[0] + B[0] * z, A[1] + B[1] * z, A[2] + B[2] * z], an = atan2(q[0] * v0[0] + q[1] * v0[1] + q[2] * v0[2], q[0] * u0[0] + q[1] * u0[1]), k = sin(an * 44) * .55; N = [q[0] / R + k * n[0] * .2 - k * q[1] * .5, q[1] / R + k * q[0] * .5, q[2] / R] } } } }
    if (!N) continue; const m = hypot(N[0], N[1], N[2]); const rx = 2 * N[2] / m * N[0] / m, ry = 2 * N[2] / m * N[1] / m, rz = 2 * (N[2] / m) ** 2 - 1, e = rx * .62 + ry * .78;
    let v = .5 - .36 * ry + .14 * rz + .95 * exp(-(((e + .62) / .16) ** 2)) + .34 * exp(-(((e + .08) / .07) ** 2)) - .42 * exp(-(((e - .42) / .16) ** 2)) + .3 * exp(-(((e - .86) / .1) ** 2)) - edge * .12;
    v = clamp(v) * 5; const lo = floor(v), t = clamp((v - lo - .5) * 5 + .5), A = ramp[lo], B = ramp[min(5, lo + 1)], k = (j * S + i) * 4; for (let q = 0; q < 3; q++) d[k + q] = lerp(A[q], B[q], t); d[k + 3] = 255 }
  x.putImageData(im, 0, 0); const o = document.createElement('canvas'), z = p + 4; o.width = o.height = z; const y = o.getContext('2d'); y.imageSmoothingQuality = 'high';
  const sil = document.createElement('canvas'); sil.width = sil.height = S; const w = sil.getContext('2d'); w.drawImage(c, 0, 0); w.globalCompositeOperation = 'source-in'; w.fillStyle = INK; w.fillRect(0, 0, S, S);
  const kw = max(1, p * .022); for (let a = 0; a < 8; a++) y.drawImage(sil, 2 + cos(a * PI / 4) * kw, 2 + sin(a * PI / 4) * kw, p, p); y.drawImage(c, 2, 2, p, p); return o;
}
export const COIN = { flat: [], spin: [], big: [], p: 0 };
function makeCoins(p) { p = round(p); if (COIN.p === p) return; COIN.p = p; const r = rng(5); COIN.flat = []; COIN.spin = []; for (let i = 0; i < 12; i++) COIN.flat.push(coinSprite(p, i < 9 ? 1.02 + r() * .32 : .35 + r() * .5, PI / 2 + (r() - .5) * (i < 9 ? .5 : 1.6), r() * TAU)); for (let i = 0; i < 12; i++) COIN.spin.push(coinSprite(round(p * .92), i / 12 * PI + .1, PI / 2 + .5, i * .4)) }
// The first coin, big enough to read the edge of. One frame of the turn is made at a time so the page opens at once.
export function bigCoin(i, p) { p = round(p); if (COIN.bp !== p) { COIN.bp = p; COIN.big = [] } const N = 36; i = ((i % N) + N) % N; return COIN.big[i] || (COIN.big[i] = coinSprite(p, i / N * TAU + .001, PI / 2 + .35, .4)) }
const pow1 = v => v <= 0 ? 0 : Math.pow(v, 1.15);
function heapSprite(w, h, cs, n, seed) { return sprite(w, h + cs, px(), c => { const r = rng(seed), A = []; for (let i = 0; i < n; i++) { const u = (r() + r() + r()) / 3 * 2 - 1; A.push([u, pow1(1 - abs(u) * 1.02), r(), floor(r() * 14), r()]) }
  const b = h + cs * .42; if (n > 14) { c.fillStyle = INK; c.fill(spl(`${w * .04},${b + cs * .1}! ${w * .14},${b - h * .2} ${w * .34},${b - h * .72} ${w * .5},${b - h * .94} ${w * .66},${b - h * .7} ${w * .86},${b - h * .2} ${w * .96},${b + cs * .1}!`)) }
  A.sort((a, b) => b[1] * b[2] - a[1] * a[2]); for (const [u, q, z, k, j] of A) { const x = w / 2 + u * (w - cs) * .5, y = b - h * q * z * .92, im = COIN.flat[q * z > .75 && j < .3 ? 9 + k % 3 : k % 9]; c.drawImage(im, x - cs / 2, y - cs / 2, cs, cs) } }) }

// ---------- baking
const A = { key: '', bg: '' };
function bake(act) {
  const G = geo(), k = kit.gen + ':' + act; if (A.key === k) return G; A.key = k; const P = palOf(act), S = px();
  makeCoins(G.heap.c * S); A.heaps = []; A.moon = sprite(G.moon.r * 2 + 8, G.moon.r * 2 + 8, S, c => paintMoon(c, G.moon.r, P), -G.moon.r - 4, -G.moon.r - 4);
  A.plank = sprite(G.W, G.plank.h + 26, S, c => paintPlank(c, G, P), 0, -24); A.mast = null; A.sail = null; A.sea = null; A.bg = '';
  return G;
}
function paintBg(c, G, P) {
  const { W, H, moon: m, sea, k } = G, S = px(); c.setTransform(S, 0, 0, S, 0, 0); c.fillStyle = P.paper; c.fillRect(0, 0, W, H);
  const p = new Path2D(), n = 30; for (let i = 0; i < n; i++) { const a = (i + .5) / n * TAU, w = TAU / n * .27; p.moveTo(m.x + cos(a) * m.r * .9, m.y + sin(a) * m.r * .9); p.lineTo(m.x + cos(a - w) * 2200, m.y + sin(a - w) * 2200); p.lineTo(m.x + cos(a + w) * 2200, m.y + sin(a + w) * 2200); p.closePath() } c.fillStyle = P.pale; c.fill(p);
  const kk = G.land ? 1.7 : 1; c.lineWidth = 1.3 * kk; c.strokeStyle = P.dusk; for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(m.x, m.y, m.r + (20 + i * i * 1.5 + i * 9) * kk, 0, TAU); c.stroke() }
  c.fillStyle = P.sand; c.fillRect(0, sea.f - 2, W, H); c.fillStyle = P.sand2; c.fill(spl(`-20,${sea.f}! ${W * .3},${sea.f + 4} ${W * .7},${sea.f + 2} ${W + 20},${sea.f}! ${W + 20},${H}! ${W * .62},${H}! ${W * .2},${sea.f + 90 * kk} ${W * .1},${sea.f + 30 * kk}`));
  const r = rng(77), w = new Path2D(), w2 = new Path2D(); for (let i = 0; i < 80; i++) { const q = Math.pow(r(), 1.6), y = sea.f + 6 + q * (G.plank.y - sea.f), x = r() * W, l = (16 + q * 90) * kk; wedge(i % 4 ? w : w2, x - l, y, x, y + (r() - .5) * 10 * kk, x + l, y + 2, (1 + q * 4.4) * kk, .5) } c.fillStyle = P.g1; c.fill(w); c.fillStyle = P.g2; c.fill(w2);
  // ribs of a wreck, far off: the rest of the ship this mast came from
  const rib = (x, y, s, fl) => { c.save(); c.translate(x, y); c.scale(s * fl, s); const a = new Path2D(); for (const [bx, h, b] of [[0, 96, 46], [26, 120, 54], [54, 132, 56], [84, 124, 50], [112, 98, 40]]) spl(`${bx},4! ${bx - b * .4},${-h * .4} ${bx - b * .2},${-h * .85} ${bx + b * .45},${-h}! ${bx + b * .1},${-h * .8} ${bx - b * .02},${-h * .4} ${bx + 10},4!`, true, a); spl('-30,6! 40,-6 130,-4 176,8! 130,14 20,14', true, a); if (P.act > 1) { c.lineWidth = 5; c.strokeStyle = P.act === 2 ? COLDP : BONE; c.stroke(a) } c.fillStyle = INK; c.fill(a); c.restore() };
  if (G.land) { rib(150, sea.f + 22, .8, -1); rib(W * .86, sea.f + 26, .62, 1) } else rib(W - 92, sea.f + 13, .4, 1);
}
function paintMoon(c, r, P) {
  c.fillStyle = P.moon; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); c.save(); c.beginPath(); c.arc(0, 0, r - 1, 0, TAU); c.clip(); c.scale(r / 100, r / 100); const d = P.dot;
  const maria = new Path2D(); spl('-96,-8 -84,-46 -58,-66 -30,-62 -14,-48 -26,-36 -48,-38 -50,-22 -72,-8 -66,10 -84,22', true, maria); spl('22,-92 48,-86 62,-70 52,-62 34,-74', true, maria); spl('58,-10 78,-16 96,2 94,34 76,56 66,46 74,28 62,14', true, maria);
  halftone(c, maria, [-100, -100, 100, 100], d, .42, P.moonDot, (x, y) => .34 + .28 * sin(x * .06 + y * .05)); halftone(c, null, [-100, -100, 100, 100], d, .42, P.moonDot, (x, y) => clamp((hypot(x + 16, y + 22) - 94) / 26) * .6);
  c.fillStyle = P.moonDot; c.fill(cut('28,-58 48,-50 62,-34 1.4 .5; 26,-50 44,-42 56,-26 1 .5; 24,-42 38,-35 48,-20 .8 .5; 76,-44 86,-28 90,-14 1.6 .5; 70,-40 80,-26 84,-14 1 .5; -20,-78 -4,-84 12,-82 1.6 .5')); c.restore();
}
function paintPlank(c, G, P) {
  const W = G.W, h = G.plank.h, k = G.land ? 1.6 : 1, top = spl(`-10,-18! ${W * .3},-20 ${W * .7},-17 ${W + 10},-19! ${W + 10},4! -10,4!`); key(c, top, PALE, 2.5 * k, INK);
  const w = new Path2D(), r = rng(12); for (let i = 0; i < 46; i++) { const x = r() * W, y = -15 + r() * 15, l = (14 + r() * 60) * k; wedge(w, x - l, y, x, y + (r() - .5) * 3, x + l, y, (1 + r() * 1.5) * k, .5) } c.fillStyle = INK; c.fill(w);
  if (P.act === 3) { c.fillStyle = BONE; c.fillRect(-10, 0, W + 20, 3 * k) }
  c.fillStyle = INK; c.fill(spl(`-10,1! ${W * .4},3 ${W * .8},0 ${W + 10},2! ${W + 10},${h - 1}! ${W * .75},${h + 1} ${W * .35},${h - 2} -10,${h}!`));
  const u = new Path2D(); for (let i = 0; i < 30; i++) { const x = r() * W, y = 4 + r() * (h - 8), l = (20 + r() * 70) * k; if (abs(x - G.price.x) < G.price.w * .9) continue; wedge(u, x - l, y, x, y + (r() - .5) * 5, x + l, y + 1, (.8 + r()) * k, .5) } c.fillStyle = '#5b5146'; c.fill(u);
}
// The mast of the wreck: your stall's spine. Yard, ratlines, one nail for everything.
function paintMast(c, G) {
  const { mast: m, sail: s, plank } = G, k = G.land ? 2 : 1, w = m.w, x = m.x, y0 = m.top, y1 = plank.y - 4, h = y1 - y0;
  const pole = spl(`${x - w * .36},${y0 - 4 * k}! ${x + w * .1},${y0 - 9 * k}! ${x + w * .4},${y0 - 2 * k}! ${x + w * .5},${y0 + h * .4} ${x + w * .74},${y1}! ${x - w * .74},${y1}! ${x - w * .5},${y0 + h * .4}`);
  key(c, pole, INK, 2.6 * k, BONE); c.fillStyle = BONE; const g = new Path2D(), r = rng(4); for (let i = 0; i < 16; i++) { const y = y0 + 8 + r() * (h - 40 * k), xx = x + (r() - .62) * w * .55; wedge(g, xx, y, xx + (r() - .5) * 2 * k, y + 14 * k, xx, y + (24 + r() * 30) * k, (1 + r() * 1.3) * k, .5) } c.fill(g);
  // iron bands
  for (const q of [.16, .52]) { const y = y0 + h * q; c.fillStyle = BONE; c.fillRect(x - w * .66, y - 2 * k, w * 1.32, 1.6 * k); c.fillRect(x - w * .66, y + 5 * k, w * 1.32, 1.6 * k) }
  const Y = s.y - 1 * k, yard = spl(`${s.x - 13 * k},${Y - 3 * k}! ${s.x - 6 * k},${Y - 8 * k} ${s.x + s.w * .5},${Y - 9 * k} ${x + w},${Y - 7 * k}! ${x + w},${Y + 3 * k}! ${s.x + s.w * .5},${Y + 2 * k} ${s.x - 6 * k},${Y + 1.5 * k}`); key(c, yard, INK, 2.4 * k, BONE);
  c.fillStyle = BONE; c.fill(cut(`${s.x},${Y - 4 * k} ${s.x + s.w * .3},${Y - 6 * k} ${s.x + s.w * .7},${Y - 5 * k} ${1.8 * k} .5`));
}
function paintSail(c, G, P) {
  const { w, h } = G.sail, k = G.land ? 2 : 1, body = spl(`0,0! ${w * .3},${2 * k} ${w * .7},${1 * k} ${w},0! ${w - 1 * k},${h * .4} ${w + 1 * k},${h * .8} ${w - 3 * k},${h - 9 * k}! ${w * .9},${h - 2 * k} ${w * .84},${h - 13 * k}! ${w * .72},${h - 3 * k} ${w * .6},${h}! ${w * .5},${h - 11 * k} ${w * .42},${h - 6 * k}! ${w * .3},${h - 1 * k} ${w * .22},${h - 2 * k}! ${w * .16},${h - 15 * k} ${w * .1},${h - 7 * k}! ${2 * k},${h - 4 * k}! ${3 * k},${h * .6} ${-1 * k},${h * .3}`);
  key(c, body, P.sail, 3 * k, BONE); c.lineWidth = 1.6 * k; c.strokeStyle = INK; c.stroke(body); c.save(); c.clip(body);
  halftone(c, null, [0, 0, w, h], (P.act === 2 ? 8 : 6) * (G.land ? 1.4 : 1), .42, INK, (x, y) => max(clamp((y / h - .62) / .4) * .7, clamp((x / w - .86) / .14) * .5, clamp(.12 - y / h) * 6));
  c.fillStyle = INK; c.fill(cut(`${w * .1},0 ${w * .07},${h * .4} ${w * .12},${h} ${4 * k} .3; ${w * .34},0 ${w * .3},${h * .2} ${w * .33},${h * .42} ${2.6 * k} .2; ${w * .68},0 ${w * .72},${h * .3} ${w * .69},${h * .5} ${3 * k} .2; ${w * .95},0 ${w * .9},${h * .5} ${w * .96},${h} ${5 * k} .4; ${w * .5},${h} ${w * .47},${h * .86} ${w * .5},${h * .74} ${3 * k} .3`));
  // a patch, sewn on in a hurry
  c.restore(); c.fillStyle = BONE; for (const q of [.06, .28, .5, .72, .94]) { c.beginPath(); c.arc(w * q, 4.5 * k, 1.7 * k, 0, TAU); c.fill() }
}

// ---------- the held-back sea. Its line is drawn on 2s into its own plate.
const smooth = o => o * o * (3 - 2 * o);
function crest(G, x, t, up) { const m = G.moon, k = G.land ? 1 : .55, d = (x - m.x) / (m.r * 1.05), o = clamp((abs(x - m.x) - m.r * .9) / (m.r * 1.3)); return G.sea.y - (G.land ? 26 : 22) * exp(-d * d) - (G.land ? 84 : 40) * smooth(o) - up * (G.land ? 74 : 44) + sin(x * .012 / k + t * .7) * 4 * k + sin(x * .031 / k - t * 1.1) * 2 * k }
function paintSea(c, G, P, t, up) {
  const { W, sea, moon: m, land } = G, k = land ? 1.75 : 1, p = [[-60, sea.f + 3, 1], [-60, crest(G, -60, t, up), 1]], ln = new Path2D(); let i = 0;
  for (let x = land ? -70 : -40; x < W + 40; i++) { const st = (land ? 104 : 56) * (1 + .45 * sin(i * 2.7 + .6)), n = exp(-(((x + st / 2 - m.x) / m.r) ** 2)), h = st * (.62 + .16 * sin(i * 1.9 + 1) - n * .14) * (1 + up * .55) + sin(t * 1.4 + i * 2.3) * 3 * k, y = crest(G, x + st / 2, t, up), X = u => x + u * st, cu = sin(t * 1.1 + i) * .03 + up * .05, Y = v => y - h * v;
    p.push([X(0), y + 6 * k, 0], [X(.22), Y(.26), 0], [X(.42), Y(.66), 0], [X(.62), Y(.95), 0], [X(.84 + cu), Y(1.05), 0], [X(1.06 + cu), Y(.95), 0], [X(1.2 + cu), Y(.74), 0], [X(1.28 + cu), Y(.4), 1], [X(1.17 + cu), Y(.62), 0], [X(1.15 + cu), Y(.46), 1], [X(1.08 + cu), Y(.7), 0], [X(1.05 + cu), Y(.58), 1], [X(.96 + cu), Y(.75), 0], [X(.8), Y(.7), 0], [X(.7), Y(.48), 0], [X(.74), Y(.2), 0], [X(.92), Y(-.04), 0], [X(1.1), y + 5 * k, 0]);
    wedge(ln, X(.06), Y(-.1), X(.4), Y(.34), X(.68), Y(.86), 2.8 * k, .6); wedge(ln, X(.16), Y(-.2), X(.44), Y(.18), X(.6), Y(.6), 2.3 * k, .6); wedge(ln, X(.3), Y(-.26), X(.5), Y(.0), X(.58), Y(.34), 1.9 * k, .6); wedge(ln, X(.72), Y(.92), X(1.0 + cu), Y(1.0), X(1.17 + cu), Y(.7), 2 * k, .4); wedge(ln, X(.74), Y(.8), X(.92 + cu), Y(.86), X(1.05 + cu), Y(.74), 1.4 * k, .4); x += st * 1.24 }
  p.push([W + 30, crest(G, W + 30, t, up), 1], [W + 30, sea.f + 3, 1]); const body = spl(p, true, new Path2D(), .42);
  const K = land ? 13 : 10, N = land ? 26 : 20; for (let j = 0; j < K; j++) { const v = (j + 1 - (t * .16 % 1)) / K; if (v <= .03) continue; const q = Math.pow(v, 1.25), hi = [], lo = [];
    for (let a = 0; a <= N; a++) { const x = -10 + (W + 20) * a / N, y = lerp(crest(G, x, t, up) + 14 * k, sea.f, q) + sin(x * .02 / k + j * 1.3 + t * .5) * 3 * k * (1 - q), th = (.35 + 1.5 * (1 - q) * (.5 + .5 * sin(x * .024 / k + j * 2.1 - t * .4)) + .3) * k * min(1, v * 8); hi.push([x, y - th / 2]); lo.push([x, y + th / 2]) }
    ln.moveTo(hi[0][0], hi[0][1]); for (const z of hi) ln.lineTo(z[0], z[1]); for (const z of lo.reverse()) ln.lineTo(z[0], z[1]); ln.closePath() }
  c.lineWidth = 2.4 * k; c.strokeStyle = P.foam; c.stroke(body); c.fillStyle = P.sea; c.fill(body); c.fillStyle = P.foam; c.fill(ln);
  c.save(); c.clip(body); c.beginPath(); c.arc(m.x, m.y, m.r, 0, TAU); c.clip(); c.fillStyle = P.seaIn; c.fillRect(m.x - m.r, m.y - m.r, m.r * 2, m.r * 2); c.fillStyle = P.seaInLine; c.fill(ln); c.restore();
  const f = new Path2D(); for (let a = 0; a < 9; a++) { const x = m.x + sin(a * 5.1 + t * .4) * m.r * .7, y = sea.f - 3 * k - a * 2.6 * k; wedge(f, x - 18 * k, y, x, y + 1, x + 18 * k, y, 2.4 * k, .5) } c.fillStyle = P.seaIn; c.fill(f);
  const D = col => { c.fillStyle = col; c.beginPath(); for (let a = 0; a < 14; a++) { const u = (a * .618 + t * .07 * (1 + a % 3 * .3)) % 1, x0 = m.x + ((a * 97 % 100) / 50 - 1) * m.r * 1.25, y0 = crest(G, x0, t, up) - 12 * k, x = lerp(x0, m.x, u * .5), y = y0 - u * m.r * .34, r = (1 - u) * 3 * k; c.moveTo(x, y - r * 2.6); c.quadraticCurveTo(x + r * 1.2, y, x, y + r); c.quadraticCurveTo(x - r * 1.2, y, x, y - r * 2.6) } c.fill() };
  D(P.sea); c.save(); c.beginPath(); c.arc(m.x, m.y, m.r, 0, TAU); c.clip(); D(P.seaIn); c.restore();
}

// ---------- people
export const queueSize = n => n <= 1 ? 0 : n <= 15 ? n - 1 : min(64, round(14 + 8.5 * Math.log2(n / 15)));
function qAt(G, u) { const p = G.q, n = p.length - 1, f = clamp(u) * n, i = min(n - 1, floor(f)), t = f - i, g = (a, k) => p[clamp(a, 0, n)][k], cr = k => { const a = g(i - 1, k), b = g(i, k), c = g(i + 1, k), d = g(i + 2, k); return .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t) }; return [cr(0), cr(1), max(4, cr(2))] }
export const crowdState = { n: 0, shift: 0, served: 0, walk: [] };
function drawQueue(c, G, P, t, dt, want) {
  const C = crowdState, S = px(), W = C.wave; C.shown = C.shown === undefined ? want : C.shown + (want - C.shown) * (1 - exp(-dt * 5)); C.shift *= exp(-dt * 9); const n = Math.ceil(C.shown - .02); if (W) W.at += dt;
  for (let i = n - 1; i >= 0; i--) {
    const z = i === n - 1 ? 1 - clamp(n - C.shown) : 1, u = Math.pow(max(0, i + C.shift) / 39, .82), [x0, y, h] = qAt(G, u), x = x0 + (i > 39 ? (i % 2 ? 1 : -1) * h * .8 : 0) - (1 - z) * h * 1.6, id = i + C.served, hop = C.shift > .05 ? abs(sin(t * 14 + id)) * h * .03 * min(1, C.shift * 3) : 0;
    if (h > 14) { c.fillStyle = P.shade; c.beginPath(); const a = clamp((x - G.moon.x) / G.moon.r, -.6, .9); c.moveTo(x - h * .13, y); c.lineTo(x + h * .15, y); c.lineTo(x + h * (.2 + a * .4), y + h * .24); c.lineTo(x + h * (-.06 + a * .4), y + h * .24); c.fill() }
    let mood = 'idle', q = 0; if (W) { const w = (W.at - i * .035) / (W.kind === 'scared' ? .7 : .38); if (w > 0 && w < 1) { mood = W.kind; q = w } }
    drawFolk(c, folkAt(id), x, y - hop, h, t, { seed: id, act: P.act, px: S, mood, u: q });
  }
  // people leaving, faster than they came
  for (let i = C.walk.length - 1; i >= 0; i--) { const w = C.walk[i]; w.t += dt; if (w.t < 0) continue; if (w.t > 1.5) { C.walk.splice(i, 1); continue } drawFolk(c, folkAt(w.k), w.x - (90 + w.t * w.t * 240) * G.k * w.t, w.y - abs(sin(w.t * 15)) * w.h * .1, w.h, t, { seed: w.k, act: P.act, px: S, flip: true, lamp: 0 }) }
}
export const crowdMood = kind => { crowdState.wave = { kind, at: 0 } };
export function sendHome(n) { const G = geo(), C = crowdState; for (let i = 0; i < min(n, 12); i++) { const [x, y, h] = qAt(G, Math.pow(i * 1.7 / 39, .82)); C.walk.push({ x, y, h, k: i * 5 + C.served, t: -i * .05 }) } }
export function nextInLine() { crowdState.shift = min(2, crowdState.shift + 1); crowdState.served++ }

// ---------- public
export const wealthTier = m => m < 1 ? 0 : clamp(1 + floor(Math.log10(m) * .8), 0, 20);
const heapDims = (G, tier) => { const q = clamp(tier / 18); return [G.heap.w * (.5 + .55 * Math.pow(q, .7)), G.heap.h * (.12 + 1.5 * Math.pow(q, 1.1)), round(4 + 150 * Math.pow(q, 1.15))] };
export const stage = {
  geo, pal: palOf,
  // Paints the paper onto the background canvas when something changed. Other screens that paint on kit.bg must call stage.dirty().
  dirty() { A.bg = '' },
  paper(act = 1) { const G = bake(act), k = A.key; if (A.bg !== k) { A.bg = k; paintBg(kit.bg, G, palOf(act)) } return G },
  /** layer: 'sky' (Moon, sea), 'crowd', 'mast', 'plank', 'heap'. o: {up: 0..1 how far the sea has climbed, crowd, money, rise} */
  draw(app, c, L, t, layer, o = {}) {
    const act = o.act || (app && app.v && app.v.act) || 1, G = bake(act), P = palOf(act), m = G.moon;
    if (layer === 'sky') {
      const y = m.y + (o.moonUp || 0); if (!o.noMoon) c.drawImage(A.moon, m.x - m.r - 4, y - m.r - 4, A.moon.w, A.moon.h); if (o.noSea) return;
      const up = clamp(o.up || 0), fps = 12, f = floor(t * fps), top = floor(G.sea.y - m.r * 1.25), h = G.sea.f + 8 - top;
      if (!A.sea) { A.sea = document.createElement('canvas'); A.sea.width = kit.cv.width; A.sea.height = Math.ceil(h * px()); A.seaF = -1 }
      if (A.seaF !== f) { A.seaF = f; const x = A.sea.getContext('2d'), S = px(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, A.sea.width, A.sea.height); x.setTransform(S, 0, 0, S, 0, -top * S); paintSea(x, G, P, f / fps, up) }
      c.drawImage(A.sea, 0, top + (o.seaDrop || 0), G.W, A.sea.height / px());
    } else if (layer === 'crowd') drawQueue(c, G, P, t, kit.dt, o.n ?? queueSize(app.v.crowd));
    else if (layer === 'mast') { if (!A.mast) { A.mast = sprite(G.W - G.sail.x + 40, G.plank.y - G.mast.top + 30, px(), x => paintMast(x, G), G.sail.x - 40, G.mast.top - 30) } put(c, A.mast) }
    else if (layer === 'sail') { const s = G.sail, sh = o.h || s.h, kk = round(sh); if (!A.sail || A.sailH !== kk) { A.sailH = kk; A.sail = sprite(s.w + 16, sh + 16, px(), x => paintSail(x, { ...G, sail: { ...s, h: sh } }, P), -8, -8) }
      const im = A.sail, n = G.land ? 30 : 18, sw = im.width / n, dw = im.w / n, a = G.land ? 2 : 1.1; for (let i = 0; i < n; i++) { const u = i / n, e = (sin(u * 5 - t * 1.7) * 1.3 + sin(u * 9 - t * 2.9) * .6) * a * (1 + (o.gust || 0)); c.drawImage(im, i * sw, 0, sw, im.height, s.x - 8 + i * dw, (o.y || s.y) - 8, dw + .7, im.h + e) } }
    else if (layer === 'heap') { const tier = wealthTier(o.money ?? app.v.money); if (!tier) return; const [w, h, n] = heapDims(G, tier), im = A.heaps[tier] || (A.heaps[tier] = heapSprite(w, h, G.heap.c, n, 9 + tier)), x = G.heap.x + (G.heap.w - w) * .62; G.heapNow = { x, w, h }; const b = o.bump || 0; c.save(); c.translate(x + w / 2, G.plank.y - 2); c.scale(1 + b * .03, 1 - b * .06); c.drawImage(im, -w / 2, -h - G.heap.c * .6, im.w, im.h); c.restore(); glints(c, G, t, tier) }
    else if (layer === 'plank') { c.save(); c.translate(0, G.plank.y); put(c, A.plank); c.restore() }
  },
  /** Everything behind an overlay: the stall with nobody trading. */
  drawBackdrop(app, c, L, t) {
    const v = app.v || {}, act = v.act || 1, G = stage.paper(act); stage.draw(app, c, L, t, 'sky', { act }); stage.draw(app, c, L, t, 'crowd', { act, n: queueSize(v.crowd || 1) }); stage.draw(app, c, L, t, 'plank', { act }); c.fillStyle = INK; c.fillRect(0, G.plank.y + G.plank.h - 2, G.W, G.H);
  },
};
function glints(c, G, t, tier) { const h = G.heapNow, p = new Path2D(); let any = 0; for (let i = 0; i < min(7, tier); i++) { const q = t * .42 + i * .37, u = q % 1.6; if (u > .42) continue; const a = sin(u / .42 * PI), r = rng(floor(q / 1.6) * 31 + i * 7), x = h.x + h.w * (.2 + .6 * r()), v = abs((x - h.x) / h.w * 2 - 1), y = G.plank.y - 5 - h.h * (1 - v) * r() * .9 - 3, z = a * (G.land ? 17 : 10); any = 1; p.moveTo(x, y - z); for (const [X, Y] of [[.13, -.13], [1, 0], [.13, .13], [0, 1], [-.13, .13], [-1, 0], [-.13, -.13]]) p.lineTo(x + X * z, y + Y * z); p.closePath() } if (any) { c.fillStyle = PALE; c.fill(p) } }
