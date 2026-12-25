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
  key(c, spl('204,84! 203,46 197,16 186,3! 132,-1 72,3 28,17 8,48! 30,42 40,40 46,46! 52,38 62,36! 98,34 150,38! 160,56 163,92!'), INK, 4);
  c.fillStyle = BONE; c.fill(cut('166,18 100,10 28,34 7 .35; 160,28 110,24 66,30 3 .4; 178,16 186,44 184,78 5 .4; 170,36 174,56 172,80 2.6 .5'));
}
function earNear(c) {
  key(c, spl('208,92! 206,54 214,22 230,3! 290,-1 350,3 394,18 415,54! 390,44 346,38 300,38 262,42! 250,62 246,102!'), INK, 4);
  // the inside, bone, carved with veins
  c.fillStyle = BONE; c.fill(spl('268,14! 310,9 356,14 398,38! 360,31 316,28 268,33! 276,24'));
  c.fillStyle = INK; c.fill(cut('274,22 320,16 372,25 3 .4; 288,29 326,24 356,26 2 .5; 292,14 330,12 360,18 2 .5'));
  c.fillStyle = BONE; c.fill(cut('232,14 220,42 222,82 6 .35; 240,30 232,56 234,88 3 .4; 236,8 252,20 262,38 3 .5'));
}
// ---------- head
const SKULL = '240,104! 222,82 190,76 160,92 136,124 110,162 84,196 62,220 45,236! 40,250 45,262 55,266! 52,276 56,287 66,292! 86,293 114,287 140,272 158,250! 172,268 180,286 196,302! 194,282 200,276 214,292! 212,268 220,256 234,268! 230,240 238,222 252,228! 250,190 252,150 250,124';
function headArt(c) {
  key(c, spl(SKULL), INK, 4.5);
  // pale muzzle, split lip
  c.fillStyle = BONE; c.fill(spl('66,222! 82,208 100,212 112,232 112,254 100,274 84,288 68,289! 58,284 56,274 60,264! 70,254 72,236'));
  c.fillStyle = INK; c.fill(cut('60,262 72,268 70,290 4 .3; 72,248 84,250 96,240 3 .5; 112,226 98,232 88,242 5 .3; 114,242 102,246 92,254 5 .3; 112,258 100,262 90,266 5 .3; 106,274 96,274 88,276 4 .3'));
  for (const [x, y] of [[82, 260], [90, 264], [80, 270], [94, 256], [86, 274], [100, 262]]) { c.beginPath(); c.arc(x, y, 1.7, 0, TAU); c.fill(); }
  key(c, spl('43,237! 52,224 66,218 76,224 70,240 58,252 45,254! 40,246'), RED, 2.6, INK);
  c.fillStyle = INK; c.fill(spl('48,246! 54,240 60,242 58,248!')); c.fillStyle = PALE; c.fill(cut('54,230 62,224 70,226 3 .5'));
  // the socket: many nights
  c.fillStyle = BONE; c.fill(spl('126,160! 134,134 156,114 184,108 208,120 218,146 212,172 194,190 168,194 144,184'));
  c.fillStyle = INK; c.fill(cut(`128,176 142,170 152,168 6 .3; 140,190 150,182 158,176 6 .3; 160,200 164,190 166,180 6 .3; 184,200 182,190 178,180 6 .3; 204,190 196,182 188,174 6 .3; 218,172 208,168 196,164 6 .3; 222,150 210,150 198,150 5 .3; 124,150 136,150 148,150 5 .3`));
  // brow, raised at one end like a price
  c.fill(spl('118,142! 136,112 160,98 190,96 214,110 226,132! 206,120 186,114 164,118 144,130'));
  c.fillStyle = BONE;
  c.fill(cut(`206,92 170,90 142,122 4.4 .5; 134,136 108,172 78,204 6 .4; 122,140 96,176 68,208 2.4 .5;
    120,190 156,212 212,194 6 .5; 122,204 160,228 226,206 5 .5; 128,220 164,244 232,222 4 .5; 146,238 174,252 206,244 3 .5;
    232,112 242,140 238,180 5 .4; 224,122 232,146 228,176 3 .5; 184,262 188,276 194,292 3 .4; 206,256 208,268 212,282 3 .4; 230,226 230,238 232,254 3 .4; 154,250 128,272 98,282 3 .5`));
}
const teethArt = c => { key(c, spl('67,286! 78,288! 78,312 72,316! 70,308! 66,310!'), PALE, 2.6, INK); key(c, spl('80,288! 93,287! 92,304! 88,302! 84,308! 80,304!'), PALE, 2.6, INK); };
const jawArt = c => { key(c, spl('206,236! 176,252 152,274 122,290 92,297! 86,306 92,318 110,324 140,318 172,304 204,280 228,250!'), INK, 4); c.fillStyle = BONE; c.fill(cut('104,314 140,310 184,284 4.4 .4; 116,302 146,294 176,274 2.4 .5')); };
const throatArt = c => { c.fillStyle = RED2; c.fill(spl('206,232! 160,248 120,276 84,286! 84,304! 120,304 170,284 214,250!')); c.fillStyle = RED; c.fill(spl('186,262! 160,270 136,286 110,298! 146,298 176,286 202,266!')); };
const whiskArt = c => { c.fillStyle = INK; c.fill(cut('88,262 40,268 4,300 2.2 .2; 86,268 48,286 20,326 2.2 .2; 92,256 40,248 0,262 2 .2; 94,268 66,300 52,342 2 .2')); };

// ---------- the post of the gallows: neck, shirt, waistcoat, trousers
function neckArt(c) {
  key(c, spl('214,92! 250,76 298,78 334,104 350,150! 300,190 250,212! 238,196 232,170 226,140'), INK, 4.5);
  c.fillStyle = BONE; c.fill(cut('248,92 296,84 332,122 5 .5; 252,106 292,100 318,130 3.6 .5; 246,122 262,146 258,184 4 .5; 262,112 280,132 278,164 4 .5'));
}
function trousers(c) {
  // cut for a bigger man, held up with string
  const p = spl('214,398! 240,412 300,418 360,412 394,398! 408,450 415,530 418,630! 232,630! 226,560 216,480!');
  key(c, p, INK, 4.5); c.save(); c.clip(p); c.fillStyle = BONE;
  c.fill(cut('222,424 228,520 240,630 3 .4; 234,428 242,520 254,630 2.4 .4; 402,440 408,530 408,630 3 .4; 262,428 256,450 260,474 3 .4; 300,426 294,440 296,456 3 .4; 344,424 348,440 344,458 3 .4'));
  c.restore();
}
const SHIRT = '232,206! 222,250 226,300 240,350 238,392! 230,414 234,430! 252,424 268,432 276,446! 298,430 322,430 344,440! 352,426 360,420 368,424! 356,390 354,330 362,260 360,190 340,130! 300,130 262,160';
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
const collarArt = c => { key(c, spl('226,186! 236,150 258,114 284,88! 304,96! 312,112! 290,136 268,168 256,212! 244,222! 238,204!'), PALE, 3, INK); c.fillStyle = INK; c.fill(cut('240,186 256,146 290,104 3 .5; 252,206 262,170 288,132 3 .5; 230,190 242,196 252,208 2.4 .5')); };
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
  const p = new Path2D(); for (const f of FINGERS) p.addPath(finger(...f)); p.addPath(spl('-10,8! -26,-6 -34,-22 -24,-40 -4,-48 12,-42 20,-22 16,-4 12,8!'));
  key(c, p, INK, 3.4); c.fillStyle = BONE;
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
    earF: sprite(220, 110, s, earFar, 0, -8), earN: sprite(224, 120, s, earNear, 200, -8), head: sprite(232, 246, s, headArt, 30, 68), teeth: sprite(44, 44, s, teethArt, 58, 280),
    jaw: sprite(164, 104, s, jawArt, 76, 228), throat: sprite(146, 84, s, throatArt, 76, 228), whisk: sprite(110, 110, s, whiskArt, -8, 240),
    neck: sprite(156, 154, s, neckArt, 204, 66), trou: sprite(220, 240, s, trousers, 208, 390), torso: sprite(160, 330, s, torso, 214, 122), collar: sprite(100, 148, s, collarArt, 220, 80),
    upper: sprite(130, 190, s, upperArm, 288, 144), fore: sprite(76, 90, s, foreArm, 344, 298), moon: sprite(90, 120, s, moonArt, -34, -60), moonHand: sprite(66, 52, s, moonHand, -46, -30),
    cravat: sprite(40, 176, s, cravat, -20, -18), hand: sprite(180, 180, s, oddsHand, -112, -156), arm: sprite(188, 216, s, farArm, 80, 270),
    eye: sprite(64, 64, s, c => coin(c, 24, 0), -32, -32), eye2: sprite(64, 64, s, c => coin(c, 24, 1), -32, -32), coin: sprite(44, 44, s, c => coin(c, 16, 0), -22, -22), coin2: sprite(44, 44, s, c => coin(c, 16, 1), -22, -22),
    ticket: sprite(28, 40, s, ticketArt, -14, -8), ring: sprite(28, 34, s, ringArt, -14, -6), lid: spl('-28,-30! 28,-30! 28,0! 0,5 -28,0!'), lidCut: cut('-20,-10 0,-4 20,-10 2.4 .5'),
  };
}
// a coin turning on its upright axis. a: angle
const turn = (c, a, h, t) => { const k = cos(a); c.save(); if (abs(k) < .16) { c.fillStyle = INK; c.fillRect(-4.5, -h - 2, 9, h * 2 + 4); c.fillStyle = GOLD[3]; c.fillRect(-2.5, -h, 5, h * 2); c.fillStyle = GOLD[5]; c.fillRect(-1, -h * .5, 2, h * .7); } else { c.scale(abs(k), 1); put(c, k > 0 ? h > 20 ? S.eye : S.coin : h > 20 ? S.eye2 : S.coin2); } c.restore(); };
const blinkAt = t => { const u = ((t * .23) % 1) * 12; return u < 1 ? u : 0 }; // he blinks by flipping the coin

function drawHead(c, t, { open = 0, spin = 0, lid = 0, droop = 0, whisk = 0 }) {
  c.save(); c.translate(186, 84); c.rotate(-droop * .5); c.translate(-186, -84); put(c, S.earF); c.restore();
  if (open > .01) put(c, S.throat);
  c.save(); c.translate(212, 240); c.rotate(-open * .24); c.translate(-212, -240); put(c, S.jaw); c.restore();
  put(c, S.head); put(c, S.teeth);
  c.save(); c.translate(172, 150); turn(c, spin, 24, t); if (lid) { c.beginPath(); c.arc(0, 0, 28.5, 0, TAU); c.clip(); c.translate(0, -30 + lid * 34); c.fillStyle = INK; c.fill(S.lid); c.fillStyle = BONE; c.fill(S.lidCut); } c.restore();
  c.save(); c.translate(90, 262); c.rotate(whisk); c.translate(-90, -262); put(c, S.whisk); c.restore();
  c.save(); c.translate(228, 96); c.rotate(droop); c.translate(-228, -96); put(c, S.earN); c.translate(398, 36); c.rotate(-droop + sin(t * 1.9) * .16); put(c, S.ring); c.restore();
}
function draw(c, t = 0, { mood = 'idle', talk = 0, gust = 0 } = {}) {
  if (!S) bake();
  t = floor(t * 12) / 12;
  const laugh = mood === 'laugh', glad = mood === 'pleased', sour = mood === 'sour', tk = talk === true ? 1 : +talk || 0, br = sin(t * 1.7), sh = laugh ? sin(t * 26) : 0;
  const open = max(tk * (.25 + .55 * abs(sin(t * 8.7) * sin(t * 4.3 + 1))), laugh ? .75 + .25 * sin(t * 15) : 0);
  c.save(); c.translate(-W, -H);
  put(c, S.trou);
  c.save(); c.translate(0, br * 1.2 + sh * 1.2);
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
  put(c, S.upper); put(c, S.neck);
  c.save(); c.translate(240, 204); c.rotate(sin(t * 1.25) * .05 + gust * .22 + sh * .02); put(c, S.cravat); c.restore(); put(c, S.collar);
  // head hangs from the shoulders
  c.save(); c.translate(270, 130); c.rotate(br * .01 + (laugh ? .05 + sh * .012 : sour ? -.06 : glad ? .025 : 0) + (tk ? sin(t * 3.7) * .014 : 0)); c.translate(-270, -130 + (sour ? 4 : 0));
  drawHead(c, t, { open, spin: laugh ? t * 9 : blinkAt(t) * PI * 2, lid: sour ? .6 : laugh ? 0 : 0, droop: sour ? .1 : sin(t * .8) * .012, whisk: sin(t * 2.3) * .05 + (tk ? sin(t * 17) * .06 : 0) + gust * .2 });
  c.restore(); c.restore(); c.restore();
}
const still = m => ({ open: m === 'laugh' ? .8 : 0, lid: m === 'sour' ? .6 : 0, droop: m === 'sour' ? .1 : 0 });
// 100 x 100 medallion and 200 x 200 portrait, origin top left
function drawSmall(c, m = 'idle') { if (!S) bake(); c.save(); c.scale(.285, .285); c.translate(-4, 10); drawHead(c, 0, still(m)); c.restore(); }
function bust(c, m = 'idle') { if (!S) bake(); c.save(); c.beginPath(); c.rect(0, 0, 200, 200); c.clip(); c.scale(.49, .49); c.translate(-4, 6); put(c, S.torso); put(c, S.upper); put(c, S.neck); c.save(); c.translate(240, 204); put(c, S.cravat); c.restore(); put(c, S.collar); drawHead(c, 0, still(m)); c.restore(); }
// `speech` is the quiet black of his borrowed trousers
export default { id: 'hare', w: W, h: H, right: 0, bake, draw, bust, drawSmall,
  speech: { x: -166, y: -176, w: 146, h: 160, col: PALE, by: GOLD[4] } };
