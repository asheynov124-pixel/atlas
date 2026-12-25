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
  // six panes and a sill, one gone, one starred
  sash: 'b 0,0 46,0 46,29 0,29;p 54,0 100,0 100,29 54,29;k 0,35 46,35 46,62 0,62;b 0,50 16,46 22,62 0,62;p 28,35 46,35 46,50 36,48;d 54,35 78,35 72,52 54,62;p 82,35 100,35 100,62 60,62 75,54;b 0,68 46,68 46,100 0,100;r 54,68 100,68 100,100 54,100',
  // chapel lancet: a saint nobody can name, her head knocked out
  lancet: 'r 50,0 68,9 58,17 42,17 32,9;g 29,11 40,19 30,30 13,31 19,20;R 71,11 60,19 70,30 87,31 81,20;k 50,20 62,26 63,38 50,45 37,38 38,26;r 11,34 30,33 36,42 30,56 10,55;g 89,34 70,33 64,42 70,56 90,55;p 40,46 50,49 60,46 66,58 64,74 36,74 34,58;r 10,59 29,60 32,75 24,86 10,84;R 90,59 71,60 68,75 76,86 90,84;g 36,78 50,78 48,100 27,100 28,88;r 54,78 64,78 72,88 73,100 52,100;b 10,88 23,90 23,100 10,100;p 90,88 77,90 77,100 90,100',
  // diamond casement
  diamond: 'd 0,0 24,0 12,14;b 28,0 72,0 50,24;p 76,0 100,0 88,14;b 0,4 10,17 0,30;p 14,18 26,3 47,27 26,46;d 74,3 86,18 74,46 53,27;b 100,4 100,30 90,17;d 10,21 22,48 10,76 0,62 0,34;k 50,31 71,50 50,70 29,50;b 90,21 100,34 100,62 90,76 78,48;r 26,54 47,73 26,97 14,79;p 74,54 86,79 74,97 53,73;b 0,68 10,80 0,96;p 100,68 100,96 90,80;d 12,84 23,100 0,100;p 50,77 71,100 29,100;b 88,84 100,100 77,100',
  // one great shop pane, starred by a well-aimed stone
  star: 'b 0,0 40,0 50,34;p 45,0 78,0 55,36;d 84,0 100,0 100,22 60,40;b 100,28 100,58 62,46;p 100,64 100,100 80,100 58,52;d 74,100 40,100 52,55;p 33,100 0,100 0,82 46,52;b 0,74 0,44 42,46;d 0,37 0,6 44,39;k 50,37 57,41 59,47 54,52 47,50 45,43',
  // ruby pantry light, holed
  ruby: 'r 0,0 48,0 40,26 22,34 0,30;R 54,0 100,0 100,34 72,36 47,27;r 100,40 100,74 74,64 66,46 74,42;r 0,37 22,41 30,60 18,76 0,70;R 100,81 100,100 58,100 60,82 74,71;r 0,77 20,83 40,76 52,84 50,100 0,100;k 26,38 44,32 66,41 60,62 68,68 54,78 42,70 36,60',
  // lamplit kitchen, four panes
  gold: 'g 0,0 45,0 45,44 0,44;G 55,0 100,0 100,44 80,44 55,20;g 55,27 72,44 55,44;g 0,54 45,54 45,100 24,100 0,76;G 0,84 15,100 0,100;g 55,54 100,54 100,100 55,100',
  // blind louvres
  slats: 'd 0,2 100,2 100,16 0,14;b 0,21 100,23 100,37 0,33;d 0,40 60,42 100,44 92,57 0,53;b 0,60 86,63 80,77 0,72;p 0,79 100,85 100,99 0,94',
};
const HANG = [ // kind, corners TL TR BR BL, sag
  ['diamond', [[214, 316], [264, 274], [276, 336], [207, 366]], 2],
  ['slats', [[271, 270], [331, 260], [340, 326], [282, 334]], 3],
  ['sash', [[338, 260], [384, 290], [401, 346], [347, 328]], 2],
  ['star', [[206, 374], [276, 344], [282, 436], [203, 446]], 4],
  ['lancet', [[284, 342], [345, 336], [356, 486], [289, 486]], 3],
  ['gold', [[353, 338], [404, 355], [418, 436], [361, 428]], 3],
  ['ruby', [[202, 454], [282, 444], [284, 522], [200, 530]], 4],
  ['diamond', [[363, 436], [420, 444], [431, 528], [369, 522]], 3],
  ['sash', [[199, 538], [284, 530], [287, 596], [196, 600]], 4],
  ['star', [[291, 494], [357, 493], [364, 594], [293, 596]], 4],
  ['ruby', [[370, 530], [432, 536], [437, 594], [371, 594]], 3],
];
// strips on the far edge, seen nearly side on
const FAR = [
  ['gold', [[176, 344], [196, 330], [178, 398], [150, 410]], 0], ['diamond', [[147, 417], [176, 405], [152, 478], [120, 490]], 0],
  ['sash', [[117, 498], [150, 486], [130, 548], [92, 556]], 0], ['ruby', [[90, 563], [128, 555], [114, 604], [72, 606]], 0],
];
const glaze = (c, list, map, lead) => { c.lineJoin = 'round'; for (const [k, q, sag] of list) { const f = into(q, sag); for (const s of KIND[k].split(';')) { const p = poly(f, s.slice(2)); c.fillStyle = map[s[0]]; c.fill(p); if (lead) { c.lineWidth = lead; c.strokeStyle = INK; c.stroke(p) } } } };

const CLOAK = '206,310! 226,282 262,260 308,250 354,258 390,286 410,336 422,400 432,480 440,560 443,602! 192,606! 200,540 204,460 202,390';
const FARCLOAK = '204,318! 178,332 148,392 120,468 92,540 66,610! 118,612! 134,560 160,470 186,390 212,340!';
function cloak(c, map) {
  const near = spl(CLOAK), far = spl(FARCLOAK);
  key(c, far, INK, 4); c.save(); c.clip(far); glaze(c, FAR, map, 2.6); c.restore();
  // the lining: the one red thing he owns outright
  const lin = spl('214,330! 190,384 160,470 134,556 116,616! 206,616! 208,540 212,440 216,360');
  c.fillStyle = RED; c.fill(lin); c.save(); c.clip(lin);
  halftone(c, null, [110, 320, 220, 620], 7, .42, INK, (x, y) => max(clamp((x - 176) / 40) * .9, clamp((400 - y) / 70)));
  c.fillStyle = INK; c.fill(cut('214,340 178,440 146,612 9 .6; 206,420 180,520 172,616 8 .6; 196,380 160,480 128,606 4 .5; 214,470 200,560 198,616 9 .5'));
  c.restore();
  key(c, near, INK, 4.5);
  c.save(); c.clip(near); glaze(c, HANG, map, 3.4);
  // folds: the cloth remembers it is cloth
  c.fillStyle = INK;
  c.fill(cut(`270,262 288,400 286,606 15 .7; 336,256 356,410 366,606 14 .7; 384,284 418,420 436,604 13 .7; 210,320 198,440 196,606 9 .6; 244,276 236,330 240,420 6 .4; 310,252 318,320 316,380 6 .4; 240,470 246,540 244,606 8 .7; 326,470 332,540 330,606 7 .7; 400,470 408,540 406,606 7 .7`));
  halftone(c, null, [190, 250, 446, 610], 6, .42, INK, (x, y) => {
    const f = v => clamp(1 - abs(v) / 15), k = (y - 260) / 340; // dots gather on the shaded side of each fold
    return max(f(x - (262 + k * 12)) * .55, f(x - (328 + k * 26)) * .55, f(x - (382 + k * 40)) * .6, clamp((x - 392 - k * 24) / 30) * .7) * clamp((y - 262) / 60);
  });
  c.restore();
}
// loose panes knocking at the hem, each on its own thread: x, top y, shape about its top, colour, rate
const HEM = [
  [82, 604, '-12,0! 12,-2! 6,20! -8,30!', 'b', 1.9], [106, 606, '-10,-2! 12,0! 10,14! -2,34!', 'r', 2.3],
  [206, 600, '-12,0! 13,-2! 14,14! 2,38! -9,20!', 'p', 1.7], [233, 598, '-12,0! 12,0! 5,26! -4,46! -11,16!', 'r', 2.1], [259, 597, '-11,0! 12,-1! 12,24! 0,34!', 'd', 1.5],
  [284, 596, '-11,0! 11,0! 9,18! -2,48! -8,22!', 'g', 2.4], [309, 596, '-12,0! 12,0! 13,20! -4,36!', 'b', 1.8], [334, 595, '-11,0! 11,0! 6,42! -8,24!', 'R', 2.2],
  [359, 595, '-12,0! 12,0! 11,26! 0,38! -10,14!', 'p', 1.6], [384, 595, '-11,0! 12,0! 4,46! -9,22!', 'g', 2.5], [409, 596, '-12,0! 12,0! 12,22! -2,40!', 'r', 1.9], [432, 598, '-10,0! 9,0! 8,28! -6,34!', 'b', 2.2],
];

// ---------- head
const CAP = '150,132! 148,112 166,92 198,82! 206,56 238,30 286,16 338,22 374,48 384,86 366,120 334,138! 300,126 252,122 214,130 184,146!';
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
  const cap = spl(CAP); key(c, cap, INK, 4.5);
  // windowpane check, which is what the cloth is really called
  c.save(); c.clip(cap); c.strokeStyle = BONE; c.lineCap = 'butt';
  const across = ['196,62 250,50 320,54 400,84', '176,82 240,74 320,80 400,112', '160,104 230,98 310,104 390,136', '150,126 220,114 300,118 380,150'];
  const down = ['290,14 252,30 216,64 194,100 184,150', '290,14 270,36 250,70 238,104 232,150', '290,14 294,40 288,76 280,110 276,150', '290,14 320,38 330,72 328,106 318,150', '290,14 346,36 368,66 372,98 360,140'];
  for (const s of across.concat(down)) { const p = spl(s, false); c.lineWidth = 2.6; c.stroke(p) }
  c.restore();
  c.fillStyle = INK; c.fill(cut('384,90 372,60 330,24 16 .5; 352,130 366,110 376,84 10 .5'));
  key(c, spl('280,18! 282,8 292,5 302,9 304,18! 292,22'), RED, 3);
  // the neb, pulled well down
  const neb = spl('236,112! 206,96 172,96 142,112 122,136 112,158! 140,146 176,140 214,142 256,150! 254,128');
  key(c, neb, INK, 4);
  c.fillStyle = BONE; c.fill(cut('126,146 150,112 206,106 5 .4; 142,136 170,118 214,118 2.6 .5; 176,132 208,128 242,138 2.6 .5'));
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
  tool(c, -50, -30, -.5);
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
const sleeveNear = '300,330! 268,338 232,372 196,398 158,404! 154,418 156,430 162,440! 210,440 262,430 312,404!';

function bake(s = 2) {
  S = { s,
    cloak: sprite(400, 390, s, c => cloak(c, GLASS), 56, 240), lit: sprite(400, 390, s, c => cloak(c, LIT), 56, 240),
    hem: HEM.map(([, , p, k]) => sprite(44, 64, s, c => { const q = spl(p); key(c, q, GLASS[k], 2.6, INK); c.save(); c.clip(q); c.fillStyle = k === 'p' || k === 'b' ? DUSK2 : k === 'g' ? GOLD[4] : k === 'd' ? PALE : INK; c.fill(cut('-8,30 0,14 8,-4 4 .4; -2,34 4,20 10,6 2 .5')); c.restore(); }, -22, -10)),
    head: sprite(390, 390, s, headArt, -4, 100), jaw: sprite(230, 90, s, jawArt, 14, 222), throat: sprite(230, 80, s, throatArt, 10, 216),
    cap: sprite(300, 180, s, capArt, 100, -6), eye: sprite(74, 84, s, c => eyeArt(c, 0), -37, -44), eyeLit: sprite(74, 84, s, c => eyeArt(c, 1), -37, -44),
    hand: sprite(150, 170, s, cutterHand, -110, -100), palm: sprite(80, 130, s, palm, -30, -92), tool: sprite(30, 130, s, c => tool(c, 0, 0, 0), -15, -72),
    quad: HANG.map(([, q]) => { const p = new Path2D(); q.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; }),
    arm: spl(sleeveNear), armLines: cut('290,344 240,370 170,412 4 .5; 300,372 250,402 176,424 4 .5; 296,398 250,420 190,432 3 .5'),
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
function draw(c, t = 0, { mood = 'idle', talk = 0, gust = 0 } = {}) {
  if (!S) bake();
  t = floor(t * 12) / 12;
  const claps = mood === 'pleased' || mood === 'laugh', laugh = mood === 'laugh', sour = mood === 'sour', tk = talk === true ? 1 : +talk || 0;
  const br = sin(t * 1.3), clapU = claps ? (t * (laugh ? 3.4 : 2.1)) % 1 : 0, gap = claps ? pow2(abs(cos(clapU * PI))) : 0;
  const open = max(tk * (.35 + .5 * abs(sin(t * 9.3) * sin(t * 5.1 + 1))), laugh ? .7 + .3 * sin(t * 13) : 0, mood === 'pleased' ? .16 : 0);
  c.save(); c.translate(-W, -H);
  // body
  c.save(); c.translate(0, br * 1.1); put(c, S.cloak);
  // panes catching the lantern, two or three at a time
  const n = S.quad.length, rate = claps ? 6 : 1.1 + gust * 5, k0 = floor(t * rate);
  for (let i = 0; i < (claps ? 3 : 1); i++) { const k = (k0 * 5 + i * 4 + 2) % n, u = (t * rate) % 1; if (!claps && (u > .45 || k0 % 2 && gust < .1)) continue; c.save(); c.clip(S.quad[k]); put(c, S.lit); c.restore(); }
  c.restore();
  HEM.forEach(([x, y, , , r], i) => { c.save(); c.translate(x, y + br * 1.1); c.rotate(sin(t * r + i * 1.7) * (.07 + gust * .22 + (claps ? .1 : 0))); put(c, S.hem[i]); c.restore(); });
  // near arm
  const lift = sin(t * .9) * .03;
  if (!claps) {
    c.save(); c.translate(300, 370); c.rotate(lift + (sour ? -.12 : 0)); c.translate(-300, -370); key(c, S.arm, INK, 4); c.fillStyle = BONE; c.fill(S.armLines);
    c.translate(150, 420); c.rotate(.12 + sin(t * 1.7) * .05 + (tk ? sin(t * 5) * .08 : 0)); put(c, S.hand); c.restore();
  }
  // head
  c.save(); c.translate(300, 260); c.rotate(br * .012 + (laugh ? .1 + sin(t * 13) * .02 : sour ? -.07 : mood === 'pleased' ? .04 : 0) + (tk ? sin(t * 4.3) * .012 : 0)); c.translate(-300, -260 + br * 1.4 + (sour ? 5 : 0));
  drawHead(c, t, { open, blind: sour ? .56 : laugh ? .3 : blinkAt(t), lit: claps && clapU > .4 && clapU < .6 });
  c.restore();
  if (claps) {
    // dry, exact applause
    c.save(); c.translate(150, 452); c.rotate(-.2 - gap * .42); put(c, S.palm); c.restore();
    key(c, S.arm, INK, 4); c.fillStyle = BONE; c.fill(S.armLines);
    c.save(); c.translate(168, 440); c.rotate(-.3 + gap * .5); c.scale(-1, 1); put(c, S.palm); c.restore();
  }
  c.restore();
}
const pow2 = x => x * x;
function drawSmall(c) { if (!S) bake(); c.save(); c.scale(.245, .245); c.translate(4, 30); drawHead(c, 0, { open: 0, blind: 0, lit: 0 }); c.restore(); }
function bust(c) { if (!S) bake(); c.save(); put(c, S.cloak); drawHead(c, 0, { open: .1, blind: 0, lit: 0 }); c.restore(); }
export default { id: 'crake', w: W, h: H, bake, draw, bust, drawSmall };
