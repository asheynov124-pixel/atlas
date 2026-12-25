// CRAKE the glazier. Authored in a 420 x 620 box, top left (0,0); draw() puts the bottom right corner on the origin.
// A crow in a flat cap. His eye is a small leaded window, and a blind comes down when he blinks.
// His cloak is every window he ever mended, broken again and sewn together. He applauds failure.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, max, min, floor, hypot, clamp, lerp, ease, P, spl, wedge, cut, key, halftone, sprite, put } from '../ink.js';

const W = 420, H = 620;
let S = null;

// ---------- the cloak: windows, hung as cloth
// a pane wall is a list of polygons in a unit square; `into` hangs it between four corners with a little sag
const into = ([a, b, c, d], sag = 0) => (u, v) => {
  const s = sin(u * PI) * sag * (1 - v * .3);
  return [lerp(lerp(a[0], b[0], u), lerp(d[0], c[0], u), v), lerp(lerp(a[1], b[1], u), lerp(d[1], c[1], u), v) + s];
};
const poly = (f, s, path = new Path2D()) => {
  const q = P(s), n = q.length;
  for (let i = 0; i < n; i++) { const a = q[i], b = q[(i + 1) % n];
    if (!i) path.moveTo(...f(a[0] / 100, a[1] / 100));
    for (let k = 1; k <= 3; k++) path.lineTo(...f(lerp(a[0], b[0], k / 3) / 100, lerp(a[1], b[1], k / 3) / 100)); }
  path.closePath(); return path;
};
// colours: b bone, p pale, d dusk, k no glass left, r red, R deep red, g gold, G bright gold
const GLASS = { b: BONE, p: PALE, d: DUSK, k: INK, r: RED, R: RED2, g: GOLD[3], G: GOLD[4] };
const LIT = { b: GOLD[4], p: GOLD[5], d: PALE, k: RED, r: GOLD[3], R: RED, g: PALE, G: GOLD[5] };
const KIND = {
  // six panes and a transom, one gone, one starred
  sash: 'b 0,0 47,0 47,30 0,30;p 53,0 100,0 100,30 53,30;b 0,35 47,35 47,50 30,56 0,46;k 30,56 47,50 47,64 0,64 0,46;p 53,35 74,35 68,48 53,56;d 78,35 100,35 100,46 72,49;b 100,50 100,64 78,64 70,53;p 53,60 66,52 73,64 53,64;p 0,69 47,69 47,100 0,100;b 53,69 100,69 100,100 53,100',
  // chapel lancet: a saint nobody can name, her head knocked out
  lancet: 'd 0,0 42,0 14,10 0,22;d 58,0 100,0 100,22 86,10;r 50,1 70,8 58,17 42,17 30,8;g 27,10 39,19 30,30 9,31 14,18;r 73,10 61,19 70,30 91,31 86,18;k 50,20 63,26 64,38 50,45 36,38 37,26;r 4,35 28,34 35,42 30,57 4,57;g 96,35 72,34 65,42 70,57 96,57;p 39,46 50,50 61,46 68,60 65,75 35,75 32,60;g 4,61 28,61 31,77 22,87 4,85;r 96,61 72,61 69,77 78,87 96,85;r 35,79 49,79 47,100 26,100 26,88;R 53,79 65,79 74,88 74,100 51,100;b 4,89 21,91 21,100 4,100;p 96,89 79,91 79,100 96,100',
  // diamond casement
  diamond: 'd 0,0 22,0 11,13;b 27,0 73,0 50,28;p 78,0 100,0 89,13;b 0,3 11,18 0,36;p 14,18 26,3 48,31 25,60 14,44 6,34;r 74,3 94,30 75,60 52,31;b 100,3 100,36 89,18;d 3,40 24,64 12,80 0,66;k 50,35 72,64 50,92 28,64;g 97,40 100,66 88,80 76,64;p 0,72 11,84 0,100;b 26,69 48,96 45,100 4,100;p 74,69 96,100 55,100 52,96;d 100,72 100,100 89,84',
  // one great shop pane, starred by a well-aimed stone
  star: 'b 0,0 34,0 44,24;p 38,0 74,0 52,26;b 79,0 100,0 100,20 60,30;d 100,25 100,52 63,37;p 100,58 100,100 86,100 61,43;b 80,100 48,100 54,48;p 42,100 0,100 0,78 47,45;b 0,71 0,40 40,38;d 0,34 0,5 40,29;k 45,28 53,30 59,36 56,43 50,43 43,37',
  // ruby pantry light, holed
  ruby: 'r 0,0 46,0 40,22 24,32 0,26;r 52,0 100,0 100,34 74,36 46,24;R 100,40 100,72 76,62 68,46 76,41;r 0,32 23,38 30,58 18,72 0,66;r 100,79 100,100 60,100 62,82 76,69;r 0,73 20,79 40,76 54,84 52,100 0,100;k 27,36 44,29 68,41 62,60 70,66 56,78 42,70 35,58',
  // lamplit kitchen, four panes and a corner gone
  gold: 'g 0,0 46,0 46,45 0,45;G 54,0 78,0 70,24 54,30;g 84,0 100,0 100,45 70,45 76,28;g 54,36 72,29 65,45 54,45;G 0,53 46,53 30,100 0,100;g 46,60 46,100 35,100;g 54,53 100,53 100,74 54,100;k 100,80 100,100 62,100',
};
const HANG = [ // kind, corners TL TR BR BL, sag
  ['star', [[214, 404], [290, 390], [297, 566], [216, 572]], 7],
  ['lancet', [[298, 346], [367, 340], [380, 566], [304, 570]], 5],
  ['gold', [[375, 344], [424, 350], [434, 446], [382, 442]], 3],
  ['diamond', [[384, 451], [434, 456], [442, 562], [388, 566]], 3],
];
const CAPE = [
  ['ruby', [[212, 268], [266, 232], [277, 330], [207, 356]], 5],
  ['sash', [[274, 228], [338, 216], [351, 328], [285, 332]], 5],
  ['gold', [[346, 216], [390, 246], [420, 332], [359, 330]], 4],
];
// strips on the far edge, seen nearly side on
const FAR = [
  ['gold', [[164, 336], [186, 318], [166, 390], [134, 402]], 0], ['ruby', [[133, 415], [163, 405], [138, 474], [104, 484]], 0],
  ['sash', [[101, 491], [135, 481], [112, 546], [72, 554]], 0], ['diamond', [[69, 561], [109, 553], [98, 598], [52, 602]], 0],
];
const glaze = (c, list, map, lead) => { c.lineJoin = 'round'; for (const [k, q, sag] of list) { const f = into(q, sag); for (const s of KIND[k].split(';')) { const p = poly(f, s.slice(2)); c.fillStyle = map[s[0]]; c.fill(p); if (lead) { c.lineWidth = lead; c.strokeStyle = INK; c.stroke(p) } } } };

const CLOAK = '222,310! 300,290 400,290! 416,330 428,400 438,490 446,562! 420,574 398,564 376,576 340,570 304,578 280,568 246,580 212,572! 216,500 216,400';
const FARCLOAK = '196,290! 164,326 134,396 104,470 70,546 44,606! 74,598 100,604! 116,548 142,474 172,390 206,310!';
const CAPELET = '206,270! 226,244 262,220 308,208 352,214 390,242 412,290 428,336! 404,346 384,336 352,342 318,334 282,344 246,344 204,364! 208,314';
function cloak(c, map) {
  const near = spl(CLOAK), far = spl(FARCLOAK);
  key(c, far, INK, 4); c.save(); c.clip(far); glaze(c, FAR, map, 2.4); c.restore();
  // the lining: the one red thing he owns outright
  const lin = spl('208,296! 176,376 146,474 118,548 96,612! 222,612! 224,540 226,440 226,350!');
  c.fillStyle = RED; c.fill(lin); c.save(); c.clip(lin);
  halftone(c, null, [90, 320, 230, 620], 7, .42, INK, (x, y) => max(clamp((x - 182) / 46) * .85, clamp((420 - y) / 80)));
  c.fillStyle = INK; c.fill(cut('206,360 152,470 112,612 8 .6; 214,420 170,520 150,616 7 .6; 222,440 200,530 190,616 9 .6; 186,410 150,500 126,606 3 .5'));
  // two thin legs, standing where a man's would
  for (const x of [148, 186]) { key(c, spl(`${x + 16},410! ${x - 2},480 ${x - 8},530 ${x - 4},562 ${x - 4},592! ${x - 14},600 ${x - 26},606! ${x - 30},613! ${x - 14},611 ${x - 6},609! ${x - 10},618! ${x},610! ${x + 10},618! ${x + 8},606 ${x + 4},594! ${x + 5},560 ${x + 9},530 ${x + 14},480 ${x + 26},410!`), INK, 2.6); c.fillStyle = BONE; for (const y of [566, 575, 584]) c.fill(cut(`${x - 4},${y} ${x},${y + 3} ${x + 4},${y - 1} 1.8 .5`)) }
  c.restore();
  key(c, near, INK, 4.5);
  c.save(); c.clip(near); glaze(c, HANG, map, 2.8);
  shade(c, 340, 580, [[294, 7], [371, 14]], 412);
  // the shadow thrown by the cape
  c.fillStyle = INK; c.fill(spl('200,300! 440,300! 440,356 420,350 380,362 330,352 300,364 262,400 206,420!'));
  c.restore();
}
function capelet(c, map) {
  const p = spl(CAPELET); key(c, p, INK, 4.5); c.save(); c.clip(p); glaze(c, CAPE, map, 2.8); shade(c, 222, 354, [[270, 7], [342, 13]], 394); c.restore();
}
// folds: the glass remembers it is cloth
function shade(c, y0, y1, folds, edge) {
  c.fillStyle = INK; for (const [x, dx] of folds) c.fill(cut(`${x},${y0 - 14} ${x + dx * .2},${(y0 + y1) / 2} ${x + dx},${y1 + 6} 9 .75`));
  halftone(c, null, [200, y0, 446, y1], 6, .42, INK, (x, y) => { const k = (y - y0) / (y1 - y0); let a = clamp((x - edge - k * 20) / 24) * .6; for (const [f, d] of folds) { const u = x - f - d * k; a = max(a, u > 0 ? clamp(1 - u / 17) * .5 : 0) } return a });
}
// loose panes knocking at the hem, each on its own thread: x, y, shape about its top, colour, rate
const HEM = [
  [66, 600, '-13,0! 13,-1! 4,18! -9,22!', 'b', 1.9], [90, 598, '-10,0! 10,0! 7,10! -2,26!', 'r', 2.3],
  [226, 573, '-13,0! 14,-1! 7,22! -7,50!', 'p', 1.7], [253, 575, '-13,0! 13,-1! 12,18! 1,34!', 'r', 2.1], [280, 565, '-13,0! 12,0! 5,30! -2,56! -9,20!', 'd', 1.5],
  [306, 573, '-13,0! 13,0! 11,26! -5,40!', 'g', 2.4], [333, 566, '-13,0! 13,0! 2,54! -8,30!', 'b', 1.8], [360, 570, '-13,0! 13,-1! 12,16! 5,38! -9,24!', 'r', 2.2],
  [387, 566, '-13,0! 13,0! 6,34! -3,52!', 'p', 1.6], [413, 566, '-12,0! 13,0! 11,28! -6,42!', 'g', 2.5], [437, 562, '-10,0! 9,0! 4,44! -7,24!', 'R', 1.9],
];
const CHEM = [
  [220, 356, '-13,2! 13,-4! 5,20! -4,34!', 'p', 2], [249, 344, '-13,2! 13,-3! 11,14! -5,26!', 'g', 1.6], [277, 340, '-12,2! 13,-1! 4,36! -5,20!', 'r', 2.4], [304, 335, '-12,1! 13,0! 12,18! 0,28!', 'b', 1.9],
  [331, 335, '-12,0! 13,0! 3,38! -8,22!', 'd', 2.2], [358, 339, '-12,0! 13,1! 10,24! -4,30!', 'r', 1.7], [385, 335, '-12,0! 13,1! 5,34! -7,16!', 'b', 2.1], [412, 337, '-12,1! 13,-1! 12,20! 2,32!', 'g', 1.8],
];

// ---------- head
const CAP = '168,132! 164,112 178,92 214,70 262,50 318,40 368,50 402,78 412,112 404,140 384,154! 356,138 306,126 254,124 212,130 188,138!';
function headArt(c) {
  // hackles: feathers down the throat and nape, blown toward the glass
  const ruff = spl(`206,232! 190,250 176,262 154,270! 178,274 186,276 190,278! 178,294 164,304 146,312! 176,312 188,308 198,304! 190,326 180,338 164,352! 196,346 212,334 222,322!
    222,344 218,356 210,372! 240,354 252,338 258,322! 268,336 270,348 268,362! 290,340 296,322 298,306! 312,316 318,326 322,338! 334,308 332,286 328,272! 344,276 352,284 360,294! 362,262 354,236 346,222! 358,222 364,226 374,234! 372,196 358,160 338,126! 270,120`);
  key(c, ruff, INK, 4.5);
  // the bare place a rook has round the beak
  const face = spl('196,146! 220,128 262,122 292,138 306,170 300,208 280,238 250,254 220,252 200,238! 206,200');
  key(c, face, BONE, 0);
  c.fillStyle = INK;
  c.fill(cut(`302,160 288,150 276,132 8 .3; 308,182 294,178 284,166 8 .3; 304,206 290,204 282,194 8 .3; 292,228 280,220 274,208 8 .3; 272,246 264,234 262,222 8 .3; 246,256 244,242 246,230 7 .3; 226,254 226,242 230,234 6 .3;
    206,176 214,186 226,186 5 .4; 208,190 216,200 230,200 4 .4; 212,218 224,214 236,220 3 .5; 206,228 220,224 232,230 3 .5; 204,152 214,160 220,170 5 .4; 268,196 276,206 270,218 4 .5`));
  // upper beak, mended once with lead staples
  const beak = spl('210,150! 178,146 138,156 98,180 60,212 28,250 8,284 2,306! 24,288 52,272 88,256 128,244 168,238 212,236! 218,212 220,176');
  key(c, beak, INK, 4);
  c.fillStyle = BONE;
  c.fill(cut(`196,158 118,166 46,238 7 .35; 188,168 128,176 74,214 3.4 .4; 40,248 22,268 11,292 4 .5; 206,228 140,230 60,262 3.2 .5; 182,196 164,192 146,202 8 .4; 206,214 170,214 120,228 2.6 .4;
    98,186 106,200 100,216 3 .5; 101,214 110,224 106,238 2.6 .4`));
  c.lineCap = 'round'; c.lineWidth = 3.4; c.strokeStyle = GOLD[3];
  c.beginPath(); for (const [x, y, a] of [[101, 194, .2], [103, 208, -.15], [106, 225, .25]]) { c.moveTo(x - 9 * cos(a), y - 9 * sin(a)); c.lineTo(x + 9 * cos(a), y + 9 * sin(a)) } c.stroke();
  // bristles over the root of the beak
  c.fillStyle = INK; c.fill(cut('224,150 206,142 180,138 8 .3; 226,164 206,160 176,152 9 .3; 224,178 204,178 174,170 8 .3; 220,190 204,192 184,188 6 .3'));
  c.fillStyle = BONE; c.fill(cut('214,150 200,148 184,144 1.8 .4; 214,162 198,160 182,156 1.8 .4; 212,176 198,176 182,172 1.6 .4'));
  // feather edges in the ruff
  c.fill(cut(`206,256 196,266 176,270 4 .4; 218,262 204,286 170,308 5 .4; 232,264 222,302 186,340 5 .4; 246,264 242,308 224,350 5 .4; 262,258 262,304 252,334 4 .4; 276,252 284,296 276,340 5 .4; 292,240 304,276 300,302 4.5 .4; 304,226 324,262 324,308 5 .4; 312,206 332,232 340,268 4.5 .4; 314,184 338,206 352,250 5 .4; 314,162 340,182 358,214 4.5 .4; 308,146 332,158 350,184 4 .4`));
}
// the lower beak hangs from (208,236)
const jawArt = c => { key(c, spl('214,232! 176,238 132,248 90,262 54,280 30,298! 58,300 96,292 136,282 176,274 212,266! 220,250'), INK, 4); c.fillStyle = BONE; c.fill(cut('204,258 140,268 60,294 4.4 .4; 196,248 150,254 104,268 2 .5')) };
const throatArt = c => { c.fillStyle = RED2; c.fill(spl('214,226! 170,238 120,252 72,276! 120,276 170,268 214,262!')); c.fillStyle = RED; c.fill(spl('206,244! 176,246 146,254 118,268! 150,266 180,262 208,258!')) };

function capArt(c) {
  // the neb, pulled well down
  key(c, spl('262,118! 214,98 176,98 146,114 124,140 114,164! 144,150 180,144 218,146 262,154!'), INK, 4);
  c.fillStyle = BONE; c.fill(cut('128,150 144,128 172,118 4.4 .5; 142,142 172,132 216,136 2.6 .5'));
  const cap = spl(CAP); key(c, cap, INK, 4);
  // windowpane check, which is what the cloth is really called
  c.save(); c.clip(cap); c.fillStyle = BONE;
  c.fill(cut(`166,122 226,74 330,40 3 .5; 184,138 268,82 400,66 3.6 .5; 240,136 320,96 420,104 3.6 .5; 310,136 360,120 420,132 3 .5;
    196,76 208,108 204,140 3 .5; 236,54 256,90 254,130 3.6 .5; 282,42 306,82 308,130 3.6 .5; 326,36 356,82 360,144 3.6 .5; 366,44 398,92 398,150 3 .5`));
  c.restore();
  // the seam and the sag at the back
  c.fillStyle = INK; c.fill(cut('300,44 230,62 176,112 5 .5; 412,118 400,78 360,48 11 .5; 380,154 392,136 404,122 10 .5'));
  key(c, spl('292,44! 293,33 306,29 319,33 321,43! 306,48'), RED, 3);
}
// ---------- the eye: a leaded light with a lamp in it. drawn about (0,0)
const ARCH = '-20,26! -20,-6 -15,-20 0,-28 15,-20 20,-6 20,26!';
function eyeArt(c, lit) {
  key(c, spl('-26,30! -26,-8 -19,-25 0,-35 19,-25 26,-8 26,30!'), INK, 0);
  const a = spl(ARCH); c.save(); c.clip(a); c.fillStyle = lit ? GOLD[5] : GOLD[3]; c.fillRect(-30, -40, 60, 80);
  c.fillStyle = lit ? PALE : GOLD[4]; c.fill(spl('-20,-30! 4,-30! -14,30! -20,30!'));
  // pupil: someone standing at the window
  c.fillStyle = INK; c.fill(spl('-13,27! -13,14 -9,7 -5,4! -9,-1 -8,-9 -2,-11 3,-8 3,0 0,4! 5,8 8,16 8,27!'));
  // one pane is out
  c.fillStyle = INK; c.fill(spl('4,-26! 20,-26! 20,-6! 12,-4! 14,-10! 8,-9! 9,-16! 4,-15!'));
  c.lineWidth = 3.4; c.strokeStyle = INK; c.beginPath(); c.moveTo(3, -34); c.lineTo(3, 30); c.moveTo(-24, -4); c.lineTo(24, -4); c.stroke(); c.restore();
  key(c, spl('-29,26! 29,26! 31,34! -31,34!'), INK, 2.4); c.fillStyle = BONE; c.fill(cut('-24,30 0,29 24,30 2 .5'));
}
// ---------- hands
// near hand, holding the cutter as other men hold a cigarette. wrist at (0,0)
function cutterHand(c) {
  tool(c, -64, -44, -.62, 1.25);
  const h = spl('16,-14! -4,-18 -18,-24 -30,-36 -42,-52! -52,-54 -57,-47 -52,-38! -46,-24 -40,-16! -56,-20 -72,-24 -84,-22! -90,-16 -86,-9 -78,-9! -64,-8 -52,-6 -44,-2! -56,2 -68,8 -74,14! -75,21 -68,24 -61,20! -50,13 -42,11 -34,12! -40,20 -46,28 -46,34! -42,40 -35,38 -31,31! -24,20 -10,16 16,16!');
  key(c, h, INK, 3.4);
  c.fillStyle = BONE; c.fill(cut('-50,-48 -40,-34 -28,-22 2.6 .4; -82,-16 -62,-15 -40,-8 2.6 .4; -68,18 -54,8 -38,5 2.6 .4; -40,34 -32,20 -20,12 2.4 .4; -20,-14 -10,-8 6,-6 2 .5'));
  // cuff
  key(c, spl('8,-20! 20,-22! 24,20! 10,22!'), BONE, 2.6, INK); c.fillStyle = INK; c.fill(cut('13,-14 15,0 14,16 2 .5'));
}
function tool(c, x, y, r, s = 1) { c.save(); c.translate(x, y); c.rotate(r); c.scale(s, s);
  key(c, spl('-4,44! -5,10 -4,-18! 4,-18! 5,10 4,44! 0,49'), RED, 3.4); c.fillStyle = INK; c.fill(cut('-5,30 0,32 5,30 4 .5; -5,38 0,40 5,38 3 .5'));
  key(c, spl('-5,-18! -7,-28! -3,-30! -4,-34! -1,-35! -7,-42! -5,-54! 5,-54! 6,-18!'), INK, 3);
  c.beginPath(); c.arc(-1, -58, 6.4, 0, TAU); c.lineWidth = 5; c.strokeStyle = BONE; c.stroke(); c.fillStyle = GOLD[3]; c.fill(); c.lineWidth = 1.6; c.strokeStyle = INK; c.stroke(); c.beginPath(); c.arc(-1, -58, 1.8, 0, TAU); c.fillStyle = INK; c.fill();
  c.restore(); }
// a flat hand for applause: wrist (0,0), fingers up
function palm(c) {
  const h = spl('-13,18! -15,-4 -18,-20 -19,-34! -20,-52 -18,-64 -12,-66 -8,-60! -8,-74 -4,-82 2,-81 5,-72! 7,-80 12,-83 16,-78 16,-64! 20,-68 25,-66 25,-58 22,-38! 26,-44 34,-50 39,-45 36,-36 26,-18 18,-4 14,18!');
  key(c, h, INK, 3.4); c.fillStyle = BONE; c.fill(cut('-14,-58 -13,-42 -9,-28 2.4 .4; -7,-60 -5,-44 -3,-28 2.2 .5; 5,-72 5,-50 4,-30 2.2 .5; 17,-62 15,-46 12,-30 2.2 .5; 34,-42 26,-28 16,-16 2.4 .4; -8,-14 0,-18 8,-12 2.4 .5'));
  key(c, spl('-18,14! 18,14! 20,28! -20,28!'), BONE, 2.6, INK); c.fillStyle = INK; c.fill(cut('-14,21 0,20 14,21 2 .5'));
}
const sleeveNear = '320,290! 270,304 234,336 196,362 158,370! 154,384 156,396 162,406! 206,410 262,402 330,364!';

function bake(s = 2) {
  S = { s,
    cloak: sprite(416, 352, s, c => cloak(c, GLASS), 36, 270), lit: sprite(416, 352, s, c => cloak(c, LIT), 36, 270), cape: sprite(240, 174, s, c => capelet(c, GLASS), 197, 198), capeLit: sprite(240, 174, s, c => capelet(c, LIT), 197, 198),
    hem: HEM.concat(CHEM).map(([, , p, k]) => sprite(44, 64, s, c => { const q = spl(p); key(c, q, GLASS[k], 2.6, INK); c.save(); c.clip(q); c.fillStyle = k === 'p' || k === 'b' ? DUSK2 : k === 'g' ? GOLD[4] : k === 'd' ? PALE : INK; c.fill(cut('-8,30 0,14 8,-4 4 .4; -2,34 4,20 10,6 2 .5')); c.restore(); }, -22, -10)),
    head: sprite(390, 390, s, headArt, -4, 100), jaw: sprite(230, 90, s, jawArt, 14, 222), throat: sprite(230, 80, s, throatArt, 10, 216),
    cap: sprite(326, 156, s, capArt, 98, 20), eye: sprite(74, 84, s, c => eyeArt(c, 0), -37, -44), eyeLit: sprite(74, 84, s, c => eyeArt(c, 1), -37, -44),
    hand: sprite(180, 210, s, cutterHand, -140, -150), palm: sprite(80, 130, s, palm, -30, -92), tool: sprite(30, 130, s, c => tool(c, 0, 0, 0), -15, -72),
    quad: HANG.concat(CAPE).map(([, q]) => { const p = new Path2D(); q.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; }),
    // the blank pane for his words: black glass, one corner gone, a signwriter's gold line
    near: spl(CLOAK), pane: spl('206,424! 236,418! 246,406! 262,416! 284,408! 300,420! 330,412! 380,416! 402,404! 414,416! 450,412! 456,600! 200,600!'),
    paneLine: cut('224,440 330,424 432,428 2.6 .5; 222,436 218,500 222,566 2.4 .5'),
    arm: spl(sleeveNear), armLines: cut('290,308 240,336 170,378 4 .5; 300,336 250,368 176,390 4 .5; 296,364 250,386 190,398 3 .5'),
  };
}
const BLIND = spl('-20,-30! 20,-30! 20,0! -20,0!');
// one blink every few seconds: 0 open, 1 shut
const blinkAt = t => { const u = (t * .27) % 1, v = u * 14; return v < 1 ? sin(v * PI) : 0 };

function drawHead(c, t, { open, blind, lit }) {
  if (open > .01) { c.save(); put(c, S.throat); c.translate(212, 240); c.rotate(-open * .3); c.translate(-212, -240); put(c, S.jaw); c.restore(); } else put(c, S.jaw);
  put(c, S.head);
  c.save(); c.translate(252, 186); c.rotate(.05); c.scale(1.12, 1.12); put(c, lit ? S.eyeLit : S.eye);
  if (blind > .02) { c.save(); c.clip(S.arch ??= spl(ARCH)); const y = -28 + 55 * blind; c.fillStyle = BONE; c.fillRect(-22, -32, 44, y + 32); c.fillStyle = INK; for (let k = y - 6; k > -30; k -= 8) c.fillRect(-22, k, 44, 1.5); c.fillRect(-22, y - 2, 44, 3.5); c.restore();
    c.strokeStyle = INK; c.lineWidth = 1.6; c.beginPath(); c.moveTo(4, -28 + 55 * blind); c.lineTo(4, -20 + 55 * blind); c.stroke(); }
  c.restore();
  put(c, S.cap);
}
function draw(c, t = 0, { mood = 'idle', talk = 0, gust = 0, say = 0 } = {}) {
  if (!S) bake();
  t = floor(t * 12) / 12;
  const claps = mood === 'pleased' || mood === 'laugh', laugh = mood === 'laugh', sour = mood === 'sour', tk = talk === true ? 1 : +talk || 0;
  const br = sin(t * 1.3), clapU = claps ? (t * (laugh ? 3.4 : 2.1)) % 1 : 0, gap = claps ? pow2(abs(cos(clapU * PI))) : 0;
  const open = max(tk * (.35 + .5 * abs(sin(t * 9.3) * sin(t * 5.1 + 1))), laugh ? .7 + .3 * sin(t * 13) : 0, mood === 'pleased' ? .16 : 0);
  c.save(); c.translate(-W, -H);
  const bob = br * 1.1, hem = (L, k0) => L.forEach(([x, y, , , r], i) => { c.save(); c.translate(x, y); c.rotate(sin(t * r + i * 1.7) * (.07 + gust * .22 + (claps ? .12 : 0))); put(c, S.hem[k0 + i]); c.restore(); });
  // panes catching the lantern, one at a time; three when he is happy
  const n = S.quad.length, rate = claps ? 6 : 1.1 + gust * 5, f0 = floor(t * rate), fu = (t * rate) % 1, hot = [];
  for (let i = 0; i < (claps ? 3 : 1); i++) if (claps || fu < .4 && (f0 % 2 || gust > .1)) hot.push((f0 * 5 + i * 2 + 2) % n);
  const flash = (a, b, s) => { for (const k of hot) if (k >= a && k < b) { c.save(); c.clip(S.quad[k]); put(c, s); c.restore(); } };
  // the light that gets through, lying about on the sand
  if (hot.length && say < 1) for (let i = 0; i < 3; i++) { const p = SPILL[(hot[0] + i * 3) % SPILL.length]; c.fillStyle = [RED, GOLD[3], PALE][(hot[0] + i) % 3]; c.fill(p); }
  c.save(); c.translate(0, bob); hem(HEM, 0); put(c, S.cloak); if (say < 1) flash(0, HANG.length, S.lit);
  if (say > 0) { c.save(); c.clip(S.near); c.translate(0, 210 * (1 - ease(clamp(say)))); c.fillStyle = INK; c.fill(S.pane); c.fillStyle = GOLD[3]; c.fill(S.paneLine); c.restore(); }
  // near arm, out from under the cape
  const lift = sin(t * .9) * .03, arm = () => { key(c, S.arm, INK, 4); c.fillStyle = BONE; c.fill(S.armLines) };
  if (!claps) { c.save(); c.translate(300, 370); c.rotate(lift + (sour ? -.12 : 0)); c.translate(-300, -370); arm();
    c.translate(150, 388); c.rotate(.04 + sin(t * 1.7) * .05 + (tk ? sin(t * 5) * .08 : 0)); put(c, S.hand); c.restore(); }
  else { // dry, exact applause
    c.save(); c.translate(136, 420); c.rotate(-.1 - gap * .5); put(c, S.palm); c.restore(); arm();
    c.save(); c.translate(166, 408); c.rotate(-.25 + gap * .55); c.scale(-1, 1); put(c, S.palm); c.restore();
    if (gap < .12) { c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = BONE; c.stroke(CLACK); c.fillStyle = INK; c.fill(CLACK); } }
  hem(CHEM, HEM.length); put(c, S.cape); flash(HANG.length, n, S.capeLit); c.restore();
  // head
  c.save(); c.translate(300, 260); c.rotate(br * .012 + (laugh ? .1 + sin(t * 13) * .02 : sour ? -.07 : mood === 'pleased' ? .04 : 0) + (tk ? sin(t * 4.3) * .012 : 0)); c.translate(-300, -260 + br * 1.4 + (sour ? 5 : 0)); seat(c);
  drawHead(c, t, { open, blind: sour ? .56 : laugh ? .3 : blinkAt(t), lit: claps && clapU > .4 && clapU < .6 });
  c.restore();
  c.restore();
}
const SPILL = ['-70,609! -22,604! -8,610! -64,616!', '-34,617! 16,611! 40,614! -4,621!', '4,606! 40,601! 52,606! 14,611!', '-104,617! -66,613! -48,618! -92,622!', '-14,602! 22,598! 34,602! 0,606!', '-60,601! -36,599! -26,603! -54,606!'].map(q => spl(q));
const CLACK = cut('132,316 128,300 122,286 5 .3; 150,310 150,292 152,274 5 .3; 168,316 174,300 184,288 5 .3; 116,328 104,318 92,310 4.4 .3; 186,326 198,316 210,312 4.4 .3');
const pow2 = x => x * x, seat = c => { c.translate(330, 236); c.scale(.89, .89); c.translate(-330, -270) };
const still = m => ({ open: m === 'laugh' ? .8 : m === 'pleased' ? .16 : 0, blind: m === 'sour' ? .56 : m === 'laugh' ? .3 : 0, lit: 0 });
// 100 x 100 medallion and 200 x 200 portrait, origin top left
function drawSmall(c, m = 'idle') { if (!S) bake(); c.save(); c.scale(.243, .243); c.translate(3, 6); drawHead(c, 0, still(m)); c.restore(); }
function bust(c, m = 'idle') { if (!S) bake(); c.save(); c.beginPath(); c.rect(0, 0, 200, 200); c.clip(); c.scale(.535, .535); c.translate(-58, -28); put(c, S.cloak); put(c, S.cape); seat(c); drawHead(c, 0, still(m)); c.restore(); }
// `speech` is the calm black shop pane that slides up over the cloak when draw() is given say: 0..1 (same place as Brack's)
export default { id: 'crake', w: W, h: H, right: 0, bake, draw, bust, drawSmall,
  speech: { x: -190, y: -190, w: 184, h: 170, col: PALE, by: GOLD[4] } };
