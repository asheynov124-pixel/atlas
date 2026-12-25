// Shared pieces for the posters: type that fills its box, torn edges, rays, cloud scrolls, a very small stall, and a cupboard for sprites.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, hypot, spl, wedge, cut, key, sprite, NUM, LAB, goldGrad } from '../ink.js';
import { kit, px } from '../../ui/kit.js';

// ---------- cupboard: things are cut once per size of paper
const CUP = new Map(); let gen = -1;
export function shelf(id, w, h, s, draw, ox = 0, oy = 0) { if (gen !== kit.gen) { CUP.clear(); gen = kit.gen } let v = CUP.get(id); if (!v) { v = sprite(w, h, s, draw, ox, oy); CUP.set(id, v) } return v }
export const clearShelf = pre => { for (const k of [...CUP.keys()]) if (!pre || k.startsWith(pre)) CUP.delete(k) };
// a full-screen plate, with room round the edge for shaking
export const plate = (id, L, draw) => shelf(id, L.W + 24, L.H + 24, px(), draw, -12, -12);
export const lay = (c, s) => c.drawImage(s, s.ox, s.oy, s.w, s.h);

// ---------- type cut to fill a box exactly
const BB = new Map();
function box(c, s, f, ls) { const k = f + ls + s; let b = BB.get(k); if (!b) { c.save(); c.font = `900 200px ${f}`; if (c.letterSpacing !== undefined) c.letterSpacing = ls * 2 + 'px'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; const m = c.measureText(s); b = [-m.actualBoundingBoxLeft / 2, (m.actualBoundingBoxRight) / 2, m.actualBoundingBoxAscent / 2, m.actualBoundingBoxDescent / 2]; c.restore(); BB.set(k, b) } return b }
export function block(c, s, x, y, w, h, col, { f = NUM, ls = 0, gold = 0, key: kw = 0, kc = INK, back = null, bx = 0, by = 0 } = {}) {
  const b = box(c, s, f, ls), bw = b[1] - b[0], bh = b[2] + b[3];
  const go = (dx, dy, fill, st) => { c.save(); c.translate(x + dx, y + h + dy); c.scale(w / bw, h / bh); c.font = `900 100px ${f}`; if (c.letterSpacing !== undefined) c.letterSpacing = ls + 'px'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    if (st) { c.lineJoin = 'round'; c.lineWidth = st * 2 / Math.sqrt(w / bw * h / bh); c.strokeStyle = fill; c.strokeText(s, -b[0], -b[3]) } else { c.fillStyle = fill; c.fillText(s, -b[0], -b[3]) } c.restore() };
  if (kw) { if (gold || back) go(bx || gold, by || gold, kc, kw); go(0, 0, kc, kw) }
  if (gold) { go(gold, gold * 1.05, GOLD[2]); go(gold * .66, gold * .7, GOLD[3]) }
  if (back) go(bx, by, back);
  go(0, 0, col);
}
export const ratio = (c, s, f = NUM, ls = 0) => { const b = box(c, s, f, ls); return (b[1] - b[0]) / (b[2] + b[3]) }; // natural width / height

// ---------- paper
// a shape whose near edge is torn: everything on the far side of the line through (x,y) facing angle a
export function torn(x, y, a, size, seed = 1, d = 1) { const r = rng(seed), p = new Path2D(), ca = cos(a), sa = sin(a), N = 46, P = (u, v) => [x + ca * v - sa * u, y + sa * v + ca * u];
  p.moveTo(...P(-size, size * 2)); for (let i = 0; i <= N; i++) { const u = -size + 2 * size * i / N; p.lineTo(...P(u + (r() - .5) * size / N, (r() - .5) * 9 * d + (i % 5 === 2 ? 12 * d * r() : 0) + sin(i * .7 + seed) * 7 * d)) } p.lineTo(...P(size, size * 2)); p.closePath(); return p }
export function rays(x, y, r0, R, n, w = .27, off = .5) { const p = new Path2D(); for (let i = 0; i < n; i++) { const a = (i + off) / n * TAU, q = TAU / n * w; p.moveTo(x + cos(a) * r0, y + sin(a) * r0); p.lineTo(x + cos(a - q) * R, y + sin(a - q) * R); p.lineTo(x + cos(a + q) * R, y + sin(a + q) * R); p.closePath() } return p }
// a bank of carved cloud: rolls authored as scrolls, w wide, facing right. ink on paper or the other way about
export function cloud(c, x, y, s, fill, line, kw = 4, flip = 1) { c.save(); c.translate(x, y); c.scale(s * flip, s);
  const b = spl('-210,40! -196,8 -164,-2 -140,6! -142,-34 -112,-62 -76,-52 -60,-36! -52,-82 -8,-108 38,-94 60,-62! 84,-84 124,-74 134,-44 128,-24! 160,-30 190,-10 196,40! 130,52 60,44 -20,54 -110,44');
  key(c, b, fill, kw / s, line); c.fillStyle = line;
  c.fill(cut('-134,8 -122,-48 -72,-40 7 .5; -72,-40 -48,-22 -70,-4 5 .4; -70,-4 -96,2 -96,-18 4 .5; -52,-30 -26,-98 34,-78 8 .5; 34,-78 66,-50 40,-24 6 .4; 40,-24 6,-10 6,-42 5 .4; 6,-42 16,-56 26,-46 3 .5; 70,-56 110,-76 122,-38 6 .5; 122,-38 116,-12 92,-22 5 .4; -186,30 -120,18 -30,34 5 .5; -20,30 60,14 170,28 6 .5; -150,42 -80,34 0,46 3.4 .5; 60,38 110,30 180,38 3.4 .5'));
  c.restore() }
// your stall, seen from a long way up. box about 150 wide, stands on y = 0, centred
export function smallStall(c, ink = INK, paper = BONE, lit = true) {
  key(c, spl('-70,-34! -40,-37 20,-35 72,-38! 74,-29! 62,-28! 66,0! 57,0! 52,-28! -48,-27! -55,0! -64,0! -58,-27! -71,-26!'), ink, 2.6, paper);
  key(c, spl('-36,-37! -36,-52 -30,-58 -29,-68! -20,-68! -19,-58 -13,-52 -13,-37!'), ink, 2, paper); c.fillStyle = RED; c.fill(spl('-32,-39! -32,-49 -24,-51 -17,-49 -17,-39!'));
  // you, looking up
  key(c, spl('8,-36! 4,-62 8,-80 20,-88! 14,-94 12,-104 18,-113 24,-117! 30,-124 42,-122 48,-112 47,-101! 56,-96 66,-98 76,-90! 66,-90 56,-88 47,-90! 56,-80 60,-60 60,-36!'), ink, 2.6, paper);
  c.fillStyle = paper; c.fill(cut('16,-108 20,-112 25,-111 2 .5; 18,-80 14,-60 16,-40 2.6 .5; 48,-80 50,-60 50,-40 2.6 .5; 34,-78 30,-58 34,-40 2 .5'));
  c.lineWidth = 7; c.strokeStyle = paper; c.stroke(spl('66,-34! 68,-90 64,-140! 84,-146!', false)); c.lineWidth = 3.4; c.strokeStyle = ink; c.stroke(spl('66,-34! 68,-90 64,-140! 84,-146!', false));
  c.save(); c.translate(84, -146); key(c, spl('-3,-1! 3,-1! 9,7! 10,11! 8,30! -8,30! -10,11! -9,7!'), ink, 2, paper); c.fillStyle = lit ? GOLD[4] : paper; c.fill(spl('-6,12! 6,12! 5,26! -5,26!')); c.restore();
}
// stage shake in whole pixels, quieted for people who ask
export const jolt = (a, k, n = 9) => kit.calm || a > .42 || a < 0 ? [0, 0] : [Math.round(sin(a * 97 + 1) * k * (1 - a / .42)), Math.round(cos(a * 83) * k * (1 - a / .42))];
export const slam = (a, d = .16, k = 1.7) => a <= 0 ? 0 : a >= d ? 1 + .05 * sin((a - d) * 34) * Math.exp(-(a - d) * 11) : lerp(k, 1, Math.pow(a / d, 2)); // scale of a thing landing
export const out3 = q => 1 - Math.pow(1 - clamp(q), 3);
// ---------- woodwork
// one face of a crate: q = 4 corners (tl tr br bl); boards run along it, grain and nails are gouged in
export function face(c, q, n, fill, line, seed = 1, { kw = 4, grain = 1, nails = true, vert = false, out = true } = {}) {
  const r = rng(seed * 7 + 3), at = (u, v) => { const a = lerp(q[0][0], q[1][0], u), b = lerp(q[0][1], q[1][1], u), d = lerp(q[3][0], q[2][0], u), e = lerp(q[3][1], q[2][1], u); return [lerp(a, d, v), lerp(b, e, v)] }, A = vert ? (u, v) => at(v, u) : at;
  const sh = new Path2D(); // boards end unevenly
  const pts = []; const push = (u, v) => pts.push(at(u, v));
  push(0, 0); push(1, 0); push(1, 1); push(0, 1); sh.moveTo(...pts[0]); for (const p of pts) sh.lineTo(...p); sh.closePath();
  if (out) { c.lineJoin = 'round'; c.lineWidth = kw * 2; c.strokeStyle = line; c.stroke(sh) } c.fillStyle = fill; c.fill(sh);
  const p = new Path2D(), S = hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) / 100;
  for (let i = 1; i < n; i++) { const v = i / n, a = A(-.01, v), b = A(1.01, v + (r() - .5) * .02), m = A(.5, v + (r() - .5) * .03); wedge(p, a[0], a[1], m[0], m[1], b[0], b[1], kw * 1.5, .5); const m2 = A(.5, v); p.moveTo(...a); p.lineTo(...m2); p.lineTo(...b); p.lineTo(b[0] + .8, b[1] + 1.6); p.lineTo(m2[0], m2[1] + 1.6); p.lineTo(a[0], a[1] + 1.6); p.closePath() }
  for (let i = 0; i < n; i++) for (let k = 0; k < 3 * grain; k++) { const v = (i + .2 + r() * .6) / n, u = r() * .7, l = .12 + r() * .3, a = A(u, v), b = A(min(.98, u + l), v + .02), m = A(u + l / 2, v + (r() - .5) * .1); wedge(p, a[0], a[1], m[0], m[1], b[0], b[1], kw * (.4 + r() * .5), .4) }
  c.fillStyle = line; c.fill(p);
  if (nails) for (let i = 0; i < n; i++) for (const u of [.05, .95]) { const [x, y] = A(u, (i + .5) / n); c.beginPath(); c.arc(x, y, max(1.2, kw * .42), 0, TAU); c.fill() }
  return sh;
}
// a crate on its own. about 140 x 120, stands on y = 0 at x 0..100 with its side running off to the right
const CR = [ // authored set: front tl tr br bl, back tr, back tl, back br
  [[-2, -84], [98, -88], [100, 0], [2, 2], [136, -116], [34, -110], [138, -30]],
  [[0, -66], [104, -72], [108, 2], [-3, 0], [132, -104], [40, -98], [140, -28]],
  [[3, -96], [82, -92], [80, 3], [0, -2], [128, -122], [48, -124], [122, -26]],
];
export function crate(c, i = 0, mark = '', o = {}) {
  const k = CR[i % 3], A = o.a || BONE, B = o.b || INK, kw = o.kw || 2.6, s = i * 11 + 5;
  const all = new Path2D(); for (const [j, p] of [k[5], k[4], k[6], k[2], k[3], k[0]].entries()) j ? all.lineTo(...p) : all.moveTo(...p); all.closePath(); c.lineJoin = 'round'; c.lineWidth = kw * 4.4; c.strokeStyle = B; c.stroke(all); if (o.rim) { c.globalCompositeOperation = 'destination-over'; c.lineWidth = kw * 7.6; c.strokeStyle = o.rim; c.stroke(all); c.globalCompositeOperation = 'source-over' }
  face(c, [k[1], k[4], k[6], k[2]], i % 3 === 1 ? 2 : 3, B, A, s + 1, { kw: kw * .8, out: false });
  face(c, [k[5], k[4], k[1], k[0]], 3, i % 2 ? A : DUSK, B, s + 2, { kw: kw * .8, nails: false });
  face(c, [k[0], k[1], k[2], k[3]], i % 3 === 1 ? 3 : 4, A, B, s, { kw });
  // battens
  const L = (u, v) => [lerp(lerp(k[0][0], k[1][0], u), lerp(k[3][0], k[2][0], u), v), lerp(lerp(k[0][1], k[1][1], u), lerp(k[3][1], k[2][1], u), v)], bat = (u0, u1) => { const p = new Path2D(); p.moveTo(...L(u0, -.02)); p.lineTo(...L(u1, -.02)); p.lineTo(...L(u1, 1.02)); p.lineTo(...L(u0, 1.02)); p.closePath(); key(c, p, A, kw * .55, B) };
  bat(-.01, .13); bat(.87, 1.01); c.fillStyle = B; for (const u of [.06, .94]) for (const v of [.1, .5, .9]) { const [x, y] = L(u, v); c.beginPath(); c.arc(x, y, 1.9, 0, TAU); c.fill() }
  if (mark) { const [x, y] = L(.5, .5); c.save(); c.translate(x, y); c.rotate(Math.atan2(k[1][1] - k[0][1], k[1][0] - k[0][0])); if (typeof mark === 'function') mark(c); else { const w = min(62, 34 * ratio(c, mark, LAB)), h = w / ratio(c, mark, LAB); block(c, mark, -w / 2, -h / 2, w, h, o.m || RED, { f: LAB, key: 2.4, kc: A }) } c.restore() }
}
// a thing for sale, tumbling: a corked bottle, a jar, a sack. 60-odd wide, centred
export function good(c, i, A = PALE, B = INK) {
  if (i % 3 === 0) { key(c, spl('-9,-46! 9,-46! 9,-30 20,-16 24,2 22,38 16,44! -16,44! -22,38 -24,2 -20,-16 -9,-30'), A, 3.6, B); c.fillStyle = RED; c.fill(spl('-20,8! -8,2 6,10 20,4! 19,36 14,40! -14,40! -19,36')); c.fillStyle = B; c.fill(spl('-10,-52! 10,-52! 9,-42! -9,-42!')); c.fill(cut('10,-20 17,-4 17,20 4 .4; -13,-12 -17,0 -17,14 2.4 .5')) }
  else if (i % 3 === 1) { key(c, spl('-24,-30! 24,-30! 24,-20! 29,-12 30,26 24,38! -24,38! -30,26 -29,-12 -24,-20!'), A, 3.6, B); key(c, spl('-27,-43! 27,-43! 28,-28! -28,-28!'), INK, 2.6, BONE); c.fillStyle = B; c.fill(cut('-22,6 0,-8 22,4 5 .5; -20,20 2,8 22,20 6 .5; -18,31 4,22 20,32 4 .5; -14,-10 0,-16 14,-10 3 .5')) }
  else { key(c, spl('-8,-40! -16,-48 -6,-52 4,-48 14,-53 18,-44 8,-38! 26,-18 36,10 28,36 0,42 -28,36 -36,8 -24,-20'), B, 3.6, A); c.fillStyle = A; c.fill(cut('-6,-34 -22,-6 -24,24 5 .4; 2,-34 4,0 0,34 5 .4; 8,-34 24,-6 22,22 4 .4')); c.fillStyle = RED; c.fill(spl('-11,-41! 0,-37 11,-41! 10,-34! 0,-31 -10,-34!')) }
}

// ---------- where a boss lives while you trade: behind the mast, right of the glass. Nothing of it may cross x0 to the left or rise above top.
let SL = null, SK = null;
export function slot(L) { if (SK === L && SL) return SL; SK = L; const { W, H, land } = L, py = land ? H - 228 : H - L.bot - 172, q = land ? 1 : min(1, (py - L.top - 146) / 640 / .68); return SL = { x0: land ? W * .605 : 206, x1: W, top: land ? 84 : L.top + 116, yard: land ? py - 362 : py - 242 * q, py, k: land ? 1.9 : 1 } }
// something that loses its temper a little: whole-pixel tremble on 3s
export const shiver = (t, k) => kit.calm || k <= 0 ? 0 : [-1, 1, 0][floor(t * 14) % 3] * Math.ceil(k);
