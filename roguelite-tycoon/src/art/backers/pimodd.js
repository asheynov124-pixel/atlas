// PIM AND ODD. Two liars, one coat, one blindfold between them. Pim (left, low) flatters; Odd (right, high) sneers.
// Authored in a box 420 x 620 with the plank at y=620; origin handed to draw() is the bottom right corner (420,620).
// The red lining runs on to x=800 so the figure can stand further left on wide screens and still bleed off the edge.
import { BONE, PALE, INK, RED, RED2, GOLD, TAU, sin, cos, abs, min, max, floor, hypot, clamp, lerp, spl, cut, wedge, key, halftone, sprite, put } from '../ink.js';

const W = 420, H = 620;
const fill = (c, col, p) => { c.fillStyle = col; c.fill(typeof p === 'string' ? cut(p) : p) };
// a lit shape on lit paper: bone halo, a contour that is thin where the light lands and thick where it does not
function lit(c, p, dx = 3, dy = 3, w = 2.2, halo = 5) {
  c.lineJoin = 'round'; c.strokeStyle = BONE; c.lineWidth = (w + halo) * 2; c.stroke(p);
  c.save(); c.translate(dx, dy); c.fillStyle = INK; c.fill(p); c.restore();
  c.strokeStyle = INK; c.lineWidth = w * 2; c.stroke(p); c.fillStyle = BONE; c.fill(p);
}

// ---------- the coat: a black column of buttons, and its red lining blown open by the wind
const LINING = '262,338! 312,330 352,342 396,372 452,398 540,418 640,430 730,424 810,404! 810,680! 150,680! 164,600 176,520 196,440 226,380';
const COLUMN = '126,352! 118,384 112,420 114,458 108,496 94,532 78,560! 104,572 128,566! 142,578 168,572 196,580! 190,548 190,508 198,464 214,424 240,392 276,372 312,366! 306,340 286,326 240,330 206,342 166,342';
const buttonAt = u => { const v = 1 - u; return [v * v * v * 214 + 3 * v * v * u * 176 + 3 * v * u * u * 148 + u * u * u * 134, v * v * v * 372 + 3 * v * v * u * 424 + 3 * v * u * u * 486 + u * u * u * 556] };
function drawLining(c) {
  const p = spl(LINING); c.lineJoin = 'round'; c.lineWidth = 9; c.strokeStyle = BONE; c.stroke(p);
  c.save(); c.translate(-2.5, 2.5); c.fillStyle = RED; c.fill(p); c.restore();
  // the shadow the column throws, and dots that die before the words
  c.save(); c.clip(p);
  halftone(c, p, [150, 320, 810, 680], 8, .42, INK, (x, y) => max(clamp((y - 598) / 60) * .8 * clamp((x - 180) / 60), clamp(1 - (x - 176 - max(0, 470 - y) * .5) / 46) * .95, clamp((x - 470) / 330) * clamp((620 - y) / 200) * .9, clamp((372 - y + (x - 300) * .28) / 34) * .9));
  fill(c, INK, `300,340 400,392 560,436 11 .3; 330,336 440,392 620,424 7 .5; 282,352 356,390 470,430 6 .3; 520,440 640,470 800,452 12 .5; 560,470 680,520 810,520 10 .5; 480,640 620,590 810,600 12 .6; 610,640 720,616 810,640 8 .5; 196,640 196,540 214,470 8 .4; 208,640 214,560 232,500 5 .4`);
  fill(c, BONE, `316,335 420,386 560,412 4 .4; 560,420 680,434 800,412 4 .5; 600,452 700,470 800,460 3 .5`);
  // showbills pinned inside the lining (only seen on wide screens)
  for (const [x, y, r, s] of [[520, 500, -.12, 1], [606, 556, .1, 1.1], [706, 520, -.06, 1.15]]) {
    c.save(); c.translate(x, y); c.rotate(r); c.scale(s, s); key(c, spl('-26,-36! 24,-38! 27,34! 14,32! 6,37! -8,33! -28,36!'), BONE, 3, INK);
    fill(c, INK, spl('-18,-28! 17,-30! 17,-24! -18,-22!')); fill(c, RED, spl('-14,-4 -4,-14 0,-6 6,-14 15,-4 8,8 0,16! -8,8'));
    fill(c, INK, '-17,24 0,22 17,23 3 .5; -12,29 0,28 12,28 2.4 .5'); fill(c, INK, spl('-2,-41! 3,-41! 2,-33! -1,-33!')); c.restore()
  }
  c.restore();
}
function drawColumn(c) {
  // stilts first
  for (const [x0, x1, b] of [[104, 92, 0], [166, 172, 1]]) {
    const leg = spl(`${x0 - 11},548! ${x0 + 12},548! ${x0 + 9},590! ${x0 - 7},590!`); key(c, leg, INK, 4);
    fill(c, BONE, `${x0 - 8},574 ${x0},578 ${x0 + 9},573 4.6 .5; ${x0 - 7},584 ${x0},588 ${x0 + 9},583 4.6 .5`);
    key(c, spl(`${x0 - 7},600! ${x0 + 5},600! ${x1 + 5},690! ${x1 - 5},690!`), INK, 4); fill(c, BONE, `${x0 - 2},606 ${(x0 + x1) / 2 - 2},640 ${x1 - 2},684 2.6 .5`);
    key(c, spl(`${x0 + 14},586! ${x0 + 15},602! ${x0 - 14},603! ${x0 - 34},602 ${x0 - 37},595 ${x0 - 28},590 ${x0 - 12},584!`), INK, 3.4);
    fill(c, BONE, `${x0 - 31},595 ${x0 - 20},592 ${x0 - 8},589 2.4 .5`); fill(c, RED, spl(`${x0 - 16},603! ${x0 + 17},602! ${x0 + 16},608! ${x0 - 14},609!`));
  }
  const p = spl(COLUMN); key(c, p, INK, 4.5); c.save(); c.clip(p);
  // long carved falls of cloth
  fill(c, BONE, `134,362 120,430 118,500 5 .4; 146,362 132,430 128,508 4.4 .4; 158,360 146,420 138,480 3.6 .4; 122,470 116,520 96,558 5 .5; 118,500 116,530 108,560 3.4 .5; 296,346 250,362 212,404 4 .4; 304,356 258,374 222,416 5 .4; 206,430 186,476 178,560 5 .4; 214,412 196,452 188,500 3.4 .4; 180,500 168,530 164,566 3.6 .5; 178,346 164,372 158,410 3.4 .4; 126,500 124,530 120,558 2.8 .5`);
  // the front edge the buttons ride on
  const e = new Path2D(); for (let i = 0; i < 26; i++) { const a = buttonAt(i / 25), b = buttonAt(min(1, i / 25 + .02)); wedge(e, a[0] + 15, a[1] + 3, (a[0] + b[0]) / 2 + 16, (a[1] + b[1]) / 2 + 3, b[0] + 15, b[1] + 3, 2.2, .5) } fill(c, BONE, e);
  c.restore();
  for (let i = 0; i < 13; i++) {
    const [x, y] = buttonAt(i / 12), r = lerp(8.2, 5.4, i / 12);
    c.beginPath(); c.ellipse(x, y, r + 1.4, r + 1.8, 0, 0, TAU); c.fillStyle = BONE; c.fill(); c.beginPath(); c.ellipse(x, y, r, r + .6, 0, 0, TAU); c.fillStyle = GOLD[1]; c.fill();
    c.beginPath(); c.ellipse(x - .8, y - .9, r * .8, r * .84, 0, 0, TAU); c.fillStyle = GOLD[3]; c.fill(); c.beginPath(); c.ellipse(x - r * .3, y - r * .4, r * .3, r * .3, 0, 0, TAU); c.fillStyle = GOLD[5]; c.fill();
    c.fillStyle = INK; c.fillRect(x - r * .1, y + r * .1, 1.6, 1.6); c.fillRect(x + r * .34, y + r * .1, 1.6, 1.6);
  }
  // two collars on one coat: a shawl for each neck, sharing the middle lapel
  const l = spl('118,356! 112,332 122,312 140,304! 150,326 172,340 190,336! 204,330 206,314 214,298! 228,316 258,322 278,312! 290,302 296,290 300,280! 316,300 322,326 314,350! 292,360 258,372 226,398 208,424! 198,398 184,380 160,368');
  key(c, l, INK, 3.4);
  fill(c, RED, spl('124,350! 120,334 128,318 138,312! 146,332 166,346 186,344! 170,352 146,354'));
  fill(c, RED, spl('216,306! 230,324 260,330 282,320! 294,310 300,298 302,292! 312,312 312,330 306,342! 282,350 250,360 224,380 210,400! 204,376 202,350 210,334'));
  fill(c, INK, `136,320 148,340 172,350 5 .4; 226,322 240,338 268,340 6 .4; 218,336 224,356 222,378 5 .4; 292,318 300,326 300,342 5 .4; 240,340 250,348 268,350 4 .5`);
}

// ---------- heads. own frames; pivot is where the skull sits on the neck
const PIMPIV = [96, 250], ODDPIV = [98, 268];
function pimHead(c, jaw, m) { // jaw 0..1, m mood
  const j = jaw * 20, face = spl(`48,108! 41,128 42,146 36,156! 22,158 4,154 -12,156 -18,166 -12,177 4,182 20,186 26,194! 16,200 14,208 20,214! ${17},${228 + j} ${24},${236 + j}! ${8},${246 + j} ${4},${260 + j} ${14},${272 + j} ${34},${276 + j} 62,${268 + j * .7} 92,${250 + j * .3} 114,226 128,190 134,150 130,104!`);
  // back of the skull, oiled
  const hair = spl('96,100! 140,104 152,134 150,176 138,212 118,244 100,254! 104,232 100,214 92,204 98,186 88,166 92,136');
  lit(c, face); key(c, hair, INK, 0);
  fill(c, BONE, '126,110 142,140 138,186 4 .5; 114,112 130,140 128,180 3.6 .5; 138,196 128,222 112,242 3.6 .5; 128,200 120,220 108,234 3 .5');
  // side-whisker combed forward to a point
  fill(c, INK, spl(`104,196! 92,212 74,${220} 56,${222}! 72,212 86,196 92,180!`));
  // weather of a man who smiles for a living
  fill(c, INK, `26,${246 + j} 40,${252 + j} 56,${246 + j} 4 .4; 20,${268 + j} 50,${276 + j} 96,${246 + j * .3} 9 .6; 60,${262 + j * .6} 84,${252 + j * .4} 104,232 6 .5; 2,176 12,171 20,176 5 .5; 44,168 58,172 70,166 3 .5; 46,174 60,180 76,172 3 .5; 34,190 46,182 50,174 3.6 .3; 118,160 122,190 108,226 5 .5`);
  // the rouge
  fill(c, RED, spl('62,184 70,175 83,176 89,186 84,197 71,199 63,194')); fill(c, BONE, '68,180 74,186 74,195 2.6 .5; 75,178 82,186 81,195 2.6 .5');
  pimMouth(c, j, m);
  // the ear, made for listening to applause
  const ear = spl('110,172 116,154 132,146 146,152 144,176 128,198 114,200 108,190'); key(c, ear, BONE, 2.6, INK); fill(c, INK, '118,166 130,154 138,164 5 .4; 120,186 126,174 134,168 4 .5; 116,192 122,192 128,184 3 .5');
  c.beginPath(); c.ellipse(115, 208, 5, 7, 0, 0, TAU); c.lineWidth = 2.6; c.strokeStyle = GOLD[2]; c.stroke(); c.lineWidth = 1; c.strokeStyle = GOLD[4]; c.stroke();
  // his half of the blindfold, with the eyes he would like you to see
  const b = spl('36,130! 60,125 98,126 136,130 154,134! 156,158 150,160! 120,154 88,158 60,162 38,157!'); key(c, b, RED, 2.4, INK);
  fill(c, INK, '100,128 124,134 152,138 4 .6; 96,156 124,146 152,150 4 .6; 110,142 130,142 150,144 3 .6');
  if (m === 'sour') fill(c, BONE, '42,146 52,142 62,147 5 .5; 70,147 82,141 94,146 5 .5'); 
  else fill(c, BONE, '40,150 50,134 62,149 7 .5; 68,150 81,133 96,148 7.4 .5; 44,140 40,137 37,132 2.4 .4; 51,135 50,131 49,128 2.4 .4; 75,137 72,133 70,128 2.4 .4; 84,134 84,130 86,127 2.4 .4; 92,138 95,134 99,130 2.4 .4');
  // a brow so delighted it has left the face
  fill(c, INK, m === 'sour' ? '42,118 58,116 84,126 7 .4' : '44,124 56,106 88,118 8 .45');
  // the hat, tall, brushed, one long curl of plume
  const brim = spl('-2,112! 8,96 28,94 54,102 96,98 134,88 160,72! 172,74 176,86 160,102 124,116 84,121 42,121 12,122'); key(c, brim, INK, 4.4);
  const crown = spl('40,108! 34,72 26,32 20,-6! 50,-15 100,-20 142,-16! 142,26 138,60 142,96! 110,108 74,110'); key(c, crown, INK, 4.4);
  fill(c, RED, spl('35,82! 70,85 110,81 139,70! 141,92! 112,103 74,106 40,102!'));
  fill(c, INK, '36,92 80,98 140,82 2 .5');
  fill(c, BONE, '32,0 38,36 46,76 5 .5; 44,-6 48,34 54,78 3.6 .5; 128,-10 130,26 126,66 5 .5; 116,-12 118,20 114,60 3 .5; 26,-2 60,-10 104,-13 3 .5; 6,112 40,115 90,114 3.4 .4; 110,108 140,98 164,84 4 .5; 14,102 22,98 34,100 2.6 .5');
}
function pimMouth(c, j, m) {
  if (m === 'sour') { // the smile held on by habit alone
    fill(c, INK, spl(`14,206! 34,212 60,212 84,204! 86,212! 62,222 36,223 18,216!`)); fill(c, PALE, spl('22,212! 40,216 60,216 78,210! 62,219 40,220!'));
    fill(c, INK, '32,210 33,216 32,223 2 .5; 42,211 43,217 42,223 2 .5; 52,211 53,217 52,223 2 .5; 62,210 63,216 62,221 2 .5'); return }
  const o = spl(`12,202! 28,212 58,210 84,196 100,176 106,166! 110,190 100,${218 + j * .6} 74,${238 + j} 44,${243 + j} 22,${236 + j} 14,${218 + j * .4}!`); fill(c, INK, o);
  if (j > 5) { c.save(); c.clip(o); fill(c, RED, spl(`26,${246 + j} 36,${224 + j * .8} 60,${220 + j * .8} 84,${212 + j * .6} 96,${236 + j} 60,${262 + j}`)); fill(c, INK, `44,${240 + j} 56,${230 + j * .9} 74,${224 + j * .8} 3 .5`); c.restore() }
  const up = `20,208! 34,217 60,216 86,201 101,181! 99,199 86,214 62,226 38,228 24,221!`;
  fill(c, PALE, spl(up)); let s = ''; for (const [x, y, k] of [[29, 213, 13], [37, 216, 14], [46, 217, 13], [55, 216, 13], [64, 213, 14], [73, 208, 15], [81, 203, 15], [88, 197, 15], [95, 189, 12]]) s += `${x},${y} ${x + 1.4},${y + k / 2} ${x + 1},${y + k + 1} 2.5 .5;`; fill(c, INK, s);
  if (j <= 5) { fill(c, PALE, spl('26,226! 40,232 64,230 88,218! 76,232 54,238 36,236!')); s = ''; for (const [x, y] of [[36, 230], [45, 231], [54, 231], [63, 229], [72, 226]]) s += `${x},${y} ${x},${y + 4} ${x},${y + 8} 2 .5;`; fill(c, INK, s) }
  fill(c, INK, `104,176 114,170 113,158 4 .4; 108,196 118,186 120,172 3.6 .4`);
}
function oddHead(c, jaw, m) {
  const j = jaw * 22, face = spl(`50,104! 40,120 30,134 32,146! 18,156 2,172 -14,194 -18,214 -10,222 4,216 18,212 30,216! 28,228 20,236 14,240! ${4},${247 + j * .8} ${2},${258 + j} ${16},${264 + j}! ${2},${274 + j} ${-6},${292 + j} ${4},${308 + j} ${28},${314 + j} 58,${306 + j * .8} 90,${280 + j * .4} 114,244 130,196 134,146 130,98!`);
  const hair = spl('100,96! 142,102 152,140 150,184 140,220 120,254 98,276! 102,252 100,232 108,214 98,196 104,170 94,140');
  lit(c, face); key(c, hair, INK, 0);
  fill(c, BONE, '130,112 144,146 142,192 4 .5; 118,116 132,150 132,186 3.4 .5; 140,204 130,232 112,256 3.6 .5; 128,212 120,236 106,254 3 .5');
  // unshaven on principle
  c.save(); c.clip(face); halftone(c, face, [-10, 240, 120, 340], 5, .5, INK, (x, y) => clamp((y - 236 - j * .7 - abs(x - 50) * .1) / 80) * .9 * clamp((x + 4) / 34)); c.restore();
  // hollow cheek, contempt lines, the wrinkle over the nose
  fill(c, INK, `84,190 72,226 88,272 15 .5; 98,196 90,226 98,258 8 .5; 40,212 54,224 58,250 7 .35; 34,170 24,184 20,200 4 .5; 34,152 44,160 54,158 4 .4; 30,160 42,168 54,166 3.4 .4; -12,216 -2,208 8,214 6 .4; 14,210 22,200 34,206 5 .5; ${14},${268 + j} ${28},${272 + j} ${42},${264 + j} 4.4 .5; ${2},${302 + j} ${34},${318 + j} 96,${278 + j * .4} 10 .6; ${14},${284 + j} ${22},${290 + j} ${22},${300 + j} 4 .5; 62,172 76,178 88,172 3 .5; 118,196 116,228 100,262 6 .5`);
  // mouth
  if (jaw > .2) { const o = spl(`12,238! 34,232 58,238 78,254! 74,${270 + j * .8} 52,${268 + j} 28,${262 + j} 10,${254 + j}!`); fill(c, INK, o); c.save(); c.clip(o); fill(c, RED2, spl(`24,${266 + j} 40,${250 + j * .7} 62,${252 + j * .7} 76,${270 + j}`)); c.restore(); fill(c, PALE, spl(`16,${254 + j}! 20,${244 + j}! 24,${255 + j}! 30,${246 + j}! 33,${258 + j}! 40,${250 + j}! 43,${261 + j}! 50,${254 + j}! 52,${265 + j}! 30,${262 + j}!`)); fill(c, PALE, spl('44,233! 56,237! 52,250!')) }
  else if (m === 'pleased') { fill(c, INK, spl('12,240! 34,240 60,242 88,226! 72,250 44,254 18,250!')); fill(c, PALE, spl('54,245! 66,241! 62,250!')) }
  else { fill(c, INK, spl('10,242! 26,234 46,232 66,242 80,262! 62,252 44,246 26,250 14,250!')); fill(c, PALE, spl('40,235! 53,238! 47,249!')) }
  const ear = spl('112,178 116,160 132,152 148,160 148,186 136,212 122,226 114,216 116,200'); key(c, ear, BONE, 2.6, INK); fill(c, INK, '120,172 132,160 142,172 5 .4; 124,206 130,190 138,176 5 .5; 120,216 126,214 132,204 3 .5');
  fill(c, INK, '122,222 118,234 122,244 3 .5; 126,220 128,230 126,240 2.4 .5');
  const b = spl('26,124! 58,120 98,122 138,128 156,132! 157,156 150,160! 118,152 86,155 56,158 30,152!'); key(c, b, RED, 2.4, INK);
  fill(c, INK, '104,126 126,132 154,138 4 .6; 100,154 126,144 152,148 4 .6');
  // one eye painted on, badly, and it is looking at your stall
  if (m === 'laugh' || m === 'pleased') fill(c, BONE, '40,132 54,148 74,134 7 .5; 78,133 92,146 104,134 5 .5');
  else { fill(c, BONE, spl('36,139! 50,134 68,135 82,143! 66,151 48,150')); fill(c, INK, spl('34,140! 50,131 70,132 84,144! 66,140 50,140')); c.fillStyle = INK; c.beginPath(); c.arc(50, 144, 4.6, 0, TAU); c.fill() }
  // one heavy brow, pressed down on the lot
  fill(c, INK, spl('22,124! 34,112 60,112 96,120! 70,122 46,124 30,130!'));
  // the hat somebody sat on
  const brim = spl('8,98! 30,102 70,102 112,92 158,70! 172,72 174,84 156,100 116,116 70,122 30,118 8,112'); key(c, brim, INK, 4.4);
  const crown = spl('44,108! 40,92 32,82! 52,72 56,66! 40,56 34,40! 58,34 64,28! 52,14 50,-2! 84,-6 122,-14 160,-28! 166,-8 162,8! 150,18 146,26! 158,36 160,50! 146,58 140,66! 146,78 146,92! 112,106 74,110'); key(c, crown, INK, 4.4);
  fill(c, RED, spl('38,84! 74,88 112,80 142,66! 146,86! 114,99 76,104 44,101!'));
  fill(c, BONE, '58,68 96,64 138,50 4.4 .5; 60,60 98,56 144,40 2.8 .5; 66,31 104,28 146,14 4.4 .5; 62,22 100,18 148,2 2.8 .5; 42,44 50,52 58,56 3 .5; 58,4 90,0 150,-18 3.4 .5; 56,86 90,88 130,76 0 .5; 20,108 60,114 110,107 3.4 .4; 120,102 146,92 164,80 4 .5; 40,80 46,78 52,76 2.4 .5');
}

// ---------- a gloved hand round a brass handbell. pivot (0,0) = wrist, bell points up (-y)
function handBell(c, odd) {
  key(c, spl('-4,-24! 4,-24! 5,-62! -5,-62!'), INK, 3); key(c, spl('-8,-60 0,-66 8,-60 8,-54 0,-51 -8,-54'), INK, 3);
  const bell = spl('-9,-62! -13,-76 -15,-92 -24,-106 -32,-114! -31,-121 -14,-125 14,-125 31,-121 32,-114! 24,-106 15,-92 13,-76 9,-62! 0,-59');
  key(c, bell, GOLD[2], 5); c.strokeStyle = INK; c.lineWidth = 5; c.stroke(bell); fill(c, GOLD[2], bell); c.save(); c.clip(bell);
  fill(c, GOLD[3], spl('-14,-60! -20,-126! 6,-128! 2,-60!')); fill(c, GOLD[5], '-7,-66 -10,-88 -19,-110 6 .5'); fill(c, GOLD[4], '2,-64 3,-90 4,-116 4 .5');
  fill(c, INK, '10,-60 14,-90 30,-116 9 .5; 6,-64 9,-92 18,-114 4 .5; -26,-109 0,-104 26,-109 3 .5; -12,-74 0,-71 12,-74 2.6 .5'); c.restore();
  const mouth = spl('-31,-119 -14,-126 14,-126 31,-119 14,-113 -14,-113'); fill(c, INK, mouth); c.lineWidth = 2; c.strokeStyle = GOLD[4]; c.stroke(mouth);
  // cuff
  const cuff = spl('-16,14! -19,2 -17,-8! 0,-12 17,-8! 19,2 16,14! 0,18'); key(c, cuff, RED, 3.4, INK); fill(c, INK, '-10,-8 -12,2 -9,14 3 .5; 12,-8 13,2 9,15 4 .5; 5,-9 5,4 3,15 2.6 .5');
  // white glove
  if (odd) { const g = spl('-13,-9! -18,-18 -16,-27 -18,-34! -10,-41 -2,-38 6,-42 14,-37! 18,-30 14,-26 18,-20 13,-9!'); lit(c, g, 1.5, 1.5, 1.9, 2.4); fill(c, INK, '-16,-27 -6,-31 4,-27 3 .4; -16,-19 -6,-23 5,-19 3 .4; 14,-26 8,-29 0,-28 2.4 .4; -8,-10 -9,-15 -6,-20 2.4 .5; 6,-10 7,-15 10,-18 2.4 .5') }
  else { const g = spl('-12,-9! -16,-18 -14,-28 -8,-36! 0,-40 9,-36! 12,-30 10,-26! 22,-32 33,-44! 37,-40 28,-26 16,-16 12,-9!'); lit(c, g, 1.5, 1.5, 1.9, 2.4); fill(c, INK, '-13,-27 -3,-31 8,-28 3 .4; -14,-19 -3,-23 8,-19 3 .4; -7,-10 -8,-15 -5,-19 2.4 .5; 12,-14 20,-20 26,-28 2 .4') }
}

// ---------- live limbs
function limb(c, S, E, T, w0, w1, w2) {
  const n = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], m = hypot(x, y) || 1; return [-y / m, x / m] }, a = n(S, E), b = n(E, T), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = 1 / max(.5, hypot(m[0], m[1]));
  const cr = (E[0] - S[0]) * (T[1] - E[1]) - (E[1] - S[1]) * (T[0] - E[0]) > 0 ? -1 : 1; // which side is the outside of the elbow
  const L = [], R = [], at = (p, k, nn, w) => p.push([k[0] + nn[0] * w, k[1] + nn[1] * w, 0]), mid = (p, r, t) => [lerp(p[0], r[0], t), lerp(p[1], r[1], t)];
  for (const [p, s] of [[L, 1], [R, -1]]) { at(p, S, a, s * w0); at(p, mid(S, E, .5), a, s * (w0 + w1) * .52); const k = cr === s; at(p, E, [m[0] * q, m[1] * q], s * w1 * (k ? 1.25 : .8)); p[p.length - 1][2] = k ? 1 : 0; at(p, mid(E, T, .45), b, s * (w1 + w2) * .54); at(p, T, b, s * w2) }
  L[0][2] = R[0][2] = L[4][2] = R[4][2] = 1; key(c, spl(L.concat(R.reverse())), INK, 4);
  const g = new Path2D(), o = (k, nn, w) => [k[0] + nn[0] * w * cr, k[1] + nn[1] * w * cr];
  for (const [f, wd] of [[.55, 4.4], [.1, 3]]) { const p = o(mid(S, E, .12), a, w0 * f), r = o(mid(S, E, .55), a, w1 * f * 1.3), s = o(mid(S, E, .92), a, w1 * f); wedge(g, ...p, ...r, ...s, wd, .6); const u = o(mid(E, T, .1), b, w1 * f), v = o(mid(E, T, .5), b, w1 * f * 1.2), x = o(mid(E, T, .9), b, w2 * f); wedge(g, ...u, ...v, ...x, wd, .4) }
  c.fillStyle = BONE; c.fill(g);
}
function neck(c, A, B, C, w0, w1, dark) { // from collar A through B to skull C
  const o = [], N = 7, L = [], R = []; for (let i = 0; i <= N; i++) { const t = i / N, u = 1 - t, x = u * u * A[0] + 2 * u * t * B[0] + t * t * C[0], y = u * u * A[1] + 2 * u * t * B[1] + t * t * C[1], dx = 2 * u * (B[0] - A[0]) + 2 * t * (C[0] - B[0]), dy = 2 * u * (B[1] - A[1]) + 2 * t * (C[1] - B[1]), m = hypot(dx, dy) || 1, w = lerp(w0, w1, t); o.push([x, y, -dy / m, dx / m, w]); L.push([x - dy / m * w, y + dx / m * w, 0]); R.push([x + dy / m * w, y - dx / m * w, 0]) }
  L[0][2] = R[0][2] = L[N][2] = R[N][2] = 1; lit(c, spl(L.concat(R.reverse())), 1.5, 2, 2.2, 4);
  // the far side of the neck is in the dark, and the tendons are carved
  const g = new Path2D(); for (const [f, wd] of [[-.72, 9], [-.36, 6], [.02, 4], [.5, 3]]) { const a = o[0], b = o[3], d = o[N], k = p => [p[0] - p[2] * p[4] * f * dark, p[1] - p[3] * p[4] * f * dark]; wedge(g, ...k(a), ...k(b), ...k(d), wd, .5) } c.fillStyle = INK; c.fill(g);
}

const B = { s: 0, h: new Map() };
const jawAt = v => v < .2 ? 0 : v < .65 ? .55 : 1;
function headSprite(who, jaw, m) { const k = who + jaw + m; let s = B.h.get(k); if (!s) { s = sprite(220, 390, B.s, c => (who === 'p' ? pimHead : oddHead)(c, jaw, m), -32, -46); B.h.set(k, s) } return s }
function bake(s = 2) { if (B.s === s) return; B.s = s; B.h.clear(); B.lining = sprite(670, 370, s, drawLining, 145, 322); B.column = sprite(290, 420, s, drawColumn, 50, 272); B.bp = sprite(96, 160, s, c => handBell(c, false), -44, -134); B.bo = sprite(96, 160, s, c => handBell(c, true), -44, -134) }

const PLUME = (sw) => spl(`0,0! 22,-22 ${44 + sw},-26 ${62 + sw},-10 ${64 + sw},12 ${48 + sw},22! ${50 + sw},6 ${40 + sw},-6 22,-4 6,8!`);
function tag(c, x, y, r) { c.save(); c.translate(x, y); c.rotate(r) }

function draw(c, t, { mood = 'idle', talk = 0, gust = 0 } = {}) {
  if (!B.s) bake(2);
  const q = floor(t * 12) / 12, sour = mood === 'sour', laugh = mood === 'laugh', hap = mood === 'pleased';
  const sp = laugh ? 2.4 : hap ? 1.7 : sour ? .45 : 1, amp = sour ? .5 : laugh ? 1.3 : 1;
  const sw = sin(q * 1.55 * sp) * amp, sh = laugh ? sin(q * 22) * 1.6 : 0; // they always lean away from one another
  // who is speaking: they take turns, a clause each
  const who = talk === 'pim' ? 0 : talk === 'odd' ? 1 : talk ? floor(q / 1.1) % 2 : -1, chat = talk ? jawAt(abs(sin(q * 11.3) * .7 + sin(q * 17.7) * .45)) : 0;
  const jp = who === 0 ? chat : laugh ? jawAt(.5 + .5 * sin(q * 19)) : 0, jo = who === 1 ? chat : laugh ? jawAt(.5 + .5 * sin(q * 17 + 2)) : 0;
  c.save(); c.translate(-W, -H);
  const lean = sin(q * .8) * .006 + gust * .01; c.translate(140, 620); c.rotate(lean); c.translate(-140, -620);
  put(c, B.lining);
  // arms: [shoulder, elbow, wrist, phase, tilt, odd?]
  const ring = (ph, f = 5.2) => { const beat = sour ? 0 : sin(q * f * (laugh ? 1.8 : hap ? 1.5 : 1) + ph); return beat };
  const drop = sour ? 1 : 0;
  const arms = [
    [[304, 352], [356, 268], [372, 168], 0, .16, 1], [[312, 356], [392, 338], [404, 262], 2.1, .42, 1],
    [[140, 356], [62, 330], [34, 252], 1.2, -.3, 0], [[128, 376], [48, 420], [-2, 372], 3.4, -.72, 0]];
  const arm = i => { const [S, E, T, ph, tilt, odd] = arms[i], b = ring(ph), side = i < 2 ? 1 : -1;
    const e = [E[0] + b * 3, E[1] + b * 4 + drop * 22], w = [T[0] + b * 9 - drop * side * 6, T[1] + abs(b) * -7 + drop * 74];
    limb(c, S, e, w, 19, 15, 11); const a = tilt + b * .38 + drop * side * 1.5;
    tag(c, w[0], w[1], a); put(c, odd ? B.bo : B.bp);
    const k = clamp(sin(q * 5.2 * (laugh ? 1.8 : hap ? 1.5 : 1) + ph - .9), -1, 1) * (sour ? .1 : 1); // the clapper arrives late
    c.lineWidth = 3; c.strokeStyle = GOLD[4]; c.beginPath(); c.moveTo(0, -112); c.lineTo(k * 17, -130); c.stroke(); c.beginPath(); c.arc(k * 19, -132, 6.4, 0, TAU); c.fillStyle = INK; c.fill(); c.lineWidth = 1.6; c.strokeStyle = BONE; c.stroke();
    if (abs(b) > .8 && !sour) { const d = b > 0 ? 1 : -1; fill(c, INK, `${d * 34},-140 ${d * 44},-128 ${d * 45},-112 4 .5; ${d * 44},-150 ${d * 57},-132 ${d * 57},-110 4.6 .5`) }
    c.restore() };
  arm(0); arm(1);
  // skulls
  const P = [128 - sw * 7 + sh, 292 + abs(sw) * 2, -.1 - sw * .05], O = [262 + sw * 8 - sh, 252 + abs(sw) * 2, .07 + sw * .05 + (sour ? .1 : 0)], K = .86;
  const loc = (F, piv, x, y) => { const X = (x - piv[0]) * K, Y = (y - piv[1]) * K; return [F[0] + X * cos(F[2]) - Y * sin(F[2]), F[1] + X * sin(F[2]) + Y * cos(F[2])] };
  neck(c, [262, 356], [286 + sw * 3, 300], [O[0] + 4, O[1] - 8], 25, 20, 1);
  neck(c, [158, 366], [168 - sw * 3, 324], [P[0] + 6, P[1] - 8], 25, 20, 1);
  put(c, B.column);
  arm(3);
  const face = (F, piv, id, jaw) => { tag(c, F[0], F[1], F[2]); c.scale(K, K); c.translate(-piv[0], -piv[1]);
    if (id === 'p') { tag(c, 128, 84, .1 + sin(q * 2.3) * .05 + gust * .2); const pl = PLUME(sin(q * 2.9) * 5 + gust * 14); key(c, pl, RED, 3.4, BONE); c.lineWidth = 2; c.strokeStyle = INK; c.stroke(pl); c.fillStyle = INK; c.fill(cut('8,0 28,-14 50,-4 3.4 .5')); c.restore() }
    put(c, headSprite(id, jaw, mood)); c.restore() };
  // one blindfold, two liars: the slack between them
  const a = loc(P, PIMPIV, 150, 146), b = loc(O, ODDPIV, 34, 138), d = hypot(a[0] - b[0], a[1] - b[1]), sag = 26 - d * .1 + sin(q * 3.1) * 3 + gust * -14;
  face(P, PIMPIV, 'p', jp); face(O, ODDPIV, 'o', jo);
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag], rb = spl([[a[0], a[1] - 10, 1], [m[0] - 2, m[1] - 10, 0], [b[0], b[1] - 11, 1], [b[0] + 2, b[1] + 11, 1], [m[0] + 2, m[1] + 9, 0], [a[0], a[1] + 9, 1]]); key(c, rb, RED, 2.4, INK);
  c.fillStyle = INK; c.fill(wedge(new Path2D(), a[0], a[1] + 2, m[0], m[1] + 4, b[0], b[1] + 4, 4, .5));
  arm(2);
  c.restore();
}
function bust(c) { }
export default { id: 'pimodd', w: W, h: H, bleed: 380, speech: { x: -226, y: -218, w: 226, h: 196 }, bake, draw, bust, drawSmall() { } };
