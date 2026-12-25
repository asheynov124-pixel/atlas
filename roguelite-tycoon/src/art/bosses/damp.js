// THE DAMP. It came through the ceiling. It has been listening behind the shelf for some time.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, NUM, LAB } from '../ink.js';
import { shelf, plate, lay, block, ratio, rays, jolt, slam, out3 } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// the wet edge: a running list of drips [x, half width, length]. returns spline points from right to left along y0(x)
export function wet(list, y0, x0, x1, top, t = 0, grow = 1) {
  const p = [[x0, top, 1], [x1, top, 1], [x1, y0(x1), 0]], S = list.slice().sort((a, b) => b[0] - a[0]);
  for (const [x, w, l, ph = 0] of S) { const y = y0(x), L = l * grow * (1 + .06 * sin(t * .8 + x)), n = w * .55, b = w * (.82 + .1 * sin(t * 1.3 + x * .1)); // neck, then a bead
    p.push([x + w * 1.9, y - 4, 0], [x + w * 1.05, y + w * .8, 0], [x + n, y + L * .45, 0], [x + n * .96, y + L - b * 1.9, 0], [x + b, y + L - b * .6, 0], [x, y + L + b * .45, 0], [x - b, y + L - b * .6, 0], [x - n * .96, y + L - b * 1.9, 0], [x - n, y + L * .45, 0], [x - w * 1.05, y + w * .8, 0], [x - w * 1.9, y - 4, 0]) }
  p.push([x0, y0(x0), 0]); return spl(p, true, new Path2D(), .4);
}
export const beads = (list, y0, t = 0, grow = 1) => { const q = new Path2D(); for (const [x, w, l] of list) { const y = y0(x), L = l * grow * (1 + .06 * sin(t * .8 + x)); wedge(q, x - w * .3, y + L * .2, x - w * .34, y + L * .5, x - w * .24, y + L * .78, w * .2, .5); wedge(q, x - w * .52, y + L - w * 1.1, x - w * .62, y + L - w * .4, x - w * .2, y + L + w * .1, w * .24, .5) } return q };
// the face it has grown. bone cuts on black. local box 700 x 640. gawp 0..1 opens the mouth
export function visage(c, gawp = .5) {
  const G = gawp * 70;
  c.fillStyle = BONE;
  // mould on the brow and cheek
  for (const [m, b] of [['120,120 170,70 250,66 262,100 214,120 200,168 150,196 116,166', [100, 50, 280, 210]], ['470,300 560,262 610,300 600,380 556,430 520,408 530,350', [460, 250, 620, 440]], ['400,40 470,30 520,64 480,92 430,84', [390, 20, 530, 100]]]) halftone(c, spl(m), b, 10, .42, BONE, (x, y) => .4 + .34 * sin(x * .05 + y * .04));
  // eyes: the rings two wet glasses left, with nobody in them
  const ring = (x, y, rx, ry, w) => { const o = new Path2D(); o.ellipse(x, y, rx, ry, -.1, 0, TAU); o.ellipse(x + w * .18, y - w * .2, rx - w, ry - w * .86, -.1, 0, TAU, true); c.fill(o) };
  ring(232, 226, 74, 66, 19); ring(470, 214, 62, 57, 16);
  c.fill(spl('214,262! 236,248 262,256! 254,276 232,280')); c.fill(spl('456,244! 472,234 494,240! 486,258 470,262')); // what light there is, lying at the bottom
  c.fill(cut(`232,290 226,360 236,430 11 .3; 236,430 238,446 234,456 9 .5; 250,288 256,330 252,360 5 .3; 470,268 478,330 468,392 9 .3; 468,392 466,406 470,414 8 .5;
    132,150 214,106 306,150 13 .4; 150,132 220,88 300,120 7 .4; 392,138 460,104 556,150 11 .6; 404,116 464,82 540,112 6 .6;
    300,206 318,290 286,352 9 .5; 286,352 282,392 318,398 8 .5; 318,398 352,410 370,384 7 .5; 370,384 376,356 360,330 5 .5; 392,212 384,262 388,300 5 .5;
    170,330 142,430 176,540 11 .5; 196,360 170,440 192,520 6 .5; 540,300 572,420 520,540 10 .5; 510,330 540,430 502,510 5 .5; 118,280 96,380 110,470 6 .5; 606,260 634,360 612,460 6 .5;
    316,60 322,110 312,170 5 .5; 342,50 350,110 346,180 7 .5; 372,66 374,120 378,166 4 .5; 290,520 350,${556 + G} 420,520 0 .5`));
  // the mouth: slid down the wall, still asking
  const m = spl(`240,466! 266,436 310,440 346,452 392,438 438,430 468,462! 474,${520 + G * .7} 440,${574 + G} 392,${594 + G} 350,${604 + G} 300,${590 + G} 256,${560 + G * .8} 232,${510 + G * .5}`); key(c, m, RED, 7, BONE);
  c.save(); c.clip(m); halftone(c, m, [225, 420, 480, 690], 10, .42, INK, (x, y) => clamp((y - 480) / 130) * .95); c.fillStyle = INK;
  c.fill(spl(`226,420! 480,420! 476,466 458,470 452,${512 + G * .2} 444,${528 + G * .2} 434,${512 + G * .2} 428,472 404,470 398,${534 + G * .4} 386,${552 + G * .4} 374,${534 + G * .4} 368,476 344,480 338,${510 + G * .1} 329,${522 + G * .1} 320,${510 + G * .1} 316,478 296,474 290,${548 + G * .5} 278,${566 + G * .5} 266,${548 + G * .5} 260,480 238,480`)); c.restore();
  c.fillStyle = BONE; c.fill(cut('236,480 224,500 226,540 5 .5; 480,476 492,500 484,540 5 .5; 300,640 352,662 408,636 7 .5; 322,676 352,688 386,674 4 .5'));
}
// shelf fungus, seen from below. box about 160 x 90, growing left from x = 0
export function fungus(c, s = 1) { c.save(); c.scale(s, s); for (const [x, y, k] of [[0, 0, 1], [6, 34, .8], [-6, -30, .66]]) { c.save(); c.translate(x, y); c.scale(k, k); key(c, spl('10,-20! -40,-26 -92,-18 -118,2! -92,16 -40,22 10,18!'), PALE, 4, INK); c.fillStyle = RED; c.fill(spl('10,-20! -40,-26 -92,-18 -118,2! -86,-2 -40,-6 10,-4!')); c.fillStyle = INK; c.fill(cut('6,2 -40,2 -106,4 3 .5; 4,8 -36,10 -90,10 3 .5; 2,14 -26,16 -60,16 3 .5; -20,-22 -24,-14 -22,-8 3 .5; -60,-20 -66,-12 -62,-6 3 .5')); c.restore() } c.restore() }
// bottles put by: [0] youngest, [2] a puddle that remembers being a bottle. box 120 x 190 on y = 0
export function oldBottle(c, k) {
  if (k === 0) { key(c, spl('-20,-170! 20,-170! 18,-128 40,-104 46,-76 44,-6 36,0! -36,0! -44,-6 -46,-76 -40,-104 -18,-128'), PALE, 5, INK); c.fillStyle = RED; c.fill(spl('-39,-92! -14,-102 12,-86 39,-96! 37,-10 32,-6! -32,-6! -37,-10')); c.fillStyle = PALE; c.fill(cut('-30,-82 -34,-50 -30,-20 6 .5')); c.fillStyle = INK; c.fill(spl('-15,-188! 15,-188! 14,-162! -14,-162!')); c.fill(cut('24,-104 36,-88 38,-50 5 .5; 6,-160 6,-134 16,-118 3 .5')) }
  else if (k === 1) { key(c, spl('-22,-158! 14,-166! 16,-128 38,-108 48,-76 52,-8 44,0! -34,0! -50,-8 -46,-70 -42,-100 -20,-122'), PALE, 5, INK); c.fillStyle = INK; c.fill(spl('-44,-52! -10,-60 20,-46 48,-56! 48,-8 42,-4! -34,-4! -46,-10')); c.fill(spl('-18,-176! 10,-184! 14,-158! -18,-150!')); c.fill(cut('22,-112 40,-88 42,-62 6 .5')); c.fillStyle = PALE; c.fill(cut('-30,-40 -16,-46 4,-38 4 .5; -34,-20 0,-28 34,-18 4 .5')); halftone(c, spl('-40,-96 -10,-110 20,-92 34,-66 0,-60 -36,-62'), [-46, -112, 46, -56], 6, .42, INK, () => .4) }
  else { key(c, spl('-14,-66! 4,-84 22,-70! 20,-46 48,-34 70,-14 78,0! 50,12 40,40 34,58 26,40 20,12 -4,10 -12,26 -20,30 -26,12 -60,6 -72,0! -60,-22 -34,-36 -16,-46'), INK, 5, BONE); c.fillStyle = BONE; c.fill(cut('-50,-10 -10,-22 40,-16 5 .5; -4,-70 -2,-54 -12,-40 4 .5; 30,20 31,34 33,44 3 .5')) }
}
