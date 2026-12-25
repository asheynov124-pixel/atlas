// The glass: the one object the thumb owns. Local units: x centred on 0, base at 0, mouth at -340.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, hypot, clamp, lerp, rng, spl, wedge, cut, key, halftone, goldGrad, txt, measure, sprite, put, NUM, LAB } from './ink.js';
import { fmt } from '../core/fmt.js';
let WARE_ART = {}; try { WARE_ART = require('./wares.js').WARE_ART || {}; } catch { /* not painted yet */ }

export const BOTTLE = '-30,-342! 30,-342! 34,-334 30,-322! 23,-318! 22,-296 25,-278 42,-260 62,-244 72,-218 73,-190 71,-20 66,-6 56,0! -56,0! -66,-6 -71,-20 -73,-190 -72,-218 -62,-244 -42,-260 -25,-278 -22,-296 -23,-318! -30,-322! -34,-334';
export const INNER = '-17,-336! 17,-336! 16,-296 18,-274 36,-254 55,-238 64,-216 65,-190 63,-26 56,-13! -56,-13! -63,-26 -65,-190 -64,-216 -55,-238 -36,-254 -18,-274 -16,-296';
let pI = null, pB = null;
export const inner = () => pI || (pI = spl(INNER)), outer = () => pB || (pB = spl(BOTTLE));
const BRIM = -227;
// Height of a fill. Up to the brim the rings are evenly spaced; past it the neck gets tight and it creeps towards the lip.
export const ringY = (i, rings = 6) => i <= rings ? -26 - i * (201 / rings) : BRIM - (1 - exp(-(i - rings) * .42)) * 104;

// ---------- baked once per scale
let baked = { k: 0 };
function bake(k) {
  if (baked.k === k) return baked;
  baked = { k,
    back: sprite(168, 362, k, c => { key(c, outer(), INK, 4.5); c.fillStyle = PALE; c.fill(inner());
      halftone(c, inner(), [-66, -300, 66, -12], 6, .42, DUSK2, (x, y) => clamp((x - 22) / 50) * .75 + clamp((-x - 52) / 20) * .5) }, -84, -350),
    front: sprite(168, 362, k, c => { c.fillStyle = BONE; c.fill(cut('-68,-214 -76,-120 -69,-28 4 .5; -28,-333 0,-337 26,-333 3.5 .5; 66,-60 70,-120 68,-196 1.6 .5'));
      c.fillStyle = PALE; c.fill(cut('-50,-216 -58,-150 -54,-62 5.5 .35; -54,-52 -55,-44 -53,-36 4 .5')); c.fillStyle = INK; c.fill(cut('-12,-318 -11,-296 -14,-276 3.4 .5; 10,-318 9,-298 12,-284 2 .5')) }, -84, -350),
    glow: sprite(140, 230, k, c => halftone(c, null, [-70, -230, 70, 0], 7, .42, RED, (x, y) => clamp(1 - hypot(x / 62, (y + 70) / 88)) * .8), -70, -230),
  };
  return baked;
}
// Something in the glass when nobody has painted this ware: restless ink with a red heart.
function plainContents(c, y, t, sl) {
  const top = (o, dt) => { const p = [[-90, 0, 1], [-90, y + 6, 1]], K = 4; for (let i = 0; i < K; i++) { const x = -74 + i * 37, b = sin((t + dt) * 1.3 + i * 1.7) * 3, h = 13 + 6 * sin(i * 2.3 + t * .6), d = sl * (x / 70); p.push([x, y + 5 + d + o, 1], [x + 5, y - h * .6 + b + d + o, 0], [x + 18, y - h + b + d + o, 0], [x + 34, y - h * .5 + b + d + o, 0]) } p.push([80, y + 5, 1], [90, 0, 1]); return spl(p) };
  c.save(); c.translate(-3, -5); c.fillStyle = RED; c.fill(top(0, .25)); c.restore(); c.fillStyle = INK; c.fill(top(0, 0));
  if (y < -44) { c.save(); c.beginPath(); c.rect(-80, y + 7, 160, -y); c.clip(); put(c, baked.glow); c.restore() }
  const w = new Path2D(); for (let i = 0; i < 9; i++) { const q = (i * .37 + t * .05) % 1, yy = lerp(-14, y + 14, q), d = i % 2 ? 1 : -1, x = sin(t * .5 + i * 2) * 10, L = 26 + 18 * sin(i * 1.9); if (yy < y + 8) continue; wedge(w, -d * L + x, yy, x, yy + d * 9 + 5, d * L + x + 6, yy - 6, 2.6 * min(1, q * 5, (1 - q) * 5), .4) }
  c.fillStyle = BONE; c.fill(w);
}
// The hairlines. Grown from the shoulder with seeded steps, longer as `k` rises; they always start in the same place, so the eye learns them.
const CR = (() => { const r = rng(41), L = []; for (const [x, y, a] of [[66, -222, 2.5], [-66, -200, .5], [40, -256, 1.9], [-30, -262, 1.2], [70, -120, 3.3], [-70, -90, -.3], [10, -330, 1.6]]) { const p = [[x, y]]; let X = x, Y = y, A = a; for (let i = 0; i < 9; i++) { const l = 9 + r() * 13; A += (r() - .5) * 1.5; X += cos(A) * l; Y += sin(A) * l; p.push([X, Y]); if (i % 3 === 1) p.push([X, Y, A + (r() < .5 ? 1 : -1) * (.7 + r() * .5), 10 + r() * 16]) } L.push(p) } return L })();
function hairlines(c, k) {
  const p = new Path2D(); for (const l of CR) { const n = Math.ceil(clamp(k * 1.25) * l.length); let a = l[0]; for (let i = 1; i < n; i++) { const b = l[i]; if (b.length > 2) { p.moveTo(b[0], b[1]); p.lineTo(b[0] + cos(b[2]) * b[3], b[1] + sin(b[2]) * b[3]); continue } p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); a = b } }
  c.save(); c.clip(outer()); c.lineJoin = 'miter'; c.lineCap = 'butt'; c.lineWidth = 4.6 + 2 * k; c.strokeStyle = INK; c.stroke(p); c.lineWidth = 2 + 1.4 * k; c.strokeStyle = PALE; c.stroke(p); c.restore();
}
// The measure this customer asked for. hot 0..1 = the pour is on it right now.
function goldLine(c, t, y, hot) {
  const g = goldGrad(c, -96, 0, 96, 0, sin(t * .8) * .05), q = p => { c.beginPath(); c.moveTo(-p, y - 9); c.quadraticCurveTo(0, y + 16, p, y - 9); c.stroke() };
  c.lineCap = 'butt'; c.lineWidth = 11 + hot * 8; c.strokeStyle = INK; q(84); c.lineWidth = 6.6 + hot * 6; c.strokeStyle = hot > .5 ? GOLD[5] : g; q(82);
  const s = 1 + hot * .5; c.save(); c.translate(-78, y - 7); c.scale(s, s); key(c, spl('4,0! -28,-18! -21,-1! -28,17!'), g, 2.6, INK); c.restore();
}
function marks(c, v, y0) {
  const b = v.bottle, R = b.rings, line = v.customer && v.customer.line, z = R > 6 ? 15 : 23, step = R > 6 ? 2 : 1, cur = b.holding ? floor(b.pos + .1) : 0;
  const all = col => { for (const m of b.marks) { const i = m.ring, y = ringY(i, R), last = i === R, k = last ? RED : col; c.lineCap = 'butt'; c.strokeStyle = k; c.lineWidth = last ? 4 : 3;
      if (i !== line) { c.beginPath(); c.moveTo(-14, y + 4); c.quadraticCurveTo(10, y + 4, i > R * .7 ? 26 : 30, y + 2.6); c.stroke() }
      if (i !== cur && (i % step === 0 || last)) { const s = fmt(m.value, { short: true }); txt(c, s, 59, y + (i === line ? -5 : 8), s.length > 3 ? z * .8 : z, last ? RED : i === line ? (col === INK ? GOLD[1] : GOLD[4]) : col, { a: 'right' }) } } };
  c.save(); c.beginPath(); c.rect(-80, -345, 160, 345 + y0); c.clip(); all(INK); c.restore(); c.save(); c.beginPath(); c.rect(-80, y0, 160, -y0); c.clip(); all(PALE); c.restore();
}
// The price flag that climbs with the fill.
function flag(c, v, pop) {
  const b = v.bottle, r = floor(b.pos + .1); if (!b.holding || r < 1) return;
  const y = ringY(r, b.rings) + 2, val = r <= b.rings ? b.marks[r - 1].value : b.ringValue, s = fmt(val, { short: true }), past = r > b.rings, w = max(44, measure(c, s, 32) + 20), k = 1 + pop * .22;
  c.save(); c.translate(70, y); c.scale(k, k); key(c, spl(`0,0! 13,-21! ${13 + w},-21! ${13 + w - 6},0! ${13 + w},21! 13,21!`), past ? RED : r === b.rings ? RED : PALE, 3.4, INK);
  txt(c, s, 11 + w / 2, 11, 32, past || r === b.rings ? PALE : INK, { a: 'center' }); c.restore();
}
/** drawBottle(c, v, t, {k: sprite scale, pop, slosh, still}). Draws at the base centre. v = view(state), or a stand-in {bottle:{...}, customer}. */
export function drawBottle(c, v, t, o = {}) {
  const b = v.bottle, B = bake(o.k || 1), pos = o.pos ?? (b.holding ? b.pos : 0), tell = b.tell || 0, y = ringY(max(.1, pos), b.rings), pop = o.pop || 0;
  put(c, B.back);
  if (pos > .04) { const art = WARE_ART[v.wares ? v.wares[b.ware].id : o.ware]; c.save(); c.clip(inner()); try { art && art.contents ? art.contents(c, y + 6, t, o.slosh || 0, { tell, holding: b.holding, pos, rings: b.rings, k: B.k, glow: B.glow }) : plainContents(c, y + 6, t, o.slosh || 0) } catch (e) { drawBottle.err || console.error(drawBottle.err = e); plainContents(c, y + 6, t, 0) } c.restore() }
  const line = v.customer && v.customer.line, hot = b.holding && (b.verdict === 'honest' || b.verdict === 'true') && line ? 1 : 0;
  if (line && !o.bare) goldLine(c, t, ringY(line, b.rings), hot);
  put(c, B.front);
  if (!o.bare) marks(c, v, y);
  if (tell > 0) hairlines(c, tell);
  if (o.cracked) hairlines(c, 1);
  if (!o.bare) flag(c, v, pop);
}
// What is left on the plank after a crack: a jagged foot of glass in a spill.
let stump = null;
export function drawStump(c) {
  stump = stump || [spl('-73,-62! -58,-84! -44,-58! -26,-104! -10,-52! 8,-70! 22,-44! 40,-96! 56,-60! 72,-78! 71,-20 66,-6 56,0! -56,0! -66,-6 -71,-20'), spl('-62,-52! -54,-66! -42,-44! -26,-86! -10,-38! 8,-54! 22,-30! 40,-78! 54,-44! 62,-56! 61,-26 56,-13! -56,-13! -61,-26'), spl('-128,4! -104,-6 -70,-2 -20,-8 40,-3 92,-9 138,3! 96,10 30,7 -40,11 -96,9'), cut('-50,-40 -52,-28 -48,-18 4 .5; 44,-60 48,-40 46,-22 3 .5; -26,-72 -24,-50 -28,-30 3 .5')];
  key(c, stump[2], RED, 3, INK); key(c, stump[0], INK, 4.5); c.fillStyle = PALE; c.fill(stump[1]); c.save(); c.clip(stump[1]); c.fillStyle = RED; c.fill(spl('-70,-26! -40,-34 0,-24 40,-32 70,-24! 70,0! -70,0!')); c.restore(); c.fillStyle = INK; c.fill(stump[3]);
}
// Pieces for the crack: authored splinters, used by fx.
export const SPLINTERS = ['0,-26! 14,-4! 6,24! -9,6!', '-18,-12! 16,-20! 9,14! -4,4!', '-6,-34! 6,-30! 9,30! -3,12!', '-22,2! 4,-14! 24,-4! 2,16!', '-10,-10! 12,-6! 4,15!', '-30,-6! 0,-12! 32,3! 4,6!'];
