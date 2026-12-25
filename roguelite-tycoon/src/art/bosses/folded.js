// THE FOLDED HANDS. Paid help, sitting down. They have no heads and have never needed one.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, NUM, LAB } from '../ink.js';
import { digit, knuckle, nail } from './hand.js';
import { shelf, plate, lay, block, ratio, rays, jolt, slam, out3, slot, shiver } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// one of them, seated on y = 400, facing left. local box about 400 x 640. foot: swing of the crossed leg -1..1. arms: 0 folded, 1 thrown up
export function sitter(c, { foot = 0, tap = 0, arms = 0, ink = INK, bone = BONE, red = RED, kw = 6 } = {}) {
  const line = (D, n, v = .62, root = .8, g = .84) => { const p = D.path(new Path2D(), root); key(c, p, ink, kw, bone); c.save(); c.clip(p); const q = new Path2D(); c.fillStyle = bone; D.run(q, .1, .47, v, 7, v * .86); D.run(q, .53, .78, v, 6, v * .9); D.run(q, .16, .4, v * .42, 3.4); D.run(q, .56, .74, v * .4, 3); knuckle(D, q, .5, 4.4, 1, -.2, .74); knuckle(D, q, .8, 3.4, 1, -.2, .7); c.fill(q); c.restore(); if (g) { const s = D.S[0]; c.fillStyle = ink; c.beginPath(); c.ellipse(s[0] + s[3] * s[2] * .1, s[1] + s[4] * s[2] * .1, s[2] * g, s[2] * g, 0, 0, TAU); c.fill() } nail(c, D, .872, n, .52, bone, ink, 2.6) };
  const f = foot * 26, T = tap * 18;
  // the leg underneath: ring and little finger pressed together would look like a skirt, so one leg, thick as a post
  line(digit([[262, 360, 52], [200, 398, 50], [134, 430, 42], [124, 478, 38], [130, 540, 34], [118 - T * .3, 612 - T, 27]]), .1, .6);
  // back of the hand: a barrel chest. knuckles for a lap
  const body = spl('152,96! 146,140 130,196 116,256 112,312 124,360! 150,392 188,398 222,388 262,398 304,388 334,352! 342,300 334,240 318,180 308,130 306,92!'); key(c, body, ink, kw, bone);
  c.save(); c.clip(body); c.fillStyle = bone; c.fill(cut('160,110 150,200 136,330 11 .4; 184,108 178,190 172,250 6 .4; 214,110 214,180 216,240 6 .4; 246,108 252,180 264,240 5 .4; 278,108 294,190 306,260 4 .4; 130,352 160,372 196,368 6 .5; 208,366 236,376 264,368 5 .5; 280,366 306,366 326,344 4 .5')); c.restore();
  // the leg on top, knee over knee
  line(digit([[286, 350, 54], [212, 338, 54], [112, 340, 45], [72, 372 + f * .1, 41], [44 - f * .3, 440 + f * .4, 36], [6 - f, 500 - f * .2, 28]]), .1, .6);
  // arms: thumb this side, little finger the other. folded, and not about to unfold
  const A = (a, b) => a.map((p, i) => p.map((v, j) => lerp(v, b[i][j], arms)));
  line(digit(A([[312, 178, 36], [350, 226, 36], [348, 272, 33], [296, 288, 30], [226, 282, 27], [170, 262, 20]], [[312, 178, 36], [360, 150, 36], [388, 92, 33], [392, 40, 30], [398, -10, 27], [404, -56, 20]])), .1, -.6);
  line(digit(A([[156, 176, 40], [104, 222, 42], [102, 276, 40], [150, 298, 38], [216, 296, 35], [280, 266, 26]], [[156, 176, 40], [100, 160, 42], [60, 110, 40], [44, 58, 38], [30, 10, 35], [22, -34, 26]])), .12, .6);
  // cuff: rolled twice, nobody in it
  const roll = spl('128,34! 118,66 124,100 140,122! 186,138 268,138 322,118! 336,92 336,58 324,28! 270,48 184,52'); key(c, roll, red, kw, bone); c.fillStyle = ink; c.fill(cut('128,78 220,106 332,70 7 .5; 150,50 146,84 156,120 6 .4; 300,44 308,76 300,118 6 .4; 128,96 200,122 280,120 4 .5'));
  const rim = spl('128,34 160,8 226,-2 292,4 324,28 292,50 226,58 158,54'); key(c, rim, red, kw, bone); c.fillStyle = ink; c.fill(spl('144,34 170,18 226,10 284,15 308,30 282,42 226,48 168,46')); c.fillStyle = bone; c.fill(cut('152,36 190,22 240,20 3.4 .4'));
  c.beginPath(); c.arc(306, 92, 10, 0, TAU); c.fillStyle = bone; c.fill(); c.fillStyle = ink; for (const [x, y] of [[302, 89], [310, 95]]) { c.beginPath(); c.arc(x, y, 2, 0, TAU); c.fill() }
}
// a card on a stick, lettered by somebody with six thumbs. box 260 x 200 above the stick, origin at the hand
export function placard(c, l1 = 'YOU DO', l2 = 'ONE.') {
  const st = spl('-9,60! 9,60! 8,-190! -8,-190!'); key(c, st, BONE, 5, INK);
  const p = spl('-140,-352! 20,-362 144,-346! 138,-240 146,-168! 0,-160 -136,-172! -132,-260'); key(c, p, PALE, 6, INK); c.fillStyle = INK; for (const [x, y] of [[0, -346], [0, -180]]) { c.beginPath(); c.arc(x, y, 4.5, 0, TAU); c.fill() }
  c.save(); c.rotate(-.02); const w = min(222, ratio(c, l1) * 78 * 1.3); block(c, l1, -w / 2, -332, w, w < 200 ? 78 : 70, INK); block(c, l2, -112, -250, 222, 62, RED); c.restore();
}

// ---------- the row. [x, y, scale, mirrored, foot, arms]
const spr = (L, id, s, o) => shelf(`folded.${id}.${s.toFixed(2)}`, 500, 760, px(s), c => sitter(c, o), -74, -84);
const card = (L, s, a, b) => shelf('folded.card' + a + s.toFixed(2), 310, 450, px(s), c => placard(c, a, b), -155, -372);
const one = (c, L, [x, y, s, m, foot, arms], id, j = 0, tilt = 0) => { c.save(); c.translate(x, y + j); c.rotate(tilt); c.scale(m ? -s : s, s); c.translate(-210, -400); lay(c, spr(L, id, s, { foot, arms })); c.restore() };
export function poster(c, L, a) {
  const { W, H, land } = L;
  const lineY = land ? H * .60 : H * .555; // where they sit
  lay(c, plate('folded.g', L, x => { x.fillStyle = RED; x.fillRect(-12, -12, W + 24, H + 24); const cx = W * .5, cy = lineY - (land ? 180 : 150); x.fillStyle = RED2; x.fill(rays(cx, cy, 60, 2000, 28)); halftone(x, null, [0, 0, W, H], land ? 12 : 7.5, .42, INK, (X, Y) => clamp(1 - Y / (H * .34)) * .85 + clamp((X - W * .9) / (W * .3)) * .4) }));
  // the row at the back, only cuffs and shoulders
  const row = land ? [[150, 0, .72, 0], [420, -6, .7, 1], [1080, -4, .7, 0], [1330, 0, .74, 1]] : [[36, 0, .4, 0], [360, 0, .42, 1]];
  row.forEach(([x, y, s, m], i) => { const q = out3((a - .1 - i * .07) / .22); if (q > 0) one(c, L, [land ? x / 1440 * W : x, lineY + y + 0, s, m, i % 2, 0], 'r' + i % 2, -(1 - q) * 90 * (land ? 2 : 1), 0) });
  const big = land ? 1.16 : .74, bx = land ? W * .5 : W * .515, q = out3((a - .34) / .2);
  // the bench: their own name
  if (a > .02) { const j = slam(a - .02, .14, 1.4), h = H - lineY; c.save(); c.translate(W / 2, lineY + h / 2); c.scale(j, j); c.translate(-W / 2, -lineY - h / 2);
    lay(c, plate('folded.t', L, x => { if (land) { x.fillStyle = INK; x.fillRect(-20, lineY - 4, W + 40, H); block(x, 'THE', 54, lineY + 30, 96, 46, RED, { f: LAB }); block(x, 'FOLDED', 50, lineY + 92, W * .5 - 200, 216, BONE, { back: RED, bx: -7, by: 7 }); block(x, 'HANDS', W * .5 + 170, lineY + 92, W * .5 - 220, 216, BONE, { back: RED, bx: -7, by: 7 }) }
      else { x.fillStyle = INK; x.fillRect(-20, lineY - 3, W + 40, H); block(x, 'THE', 17, H * .7, 62, 30, RED, { f: LAB }); block(x, 'FOLDED', 16, H * .75, W - 32, 90, BONE, { back: RED, bx: -4, by: 4 }); block(x, 'HANDS', 16, H * .75 + 100, W - 32, H * .25 - 100 - L.bot - 10, BONE, { back: RED, bx: -4, by: 4 }) } })); c.restore() }
  if (q > 0) { const s = land ? 1 : .8, up = out3((a - .72) / .16); if (up > 0) { c.save(); c.translate(land ? W * .685 : W * .66, land ? lineY - 20 : lineY - 150); c.rotate(.13 + (1 - up) * 1.1 + sin(a * 5) * .02); c.scale(s, s); lay(c, card(L, s, 'YOU DO', 'ONE.')); c.restore() }
    one(c, L, [bx, lineY + (land ? 8 : 4), big, 0, sin(a * 5) > 0 ? 1 : 0, 0], 'big' + (sin(a * 5) > 0 ? 1 : 0), -(1 - q) * (land ? 500 : 420), 0) }
}

// ---------- on the stage: the foreman sits on your yard. Everyone who has stopped sits on the wire, like weather.
export function stage(c, L, t, b, m) {
  const S = slot(L), land = L.land, n = ((b.data && b.data.folded) || []).length, warn = b.warn ? clamp(1 - b.warn.ms / 3000) : 0, k = S.k;
  // the wire
  const X0 = S.x0 - 4, X1 = S.x1 + 10, Y0 = S.top + (land ? 118 : 62), Y1 = S.top + (land ? 24 : 26), wy = u => lerp(Y0, Y1, u) + sin(u * PI) * (land ? 46 : 20) + (kit.calm ? 0 : sin(t * 2 + u * 6) * 1.2 * k);
  c.lineCap = 'round'; const w = new Path2D(); for (let i = 0; i <= 14; i++) { const u = i / 14, x = lerp(X0, X1, u); i ? w.lineTo(x, wy(u)) : w.moveTo(x, wy(u)) } c.lineWidth = 5.5 * k; c.strokeStyle = BONE; c.stroke(w); c.lineWidth = 2.2 * k; c.strokeStyle = INK; c.stroke(w);
  const z = land ? .165 : .128, N = 6, XR = land ? S.x1 - 330 : X1, m1 = min(n, N); for (let i = 0; i < m1; i++) { const u = (i + .55) / N, x = lerp(X0, XR, u), q = clamp(m.ease('on' + i, 1, 7)); one(c, L, [x, wy((x - X0) / (X1 - X0)) + 2, z, i % 2, floor(t * 1.4 + i * .37) % 2, 0], 's' + (floor(t * 1.4 + i * .37) % 2), -(1 - q) * 90 * k, sin(t * 1.7 + i) * .04) } for (let i = m1; i < N; i++) m.set('on' + i, 0);
  // the one who does the talking
  const s = land ? .60 : .335, ex = 1 - m.in, x = land ? S.x1 - 134 : S.x1 - 60, y = S.yard + 4, tap = floor(t * (warn ? 7 : 1.6)) % 2, arms = warn > .4 || m.hit > .3 ? 1 : 0;
  const cs = land ? .52 : .36; c.save(); c.translate(land ? x - 146 : x - 74, y - (land ? 44 : 22)); c.rotate(-.12 + (1 - m.in) * -1.2 + (arms ? sin(t * 16) * .06 : 0)); c.scale(cs, cs); lay(c, card(L, cs, String(n), n === 1 ? 'IS OUT' : 'ARE OUT')); c.restore();
  one(c, L, [x, y - m.hit * 14 * k, s, 0, tap, arms], 'f' + tap + arms, -ex * 460 * s, shiver(t, warn * 1.5) * .008);
}
