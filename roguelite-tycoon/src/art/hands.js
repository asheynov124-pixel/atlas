// The Hands: black paper, cut out and pinned together at the joints, with a rolled cuff. They work for nobody else.
// drawHand(c, t, {phase, strike}) paints into a 120 x 60 box: the cuff is at the left edge, the fingers reach right.
//   phase  null: idle, drumming its fingers.  0..1: one round trip. It lets go of a coin, takes a little bottle, fills it, sells it.
//   strike true: fingers crossed behind nobody's back.
//   col / kc  paper and the key line round each piece. seed keeps two hands from moving together. bare: no bottle and no coin.
import { BONE, PALE, INK, RED, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, ease, spl, cut, key } from './ink.js';

const once = f => { let v; return () => v || (v = f()) };
// finger: knuckle x,y, three bone lengths, thickness
const F = [[60, 17, [21, 17, 15], 9.4], [64, 26, [24, 19, 16], 9.8], [62, 35.5, [22, 17, 15], 9.2], [55, 44, [17, 13, 12], 8]];
const T = [38, 45, [19, 17], 10.5];
// one bone, along x from its pin at 0,0. Swells at the joint, waists, swells again. The last one ends in a long cut nail.
const bone = (l, a, b, tip) => tip
  ? spl(`-${a * .42},0 ${-a * .1},${-a * .5} ${l * .4},${-a * .4} ${l * .8},${-b * .42} ${l + 3},${b * .1}! ${l * .82},${b * .5} ${l * .4},${a * .44} ${-a * .1},${a * .5}`)
  : spl(`-${a * .46},0 ${-a * .1},${-a * .52} ${l * .42},${-a * .37} ${l * .85},${-b * .5} ${l + b * .42},0 ${l * .85},${b * .5} ${l * .42},${a * .4} ${-a * .1},${a * .52}`);
const BONES = once(() => F.map(([, , L, w]) => L.map((l, i) => bone(l, w * (1 - i * .16), w * (.84 - i * .16), i === 2))).concat([T[2].map((l, i) => bone(l, T[3] * (1 - i * .12), T[3] * (.88 - i * .3), i === 1))]));
const PALM = once(() => spl('20,22! 30,17 44,11 58,10 68,16 70,28 67,41 58,50 46,53 34,47 20,41!'));
const SLEEVE = once(() => spl('0,14! 14,11! 17,30 14,50! 0,47! 3,30'));
const CUFF = once(() => spl('11,8! 21,6 26,12 27,30 26,48 21,55 11,53! 15,30'));
const FOLD = once(() => cut('15,13 20,29 15,48 2.6 .5; 21,11 24,20 23,28 1.8 .5'));
const CREASE = once(() => cut('34,24 44,20 54,22 2.4 .5; 34,33 46,30 57,33 2.4 .5; 36,41 46,41 54,42 2 .5'));
const JAR = once(() => spl('-4.6,-17! 4.6,-17! 4.4,-11 10,-5 10.5,12 8,16! -8,16! -10.5,12 -10,-5 -4.4,-11'));
const JIN = once(() => spl('-2.4,-15! 2.4,-15! 2.4,-10 7,-4 7.4,11 6,13! -6,13! -7.4,11 -7,-4 -2.4,-10'));

// poses: [a1, a2, a3] for index, middle, ring, little; then thumb. 0 points right, positive curls down
const OPEN = [[-.5, .1, .05], [-.2, .06, .04], [.1, .06, .04], [.42, .06, .02], [1, -.35]];
const REST = [[-.16, .3, .34], [-.02, .32, .36], [.12, .34, .36], [.3, .36, .36], [.62, -.3]];
const PINCH = [[-.32, .78, .72], [-.18, .84, .8], [-.02, .98, .92], [.2, 1.1, 1], [.5, -.62]];
const CROSS = [[.2, -.13, -.06], [-.27, .15, .06], [.62, 1.7, 1.35], [.8, 1.6, 1.3], [.02, .5]];
const mix = (A, B, u) => A.map((a, i) => a.map((v, j) => lerp(v, B[i][j], u)));

function digit(c, set, x, y, A, col, kc, kw, pins) { // laid down fingertip first so each bone tucks under the one before
  const pts = []; let X = x, Y = y, a = 0; const L = set.l; for (let i = 0; i < L.length; i++) { a += A[i]; pts.push([X, Y, a]); X += cos(a) * L[i]; Y += sin(a) * L[i] }
  for (let i = L.length - 1; i >= 0; i--) { const q = pts[i]; c.save(); c.translate(q[0], q[1]); c.rotate(q[2]); key(c, set.p[i], col, kw, kc); c.restore() }
  if (pins) { c.fillStyle = kc; c.beginPath(); for (let i = 1; i < pts.length; i++) { c.moveTo(pts[i][0] + 1.5, pts[i][1]); c.arc(pts[i][0], pts[i][1], 1.5, 0, TAU) } c.fill() }
  return [X, Y];
}
export function drawHand(c, t, { phase = null, strike = false, col = INK, kc = BONE, seed = 0, bare = false, cuff = RED, pins = true } = {}) {
  const B = BONES(), z = t + seed * 1.37, kw = 1.5; let P, bob = sin(z * 1.7) * 1.2, rot = sin(z * 1.1) * .02, jar = 0, coin = -1, tilt = 0;
  if (strike) { P = CROSS.map(a => a.slice()); const w = sin(z * 2.3); rot = -.13 + w * .05; P[0][0] += w * .012; P[1][0] -= w * .012; P[4][1] += w * .05; bob = abs(sin(z * 2.3)) * -1.6 }
  else if (phase === null) { P = REST.map((a, i) => { const s = max(0, sin(z * 4.6 - i * .75)) * (sin(z * .7) > -.2 ? 1 : 0); return i < 4 ? [a[0] - s * .26, a[1] + s * .1, a[2] + s * .06] : [a[0] + sin(z * .9) * .05, a[1]] }) }
  else { const u = clamp(phase); // 0 to .1 the last sale leaves the hand; .1 to .24 takes a glass; .24 to .93 fills it; then the flick
    if (u < .1) { P = OPEN; coin = u / .1; rot -= .1 * (1 - u / .1); bob -= 3 * (1 - u / .1) } else if (u < .24) { P = mix(OPEN, PINCH, ease((u - .1) / .14)); jar = clamp((u - .12) / .1) }
    else if (u < .93) { const q = (u - .24) / .69; P = PINCH.map((a, i) => a.map((v, j) => v + (j ? sin(z * 7 + i) * .012 * (1 + q * 2) : 0))); jar = 1; rot += -.03 + q * .07; bob += q * 1.6; tilt = sin(z * 2) * .06 } else { const q = (u - .93) / .07; P = mix(PINCH, OPEN, q * q); jar = 1 - q; rot += .05 - q * .15; bob -= q * 3 } }
  c.save(); c.translate(16, 30); c.rotate(rot); c.translate(-16, -30 + bob);
  if (strike) { digit(c, { p: B[3], l: F[3][2] }, F[3][0], F[3][1], P[3], col, kc, kw, 0); digit(c, { p: B[2], l: F[2][2] }, F[2][0], F[2][1], P[2], col, kc, kw, 0); digit(c, { p: B[0], l: F[0][2] }, F[0][0], F[0][1], P[0], col, kc, kw, pins); digit(c, { p: B[1], l: F[1][2] }, F[1][0], F[1][1], P[1], col, kc, kw, pins) }
  else for (const i of [3, 2]) digit(c, { p: B[i], l: F[i][2] }, F[i][0], F[i][1], P[i], col, kc, kw, pins);
  if (jar > 0 && !bare) { const q = phase < .24 ? 0 : clamp((phase - .24) / .69), X = 88, Y = 41 + (1 - jar) * 16; c.save(); c.translate(X, Y); c.rotate(tilt + .1); c.scale(jar, jar); key(c, JAR(), col, kw + .4, kc); c.fillStyle = PALE; c.fill(JIN()); c.save(); c.clip(JIN()); c.fillStyle = RED; const y = 13 - q * 25; c.beginPath(); c.moveTo(-9, y + sin(z * 6) * 1); c.quadraticCurveTo(0, y - sin(z * 6) * 2, 9, y + 1); c.lineTo(9, 16); c.lineTo(-9, 16); c.fill(); c.restore(); c.restore() }
  if (!strike) { digit(c, { p: B[4], l: T[2] }, T[0], T[1], P[4], col, kc, kw, pins); for (const i of [1, 0]) digit(c, { p: B[i], l: F[i][2] }, F[i][0], F[i][1], P[i], col, kc, kw, pins) }
  key(c, SLEEVE(), col, kw, kc); key(c, PALM(), col, kw, kc); c.fillStyle = kc; c.fill(CREASE()); if (strike) digit(c, { p: B[4], l: T[2] }, T[0], T[1], P[4], col, kc, kw, pins);
  if (pins) { c.beginPath(); for (const [x, y] of F) { c.moveTo(x + 1.9, y); c.arc(x, y, 1.9, 0, TAU) } c.fillStyle = kc; c.fill() }
  key(c, CUFF(), cuff || col, 1.7, kc); c.fillStyle = col; if (cuff) c.fill(FOLD()); c.restore();
  if (coin >= 0 && !bare) { const x = 92 + coin * 26, y = 26 - sin(coin * PI * .8) * 24, w = abs(cos(coin * 9)) * 5 + 1; c.fillStyle = INK; c.beginPath(); c.ellipse(x, y, w + 1.8, 7.4, .2, 0, TAU); c.fill(); c.fillStyle = GOLD[coin * 6 % 2 < 1 ? 4 : 3]; c.beginPath(); c.ellipse(x, y, w, 5.6, .2, 0, TAU); c.fill() }
}
// A still, one-colour hand for places too small for joints, in the reference's 60 x 26 box (a Hand not yet hired: col = DUSK2).
const ICON = once(() => spl('0,4! 10,3! 12,8 20,5 30,4 44,2 58,3 59,6! 44,8 36,9! 48,9 60,11 60,14! 46,14 36,14! 46,16 55,19 54,22! 42,20 32,18! 38,21 43,25 40,27! 30,24 20,20 12,18 10,23! 0,22!'));
export function handIcon(c, col = INK) { c.fillStyle = col; c.fill(ICON()) }
