// THE STALL OPPOSITE. Yours, printed the other way about. Eight seconds behind you and gaining.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, rng, floor, spl, wedge, cut, key, halftone, goldGrad, NUM, LAB } from '../ink.js';
import { digit, knuckle } from './hand.js';
import { shelf, plate, lay, block, ratio, rays, jolt, slam, out3, slot, shiver } from './bits.js';
import { kit, px } from '../../ui/kit.js';

// You, as cut paper, both hands flat on your own plank. ink/paper swap to make the other one.
// local box 620 x 460, plank top at y = 420, centre x = 310. o.look: it has eyes and it has found you
export function keeper(c, ink, paper, o = {}) {
  const kw = o.kw ?? 5;
  // scarf tail, always blowing the way the wind isn't
  key(c, spl('352,232! 410,216 452,236 500,214 560,196 604,206! 582,222 596,242! 548,244 502,264 446,280 396,268 350,276!'), RED, kw, paper); c.fillStyle = ink; c.fill(cut('376,250 440,256 540,222 6 .5; 420,232 470,238 520,218 4 .5'));
  // coat: shoulders up round the ears, arms straight down to the wood
  key(c, spl('310,214! 262,222 214,238 176,266 150,306 128,356 104,398 92,424! 168,430! 184,392 206,356! 214,392 212,434! 408,434! 406,392 414,356! 436,392 452,430! 528,424! 516,398 492,356 470,306 444,266 406,238 358,222'), ink, kw, paper);
  c.fillStyle = paper; c.fill(cut('206,356 214,316 232,288 8 .8; 414,356 406,316 388,288 8 .8; 172,300 148,350 126,410 6 .5; 190,300 172,344 156,404 3.4 .5; 456,316 478,360 496,410 5 .5; 310,290 308,360 312,430 4 .5; 268,300 258,360 256,428 4 .5; 352,300 364,360 364,428 4 .5'));
  for (const y of [318, 356, 396]) { c.beginPath(); c.arc(290, y, 5, 0, TAU); c.fill() }
  // hands, spread
  for (const s of [1, -1]) { c.save(); c.translate(310, 0); c.scale(s, 1); for (const f of [[[-196, 414, 13], [-222, 424, 12], [-240, 436, 9]], [[-188, 418, 13], [-206, 434, 12], [-216, 452, 9]], [[-174, 420, 13], [-182, 438, 12], [-186, 458, 9]], [[-158, 420, 12], [-158, 438, 11], [-156, 456, 8]], [[-150, 412, 12], [-134, 424, 11], [-124, 434, 8]]]) key(c, digit(f).path(new Path2D(), .8), ink, kw * .8, paper); c.fillStyle = ink; c.beginPath(); c.ellipse(-172, 414, 27, 14, 0, 0, TAU); c.fill(); c.restore() }
  // hair and head as one shape: a night's worth of wind in it
  key(c, spl('236,136! 214,132 196,140 180,132! 190,116 208,108! 192,98 176,98 162,84! 186,78 206,80! 196,58 200,40 192,20! 216,28 232,42! 238,20 256,4 270,-14! 280,4 282,18! 300,0 326,-6 350,-26! 352,-4 348,12! 370,8 392,14 414,6! 404,28 390,40! 412,48 428,62 450,62! 436,80 414,86! 424,100 422,116 434,132! 410,130 392,128! 390,168 370,206 344,226 310,234 276,226 250,206 238,176'), ink, kw, paper);
  c.fillStyle = paper; c.fill(cut('212,58 236,66 252,86 5 .5; 256,26 270,48 272,70 5 .5; 340,10 330,36 332,58 5 .5; 404,34 380,54 368,78 5 .5; 200,92 226,96 240,108 4 .5; 424,72 396,84 384,104 4 .5; 300,14 300,40 304,60 3.4 .5; 186,122 210,120 232,126 3.4 .5'));
  if (o.look) { // the only difference
    const ey = o.shut ? 1.4 : 12; for (const x of [276, 344]) { c.fillStyle = paper; c.beginPath(); c.ellipse(x, 132, 17, ey, 0, 0, TAU); c.fill(); if (!o.shut) { c.fillStyle = ink; c.beginPath(); c.arc(x + (o.gx || 0) * 7, 133 + (o.gy || 0) * 4, 4.6, 0, TAU); c.fill() } }
    c.fillStyle = paper; c.fill(spl('250,162! 278,184 310,190 342,184 370,162! 366,194 340,216 310,220 280,216 254,194')); c.fillStyle = ink; c.fill(cut('272,176 274,196 276,212 3 .5; 290,182 291,202 292,218 3 .5; 310,184 310,204 310,220 3 .5; 330,182 329,202 328,218 3 .5; 348,176 346,196 344,212 3 .5; 256,186 310,206 364,186 3 .5')) }
  else { c.fillStyle = paper; c.fill(cut('250,150 256,186 280,214 5 .4; 240,110 238,134 244,160 3.4 .5')) }
  // scarf round the neck
  key(c, spl('238,204! 262,226 310,236 358,226 384,204! 398,228 384,256 346,272 310,276 270,272 236,254 226,228'), RED, kw, paper); c.fillStyle = ink; c.fill(cut('244,226 300,254 380,226 6 .5; 262,256 310,266 352,256 4 .5; 350,234 366,250 352,268 5 .5'));
}
export function plank(c, ink, paper, w = 620) { key(c, spl(`-40,418! ${w * .4},414 ${w},420! ${w + 4},448! ${w * .5},450 -44,446!`), ink, 5, paper); c.fillStyle = paper; c.fill(cut(`-20,430 140,434 320,428 4 .5; 260,440 420,438 590,434 4 .5; 60,424 120,423 200,424 2.4 .5`)) }
const BOT = '-34,-236! 34,-236! 38,-226 34,-214! 26,-210! 26,-180 34,-160 58,-138 74,-110 78,-76 76,-14 70,-4 60,0! -60,0! -70,-4 -76,-14 -78,-76 -74,-110 -58,-138 -34,-160 -26,-180 -26,-210! -34,-214! -38,-226', INN = '-19,-228! 19,-228! 18,-178 28,-154 50,-132 66,-106 69,-76 67,-20 60,-11! -60,-11! -67,-20 -69,-76 -66,-106 -50,-132 -28,-154 -18,-178';
export function bottle(c, ink, paper, fill = .55, col = RED) { // stands on y = 0. fill 0..1
  key(c, spl(BOT), ink, 5, paper); const inn = spl(INN); c.fillStyle = paper; c.fill(inn); c.save(); c.clip(inn); const y = -11 - fill * 200; c.fillStyle = col; c.fill(spl(`-80,${y}! -40,${y - 9} 0,${y + 3} 40,${y - 7} 80,${y}! 80,0! -80,0!`)); c.fillStyle = ink; c.fill(cut(`-60,${y + 16} -10,${y + 8} 50,${y + 18} 6 .5; -50,${y + 36} 10,${y + 28} 60,${y + 40} 5 .5`)); c.restore(); c.fillStyle = ink; c.fill(cut('-56,-112 -62,-70 -56,-26 5 .4; -26,-242 0,-246 26,-242 5 .5')); for (let i = 1; i < 6; i++) c.fill(cut(`${14},${-11 - i * 28} 30,${-11 - i * 28 + 2} ${i % 2 ? 46 : 54},${-11 - i * 28} 3.4 .4`));
}
export function lantern(c, ink, paper, lit) { c.lineWidth = 5; c.strokeStyle = ink; c.beginPath(); c.moveTo(0, -300); c.lineTo(0, 0); c.stroke(); key(c, spl('-10,-4! 10,-4! 28,20! 32,32! 26,38 32,70 22,96! 28,110! -28,110! -22,96! -32,70 -26,38 -32,32! -28,20!'), ink, 4, paper); c.fillStyle = lit ? GOLD[3] : paper; c.fill(spl('-20,42! 20,42! 24,68 16,92! -16,92! -24,68')); if (lit) { c.fillStyle = PALE; c.fill(spl('0,88! -10,76 0,48! 10,76')) } }

// one whole stall: plank, trestles, bottle, lantern. local box 760 x 700, plank top 420
export function stall(c, ink, paper, o = {}) {
  key(c, spl('20,440! 70,440! 54,700! 8,700!'), ink, 5, paper); key(c, spl('610,440! 660,440! 684,700! 636,700!'), ink, 5, paper);
  keeper(c, ink, paper, o); plank(c, ink, paper, 700);
  for (const s of [1, -1]) { c.save(); c.translate(310, 0); c.scale(s, 1); for (const f of [[[-196, 412, 13], [-222, 422, 12], [-240, 436, 9]], [[-186, 414, 13], [-206, 432, 12], [-216, 454, 9]], [[-172, 414, 13], [-182, 436, 12], [-186, 460, 9]], [[-158, 414, 12], [-158, 436, 11], [-156, 456, 8]]]) key(c, digit(f).path(new Path2D(), .8), ink, 4, paper); c.fillStyle = ink; c.beginPath(); c.ellipse(-172, 408, 30, 13, 0, 0, TAU); c.fill(); c.restore() }
  c.save(); c.translate(4, 418); c.scale(.78, .78); bottle(c, ink, paper, o.fill ?? .6); c.restore(); c.save(); c.translate(640, 160); lantern(c, ink, paper, o.lit); c.restore();
}
const st = (L, k, s, o) => shelf(`opp.${k}.${s.toFixed(2)}`, 900, 860, px(s), c => stall(c, k[0] === 'a' ? INK : BONE, k[0] === 'a' ? BONE : INK, o), -100, -150);
export function poster(c, L, a) {
  const { W, H, land } = L, my = H * .5, mx = W * .5;
  const q = out3((a - .34) / .16);
  lay(c, plate('opp.a', L, x => { x.fillStyle = BONE; x.fillRect(-12, -12, W + 24, H + 24); const X = land ? W * .26 : W / 2, Y = land ? 330 : my * .62; x.fillStyle = PALE; x.fill(rays(X, Y, 40, 1900, 28)); x.fillStyle = INK;
    if (land) { halftone(x, null, [0, H * .62, mx, H * .88], 11, .42, DUSK2, (u, v) => clamp((v / H - .62) / .24) * .8); x.fillRect(-12, H * .86, W, H * .2); block(x, 'THE STALL', 48, 44, mx - 110, 122, INK, { back: RED, bx: -7, by: 7 }) }
    else { halftone(x, null, [0, my - 90, W, my], 7, .42, DUSK2, (u, v) => clamp((v - my + 90) / 90) * .8); block(x, 'THE STALL', 18, L.top + 14, W - 36, 74, INK, { back: RED, bx: -4, by: 4 }) } }));
  // you
  if (a > .05) { const j = slam(a - .05, .14, 1.3), s = land ? .8 : .5; c.save(); if (land) c.translate(W * .25, H * .86); else c.translate(W / 2, my + 2); c.scale(j, j); c.translate(-330 * s, -(land ? 700 : 500) * s); c.scale(s, s); if (!land) { c.beginPath(); c.rect(-300, -300, 1400, 800); c.clip() } lay(c, st(L, 'a', s, { lit: true, fill: .62 })); c.restore() }
  // and then the page folds and there you are again
  if (q > 0) { const p = plate('opp.b', L, x => { const X = land ? W * .75 : W / 2, Y = land ? 330 : H - (my * .62); x.fillStyle = INK; x.save(); x.beginPath(); land ? x.rect(mx, -12, mx + 12, H + 24) : x.rect(-12, my, W + 24, my + 12); x.clip(); x.fillRect(-12, -12, W + 24, H + 24); x.fillStyle = '#241E1A'; x.fill(rays(X, Y, 40, 1900, 28)); x.fillStyle = BONE;
      if (land) { halftone(x, null, [mx, H * .62, W, H * .88], 11, .42, '#5A5047', (u, v) => clamp((v / H - .62) / .24) * .8); x.fillStyle = BONE; x.fillRect(mx, H * .86, mx + 12, H * .2); block(x, 'OPPOSITE', mx + 62, 44, mx - 110, 122, BONE, { back: RED, bx: 7, by: 7 }) }
      else { halftone(x, null, [0, my, W, my + 90], 7, .42, '#5A5047', (u, v) => clamp((my + 90 - v) / 90) * .8); block(x, 'OPPOSITE', 18, H - L.bot - 100, W - 36, 84, BONE, { back: RED, bx: 4, by: 4 }) } x.restore() });
    c.save(); if (land) { c.translate(mx, 0); c.scale(q, 1); c.translate(-mx, 0) } else { c.translate(0, my); c.scale(1, q); c.translate(0, -my) } lay(c, p);
    const s = land ? .8 : .5, k = a > 1.15 ? 'b1' : 'b0', o = { lit: true, look: a > 1.15, fill: .9 };
    if (land) { c.translate(W * .75, H * .86); c.scale(-1, 1); c.translate(-330 * s, -700 * s) } else { c.translate(W / 2, my - 2); c.scale(-1, -1); c.translate(-330 * s, -500 * s) } c.scale(s, s); if (!land) { c.beginPath(); c.rect(-300, -300, 1400, 800); c.clip() } lay(c, st(L, k, s, o)); c.restore();
    c.fillStyle = RED; const w = land ? 5 : 3; land ? c.fillRect(mx - w, 0, w * 2, H * q) : c.fillRect(0, my - w, W * q, w * 2) }
}

// ---------- on the stage: a strip of the night printed the other way about. Its edge is the score.
export function stage(c, L, t, b, m) {
  const S = slot(L), land = L.land, d = b.data || {}, sh = m.ease('sh', b.share ?? .5, 2.5), look = !!b.warn, k = S.k;
  const far = L.W + 20, near = S.x0 - (land ? 10 : 2), ex = lerp(far, lerp(land ? S.x0 + 170 : S.x0 + 46, near, sh), m.in), top = land ? -20 : S.top, F = floor(t * 8);
  const edge = new Path2D(), r = rng(5 + F % 3), P = []; for (let i = 0; i <= 18; i++) { const y = lerp(top, S.py + 4, i / 18); P.push([ex + (r() - .5) * 7 * k + (i % 4 === 1 ? 7 * k : 0) + (land ? (y - 300) * -.05 : 0), y]) }
  if (land) edge.moveTo(L.W + 30, top); else { edge.moveTo(L.W + 30, top - 7); const N = 9; for (let i = 1; i < N; i++) { const x = lerp(L.W + 30, ex, i / N); edge.lineTo(x, top + (r() - .5) * 6 + (i % 3 === 1 ? 6 : 0)) } } for (const q of P) edge.lineTo(...q); edge.lineTo(L.W + 30, S.py + 4); edge.closePath();
  c.lineWidth = 7 * k; c.lineJoin = 'round'; c.strokeStyle = RED; c.stroke(edge); c.fillStyle = INK; c.fill(edge); c.save(); c.clip(edge);
  const cx = land ? S.x1 - 268 : S.x1 - 84, cy = land ? S.yard - 60 : S.yard - 70; c.save(); c.translate(cx, cy); lay(c, shelf('opp.sr', 900 * k, 900 * k, px(), x => { x.fillStyle = '#2A231E'; x.fill(rays(0, 0, 30 * k, 640 * k, 26)) }, -450 * k, -450 * k)); c.restore();
  const s = land ? .66 : .345, py = S.yard - (land ? 4 : 2), q = d.queue && d.queue[0], fill = q ? clamp(.12 + (1 - (q.ms % 8000) / 8000) * .8) : .5, f = Math.round(fill * 8) / 8, sw = d.sweeping, gx = look ? -1 : m.hit > .2 ? -.6 : 0, md = sw ? 's' : look ? 'l' : 'g';
  c.translate(cx, py + (kit.calm ? 0 : sin(t * 1.6) * 1.4 * k)); c.scale(-1, 1); c.translate(-330 * s, -420 * s); c.scale(s, s); if (sw) { c.translate(330, 420); c.rotate(.13 * sin(t * 5)); c.translate(-330, -420) }
  lay(c, st(L, 'b' + md + f, s, { lit: true, look: true, shut: sw, gx: -gx, fill: f }));
  c.restore();
}
