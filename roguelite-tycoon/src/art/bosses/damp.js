// THE DAMP. It came through the ceiling. It has been listening behind the shelf for some time.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, NUM, LAB } from '../ink.js';
import { shelf, plate, lay, block, ratio, rays, jolt, slam, out3, slot, shiver } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// the wet edge: a running list of drips [x, half width, length]. returns spline points from right to left along y0(x)
export function wet(list, y0, x0, x1, top, t = 0, grow = 1, crown = null) { // crown: its upper edge, when it is not the ceiling
  const p = [...(crown || [[x0, top, 1], [x1, top, 1]]), [x1, y0(x1), 0]], S = list.slice().sort((a, b) => b[0] - a[0]);
  for (const [x, w, l, ph = 0] of S) { const y = y0(x), L = l * grow * (1 + .06 * sin(t * .8 + x)), n = w * .55, b = w * (.82 + .1 * sin(t * 1.3 + x * .1)); // neck, then a bead
    p.push([x + w * 1.9, y - 4, 0], [x + w * 1.05, y + w * .8, 0], [x + n, y + L * .45, 0], [x + n * .96, y + L - b * 1.9, 0], [x + b, y + L - b * .6, 0], [x, y + L + b * .45, 0], [x - b, y + L - b * .6, 0], [x - n * .96, y + L - b * 1.9, 0], [x - n, y + L * .45, 0], [x - w * 1.05, y + w * .8, 0], [x - w * 1.9, y - 4, 0]) }
  if (!crown) p.push([x0, y0(x0), 0]); return spl(p, true, new Path2D(), .4);
}
export const beads = (list, y0, t = 0, grow = 1) => { const q = new Path2D(); for (const [x, w, l] of list) { const y = y0(x), L = l * grow * (1 + .06 * sin(t * .8 + x)); wedge(q, x - w * .3, y + L * .2, x - w * .34, y + L * .5, x - w * .24, y + L * .78, w * .2, .5); wedge(q, x - w * .52, y + L - w * 1.1, x - w * .62, y + L - w * .4, x - w * .2, y + L + w * .1, w * .24, .5) } return q };
// the face it has grown: a plaster mask the wall is losing. local box 700 x 860. gawp 0..1 opens the mouth
export function visage(c, gawp = .5, o = {}) {
  const G = gawp * 62, ink = INK;
  const l = o.tongue ?? 150, my = 566 + G;
  const mask = spl(`92,236! 104,168 158,108 236,84 306,92 352,78 430,80 516,104 580,150 612,226! 622,300 604,350 610,420 584,486 566,520 562,566 556,600 548,618 538,602 536,566 528,548 512,${590 + G * .5} 474,${646 + G} 428,${676 + G} 400,${684 + G} 398,${720 + G} 390,${742 + G} 378,${722 + G} 374,${690 + G} 330,${690 + G} 270,${672 + G} 246,${656 + G} 236,${700 + G} 226,${726 + G} 214,${700 + G} 210,${630 + G} 168,${566 + G * .6} 146,506 128,452 124,520 116,548 106,520 104,440 88,380 84,300`);
  key(c, mask, PALE, 13, INK); c.save(); c.clip(mask);
  halftone(c, mask, [60, 60, 640, 790], 10, .42, ink, (x, y) => max(clamp((x - 470 - 40 * sin(y * .012)) / 170) * .95, clamp((y - 520 - G * .6) / 210) * .8 * clamp((x - 180) / 240 + .5), clamp(1 - Math.hypot((x - 226) / 110, (y - 290) / 96)) * 1.1, clamp(1 - Math.hypot((x - 476) / 100, (y - 280) / 90)) * 1.1));
  c.fillStyle = ink;
  // brows gone soft, sliding down over the sockets
  c.fill(spl('112,250! 140,196 196,168 252,172 304,202! 256,194 204,196 160,216')); c.fill(spl('404,200! 446,162 504,158 556,184 590,238! 546,204 500,186 450,186'));
  // sockets: they have run
  c.fill(spl('142,276! 176,236 236,226 288,248 304,284 286,324 262,348 254,402 250,462 240,484 229,462 228,398 214,352 172,328 148,304')); c.fill(spl('418,270! 446,232 500,222 548,240 566,274 552,312 526,336 518,382 514,424 504,444 494,424 492,376 478,340 440,320 420,296'));
  c.beginPath(); c.ellipse(240, 508, 7, 13, 0, 0, TAU); c.fill(); c.beginPath(); c.ellipse(505, 466, 6, 11, 0, 0, TAU); c.fill();
  c.fillStyle = PALE; c.fill(spl('186,304! 212,280 246,280 268,298! 244,310 212,314')); c.fill(spl('460,294! 484,272 514,274 532,290! 510,302 482,304')); // what light there is, lying at the bottom
  c.fillStyle = ink; c.beginPath(); c.arc(228, 299, 6, 0, TAU); c.fill(); c.beginPath(); c.arc(497, 290, 5.4, 0, TAU); c.fill();
  // nose
  c.fill(spl('372,196! 384,262 398,330 420,388 424,416! 404,432 382,424 366,436! 384,410 372,372 356,300 362,240')); c.fill(cut('314,404 326,424 350,432 9 .4; 318,392 304,400 306,418 7 .5; 336,210 326,270 330,330 5 .5'));
  // the plaster going in folds
  c.fill(cut(`300,410 256,440 226,520 10 .5; 432,410 486,444 510,512 10 .5; 172,356 150,430 172,520 10 .5; 190,376 180,430 196,500 6 .5; 560,350 578,430 548,520 9 .5; 118,300 108,360 124,420 7 .5; 318,96 312,140 322,184 9 .5; 346,92 350,146 346,196 12 .5; 378,94 386,140 376,186 9 .5; 292,120 284,146 292,172 5 .5; 404,116 412,142 404,170 5 .5; 200,120 250,108 296,128 5 .5; 180,140 240,122 290,146 4 .5; 412,120 470,110 530,140 5 .5; 262,${650 + G} 330,${668 + G} 400,${660 + G} 7 .5`));
  // cracks
  c.lineWidth = 3.4; c.strokeStyle = ink; c.lineJoin = 'miter'; for (const s of ['150,112 178,150 170,176 196,196', '178,150 208,152', '600,300 560,318 548,350', '96,330 128,340 140,366', '560,318 540,306']) { c.beginPath(); s.split(' ').forEach((q, i) => { const [x, y] = q.split(',').map(Number); i ? c.lineTo(x, y) : c.moveTo(x, y) }); c.stroke() }
  // the mouth, slumped to one side, with what has set hanging in it
  c.fill(spl(`250,500! 262,470! 270,506 280,${556 + G * .5} 290,${572 + G * .5} 300,${554 + G * .5} 306,500 316,484 328,500 334,${520 + G * .2} 344,${532 + G * .2} 354,${518 + G * .2} 358,494 374,480 388,496 394,${548 + G * .4} 404,${564 + G * .4} 415,${546 + G * .4} 420,492 434,478 446,496 452,${514 + G * .2} 460,${524 + G * .2} 468,${510 + G * .2} 474,478! 494,512 498,${556 + G * .5} 482,${600 + G} 436,${628 + G} 376,${638 + G} 310,${630 + G} 268,${600 + G} 248,${552 + G * .5}`));
  c.restore();
  if (o.tongue !== 0) { const y = my; const tg = spl(`312,${y + 14}! 340,${y - 8} 376,${y - 12} 412,${y - 2}! 426,${y + 34} 420,${y + 70} 402,${y + 96} 392,${y + l * .7 + 20} 396,${y + l - 10} 388,${y + l + 14} 370,${y + l + 26} 352,${y + l + 14} 346,${y + l - 10} 350,${y + l * .7 + 20} 338,${y + 96} 318,${y + 62}`); key(c, tg, RED, 6, ink); c.save(); c.clip(tg); halftone(c, tg, [300, y - 14, 432, y + l + 28], 9, .42, ink, (x, v) => max(clamp((y + 40 - v) / 50), clamp((x - 380) / 40) * .8)); c.fillStyle = ink; c.fill(cut(`368,${y} 362,${y + 50} 370,${y + l * .75} 9 .3`)); c.fillStyle = PALE; c.fill(cut(`332,${y + 26} 332,${y + 62} 350,${y + 96} 6 .5; 356,${y + l - 14} 354,${y + l} 362,${y + l + 14} 4 .5`)); c.restore() }
}
// shelf fungus, seen from below. box about 160 x 90, growing left from x = 0
export function fungus(c, s = 1) { c.save(); c.scale(s, s); for (const [x, y, k] of [[0, 0, 1], [6, 34, .8], [-6, -30, .66]]) { c.save(); c.translate(x, y); c.scale(k, k); key(c, spl('10,-20! -40,-26 -92,-18 -118,2! -92,16 -40,22 10,18!'), PALE, 4, INK); c.fillStyle = RED; c.fill(spl('10,-20! -40,-26 -92,-18 -118,2! -86,-2 -40,-6 10,-4!')); c.fillStyle = INK; c.fill(cut('6,2 -40,2 -106,4 3 .5; 4,8 -36,10 -90,10 3 .5; 2,14 -26,16 -60,16 3 .5; -20,-22 -24,-14 -22,-8 3 .5; -60,-20 -66,-12 -62,-6 3 .5')); c.restore() } c.restore() }
// bottles put by: [0] youngest, [2] a puddle that remembers being a bottle. box 120 x 190 on y = 0
export function oldBottle(c, k) {
  if (k === 0) { key(c, spl('-20,-170! 20,-170! 18,-128 40,-104 46,-76 44,-6 36,0! -36,0! -44,-6 -46,-76 -40,-104 -18,-128'), PALE, 5, INK); c.fillStyle = RED; c.fill(spl('-39,-92! -14,-102 12,-86 39,-96! 37,-10 32,-6! -32,-6! -37,-10')); c.fillStyle = PALE; c.fill(cut('-30,-82 -34,-50 -30,-20 6 .5')); c.fillStyle = INK; c.fill(spl('-15,-188! 15,-188! 14,-162! -14,-162!')); c.fill(cut('24,-104 36,-88 38,-50 5 .5; 6,-160 6,-134 16,-118 3 .5')) }
  else if (k === 1) { key(c, spl('-22,-158! 14,-166! 16,-128 38,-108 48,-76 52,-8 44,0! -34,0! -50,-8 -46,-70 -42,-100 -20,-122'), PALE, 5, INK); c.fillStyle = INK; c.fill(spl('-44,-52! -10,-60 20,-46 48,-56! 48,-8 42,-4! -34,-4! -46,-10')); c.fill(spl('-18,-176! 10,-184! 14,-158! -18,-150!')); c.fill(cut('22,-112 40,-88 42,-62 6 .5')); c.fillStyle = PALE; c.fill(cut('-30,-40 -16,-46 4,-38 4 .5; -34,-20 0,-28 34,-18 4 .5')); halftone(c, spl('-40,-96 -10,-110 20,-92 34,-66 0,-60 -36,-62'), [-46, -112, 46, -56], 6, .42, INK, () => .4) }
  else { key(c, spl('-14,-66! 4,-84 22,-70! 20,-46 48,-34 70,-14 78,0! 50,12 40,40 34,58 26,40 20,12 -4,10 -12,26 -20,30 -26,12 -60,6 -72,0! -60,-22 -34,-36 -16,-46'), INK, 5, BONE); c.fillStyle = BONE; c.fill(cut('-50,-10 -10,-22 40,-16 5 .5; -4,-70 -2,-54 -12,-40 4 .5; 30,20 31,34 33,44 3 .5')) }
}

// ---------- poster
const HANG = { p: [[24, 9, 210], [62, 13, 128], [104, 8, 60], [300, 8, 70], [338, 14, 150], [374, 9, 236]], l: [[60, 18, 150], [170, 30, 250], [262, 16, 110], [350, 24, 170], [470, 14, 90], [560, 26, 200], [690, 16, 60], [1010, 16, 80], [1290, 22, 90], [1360, 34, 330], [1420, 20, 200]] };
const EDGE = { p: x => 330 + 26 * sin(x * .018 + 1) + (x > 90 && x < 312 ? 150 * sin((x - 90) / 222 * PI) : 0), l: x => 96 + 22 * sin(x * .008 + 1) + (x > 600 ? 560 * Math.pow(sin(clamp((x - 600) / 700) * PI), .62) : 0) };
export function poster(c, L, a) {
  const { W, H, land } = L, k = land ? 'l' : 'p', sx = land ? W / 1440 : W / 390, sy = land ? 1 : H / 844;
  lay(c, plate('damp.g', L, x => { x.fillStyle = BONE; x.fillRect(-12, -12, W + 24, H + 24); // wallpaper, once
    x.fillStyle = '#E2D9C5'; const n = land ? 15 : 7; for (let i = 0; i < n; i++) x.fillRect((i + .1) * W / n, -12, W / n * .42, H + 24);
    const st = (X, Y, r) => { x.lineWidth = r * .1; x.strokeStyle = DUSK2; x.beginPath(); x.ellipse(X, Y, r, r * .94, .3, 0, TAU); x.stroke(); x.lineWidth = r * .03; x.beginPath(); x.ellipse(X + r * .05, Y, r * .82, r * .78, .3, .4, 5); x.stroke() }; (land ? [[250, 420, 90], [560, 330, 60], [90, 560, 50]] : [[50, 600, 40], [350, 560, 52], [120, 560, 24]]).forEach(q => st(...q));
    halftone(x, null, [0, 0, W, H], land ? 10 : 6.5, .42, DUSK2, (X, Y) => clamp(1 - (Y - EDGE[k](X / sx) * sy) / (land ? 170 : 110)) * .8) }));
  const fy = land ? H * .80 : H * .745, th = land ? H - fy - 44 : H - fy - L.bot - 16;
  // the shelf, and what is on it
  const bs = land ? 1.05 : .56, sh = land ? [[150, 0], [330, 1], [520, 2]] : [[W - 44, 0], [W - 112, 1], [48, 2]], shy = land ? H * .535 : H * .705;
  if (a > .05) { const j = slam(a - .05, .15, 1.5); c.save(); c.translate(W * (land ? .24 : .5), fy + th / 2); c.scale(j, j); c.translate(-W * (land ? .24 : .5), -fy - th / 2);
    lay(c, plate('damp.t', L, x => { if (land) { block(x, 'THE', 52, H * .625, 104, 50, RED, { f: LAB }); block(x, 'DAMP', 48, H * .70, W * .49, H * .3 - 44, INK, { back: RED, bx: -8, by: 7 }) } else { block(x, 'THE', 17, fy - 42, 62, 30, RED, { f: LAB }); block(x, 'DAMP', 16, fy, W - 32, th, INK, { back: RED, bx: -4, by: 4 }) } })); c.restore() }
  if (land) lay(c, plate('damp.s', L, x => { key(x, spl(`-20,${shy}! ${W * .3},${shy + 3} ${W * .46},${shy - 2}! ${W * .455},${shy + 20}! -20,${shy + 22}!`), INK, 4, BONE); x.fillStyle = BONE; x.fill(cut(`20,${shy + 9} 240,${shy + 12} 460,${shy + 8} 3 .5`)); sh.forEach(([X, i]) => { x.save(); x.translate(X * sx, shy + 1); x.scale(bs, bs); oldBottle(x, i); x.restore() }) }));
  // it comes down
  const g = kit.calm ? 1 : out3(a / 1.1), dy = -(1 - g) * (land ? 620 : 470); c.save(); c.translate(0, dy);
  const hx = EDGE[k], y0 = x => hx(x) * (land ? 1 : 1); c.scale(sx, sy); const l = HANG[k]; c.fillStyle = INK; const p = wet(l, y0, -20, land ? 1460 : 410, -30, a * 2, .5 + .5 * g); c.lineJoin = 'round'; c.lineWidth = land ? 9 : 6; c.strokeStyle = BONE; c.stroke(p); c.fill(p); c.fillStyle = BONE; c.fill(beads(l, y0, a * 2, .5 + .5 * g)); c.restore();
  const s = land ? .93 : .545, go = clamp((a - .55) / .5), n = Math.round(ease3(go) * 4) / 4; c.save(); c.translate(land ? W * .66 - 350 * s : W * .5 - 352 * s, (land ? -8 : 36) * 1 + dy); c.scale(s, s); lay(c, shelf('damp.f' + n, 700, 960, px(s), x => visage(x, n, { tongue: 90 + n * (land ? 130 : 150) }), 0, 0)); c.restore();
}
const ease3 = q => q * q * (3 - 2 * q);

// ---------- on the stage: it comes in at the corner and lets itself down
const SD = { p: [[226, 6, 40, 0], [250, 9, 86, 0], [286, 6, 52, 0], [330, 8, 70, 0], [362, 10, 120, 0], [384, 6, 60, 0]], l: [[920, 14, 90, 0], [980, 22, 190, 0], [1060, 13, 100, 0], [1160, 18, 130, 0], [1290, 16, 110, 0], [1360, 26, 260, 0], [1424, 14, 130, 0]] };
export function stage(c, L, t, b, m) {
  const S = slot(L), land = L.land, sh = m.ease('sh', b.share || 0, 3), g = m.in, s = land ? .54 : .262, fx = land ? 1440 / L.W : 1, warn = b.warn ? clamp(1 - b.warn.ms / 2000) : 0;
  const drop = lerp(land ? 60 : 26, land ? 236 : 118, sh) * g, top = land ? -30 : S.top, cx = S.x1 - (land ? 262 : 88), y0 = x => { x = land ? x / fx : x; const u = clamp((x - S.x0) / (S.x1 - S.x0)), d = (x - cx) / (land ? 230 : 88); return S.top + (land ? -20 : 14) + drop * (.3 + .7 * u) + (land ? 150 : 74) * g * Math.exp(-d * d * 1.4) * (.5 + sh * .5) + sin(x * .05 / S.k) * 4 * S.k };
  const l = SD[land ? 'l' : 'p'].map(q => land ? [q[0] * L.W / 1440, q[1], q[2]] : q).filter(q => q[0] > S.x0 + 6), gr = (.35 + .8 * sh + m.hit * .35) * g, F = floor(t * 12) / 12;
  const p = wet(l, y0, S.x0 - (land ? 20 : 4), S.x1 + 30, land ? top : top - 4, F, gr, land ? null : [[S.x0 - 4, y0(S.x0) + 2, 1], [S.x0 + 5, y0(S.x0) - 16, 0], [S.x0 + 22, top + 26, 0], [S.x0 + 46, top + 17, 0], [S.x0 + 60, top + 19, 1], [S.x0 + 78, top + 4, 0], [S.x0 + 112, top - 1, 0], [S.x0 + 134, top + 9, 1], [S.x0 + 156, top - 2, 0], [S.x1 + 30, top - 6, 1]]); c.lineJoin = 'round'; c.lineWidth = 6 * S.k; c.strokeStyle = BONE; c.stroke(p); c.fillStyle = INK; c.fill(p); c.fillStyle = BONE; c.fill(beads(l, y0, F, gr));
  // the face floats up through it and asks
  const gw = m.hit > .2 ? 1 : warn > .3 ? .75 : sh > .3 ? .35 : 0, y = y0(cx * (land ? fx : 1)) - (land ? 420 : 196) + shiver(t, warn * 2); c.save(); if (!land) { c.clip(p) } c.translate(cx - 350 * s, y + (1 - g) * -200); c.scale(s, s); lay(c, shelf('damp.f' + gw + s, 700, 960, px(s), x => visage(x, gw, { tongue: 70 + gw * 130 }), 0, 0)); c.restore();
}
