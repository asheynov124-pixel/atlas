// THE BUYER. A vast calm hand lets itself down through the clouds, holding its little finger out. It has never been told no.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, ease, rng, floor, spl, wedge, cut, key, halftone, sprite, put, txt, goldGrad, NUM, LAB } from '../ink.js';
import { digit, knuckle, nail } from './hand.js';

// local space 900 x 900. The wrist comes from the top right corner; the pinch closes about (338, 806).
const mix = (A, B, k) => A.map((p, i) => p.map((v, j) => lerp(v, B[i][j], k)));
const OPEN = {
  index: [[395, 400, 54], [340, 470, 50], [262, 596, 42], [252, 660, 38], [262, 730, 33], [290, 806, 25]],
  thumb: [[600, 380, 66], [560, 500, 58], [498, 610, 46], [470, 660, 44], [432, 726, 38], [384, 792, 27]],
  mid: [[380, 385, 50], [310, 430, 46], [196, 530, 39], [172, 590, 35], [160, 660, 31], [176, 742, 23]],
  ring: [[390, 350, 46], [300, 376, 43], [146, 430, 36], [102, 482, 32], [76, 546, 28], [70, 624, 21]],
  pinky: [[420, 310, 40], [320, 306, 37], [178, 296, 31], [126, 306, 27], [76, 336, 23], [26, 392, 16]],
};
const SHUT = { ...OPEN,
  index: [[395, 400, 54], [340, 470, 50], [268, 600, 42], [264, 664, 38], [282, 734, 33], [322, 800, 25]],
  thumb: [[600, 380, 66], [560, 500, 58], [488, 616, 46], [456, 666, 44], [412, 730, 38], [356, 794, 27]],
};
export function drawHand(c, k = 0, o = {}) { // k: how closed the pinch is
  const pose = {}; for (const n in OPEN) pose[n] = digit(mix(OPEN[n], SHUT[n], k));
  const KW = o.kw ?? 5;
  const shade = (D, s, n1, n2) => { // ink pools on the side away from the Moon, and is dragged across in gouges
    c.fillStyle = INK; const q = new Path2D(), h = new Path2D();
    D.run(q, .0, .55, s * .94, n1); D.run(q, .5, .84, s * .95, n1 * .8); D.run(q, .78, 1, s * .97, n1 * .62);
    for (let i = 0; i < n2; i++) { const u = .06 + i / n2 * .4; D.cut(h, u, s * 1.1, u + .05, s * (.3 - .16 * sin(i * 1.9)), 4.4, 0, 0, .2) }
    for (let i = 0; i < n2 * .5; i++) { const u = .545 + i / n2 * .44; D.cut(h, u, s * 1.1, u + .03, s * (.42 - .14 * sin(i * 2.3)), 3.6, 0, 0, .2) }
    for (let i = 0; i < 4; i++) { const u = .84 + i * .032; D.cut(h, u, s * 1.1, u + .016, s * .66, 2.6, 0, 0, .2) }
    c.fill(q); c.fill(h) };
  const finger = (D, nl, n = 20) => { const p = D.path(), q = new Path2D(); key(c, p, PALE, KW, INK); c.save(); c.clip(p); shade(D, -1, n, 11);
    D.run(q, .08, .46, .62, 3.6); D.run(q, .56, .76, .62, 3); knuckle(D, q, .5, 5, 1, -.7, .62); knuckle(D, q, .795, 3.6, 1, -.66, .6); c.fill(q); c.restore(); nail(c, D, .868, nl, .5, BONE, INK, 2.4) };
  finger(pose.pinky, .2, 15);
  { const D = pose.pinky, a = D.at(.3, 1.06), b2 = D.at(.3, -1.06), d = D.at(.37, -1.06), e = D.at(.37, 1.06), m = D.at(.29, 0), n = D.at(.385, 0); // a ring, too tight
    const r = spl([[...a, 1], [...m, 0], [...b2, 1], [...d, 1], [...n, 0], [...e, 1]]); key(c, r, goldGrad(c, b2[0], b2[1], a[0], a[1]), 4, INK) }
  finger(pose.ring, .2, 18); finger(pose.mid, .16);
  // the back of the hand, over the roots of the fingers
  const back = spl('560,196! 500,214 430,252 372,300 344,338 330,372! 312,392 300,424 306,452! 300,476 312,498 334,508! 372,512 404,498 432,500 458,528 474,566! 520,560 584,528 634,470 664,404 690,330!');
  const T = pose.thumb; finger(pose.index, .1, 24);
  key(c, back, PALE, KW, INK); c.save(); c.clip(back);
  halftone(c, back, [420, 300, 700, 570], 8, .42, INK, (x, y) => clamp((x * .62 + y * .78 - 640) / 150) * .85);
  c.fillStyle = INK; c.fill(cut(`560,214 452,262 386,344 9 .5; 590,236 486,290 412,372 7 .5; 622,262 526,322 446,404 6 .5; 640,300 566,360 474,424 5 .5;
    336,372 356,366 380,376 5 .4; 334,384 352,380 372,388 4 .4; 306,450 330,440 356,446 5 .4; 310,464 330,456 350,460 4 .4; 330,506 352,490 382,486 5 .4; 340,498 358,486 380,480 3.6 .4;
    398,500 430,470 446,432 5 .5; 440,516 466,486 480,446 5 .5; 372,306 396,300 420,306 4 .4; 380,318 398,312 416,316 3 .4`)); c.restore();
  // thumb and the pad it grows from, nearest us
  const pad = T.path(); key(c, pad, PALE, KW, INK); c.save(); c.clip(pad); const q = new Path2D(); c.fillStyle = INK;
  shade(T, -1, 34, 14); c.fillStyle = INK;
  T.run(q, .1, .42, .72, 4); knuckle(T, q, .5, 5, 1, -.55, .6); knuckle(T, q, .53, 3, 1, -.4, .5); c.fill(q); c.restore();
  // heal the join of pad and back with paper
  c.fillStyle = PALE; c.fill(spl('536,372! 566,340 610,322 650,330! 652,372 626,404 600,432! 566,420 548,398')); c.fillStyle = INK; c.fill(cut('566,392 600,366 640,356 5 .5; 556,412 580,392 606,384 4 .5'));
  nail(c, T, .862, .12, .56, BONE, INK, 2.4);
  c.fillStyle = INK;
}
const CUFF = '520,196! 566,170 640,150 690,176 730,226 756,300 742,352! 716,398 690,416! 676,372 640,300 590,246 540,222';
export function drawArm(c, o = {}) { // sleeve and cuff, to be laid over the wrist
  const wrist = spl('548,206! 600,150 700,160 760,240 742,330 690,420! 640,390 600,280'); key(c, wrist, PALE, 5, INK);
  c.fillStyle = INK; c.fill(cut('640,226 664,300 676,390 8 .5; 664,220 690,300 694,384 8 .5; 610,220 640,300 656,370 5 .5'));
  const cuff = spl('556,150! 548,186 552,214 566,232! 622,248 668,300 690,372 694,420! 716,428 748,416 778,388! 772,300 716,196 626,140'); key(c, cuff, PALE, 6, INK);
  c.save(); c.clip(cuff); halftone(c, cuff, [550, 130, 800, 440], 8, .42, INK, (x, y) => clamp((x * .3 + y - 470) / 160) * .7); c.fillStyle = INK; c.fill(cut('572,160 566,192 578,222 4 .5; 590,168 664,196 712,300 4 .5; 712,300 728,350 728,410 4 .5; 760,320 768,350 764,392 7 .5')); c.restore();
  // cufflink: a gold moon with an eye
  c.save(); c.translate(706, 262); c.rotate(.6); c.beginPath(); c.ellipse(0, 0, 24, 27, 0, 0, TAU); c.lineWidth = 7; c.strokeStyle = INK; c.stroke(); c.fillStyle = goldGrad(c, -24, -20, 24, 20); c.fill(); c.fillStyle = INK; c.fill(spl('-15,1! -6,-8 6,-8 15,1! 6,9 -6,9')); c.fillStyle = GOLD[4]; c.beginPath(); c.arc(0, 0, 4.4, 0, TAU); c.fill(); c.restore();
  const sl = spl('600,92! 584,120 588,152! 660,164 734,232 772,316 786,404! 812,408 836,394! 900,360 1000,300 1240,120! 1100,-120! 860,-120! 720,-20 640,50'); key(c, sl, INK, 6, BONE);
  c.save(); c.clip(sl); const p = new Path2D(); for (let i = 0; i < 9; i++) { const o = i / 8; wedge(p, lerp(618, 822, Math.pow(o, .8)), lerp(110, 388, o), lerp(760, 1000, o), lerp(-20, 250, o), lerp(900, 1240, o), lerp(-190, 60, o), 4.6, .3) } c.fillStyle = BONE; c.fill(p);
  c.fillStyle = RED; c.fill(spl('600,92! 584,120 588,152! 660,164 734,232 772,316 786,404! 812,408 836,394! 826,300 776,196 700,120 640,88')); c.fillStyle = INK; c.fill(cut('610,104 700,130 770,216 9 .5; 770,216 808,300 816,396 9 .5; 596,140 660,150 720,200 4 .5')); c.restore();
}
