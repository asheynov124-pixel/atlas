// THE STALL OPPOSITE. Yours, printed the other way about. Eight seconds behind you and gaining.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, goldGrad, NUM, LAB } from '../ink.js';
import { digit, knuckle } from './hand.js';
import { shelf, plate, lay, block, ratio, rays, jolt, slam, out3 } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// You, as cut paper, behind your plank with your hand on the bottle. ink/paper swap to make the other one.
// local box about 620 x 560, plank top at y = 420, you face left. o.grin: it smiles. o.sweep: bent over a broom
export function keeper(c, ink, paper, o = {}) {
  const kw = o.kw ?? 5;
  // hair: a night's worth, blown behind, held up with a spoon
  key(c, spl('330,54! 368,30 420,34 452,66 462,104! 492,96 524,112 540,144! 566,140 596,158 606,192! 580,178 560,184 548,196! 556,216 548,240 528,252! 530,226 512,210 488,206! 470,236 440,244! 420,200 380,120'), ink, kw, paper);
  key(c, spl('402,20! 414,-16 446,-26 470,-8 474,22 456,44 426,46!'), ink, kw, paper);
  c.lineWidth = 15; c.lineCap = 'round'; c.strokeStyle = paper; c.stroke(spl('386,-22! 440,14 500,40!', false)); c.lineWidth = 7; c.strokeStyle = ink; c.stroke(spl('386,-22! 440,14 500,40!', false)); key(c, spl('372,-44 390,-42 398,-26 392,-10 376,-12 364,-28'), ink, kw * .7, paper);
  // coat and shoulders
  const coat = spl('356,214! 312,232 276,262 262,310 252,372 244,430! 560,430! 552,360 534,296 500,250 452,222!'); key(c, coat, ink, kw, paper);
  c.fillStyle = paper; c.fill(cut('306,262 282,330 276,420 9 .4; 330,250 310,330 306,424 5 .4; 486,262 520,330 530,420 7 .4; 460,250 484,330 490,424 5 .4; 420,250 432,330 430,424 4 .4'));
  // the face, side on: small, sharp, up to something
  const face = spl('402,58! 356,56 326,74 314,104 308,124! 292,146 278,158 276,166 290,172! 292,182 284,188! 292,196 288,204! 296,212 296,224 312,236 344,236 372,222! 380,262 440,258 446,220! 452,160 444,96'); key(c, face, ink, kw, paper);
  if (o.blank !== true) { c.fillStyle = paper; // one eye, cut clean through
    c.fill(spl('304,132! 318,118 340,116 354,128! 340,138 320,140')); c.fillStyle = ink; c.beginPath(); c.ellipse(322, 128, 6, 8, 0, 0, TAU); c.fill(); c.fillStyle = paper; c.fill(cut('300,112 324,94 358,104 6 .5; 398,130 412,122 414,146 5 .5; 402,152 408,162 400,168 4 .5; 350,230 384,214 400,186 5 .5')); }
  if (o.grin) { c.fillStyle = o.red || RED; c.fill(spl('288,190! 312,196 338,190 362,164! 366,190 346,216 316,220 296,214!')); c.fillStyle = ink; c.fill(cut('304,194 304,206 306,218 3 .5; 320,194 321,206 322,220 3 .5; 336,190 339,204 338,216 3 .5; 350,178 354,190 354,204 3 .5')); }
  // scarf, the one red thing you brought
  key(c, spl('342,216! 372,240 420,244 456,222! 470,246 454,270 410,280 364,270 336,246!'), RED, kw * .8, paper); key(c, spl('446,250! 492,262 530,250 574,268! 556,280 562,296! 516,286 474,292 440,274!'), RED, kw * .8, paper); c.fillStyle = ink; c.fill(cut('352,236 400,262 452,246 6 .5; 470,266 510,272 546,266 4 .5'));
}
export function arm(c, ink, paper, kw = 5) { // reaching over the plank to the neck of the bottle
  key(c, spl('300,262! 254,268 214,296 184,318! 176,340 188,356! 232,346 288,346 330,336! 340,300'), ink, kw, paper); c.fillStyle = paper; c.fill(cut('300,276 246,286 200,324 6 .5; 310,326 260,328 206,342 4 .5; 192,318 182,336 190,350 4 .5'));
  for (const p of [[[190, 326, 13], [160, 318, 12], [132, 326, 10], [118, 342, 8]], [[190, 338, 13], [160, 336, 12], [134, 344, 11], [120, 358, 8]], [[192, 348, 12], [166, 352, 11], [144, 360, 10], [130, 372, 7]]]) key(c, digit(p).path(), ink, kw * .8, paper);
}
export function plank(c, ink, paper, w = 620) { key(c, spl(`-40,418! ${w * .4},414 ${w},420! ${w + 4},448! ${w * .5},450 -44,446!`), ink, 5, paper); c.fillStyle = paper; c.fill(cut(`-20,430 140,434 320,428 4 .5; 260,440 420,438 590,434 4 .5; 60,424 120,423 200,424 2.4 .5`)) }
const BOT = '-34,-236! 34,-236! 38,-226 34,-214! 26,-210! 26,-180 34,-160 58,-138 74,-110 78,-76 76,-14 70,-4 60,0! -60,0! -70,-4 -76,-14 -78,-76 -74,-110 -58,-138 -34,-160 -26,-180 -26,-210! -34,-214! -38,-226', INN = '-19,-228! 19,-228! 18,-178 28,-154 50,-132 66,-106 69,-76 67,-20 60,-11! -60,-11! -67,-20 -69,-76 -66,-106 -50,-132 -28,-154 -18,-178';
export function bottle(c, ink, paper, fill = .55, col = RED) { // stands on y = 0. fill 0..1
  key(c, spl(BOT), ink, 5, paper); const inn = spl(INN); c.fillStyle = paper; c.fill(inn); c.save(); c.clip(inn); const y = -11 - fill * 200; c.fillStyle = col; c.fill(spl(`-80,${y}! -40,${y - 9} 0,${y + 3} 40,${y - 7} 80,${y}! 80,0! -80,0!`)); c.fillStyle = ink; c.fill(cut(`-60,${y + 16} -10,${y + 8} 50,${y + 18} 6 .5; -50,${y + 36} 10,${y + 28} 60,${y + 40} 5 .5`)); c.restore(); c.fillStyle = ink; c.fill(cut('-56,-112 -62,-70 -56,-26 5 .4; -26,-242 0,-246 26,-242 5 .5')); for (let i = 1; i < 6; i++) c.fill(cut(`${14},${-11 - i * 28} 30,${-11 - i * 28 + 2} ${i % 2 ? 46 : 54},${-11 - i * 28} 3.4 .4`));
}
export function lantern(c, ink, paper, lit) { c.lineWidth = 5; c.strokeStyle = ink; c.beginPath(); c.moveTo(0, -300); c.lineTo(0, 0); c.stroke(); key(c, spl('-10,-4! 10,-4! 28,20! 32,32! 26,38 32,70 22,96! 28,110! -28,110! -22,96! -32,70 -26,38 -32,32! -28,20!'), ink, 4, paper); c.fillStyle = lit ? GOLD[3] : paper; c.fill(spl('-20,42! 20,42! 24,68 16,92! -16,92! -24,68')); if (lit) { c.fillStyle = PALE; c.fill(spl('0,88! -10,76 0,48! 10,76')) } }
