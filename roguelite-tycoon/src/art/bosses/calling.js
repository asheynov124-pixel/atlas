// THE CALLING-IN. Everybody you owe, in the coats they were owed in, with somebody else's coins where their eyes should be.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, goldGrad, NUM, LAB, commas } from '../ink.js';
import { digit, knuckle, nail } from './hand.js';
import { shelf, plate, lay, block, ratio, rays, jolt, slam, out3, slot, shiver } from './bits.js';
import { kit, px } from '../../ui/kit.js';

function coin(c, x, y, r, rot = 0) { c.save(); c.translate(x, y); c.rotate(rot); c.beginPath(); c.ellipse(0, 0, r, r * .96, 0, 0, TAU); c.lineWidth = r * .42; c.strokeStyle = INK; c.stroke(); c.fillStyle = goldGrad(c, -r, -r * .8, r, r * .8); c.fill(); c.lineWidth = r * .1; c.strokeStyle = GOLD[1]; c.beginPath(); c.arc(0, 0, r * .74, 0, TAU); c.stroke(); c.fillStyle = GOLD[1]; c.fill(spl(`${-r * .3},${-r * .5}! ${r * .2},${-r * .42} ${r * .42},0 ${r * .16},${r * .46} ${-r * .3},${r * .52}! ${r * .02},${r * .16} ${r * .04},${-r * .14}`)); c.restore() }
const HATS = [
  { p: '-150,-196! -96,-216 -92,-262 -78,-304 -40,-334 0,-340 42,-334 80,-304 94,-262 98,-216 152,-198! 120,-176 60,-164 0,-160 -60,-164 -120,-176', b: '-93,-230! -40,-216 0,-212 42,-216 95,-232! 97,-214 40,-198 0,-194 -40,-198 -95,-214!', k: '-74,-240 -70,-290 -34,-318 9 .5; -52,-240 -48,-280 -22,-306 5 .5; -130,-192 -70,-180 0,-176 5 .5' },
  { p: '-136,-190! -100,-206 -90,-218! -96,-300 -108,-400 -100,-424! -40,-436 40,-436 104,-422! 108,-400 94,-300 92,-218! 104,-206 138,-190! 90,-170 0,-160 -90,-170', b: '-92,-252! -40,-240 40,-240 92,-252! 92,-214 40,-200 -40,-200 -90,-214!', k: '-82,-266 -88,-340 -92,-410 9 .5; -60,-262 -64,-340 -68,-416 5 .5; -40,-262 -42,-330 -44,-390 4 .5; -120,-188 -60,-176 0,-172 5 .5' },
  { p: '-168,-184! -120,-214 -96,-246 -60,-276 -10,-292 50,-288 96,-264 116,-226! 150,-206 172,-184! 130,-172 60,-166 -20,-162 -110,-168', b: '-104,-216! -30,-230 50,-232 116,-222! 122,-202 50,-206 -30,-202 -116,-190!', k: '-84,-226 -60,-262 -16,-278 8 .5; -58,-230 -36,-256 0,-268 4 .5; -140,-180 -70,-174 0,-172 5 .5' },
];
// one creditor, seen from in front. chin about y 60, coat runs down to y = 900. hat k 0..2. o.coat false: head only
export function creditor(c, k = 0, o = {}) {
  const kw = o.kw ?? 7, hat = HATS[k % 3];
  if (o.coat !== false) {
    const coat = spl('-120,70! -176,104 -238,150 -268,214 -286,330 -300,520 -320,900! 320,900! 304,520 290,330 270,214 240,150 178,104 122,70! 60,120 0,132 -60,120'); key(c, coat, INK, kw, BONE); c.save(); c.clip(coat); c.fillStyle = BONE;
    c.fill(cut('-196,140 -236,300 -262,560 13 .3; -168,150 -206,330 -226,640 7 .3; -140,170 -170,360 -186,700 5 .3; -238,210 -262,420 -290,720 8 .4; 200,150 240,300 262,520 6 .3; 168,160 190,330 206,560 4 .3; 0,190 -6,480 -4,860 6 .4; -96,240 -110,420 -120,680 5 .4; 100,230 116,420 130,640 4 .4'));
    c.fillStyle = BONE; for (const y of [250, 350, 460, 580]) { c.beginPath(); c.arc(-34, y, 9, 0, TAU); c.fill(); c.beginPath(); c.arc(34, y + 4, 9, 0, TAU); c.fill() } c.restore();
    // lapels like shut doors
    key(c, spl('-118,64! -160,96 -178,130! -96,190 -20,300 0,340! 20,290 96,190 178,130! 160,96 120,64! 60,150 0,190 -60,150'), INK, kw * .7, BONE); c.fillStyle = BONE; c.fill(cut('-150,120 -80,180 -16,280 6 .4; 146,124 84,180 20,270 4 .4'));
  }
  // face: long as a wet week
  const f = spl('-86,-186! -92,-130 -90,-84 -78,-34 -60,18 -42,60 -24,86 0,92 26,86 46,58 64,14 82,-38 92,-88 94,-134 88,-186!'); key(c, f, PALE, kw * .7, INK);
  c.save(); c.clip(f); halftone(c, f, [-100, -200, 100, 96], 8, .42, INK, (x, y) => max(clamp((x - 34) / 50) * .95, clamp((-126 - y) / 40) * 1.2)); c.fillStyle = INK;
  c.fill(cut('-84,-170 -40,-150 90,-168 26 .5; -78,-60 -62,-10 -30,44 11 .4; -58,-50 -50,-6 -30,24 6 .4; 78,-70 58,0 30,50 12 .4; -20,-130 -24,-100 -18,-70 5 .5; 26,-136 30,-110 24,-80 6 .5; -36,62 0,76 36,60 5 .5; -66,-66 -46,-58 -24,-64 5 .5; 26,-64 48,-58 70,-68 6 .5; -72,-52 -52,-46 -34,-50 3.4 .5'));
  c.restore();
  // collar, starched to the ears
  key(c, spl('-124,-6! -100,40 -52,96 -2,146! -20,168 -48,176! -100,136 -140,84!'), PALE, kw * .7, INK); key(c, spl('126,-6! 100,40 54,96 -2,146! 18,170 48,176! 102,136 142,84!'), PALE, kw * .7, INK); c.fillStyle = INK; c.fill(cut('-120,22 -96,70 -44,128 5 .4; 118,30 92,84 40,136 10 .4; 126,50 100,96 52,146 6 .4'));
  key(c, spl('-2,140! -26,150 -30,176 -6,200! 24,178 26,150'), RED, kw * .6, INK); key(c, spl('-6,196! -40,300 -4,350! 34,300!'), RED, kw * .6, INK); c.fillStyle = INK; c.fill(cut('10,206 22,300 0,340 8 .4; -12,150 -4,170 -10,190 4 .5'));
  // moustache or a mouth shut on a number
  if (k % 3 === 0) { key(c, spl('-4,8! -30,2 -56,16 -86,40! -56,40 -30,34 0,26 32,34 60,38 90,36! 58,14 30,2'), INK, 0) } else if (k % 3 === 1) { c.fillStyle = INK; c.fill(cut('-34,34 0,22 38,32 9 .5; -20,46 0,42 20,46 4 .5')) } else { c.fillStyle = INK; c.fill(cut('-40,28 0,40 44,20 10 .5; -44,20 -40,30 -46,38 4 .5')); c.fill(spl('-20,60! 0,54 22,60! 14,110 2,134! -10,110')) }
  // the nose that can smell a till
  key(c, spl('-8,-140! -18,-90 -30,-40 -34,-12 -18,2 4,8 26,0 34,-16 26,-44 20,-92 20,-140!'), PALE, 0); c.fillStyle = INK; c.fill(cut('20,-134 26,-70 34,-16 9 .6; -14,-96 -28,-46 -34,-14 5 .5; 34,-16 26,4 4,10 7 .4; -34,-12 -20,6 0,8 5 .5; -14,-6 -8,-10 -2,-4 4 .5; 12,-6 18,-10 22,-4 4 .5'));
  coin(c, -48, -94, 27, .3); coin(c, 52, -96, 27, -.4);
  // hat
  const h = spl(hat.p); key(c, h, INK, kw, BONE); c.fillStyle = RED; c.fill(spl(hat.b)); c.fillStyle = BONE; c.fill(cut(hat.k));
}
// the hand held out, palm up, for as long as it takes. wrist comes from the top; local box about 420 x 560, wrist at (0,0)
export function palm(c, k = 0) {
  const KW = 6, fold = k * 60;
  const F = [[[70, 250, 34], [96, 306, 33], [118, 372 - fold * .3, 30], [128, 420 - fold * .6, 27], [132, 466 - fold, 20]], [[24, 264, 37], [34, 334, 36], [40, 414 - fold * .3, 33], [40, 472 - fold * .6, 30], [36, 528 - fold, 22]], [[-28, 262, 38], [-36, 336, 37], [-46, 420 - fold * .3, 34], [-54, 480 - fold * .6, 31], [-64, 538 - fold, 23]], [[-78, 244, 37], [-104, 306, 36], [-134, 374 - fold * .3, 33], [-152, 424 - fold * .6, 30], [-168, 474 - fold, 22]]];
  const T = digit([[-62, 90, 52], [-126, 146, 48], [-176, 214, 38], [-200, 262, 34], [-222, 320, 23]]);
  const skin = (D, s) => { const p = D.path(); key(c, p, PALE, KW, INK); c.save(); c.clip(p); const q = new Path2D(); c.fillStyle = INK; D.run(q, .05, .5, s * .92, 13); D.run(q, .5, .8, s * .94, 11); D.run(q, .76, 1, s * .94, 9); c.fill(q); const r = new Path2D(); for (let i = 0; i < 8; i++) D.cut(r, .12 + i * .04, s * 1.1, .16 + i * .04, s * .4, 3.4, 0, 0, .2); c.fill(r); const n = new Path2D(); knuckle(D, n, .47, 4, -1, -.7, .7); knuckle(D, n, .76, 3.4, -1, -.66, .66); D.cut(n, .93, -.4, .95, .4, 2.4, .03); c.fill(n); c.restore() };
  for (const f of F) skin(digit(f), -1);
  const pm = spl('-62,-60! -70,20 -92,80 -112,140 -120,200 -112,262! -70,290 -40,286 -26,300 0,290 24,302 50,290 74,284 104,262! 112,200 104,130 84,60 66,-60!'); 
  skin(T, -1); key(c, pm, PALE, KW, INK); c.save(); c.clip(pm); halftone(c, pm, [-130, -60, 120, 310], 8, .42, INK, (x, y) => max(clamp((x - 40) / 60) * .9, clamp((20 - y) / 80) * .7)); c.fillStyle = INK; c.fill(cut('-84,110 -40,150 -18,276 9 .4; -108,226 -20,196 92,240 7 .5; -100,190 -20,150 86,186 7 .5; -60,120 -20,190 -30,250 4 .5; -40,20 0,34 50,18 4 .5; -44,34 0,48 54,32 3 .5; 20,100 30,140 26,180 3.4 .5')); c.restore();
  c.fillStyle = PALE; c.fill(spl('-98,104! -84,96 -66,110 -70,150 -92,176! -116,168 -110,130')); c.fillStyle = INK; c.fill(cut('-70,96 -50,140 -66,200 6 .5'));
  key(c, spl('-88,-104! -92,-62 -84,-24! -30,-10 40,-10 88,-26! 96,-64 90,-106!'), PALE, KW, INK); c.fillStyle = INK; c.fill(cut('60,-100 72,-60 66,-24 12 .5; -70,-96 -76,-60 -70,-30 4 .5')); c.fillStyle = BONE; c.beginPath(); c.arc(-40, -44, 8, 0, TAU); c.lineWidth = 6; c.strokeStyle = INK; c.stroke(); c.fill();
  key(c, spl('-112,-300! -120,-180 -112,-92! -40,-76 50,-76 114,-94! 126,-180 118,-300!'), INK, KW, BONE); c.fillStyle = BONE; c.fill(cut('-90,-280 -98,-180 -90,-100 8 .4; -64,-280 -70,-190 -64,-110 5 .4; 80,-270 92,-180 86,-110 4 .4')); c.fillStyle = INK; c.fill(spl('-106,-312! 112,-312! 112,-292! -106,-292!'));
}
// a bill that goes on. w wide, falls from (0,0) and folds over the floor
export function bill(c, w, h, rows, seed = 1) {
  const p = spl(`0,0! ${w},-6! ${w + 6},${h * .3} ${w - 8},${h * .62} ${w + 8},${h}! ${w * .5},${h + 12} -6,${h + 2}! 8,${h * .6} -8,${h * .3}`); key(c, p, RED, 5, INK); c.save(); c.clip(p); halftone(c, p, [-10, -10, w + 12, h + 14], 8, .42, INK, (x, y) => clamp((x - w * .8) / (w * .3)) * .8 + clamp((y - h * .8) / (h * .3)) * .5); c.restore();
  const r = rng(seed); block(c, 'YOU OWE', w * .1, h * .035, w * .8, w * .2, PALE, {}); c.fillStyle = PALE; c.fill(cut(`${w * .1},${w * .32} ${w * .5},${w * .33} ${w * .9},${w * .315} 5 .5`));
  for (let i = 0; i < rows; i++) { const y = w * .4 + i * w * .19, n = commas(Math.pow(10, 2 + i * .55) * (1 + r() * 8)), z = w * .115, bw = min(w * .52, ratio(c, n) * z); block(c, n, w * .9 - bw, y, bw, z, PALE); c.fillStyle = PALE; c.fill(cut(`${w * .1},${y + z * .3} ${w * .2},${y + z * .1} ${w * (.26 + r() * .08)},${y + z * .4} 4 .4; ${w * .1},${y + z * .75} ${w * .16},${y + z * .6} ${w * (.2 + r() * .06)},${y + z * .8} 3 .4`)) }
}

// ---------- the queue, as [x, y of the chin, scale, hat, mirrored]; far ones first
const man = (L, k, s) => shelf(`calling.m${k}.${s.toFixed(2)}`, 680, 1380, px(s), c => creditor(c, k), -340, -460);
const hold = (L, s, k) => shelf(`calling.p${k}.${s.toFixed(2)}`, 480, 900, px(s), c => palm(c, k), -250, -314);
const ROW = { p: [[60, 258, .26, 1], [150, 250, .25, 0], [246, 252, .25, 2], [338, 258, .26, 1, 1], [16, 312, .36, 2], [116, 306, .35, 0, 1], [282, 306, .35, 1], [382, 314, .36, 0], [64, 398, .52, 1, 1], [330, 402, .52, 2, 1]],
  l: [[640, 196, .5, 0], [770, 186, .48, 2], [900, 190, .48, 1, 1], [1040, 184, .48, 0, 1], [1180, 190, .48, 1], [1310, 186, .48, 2], [1430, 196, .5, 0], [690, 330, .74, 1], [880, 320, .72, 0, 1], [1240, 322, .72, 2, 1], [1420, 334, .74, 1], [800, 500, 1, 2], [1330, 506, 1, 0, 1]] };
export function poster(c, L, a) {
  const { W, H, land } = L, fx = land ? W / 1440 : W / 390, dy = land ? 0 : (H - 844) * .5 + 44;
  lay(c, plate('calling.g', L, x => { x.fillStyle = BONE; x.fillRect(-12, -12, W + 24, H + 24); const X = land ? W * .74 : W * .5, Y = land ? 420 : 430; x.fillStyle = PALE; x.fill(rays(X, Y, 60, 2200, 30)); halftone(x, null, [0, 0, W, H], land ? 10 : 6.5, .42, DUSK2, (u, v) => clamp((v / H - .42) * 1.4) * .8) }));
  const put1 = ([x, y, s, k, m], q, j = 0) => { c.save(); c.translate(x * fx, y + dy + (1 - q) * 500 * s + j); c.scale(m ? -s : s, s); lay(c, man(L, k, s)); c.restore() };
  const R = ROW[land ? 'l' : 'p'], n = R.length; R.forEach((r, i) => { const q = out3((a - .12 - i * .045) / .2); if (q > 0) put1(r, q, kit.calm ? 0 : sin(a * 2 + i * 1.7) * 1.2) });
  const big = land ? [1072, 420, 1.24, 1] : [200, 462, .74, 1], q = out3((a - .5) / .2); if (q > 0) put1(big, q);
  if (a > .02) { const j = slam(a - .02, .14, 1.4), cx = land ? W * .22 : W / 2, cy = land ? 300 : 120; c.save(); c.translate(cx, cy); c.scale(j, j); c.translate(-cx, -cy);
    lay(c, plate('calling.t', L, x => { if (land) { block(x, 'THE', 52, 74, 112, 54, RED, { f: LAB }); block(x, 'CALLING', 48, 148, W * .375, 236, INK, { back: RED, bx: -8, by: 7, key: 7, kc: BONE }); block(x, 'IN', 48, 412, W * .16, 236, INK, { back: RED, bx: -8, by: 7, key: 7, kc: BONE }) } else { block(x, 'THE', 17, L.top + 8, 62, 30, RED, { f: LAB }); block(x, 'CALLING-IN', 16, L.top + 48, W - 32, 118, INK, { back: RED, bx: -3, by: 4, ls: 2.5, key: 4, kc: BONE }) } })); c.restore() }
  // the bill drops, then the hand comes out
  const u = clamp((a - .72) / .3); if (u > 0) { const bw = land ? 170 : 92, bh = land ? 640 : 400, X = land ? W * .86 : W * .73, Y = land ? 600 : 560 + dy, im = shelf('calling.b', bw + 40, bh + 40, px(), x => bill(x, bw, bh, land ? 14 : 14), -20, -14); const v = u * u * bh; c.save(); c.beginPath(); c.rect(X - 30, Y - 20, bw + 60, v + 20); c.clip(); c.translate(X, Y); c.rotate(.02 * sin(a * 3)); lay(c, im); c.restore() }
  const w = out3((a - .8) / .16); if (w > 0) { const s = land ? .98 : .6, k = sin(a * 7) > .3 ? .5 : 0; c.save(); c.translate((land ? W * .575 : W * .66) + (1 - w) * 160, (land ? 660 : 640 + dy)); c.rotate(land ? 1.2 : 1.12); c.scale(s * (1.3 - .3 * w), s * (1.3 - .3 * w)); lay(c, hold(L, s, k)); c.restore() }
}

// ---------- on the stage: a row of coats. The count is on the hat. They leave from the back; he leaves last.
const SQ = { p: [[218, 268, .2, 0], [262, 256, .19, 2], [306, 262, .19, 0, 1], [350, 256, .19, 2, 1], [384, 266, .2, 1], [228, 314, .26, 2, 1], [284, 304, .25, 0], [374, 312, .26, 0, 1], [240, 372, .33, 0], [386, 374, .34, 2, 1], [226, 442, .37, 2], [384, 446, .4, 0, 1], [262, 470, .4, 0]],
  l: [[900, 176, .4, 0], [984, 164, .38, 2], [1070, 170, .38, 0, 1], [1290, 164, .38, 2, 1], [1390, 176, .4, 0], [930, 262, .52, 2, 1], [1050, 246, .5, 1], [1330, 250, .5, 0, 1], [1420, 270, .54, 2], [960, 372, .68, 0], [1396, 376, .7, 2, 1], [1060, 392, .62, 2], [1310, 392, .62, 0, 1]] };
export function stage(c, L, t, b, m) {
  const S = slot(L), land = L.land, n = (b.data && b.data.left) ?? 8, R = SQ[land ? 'l' : 'p'], fx = land ? L.W / 1440 : 1, oy = land ? 0 : S.py - 650 + (S.top - 156) * .5, warn = b.warn ? 1 : 0;
  c.save(); c.beginPath(); c.rect(S.x0 - 30 * S.k, land ? 0 : S.top, L.W, S.py); c.clip();
  const put1 = ([x, y, s, k, f], q, i) => { if (q <= .01) return; const lean = m.hit * (i % 2 ? .05 : -.05), j = floor((t * 1.3 + i * .41) % 3) === 0 ? 2 : 0; c.save(); c.translate(x * fx + (1 - q) * 320 * S.k, y + oy + j * s * 2); c.rotate(lean + (1 - q) * .1); c.scale(f ? -s : s, s); lay(c, man(L, k, s)); c.restore() };
  R.forEach((r, i) => put1(r, m.ease('q' + i, i >= R.length - (n - 1) ? m.in : 0, 5), i));
  const big = land ? [1190, 344, .74, 1] : [322, 398, .46, 1]; if (n > 0) { put1(big, m.in, 99); const [x, y, s] = big, q = m.in, h = 118 * s * (1 + m.hit * .25), w = min(150 * s, ratio(c, String(n)) * h); if (q > .9) { c.save(); c.translate(x * fx + 2 * s, y + oy - 332 * s); c.scale(1 + m.hit * .2, 1 + m.hit * .2); const im = shelf('calling.n' + n, w + 24, h + 24, px(1.2), z => block(z, String(n), 0, 0, w, h, PALE), -12, -12); c.translate(-w / 2, -h / 2); lay(c, im); c.restore() } }
  c.restore();
}
