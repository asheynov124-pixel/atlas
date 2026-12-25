// Everything that happens for less than two seconds. fx.on(event, app) turns core events into ink; fx.draw paints on top of the stall.
import { BONE, PALE, DUSK, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, hypot, sqrt, round, sign, clamp, lerp, rng, spl, wedge, cut, key, goldGrad, txt, measure, fit, sprite, NUM, LAB } from './ink.js';
import { kit, px, bump, pulse } from '../ui/kit.js';
import { fmt } from '../core/fmt.js';
import { WARES } from '../core/content.js';
import { geo, COIN, sendHome, crowdMood, wealthTier } from './stage.js';
import { SPLINTERS, inner } from './bottle.js';
let WARE_ART = {}; try { WARE_ART = require('./wares.js').WARE_ART || {}; } catch { /* later */ }

const R = Math.random, coins = [], nums = [], stamps = [], shards = [], blots = [], bands = [], scraps = [];
let shake = 0, inv = 0, still = 0, rayT = 0, rayAt = null, lastHand = 0, lastTr = '';
export const back = (u, s = 1.9) => { u = clamp(u) - 1; return u * u * ((s + 1) * u + s) + 1 };
/** A money word set in type: figures in Slab, the size-word as its own block. Returns the width. o: {a, sy, sh: gold shadow, max: width, word: size of the word} */
export function money(c, n, x, y, z, col, o = {}) {
  const str = typeof n === 'string' ? n : fmt(n), i = str.indexOf(' '), num = i < 0 ? str : str.slice(0, i), word = i < 0 ? '' : str.slice(i + 1).toUpperCase(); let k = 1; const wz = o.word || .56, gap = z * .16;
  const wid = q => measure(c, num, z * q) + (word ? gap * q + measure(c, word, z * wz * q, LAB, .3) : 0); let w = wid(1); if (o.max && w > o.max) { k = o.max / w; w = o.max }
  const X = o.a === 'center' ? x - w / 2 : o.a === 'right' ? x - w : x, sy = o.sy || 1; z *= k;
  const go = (dx, dy, q) => { txt(c, num, X + dx, y + dy, z, q, { sy }); if (word) txt(c, word, X + dx + measure(c, num, z) + gap * k, y + dy, z * wz, q, { f: LAB, ls: .3, sy: sy * 1.05 }) };
  if (o.w) { c.save(); txt(c, num, X, y, z, col, { sy, w: o.w, kc: o.kc || INK }); if (word) txt(c, word, X + measure(c, num, z) + gap * k, y, z * wz, col, { f: LAB, ls: .3, sy: sy * 1.05, w: o.w, kc: o.kc || INK }); c.restore() }
  if (o.sh) go(z * .05, z * .055, o.sh); go(0, 0, col); return w;
}
function throwCoins(n, x, y, o = {}) {
  const G = geo(), k = G.land ? 1.6 : 1, H = G.heapNow || { x: G.heap.x + G.heap.w * .2, w: G.heap.w * .6, h: 8 }; n = min(n, 170 - coins.length);
  for (let i = 0; i < n; i++) { const tx = H.x + H.w * (.15 + .7 * R()), T = (o.T || .62) + R() * (o.dT || .5), g = 1500 * k, ty = G.plank.y - 8 - R() * H.h * .8; coins.push({ x: x + (R() - .5) * 10 * k, y, vx: (tx - x) / T, vy: (ty - y) / T - g * T / 2, g, a: R() * 12, w: (8 + R() * 14) * (R() < .5 ? -1 : 1), life: T, delay: (o.wait || 0) + i * (o.gap ?? .012), s: .74 + R() * .4 }) }
}
const float = (s, x, y, z, col, o = {}) => { if (nums.length > 14) nums.shift(); nums.push({ s, x, y, z, col, t: 0, life: o.life || .9, up: o.up ?? 40, ...o }) };
const stamp = (s, x, y, z, col, o = {}) => { stamps.length = o.keep ? stamps.length : 0; stamps.push({ s, x, y, z, col, t: 0, life: o.life || .85, r: o.r ?? -.09, ...o }) };
function shatter(big = 1) {
  const G = geo(), g = G.g, s = g.s; for (let i = 0; i < 34 * big; i++) { const a = R() * TAU, h = R(), x = g.x + (R() - .5) * 120 * s, y = g.y - (20 + h * 300) * s, v = (180 + R() * 620) * (G.land ? 1.6 : 1); shards.push({ p: i % SPLINTERS.length, x, y, vx: cos(a) * v, vy: sin(a) * v - 320, a: R() * TAU, w: (R() - .5) * 26, s: s * (.5 + R() * 1.5), t: 0, red: R() < .22 }) }
  const r = rng(floor(R() * 1e6)); for (let j = 0; j < 9; j++) { const a = r() * TAU, d = (j ? 60 + r() * 190 : 0) * s, n = 13, p = [], q = (j ? 10 + r() * 34 : 92) * s; for (let i = 0; i < n; i++) { const b = i / n * TAU, k = q * (i % 2 ? .55 + r() * .3 : 1 + r() * (j ? .5 : 1.1)); p.push([cos(b) * k, sin(b) * k * .9, 0]) } blots.push({ p: spl(p), x: g.x + cos(a) * d, y: g.y - 150 * s + sin(a) * d, t: -j * .008, life: .5 + r() * .5, col: j % 3 ? INK : RED }) }
}
let scrapP = null;
function confetti(n) { const G = geo(); for (let i = 0; i < n; i++) scraps.push({ x: R() * G.W, y: -20 - R() * 200, vx: (R() - .5) * 60, vy: 140 + R() * 200, a: R() * 7, w: (R() - .5) * 9, s: (G.land ? 1.7 : 1) * (.6 + R()), c: [RED, INK, PALE, GOLD[3]][i % 4], p: i % 3 }) }

const thumbSale = (e, G, app) => {
  const v = app.v, m = G.mouth, k = G.land ? 1.7 : 1, rings = v.bottle.rings, brim = e.ring >= rings, u = clamp(e.ring / rings);
  if (brim) { fx.invert(.075); fx.hold(.15); shake = 11; throwCoins(92, m.x, m.y, { wait: .16, gap: .0075, dT: .7 }); bump('money', 1.6); rayT = 1; rayAt = [m.x, m.y] } else { throwCoins(round(2 + e.ring * 3 + u * 10), m.x, m.y, { T: .42 + u * .2, dT: .25 + u * .25 }); bump('money', .25 + u * .75); shake = max(shake, u > .6 ? 3 : 0) }
  float(e.total, m.x + (R() - .5) * 26 * k, m.y - 8 * k, (20 + 15 * u + (brim ? 12 : 0)) * k, brim ? GOLD[4] : PALE, { up: (46 + 40 * u) * k, wait: brim ? .16 : 0, life: .7 + u * .5 });
};
export const fx = {
  invert(s = .06) { if (!kit.calm) inv = max(inv, s) }, hold(s) { if (!kit.calm) still = max(still, s) }, shake(n) { shake = max(shake, n) }, coins: throwCoins, float, stamp, confetti,
  /** True during the small silence after a brim: the screen should not move. */
  get frozen() { return still > 0 },
  clear() { for (const a of [coins, nums, stamps, shards, blots, bands, scraps]) a.length = 0; shake = inv = still = rayT = 0 },
  on(e, app) {
    const G = geo(), v = app.v, k = G.land ? 1.7 : 1, st = G.stamp, x = G.g.x;
    switch (e.e) {
      case 'sale': if (e.src === 'thumb') thumbSale(e, G, app);
        else if (e.src === 'hand') { const b = app.bannerAt && app.bannerAt(e.ware); if (b && kit.t - lastHand > .05) { lastHand = kit.t; throwCoins(2, b.x, b.y, { T: .5, dT: .2 }) } bump('hand' + e.ware) }
        else { throwCoins(e.src === 'shelf' ? 30 : 12, G.sail.x + G.sail.w / 2, G.sail.y, { dT: .4 }); float(e.total, G.sail.x + G.sail.w * .45, G.sail.y - 14 * k, 26 * k, GOLD[4], { up: 44 * k }); bump('money', .8) } break;
      case 'honest': stamp(e.streak > 2 ? 'HONEST ×' + e.streak : 'HONEST', st.x, st.y, st.s * (.62 + min(.3, e.ring * .06)), PALE, { bg: INK, life: .62 }); crowdMood('pleased'); break;
      case 'true': stamp('TRUE', st.x, st.y, st.s * 1.12, GOLD[4], { bg: INK, life: .9, star: 1 }); crowdMood('pleased'); fx.shake(3); break;
      case 'greedy': stamp('GREEDY', st.x, st.y, st.s * .95, PALE, { bg: RED, life: .85, r: .07 }); break;
      case 'crack': stamps.length = 0; shatter(); fx.invert(.09); shake = 18; stamp('CRACKED', st.x, st.y + 30 * k, st.s * 1.5, PALE, { bg: RED, life: 1.15, r: -.13 }); crowdMood('scared'); if (e.value > 0) float('-' + fmt(e.value), G.g.x, G.g.y - 60 * k, 26 * k, PALE, { up: 30 * k, life: 1.2, red: 1 }); break;
      case 'crowd': { const d = e.to - e.from; if (d < 0) sendHome(min(12, 1 + Math.ceil(12 * -d / e.from))); const q = G.q[0]; bump('crowd', 1); if (e.why !== 'back' || d > 2) float((d > 0 ? '+' : '-') + fmt(abs(d), { short: true }), q[0] + 6 * k, q[1] - q[2] - 10 * k, 24 * k, d > 0 ? GOLD[4] : PALE, { up: 34 * k, red: d < 0, life: .9 }); break }
      case 'newDigit': if (e.digits > 2) { bump('digit', 1); fx.shake(min(9, 2 + e.digits * .5)); if (e.digits % 3 === 1) { fx.invert(.045); confetti(26) } } break;
      case 'milestone': { const b = bands.find(b => b.ware === e.ware && b.t < .5); if (b) { b.x *= e.x; b.at = e.at; b.t = min(b.t, .1) } else { if (bands.length > 1) bands.length = 1; bands.push({ ware: e.ware, at: e.at, x: e.x, t: 0 }) } fx.invert(.045); fx.shake(8); bump('ware' + e.ware, 1.5); break }
      case 'buy': bump('ware' + e.ware, 1); if (e.first) { stamp(WARES[e.ware].name.toUpperCase(), G.W / 2, st.y - 26 * k, min(st.s * 1.2, G.W * (G.land ? .05 : .11)), GOLD[4], { bg: INK, life: 1.4, r: -.05, fit: G.W * .86 }); fx.shake(5) } break;
      case 'hire': stamp('A HAND', st.x, st.y, st.s, PALE, { bg: INK, life: .9 }); bump('hire' + e.ware, 1.4); fx.shake(4); break;
      case 'shelved': bump('slot' + e.slot, 1); break;
      case 'shelfTick': bump('slot' + e.slot, .8); break;
      case 'perkFired': bump('perk:' + e.id, 1.3); if (e.note && app.charmAt) { const p = app.charmAt(e.id); if (p) float(e.note, p.x, p.y, 15 * k, PALE, { up: 22 * k, life: 1.1, lab: 1 }) } break;
      case 'pearls': bump('pearls', 1); break;
      case 'tollAfford': bump('afford', 1.5); fx.shake(3); break;
      case 'tollPaid': confetti(40); fx.shake(8); fx.invert(.05); break;
      case 'lampOut': case 'lampLit': bump('lamp', 1.5); break;
      case 'bossStart': fx.invert(.08); fx.shake(12); break;
      case 'bossAct': fx.shake(6); break;
      case 'bossBeaten': confetti(60); break;
      case 'tollSoon': bump('soon', 1); if (e.left <= 5) fx.shake(2); break;
    }
  },
  draw(c, L, t, dt) {
    const G = geo(L), k = G.land ? 1.7 : 1; if (still > 0) { still -= dt }
    const live = still > 0 ? 0 : dt;
    // light behind a brim: hard rays, two frames each
    if (rayT > 0) { rayT -= dt * 1.6; const u = clamp(rayT), p = new Path2D(), n = 22, a0 = floor(t * 14) * .13; for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU, w = .035 + .05 * u, r1 = (90 + 760 * (1 - u * u * .3)) * k; p.moveTo(rayAt[0] + cos(a) * 34 * k, rayAt[1] + sin(a) * 34 * k); p.lineTo(rayAt[0] + cos(a - w * u) * r1, rayAt[1] + sin(a - w * u) * r1); p.lineTo(rayAt[0] + cos(a + w * u) * r1, rayAt[1] + sin(a + w * u) * r1) } c.fillStyle = GOLD[4]; c.fill(p) }
    for (let i = blots.length - 1; i >= 0; i--) { const b = blots[i]; b.t += dt; if (b.t < 0) continue; if (b.t > b.life) { blots.splice(i, 1); continue } const u = b.t / b.life, s = back(min(1, u * 6)) * (1 - max(0, u - .5) * 2) ; if (s <= .02) continue; c.save(); c.translate(b.x, b.y + u * u * 40); c.scale(s, s * (1 + u * .5)); c.fillStyle = b.col; c.fill(b.p); c.restore() }
    for (let i = coins.length - 1; i >= 0; i--) { const f = coins[i]; if (f.delay > 0) { f.delay -= dt; continue } f.vy += f.g * live; f.x += f.vx * live; f.y += f.vy * live; f.a += f.w * live; f.life -= live; if (f.life < -.01) { coins.splice(i, 1); if (R() < .3) bump('heap', .8); continue } const im = COIN.spin[((floor(f.a) % 12) + 12) % 12], z = G.heap.c * f.s; if (im) c.drawImage(im, f.x - z / 2, f.y - z / 2, z, z) }
    for (let i = shards.length - 1; i >= 0; i--) { const s = shards[i]; s.t += dt; s.vy += 1500 * k * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.a += s.w * dt; if (s.t > 1.3 || s.y > G.H + 40) { shards.splice(i, 1); continue } c.save(); c.translate(s.x, s.y); c.rotate(s.a); c.scale(s.s, s.s * (.4 + .6 * abs(cos(s.a * 1.7)))); const p = P2(s.p); c.lineWidth = 7; c.lineJoin = 'miter'; c.strokeStyle = INK; c.stroke(p); c.fillStyle = s.red ? RED : PALE; c.fill(p); c.restore() }
    if (scraps.length) { scrapP = scrapP || [spl('-7,-4! 6,-6! 8,3! -5,6!'), spl('-4,-8! 5,-3! 1,8! -6,4!'), spl('0,-7! 7,5! -7,4!')]; for (let i = scraps.length - 1; i >= 0; i--) { const s = scraps[i]; s.y += s.vy * dt; s.x += s.vx * dt + sin(t * 3 + s.a) * 40 * dt; s.a += s.w * dt; if (s.y > G.H * .82) { scraps.splice(i, 1); continue } c.save(); c.translate(s.x, s.y); c.rotate(s.a); c.scale(s.s, s.s * (.25 + .75 * abs(sin(s.a * 1.3 + i)))); c.fillStyle = s.c; c.fill(scrapP[s.p]); c.restore() } }
    for (let i = bands.length - 1; i >= 0; i--) { const b = bands[i]; b.t += dt; if (b.t > 1.25) { bands.splice(i, 1); continue } if (i === 0) drawBand(c, G, b, t, k) }
    for (let i = nums.length - 1; i >= 0; i--) { const n = nums[i]; if (n.wait > 0) { n.wait -= dt; continue } n.t += dt; if (n.t > n.life) { nums.splice(i, 1); continue } const u = n.t / n.life, s = back(min(1, n.t * 9), 3) * (u > .82 ? (1 - u) / .18 : 1), y = n.y - n.up * (1 - (1 - u) * (1 - u)); c.save(); c.translate(n.x, y); c.scale(s, s); const w = 3 * k; if (n.lab) txt(c, n.s, 0, 0, n.z, n.col, { f: LAB, a: 'center', w, kc: INK }); else money(c, n.s, 0, 0, n.z, n.red ? RED : n.col, { a: 'center', w: w * 1.15, kc: n.red ? PALE : INK, sy: 1.12 }); c.restore() }
    for (let i = stamps.length - 1; i >= 0; i--) { const s = stamps[i]; s.t += dt; if (s.t > s.life) { stamps.splice(i, 1); continue } drawStamp(c, s, k) }
    // the whole print jumps or flips
    shake *= exp(-dt * 11); if (shake < .4) shake = 0; const on = shake && !kit.calm, tr = on ? `translate(${round((R() - .5) * 2 * shake)}px,${round((R() - .5) * 1.5 * shake)}px)` : ''; if (tr !== lastTr) { lastTr = tr; kit.cv.style.transform = kit.bg.canvas.style.transform = tr }
    const neg = inv > 0 ? 'invert(1) hue-rotate(180deg) saturate(3)' : ''; inv -= dt; if (kit.cv.style.filter !== neg) kit.cv.style.filter = kit.bg.canvas.style.filter = neg;
  },
};
const SP = []; const P2 = i => SP[i] || (SP[i] = spl(SPLINTERS[i]));
// A stamp: ink block, letters cut out of it, hit hard and a little crooked.
function drawStamp(c, s, k) {
  let z = s.z; if (s.fit) z = fit(c, s.s, z, s.fit); const u = s.t / s.life, hit = s.t < .09 ? 1 + (1 - s.t / .09) * 1.5 : 1 + .05 * exp(-(s.t - .09) * 14) * cos((s.t - .09) * 60), out = u > .84 ? (1 - u) / .16 : 1, w = measure(c, s.s, z) + z * .5, h = z * 1.18;
  c.save(); c.translate(clamp(s.x, w / 2 + 6, geo().W - w / 2 - 6), s.y); c.rotate(s.r); c.scale(hit, hit * out);
  key(c, spl(`${-w / 2},${-h * .52}! ${-w * .2},${-h * .57} ${w * .2},${-h * .5} ${w / 2 + z * .1},${-h * .56}! ${w / 2},${h * .1} ${w / 2 - z * .06},${h * .5}! ${w * .2},${h * .46} ${-w * .25},${h * .54} ${-w / 2 - z * .08},${h * .48}! ${-w / 2 + z * .04},0`), s.bg || INK, 3 * k, PALE);
  if (s.star) for (const q of [-1, 1]) { const X = q * (w / 2 + z * .1), Z = z * .42; c.fillStyle = GOLD[4]; key(c, spl(`${X},${-Z}! ${X + Z * .2},${-Z * .2}! ${X + Z},0! ${X + Z * .2},${Z * .2}! ${X},${Z}! ${X - Z * .2},${Z * .2}! ${X - Z},0! ${X - Z * .2},${-Z * .2}!`), GOLD[4], 2.4 * k, INK) }
  txt(c, s.s, 0, z * .37, z, s.col, { a: 'center', sy: 1.1 }); c.restore();
}
// A ware doubles: a strip of red torn across the sky with the new number punched through it.
function drawBand(c, G, b, t, k) {
  const u = b.t / 1.25, W = G.W, h = 92 * k * (G.land ? .95 : 1), y = G.land ? 300 : G.money.y + 22, a = back(min(1, b.t * 7), 1.2), z = u > .84 ? (u - .84) / .16 : 0, x0 = -W * (1 - a) + W * 1.1 * z * z;
  c.save(); c.translate(x0, y); c.rotate(-.035); const r = rng(b.ware + 3), p = [[-30, 0, 1]], n = 16; for (let i = 0; i <= n; i++) p.push([-30 + (W + 60) * i / n, (r() - .5) * 7 * k, i % 2]); for (let i = n; i >= 0; i--) p.push([-30 + (W + 60) * i / n, h + (r() - .5) * 8 * k, i % 2]); key(c, spl(p), RED, 3.5 * k, PALE); c.fillStyle = INK; c.fill(cut(`0,${h * .1} ${W * .5},${h * .06} ${W},${h * .12} ${3 * k} .5; 0,${h * .92} ${W * .5},${h * .95} ${W},${h * .9} ${4 * k} .5`));
  const hit = 1 + max(0, .16 - b.t) * 6, xs = '×' + fmt(b.x), wn = WARES[b.ware].name, big = 78 * k, wx = measure(c, xs.slice(1), big) + big * .5, cx = W - 20 * k - wx / 2;
  const art = WARE_ART[WARES[b.ware].id]; let tx = 20 * k; if (art && art.icon) { c.save(); c.translate(14 * k, h * .09); c.scale(.74 * k, .74 * k); try { art.icon(c) } catch { /* fine */ } c.restore(); tx = 98 * k }
  const lz = fit(c, wn.toUpperCase(), 24 * k, cx - wx / 2 - tx - 8 * k, LAB, .4); txt(c, wn.toUpperCase(), tx, h * .5, lz, PALE, { f: LAB, ls: .4 }); txt(c, b.at + ' OF THEM', tx, h * .5 + 25 * k, 19 * k, GOLD[4], { f: LAB, ls: .6 });
  c.translate(cx, h * .5); c.scale(hit, hit); txt(c, '×', -wx / 2, big * .3, big * .74, PALE, { f: LAB }); txt(c, xs.slice(1), wx / 2 + 3 * k, big * .37 + 3 * k, big, GOLD[2], { a: 'right', sy: 1.16 }); txt(c, xs.slice(1), wx / 2, big * .37, big, PALE, { a: 'right', sy: 1.16 }); c.restore();
}
