// The toll result. She fills the sky in profile, opens her mouth, and the money goes up into it.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, clamp, lerp, rng, spl, wedge, cut, key, halftone, put, txt, measure, fit, wrap, goldGrad, LAB, NUM } from '../art/ink.js';
import { kit, region, press, hover } from './kit.js';
import { baked, chip, cloth, lantern, pearl, rays, ringsOut, sandLines, out, back, inn, slab, block, tell, STORY } from './shore.js';
import { palOf } from '../art/stage.js';
import { fmt, BOSSES } from '../core/index.js';

const S = { t0: 0, line: null, eaten: 0, puffs: [] };
// ---------- her face. unit disc 100. The lit crescent is a profile looking right; the rest of her is dark
const OUTER = '26,-97! -4,-100 -40,-92 -72,-69 -94,-34 -100,2 -92,40 -70,72 -38,93 -6,100 30,95!';
const EAT = OUTER + ' 26,90 21,82 20,75! 27,70 30,61 25,53 14,49! 19,45 20,39 14,35 -4,34! -14,29 -16,21 -8,13! 8,10 20,10 25,5 23,-1 15,-4! 24,-6 35,-3 40,-9 36,-18 24,-32 15,-46! 19,-52 16,-60 11,-70 14,-84';
const BLOW = OUTER + ' 26,90 22,82 21,74! 28,69 30,60 25,52 14,47! 22,45 31,41 34,36! 31,34 34,30 30,25 20,21! 16,16 14,12! 22,10 26,5 23,-1 15,-4! 24,-6 35,-3 40,-9 36,-18 24,-32 15,-46! 19,-52 16,-60 11,-70 14,-84';
export function moonFace(c, P, mood, d = 3) {
  const lit = P.moonDot, dark = P.moon, face = spl(mood === 'blow' ? BLOW : EAT);
  c.fillStyle = dark; c.beginPath(); c.arc(0, 0, 100, 0, TAU); c.fill();
  c.save(); c.beginPath(); c.arc(0, 0, 99, 0, TAU); c.clip();
  // the dark of her, pocked
  const seas = new Path2D(); spl('56,-74 72,-60 80,-44 70,-40 58,-52', true, seas); spl('60,24 78,14 90,24 84,46 68,54 56,42', true, seas); spl('46,72 58,66 62,74 50,84', true, seas); halftone(c, seas, [40, -80, 100, 90], d, .42, lit, (x, y) => .3 + .2 * sin(x * .09));
  halftone(c, null, [30, -100, 100, 100], d, .42, lit, (x, y) => clamp((hypot2(x + 20, y + 14) - 96) / 24) * .5);
  c.fillStyle = lit; c.fill(face); c.save(); c.clip(face);
  // shadow falls away to the back of her head
  halftone(c, null, [-100, -100, 40, 100], d, .42, dark, (x, y) => clamp((hypot2(x - 22, y + 4) - 78) / 44) * .85 + clamp((-x - 50) / 60) * .12);
  halftone(c, spl('-8,56 14,58 24,64 18,74 22,92 -10,98 -36,88 -30,70'), [-40, 50, 30, 100], d, .42, dark, (x, y) => .34 + (y - 60) * .01);
  c.fillStyle = dark;
  // brow like a ledge, lid like a shutter
  c.fill(spl('16,-46! 2,-45 -14,-50 -34,-47 -52,-36! -34,-39 -18,-39 -4,-35 12,-37!')); c.fill(cut('12,-58 -6,-62 -30,-57 3 .4; 10,-68 -8,-73 -28,-69 2.4 .4; 13,-79 0,-83 -16,-81 2 .4'));
  if (mood === 'blow') c.fill(cut('8,-24 -8,-15 -30,-22 5 .5; 6,-19 -10,-10 -28,-14 2 .5; -30,-22 -40,-23 -47,-30 3.6 .3; -34,-19 -44,-17 -52,-20 2.6 .3'));
  else { c.fill(spl('10,-25! -4,-32 -20,-31 -34,-23! -26,-15 -12,-12 2,-15!')); c.fill(cut('-34,-23 -44,-25 -50,-32 3.6 .3; -35,-20 -46,-18 -54,-22 2.6 .3; 4,-11 -12,-5 -30,-11 2.6 .5; 0,-7 -14,0 -28,-4 1.8 .5')); }
  // the cheek has lived; the nostril has opinions
  c.fill(cut('16,2 8,-2 2,4 4.4 .5; 24,-10 12,-14 4,-10 2.4 .4; -2,8 -20,16 -24,38 3.4 .5; -30,6 -42,26 -36,52 2.6 .5; -46,-2 -60,24 -50,58 2.4 .5'));
  if (mood === 'blow') { c.fill(cut('32,34 18,36 2,33 3 .3; 0,30 -8,34 -6,42 3 .5')); c.fill(cut('-14,14 -26,32 -12,48 3 .5; -20,16 -34,34 -20,52 2 .5; 12,53 2,56 -4,52 2.4 .5')) }
  else { c.fillStyle = dark; c.fill(cut('-14,22 -26,26 -28,38 3.6 .5; 10,54 2,58 -8,55 3 .5; 16,62 4,68 -8,66 2 .5')); }
  c.restore();
  if (mood !== 'blow') { c.fillStyle = RED2; c.fill(spl('-14,29 -16,21 -8,13! 6,15 12,22 14,33! -4,34!')); c.fillStyle = RED; c.fill(spl('-9,33! -7,27 2,25 9,28 13,34!')); c.fillStyle = lit; c.fill(spl('2,11.4! 8,11! 8,17! 3,16.4!')); c.fillStyle = GOLD[3]; c.fill(spl('9,10.8! 15,10.6! 14,17.4! 9.4,17!')) }
  // ear, and what hangs from it
  key(c, spl('-58,-16 -48,-24 -40,-14 -42,2 -52,14 -60,8 -54,-2'), lit, 1.4, dark); c.fillStyle = dark; c.fill(cut('-54,-12 -46,-17 -45,-4 2.4 .5; -51,-6 -48,-2 -52,6 1.8 .5')); c.restore();
}
const hypot2 = (x, y) => Math.sqrt(x * x + y * y);
export default {
  enter(app) {
    const r = app.v.result || {}; S.t0 = kit.t; S.eaten = 0; S.r = { ...r }; S.puffs = []; S.shut = false; const cry = this.cry(r); S.line = tell(app, r.paid ? (r.early > 25000 ? 'bark.early' : 'bark.paid') : r.lamps === 1 ? 'bark.lastLamp' : 'bark.missed'); S.said = cry;
  },
  cry(r) { return r.forgiven ? 'Let off' : r.paid ? 'Paid' : 'Short' },
  leave() {},
  key(app, code, down) { if (down && (code === 'Space' || code === 'Enter') && kit.t - S.t0 > .5) { this.next(app); return true } return false },
  next(app) { if (S.shut) return; if (kit.t - S.t0 < S.end) { S.t0 = kit.t - S.end - .01; return } S.shut = true; app.act({ type: 'next' }) },
  draw(app, c, L, t, dt) {
    const v = app.v, r = v.result || S.r || {}, P = palOf(v.act), land = L.land, k = land ? 1.75 : 1, u = kit.calm ? 99 : t - S.t0, T = floor(t * 12) / 12, paid = !!r.paid, eat = u < 1.7 && (paid || r.taken > 0), blow = !paid && u > 1.7;
    const m = land ? { x: 420, y: 430, r: 420 } : { x: 158, y: L.top + 190, r: 226 }, tx = land ? 900 : 18, W = land ? L.W - tx - 50 : L.W - 36; S.end = paid ? 1.9 : 3;
    put(c, baked('tollbg' + P.act, L.W, L.H, c => { c.fillStyle = P.paper; c.fillRect(0, 0, L.W, L.H); rays(c, m.x, m.y, m.r * .9, 34, P.pale); ringsOut(c, m.x, m.y, m.r, 9, P.dusk, k);  }));
    // she arrives, too close
    const g = lerp(.55, 1, back(u / .45, 1.4)), br = kit.calm ? 1 : 1 + sin(t * 1.2) * .004, mood = blow ? 'blow' : 'eat', chew = !kit.calm && u > .5 && u < 1.9 && eat ? abs(sin(u * 16)) * .012 : 0;
    const sp = baked(`face${mood}${P.act}`, 208, 208, c => moonFace(c, P, mood, P.act === 2 ? 4 : 3), -104, -104, m.r / 100);
    c.save(); c.translate(m.x, m.y); c.rotate((1 - g) * -.3 + (blow ? sin(min(1, (u - 1.7) * 3) * PI) * .05 : 0)); c.scale(m.r / 100 * g * br, m.r / 100 * g * br * (1 + chew)); put(c, sp);
    if (!blow) this.eye(c, t, u, paid); c.restore();
    const M = [m.x + m.r * .02, m.y + m.r * .24], from = land ? [900, 880] : [L.W + 10, m.y + m.r * 1.35];
    if ((paid || (r.taken > 0 && u < 1.72)) && !kit.calm) this.stream(c, u, M, from, k);
    this.words(app, c, L, r, P, u, { tx, W, m, k, paid });
    this.lamps(c, L, r, P, u, t, { m, k, land, blow, M });
    const y = land ? L.H - 132 : L.H - L.bot - 84; const ready = clamp((u - S.end + .5) * 3);
    if (ready > 0) { c.save(); c.translate(0, (1 - out(ready)) * 160); cloth(c, 'next', tx, y, W, land ? 86 : 66, v.phase === 'over' || r.lamps === 0 ? 'Let it come' : v.leg && v.leg.i >= 11 && paid ? 'Dawn' : 'Come away', { face: 'red', line: P.ink, tap: () => this.next(app) }); c.restore() }
    region('skip', 0, 0, L.W, land ? L.H - 140 : y - 8, { tap: () => this.next(app), label: '' });
  },
  // a coin she was paid with, screwed into the socket like a monocle
  eye(c, t, u, paid) { const a = clamp((u - .5) * 4); if (!paid || a <= 0) { return } c.save(); c.translate(-11, -21.5); const z = 10.5 * back(a); c.rotate(-.2); c.fillStyle = INK; c.beginPath(); c.ellipse(0, 0, z * 1.13, z * 1.16, 0, 0, TAU); c.fill(); c.fillStyle = GOLD[1]; c.beginPath(); c.ellipse(1, .6, z, z * 1.04, 0, 0, TAU); c.fill(); c.fillStyle = goldGrad(c, -z, -z, z, z, sin(t * .9) * .09); c.beginPath(); c.ellipse(0, 0, z * .95, z, 0, 0, TAU); c.fill(); c.lineWidth = .8; c.strokeStyle = GOLD[1]; c.beginPath(); c.ellipse(0, 0, z * .74, z * .78, 0, 0, TAU); c.stroke(); c.fillStyle = GOLD[1]; c.fill(spl(`${z * .3},${-z * .52}! ${-z * .3},${-z * .34} ${-z * .46},${z * .1} ${-z * .1},${z * .52} ${z * .34},${z * .5}! ${z * .02},${z * .16} ${z * .02},${-z * .2}`)); c.restore() },
  stream(c, u, M, from, k) {
    const r = rng(6); for (let i = 0; i < 46; i++) { const d = .42 + i * .03 + r() * .05, life = .55 + r() * .18, q = (u - d) / life, j = r(), h = r(); if (q <= 0 || q >= 1) continue; const e = q * q * (1.6 - .6 * q), x0 = from[0] + (j - .5) * 130 * k, y0 = from[1] + h * 60 * k, cx = lerp(from[0], M[0], .3) + (j - .5) * 160 * k, cy = M[1] - 10 + h * 120 * k, a = 1 - e, x = a * a * x0 + 2 * a * e * cx + e * e * M[0], y = a * a * y0 + 2 * a * e * cy + e * e * M[1]; chip(c, x, y, (8.5 - e * 3) * k * (.8 + h * .5), u * 14 + i) }
  },
  words(app, c, L, r, P, u, { tx, W, m, k, paid }) {
    const land = L.land, v = app.v, i = (r.leg ?? (v.leg ? v.leg.i : 0)); let y = land ? 210 : m.y + m.r + 46;
    // twelve notches, cut one by one
    const nx = land ? tx : L.W - 20, ny = land ? 60 : m.y + m.r + 14; { if (!land && r.beaten && u > 1.9) c.globalAlpha = 0; const st = land ? 20 : 9.4, hh = land ? 26 : 15, w0 = land ? 0 : -11 * st; const p = new Path2D(), q = new Path2D(); for (let a = 0; a < 12; a++) { const x = nx + w0 + a * st + (a % 4 === 0 ? 0 : 0) + floor(a / 4) * st * (land ? .9 : 0) - (land ? 0 : (2 - floor(a / 4)) * st * .9), b = a % 4 === 3; wedge(a <= i ? p : q, x + (land ? 3 : 1.4), ny - (b ? 3 * k : 0), x + 1, ny + hh * .5, x - (land ? 2 : 1), ny + hh, (a <= i ? 5.4 : 2) * (land ? 1.8 : 1), .4) } c.fillStyle = P.dusk2; c.fill(q); c.fillStyle = P.ink; c.fill(p); txt(c, `TOLL ${i + 1} OF 12`, land ? tx + 330 : L.W - 18, land ? ny + 25 : ny + 34, land ? 26 : 14.5, P.ink, { f: LAB, ls: .8, a: land ? 'left' : 'right' }); c.globalAlpha = 1 }
    const a = back((u - .25) / .3, 2.2), head = S.said; if (u > .25) { c.save(); const zz = fit(c, head, land ? 190 : 104, W * (land ? .8 : .6)), cy = y + (land ? 60 : 24); c.translate(tx, cy); c.scale(lerp(1.8, 1, clamp(a)), lerp(1.8, 1, clamp(a))); slab(c, head, 0, 0, zz, paid ? P.ink : RED, { sy: 1.2, k, sh: paid ? [GOLD[2], GOLD[3]] : [P.ink, null] }); c.restore(); y = cy }
    const n = clamp((u - .5) / 1.25), shown = (r.taken || 0) * (paid ? n : clamp((u - .5) / .9)); y += land ? 62 : 32; const lab = r.forgiven ? 'She wanted' : paid ? 'She takes' : `She wanted ${fmt(r.due)}. She keeps what you had.`, zl = land ? 27 : 17.5;
    txt(c, lab, tx, y, zl, P.ink, { f: LAB, ls: .3 }); const num = fmt(r.forgiven ? r.due : shown), zn = fit(c, fmt(r.forgiven ? r.due : r.taken || 0), land ? 92 : 50, W); y += zn * .98 + (land ? 12 : 4); slab(c, num, tx, y, zn, P.act === 3 ? GOLD[4] : P.ink, { sy: 1.22, k: k * .8 });
    if (paid && !r.forgiven) { const e = clamp((u - 1.5) * 4); if (e > 0) { const s = Math.round((r.early || 0) / 1000), yy = y + (land ? 74 : 40), pr = r.pearls || 0; if (pr > 0) { const rad = land ? 17 : 10.5; for (let j = 0; j < pr; j++) { const d = clamp((u - 1.5 - j * .09) * 4), by = (1 - Math.pow(d, .6)) * -60 * k + abs(sin(d * PI * 2)) * -14 * k * (1 - d); if (d > 0) pearl(c, tx + rad + j * rad * 2.35, yy - rad * .7 + by, rad, P.act === 3 ? P.paper : INK) } const x = tx + pr * rad * 2.35 + rad * .6; txt(c, `${pr} ${pr === 1 ? 'pearl' : 'pearls'} for paying ${s} s early`, x, yy, fit(c, `${pr} pearls for paying ${s} s early`, land ? 27 : 17, W - (x - tx), LAB), P.ink, { f: LAB, ls: .2 }) } else txt(c, 'Not a moment early. No pearls.', tx, yy, land ? 27 : 17, P.ink, { f: LAB, ls: .2 }); y = yy } }
    if (r.beaten && u > 1.9) { const b = BOSSES.find(b => b.id === r.beaten), n = (b ? b.name.replace(/^The /i, '') : 'Boss').toUpperCase(), q = clamp((u - 1.9) * 6), z = land ? 58 : 30, w = measure(c, n, z), sc = lerp(2.4, 1, out(q)); c.save(); c.translate(land ? L.W - 90 - w / 2 : L.W - 26 - w / 2, land ? 545 : m.y + m.r + 40); c.rotate(-.12); c.scale(sc, sc); c.lineWidth = z * .11; c.strokeStyle = RED; c.strokeRect(-w / 2 - z * .4, -z * 1.02, w + z * .8, z * 1.75); txt(c, n, 0, 0, z, RED, { a: 'center', sy: 1.1 }); txt(c, 'SEEN OFF', 0, z * .5, z * .46, RED, { a: 'center', f: LAB, ls: 2 }); c.restore() }
    if (S.line && u > S.end - .5) { const s = S.line[0], zq = land ? 32 : 19, who = s.who === 'narr' ? null : s.who === 'moon' ? 'THE MOON' : (STORY.BACKER_NAMES[STORY.BACKER_OF[s.who]] || s.who).toUpperCase(); const nl = wrap(c, s.text, zq, W, who ? NUM : LAB, 0).length; let yy = land ? 640 : max(y + 25, L.H - L.bot - 84 - 12 - (nl - 1) * zq * 1.08 - (who ? zq * 1.18 : 0) - 8); if (who) { txt(c, who, tx, yy, land ? 21 : 14, RED, { f: LAB, ls: .8 }); yy += zq * 1.18 } block(c, s.text, tx, yy, zq, W, P.ink, { f: who ? NUM : LAB, lh: 1.08, ls: 0 }) }
  },
  // your lamps on their rope. She takes the last one with a breath
  lamps(c, L, r, P, u, t, { m, k, land }) {
    if (r.paid) return; const n = max(2, (r.lamps || 0) + 1), s = land ? 2.9 : 1.75, x1 = land ? L.W + 20 : L.W + 10, x0 = land ? 880 : L.W * .47, y0 = land ? 548 : m.y + m.r * .5, sag = land ? 40 : 20, dk = P.act === 3 ? '#000' : INK, ry = q => lerp(y0 + (land ? 12 : 26), y0 - (land ? 30 : 40), q) + sin(q * PI) * sag;
    const p = new Path2D(); for (let i = 0; i <= 20; i++) { const q = i / 20; i ? p.lineTo(lerp(x0, x1, q), ry(q)) : p.moveTo(x0, ry(0)) } c.lineWidth = 6.5 * k; c.strokeStyle = P.paper; c.stroke(p); c.lineWidth = 3 * k; c.strokeStyle = P.ink; c.stroke(p);
    for (let i = 0; i < n; i++) { const isIt = i === 0, on = !isIt || u < 2.15, q = lerp(.13, .84, n === 1 ? 0 : i / (n - 1)), x = lerp(x0, x1, q), y = ry(q), hit = isIt && u > 1.75 && !kit.calm ? -sin((u - 1.75) * 13) * exp(-(u - 1.75) * 1.3) * .7 : 0, sway = kit.calm ? 0 : sin(t * 1.3 + i * .9) * .05;
      c.save(); c.translate(x, y); c.rotate(sway + hit); lantern(c, 0, 2 * k, s, on ? (isIt && u > 1.75 ? .5 : 1) : 0, t, dk, BONE); c.restore();
      if (isIt && u > 1.7 && u < 2.45 && !kit.calm) { const v = (u - 1.7) / .75, w = new Path2D(), sx = m.x + m.r * .36, sy = m.y + m.r * .34, ty = y + 20 * s; for (let j = 0; j < 6; j++) { const o = (j - 2.5) * 8 * k, a0 = clamp(v * 1.7 - j * .03), a1 = clamp(v * 1.7 - .7); if (a0 <= a1) continue; wedge(w, lerp(sx, x, a1), lerp(sy, ty, a1) + o * .2, lerp(sx, x, (a0 + a1) / 2), lerp(sy, ty, .5) + o * .7 - 8 * k, lerp(sx, x + 14 * k, a0), lerp(sy, ty, a0) + o, 6 * k, .6) } c.lineWidth = 3 * k; c.strokeStyle = P.moon; c.stroke(w); c.fillStyle = P.moonDot; c.fill(w) }
    }
  },
};
