// ORIEL, who remembers. A long bowed neck out of a ruff of moth wings, other people's days wound on a dozen spools of hair,
// and a moth where she would look at you. Authored in a box 420 x 620, plank at y=620; origin given to draw() is (420,620).
// The gown runs on to x=800, past the origin, for wide screens.
import { BONE, PALE, DUSK, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, hypot, clamp, lerp, rng, spl, cut, wedge, key, halftone, sprite, put } from '../ink.js';

const W = 420, H = 620, TOP = 744, UP = 50; // UP: hoisted so the ruff clears the words
const fill = (c, col, p) => { c.fillStyle = col; c.fill(typeof p === 'string' ? cut(p) : p) };
function lit(c, p, dx = 2.4, dy = 2.4, w = 2, halo = 4.6) { // lit skin on lit paper: halo, thin line, thick line on the dark side
  c.lineJoin = 'round'; c.strokeStyle = BONE; c.lineWidth = (w + halo) * 2; c.stroke(p);
  c.save(); c.translate(dx, dy); c.fillStyle = INK; c.fill(p); c.restore();
  c.strokeStyle = INK; c.lineWidth = w * 2; c.stroke(p); c.fillStyle = BONE; c.fill(p);
}

// ---------- the gown
const GOWN = '196,372! 170,420 146,478 126,540 112,610 104,740! 810,740! 808,570 778,474 716,418 632,384 540,366 452,356 372,350 300,352';
function gown(c) {
  const p = spl(GOWN); c.lineJoin = 'round'; c.lineWidth = 9; c.strokeStyle = BONE; c.stroke(p);
  c.fillStyle = INK; c.fill(p); c.save(); c.translate(-2.5, 2.5); c.fillStyle = RED; c.fill(p); c.restore(); c.save(); c.clip(p);
  halftone(c, p, [96, 340, 810, 740], 8, .42, INK, (x, y) => max(clamp((y - 652) / 56) * .85, clamp((452 - y + abs(x - 290) * -.06) / 60) * .95, clamp((250 - x + (y - 480) * -.32) / 70) * .9, clamp((x - 500) / 330) * clamp((650 - y) / 220) * .8));
  // pleats: they fall from the ruff and open like a fan
  fill(c, INK, `196,380 154,500 126,720 15 .5; 212,390 178,510 156,720 13 .5; 228,400 204,500 190,590 7 .3; 420,372 470,400 500,452 9 .3; 470,370 560,410 610,520 12 .4; 560,374 680,430 740,600 14 .5; 650,396 740,460 780,600 9 .5; 440,696 560,660 720,690 9 .5; 222,694 300,664 400,680 9 .5`);
  fill(c, BONE, `186,410 156,510 134,660 4 .5; 206,410 180,510 166,660 3.4 .5; 560,370 690,412 776,520 4 .5; 480,366 580,392 640,450 3.4 .4`);
  // days, labelled: a red thread of paper tags (wide screens)
  c.lineWidth = 6; c.strokeStyle = INK; const th = spl('452,372! 520,440 600,470 690,470 800,440!', false); c.stroke(th); c.lineWidth = 2; c.strokeStyle = BONE; c.stroke(th);
  const T = [[506, 428, .12], [578, 463, -.08], [654, 472, .1], [732, 463, -.12]];
  T.forEach(([x, y, r], i) => { c.save(); c.translate(x, y); c.rotate(r); c.lineWidth = 2; c.strokeStyle = BONE; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 14); c.stroke();
    key(c, spl('-10,12! 10,12! 21,24! 20,76! -20,78! -21,24!'), BONE, 3.4, INK); c.beginPath(); c.arc(0, 21, 3.4, 0, TAU); c.fillStyle = RED; c.fill();
    if (i === 0) { fill(c, INK, spl('-14,52 0,40 14,52 0,62')); c.beginPath(); c.arc(0, 51, 5, 0, TAU); c.fillStyle = BONE; c.fill(); c.beginPath(); c.arc(0, 51, 2.4, 0, TAU); c.fillStyle = INK; c.fill() }
    if (i === 1) fill(c, INK, spl('-13,68! -13,48! 0,34! 13,48! 13,68! 4,68! 4,56! -4,56! -4,68!'));
    if (i === 2) { fill(c, INK, spl('-15,44! -8,50 0,44 12,46 16,52 10,59 0,60 -8,55 -15,62!')); fill(c, BONE, '6,49 8,52 7,56 2 .5') }
    if (i === 3) { fill(c, INK, spl('-6,36 4,34 8,42 4,50! 3,70! 11,70! 11,64! 3,64! 3,58! -2,58! -2,50! -8,44')); c.beginPath(); c.arc(0, 42, 3, 0, TAU); c.fillStyle = BONE; c.fill() }
    fill(c, INK, '-12,73 0,72 12,73 1.6 .5'); c.restore() });
  c.restore();
}

// ---------- wings. root (0,0), pointing up
const eyeSpot = (c, x, y, r, iris = RED) => { for (const [k, col] of [[1.32, INK], [1, PALE], [.78, INK], [.62, iris], [.34, INK]]) { c.beginPath(); c.ellipse(x, y, r * k, r * k * 1.08, 0, 0, TAU); c.fillStyle = col; c.fill() } fill(c, PALE, spl(`${x - r * .3},${y - r * .4} ${x - r * .1},${y - r * .5} ${x - r * .06},${y - r * .24} ${x - r * .28},${y - r * .16}`)) };
const WING = [
  c => { const p = spl('0,4! -14,-24 -34,-62 -46,-100 -44,-124! -34,-136! -24,-134! -12,-144! 0,-139! 12,-144! 22,-134! 32,-130! 36,-116! 40,-96! 36,-66 24,-32 10,0!'); key(c, p, INK, 4); c.save(); c.clip(p);
    fill(c, BONE, `-4,-10 -18,-46 -36,-84 5 .5; 0,-10 -6,-46 -16,-74 4 .5; 3,-10 6,-46 6,-74 4 .5; 5,-10 18,-46 28,-78 5 .5; -42,-110 -30,-122 -12,-129 6 .5; -8,-130 8,-133 32,-118 6 .5; -36,-92 -30,-84 -20,-82 4 .5; 18,-80 28,-82 34,-92 4 .5`);
    for (const [x, y] of [[-34, -128], [-14, -136], [10, -136], [28, -126]]) { c.beginPath(); c.arc(x, y, 2.6, 0, TAU); c.fillStyle = RED; c.fill() } eyeSpot(c, -2, -101, 14); c.restore() },
  c => { const p = spl('0,4! -18,-20 -40,-50 -50,-84 -40,-108! -30,-110! -22,-122! -10,-120! 2,-128! 12,-118! 26,-116! 32,-104! 42,-92! 40,-62 28,-28 10,0!'); key(c, p, BONE, 3, INK); c.save(); c.clip(p);
    fill(c, INK, `-6,-8 -26,-40 -42,-70 7 .4; -2,-8 -10,-40 -20,-64 6 .4; 2,-8 6,-40 6,-62 6 .4; 6,-8 20,-36 30,-60 7 .4; -46,-92 -30,-76 -16,-70 6 .5; 14,-68 28,-74 40,-84 6 .5`);
    fill(c, INK, spl('-54,-88! -38,-100 -20,-108 0,-112 20,-106 46,-90! 50,-130! -50,-134!')); fill(c, BONE, '-40,-104 -26,-112 -10,-116 4 .5; 0,-118 14,-112 30,-104 4 .5'); eyeSpot(c, -2, -86, 13); c.restore() },
  c => { const p = spl('0,4! -14,-20 -30,-46 -34,-74 -24,-96! -18,-94! -12,-112 -16,-134 -8,-146! 2,-134 2,-112 8,-98! 18,-96! 28,-78 28,-50 18,-22 10,0!'); key(c, p, INK, 4); c.save(); c.clip(p);
    fill(c, BONE, `-4,-8 -16,-36 -26,-62 5 .5; 0,-8 -4,-36 -10,-56 4 .5; 4,-8 8,-34 10,-56 4 .5; 6,-8 16,-34 22,-60 5 .5; -8,-104 -7,-120 -9,-138 3.4 .5; -24,-84 -16,-92 -8,-94 3 .5; 6,-92 14,-90 22,-80 3 .5`); eyeSpot(c, -3, -76, 11, PALE); c.restore() },
];
// ruff: [angle from up, length scale, width scale, kind, x, y]
const BACK = [[-1.74, .98, .9, 1, 206, 350], [-1.4, 1.02, .9, 0, 212, 342], [1.76, 1.02, .9, 1, 324, 350], [1.42, 1.06, .95, 0, 320, 340], [-1.04, 1.08, .95, 1, 222, 334], [1.08, 1.12, 1, 1, 312, 334], [-.36, 1.02, .86, 1, 250, 328], [.4, 1.12, .92, 1, 290, 328], [-.7, 1.1, .98, 0, 236, 330], [.74, 1.16, 1, 0, 302, 330], [-.1, 1.12, .92, 2, 258, 330], [.12, 1.2, .95, 0, 274, 330]];
const FRONT = [[-2.12, .82, .86, 1, 214, 352], [2.1, .84, .86, 1, 322, 352], [-2.46, .74, .86, 0, 230, 356], [2.44, .74, .88, 0, 306, 356], [-2.84, .66, .86, 1, 250, 358], [2.8, .66, .86, 1, 288, 358], [3.14, .64, .9, 0, 269, 358]];

// ---------- the head. frame: (0,0) middle of the face; she is bowed by the caller
const SPOOLS = [[-134, -34, .92, 0, 1.9], [-124, -96, 1.12, 1, -.8], [-78, -152, .98, 0, 2.7], [-16, -186, 1.22, 2, .55], [44, -190, .96, 0, -1.6], [98, -164, 1.04, 1, 1.15], [134, -108, 1.14, 0, -.65], [140, -46, .9, 2, 2.3], [-42, -122, .78, 1, 1.4], [22, -136, .86, 0, -2.2], [72, -112, .84, 1, 3.4], [92, -62, .78, 0, -1.2]];
const SK = [8, -58];
function hair(c) {
  for (const [x, y, s] of SPOOLS) { // each lock drawn out of the skull, thinned, and led onto its spool
    const dx = x - SK[0], dy = y - SK[1], m = hypot(dx, dy), nx = -dy / m, ny = dx / m, bx = SK[0] + dx / m * 34, by = SK[1] + dy / m * 34, k = x < 0 ? 1 : -1, cx = (bx + x) / 2 + nx * 12 * k, cy = (by + y) / 2 + ny * 12 * k, w = 15, e = 5 * s;
    const p = spl([[bx - nx * w, by - ny * w, 1], [cx - nx * w * .55, cy - ny * w * .55, 0], [x - nx * e, y - ny * e, 1], [x + nx * e, y + ny * e, 1], [cx + nx * w * .55, cy + ny * w * .55, 0], [bx + nx * w, by + ny * w, 1]]); key(c, p, INK, 3);
    const g = new Path2D(); for (const f of [-.5, .15, .6]) wedge(g, bx + nx * w * f, by + ny * w * f, cx + nx * w * .5 * f, cy + ny * w * .5 * f, x + nx * e * f, y + ny * e * f, 2.6, .4); fill(c, BONE, g);
  }
  const cap = spl('-50,-30! -54,-62 -44,-94 -14,-112 22,-112 54,-94 70,-60 70,-20 60,16 50,40! 40,10 30,-40 0,-70 -30,-66'); key(c, cap, INK, 3);
}
function face(c) {
  const f = spl('-30,-78! -43,-52 -47,-22 -43,2! -49,18 -44,38 -36,58 -29,78 -17,95 -3,99 14,90 34,68 50,40 58,8 58,-30 48,-64 30,-82!'); lit(c, f);
  // the dark side, eating inwards in cuts
  fill(c, INK, spl('60,-60! 60,0 52,38 36,68 14,92 0,100! 16,78 26,58! 14,62! 30,42 32,30! 16,34! 34,14 36,-2! 24,0! 38,-20 40,-50!'));
  fill(c, INK, `36,22 18,44 -2,52 6 .3; 30,54 16,72 -2,80 6 .3; -44,22 -36,30 -34,46 6 .5; -40,44 -34,56 -30,70 4 .5; 8,8 -2,22 -4,34 3 .5; 26,-2 12,6 0,4 3.4 .3`);
  // lids, sewn shut long ago; only seen when the moth stirs
  fill(c, INK, `-44,-12 -34,-4 -22,-10 4 .5; 0,-10 14,0 30,-12 4.6 .5`); let s = ''; for (const x of [-40, -34, -28, 4, 11, 18, 25]) s += `${x},-14 ${x + 1},-7 ${x},0 2 .5;`; fill(c, INK, s);
  // nose: one long cut and the shadow it stands on
  fill(c, INK, `-12,-30 -14,2 -24,26 5.4 .7; -30,29 -22,38 -8,31 7 .5; -34,24 -34,30 -28,33 3 .5; -8,18 -2,26 -7,34 4 .5; -23,40 -22,44 -21,48 3 .5`);
  // hair: parted in the middle, pulled tight over the brow
  const h = spl('-52,-34! -54,-64 -42,-94 -10,-108 26,-108 56,-88 68,-50 66,0 56,32! 52,0 44,-36 26,-62 -12,-84! -30,-72 -42,-54'); key(c, h, INK, 0);
  fill(c, BONE, `-12,-86 -32,-82 -48,-54 3.6 .5; -10,-94 -36,-96 -50,-66 3 .5; -8,-88 24,-78 46,-46 3.6 .5; -6,-96 32,-92 56,-52 3.6 .5; 0,-103 40,-98 62,-50 3 .5; 50,-40 58,-10 58,18 3 .5`);
}
const MOUTH = { // centre about (-19,58)
  idle: c => { fill(c, RED, spl('-38,57! -31,51 -25,50 -21,53! -17,50 -8,52 4,57! -6,65 -17,69 -28,66')); fill(c, INK, '-41,56 -22,60 8,56 5 .5; -24,75 -18,78 -10,75 3.4 .5; 6,52 10,57 8,63 3 .5') },
  pleased: c => { fill(c, RED, spl('-40,53! -31,51 -25,51 -21,54! -17,51 -6,51 8,49! -2,64 -16,71 -30,66')); fill(c, INK, '-44,49 -22,68 14,46 6 .5; -24,77 -18,80 -10,77 3.4 .5; 12,40 17,46 14,54 3.6 .5; -46,44 -47,50 -43,55 3 .5') },
  sour: c => { fill(c, RED, spl('-35,60! -29,54 -23,53 -20,55! -16,52 -8,56 0,63! -10,64 -18,63 -28,64')); fill(c, INK, '-39,66 -18,52 6,69 5.4 .5; -26,71 -18,74 -8,71 4 .5; 6,68 9,74 6,82 3 .5') },
  o: c => { fill(c, INK, spl('-36,57! -28,50 -20,52 -12,49 0,56! 0,66 -8,76 -19,78 -30,73 -36,65')); fill(c, RED, spl('-36,57! -29,50 -21,53! -13,49 0,56! -10,56 -20,58 -28,56')); fill(c, RED, spl('-31,69! -20,73 -5,68! -10,78 -20,80 -29,76')); fill(c, INK, '-26,84 -18,87 -10,84 3.4 .5') },
  ha: c => { fill(c, INK, spl('-42,50! -30,49 -20,53 -8,48 10,45! 9,64 -2,80 -17,86 -32,78 -41,64')); fill(c, RED2, spl('-34,72 -22,64 -4,66 2,72! -8,82 -18,85 -28,81')); fill(c, RED, spl('-42,50! -31,44 -21,49! -10,43 10,45! -6,50 -20,55 -32,51')); fill(c, PALE, spl('-33,53! -20,57 -2,51! -6,59 -19,62 -30,59!')); fill(c, INK, '-19,55 -18,58 -19,62 1.6 .5; -11,54 -10,57 -11,61 1.6 .5; -27,55 -26,58 -26,61 1.6 .5; 14,38 20,44 17,54 4 .5') },
};

// ---------- the moth that does her looking. root (0,0) at its waist; right wing drawn, left is its mirror, narrower
function mothWing(c) {
  const p = spl('0,-6! 14,-30 42,-54 76,-66 102,-62! 98,-50! 100,-40! 90,-34! 88,-24! 76,-20! 70,-8! 78,4 74,20! 64,20! 58,30! 48,26! 40,34! 22,24 0,8!'); key(c, p, INK, 4); c.save(); c.clip(p);
  fill(c, BONE, `4,-6 22,-32 50,-48 4 .5; 60,-60 78,-60 98,-54 4.6 .5; 66,-46 82,-46 96,-42 4 .5; 70,-32 78,-32 88,-29 3.4 .5; 4,4 22,14 40,20 3.6 .5; 50,12 60,10 72,10 4 .5; 48,22 58,20 66,16 3 .5; 6,0 16,-2 24,0 3.4 .5; 60,-8 62,2 58,8 4 .5`);
  fill(c, RED, spl('30,14 44,8 52,14 44,20')); eyeSpot(c, 43, -21, 16); c.restore();
}
function mothBody(c) {
  c.lineCap = 'round'; for (const s of [-1, 1]) { const a = spl(`${2 * s},-20! ${10 * s},-42 ${26 * s},-56 ${38 * s},-56!`, false); c.lineWidth = 6.4; c.strokeStyle = BONE; c.stroke(a); c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke(a); const g = new Path2D(); for (let i = 0; i < 6; i++) { const x = s * (8 + i * 5), y = -37 - i * 3.6; wedge(g, x, y, x + s * 2, y - 6, x + s * 7, y - 9, 2.6, .3); wedge(g, x, y, x + s * 5, y + 2, x + s * 9, y + 3, 2.4, .3) } fill(c, INK, g) }
  key(c, spl('-7,-18! -10,-8 -8,2 -9,14 -4,32 0,40! 4,32 9,14 8,2 10,-8 7,-18! 0,-26'), BONE, 2.6, INK);
  fill(c, INK, '-8,6 0,10 8,6 4.6 .5; -8,14 0,18 8,14 4.4 .5; -6,22 0,26 6,22 4 .5; -4,30 0,33 4,30 3 .5; -7,-14 -4,-8 -6,-2 3 .5; 7,-14 4,-8 6,-2 3 .5; 0,-14 0,-8 0,-2 2.6 .5'); fill(c, RED, spl('-6,-20 -2,-23 -1,-18 -4,-16')); fill(c, RED, spl('6,-20 2,-23 1,-18 4,-16'));
}

// ---------- a spool, its axis upright. turn 0..1 is a third of a revolution
function spool(c, k, turn) {
  const th = [INK, RED, INK][k], w = [16, 15, 18][k], h = [21, 25, 17][k], a0 = turn * TAU / 3;
  const base = spl(`${-w - 3},${h - 6}! ${-w - 3},${h} ${-w * .5},${h + 6} 0,${h + 7} ${w * .5},${h + 6} ${w + 3},${h}! ${w + 3},${h - 6}!`); key(c, base, BONE, 2.4, INK); fill(c, INK, `${-w},${h + 2} 0,${h + 8} ${w},${h + 2} 3 .7`);
  const b = spl(`${-w + 2},${-h + 2}! ${-w - 1},0 ${-w + 2},${h - 4}! 0,${h + 1} ${w - 2},${h - 4}! ${w + 1},0 ${w - 2},${-h + 2}!`); key(c, b, th, 2.2, th === INK ? INK : INK); c.save(); c.clip(b);
  const g = new Path2D(); for (let i = 0; i < 9; i++) { const a = a0 + i * TAU / 9, z = cos(a); if (z < .05) continue; const x = sin(a) * w; wedge(g, x - 3 * z, -h + 2, x + 1, 0, x + 4 * z, h, 3.2 * z + .6, .5) } fill(c, th === INK ? BONE : INK, g); c.restore();
  const y = -h, rx = w + 4, ry = 8.4; c.beginPath(); c.ellipse(0, y + 4, rx, ry, 0, 0, TAU); c.fillStyle = INK; c.fill(); c.lineWidth = 4.4; c.strokeStyle = INK; c.stroke(); c.beginPath(); c.ellipse(0, y, rx, ry, 0, 0, TAU); c.stroke(); c.fillStyle = BONE; c.fill();
  c.fillStyle = k === 1 ? INK : k === 2 ? RED : INK; for (let i = 0; i < 3; i++) { const a = a0 + i * TAU / 3; c.beginPath(); c.moveTo(0, y); c.ellipse(0, y, rx - 1.6, ry - .8, 0, a, a + .95); c.closePath(); c.fill() }
  c.beginPath(); c.ellipse(0, y, 4.6, 2.6, 0, 0, TAU); c.fillStyle = INK; c.fill(); key(c, spl(`-1.6,${y}! 1.6,${y}! 1.4,${y - 9}! -1.4,${y - 9}!`), GOLD[2], 1.4, INK); c.beginPath(); c.arc(0, y - 10, 3.2, 0, TAU); c.fillStyle = INK; c.fill(); c.beginPath(); c.arc(-.3, y - 10.3, 2.2, 0, TAU); c.fillStyle = GOLD[3]; c.fill();
}

// ---------- the hand that keeps count. wrist (0,0), fingers up; it pinches at PINCH
const PINCH = [-42, -66];
function hand(c) {
  const p = spl('10,6! 12,-12 18,-28! 26,-42 34,-60 38,-78! 34,-84 28,-80! 24,-64 17,-50! 21,-66 22,-88 19,-108! 14,-112 9,-108! 9,-86 5,-60! 1,-78 -6,-94 -16,-104! -22,-102 -20,-96! -12,-82 -7,-62! -16,-70 -28,-75 -40,-72! -44,-67 -40,-63! -28,-62 -18,-52! -26,-52 -34,-58 -40,-62! -46,-59 -44,-54! -34,-40 -22,-26 -13,-14 -11,6!'); lit(c, p, 2, 2, 1.8, 3.6);
  fill(c, INK, `9,4 10,-14 16,-28 5 .4; 6,2 6,-18 10,-34 3.4 .5; 14,-46 11,-40 12,-34 3 .5; 3,-56 1,-48 3,-40 3 .5; -9,-56 -8,-48 -5,-40 3 .5; -18,-50 -12,-42 -9,-32 3.4 .5; 31,-66 34,-62 37,-62 2.4 .5; 13,-88 17,-86 21,-88 2.4 .5; -12,-88 -8,-86 -4,-90 2.4 .5; -28,-72 -27,-67 -29,-63 2.4 .5; -32,-54 -28,-50 -30,-46 2.4 .5; -10,-6 -8,-16 -12,-24 2.6 .5`);
  // the thimble
  key(c, spl('8,-104! 8,-114 14,-118 20,-114 21,-104! 14,-101'), GOLD[3], 2.2, INK); fill(c, GOLD[5], '11,-106 11,-111 14,-115 2.4 .5'); fill(c, INK, '8,-106 14,-104 21,-106 1.8 .5');
}
const CUFF = '-18,20! -20,6 -14,-4! 0,-8 15,-4! 21,6 20,20!';

const SPN = 12, B = { s: 0 };
function bake(s = 2) {
  if (B.s === s) return; B.s = s;
  B.gown = sprite(724, 410, s, gown, 94, 338);
  B.wing = WING.map(f => sprite(112, 166, s * 1.1, f, -58, -154));
  B.hair = sprite(320, 270, s, hair, -160, -216); B.face = sprite(140, 230, s * 1.1, face, -66, -120);
  B.mouth = {}; for (const k in MOUTH) B.mouth[k] = sprite(80, 60, s * 1.1, MOUTH[k], -54, 34);
  B.mw = sprite(116, 114, s * 1.1, mothWing, -6, -74); B.mb = sprite(96, 116, s * 1.1, mothBody, -48, -70);
  B.sp = [0, 1, 2].map(k => Array.from({ length: SPN }, (_, i) => sprite(52, 80, s * 1.1, c => spool(c, k, i / SPN), -26, -44)));
  B.hand = sprite(104, 144, s, c => { hand(c); const q = spl(CUFF); key(c, q, INK, 3.4); fill(c, BONE, '-12,2 -13,10 -11,18 2.6 .5; 0,-4 0,6 0,17 2.6 .5; 11,1 13,9 11,18 2.6 .5') }, -54, -122);
}

const bez = (A, B1, C, D, t) => { const u = 1 - t; return [u * u * u * A[0] + 3 * u * u * t * B1[0] + 3 * u * t * t * C[0] + t * t * t * D[0], u * u * u * A[1] + 3 * u * u * t * B1[1] + 3 * u * t * t * C[1] + t * t * t * D[1]] };
function neck(c, A, P, Q, D) {
  const N = 11, o = [], L = [], R = []; for (let i = 0; i <= N; i++) { const t = i / N, a = bez(A, P, Q, D, max(0, t - .01)), b = bez(A, P, Q, D, min(1, t + .01)), m = hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, nx = -(b[1] - a[1]) / m, ny = (b[0] - a[0]) / m, w = lerp(24, 13, Math.pow(t, .5)) + (t > .85 ? (t - .85) * 26 : 0); o.push([x, y, nx, ny, w]); L.push([x + nx * w, y + ny * w, 0]); R.push([x - nx * w, y - ny * w, 0]) }
  L[0][2] = R[0][2] = L[N][2] = R[N][2] = 1; lit(c, spl(L.concat(R.reverse())), 2, 2, 2, 4.4);
  // the outside of the bow is in shadow, notched by every bone in it
  const g = new Path2D(), at = (i, f) => [o[i][0] + o[i][2] * o[i][4] * f, o[i][1] + o[i][3] * o[i][4] * f];
  const e = []; for (let i = 0; i <= N; i++) e.push([...at(i, 1.02), 0]); for (let i = N; i >= 0; i--) { e.push([...at(i, .42), 0]); if (i > 0) { const a = at(i, -.12), b = at(i - 1, -.12); e.push([lerp(a[0], b[0], .3), lerp(a[1], b[1], .3), 1]) } } e[0][2] = e[N][2] = 1; spl(e, true, g);
  wedge(g, ...at(0, -.5), ...at(3, -.7), ...at(7, -.55), 4, .3); c.fillStyle = INK; c.fill(g);
  // a memory of a necklace: red thread, wound
  for (const i of [3, 4]) { const a = at(i, 1.06), b = at(i, -1.06), n = o[i], k = 7; for (const d of [0, 6]) { const tx = n[3] * -d, ty = n[2] * d, p = spl([[a[0] + tx, a[1] + ty, 0], [n[0] + tx - n[3] * -k, n[1] + ty - n[2] * k, 0], [b[0] + tx, b[1] + ty, 0]], false); if (i === 3) { c.lineWidth = 5.4; c.strokeStyle = INK; c.stroke(p); c.lineWidth = 2.6; c.strokeStyle = RED; c.stroke(p) } } }
}
function thread(c, a, m, b, col = RED, w = 1.9) { const p = new Path2D(); p.moveTo(a[0], a[1]); p.quadraticCurveTo(m[0], m[1], b[0], b[1]); c.lineCap = 'round'; c.lineWidth = w + 3.4; c.strokeStyle = BONE; c.stroke(p); c.lineWidth = w + 1; c.strokeStyle = INK; c.stroke(p); if (col !== INK) { c.lineWidth = w; c.strokeStyle = col; c.stroke(p) } }

const jawAt = v => v < .22 ? 0 : v < .62 ? .5 : 1;
const MOODS = ['idle', 'pleased', 'sour', 'laugh'];
function paint(c, t, { mood = 'idle', talk = 0, gust = 0, layer, calm, heads } = {}) {
  if (!MOODS.includes(mood)) mood = 'idle';
  if (!B.s) bake(clamp(c.getTransform().a || 2, .5, 4));
  const q = floor(t * 12) / 12, sour = mood === 'sour', laugh = mood === 'laugh', hap = mood === 'pleased', br = sin(q * .9), sl = sin(q * .47);
  c.save(); c.translate(-W, -H - UP);
  const F = [146 + sl * 5, 182 + br * 3 + (sour ? 16 : hap ? -6 : 0), -.3 + sl * .03 + (sour ? -.12 : hap ? .06 : 0) + (laugh && !calm ? sin(q * 20) * .02 : 0)], K = .95;
  const loc = (x, y) => [F[0] + K * (x * cos(F[2]) - y * sin(F[2])), F[1] + K * (x * sin(F[2]) + y * cos(F[2]))];
  const wings = set => set.forEach(([a, l, w, k, x, y], i) => { const fl = sin(q * (1.1 + i * .13) + i * 1.9), sh = (sin(q * .7 + i * 2.6) > .93 ? sin(q * 38) * .05 : 0) * (calm ? 0 : 1); c.save(); c.translate(x, y); c.rotate(a + fl * .025 + sh + gust * .1 * sin(q * 9 + i) + (sour ? (a > 0 ? .08 : -.08) : 0)); c.scale(w * (1 - .06 * (1 + fl)), l * (1 + br * .012)); put(c, B.wing[k]); c.restore() });
  if (!heads) { put(c, B.gown); wings(BACK); fill(c, INK, spl('216,344! 236,322 270,316 304,322 326,342! 306,366 270,374 236,366')) }
  const nk = loc(52, 14); neck(c, [270, 366], [330, 262], [322 + sl * 3, 92 + br * 2 + (sour ? 14 : 0)], [nk[0], nk[1]]);
  const HX = 74 + sl * 2, HY = 418 + br * 3 + (sour ? 14 : 0), HA = -.05 + br * .03, pin = [HX + PINCH[0] * cos(HA) - PINCH[1] * sin(HA), HY + PINCH[0] * sin(HA) + PINCH[1] * cos(HA)];
  if (!heads) {
    // sleeve: a black fall of cloth from under the ruff
    const sl0 = spl([[214, 418, 1], [180, 462, 0], [150, 520, 0], [118, 562, 0], [92, 566, 0], [70, 536, 0], [62, 490, 0], [HX - 17, HY + 14, 1], [HX + 19, HY + 14, 1], [104, 470, 0], [118, 486, 0], [136, 462, 0], [166, 408, 1]]); key(c, sl0, INK, 4.4);
    fill(c, BONE, `${HX - 8},${HY + 24} 74,500 92,540 5 .4; ${HX + 4},${HY + 24} 88,494 104,524 4 .4; 180,424 146,496 112,536 5 .5; 196,428 164,492 124,548 4 .5; 168,420 142,468 124,494 3.4 .5`);
    wings(FRONT);
    // the band the wings are sewn to, laced with red
    const ring = spl('222,342! 240,357 270,362 300,357 322,340! 324,356 304,374 270,380 238,375 220,359!'); key(c, ring, INK, 3); fill(c, RED, spl('228,354! 246,365 270,368 298,364 317,352! 302,369 270,374 242,370')); fill(c, BONE, '236,358 240,364 246,368 2.6 .5; 254,364 258,369 264,372 2.6 .5; 274,366 278,370 284,372 2.6 .5; 294,362 298,366 303,366 2.6 .5');
    // the thread she is following, from two of the spools to her fingers, and on down to a needle
    const a = loc(SPOOLS[0][0] - 8, SPOOLS[0][1] + 16), hum = sin(q * 9) * 3;
    thread(c, a, [(a[0] + pin[0]) / 2 - 12 + hum, (a[1] + pin[1]) / 2], pin, INK, 1.6);
    const nd = [pin[0] - 16 + sin(q * 1.7) * 7 - gust * 14, pin[1] + 92]; thread(c, pin, [pin[0] - 2 + sin(q * 1.7 + .6) * 4, pin[1] + 40], nd);
    c.save(); c.translate(nd[0], nd[1]); c.rotate(.16 - sin(q * 1.7) * .12); key(c, spl('-3,-4! 0,-7 3,-4! 1.6,34! 0,42! -1.6,34!'), GOLD[3], 2.4, INK); c.fillStyle = INK; c.fillRect(-.9, -3, 1.8, 6); c.restore();
    c.save(); c.translate(HX, HY); c.rotate(HA); put(c, B.hand); c.restore();
  }
  // head
  c.save(); c.translate(F[0], F[1]); c.rotate(F[2]); c.scale(K, K); put(c, B.hair);
  const fast = laugh ? 2.6 : hap ? 1.5 : sour ? .35 : 1;
  SPOOLS.forEach(([x, y, s, k, v], i) => { const u = ((q * v * fast * .38) % 1 + 1) % 1, a = Math.atan2(y - SK[1], x - SK[0]) + PI / 2; c.save(); c.translate(x, y); c.rotate(clamp(a, -1.25, 1.25) * .8 + sin(q * 1.3 + i) * .03); c.scale(s, s); put(c, B.sp[k][floor(u * SPN)]); c.restore() });
  put(c, B.face);
  const jaw = typeof talk === 'number' ? talk : talk ? abs(sin(q * 9.7) * .7 + sin(q * 15.1) * .4) : 0;
  put(c, B.mouth[laugh ? 'ha' : jaw > .62 ? 'ha' : jaw > .22 ? 'o' : mood]);
  // the moth: mostly still, then all at once not
  const st = sin(q * .61) * sin(q * 1.37 + 1), fl = laugh ? .5 + .5 * sin(q * 24) : talk ? .22 + .2 * sin(q * 7) : st > .62 ? .5 + .5 * sin(q * 30) : .06 + .06 * sin(q * 1.9), op = calm ? .06 : fl, dr = sour ? .3 : hap ? -.12 : 0;
  c.translate(-8, -16 + (sour ? 4 : 0)); c.rotate(.1);
  c.save(); c.scale(-.74 * (1 - op * .55), 1); c.rotate(dr); put(c, B.mw); c.restore(); c.save(); c.scale(.98 * (1 - op * .5), 1); c.rotate(dr); put(c, B.mw); c.restore(); put(c, B.mb);
  c.restore();
  // scales fall off the wings, slowly, for ever
  if (!heads) { const g = new Path2D(); for (let i = 0; i < 7; i++) { const u = (q * .11 + i * .37) % 1, x = F[0] - 70 + ((i * 53) % 150) + sin(q * 1.4 + i * 2) * 9, y = F[1] + 20 + u * 190, z = 3.4 * (1 - u) + 1; wedge(g, x - 3, y, x, y - 2, x + 3, y + 1, z, .5) } fill(c, INK, g) }
  c.restore();
}
// Everything here moves on 2s, so a drawn frame is kept until the next tick: a cheap blit between.
const F0 = { cv: null, k: '' };
function draw(c, t, o = {}) {
  if (o.layer === 'front') return; // nothing here stands before the glass
  const m = c.getTransform(), a = hypot(m.a, m.b) || 1; if (!B.s) bake(clamp(a, .5, 4));
  const s = B.s, x0 = -W - 120, x1 = min(385, max(20, abs(m.b) < .001 && c.canvas ? (c.canvas.width - m.e) / a + 6 : 385)), y0 = -TOP, w = Math.ceil((x1 - x0) * s), h = Math.ceil((TOP + (o.layer ? 60 : 0)) * s);
  const talk = o.talk === true || typeof o.talk === 'string' ? o.talk : jawAt(o.talk || 0), g = Math.round((o.gust || 0) * 8) / 8, k = [floor(t * 12), o.mood, talk, g, o.calm, s, w, h].join();
  if (F0.k !== k) { const v = F0.cv || (F0.cv = document.createElement('canvas')); if (v.width !== w || v.height !== h) { v.width = w; v.height = h } const q = v.getContext('2d'); q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, h); q.setTransform(s, 0, 0, s, -x0 * s, -y0 * s); paint(q, t, { ...o, talk, gust: g }); F0.k = k }
  if (abs(m.b) + abs(m.c) > .001) { c.drawImage(F0.cv, x0, y0, w / s, h / s); return }
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(F0.cv, Math.round(m.e + x0 * m.a), Math.round(m.f + y0 * m.d), w * m.a / s, h * m.d / s); c.restore(); // whole pixels keep the cuts sharp
}
// 200x200 portrait, origin top left
function bust(c, mood = 'idle') { c.save(); c.beginPath(); c.rect(0, 0, 200, 200); c.clip(); c.scale(.54, .54); c.translate(W + 14, H + 78); paint(c, 1.2, { mood, calm: true }); c.restore() }
// 100x100 medallion, origin top left
function drawSmall(c, mood = 'idle') { c.save(); c.beginPath(); c.rect(-6, -6, 112, 112); c.clip(); c.scale(.315, .315); c.translate(W + 6, H + 58); paint(c, 1.2, { mood, heads: true, calm: true }); c.restore() }
export default { id: 'oriel', w: W, h: 710, right: 380, bake, draw, bust, drawSmall,
  speech: { x: -196, y: -198, w: 190, h: 180, col: PALE, by: GOLD[4] }, wide: { x: -196, y: -206, w: 270, h: 186, col: PALE, by: GOLD[4] } };
