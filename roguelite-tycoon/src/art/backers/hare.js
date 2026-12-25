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
  key(c, spl('178,92! 184,56 182,24 166,4! 128,-1 84,2 46,14 18,32 2,54! 26,58 60,62 96,58 128,46! 138,60 142,96!'), INK, 4);
  // the inside: pale, veined, with the crease where the ceiling is
  c.fillStyle = BONE; c.fill(spl('140,18! 104,13 66,22 30,45! 62,50 96,47 126,34! 142,40 152,58 156,82! 164,56 160,30 150,18'));
  c.fillStyle = INK; c.fill(cut('134,24 94,22 48,42 4 .4; 128,31 94,36 62,45 2.6 .5; 146,28 156,44 157,66 3 .4; 126,14 136,28 126,42 4 .5; 118,16 124,28 116,40 2.4 .5'));
}
function earNear(c) {
  key(c, spl('172,100! 172,56 182,24 200,4! 256,-2 318,2 368,16 400,36 416,60! 384,65 342,68! 334,56! 324,67! 288,62 246,48! 230,64 224,108! 215,98! 207,112! 199,96! 190,108! 183,94!'), INK, 4);
  c.fillStyle = BONE; c.fill(spl('228,20! 272,13 330,17 386,46! 344,55 292,51 246,35! 228,46 212,66 206,86! 200,60 208,34 218,22'));
  c.fillStyle = INK; c.fill(cut('236,25 300,22 366,42 4.6 .35; 252,33 304,40 350,48 3 .5; 260,20 314,22 344,28 2.2 .5; 220,30 207,48 206,72 3.4 .4; 246,14 234,30 248,44 4.4 .5; 258,14 248,30 260,42 2.4 .5'));
}
// ---------- head: long, hung out to dry
const SKULL = '222,96! 206,72 178,68 154,82 136,106 116,138 94,172 70,204 50,230 38,250! 34,264 40,276 50,281! 46,292 50,305 60,311! 78,312 100,304 120,288 134,268! 146,266 162,268 178,262 194,252 212,250! 222,262! 226,240 240,238! 234,212 236,180 234,136 230,112';
function headArt(c) {
  key(c, spl(SKULL), INK, 4.5);
  c.fillStyle = BONE;
  // pale muzzle, split lip
  c.fill(spl('60,238! 72,220 88,222 98,240 99,262 91,284 77,301 62,309! 52,303 50,292 54,282! 62,272 64,254'));
  c.fillStyle = INK; c.fill(cut('52,266 60,284 57,308 4.6 .3; 101,236 92,239 84,246 3.6 .3; 102,252 94,255 88,261 3.6 .3; 97,272 90,273 84,277 3.2 .3'));
  for (const [x, y] of [[70, 268], [78, 278], [68, 280], [84, 268], [72, 292]]) { c.beginPath(); c.arc(x, y, 1.6, 0, TAU); c.fill(); }
  key(c, spl('36,254! 44,240 56,236 66,242 64,254 54,264 42,268! 35,263'), INK, 2.4);
  c.fillStyle = BONE; c.fill(cut('46,246 54,241 61,244 3 .5; 42,260 48,256 50,250 2.6 .4'));
  // the socket: many nights
  c.fill(spl('114,172! 122,150 142,134 170,128 194,138 206,160! 200,178 180,190 154,193 132,186'));
  c.fillStyle = INK; c.fill(cut('126,184 154,204 202,178 5 .5; 118,172 126,180 138,184 4 .4; 206,162 200,176 188,184 4 .4'));
  c.fillStyle = BONE;
  c.fill(cut(`116,192 156,222 224,184 8 .5; 122,208 162,238 226,204 5 .5; 134,226 170,250 224,224 3.6 .5; 148,242 178,256 212,242 2.6 .5;
    192,82 146,108 74,214 6 .5; 172,98 132,138 88,202 2.4 .5; 82,304 112,292 132,264 4.4 .5;
    214,106 226,136 224,172 4 .4; 206,98 216,120 216,144 2.6 .5; 176,252 196,242 218,240 3 .5`));
}
// heavy upper lid, and a brow raised at one end like a price
function lidArt(c) {
  c.fillStyle = INK; c.fill(spl('106,172! 116,142 142,120 176,114 206,132 216,164! 200,152 176,144 152,147 128,158'));
  c.fillStyle = BONE; c.fill(cut('112,140 146,96 214,126 7 .6; 120,156 150,126 206,146 2.6 .5; 210,150 218,150 226,146 2.4 .5; 208,158 216,162 224,162 2.4 .5'));
}
const teethArt = c => { key(c, spl('56,304! 73,306! 75,342 67,349! 64,336! 57,340!'), PALE, 2.6, INK); key(c, spl('75,306! 92,302! 91,328! 86,324! 82,334! 76,330!'), PALE, 2.6, INK); };
const jawArt = c => { key(c, spl('206,224! 172,240 144,262 118,288 92,303! 84,313 90,324 108,328 134,320 160,302 184,282 214,250!'), INK, 4); c.fillStyle = BONE; c.fill(cut('102,319 136,312 178,280 4 .4; 112,306 142,292 172,264 2.2 .5')); };
const throatArt = c => { c.fillStyle = RED2; c.fill(spl('206,224! 160,240 120,280 84,300! 84,314! 120,312 170,284 214,244!')); c.fillStyle = RED; c.fill(spl('180,258! 156,268 132,290 108,304! 142,302 172,284 196,262!')); };
const whiskArt = c => { c.fillStyle = INK; c.fill(cut('78,270 34,276 2,306 2.2 .2; 72,280 34,296 8,332 2.2 .2; 80,262 34,240 -2,236 2 .2; 94,268 130,300 134,344 1.8 .2')); };

// ---------- the post of the gallows: neck, shirt, waistcoat, trousers
function neckArt(c) {
  key(c, spl('200,74! 236,60 276,66 306,90 326,130 336,162! 300,178 262,222! 254,204 242,194 226,190 204,190!'), INK, 4.5);
  c.fillStyle = BONE; c.fill(cut('236,72 290,78 318,136 6 .5; 238,86 282,92 306,144 4 .5; 236,102 272,106 294,156 3.4 .5; 234,120 262,124 284,168 3 .5; 236,138 258,144 272,178 2.8 .5; 238,156 252,162 260,186 2.4 .5'));
}
const TROU = '218,420! 240,440 300,446 360,440 398,420! 410,470 416,540 419,630! 230,630! 226,570 218,500!';
function trousers(c) {
  // cut for a bigger man, held up with string
  const p = spl(TROU);
  key(c, p, INK, 4.5); c.save(); c.clip(p); c.fillStyle = BONE;
  c.fill(cut('225,450 230,540 239,630 3 .4; 236,454 242,540 252,630 2.4 .4; 405,460 410,550 411,630 3 .4; 398,470 402,540 402,600 2 .4; 268,462 262,482 266,506 3 .4; 344,462 350,476 346,492 3 .4'));
  c.restore();
}
function stripes(c) {
  c.save(); c.clip(spl(TROU)); c.fillStyle = BONE;
  c.fill(cut('262,440 254,540 268,640 2.6 .4; 284,440 278,540 290,640 2.6 .4; 306,440 302,540 312,640 2.6 .4; 328,440 326,540 334,640 2.6 .4; 350,440 352,540 356,640 2.6 .4; 372,436 377,540 378,640 2.6 .4'));
  // braces he has not pulled up
  c.restore();
  for (const p of ['262,446! 250,486 250,520 262,536 274,516 280,484 282,448!']) { const q = spl(p, false); c.lineCap = 'butt'; c.lineWidth = 9; c.strokeStyle = INK; c.stroke(q); c.lineWidth = 5; c.strokeStyle = PALE; c.stroke(q); }
}
const SHIRT = '240,206! 228,250 226,300 240,350 238,392! 230,414 234,430! 252,424 268,432 276,446! 292,430 312,430 332,440! 342,428 350,420 356,424! 346,390 346,330 360,260 360,190 340,130! 300,130 262,160';
function torso(c) {
  key(c, spl(SHIRT), BONE, 3.4, INK);
  c.fillStyle = INK; c.fill(cut('242,352 270,366 300,360 4 .4; 244,372 276,384 316,376 4 .4; 348,350 322,372 296,374 4 .4; 350,378 326,392 300,392 3.4 .4; 262,392 266,412 272,432 4 .5; 296,390 294,410 296,424 3.4 .5; 326,392 328,410 332,430 4 .5; 244,396 244,408 246,418 3 .5'));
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
const collarArt = c => { key(c, spl('238,232! 252,246 266,252! 284,214 314,192 352,182! 354,164 340,158! 296,168 262,194'), INK, 3); key(c, spl('236,224! 246,190 276,158 322,138! 344,144! 352,160! 318,170 284,192 262,236! 254,222!'), PALE, 3, INK); c.fillStyle = INK; c.fill(cut('248,210 274,172 328,148 3 .5; 260,222 284,184 340,158 3 .5')); };
// near arm: above the elbow in front of him, below it out of sight
function upperArm(c) {
  key(c, spl('296,172! 316,150 344,156 362,186 384,240 408,300! 410,316 400,326 386,324! 366,300 338,262 312,222'), BONE, 3.4, INK);
  c.fillStyle = INK; c.fill(cut('308,184 340,236 392,314 4 .4; 330,166 352,204 372,246 4 .4; 400,300 384,296 370,284 4 .4; 404,312 388,310 376,300 3 .4; 322,176 330,196 344,216 3 .5'));
  key(c, spl('326,244! 340,240 358,228 370,216! 376,228! 364,242 348,252 334,258!'), RED, 2.6, INK); // sleeve garter
}
function foreArm(c) {
  key(c, spl('410,304! 412,326 398,362 380,396! 356,386! 364,350 380,312!'), BONE, 3.4, INK); c.fillStyle = INK; c.fill(cut('402,322 394,350 376,384 4 .4; 390,324 380,346 368,376 3 .4'));
  key(c, spl('354,380! 382,391! 377,404! 372,398! 366,402! 362,394! 349,392!'), PALE, 2.8, INK);
}
// the thing he is not holding
function moonArt(c) {
  const all = spl('34,-62! 2,-62 -30,-46 -50,-15 -50,17 -32,47 0,62 34,60! 14,50 0,32 -4,16! 9,9 7,3 -5,-9! -2,-30 12,-50');
  key(c, all, INK, 6.6); key(c, all, PALE, 3.4, INK);
  c.save(); c.clip(all); // folded small and carried a long time
  c.fillStyle = DUSK; c.fill(spl('-70,-62! -26,-70! 8,-34! -6,-20!')); c.fill(spl('-70,4! 0,2! 0,18! -70,40!')); c.fillStyle = DUSK2; c.fill(spl('-40,70! -2,30! 10,46! 0,80!'));
  halftone(c, null, [-54, -64, 36, 64], 5, .42, INK, (x, y) => clamp((-22 - x) / 26) * .45);
  c.fillStyle = INK; c.fill(cut('-34,-52 -14,-36 0,-22 2.4 .5; -10,-66 4,-48 10,-40 2 .5; -56,4 -24,4 0,3 2.4 .5; -56,30 -26,24 -2,18 2.4 .5; -22,58 -10,42 0,30 2.2 .5; 4,66 8,54 12,46 2 .5'));
  c.fill(cut('-27,-16 -18,-9 -8,-15 4.6 .5; -18,27 -11,23 -4,25 3.4 .5; -26,-23 -17,-27 -8,-23 2.4 .5')); // shut eye, shut mouth
  c.restore();
}
function moonHand(c) { // three fingers over the edge of the paper
  key(c, spl('-40,-22! -24,-24 -8,-20 6,-14! 13,-11 12,-4 4,-4! 10,-1 10,6 2,6! 6,10 4,16 -4,14! -16,12 -30,14 -42,12!'), INK, 2.8);
  c.fillStyle = BONE; c.fill(cut('2,-10 -10,-14 -24,-15 2.2 .4; 1,1 -10,-3 -24,-3 2.2 .4; -4,10 -14,6 -26,7 2 .4'));
}
// cravat, tied by someone who had seen it done
function cravat(c) {
  key(c, spl('-6,46! -8,80 -5,112 -10,140! -5,137 -2,148! 2,138 6,145! 7,136 12,139! 8,110 9,80 6,46!'), INK, 3);
  key(c, spl('-9,-8! 0,-12 9,-8! 14,-2 14,6 11,9! 15,15 15,22 11,25! 15,31 14,38 11,41! 13,47 11,54 6,57! -6,57! -12,54 -14,47 -11,43! -15,38 -15,31 -11,27! -15,22 -15,15 -11,11! -15,6 -14,-2'), INK, 3);
  c.fillStyle = BONE; c.fill(cut('-12,10 0,9 12,2 3.6 .5; -12,27 0,26 12,18 3.6 .5; -12,43 0,42 12,34 3.6 .5; -6,66 1,64 7,58 2.6 .5; -7,82 1,80 8,73 2.6 .5; -6,98 1,96 8,89 2.6 .5; -6,114 1,112 8,105 2.6 .5; -4,128 0,132 -2,142 1.8 .5'));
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
    earF: sprite(196, 112, s, earFar, -6, -8), earN: sprite(260, 132, s, earNear, 164, -8), head: sprite(224, 260, s, headArt, 26, 58), teeth: sprite(52, 60, s, teethArt, 48, 296), lid: sprite(134, 84, s, lidArt, 98, 96),
    jaw: sprite(150, 118, s, jawArt, 74, 216), throat: sprite(146, 100, s, throatArt, 76, 220), whisk: sprite(124, 136, s, whiskArt, -10, 228),
    neck: sprite(166, 206, s, neckArt, 190, 50), trou: sprite(220, 240, s, trousers, 208, 410), stripes: sprite(220, 240, s, stripes, 208, 410), torso: sprite(160, 330, s, torso, 214, 122), collar: sprite(140, 132, s, collarArt, 226, 130),
    upper: sprite(130, 190, s, upperArm, 288, 144), fore: sprite(80, 116, s, foreArm, 340, 296), moon: sprite(104, 138, s, moonArt, -58, -69), moonHand: sprite(66, 52, s, moonHand, -46, -30),
    cravat: sprite(40, 176, s, cravat, -20, -18), hand: sprite(180, 180, s, oddsHand, -112, -156), arm: sprite(188, 216, s, farArm, 80, 270),
    eye: sprite(64, 64, s, c => coin(c, 24, 0), -32, -32), eye2: sprite(64, 64, s, c => coin(c, 24, 1), -32, -32), coin: sprite(44, 44, s, c => coin(c, 16, 0), -22, -22), coin2: sprite(44, 44, s, c => coin(c, 16, 1), -22, -22),
    ticket: sprite(28, 40, s, ticketArt, -14, -8), ring: sprite(28, 34, s, ringArt, -14, -6),
  };
}
// a coin turning on its upright axis. a: angle
const turn = (c, a, h, t) => { const k = cos(a); c.save(); if (abs(k) < .16) { c.fillStyle = INK; c.fillRect(-4.5, -h - 2, 9, h * 2 + 4); c.fillStyle = GOLD[3]; c.fillRect(-2.5, -h, 5, h * 2); c.fillStyle = GOLD[5]; c.fillRect(-1, -h * .5, 2, h * .7); } else { c.scale(abs(k), 1); put(c, k > 0 ? h > 20 ? S.eye : S.coin : h > 20 ? S.eye2 : S.coin2); } c.restore(); };
const blinkAt = t => { const u = ((t * .23) % 1) * 12; return u < 1 ? u : 0 }; // he blinks by flipping the coin

function drawHead(c, t, { open = 0, spin = 0, lid = 0, droop = 0, whisk = 0, tuck = 1 }) {
  c.save(); c.translate(160, 80); c.rotate(-droop * .5); c.translate(-160, -80); put(c, S.earF); c.restore();
  if (open > .01) put(c, S.throat);
  c.save(); c.translate(212, 232); c.rotate(-open * .3); c.translate(-212, -232); put(c, S.jaw); c.restore();
  put(c, S.teeth); put(c, S.head);
  c.save(); c.translate(162, 161); turn(c, spin, 24, t); c.restore();
  c.save(); c.translate(160, 130); c.rotate(-lid * .16); c.translate(-160, -130 + lid * 12); put(c, S.lid); c.restore();
  c.save(); c.translate(80, 272); c.rotate(whisk); c.translate(-80, -272); put(c, S.whisk); c.restore();
  c.save(); c.translate(198, 92); c.rotate(droop); c.scale(tuck, 1); c.translate(-198, -92); put(c, S.earN); c.translate(398, 36); c.scale(1 / tuck, 1); c.rotate(-droop + sin(t * 1.9) * .16); put(c, S.ring); c.restore();
}
function draw(c, t = 0, { mood = 'idle', talk = 0, gust = 0, say = 0, layer } = {}) {
  if (layer === 'front') return; // nothing of him reaches past the glass
  if (!S) bake();
  t = floor(t * 12) / 12;
  const laugh = mood === 'laugh', glad = mood === 'pleased', sour = mood === 'sour', tk = talk === true ? .35 + .6 * abs(sin(t * 9.3) * sin(t * 4.7 + 1)) : +talk || 0, br = sin(t * 1.7), sh = laugh ? sin(t * 26) : 0;
  const open = max(tk * .85, laugh ? .75 + .25 * sin(t * 15) : 0, glad ? .22 : 0);
  c.save(); c.translate(-W, -H);
  put(c, S.trou); if (say < 1) { c.save(); if (say > 0) c.globalAlpha = 1 - clamp(say); put(c, S.stripes); c.restore(); }
  c.save(); c.translate(0, br * 1.2 + sh * 1.2);
  c.save(); c.translate(0, 30);
  // behind his back: how far the thing he is hiding shows. It goes away while his words are up
  const peek = clamp(say) * -104 + (sour ? -12 : glad || laugh ? 3 : sin(t * .7) * 3);
  // far arm and its bank
  c.save(); c.translate(0, sin(t * 1.1) * 2 - (glad ? 6 : 0)); put(c, S.arm); c.save(); c.translate(98, 456); c.rotate(-.04 + sin(t * 1.1) * .04 + (tk ? sin(t * 4.1) * .06 : 0)); put(c, S.hand);
  COINS.forEach(([x, y], i) => { const u = (t * (glad || laugh ? 1.1 : .42) + i * .16) % 1, f = u < .34 ? u / .34 : 0; let dy = 0;
    if ((glad || laugh) && i === 2) dy = -70 * sin(f * PI); c.save(); c.translate(x, y + dy); c.rotate(i * .5 - .7); turn(c, sour ? 0 : f * TAU, 16, t); c.restore(); });
  c.restore(); c.restore();
  c.save(); c.translate(370, 466 + peek); c.rotate(.1 + sin(t * .9) * .05 + gust * .1); put(c, S.moon); c.restore();
  c.save(); c.translate(363, 406); c.rotate(1.75); c.scale(1, -1); put(c, S.moonHand); c.restore();
  put(c, S.torso);
  c.lineCap = 'round'; const tx = 338 + sin(t * 1.6) * 3, ch = spl([[274, 268, 1], [290, 296, 0], [310, 300, 0], [328, 288, 1]], false), dr = spl([[334, 288, 1], [340, 300, 0], [tx, 316, 1]], false);
  for (const p of [ch, dr]) { c.lineWidth = 5; c.strokeStyle = INK; c.stroke(p); c.lineWidth = 2.6; c.strokeStyle = GOLD[3]; c.setLineDash([3.4, 1.6]); c.stroke(p); c.setLineDash([]); }
  c.save(); c.translate(tx, 318); c.rotate(sin(t * 1.6) * -.12 - gust * .3); put(c, S.ticket); c.restore();
  if (laugh) { const u = (t * .8) % 1; c.save(); c.translate(262 - u * 210, 338 - 150 * u + 420 * u * u); c.rotate(u * 9); c.scale(1, abs(cos(u * 14)) * .8 + .2); c.beginPath(); c.arc(0, 0, 8, 0, TAU); c.fillStyle = INK; c.fill(); c.beginPath(); c.arc(0, 0, 5.8, 0, TAU); c.fillStyle = GOLD[3]; c.fill(); c.restore(); }
  put(c, S.fore); put(c, S.upper); c.restore(); put(c, S.neck);
  c.save(); c.translate(247, 246); c.rotate(.04 + sin(t * 1.25) * .05 + gust * .22 + sh * .02); put(c, S.cravat); c.restore(); put(c, S.collar);
  // head hangs from the shoulders
  c.save(); c.translate(270, 130); c.rotate(br * .01 + (laugh ? .05 + sh * .012 : sour ? -.06 : glad ? .025 : 0) + (tk ? sin(t * 3.7) * .014 : 0)); c.translate(-270, -130 + (sour ? 4 : 0));
  drawHead(c, t, { open, spin: laugh ? t * 9 : blinkAt(t) * PI * 2, lid: sour ? 1 : laugh ? -.5 : glad ? -.25 : 0, droop: sour ? .1 : sin(t * .8) * .012, whisk: sin(t * 2.3) * .05 + (tk ? sin(t * 17) * .06 : 0) + gust * .2 });
  c.restore(); c.restore(); c.restore();
}
const still = m => ({ open: m === 'laugh' ? .8 : m === 'pleased' ? .22 : 0, lid: m === 'sour' ? 1 : 0, droop: m === 'sour' ? .1 : 0 });
// 100 x 100 medallion and 200 x 200 portrait, origin top left
function drawSmall(c, m = 'idle') { if (!S) bake(); c.save(); c.scale(.283, .283); c.translate(0, 4); drawHead(c, 0, { ...still(m), tuck: .69 }); c.restore(); }
function bust(c, m = 'idle') { if (!S) bake(); c.save(); c.beginPath(); c.rect(0, 0, 200, 200); c.clip(); c.scale(.475, .475); c.translate(2, 8); c.save(); c.translate(0, 30); put(c, S.torso); put(c, S.upper); c.restore(); put(c, S.neck); c.save(); c.translate(247, 246); put(c, S.cravat); c.restore(); put(c, S.collar); drawHead(c, 0, still(m)); c.restore(); }
// `speech` is the black of his borrowed trousers; draw() with say: 1 takes the pinstripe out of it
export default { id: 'hare', w: W, h: H, right: 0, bake, draw, bust, drawSmall,
  speech: { x: -168, y: -166, w: 150, h: 156, col: PALE, by: GOLD[4] } };
