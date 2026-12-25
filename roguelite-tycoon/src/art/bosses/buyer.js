// THE BUYER. A vast calm hand lets itself down through the clouds, holding its little finger out. It has never been told no.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, ease, rng, floor, spl, wedge, cut, key, halftone, sprite, put, txt, goldGrad, NUM, LAB } from '../ink.js';
import { digit, knuckle, nail } from './hand.js';
import { shelf, plate, lay, block, ratio, rays, cloud, smallStall, jolt, slam, out3, slot, shiver } from './bits.js';
import { kit, px } from '../../ui/kit.js';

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
    D.run(q, .08, .46, .62, 3.6); D.run(q, .56, .76, .62, 3); knuckle(D, q, .5, 5, 1, -.7, .62); knuckle(D, q, .795, 3.6, 1, -.66, .6); c.fill(q); c.restore(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke(p); nail(c, D, .868, nl, .5, BONE, INK, 2.4) };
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
  c.fillStyle = PALE; c.fill(spl('528,392! 530,356 560,334 610,322 650,330! 652,372 626,404 600,432! 566,420 548,398')); c.fillStyle = INK; c.fill(cut('566,392 600,366 640,356 5 .5; 556,412 580,392 606,384 4 .5'));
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

// the purse: a clasp with a mouth of its own. box 260 x 330, hung from (130, 0). open 0..1
export function drawPurse(c, open = .4) {
  c.lineCap = 'round'; const cord = spl('60,86! 66,40 110,10 130,0! 152,12 194,44 200,88!', false); c.lineWidth = 14; c.strokeStyle = INK; c.stroke(cord); c.lineWidth = 7; c.strokeStyle = GOLD[3]; c.stroke(cord); c.lineWidth = 2; c.strokeStyle = GOLD[5]; c.stroke(cord);
  const g = open * 34;
  // coins it has not swallowed yet
  c.fillStyle = INK; c.fill(spl(`44,${110 - g * .4}! 90,${92 - g} 170,${92 - g} 216,${110 - g * .4}! 214,140! 46,140!`));
  if (open > .15) for (const [x, y, r] of [[86, 112, .3], [116, 104, -.2], [148, 106, .4], [178, 113, -.4], [104, 122, .1], [160, 122, .2], [132, 119, 0]]) { c.save(); c.translate(x, y - g * .3); c.rotate(r); c.beginPath(); c.ellipse(0, 0, 19, 14, 0, 0, TAU); c.fillStyle = goldGrad(c, -18, -12, 18, 12); c.lineWidth = 5; c.strokeStyle = INK; c.stroke(); c.fill(); c.lineWidth = 1.6; c.strokeStyle = GOLD[1]; c.beginPath(); c.ellipse(0, 0, 12.5, 8.6, 0, 0, TAU); c.stroke(); c.restore() }
  const bag = spl('44,122! 18,160 0,214 6,268 40,308 92,324 130,320! 172,326 224,304 254,262 258,206 240,156 216,122! 172,136 130,140 86,136'); key(c, bag, RED, 6, INK);
  c.save(); c.clip(bag); halftone(c, bag, [110, 130, 262, 330], 8, .42, INK, (x, y) => clamp((x + y * .7 - 330) / 110) * .9);
  c.fillStyle = INK; c.fill(cut('70,132 38,196 46,286 12 .3; 92,138 70,210 84,306 9 .3; 118,140 112,220 120,316 11 .3; 146,140 152,220 148,312 9 .3; 172,136 196,210 190,300 12 .3; 200,130 232,190 236,270 10 .3; 58,128 16,190 18,250 6 .3'));
  c.fillStyle = BONE; c.fill(cut('60,138 30,190 32,250 4 .4; 104,142 94,190 98,240 3.4 .4')); c.restore();
  // the frame: two gold jaws and a kiss of beads
  const jaw = spl(`36,${116}! 80,134 130,140 180,134 224,116! 226,130! 182,150 130,156 78,150 34,130!`); key(c, jaw, goldGrad(c, 34, 110, 226, 156), 5, INK);
  const up = spl(`40,${114 - g * .3}! 84,${96 - g} 130,${90 - g} 176,${96 - g} 220,${114 - g * .3}! 216,${124 - g * .3}! 172,${108 - g} 130,${103 - g} 88,${108 - g} 44,${124 - g * .3}!`); key(c, up, goldGrad(c, 226, 80, 34, 120), 5, INK);
  for (const [x, y] of [[120, 92 - g], [141, 91 - g]]) { c.beginPath(); c.arc(x, y - 6, 11, 0, TAU); c.lineWidth = 8; c.strokeStyle = INK; c.stroke(); c.fillStyle = goldGrad(c, x - 10, y - 16, x + 10, y + 6); c.fill() }
  c.fillStyle = INK; for (let i = 0; i < 7; i++) { c.beginPath(); c.arc(60 + i * 23.5, 134 + 10 * sin((i + .4) / 7 * PI), 2.2, 0, TAU); c.fill() }
}
// ---------- sprites. four drawings of the hand: open, half, nearly, shut
const HS = L => L.land ? .86 : .56;
const pose = (L, i, s = HS(L)) => shelf(`buyer.h${i}.${s.toFixed(2)}`, 960, 860, px(s), c => drawHand(c, i / 3), -20, 0);
const arm = (L, s = HS(L)) => shelf('buyer.arm' + s.toFixed(2), 760, 580, px(s), c => drawArm(c), 500, -130);
const purse = (L, i, s = HS(L)) => shelf(`buyer.p${i}.${s.toFixed(2)}`, 280, 350, px(s), c => drawPurse(c, i), -10, -12);
export function whole(c, L, t, k, s, pu = .4, px0 = 716, ps = 1) { // hand, purse and sleeve in local units
  const sw = sin(t * 1.1) * .05; c.save(); c.translate(px0, 392); c.rotate(sw - .05); c.scale(ps, ps); c.translate(-130, 0); lay(c, purse(L, pu > .5 ? .8 : pu > .2 ? .4 : 0, s)); c.restore();
  lay(c, pose(L, Math.round(clamp(k) * 3), s)); lay(c, arm(L, s));
}
// ---------- poster
function ground(c, L) {
  const { W, H, land } = L, hz = land ? H * .845 : H * .665; c.fillStyle = INK; c.fillRect(-12, -12, W + 24, H + 24);
  // a red sun that is nothing of the kind: the inside of his sleeve
  const x = land ? W * .31 : W * .42, y = land ? H * .44 : H * .36, r = land ? 372 : 226;
  c.fillStyle = BONE; c.globalAlpha = 1; const k = land ? 1.6 : 1; c.lineWidth = 1.4 * k; c.strokeStyle = '#4a4138'; for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(x, y, r + (12 + i * i * 1.6 + i * 10) * k, 0, TAU); c.stroke() }
  c.fillStyle = RED; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.clip(); halftone(c, null, [x - r, y - r, x + r, y + r], land ? 11 : 7.5, .42, INK, (X, Y) => clamp((Y - y + r * .1) / (r * .95)) * .95); c.fillStyle = INK; const st = new Path2D(); for (let i = 0; i < 6; i++) { const Y = y + r * (.42 + i * .11); wedge(st, x - r * 1.1, Y, x, Y + 6, x + r * 1.1, Y - 3, (3 + i * 3.4) * k, .5) } c.fill(st); c.restore();
  // sand, and every stall on it but one has gone dark
  const sand = spl(`-20,${hz}! ${W * .3},${hz + 3} ${W * .7},${hz - 1} ${W + 20},${hz + 2}! ${W + 20},${H + 20}! -20,${H + 20}!`); c.fillStyle = BONE; c.fill(sand); const w = new Path2D(), rr = rng(5); for (let i = 0; i < 26; i++) { const q = rr(), X = rr() * W, l = (30 + q * 80) * k, Y = hz + 6 + q * (H - hz); wedge(w, X - l, Y, X, Y + 3, X + l, Y, (1 + q * 3) * k, .5) } c.fillStyle = DUSK; c.fill(w);
  const tx = land ? W * .275 : W * .425, ts = land ? .86 : .56; // your stall, and its long shadow
  c.fillStyle = INK; c.fill(spl(`${tx - 60 * ts},${hz + 4 * k}! ${tx + 60 * ts},${hz + 4 * k}! ${tx + 190 * ts},${hz + 74 * ts}! ${tx + 40 * ts},${hz + 74 * ts}!`));
  c.save(); c.translate(tx, hz + 6 * k); c.scale(ts, ts); smallStall(c, INK, BONE); c.restore();
}
function clouds(c, L) { const { W, H, land } = L; if (land) { cloud(c, W * .06, 70, 1.25, INK, BONE); cloud(c, W * .3, 26, 1.1, INK, BONE, 4, -1); cloud(c, W * .985, 330, 1.2, INK, BONE); cloud(c, W * .8, 60, 1.7, INK, BONE, 4, -1) } else { cloud(c, 40, 48, .62, INK, BONE); cloud(c, 210, 26, .8, INK, BONE, 4, -1); cloud(c, 366, 66, .8, INK, BONE); cloud(c, 20, 500, .5, INK, BONE, 4, -1); cloud(c, 388, 470, .42, INK, BONE) } }
export function poster(c, L, a) {
  const { W, H, land } = L, s = HS(L); lay(c, plate('buyer.g', L, x => ground(x, L)));
  const q = out3((a - .08) / .75), dip = a > .95 ? out3((a - .95) / .35) : 0, ox = land ? W * .275 - 338 * s : W * .425 - 338 * s, oy = land ? -74 : 14;
  c.save(); c.translate(ox + (1 - q) * 420 * s + 0, oy - (1 - q) * 620 * s + dip * (land ? 26 : 16)); c.scale(s, s); whole(c, L, a * 1.4, dip * .8, s, .4 + dip * .4, land ? 716 : 640, land ? 1 : .8); c.restore();
  lay(c, plate('buyer.c', L, x => clouds(x, L)));
  if (a > .3) { const j = slam(a - .3, .15, 1.5), h = land ? 300 : H * .185, y = land ? H * .845 - h : H * .755, cx = land ? W * .76 : W / 2; c.save(); c.translate(cx, y + h / 2); c.scale(j, j); c.translate(-cx, -y - h / 2);
    lay(c, plate('buyer.t', L, x => { if (land) { const X = W * .588; block(x, "THE", X + 6, y - 66, 104, 48, RED, { f: LAB }); block(x, 'BUYER', X, y, W - X - 44, h, BONE, { gold: 9 }) } else { block(x, 'THE', 16, y - 2, 62, 30, RED, { f: LAB }); block(x, 'BUYER', 14, y + 38, W - 32, h - 6, INK, { gold: 5 }) } })); c.restore() }
}

// ---------- on the stage: the sleeve. It has no need to hurry.
export function stage(c, L, t, b, m) {
  const S = slot(L), land = L.land, d = b.data || {}, warn = b.warn ? clamp(1 - b.warn.ms / 3000) : 0, w = m.ease('w', warn, 6), pin = clamp(max(w * 1.05, m.hit)), s = land ? .60 : .315, gone = d.done ? 1 : 0, up = m.ease('up', gone, 1.4);
  const px0 = land ? S.x0 + 40 : S.x0 + 34, rest = land ? S.top + 262 : S.top + 128, low = land ? S.yard + 150 : S.yard + 52, py = lerp(rest, low, w * w) - m.hit * 20 - up * 700 * s, k = Math.round(pin * 4) / 4;
  c.save(); if (!land) { c.beginPath(); c.rect(S.x0 - 34, S.top - 6, L.W, L.H); c.clip() } c.translate(px0 - 338 * s + (1 - m.in) * 500 * s, py - 806 * s - (1 - m.in) * 700 * s + (kit.calm ? 0 : sin(t * .8) * 3 * S.k)); c.scale(s, s); whole(c, L, t, k, s, m.hit > .1 ? 1 : .3, land ? 716 : 600, land ? .9 : .8);
  c.restore();
  // six lanterns on a string from its cuff: yours burn
  const own = d.lanterns || 0, n = 6, X0 = land ? S.x0 + 250 : S.x0 + 58, X1 = S.x1 - (land ? 60 : 16), Y = (land ? S.yard - 100 : S.yard - 66) - up * 30, yy = u => Y + sin(u * PI) * 16 * S.k; c.lineWidth = 4.4 * S.k; c.strokeStyle = BONE; c.beginPath(); for (let i = 0; i <= 12; i++) { const u = i / 12; c[i ? 'lineTo' : 'moveTo'](lerp(X0 - 10 * S.k, X1 + 40 * S.k, u), yy(u)) } c.stroke(); c.lineWidth = 1.8 * S.k; c.strokeStyle = INK; c.stroke();
  for (let i = 0; i < n; i++) { const u = (i + .4) / n, on = i < own, z = (land ? .62 : .72) * S.k * (on && i === own - 1 ? 1 + m.hit * .5 : 1); c.save(); c.translate(lerp(X0, X1, u), yy(u)); c.rotate(kit.calm ? 0 : sin(t * 1.9 + i * 1.3) * .09); c.scale(z, z); lay(c, shelf('buyer.l' + (on ? 1 : 0), 60, 64, px(z * 1.5), q => { key(q, spl('-5,-2! 5,-2! 14,10! 16,16! 13,19 16,35 11,48! 14,55! -14,55! -11,48! -16,35 -13,19 -16,16! -14,10!'), INK, 3, BONE); q.fillStyle = on ? GOLD[4] : '#4a4038'; q.fill(spl('-10,21! 10,21! 12,34 8,46! -8,46! -12,34')); if (on) { q.fillStyle = PALE; q.fill(spl('0,44! -5,38 0,24! 5,38')) } }, -30, -5)); c.restore() }
}
