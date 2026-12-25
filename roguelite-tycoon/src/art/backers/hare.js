// THE HARE, the Moon's runaway husband. Authored in a 420 x 620 box, top left (0,0); draw() puts the bottom right corner on the origin.
// He is built like a gallows: ears for a beam, a long head hanging off the end of it, a cravat for the rope.
// His eye is a coin, paid in advance. The waistcoat was somebody smaller's, the trousers somebody larger's.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, max, min, floor, clamp, lerp, ease, spl, cut, key, halftone, sprite, put, goldGrad } from '../ink.js';

const W = 420, H = 620;
let S = null;

// ---------- money
function coin(c, r, tails) {
  c.beginPath(); c.arc(0, 0, r + r * .16, 0, TAU); c.fillStyle = INK; c.fill();
  c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = goldGrad(c, -r, -r, r, r); c.fill();
  c.lineWidth = r * .09; c.strokeStyle = GOLD[1]; c.beginPath(); c.arc(0, 0, r * .78, 0, TAU); c.stroke();
  c.save(); c.scale(r / 24, r / 24); c.fillStyle = INK;
  if (tails) c.fill(spl('-3,14! -9,8 -10,0 -4,-4! -8,-10 -8,-16! -2,-12 0,-6! 3,-12 9,-15! 8,-9 4,-3! 10,2 10,9 5,14!')); // a running hare, seen from behind
  else { c.fill(spl('5,-16! -7,-13 -14,-2 -10,10 2,16 12,12! 2,10 -3,3 -3,-4! 0,-6 -3,-8! 0,-13')); c.fillStyle = GOLD[4]; c.fill(cut('-9,-3 -7,-5 -4,-4 2 .5')); } // her profile
  c.restore();
}
// ---------- ears, folded flat against the top of the world
function earFar(c) {
  key(c, spl('180,82! 178,44 171,16 160,3! 112,-1 62,3 22,17 4,46! 24,40 32,40 38,46! 44,38 54,36! 86,34 126,38! 136,56 140,92!'), INK, 4);
  c.fillStyle = BONE; c.fill(cut('144,18 90,10 24,32 7 .35; 138,28 96,24 58,30 3 .4; 154,14 162,44 162,80 5 .4; 146,34 151,56 150,82 2.6 .5'));
}
function earNear(c) {
  key(c, spl('176,92! 178,48 188,20 204,3! 276,-1 346,3 392,18 414,54! 388,44 340,38 282,38 238,42! 226,62 220,102!'), INK, 4);
  // the inside, bone, carved with veins
  c.fillStyle = BONE; c.fill(spl('246,14! 300,9 352,14 397,39! 356,31 306,28 246,33! 254,24'));
  c.fillStyle = INK; c.fill(cut('252,22 310,16 370,25 3 .4; 266,29 316,24 354,26 2 .5; 274,14 326,12 358,18 2 .5'));
  c.fillStyle = BONE; c.fill(cut('205,14 192,42 191,82 6 .35; 214,30 205,56 204,90 3 .4; 211,8 227,20 238,38 3 .5'));
}
// ---------- head: long, hung out to dry
const SKULL = '222,96! 206,72 178,68 154,82 136,106 116,138 94,172 70,204 50,230 38,250! 34,264 40,276 50,281! 46,292 50,305 60,311! 78,312 100,304 120,288 134,268! 146,264 160,264 172,256! 180,272 190,286 206,296! 202,276 208,268 222,282! 218,256 226,244 240,254! 233,218 236,180 234,136 230,112';
function headArt(c) {
  key(c, spl(SKULL), INK, 4.5);
  c.fillStyle = BONE;
  // pale muzzle, split lip
  c.fill(spl('60,238! 72,220 88,222 98,240 99,262 91,284 77,301 62,309! 52,303 50,292 54,282! 62,272 64,254'));
  c.fillStyle = INK; c.fill(cut('52,266 60,284 57,308 4.6 .3; 100,234 86,240 74,250 5 .3; 102,248 90,254 80,262 5 .3; 100,266 90,270 82,274 5 .3; 94,284 84,284 76,286 4 .3; 66,230 74,234 80,230 3 .5'));
  for (const [x, y] of [[70, 268], [78, 278], [68, 280], [84, 268], [72, 292]]) { c.beginPath(); c.arc(x, y, 1.6, 0, TAU); c.fill(); }
  key(c, spl('36,254! 44,240 56,236 66,242 64,254 54,264 42,268! 35,263'), INK, 2.4);
  c.fillStyle = BONE; c.fill(cut('46,246 54,241 61,244 3 .5; 42,260 48,256 50,250 2.6 .4'));
  // the socket: many nights
  c.fill(spl('114,172! 122,150 142,134 170,128 194,138 206,160! 200,178 180,190 154,193 132,186'));
  c.fillStyle = INK; c.fill(cut('126,184 154,204 202,178 5 .5; 118,172 126,180 138,184 4 .4; 206,162 200,176 188,184 4 .4'));
  c.fillStyle = BONE;
  c.fill(cut(`116,192 156,222 224,184 8 .5; 122,208 162,238 226,204 5 .5; 134,226 170,250 224,224 3.6 .5; 148,242 178,256 212,242 2.6 .5;
    192,82 146,108 74,214 6 .5; 172,98 132,138 88,202 2.4 .5; 82,304 112,292 132,264 4.4 .5;
    214,106 226,136 224,172 4 .4; 206,98 216,120 216,144 2.6 .5; 180,264 186,276 196,288 3 .4; 202,258 208,266 214,274 2.8 .4; 224,230 226,238 232,248 2.8 .4`));
}
// heavy upper lid, and a brow raised at one end like a price
function lidArt(c) {
  c.fillStyle = INK; c.fill(spl('106,172! 116,142 142,120 176,114 206,132 216,164! 200,152 176,144 152,147 128,158'));
  c.fillStyle = BONE; c.fill(cut('112,140 146,96 214,126 7 .6; 120,156 150,126 206,146 2.6 .5; 210,150 218,150 226,146 2.4 .5; 208,158 216,162 224,162 2.4 .5'));
}
const teethArt = c => { key(c, spl('60,308! 72,310! 73,336 66,341! 64,332! 58,335!'), PALE, 2.6, INK); key(c, spl('74,310! 87,307! 86,326! 82,323! 78,330! 74,326!'), PALE, 2.6, INK); };
const jawArt = c => { key(c, spl('206,224! 172,240 144,262 118,288 92,303! 84,313 90,324 108,328 134,320 160,302 184,282 214,250!'), INK, 4); c.fillStyle = BONE; c.fill(cut('102,319 136,312 178,280 4 .4; 112,306 142,292 172,264 2.2 .5')); };
const throatArt = c => { c.fillStyle = RED2; c.fill(spl('206,224! 160,240 120,280 84,300! 84,314! 120,312 170,284 214,244!')); c.fillStyle = RED; c.fill(spl('180,258! 156,268 132,290 108,304! 142,302 172,284 196,262!')); };
const whiskArt = c => { c.fillStyle = INK; c.fill(cut('78,270 34,276 2,306 2.2 .2; 74,278 40,298 14,338 2.2 .2; 80,262 34,240 -2,236 2 .2; 78,288 50,318 34,360 2 .2; 88,276 104,310 96,352 1.8 .2')); };

// ---------- the post of the gallows: neck, shirt, waistcoat, trousers
function neckArt(c) {
  key(c, spl('200,74! 236,60 276,66 306,90 326,130 344,186! 300,236 262,244! 268,206 264,176 250,158 228,152 204,166!'), INK, 4.5);
  c.fillStyle = BONE; c.fill(cut('236,72 290,78 318,136 6 .5; 238,86 282,92 306,144 4 .5; 236,102 272,106 294,156 3.4 .5; 234,120 262,122 282,166 3 .5; 240,136 262,144 272,172 2.6 .5'));
}
function trousers(c) {
  // cut for a bigger man, held up with string
  const p = spl('218,420! 240,440 300,446 360,440 398,420! 410,470 416,540 419,630! 230,630! 226,570 218,500!');
  key(c, p, INK, 4.5); c.save(); c.clip(p); c.fillStyle = BONE;
  c.fill(cut('225,450 230,540 239,630 3 .4; 236,454 242,540 252,630 2.4 .4; 405,460 410,550 411,630 3 .4; 398,470 402,540 402,600 2 .4; 268,462 262,482 266,506 3 .4; 344,462 350,476 346,492 3 .4'));
  c.restore();
}
const SHIRT = '240,206! 228,250 226,300 240,350 238,392! 230,414 234,430! 252,424 268,432 276,446! 298,430 322,430 344,440! 352,426 360,420 368,424! 356,390 354,330 362,260 360,190 340,130! 300,130 262,160';
function torso(c) {
  key(c, spl(SHIRT), BONE, 3.4, INK);
  c.fillStyle = INK; c.fill(cut('242,352 270,366 300,360 4 .4; 244,372 276,384 316,376 4 .4; 348,350 322,372 296,374 4 .4; 350,378 326,392 300,392 3.4 .4; 262,392 266,412 272,432 4 .5; 300,390 298,410 300,424 3.4 .5; 338,392 340,410 344,430 4 .5; 244,396 244,408 246,418 3 .5'));
  // waistcoat: near panel, far panel, and the shirt escaping between
  const far = spl('240,196! 230,240 233,290 246,338! 260,332! 262,308 268,300! 256,286 256,276 264,266! 254,250 254,238 262,226! 254,210 256,196!');
  key(c, far, RED, 3, INK);
  const near = spl('296,150! 276,176 264,204 270,226! 284,240 284,252 272,266! 286,280 286,290 276,300! 288,314 288,328 282,340! 296,362! 316,346 336,342 356,346! 353,310 360,254 360,200 346,150! 322,140');
  key(c, near, RED, 3, INK); c.save(); c.clip(near);
  halftone(c, null, [260, 140, 366, 366], 6.5, .42, INK, (x, y) => max(clamp((x - 322) / 40) * .75, clamp((y - 318) / 40) * .5));
  c.fillStyle = INK; // every thread of it complaining
  c.fill(cut('274,228 306,222 346,204 5 .3; 274,232 310,240 356,236 5 .3; 274,268 308,262 356,256 5 .3; 276,272 312,282 356,284 5 .3; 278,300 312,302 356,304 5 .3; 280,304 310,318 350,330 4 .3; 284,340 306,336 330,338 4 .3; 300,164 290,190 280,212 4 .5'));
  c.restore();
  // lapel
  key(c, spl('298,146! 282,168 266,196 262,216! 280,206 300,184! 298,172 312,166! 320,142!'), INK, 2.6);
  // pocket, chain, and on the end of the chain a pawn ticket
  c.fillStyle = INK; c.fill(spl('302,288! 344,282! 345,291! 303,297!'));
  // buttons under oath; the third one has gone
  const G = (x, y) => { c.beginPath(); c.arc(x, y, 6.4, 0, TAU); c.fillStyle = INK; c.fill(); c.beginPath(); c.arc(x, y, 4.8, 0, TAU); c.fillStyle = GOLD[3]; c.fill(); c.beginPath(); c.arc(x - 1.4, y - 1.6, 1.6, 0, TAU); c.fillStyle = GOLD[5]; c.fill(); };
  G(267, 227); G(269, 301); G(268, 267); c.lineWidth = 1.8; c.strokeStyle = INK; c.stroke(spl('272,338! 266,346 270,352 262,358!', false));
}
const collarArt = c => { key(c, spl('240,226! 254,190 288,158 330,142! 350,152! 356,172! 322,184 290,206 272,250! 258,240!'), PALE, 3, INK); c.fillStyle = INK; c.fill(cut('254,216 280,178 336,152 3 .5; 266,232 286,198 346,166 3 .5; 246,222 256,224 264,236 2.4 .5')); };
// near arm: above the elbow in front of him, below it out of sight
function upperArm(c) {
  key(c, spl('296,172! 316,150 344,156 362,186 384,240 408,300! 410,316 400,326 386,324! 366,300 338,262 312,222'), BONE, 3.4, INK);
  c.fillStyle = INK; c.fill(cut('308,184 340,236 392,314 4 .4; 330,166 352,204 372,246 4 .4; 400,300 384,296 370,284 4 .4; 404,312 388,310 376,300 3 .4; 322,176 330,196 344,216 3 .5'));
  key(c, spl('326,244! 340,240 358,228 370,216! 376,228! 364,242 348,252 334,258!'), RED, 2.6, INK); // sleeve garter
}
function foreArm(c) {
  key(c, spl('408,306! 412,322 396,350 372,380! 352,366! 364,340 378,316!'), BONE, 3.4, INK); c.fillStyle = INK; c.fill(cut('398,318 390,340 370,364 4 .4; 386,318 378,338 364,356 3 .4'));
}
// the thing he is not holding
function moonArt(c) {
  const m = spl('-14,-52! 14,-50 38,-28 44,2 32,32 6,50 -22,48! -2,36 8,20 9,6! 3,4 1,-1 6,-6! 7,-22 0,-40');
  key(c, m, PALE, 3.4, INK); c.save(); c.clip(m);
  c.fillStyle = DUSK; c.fill(spl('10,-60! 50,-50! 7,-16! 4,-30!')); c.fill(spl('8,2! 60,0! 60,22! 9,12!')); c.fill(spl('2,30! 40,60! -4,60! -14,46!'));
  halftone(c, null, [-24, -54, 48, 54], 5, .42, INK, (x, y) => clamp((x - 26 + abs(y) * .2) / 22) * .5);
  c.fillStyle = INK; c.fill(cut('-6,-42 22,-24 46,-16 2.4 .5; 4,-18 30,-6 50,-2 2 .5; 8,8 30,16 48,24 2.4 .5; 4,24 20,40 28,56 2 .5; 16,-16 22,-20 29,-17 4 .5; 11,16 17,19 23,17 3 .5')); // shut eye, shut mouth
  c.restore();
}
function moonHand(c) { // three fingers over the edge of the paper
  key(c, spl('-40,-22! -24,-24 -8,-20 6,-14! 13,-11 12,-4 4,-4! 10,-1 10,6 2,6! 6,10 4,16 -4,14! -16,12 -30,14 -42,12!'), INK, 2.8);
  c.fillStyle = BONE; c.fill(cut('2,-10 -10,-14 -24,-15 2.2 .4; 1,1 -10,-3 -24,-3 2.2 .4; -4,10 -14,6 -26,7 2 .4'));
}
// cravat, tied by someone who had seen it done
function cravat(c) {
  key(c, spl('-7,46! -10,80 -8,112 -12,142! -6,138 -4,148! 0,139 3,146! 6,138 11,143! 9,110 7,80 7,46!'), INK, 3);
  key(c, spl('-10,-6! 0,-10 10,-6! 13,8 13,34 9,52! 0,55 -9,52! -13,34 -13,8'), INK, 3);
  c.fillStyle = BONE; c.fill(cut('-11,4 0,8 11,2 3.4 .5; -12,15 0,19 12,13 3.4 .5; -12,26 0,30 12,24 3.4 .5; -11,37 0,41 11,35 3.4 .5; -3,58 -4,90 -3,130 2.4 .4; 4,58 4,86 4,116 1.8 .5'));
}
// ---------- the hand that is showing you the odds. wrist (0,0)
const finger = (x0, y0, x1, y1, x2, y2, w) => { // base, middle knuckle, tip
  const n = (ax, ay, bx, by) => { const m = Math.hypot(bx - ax, by - ay) || 1; return [-(by - ay) / m, (bx - ax) / m] }, [ax, ay] = n(x0, y0, x1, y1), [bx, by] = n(x1, y1, x2, y2), h = w / 2, kx = (ax + bx) / 2, ky = (ay + by) / 2, m1x = (x0 + x1) / 2, m1y = (y0 + y1) / 2, m2x = (x1 + x2) / 2, m2y = (y1 + y2) / 2;
  return spl([[x0 + ax * h, y0 + ay * h, 1], [m1x + ax * h * .74, m1y + ay * h * .74, 0], [x1 + kx * h * 1.02, y1 + ky * h * 1.02, 0], [m2x + bx * h * .66, m2y + by * h * .66, 0], [x2 + bx * h * .5, y2 + by * h * .5, 0], [x2 + (x2 - x1) * .1, y2 + (y2 - y1) * .1, 0], [x2 - bx * h * .5, y2 - by * h * .5, 0], [m2x - bx * h * .66, m2y - by * h * .66, 0], [x1 - kx * h * 1.02, y1 - ky * h * 1.02, 0], [m1x - ax * h * .74, m1y - ay * h * .74, 0], [x0 - ax * h, y0 - ay * h, 1]]);
};
const FINGERS = [[-24, -20, -60, -34, -88, -62, 15], [-22, -32, -52, -68, -66, -106, 16], [-10, -40, -24, -88, -24, -132, 17], [4, -38, 16, -84, 14, -124, 16], [10, -14, 40, -40, 50, -76, 17]];
const COINS = [[-81, -86], [-47, -124], [-5, -134], [34, -102]];
function oddsHand(c) {
  const ps = FINGERS.map(f => finger(...f)); ps.push(spl('-10,8! -26,-6 -34,-22 -24,-40 -4,-48 12,-42 20,-22 16,-4 12,8!'));
  for (const p of ps) key(c, p, INK, 3.4); c.fillStyle = INK; for (const p of ps) c.fill(p); c.fillStyle = BONE;
  c.fill(cut('-84,-58 -72,-44 -56,-36 2.6 .4; -64,-100 -58,-82 -50,-68 2.6 .4; -24,-126 -26,-108 -24,-90 2.6 .4; 13,-118 16,-102 15,-86 2.6 .4; 48,-70 46,-54 38,-40 2.6 .4; -46,-62 -36,-46 -24,-34 2.6 .5; -21,-82 -16,-62 -10,-46 2.6 .5; 15,-78 10,-60 4,-46 2.6 .5; 34,-36 24,-26 14,-18 2.6 .5; -18,-26 -6,-20 8,-26 2.4 .5; -14,-14 -2,-10 10,-14 2 .5'));
  // nails, bone, too long
  for (const [, , x1, y1, x2, y2] of FINGERS) { const m = Math.hypot(x2 - x1, y2 - y1), u = (x2 - x1) / m, v = (y2 - y1) / m; key(c, spl(`${x2 - v * 3.4},${y2 + u * 3.4}! ${x2 + u * 6 - v * 2.4},${y2 + v * 6 + u * 2.4} ${x2 + u * 12},${y2 + v * 12}! ${x2 + u * 6 + v * 2.4},${y2 + v * 6 - u * 2.4} ${x2 + v * 3.4},${y2 - u * 3.4}!`), PALE, 1.6, INK); }
}
function farArm(c) {
  key(c, spl('236,276! 214,330 196,392 194,420! 170,430 136,430 112,430! 104,446 104,458 110,472! 150,480 196,482 220,474! 234,452 246,400 262,330!'), BONE, 3.4, INK);
  c.fillStyle = INK; c.fill(cut('246,310 224,380 212,452 5 .4; 232,310 212,372 204,430 3 .4; 206,430 176,444 132,444 4 .4; 212,462 180,466 134,462 4 .4; 202,424 214,440 212,470 4 .5'));
  key(c, spl('206,352! 218,360 236,364 250,362! 247,376! 232,378 214,374 202,366!'), RED, 2.6, INK);
  // cuff, frayed, one link
  key(c, spl('116,422! 92,426! 97,434! 88,440! 95,448! 87,456! 94,463! 90,474! 114,478!'), PALE, 3, INK); c.beginPath(); c.arc(104, 468, 4.6, 0, TAU); c.fillStyle = INK; c.fill(); c.beginPath(); c.arc(104, 468, 3, 0, TAU); c.fillStyle = GOLD[4]; c.fill();
}
function ticketArt(c) { key(c, spl('-9,0! 0,-5! 9,0! 10,25! 4,23! 0,26! -5,23! -10,25!'), PALE, 2, INK); c.fillStyle = INK; c.fill(cut('-6,9 0,8 6,9 2 .5; -6,14 0,13 6,14 2 .5; -6,19 -2,18 2,19 2 .5')); c.fillStyle = RED; c.beginPath(); c.arc(0, 2, 2, 0, TAU); c.fill(); }
const ringArt = c => { c.lineWidth = 7.4; c.strokeStyle = INK; c.beginPath(); c.ellipse(0, 10, 8, 10, 0, 0, TAU); c.stroke(); c.lineWidth = 4; c.strokeStyle = GOLD[3]; c.stroke(); c.lineWidth = 1.4; c.strokeStyle = GOLD[5]; c.beginPath(); c.ellipse(0, 10, 8, 10, 0, 2.6, 4.4); c.stroke(); };

function bake(s = 2) {
  S = { s,
    earF: sprite(196, 112, s, earFar, -6, -8), earN: sprite(256, 122, s, earNear, 168, -8), head: sprite(224, 260, s, headArt, 26, 58), teeth: sprite(48, 48, s, teethArt, 50, 300), lid: sprite(134, 84, s, lidArt, 98, 96),
    jaw: sprite(150, 118, s, jawArt, 74, 216), throat: sprite(146, 100, s, throatArt, 76, 220), whisk: sprite(124, 136, s, whiskArt, -10, 228),
    neck: sprite(166, 206, s, neckArt, 190, 50), trou: sprite(220, 240, s, trousers, 208, 410), torso: sprite(160, 330, s, torso, 214, 122), collar: sprite(136, 126, s, collarArt, 230, 134),
    upper: sprite(130, 190, s, upperArm, 288, 144), fore: sprite(76, 90, s, foreArm, 344, 298), moon: sprite(90, 120, s, moonArt, -34, -60), moonHand: sprite(66, 52, s, moonHand, -46, -30),
    cravat: sprite(40, 176, s, cravat, -20, -18), hand: sprite(180, 180, s, oddsHand, -112, -156), arm: sprite(188, 216, s, farArm, 80, 270),
    eye: sprite(64, 64, s, c => coin(c, 24, 0), -32, -32), eye2: sprite(64, 64, s, c => coin(c, 24, 1), -32, -32), coin: sprite(44, 44, s, c => coin(c, 16, 0), -22, -22), coin2: sprite(44, 44, s, c => coin(c, 16, 1), -22, -22),
    ticket: sprite(28, 40, s, ticketArt, -14, -8), ring: sprite(28, 34, s, ringArt, -14, -6),
  };
}
// a coin turning on its upright axis. a: angle
const turn = (c, a, h, t) => { const k = cos(a); c.save(); if (abs(k) < .16) { c.fillStyle = INK; c.fillRect(-4.5, -h - 2, 9, h * 2 + 4); c.fillStyle = GOLD[3]; c.fillRect(-2.5, -h, 5, h * 2); c.fillStyle = GOLD[5]; c.fillRect(-1, -h * .5, 2, h * .7); } else { c.scale(abs(k), 1); put(c, k > 0 ? h > 20 ? S.eye : S.coin : h > 20 ? S.eye2 : S.coin2); } c.restore(); };
const blinkAt = t => { const u = ((t * .23) % 1) * 12; return u < 1 ? u : 0 }; // he blinks by flipping the coin

function drawHead(c, t, { open = 0, spin = 0, lid = 0, droop = 0, whisk = 0 }) {
  c.save(); c.translate(160, 80); c.rotate(-droop * .5); c.translate(-160, -80); put(c, S.earF); c.restore();
  if (open > .01) put(c, S.throat);
  c.save(); c.translate(212, 232); c.rotate(-open * .2); c.translate(-212, -232); put(c, S.jaw); c.restore();
  put(c, S.teeth); put(c, S.head);
  c.save(); c.translate(162, 161); turn(c, spin, 24, t); c.restore();
  c.save(); c.translate(160, 130); c.rotate(-lid * .16); c.translate(-160, -130 + lid * 12); put(c, S.lid); c.restore();
  c.save(); c.translate(80, 272); c.rotate(whisk); c.translate(-80, -272); put(c, S.whisk); c.restore();
  c.save(); c.translate(198, 92); c.rotate(droop); c.translate(-198, -92); put(c, S.earN); c.translate(398, 36); c.rotate(-droop + sin(t * 1.9) * .16); put(c, S.ring); c.restore();
}
function draw(c, t = 0, { mood = 'idle', talk = 0, gust = 0 } = {}) {
  if (!S) bake();
  t = floor(t * 12) / 12;
  const laugh = mood === 'laugh', glad = mood === 'pleased', sour = mood === 'sour', tk = talk === true ? 1 : +talk || 0, br = sin(t * 1.7), sh = laugh ? sin(t * 26) : 0;
  const open = max(tk * (.25 + .55 * abs(sin(t * 8.7) * sin(t * 4.3 + 1))), laugh ? .75 + .25 * sin(t * 15) : 0);
  c.save(); c.translate(-W, -H);
  put(c, S.trou);
  c.save(); c.translate(0, br * 1.2 + sh * 1.2);
  c.save(); c.translate(0, 30);
  // behind his back
  const peek = sour ? -10 : glad || laugh ? 3 : sin(t * .7) * 4 - 1;
  c.save(); c.translate(370 + peek, 392); c.rotate(.12 + sin(t * .9) * .04 + gust * .1); put(c, S.moon); c.restore(); put(c, S.fore); c.save(); c.translate(372 + peek * .6, 386); c.rotate(-.35); put(c, S.moonHand); c.restore();
  // far arm and its bank
  c.save(); c.translate(0, sin(t * 1.1) * 2 - (glad ? 6 : 0)); put(c, S.arm); c.save(); c.translate(98, 450); c.rotate(-.06 + sin(t * 1.1) * .04 + (tk ? sin(t * 4.1) * .06 : 0)); put(c, S.hand);
  COINS.forEach(([x, y], i) => { const u = (t * (glad || laugh ? 1.1 : .42) + i * .16) % 1, f = u < .34 ? u / .34 : 0; let dy = 0;
    if ((glad || laugh) && i === 2) dy = -70 * sin(f * PI); c.save(); c.translate(x, y + dy); c.rotate(i * .5 - .7); turn(c, sour ? 0 : f * TAU, 16, t); c.restore(); });
  c.restore(); c.restore();
  put(c, S.torso);
  c.lineCap = 'round'; const tx = 338 + sin(t * 1.6) * 3, ch = spl([[274, 268, 1], [290, 296, 0], [310, 300, 0], [328, 288, 1]], false), dr = spl([[334, 288, 1], [340, 300, 0], [tx, 316, 1]], false);
  for (const p of [ch, dr]) { c.lineWidth = 5; c.strokeStyle = INK; c.stroke(p); c.lineWidth = 2.6; c.strokeStyle = GOLD[3]; c.setLineDash([3.4, 1.6]); c.stroke(p); c.setLineDash([]); }
  c.save(); c.translate(tx, 318); c.rotate(sin(t * 1.6) * -.12 - gust * .3); put(c, S.ticket); c.restore();
  put(c, S.upper); c.restore(); put(c, S.neck);
  c.save(); c.translate(228, 166); c.rotate(.03 + sin(t * 1.25) * .05 + gust * .22 + sh * .02); put(c, S.cravat); c.restore(); put(c, S.collar);
  // head hangs from the shoulders
  c.save(); c.translate(270, 130); c.rotate(br * .01 + (laugh ? .05 + sh * .012 : sour ? -.06 : glad ? .025 : 0) + (tk ? sin(t * 3.7) * .014 : 0)); c.translate(-270, -130 + (sour ? 4 : 0));
  drawHead(c, t, { open, spin: laugh ? t * 9 : blinkAt(t) * PI * 2, lid: sour ? 1 : laugh ? -.5 : glad ? -.25 : 0, droop: sour ? .1 : sin(t * .8) * .012, whisk: sin(t * 2.3) * .05 + (tk ? sin(t * 17) * .06 : 0) + gust * .2 });
  c.restore(); c.restore(); c.restore();
}
const still = m => ({ open: m === 'laugh' ? .8 : 0, lid: m === 'sour' ? 1 : 0, droop: m === 'sour' ? .1 : 0 });
// 100 x 100 medallion and 200 x 200 portrait, origin top left
function drawSmall(c, m = 'idle') { if (!S) bake(); c.save(); c.scale(.29, .29); c.translate(0, 2); c.save(); c.beginPath(); c.rect(0, -10, 345, 360); c.clip(); drawHead(c, 0, still(m)); c.restore(); c.restore(); }
function bust(c, m = 'idle') { if (!S) bake(); c.save(); c.beginPath(); c.rect(0, 0, 200, 200); c.clip(); c.scale(.475, .475); c.translate(2, 8); c.save(); c.translate(0, 30); put(c, S.torso); put(c, S.upper); c.restore(); put(c, S.neck); c.save(); c.translate(228, 166); put(c, S.cravat); c.restore(); put(c, S.collar); drawHead(c, 0, still(m)); c.restore(); }
// `speech` is the quiet black of his borrowed trousers
export default { id: 'hare', w: W, h: H, right: 0, bake, draw, bust, drawSmall,
  speech: { x: -168, y: -166, w: 150, h: 156, col: PALE, by: GOLD[4] } };
