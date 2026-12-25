// THE GLUT. All your best stock coming home at once, up the sand, with its mouth open.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, NUM, LAB } from '../ink.js';
import { shelf, plate, lay, block, ratio, rays, face, crate, good, smallStall, jolt, slam, out3, slot, shiver } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// the maw: a great packing case that has learned to swallow. local box 640 x 560. gape 0..1
const TONGUE = '150,300! 180,262 260,250 352,262! 400,292 392,352 398,420 372,492 330,566 270,600 210,586 168,540! 186,480 158,420 146,360';
const TCUT = ['262,300 250,430 262,570 10 .4; 206,320 196,420 210,530 5 .4; 320,320 330,430 306,530 6 .4', '168,350 166,400 184,452 6 .5; 190,520 196,560 226,576 5 .5'];
function lick(c, T) { const p = spl(T.p || TONGUE), b = T.b || [140, 250, 410, 600]; key(c, p, RED, 7, INK); c.save(); c.clip(p); halftone(c, p, b, 10, .42, INK, T.f || ((x, y) => max(clamp((x - 320) / 70) * .95, clamp((372 - y) / 60) * .9))); c.fillStyle = INK; c.fill(cut(T.k || TCUT[0])); c.fillStyle = BONE; c.fill(cut(T.h || TCUT[1])); c.restore() }
export function maw(c, gape = .6, tongue = {}) {
  const G = gape * 92;
  // its throat
  key(c, spl(`48,250! 90,${190 - G * .3} 300,${170 - G * .3} 560,${180 - G * .4}! 584,300! 440,372! 60,344!`), INK, 6, INK);
  // lower jaw
  const q = [[36, 322], [440, 352], [428, 566], [62, 540]], sd = [[440, 352], [592, 280], [574, 476], [428, 566]];
  const L = (u, v) => [lerp(lerp(q[0][0], q[1][0], u), lerp(q[3][0], q[2][0], u), v), lerp(lerp(q[0][1], q[1][1], u), lerp(q[3][1], q[2][1], u), v)];
  const hull = spl('36,322! 440,352! 592,280! 574,476! 428,566! 62,540!'); c.lineJoin = 'round'; c.lineWidth = 16; c.strokeStyle = INK; c.stroke(hull);
  face(c, sd, 4, INK, BONE, 4, { kw: 4, out: false }); face(c, q, 4, BONE, INK, 9, { kw: 5, out: false, grain: 2 });
  // broken boards standing up along the lip
  key(c, spl('28,328! 40,268! 56,296! 74,246! 92,304! 112,284! 128,328! 140,340! 30,338!'), PALE, 5, INK); key(c, spl('404,358! 398,300! 418,318! 434,262! 452,316! 474,292! 482,326! 506,276! 516,312! 540,262! 552,292! 598,280! 594,300! 444,372!'), PALE, 5, INK);
  c.fillStyle = INK; c.fill(cut('48,330 44,300 42,284 4 .4; 78,334 78,296 76,264 5 .4; 112,334 112,312 112,298 4 .4; 432,350 434,310 434,280 5 .4; 470,346 474,322 474,304 4 .4; 508,330 508,304 506,290 4 .4; 540,314 542,290 540,274 4 .4'));
  if (tongue) lick(c, tongue);
  // upper jaw, on a hinge at the back right
  c.save(); c.translate(590, 200); c.rotate(-.02 - gape * .1); c.translate(-590, -200 - G * .24);
  const f = [[18, 118], [452, 84], [458, 184], [30, 214]], tp = [[150, 24], [560, 2], [452, 84], [18, 118]], rs = [[452, 84], [560, 2], [572, 100], [458, 184]];
  c.lineWidth = 16; c.strokeStyle = INK; c.stroke(spl('18,118! 150,24! 560,2! 572,100! 458,184! 30,214!'));
  // teeth: lath ends and nails
  key(c, spl('26,196! 30,248! 50,226! 66,282! 86,232! 104,252! 122,222! 140,290! 164,228! 186,244! 202,218! 224,268! 246,222! 268,246! 288,214! 306,276! 330,214! 352,240! 368,206! 392,262! 412,206! 432,228! 446,196! 470,232! 484,176! 508,206! 520,150! 548,170! 574,96! 458,150!'), PALE, 5, INK);
  c.fillStyle = INK; c.fill(cut('64,212 68,240 66,266 5 .4; 138,214 142,246 140,274 5 .4; 222,210 226,240 224,256 5 .4; 304,206 308,240 306,262 5 .4; 390,200 392,230 392,250 5 .4; 470,190 474,210 470,222 4 .4'));
  face(c, tp, 4, DUSK, INK, 21, { kw: 4, out: false, nails: false }); face(c, rs, 2, INK, BONE, 14, { kw: 4, out: false }); face(c, f, 3, BONE, INK, 30, { kw: 5, out: false, grain: 2 });
  // eyes: two hand-holes with something looking out of them. brows: boards nailed on by somebody frightened
  for (const [x, y, w, h, s] of [[132, 168, 54, 25, 1], [338, 149, 42, 21, .8]]) { const e = spl(`${x - w},${y + 4}! ${x - w * .5},${y - h} ${x + w * .5},${y - h - 2} ${x + w},${y - 6}! ${x + w * .5},${y + h} ${x - w * .5},${y + h + 2}`); key(c, e, INK, 4, INK); c.save(); c.clip(e);
    c.fillStyle = PALE; c.fill(spl(`${x - 34 * s},${y + 9}! ${x - 8 * s},${y - 2} ${x + 32 * s},${y + 1}! ${x + 14 * s},${y + 14} ${x - 12 * s},${y + 17}`)); c.fillStyle = RED; c.fill(spl(`${x - 12 * s},${y + 1}! ${x + 6 * s},${y - 2}! ${x + 7 * s},${y + 14}! ${x - 6 * s},${y + 16}!`)); c.fillStyle = INK; c.fill(spl(`${x - 5 * s},${y}! ${x + 1 * s},${y - 1}! ${x + 2 * s},${y + 15}! ${x - 1 * s},${y + 16}!`)); c.restore() }
  c.save(); c.translate(134, 122); c.rotate(.2); face(c, [[-74, -17], [72, -13], [70, 15], [-70, 17]], 1, PALE, INK, 3, { kw: 5, nails: false, grain: 2 }); c.fillStyle = INK; for (const x of [-56, 54]) { c.beginPath(); c.arc(x, 0, 5, 0, TAU); c.fill() } c.restore();
  c.save(); c.translate(338, 103); c.rotate(-.3); face(c, [[-62, -14], [66, -15], [62, 15], [-64, 14]], 1, PALE, INK, 5, { kw: 5, nails: false, grain: 2 }); c.fillStyle = INK; for (const x of [-46, 46]) { c.beginPath(); c.arc(x, 0, 5, 0, TAU); c.fill() } c.restore();
  c.restore();
}

// ---------- the slide. crates as [x, y, scale, turn, kind, mark, mirrored], feet at y, in the maw's own space
const MARKS = ['MORE', 'SAME', 'YOURS', 'AGAIN', '1,000', 'BEST', 'HERE', 'FREE'];
const BACK = [[560, -330, 1.7, .3, 0, 4, 0], [240, -360, 1.5, -.35, 1, 1, 1], [420, -250, 1.9, .16, 1, 3, 0], [90, -230, 1.35, .42, 2, 2, 0], [690, -170, 1.9, -.2, 2, 5, 0], [270, -170, 1.7, -.1, 0, 0, 0], [500, -90, 2, .2, 1, 6, 0], [64, -40, 1.5, -.3, 1, 7, 1], [330, 0, 1.9, .06, 2, 4, 0], [660, 60, 2, .34, 0, 1, 0], [-60, 60, 1.6, .24, 0, 3, 0], [150, 70, 1.7, -.2, 0, 2, 0], [500, 50, 1.6, -.12, 0, 0, 0]];
const SIDE = [[690, 300, 1.9, -.14, 1, 5, 0], [600, 470, 1.7, .2, 0, 3, 0], [-110, 260, 1.5, -.22, 2, 0, 0], [-130, 420, 1.6, .16, 1, 6, 0], [720, 520, 1.8, -.24, 2, 7, 0]];
const FOOT = [[-120, 590, 1.5, -.12, 0, 1, 0], [470, 640, 1.5, .18, 1, 2, 0], [640, 660, 1.7, -.08, 0, 4, 0], [-20, 680, 1.3, .3, 2, 5, 0]];
const heap = (c, H, ware, d = 0) => { for (const [x, y, s, r, k, m, f] of H) { c.save(); c.translate(x, y); c.rotate(r); c.scale(f ? -s : s, s); if (f) { crate(c, k, '', {}) } else crate(c, k, ware && m % 2 ? (q => { q.scale(.5, .5); q.translate(-50, -50); ware(q) }) : MARKS[m], {}); c.restore() } };
const GOODS = [[180, 330, .9, .3, 0], [330, 420, .9, -.5, 1], [230, 470, 1, .9, 2], [300, 560, .95, -.9, 0], [180, 590, 1, .4, 1]];
let WARE = null; export const setWare = f => { WARE = f };
// ---------- poster
const LAND = { p: '150,300! 180,262 260,250 352,262! 400,292 392,352 396,420 398,500 436,590 540,664 700,706 900,716! 900,960! -1000,960! -1000,800! -800,772 -640,744 -420,722 -200,728 -30,700 90,640 152,560 176,480 158,420 146,360', b: [-1000, 250, 900, 900], f: (x, y) => max(clamp((372 - y) / 60) * .9, clamp((y - 676 - abs(x - 200) * .06) / 130) * .8), k: '262,300 268,520 120,690 14 .4; 206,320 206,500 80,650 7 .4; 330,320 330,520 420,690 9 .4; 300,560 270,680 200,800 9 .5; 130,650 -60,760 -420,750 12 .4; 40,700 -160,760 -520,748 7 .4; 420,620 520,720 760,750 9 .5; -200,790 60,770 180,720 8 .5', h: '168,350 166,400 184,452 6 .5; 168,560 120,660 0,712 8 .5; -140,740 -330,734 -560,752 6 .5; 440,620 520,690 690,722 6 .5' };
const PORT = { p: '150,300! 180,262 260,250 352,262! 400,292 392,352 398,420 392,520 420,640 520,760 700,860! 700,1100! -200,1100! -200,860! -60,800 60,700 150,600! 176,500 158,420 146,360', b: [-200, 250, 700, 1100], f: (x, y) => max(clamp((372 - y) / 60) * .9, clamp((y - 700) / 260) * .7), k: '262,300 250,500 180,860 14 .4; 206,320 196,520 40,780 7 .4; 320,320 330,560 420,800 9 .4; 280,620 270,760 240,900 9 .5; 380,660 460,800 580,880 8 .5; 120,720 40,800 -90,850 8 .5', h: '168,350 166,400 184,452 6 .5; 150,640 90,720 -20,790 8 .5; 404,600 440,690 520,770 7 .5' };
export function poster(c, L, a) {
  const { W, H, land } = L, s = land ? .85 : .62, ox = land ? W * .575 : W * .5 - 246 * s, oy = land ? 176 : H * .415;
  lay(c, plate('glut.g', L, x => { x.fillStyle = BONE; x.fillRect(-12, -12, W + 24, H + 24); x.fillStyle = PALE; x.fill(rays(ox + 250 * s, oy + 150 * s, 100, 2000, 26)); x.fillStyle = DUSK2; halftone(x, null, [0, 0, W, H], land ? 9 : 6, .42, DUSK2, (X, Y) => clamp((X / W - .45) * 1.1 + (Y / H - .5) * .4) * .7) }));
  const at = (id, w, h, bx, by, d, draw) => { const q = a - d; if (q <= 0) return; const im = shelf('glut.' + id, w, h, px(s), draw, bx, by), e = min(1, q / .22), f = 1 - e * e, b = q > .22 ? Math.exp(-(q - .22) * 12) * sin((q - .22) * 40) * 8 : 0; c.save(); c.translate(ox + f * 620 * s, oy - f * 700 * s + b * s); c.scale(s, s); lay(c, im); c.restore() };
  const th = land ? 258 : 176; // the name, about to be buried
  if (a > 0) { const j = slam(a, .14, 1.5); c.save(); c.translate(land ? W * .24 : W / 2, land ? 180 : 150); c.scale(j, j); c.translate(land ? -W * .24 : -W / 2, land ? -180 : -150);
    lay(c, plate('glut.t', L, x => { if (land) { block(x, 'THE', 52, 52, 118, 56, RED, { f: LAB }); block(x, 'GLUT', 48, 124, W * .44, th, INK, { back: RED, bx: -9, by: 8 }) } else { block(x, 'THE', 18, L.top + 14, 66, 32, RED, { f: LAB }); block(x, 'GLUT', 16, L.top + 56, W - 34, th, INK, { back: RED, bx: -5, by: 5 }) } })); c.restore() }
  const back = land ? BACK : BACK.filter(q => q[1] > -140), T = land ? LAND : PORT, bx = land ? -1010 : -260, bw = land ? 2010 : 1080;
  at('b', bw, 1000, bx, -640, .22, x => heap(x, back, WARE)); at('s', bw, 700, bx, 40, .34, x => heap(x, SIDE, WARE)); at('m', bw, 1200, bx, -80, .46, x => maw(x, .8, T)); 
  at('f', bw, 560, bx, 330, .58, x => { heap(x, land ? FOOT.slice(1, 3) : [], WARE); for (const [X, Y, S, r, k] of GOODS.concat(land ? [[40, 660, 1.1, 1.2, 0], [-150, 700, 1, -.6, 1], [-330, 700, 1.1, 1.9, 2]] : [[330, 700, 1.1, .7, 2], [130, 740, 1.1, -1.1, 0], [450, 800, 1.1, .5, 1]])) { x.save(); x.translate(X, Y); x.rotate(r); x.scale(S, S); good(x, k); x.restore() } });
  // and you, in the way
  const e = out3(a / .2); c.save(); c.translate(land ? W * .13 : W * .28, land ? H * .885 : H * .93); const z = land ? 1.25 : .85; c.scale(z, z); if (a > .5) c.rotate(sin(a * 30) * .03 * Math.exp(-(a - .5) * 2)); lay(c, shelf('glut.you', 190, 180, px(z), x => smallStall(x, INK, BONE), -90, -160)); c.restore();
}

// ---------- on the stage: it climbs. The colder your price, the taller it stands.
export function stage(c, L, t, b, m) {
  const S = slot(L), land = L.land, s = land ? .72 : .335, heat = m.ease('heat', (b.data && b.data.heat) || 0, 5), u = Math.sqrt(clamp(heat / 16)), breath = sin(t * 2.2) * 5 * s, lo = S.yard - (land ? 238 : 100), hi = S.top + (land ? 6 : 14);
  const x = S.x1 - (land ? 616 : 596) * s, y = lerp(lo, hi, u) + (1 - m.in) * 500 * s + breath - m.hit * 26 * s;
  c.save(); c.translate(x + shiver(t, m.hit * 3), y); c.scale(s, s * (1 + m.hit * .05));
  lay(c, shelf('glut.sb', 1100, 1500, px(s), q => heap(q, [[600, 520, 1.9, .2, 0, 3, 0], [420, 560, 1.8, -.1, 1, 1, 0], [180, 600, 1.8, .12, 2, 0, 0], [700, 660, 1.9, -.2, 1, 5, 0], [40, 700, 1.7, -.16, 0, 7, 0], [330, 740, 1.9, .06, 0, 4, 0], [560, 820, 2, -.1, 2, 2, 0], [150, 860, 1.9, .2, 1, 6, 0], [720, 960, 2, .1, 0, 0, 0], [380, 1010, 2, -.14, 1, 3, 0], [20, 1020, 1.9, .1, 2, 1, 0]], WARE), -200, 200));
  const g = m.hit > .35 ? 2 : m.hit > .08 || sin(t * .9) > .93 ? 1 : 0; lay(c, shelf('glut.sm' + g, 900, 900, px(s), q => maw(q, [.12, .45, .9][g]), -120, -120)); c.restore();
  // what it is about to eat next
  if (m.hit > 0) { const v = 1 - m.hit; c.save(); c.translate(lerp(S.x0 + 20 * S.k, x + 230 * s, v), lerp(S.top + 40, y + 300 * s, v * v)); c.rotate(v * 5); const z = s * 1.2 * (1 - v * .4); c.scale(z, z); lay(c, shelf('glut.sc', 260, 240, px(s * 1.2), q => crate(q, 0, 'MORE', {}), -130, -170)); c.restore() }
}
