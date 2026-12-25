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
