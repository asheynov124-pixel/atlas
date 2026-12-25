// THE GLUT. All your best stock coming home at once, up the sand, with its mouth open.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, NUM, LAB } from '../ink.js';
import { shelf, plate, lay, block, ratio, rays, face, crate, good, smallStall, jolt, slam, out3 } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// the maw: a great packing case that has learned to swallow. local box 640 x 560. gape 0..1
export function maw(c, gape = .6) {
  const G = gape * 92;
  // its throat
  key(c, spl(`48,250! 90,${190 - G * .3} 300,${170 - G * .3} 560,${180 - G * .4}! 584,300! 440,372! 60,344!`), INK, 6, INK);
  // the tongue: red carpet, with goods riding out on it
  const tongue = spl('150,300! 180,262 260,250 352,262! 400,292 392,352 398,420 372,492 330,566 270,600 210,586 168,540! 186,480 158,420 146,360'); key(c, tongue, RED, 7, INK);
  c.save(); c.clip(tongue); halftone(c, tongue, [140, 250, 410, 600], 10, .42, INK, (x, y) => max(clamp((x - 330) / 70) * .9, clamp((300 - y) / 46) * .9)); c.fillStyle = INK; c.fill(cut('262,262 250,400 262,560 10 .4; 206,290 196,400 210,520 5 .4; 320,280 330,400 306,520 6 .4')); c.fillStyle = BONE; c.fill(cut('172,330 168,390 184,452 6 .5; 190,520 196,560 226,576 5 .5')); c.restore();
  // lower jaw
  const q = [[36, 322], [440, 352], [428, 566], [62, 540]], sd = [[440, 352], [592, 280], [574, 476], [428, 566]];
  const L = (u, v) => [lerp(lerp(q[0][0], q[1][0], u), lerp(q[3][0], q[2][0], u), v), lerp(lerp(q[0][1], q[1][1], u), lerp(q[3][1], q[2][1], u), v)];
  const hull = spl('36,322! 440,352! 592,280! 574,476! 428,566! 62,540!'); c.lineJoin = 'round'; c.lineWidth = 16; c.strokeStyle = INK; c.stroke(hull);
  face(c, sd, 4, INK, BONE, 4, { kw: 4, out: false }); face(c, q, 4, BONE, INK, 9, { kw: 5, out: false, grain: 2 });
  // tongue comes over the lip, in front of the case
  c.save(); const over = new Path2D(); over.rect(100, 330, 330, 300); c.clip(over); key(c, tongue, RED, 7, INK); c.clip(tongue); halftone(c, tongue, [140, 330, 410, 600], 10, .42, INK, (x, y) => max(clamp((x - 320) / 70) * .95, clamp((380 - y) / 46) * .5)); c.fillStyle = INK; c.fill(cut('262,322 250,430 262,570 10 .4; 206,330 196,420 210,530 5 .4; 320,330 330,430 306,530 6 .4')); c.fillStyle = BONE; c.fill(cut('168,350 166,400 184,452 6 .5; 190,520 196,560 226,576 5 .5')); c.restore();
  // broken boards standing up along the lip
  key(c, spl('28,328! 40,268! 56,296! 74,246! 92,304! 112,284! 128,328! 140,340! 30,338!'), PALE, 5, INK); key(c, spl('404,358! 398,300! 418,318! 434,262! 452,316! 474,292! 482,326! 506,276! 516,312! 540,262! 552,292! 598,280! 594,300! 444,372!'), PALE, 5, INK);
  c.fillStyle = INK; c.fill(cut('48,330 44,300 42,284 4 .4; 78,334 78,296 76,264 5 .4; 112,334 112,312 112,298 4 .4; 432,350 434,310 434,280 5 .4; 470,346 474,322 474,304 4 .4; 508,330 508,304 506,290 4 .4; 540,314 542,290 540,274 4 .4'));
  // upper jaw, on a hinge at the back right
  c.save(); c.translate(590, 200); c.rotate(-.02 - gape * .1); c.translate(-590, -200 - G * .24);
  const f = [[18, 118], [452, 84], [458, 184], [30, 214]], tp = [[150, 24], [560, 2], [452, 84], [18, 118]], rs = [[452, 84], [560, 2], [572, 100], [458, 184]];
  c.lineWidth = 16; c.strokeStyle = INK; c.stroke(spl('18,118! 150,24! 560,2! 572,100! 458,184! 30,214!'));
  // teeth: lath ends and nails
  key(c, spl('26,196! 30,248! 50,226! 66,282! 86,232! 104,252! 122,222! 140,290! 164,228! 186,244! 202,218! 224,268! 246,222! 268,246! 288,214! 306,276! 330,214! 352,240! 368,206! 392,262! 412,206! 432,228! 446,196! 470,232! 484,176! 508,206! 520,150! 548,170! 574,96! 458,150!'), PALE, 5, INK);
  c.fillStyle = INK; c.fill(cut('64,212 68,240 66,266 5 .4; 138,214 142,246 140,274 5 .4; 222,210 226,240 224,256 5 .4; 304,206 308,240 306,262 5 .4; 390,200 392,230 392,250 5 .4; 470,190 474,210 470,222 4 .4'));
  face(c, tp, 4, DUSK, INK, 21, { kw: 4, out: false, nails: false }); face(c, rs, 2, INK, BONE, 14, { kw: 4, out: false }); face(c, f, 3, BONE, INK, 30, { kw: 5, out: false, grain: 2 });
  // eyes: two hand-holes with something looking out of them. brows: boards nailed on by somebody frightened
  for (const [x, y, w, h, dx, dy] of [[132, 164, 50, 27, 10, 6], [336, 146, 40, 24, -8, 5]]) { const e = spl(`${x - w},${y + 2} ${x - w * .5},${y - h} ${x + w * .5},${y - h - 2} ${x + w},${y - 2} ${x + w * .5},${y + h} ${x - w * .5},${y + h}`); key(c, e, INK, 6, INK); c.save(); c.clip(e); c.fillStyle = PALE; c.beginPath(); c.ellipse(x + dx, y + dy, 17, 19, 0, 0, TAU); c.fill(); c.fillStyle = RED; c.beginPath(); c.arc(x + dx, y + dy + 1, 8.5, 0, TAU); c.fill(); c.fillStyle = INK; c.beginPath(); c.arc(x + dx, y + dy + 2, 4, 0, TAU); c.fill(); c.restore(); c.fillStyle = BONE; c.fill(cut(`${x - w * .8},${y - 4} ${x - w * .4},${y - h * .8} ${x + w * .2},${y - h * .86} 3.4 .4`)) }
  c.save(); c.translate(134, 122); c.rotate(.2); face(c, [[-74, -17], [72, -13], [70, 15], [-70, 17]], 1, PALE, INK, 3, { kw: 5, nails: false, grain: 2 }); c.fillStyle = INK; for (const x of [-56, 54]) { c.beginPath(); c.arc(x, 0, 5, 0, TAU); c.fill() } c.restore();
  c.save(); c.translate(338, 103); c.rotate(-.3); face(c, [[-62, -14], [66, -15], [62, 15], [-64, 14]], 1, PALE, INK, 5, { kw: 5, nails: false, grain: 2 }); c.fillStyle = INK; for (const x of [-46, 46]) { c.beginPath(); c.arc(x, 0, 5, 0, TAU); c.fill() } c.restore();
  c.restore();
}
