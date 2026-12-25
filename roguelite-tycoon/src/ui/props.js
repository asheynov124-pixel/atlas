// Things the draft, the lane and the stops are built from: paper, boards, nails, pearls, print acts,
// and safe ways to call backer and charm art that may still be on its way. No game rules in here.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, NUM, LAB, sin, cos, PI, min, max, abs, floor, round, clamp, lerp, rng, spl, cut, wedge, key, halftone, sprite, put, txt, measure, wrap, goldGrad } from '../art/ink.js';
import { kit, press, focused, hover, region, px } from './kit.js';

// ---------- what each act does to the print
export const ACTS = {
  1: { paper: BONE, light: PALE, shade: DUSK, shade2: DUSK2, ink: INK, neg: BONE, dot: 1 },
  2: { paper: '#E2E2DC', light: '#F3F3EE', shade: '#C8C8C0', shade2: '#A9A9A1', ink: INK, neg: '#EEEEE8', dot: 1.35 },
  3: { paper: INK, light: '#29221D', shade: '#3A312A', shade2: '#5B5146', ink: BONE, neg: INK, dot: 1.2 },
};
export const inks = act => ACTS[act] || ACTS[1];

// ---------- optional art. require straight inside try: the bundler then lets a file be missing
let CH = {}; const BK = {};
try { CH = require('../art/charms.js') } catch { }
try { BK.brack = require('../art/backers/brack.js').default } catch { }
try { BK.lees = require('../art/backers/lees.js').default } catch { }
try { BK.pimodd = require('../art/backers/pimodd.js').default } catch { }
try { BK.crake = require('../art/backers/crake.js').default } catch { }
try { BK.tam = require('../art/backers/tam.js').default } catch { }
try { BK.oriel = require('../art/backers/oriel.js').default } catch { }
try { BK.hare = require('../art/backers/hare.js').default } catch { }

// A backer figure. Origin is its bottom right corner; it looks left.
const baked = {};
export function drawBacker(c, id, t, s, mood = {}) {
  const b = BK[id];
  if (b && b.draw) {
    const k = kit.gen + ':' + round(px(s) * 20); if (baked[id] !== k) { try { b.bake && b.bake(px(s)) } catch (e) { } baked[id] = k }
    c.save(); try { b.draw(c, t, { mood: 'idle', talk: 0, gust: 0, ...mood }); c.restore(); return } catch (e) { c.restore() }
  }
  stranger(c, id, t, mood);
}
export const tallOf = id => min(740, (BK[id] && BK[id].h) || 620) - ((BK[id] && BK[id].h) > 660 ? 20 : 0);
// Head only, in a 100 x 100 box.
export function drawHead(c, id) {
  const b = BK[id]; if (b && b.drawSmall) { c.save(); try { b.drawSmall(c); c.restore(); return } catch (e) { c.restore() } }
  key(c, spl('14,100! 18,78 34,68 30,50 34,26 52,12 70,20 76,44 70,66 86,78 92,100!'), INK, 3);
  c.fillStyle = BONE; c.fill(spl('36,40 44,28 60,30 66,46 58,62 44,62'));
  c.fillStyle = RED; const n = 'brack lees pimodd crake tam oriel hare'.split(' ').indexOf(id);
  c.fill(cut(n % 2 ? '32,44 50,38 70,46 9 .5' : '34,40 50,46 68,40 9 .5'));
}
function stranger(c, id, t, m) { // somebody whose portrait is still drying: hood, long hands, no face to speak of
  const b = sin(t * 1.3) * 2;
  key(c, spl('0,0! -4,-150 -20,-300 -70,-410 -120,-440! -90,-500 -110,-580 -190,-616 -270,-590 -310,-520 -300,-450! -360,-380 -400,-240 -420,0!'), INK, 5);
  c.fillStyle = RED; c.fill(spl('0,0! -4,-150 -20,-300 -70,-408! -130,-300 -160,-160 -150,0!'));
  c.save(); c.translate(0, b); c.fillStyle = BONE; c.fill(spl('-300,-500 -282,-556 -230,-576 -190,-548 -186,-490 -214,-446 -262,-440 -292,-462'));
  c.fillStyle = INK; c.fill(cut('-296,-516 -250,-530 -188,-510 26 .5; -286,-470 -262,-462 -236,-468 5 .5'));
  c.fillStyle = PALE; c.beginPath(); c.arc(-268, -520, 4, 0, TAU); c.arc(-232, -521, 4, 0, TAU); c.fill(); c.restore();
  c.fillStyle = BONE; c.fill(cut('-330,-380 -372,-220 -390,-20 8 .5; -290,-400 -330,-220 -330,-20 6 .5; -250,-420 -250,-240 -270,-10 7 .5; -60,-390 -20,-220 -16,-20 6 .5'));
}

// ---------- charms: 76 x 94, hung from (35,0)
const VOID = ['M', 0];
export function charm(c, id, t, o = {}) {
  if (CH.drawCharm) { c.save(); try { CH.drawCharm(c, id, t, o); c.restore(); return } catch (e) { c.restore() } }
  let h = 0; for (const q of String(id)) h = (h * 31 + q.charCodeAt(0)) >>> 0;
  c.lineWidth = 2.4; c.strokeStyle = BONE; c.lineCap = 'round'; c.stroke(spl('35,0! 34,10 35,20!', false));
  const g = o.gilded; [() => { // a cork with a face of string
    key(c, spl('20,24! 50,22! 56,62 48,84! 24,85! 14,60'), g ? goldGrad(c, 10, 20, 60, 90) : INK, 3); c.fillStyle = RED; c.fill(spl('17,46! 54,43! 55,55! 16,58!')); c.fillStyle = BONE; c.fill(cut('24,30 28,60 27,80 3 .5; 42,28 44,40 42,44 3 .5; 40,62 42,72 40,82 3 .5'));
  }, () => { // a fishhook with a red feather
    c.lineWidth = 11; c.strokeStyle = BONE; const k = spl('35,20! 36,48 34,66 22,78 10,70 10,58!', false); c.stroke(k); c.lineWidth = 6; c.strokeStyle = g ? GOLD[3] : INK; c.stroke(k); key(c, spl('4,64! 10,48! 20,60!'), g ? GOLD[3] : INK, 2); key(c, spl('37,26! 58,34 66,56 60,82! 48,70 38,52'), RED, 2.4); c.fillStyle = BONE; c.fill(cut('38,30 52,52 60,80 3 .4; 46,42 56,44 60,50 2 .5; 48,54 57,56 62,62 2 .5'));
  }, () => { // half a clock
    key(c, spl('35,18! 60,28 68,52 58,76 35,86! 40,70! 30,58! 40,44! 30,32!'), g ? goldGrad(c, 20, 20, 70, 86) : INK, 3); c.fillStyle = BONE; c.fill(cut('44,52 50,42 54,30 4 .3; 44,52 52,56 58,58 4 .3; 60,40 62,42 64,44 2 .5; 58,70 56,72 53,74 2 .5')); key(c, spl('20,30! 26,42! 16,56! 26,70! 22,82! 6,66 6,42'), RED, 2.4);
  }, () => { // a key with teeth
    key(c, spl('35,18 52,22 56,38 46,50! 42,50! 42,86! 28,86! 28,50! 24,50! 14,38 18,22'), g ? goldGrad(c, 10, 20, 60, 90) : INK, 3); c.fillStyle = BONE; c.fill(spl('35,27 44,32 40,41 30,41 26,32')); key(c, spl('42,62! 58,60! 58,68! 50,70! 58,74! 58,82! 42,84!'), RED, 2.2);
  }][h % 4]();
}

// ---------- paper
// A sheet with torn edges. jag: how rough. sides: string of t r b l that are torn (others straight cut)
export function sheet(w, h, seed = 1, jag = 1.6, step = 9, sides = 'trbl') {
  const r = rng(seed * 977 + 13), p = new Path2D(), e = (x0, y0, x1, y1, nx, ny, torn, first) => {
    const L = Math.hypot(x1 - x0, y1 - y0), n = torn ? max(3, round(L / step)) : 1; let d = 0;
    for (let i = 0; i < n; i++) { const u = i ? (i + (r() - .5) * .7) / n : 0; d = i ? clamp(d + (r() - .5) * jag * 1.5, -jag, jag) : 0; const x = lerp(x0, x1, u) + nx * d, y = lerp(y0, y1, u) + ny * d; first && !i ? p.moveTo(x, y) : p.lineTo(x, y) }
  };
  e(0, 0, w, 0, 0, 1, sides.includes('t'), 1); e(w, 0, w, h, 1, 0, sides.includes('r')); e(w, h, 0, h, 0, 1, sides.includes('b')); e(0, h, 0, 0, 1, 0, sides.includes('l')); p.closePath(); return p;
}
// A plank with a sawn, slightly crooked outline.
export function plank(w, h, seed = 1) { const r = rng(seed * 311 + 7), j = () => (r() - .5) * h * .07; return spl(`${2 + j()},${j() + 1}! ${w * .3},${j()} ${w * .7},${j()} ${w - 2 + j()},${1 + j()}! ${w - 1 + j()},${h * .4}! ${w - 4 + j()},${h * .52}! ${w + j()},${h - 1 + j()}! ${w * .66},${h + j()} ${w * .28},${h + j()} ${1 + j()},${h - 2 + j()}! ${3 + j()},${h * .6}! ${j()},${h * .44}!`) }
export function grainLines(w, h, n, seed, s = 1) { const r = rng(seed + 5), p = new Path2D(); for (let i = 0; i < n; i++) { const x = r() * w, y = 3 + r() * (h - 6), l = (12 + r() * 46) * s; wedge(p, max(3, x - l), y, x, y + (r() - .5) * 3 * s, min(w - 3, x + l), y, (.7 + r() * 1.1) * s, .5) } return p }
export function nail(c, x, y, s = 1, gold = false) { c.save(); c.translate(x, y); c.scale(s, s); key(c, spl('-5,-1 -3,-5 2,-5.4 5.4,-2 5,3 1,5.4 -4,4'), gold ? GOLD[3] : INK, 1.8, gold ? INK : BONE); c.fillStyle = gold ? GOLD[5] : BONE; c.fill(cut('-3,-1 -1,-3.4 2,-3 1.6 .5')); c.restore() }
export function pearl(c, x, y, r) { c.save(); c.translate(x, y); c.scale(r / 10, r / 10); key(c, spl('0,-10 7.4,-7 10,0 7,7.4 0,10 -7.2,7 -10,0 -7,-7.2'), PALE, 2.6, INK); c.fillStyle = DUSK2; c.fill(cut('8,-3 8.6,6 -2,8.4 3.4 .5')); c.fillStyle = INK; c.fill(cut('7.6,1 6,7 -1,8.6 1.7 .5; -6,-2 -5,-6 -1,-7 1.5 .5')); c.restore() }
export function rays(c, x, y, r0, n, far, col, share = .27, a0 = 0) { const p = new Path2D(); for (let i = 0; i < n; i++) { const a = a0 + (i + .5) / n * TAU, w = TAU / n * share; p.moveTo(x + cos(a) * r0, y + sin(a) * r0); p.lineTo(x + cos(a - w) * far, y + sin(a - w) * far); p.lineTo(x + cos(a + w) * far, y + sin(a + w) * far); p.closePath() } c.fillStyle = col; c.fill(p) }
// print rule: a line that swells, with a lozenge in its belly
export function rule(c, x, y, w, col, th = 3) { c.fillStyle = col; const m = x + w / 2; c.fill(cut(`${x},${y} ${x + w * .25},${y} ${m - th * 1.8},${y} ${th} .8; ${m + th * 1.8},${y} ${x + w * .75},${y} ${x + w},${y} ${th} .2`)); c.beginPath(); c.moveTo(m, y - th * 1.1); c.lineTo(m + th * 1.1, y); c.lineTo(m, y + th * 1.1); c.lineTo(m - th * 1.1, y); c.fill() }
export function star(c, x, y, z, col) { c.fillStyle = col; c.fill(spl(`${x},${y - z}! ${x + z * .16},${y - z * .16}! ${x + z},${y}! ${x + z * .16},${y + z * .16}! ${x},${y + z}! ${x - z * .16},${y + z * .16}! ${x - z},${y}! ${x - z * .16},${y - z * .16}!`)) }

// ---------- lettering
const SMALL = new Set('the a an of in and to for is on at by with no my'.split(' '));
// Break a name the way a wood-type printer would: every line set as wide as the sheet, small words between rules.
export function woodLines(name, w, zmax, sy) {
  const ws = String(name).toUpperCase().split(' '), big = ws.filter(q => !SMALL.has(q.toLowerCase())).length, L = [];
  const small = q => big > 0 && SMALL.has(q.toLowerCase()) && q !== 'NO';
  for (const q of ws) { const s = small(q), p = L[L.length - 1]; if (p && s && p.small) p.s += ' ' + q; else if (p && !s && !p.small && (p.s + q).length <= 7) p.s += ' ' + q; else L.push({ s: q, small: s }) }
  for (const l of L) { if (l.small) { l.z = clamp(w * .15, 14, zmax * .5); l.h = l.z * .98 } else { l.z = min(zmax, w / measure(kit.c, l.s, 1)); l.h = l.z * .72 * sy + l.z * .15 } }
  return L;
}
export function woodType(c, L, x, y, w, sy, col, small = col, off = null) { // returns the bottom
  for (const l of L) {
    if (l.small) { y += l.h; const q = measure(c, l.s, l.z, LAB, 1); txt(c, l.s, x + w / 2, y - l.h * .16, l.z, small, { f: LAB, a: 'center', ls: 1 }); c.fillStyle = small; const m = y - l.h * .46, e = (w - q) / 2 - 5; if (e > 7) c.fill(cut(`${x},${m} ${x + e / 2},${m} ${x + e},${m} 3.4 .7; ${x + w - e},${m} ${x + w - e / 2},${m} ${x + w},${m} 3.4 .3`)); }
    else { y += l.h; const b = y - l.z * .1; if (off) txt(c, l.s, x + w / 2 + off[1], b + off[2], l.z, off[0], { a: 'center', sy }); txt(c, l.s, x + w / 2, b, l.z, col, { a: 'center', sy }) }
  }
  return y;
}
export const woodH = L => L.reduce((a, l) => a + l.h, 0);
export function para(c, lines, x, y, z, lh, col, o = {}) { lines.forEach((s, i) => txt(c, s, x, y + i * lh, z, col, { f: LAB, ls: .1, ...o })); return y + lines.length * lh }
// Text set line by line, sprite-cached by key. Use for anything that stands still.
const TC = new Map();
export function cached(c, k, w, h, x, y, draw, ox = 0, oy = 0) { k = kit.gen + '|' + k; let s = TC.get(k); if (!s) { if (TC.size > 90) TC.clear(); s = sprite(w, h, px(), draw, ox, oy); TC.set(k, s) } c.drawImage(s, x + ox, y + oy, s.w, s.h); return s }

// ---------- a painted board you can push. look: 'bone' 'red' 'black'. Draws label (and a pearl price) and registers the region.
export function board(c, id, x, y, w, h, o) {
  const p = o.off ? 0 : press(id), hot = !o.off && (hover(id) && !('ontouchstart' in window) || focused(id)), look = o.look || 'bone';
  const pal = { bone: [BONE, INK, INK], red: [RED, PALE, INK], black: [INK, BONE, BONE] }[look], z = o.size || h * .46;
  c.save(); c.translate(x + w / 2, y + h / 2 + p * h * .07); c.rotate((o.tilt || 0) + (hot ? .012 : 0)); c.scale(1 - p * .035, 1 - p * .08); if (o.off) c.globalAlpha = 1;
  c.translate(-w / 2, -h / 2);
  const kk = ['bd', id, w | 0, h | 0, look, o.label, o.sub, o.cost, o.gain, !!o.off, o.hint].join('|');
  if (!o.off) { c.fillStyle = look === 'black' ? DUSK2 : (o.under || INK); c.save(); c.translate(0, h * .1 * (1 - p)); c.fill(plank(w, h, id.length)); c.restore() }
  cached(c, kk, w + 12, h + 12, 0, 0, c => {
    const b = plank(w, h, id.length); c.save(); if (o.off) { c.fillStyle = DUSK2; c.fill(b); halftone(c, b, [0, 0, w, h], 5, .42, DUSK, () => .5) } else key(c, b, pal[0], look === 'black' ? 2.2 : 1.6, pal[2]);
    c.clip(b); c.fillStyle = o.off ? '#A4977F' : look === 'bone' ? DUSK : look === 'red' ? RED2 : '#4a4038'; c.fill(grainLines(w, h, round(w / 13), id.length, h / 46)); c.restore();
    nail(c, 7 + h * .03, h * .24, h / 74); nail(c, w - 7 - h * .03, h * .76, h / 74);
    const col = o.off ? '#6d6252' : pal[1], n = o.cost || o.gain, us = (o.gain ? '+' : '') + n, nw = q => n ? q * .5 + measure(c, us, q * .98) + q * .84 : 0, zz = (() => { let q = z; while (q > 10 && measure(c, o.label, q, o.f || LAB, .6) + nw(q) > w - 30 - h * .1) q -= .5; return q })(), tw = measure(c, o.label, zz, o.f || LAB, .6) + nw(zz), x0 = w / 2 - tw / 2, by = o.sub ? h * .5 : h / 2 + zz * .33;
    txt(c, o.label, x0, by, zz, col, { f: o.f || LAB, ls: .6 });
    if (n) { const nx = x0 + tw - nw(zz) + zz * .42; txt(c, us, nx, by, zz * .98, col); pearl(c, nx + measure(c, us, zz * .98) + zz * .46, by - zz * .33, zz * .33) }
    if (o.sub) txt(c, o.sub, w / 2, h * .5 + zz * .74, max(13, zz * .62), col, { f: LAB, a: 'center' });
  }, -6, -6);
  if (hot) { c.lineWidth = 2.6; c.strokeStyle = look === 'red' ? INK : RED; c.stroke(plank(w, h, id.length)) }
  c.restore();
  region(id, x - 2, y - 2, w + 4, h + 4, { tap: o.tap, off: o.off, key: o.key, label: o.say || o.label });
}
export { put, sprite };
