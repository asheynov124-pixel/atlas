// Shared by title, toll, over, dawn and pause: torn-cloth buttons, the coin, the great wave, rays, bills. No game rules.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, hypot, sqrt, exp, atan2, round, clamp, lerp, rng, spl, wedge, cut, key, halftone, sprite, put, txt, measure, goldGrad, fit, wrap, NUM, LAB } from '../art/ink.js';
import { kit, region, press, hover, focused, px, ease } from './kit.js';

// ---------- baked things, thrown away on resize
let gen = -1; const M = new Map();
export function baked(id, w, h, draw, ox = 0, oy = 0, k = 1) {
  if (gen !== kit.gen) { M.clear(); gen = kit.gen }
  let s = M.get(id); if (!s) { if (M.size > 140) M.delete(M.keys().next().value); s = sprite(w, h, px(k), draw, ox, oy); M.set(id, s) } return s;
}
export const forget = pre => { for (const k of [...M.keys()]) if (k.startsWith(pre)) M.delete(k) };
// time on threes, for the printed feel
export const on3 = (t, f = 12) => floor(t * f) / f;
export const back = (u, s = 1.9) => { u = clamp(u) - 1; return u * u * ((s + 1) * u + s) + 1 };
export const out = u => 1 - Math.pow(1 - clamp(u), 3);
export const inn = u => { u = clamp(u); return u * u * u };

// ---------- ribbon: a cut that follows many points, swelling in the middle
export function ribbon(path, pts, w, bias = .5) {
  const n = pts.length, L = [], R = [];
  for (let i = 0; i < n; i++) { const a = pts[max(0, i - 1)], b = pts[min(n - 1, i + 1)], m = hypot(b[0] - a[0], b[1] - a[1]) || 1, t = i / (n - 1), q = t < bias ? t / bias : (1 - t) / (1 - bias), h = w * .5 * sin(q * PI / 2), nx = -(b[1] - a[1]) / m, ny = (b[0] - a[0]) / m; L.push([pts[i][0] + nx * h, pts[i][1] + ny * h]); R.push([pts[i][0] - nx * h, pts[i][1] - ny * h]) }
  path.moveTo(L[0][0], L[0][1]); for (const q of L) path.lineTo(q[0], q[1]); for (const q of R.reverse()) path.lineTo(q[0], q[1]); path.closePath(); return path;
}
export function rays(c, x, y, r0, n, col, far = 2400, spin = 0, share = .27) {
  const p = new Path2D(); for (let i = 0; i < n; i++) { const a = (i + .5) / n * TAU + spin, w = TAU / n * share; p.moveTo(x + cos(a) * r0, y + sin(a) * r0); p.lineTo(x + cos(a - w) * far, y + sin(a - w) * far); p.lineTo(x + cos(a + w) * far, y + sin(a + w) * far); p.closePath() } c.fillStyle = col; c.fill(p);
}
export function ringsOut(c, x, y, r, n, col, k = 1) { c.lineWidth = 1.3 * k; c.strokeStyle = col; for (let i = 0; i < n; i++) { c.beginPath(); c.arc(x, y, r + (10 + i * i * 1.5 + i * 9) * k, 0, TAU); c.stroke() } }
export function sandLines(c, x0, x1, y0, y1, col, col2, n = 60, k = 1, seed = 77) {
  const r = rng(seed), w = new Path2D(), w2 = new Path2D(); for (let i = 0; i < n; i++) { const q = Math.pow(r(), 1.6), y = lerp(y0 + 5, y1, q), x = lerp(x0, x1, r()), l = (16 + q * 90) * k; wedge(i % 4 ? w : w2, x - l, y, x, y + (r() - .5) * 10 * k, x + l, y + 2, (1 + q * 4.4) * k, .5) } c.fillStyle = col; c.fill(w); c.fillStyle = col2; c.fill(w2);
}

// ---------- the coin she was paid. One face a moon, the other a child, nearly rubbed away
function coinFrame(d, spin) {
  const S = d * 2, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S), D = im.data;
  const n = [sin(spin), .08, cos(spin)], q = hypot(...n); n[0] /= q; n[1] /= q; n[2] /= q;
  const u = [cos(spin), 0, -sin(spin)], v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], R = .93, H = .085;
  const blob = (a, b, x0, y0, rx, ry) => 1 - hypot((a - x0) / rx, (b - y0) / ry);
  const h1 = (a, b) => { const r = hypot(a, b); let h = r > .84 ? .055 : r > .79 ? -.02 : 0; const m = .5 - hypot(a + .05, b), m2 = hypot(a - .19, b + .04) - .43; if (m > 0 && m2 > 0) h += .075 * clamp(min(m, m2) * 9); const an = atan2(b, a), g = (((an / TAU * 24) % 1) + 1) % 1 - .5; if (abs(r - .69) < .03 && abs(g) * r * TAU / 24 < .032) h += .035; return h };
  const h2 = (a, b) => { const r = hypot(a, b); let h = r > .84 ? .05 : r > .79 ? -.015 : 0; // the child: hat, cheek, nose, collar
    const s = max(blob(a, b, -.02, -.02, .27, .3), blob(a, b, -.27, .02, .1, .09), blob(a, b, .02, .54, .42, .2) * (b < .66 ? 1 : 0), blob(a, b, .02, -.27, .42, .1), blob(a, b, .04, -.38, .24, .22)); h += .05 * clamp(s * 5); if (abs(b + .19) < .02 && abs(a) < .34) h -= .03; if (hypot(a + .13, b + .02) < .035) h -= .035; const an = atan2(b, a), g = (((an / TAU * 24) % 1) + 1) % 1 - .5; if (abs(r - .69) < .03 && abs(g) * r * TAU / 24 < .032) h += .03; return h };
  const ramp = [[34, 18, 6], [122, 70, 10], [190, 124, 22], [231, 174, 50], [250, 218, 120], [255, 248, 214]], sg = n[2] >= 0 ? 1 : -1, hgt = sg > 0 ? h1 : (a, b) => h2(-a, b);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const X = (i + .5) / S * 2 - 1, Y = (j + .5) / S * 2 - 1; if (X * X + Y * Y > 1) continue; let N = null, edge = 0;
    if (abs(n[2]) > .02) { const z = (sg * H - X * n[0] - Y * n[1]) / n[2], p = [X - sg * H * n[0], Y - sg * H * n[1], z - sg * H * n[2]], a = p[0] * u[0] + p[1] * u[1] + p[2] * u[2], b = -(p[0] * v[0] + p[1] * v[1] + p[2] * v[2]);
      if (hypot(a, b) <= R) { const e = .02, h0 = hgt(a, -b), gx = (hgt(a + e, -b) - h0) / e, gy = -(hgt(a, -b - e) - h0) / e; N = [0, 1, 2].map(k => n[k] * sg - gx * u[k] * .75 + gy * v[k] * .75); edge = hypot(a, b) > .9 ? 1 : 0 } }
    if (!N) { const k = X * n[0] + Y * n[1], A = [X - n[0] * k, Y - n[1] * k, -n[2] * k], B = [-n[0] * n[2], -n[1] * n[2], 1 - n[2] * n[2]], a = B[0] ** 2 + B[1] ** 2 + B[2] ** 2; if (a > 1e-5) { const b = A[0] * B[0] + A[1] * B[1] + A[2] * B[2], cc = A[0] ** 2 + A[1] ** 2 + A[2] ** 2 - R * R, D2 = b * b - a * cc; if (D2 > 0) { const z = (-b + sqrt(D2)) / a; if (abs(X * n[0] + Y * n[1] + z * n[2]) <= H) { const Q = [A[0] + B[0] * z, A[1] + B[1] * z, A[2] + B[2] * z], an = atan2(Q[0] * v[0] + Q[1] * v[1] + Q[2] * v[2], Q[0] * u[0] + Q[1] * u[1] + Q[2] * u[2]), w = sin(an * 54) * .5; N = [Q[0] / R, Q[1] / R + w, Q[2] / R] } } } }
    if (!N) continue; const m = hypot(...N); N = N.map(a => a / m); const rx = 2 * N[2] * N[0], ry = 2 * N[2] * N[1], rz = 2 * N[2] * N[2] - 1, e = rx * .62 + ry * .78;
    let V = .5 - .36 * ry + .14 * rz + .95 * exp(-(((e + .62) / .16) ** 2)) + .34 * exp(-(((e + .08) / .07) ** 2)) - .42 * exp(-(((e - .42) / .16) ** 2)) + .3 * exp(-(((e - .86) / .1) ** 2)) - edge * .12; V = clamp(V) * 5;
    const lo = floor(V), f = clamp((V - lo - .5) * 5 + .5), P = ramp[lo], Q = ramp[min(5, lo + 1)], k = (j * S + i) * 4; D[k] = lerp(P[0], Q[0], f); D[k + 1] = lerp(P[1], Q[1], f); D[k + 2] = lerp(P[2], Q[2], f); D[k + 3] = 255;
  }
  x.putImageData(im, 0, 0); const o = document.createElement('canvas'), pad = 6; o.width = o.height = d + pad * 2; const y = o.getContext('2d'); y.imageSmoothingQuality = 'high'; const sil = document.createElement('canvas'); sil.width = sil.height = S; const w = sil.getContext('2d'); w.drawImage(c, 0, 0); w.globalCompositeOperation = 'source-in'; w.fillStyle = INK; w.fillRect(0, 0, S, S);
  const kw = max(1.4, d * .026); for (let a = 0; a < 12; a++) y.drawImage(sil, pad + cos(a * PI / 6) * kw, pad + sin(a * PI / 6) * kw, d, d); y.drawImage(c, pad, pad, d, d); o.f = (d + pad * 2) / d; return o;
}
const COIN = { n: 24, f: [], d: 0, owed: 0 };
// The big coin at x,y, `size` across. a = turn in radians. Frames are struck one per call so nothing stalls.
export function coin(c, x, y, size, a, sq = 1) {
  const d = min(190, round(size * px())); if (COIN.d !== d) { COIN.d = d; COIN.f = [] }
  const want = ((round(a / TAU * COIN.n) % COIN.n) + COIN.n) % COIN.n; let fr = COIN.f[want]; if (!fr) { fr = COIN.f[want] = coinFrame(d, want / COIN.n * TAU + .001) }
  const s = size * fr.f; c.save(); c.translate(x, y); c.scale(1 / sq, sq); c.drawImage(fr, -s / 2, -s / 2, s, s); c.restore();
}
// Small falling money, cheap: drawn, not lit
export function chip(c, x, y, r, a) { const w = abs(cos(a)); c.save(); c.translate(x, y); c.rotate(.3); c.beginPath(); c.ellipse(0, 0, r * max(.16, w) + 1.5, r + 1.5, 0, 0, TAU); c.fillStyle = INK; c.fill(); c.beginPath(); c.ellipse(0, 0, r * max(.16, w), r, 0, 0, TAU); c.fillStyle = w > .6 ? GOLD[3] : GOLD[2]; c.fill(); if (w > .3) { c.beginPath(); c.ellipse(-r * .12 * w, -r * .1, r * .62 * w, r * .66, 0, 0, TAU); c.fillStyle = w > .75 ? GOLD[4] : GOLD[3]; c.fill(); c.beginPath(); c.ellipse(r * .14 * w, r * .04, r * .5 * w, r * .56, 0, 0, TAU); c.fillStyle = GOLD[2]; c.fill() } c.restore() }
// The heap, piled from chips once and baked
export const heap = (c, x, y, w, h, n = 90, r = 11, seed = 4) => { const s = baked(`heap${w}|${h}|${n}|${r}`, w + r * 4, h + r * 4, c => { const R = rng(seed), L = []; for (let i = 0; i < n; i++) { const u = (R() + R() + R()) / 3 * 2 - 1, p = Math.pow(max(0, 1 - abs(u) * 1.02), 1.15), z = R(); L.push([u, p * z, R()]) } L.sort((a, b) => b[1] - a[1]); c.fillStyle = INK; c.fill(spl(`${r * 2},${h + r * 2}! ${r * 2 + w * .16},${h * .78 + r * 2} ${r * 2 + w * .36},${h * .26 + r * 2} ${r * 2 + w * .5},${h * .06 + r * 2} ${r * 2 + w * .66},${h * .3 + r * 2} ${r * 2 + w * .86},${h * .8 + r * 2} ${r * 2 + w},${h + r * 2}!`));
  for (const [u, p, j] of L) { const X = r * 2 + w / 2 + u * w * .48, Y = r * 2 + h - p * h * .94; c.save(); c.translate(X, Y); c.rotate((j - .5) * .7); const ry = r * (.34 + j * .22); c.fillStyle = INK; c.beginPath(); c.ellipse(0, 2.2, r + 1.4, ry + 2.4, 0, 0, TAU); c.fill(); c.fillStyle = GOLD[1]; c.beginPath(); c.ellipse(0, 2.2, r, ry + .8, 0, 0, TAU); c.fill(); c.fillStyle = j > .5 ? GOLD[3] : GOLD[2]; c.beginPath(); c.ellipse(0, 0, r, ry, 0, 0, TAU); c.fill(); c.fillStyle = j > .55 ? GOLD[4] : GOLD[3]; c.beginPath(); c.ellipse(-r * .1, -ry * .1, r * .68, ry * .62, 0, 0, TAU); c.fill(); c.fillStyle = GOLD[2]; c.beginPath(); c.ellipse(r * .1, ry * .12, r * .52, ry * .46, 0, 0, TAU); c.fill(); if (j > .82) { c.fillStyle = GOLD[5]; c.beginPath(); c.ellipse(-r * .4, -ry * .4, r * .2, ry * .18, 0, 0, TAU); c.fill() } c.restore() } }); c.drawImage(s, x - r * 2, y - h - r * 2, s.w, s.h) };
export function pearl(c, x, y, r, ink = INK) { c.fillStyle = ink; c.beginPath(); c.arc(x, y, r + max(1.2, r * .13), 0, TAU); c.fill(); c.fillStyle = PALE; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.fillStyle = DUSK2; c.fill(crescent(x, y, r)); c.fillStyle = INK; c.beginPath(); c.ellipse(x - r * .34, y - r * .36, r * .2, r * .13, -.7, 0, TAU); c.fill() }
const crescent = (x, y, r) => { const p = new Path2D(); p.arc(x, y, r, -.35, PI * .82); p.quadraticCurveTo(x + r * .35, y + r * .62, x + r * .94, y - r * .34); p.closePath(); return p };

// ---------- lantern, hung by its ring at 0,0. size 1 = 44 units tall
export function lantern(c, x, y, s, lit, t, ink = INK, paper = BONE) {
  c.save(); c.translate(x, y); c.scale(s, s); key(c, spl('-3,-1! 3,-1! 8,6! 9,9! 7,11 8.5,20 6,27! 8,31! -8,31! -6,27! -8.5,20 -7,11 -9,9! -8,6!'), ink, 1.6, paper); const pane = spl('-5.4,11.6! 5.4,11.6! 6.4,19 4.6,26! -4.6,26! -6.4,19');
  if (lit > 0) { c.fillStyle = GOLD[3]; c.fill(pane); const w = sin(t * 8 + x) * .8, h = 12 * lit; c.fillStyle = PALE; c.fill(spl([[0, 25, 0], [-3, 25 - h * .33, 0], [w, 25 - h, 1], [3, 25 - h * .33, 0]])) }
  else { c.fillStyle = paper; c.fill(pane); c.fillStyle = ink; c.fill(cut('0,26 -1,23 1,20 1.6 .4; -4.6,13 -5,19 -3.6,25 1.4 .5')); c.lineWidth = 1.3; c.strokeStyle = ink; c.stroke(spl([[1, 19, 0], [sin(t * 1.6) * 2, 14, 0], [2 + sin(t * 1.6 + 1) * 2, 9, 0]], false)) } c.restore();
}

// ---------- torn cloth: every button that matters
export function clothPath(w, h, seed = 1, tear = 1) {
  const r = rng(seed * 97 + round(w)), p = [[1, 2, 1], [w * .3, 0, 0], [w * .7, 3, 0], [w - 1, 1, 1], [w - 3, h * .45, 0], [w + 1, h - 4 * tear, 1]], n = max(4, round(w / 34)); let x = w;
  for (let i = 0; i < n; i++) { const x2 = w - (i + 1) * w / n, nick = r() < .42; if (nick && i < n - 1) { const m = lerp(x, x2, .5); p.push([m + 4, h - r() * 3 * tear, 1], [m + 1, h - (6 + r() * 9) * tear, 1], [m - 3, h + (r() * 2 - 1) * tear, 1]) } p.push([x2, h - r() * 5 * tear, r() < .5 ? 1 : 0]); x = x2 } p.push([3, h * .5, 0]); return spl(p);
}
const FACE = { red: [RED, PALE, RED2], ink: [INK, PALE, '#3b332c'], bone: [BONE, INK, DUSK], gold: [GOLD[3], INK, GOLD[2]], dusk: [DUSK, INK, DUSK2] };
// o: { sub, face:'red'|'ink'|'bone'|'dusk', key, tap, off, size, line (key-line colour), f, sway, seed }
export function cloth(c, id, x, y, w, h, label, o = {}) {
  const [bg, fg, fold] = FACE[o.face || 'red'], p = press(id), hot = !o.off && (hover(id) || focused(id)), line = o.line || (o.face === 'ink' ? BONE : INK), big = h > 50, sz = o.size || min(h * .5, 44);
  const s = baked(`cloth|${id}|${w | 0}|${h | 0}|${label}|${o.sub || ''}|${o.face}|${o.off ? 1 : 0}|${line}`, w + 20, h + 20, c => {
    const path = clothPath(w, h, o.seed || label.length, min(1, h / 60)); c.save(); c.translate(3, 4); c.fillStyle = line; c.fill(path); c.restore(); key(c, path, o.off ? DUSK : bg, 2.4, line);
    c.save(); c.clip(path); c.fillStyle = o.off ? DUSK2 : fold; const f = new Path2D(); for (const [u, w0, hh] of [[.07, .05, .9], [.29, .03, .6], [.58, .025, .7], [.9, .06, 1]]) { const X = w * u, W = max(8, w * w0); spl(`${X},${h * (1 - hh)}! ${X + W * .3},${h * .5} ${X + W},${h + 4}! ${X - W * .5},${h + 4}! ${X - W * .1},${h * .5}`, true, f) } c.fill(f); c.restore();
    for (const u of [8, w - 8]) { c.fillStyle = line === bg ? fg : line; c.beginPath(); c.arc(u, 8, 2.6, 0, TAU); c.fill(); c.fillStyle = bg === BONE ? DUSK2 : PALE; c.beginPath(); c.arc(u - .7, 7.3, 1, 0, TAU); c.fill() }
    const f1 = o.f || NUM, sub = o.sub, zs = o.subSize || clamp(h * .22, 13.5, 20), z = fit(c, label, sz, w - 34, f1, f1 === LAB ? .6 : 0), sy = f1 === LAB ? 1.06 : 1.16, cap = z * .7 * sy, gap = zs * .5, tot = cap + (sub ? gap + zs * .72 : 0), y0 = (h - 2) / 2 - tot / 2 + cap;
    if (o.off) { txt(c, label, w / 2, y0, z, '#75695a', { a: 'center', f: f1, sy, ls: f1 === LAB ? .6 : 0 }) } else { if (f1 === NUM && bg !== BONE && bg !== DUSK) txt(c, label, w / 2 + z * .045, y0 + z * .05, z, bg === RED ? INK : RED, { a: 'center', f: f1, sy }); txt(c, label, w / 2, y0, z, fg, { a: 'center', f: f1, sy, ls: f1 === LAB ? .6 : 0 }) }
    if (sub) txt(c, sub, w / 2, y0 + gap + zs * .72, fit(c, sub, zs, w - 26, LAB, .4), o.off ? '#75695a' : bg === RED ? GOLD[4] : fg, { a: 'center', f: LAB, ls: .4 });
  }, -6, -6);
  const t = kit.t, sway = kit.calm ? 0 : sin(t * 1.3 + x * .02) * .004 + (hot ? sin(t * 9) * .004 : 0); c.save(); c.translate(x + w / 2, y + 6 + p * 5); c.rotate(sway); c.scale(1 + p * .025, (1 - p * .07) * (1 + (hot ? .015 : 0))); c.translate(-w / 2, -6); put(c, s); if (focused(id)) { c.lineWidth = 3; c.strokeStyle = GOLD[3]; c.strokeRect(-3, -3, w + 6, h + 6) } c.restore();
  region(id, x, y, w, h, { tap: o.off ? o.offTap : o.tap, key: o.key, label: o.say || label + (o.sub ? '. ' + o.sub : ''), off: o.off && !o.offTap });
}
// A small word on a string: quiet choices
export function tag(c, id, x, y, label, o = {}) {
  const z = o.size || 16, w = o.w || measure(c, label, z, LAB, .6) + z * 2, h = o.h || z * 2, p = press(id), fg = o.ink || INK, bg = o.paper || BONE, X = o.a === 'right' ? x - w : o.a === 'center' ? x - w / 2 : x;
  const s = baked(`tag|${label}|${w | 0}|${h}|${fg}|${bg}`, w + 14, h + 14, c => { key(c, spl(`${h * .34},1! ${w - 1},2! ${w - 2},${h * .5} ${w},${h - 1}! ${h * .34},${h}! 1,${h * .56}! 1,${h * .42}!`), bg, 1.8, fg); c.fillStyle = fg; c.beginPath(); c.arc(h * .36, h * .5, h * .085, 0, TAU); c.fill(); txt(c, label, w / 2 + h * .15, h / 2 + z * .36, z, fg, { f: LAB, a: 'center', ls: .6 }) }, -5, -5);
  c.save(); c.translate(X + w / 2, y + h / 2 + p * 2); c.scale(1 - p * .05, 1 - p * .05); c.rotate(hover(id) || focused(id) ? -.02 : 0); c.translate(-w / 2, -h / 2); put(c, s); if (focused(id)) { c.lineWidth = 2.5; c.strokeStyle = GOLD[3]; c.strokeRect(-2, -2, w + 4, h + 4) } c.restore();
  const pad = max(0, (44 - h) / 2); region(id, X - 4, y - pad, w + 8, h + pad * 2, { tap: o.tap, key: o.key, label: o.say || label }); return w;
}
// Number as an object: gold ghost behind black (or any pair)
export function slab(c, s, x, y, z, col = INK, { a = 'left', sy = 1.35, k = 1, sh = [GOLD[2], GOLD[3]], ls = 0 } = {}) { txt(c, s, x + z * .045 * k, y + z * .05 * k, z, sh[0], { a, sy, ls }); if (sh[1]) txt(c, s, x + z * .03 * k, y + z * .034 * k, z, sh[1], { a, sy, ls }); txt(c, s, x, y, z, col, { a, sy, ls }) }
// Wrapped text block. Returns the y after the last line.
export function block(c, s, x, y, z, w, col, { f = LAB, lh = 1.22, a = 'left', sy = 1, ls = .1 } = {}) { for (const l of wrap(c, s, z, w, f, ls)) { txt(c, l, x, y, z, col, { f, a, sy, ls }); y += z * lh } return y }

// ---------- the great wave. Its hollow is a circle of radius 100 at 0,0 (the Moon lives there). It stands to the right and curls over to the left
export const WAVE = '-640,196! -420,186 -250,176 -130,160 -20,132 58,100 100,50 113,-4 102,-56 70,-96 24,-116 -14,-120! -22,-102 -40,-78 -62,-58! -58,-84 -52,-104 -54,-124! -70,-108 -92,-78 -104,-40! -108,-72 -100,-100 -96,-124! -120,-108 -146,-72 -150,-18! -162,-56 -158,-92 -146,-124! -166,-116 -190,-92 -204,-54! -212,-96 -194,-136 -160,-164! -186,-164 -206,-156 -224,-138! -214,-172 -176,-200 -128,-214! -148,-226 -166,-226 -184,-220! -156,-246 -104,-252 -56,-250 20,-262 104,-254 190,-226 280,-176 372,-104 470,-20 600,60 760,120! 760,900! -640,900!';
const edge = (a, k) => { // a: angle, k: 0 at the hollow, 1 at the back of the wave
  const o = a < -PI / 2 ? lerp(250, 205, clamp((-PI / 2 - a) / 1.2)) : a < 0 ? lerp(420, 250, clamp(-a / (PI / 2)) ** .7) : lerp(420, 760, clamp(a / 1.2)); return lerp(117, o, k) };
export function drawWave(c, { ink = INK, bone = BONE, kw = 4, lines = 1, red = RED } = {}) {
  const w = spl(WAVE); if (red) { c.save(); c.translate(-5, 4); c.fillStyle = red; c.lineJoin = 'round'; c.lineWidth = kw * 2 + 3; c.strokeStyle = bone; c.stroke(w); c.fill(w); c.restore() } else { c.lineJoin = 'round'; c.lineWidth = kw * 2; c.strokeStyle = bone; c.stroke(w) } c.fillStyle = ink; c.fill(w);
  c.save(); c.clip(w); const r = rng(31), p = new Path2D(), N = 25;
  for (let i = 0; i < N; i++) { const k = .035 + Math.pow(i / N, .95) * .95, m = i % 3 === 0 ? 2 : 1; let from = 1.15 - r() * .5; for (let j = 0; j < 3; j++) { const span = .7 + r() * 1.1, to = from - span, pts = []; const stop = max(to, lerp(-1.62, -2.15, clamp(k * 2.2))); if (from - stop < .22) break; for (let q = 0; q <= 22; q++) { const a = lerp(from, stop, q / 22), R = edge(a, k + sin(a * 3 + i) * .006); pts.push([cos(a) * R, sin(a) * R * (a > 0 ? 1 - a * .06 : 1)]) } ribbon(p, pts, (1.3 + r() * 1.7 + k * 3.4) * m * lines, .3 + r() * .4); from = stop - .12 - r() * .3; } }
  // sea floor lines running out to the left
  for (let i = 0; i < 26; i++) { const y = 176 + i * i * .55 + i * 9, x0 = -640 + r() * 200, x1 = x0 + 300 + r() * 560; for (let j = 0; j < 2; j++) wedge(p, x0 + j * 520, y + r() * 5, (x0 + x1) / 2 + j * 520, y - 12 + r() * 20, x1 + j * 520, y - 6 - r() * 30, 2 + r() * 4, .5) }
  c.fillStyle = bone; c.fill(p);
  // fingers: a rib of light down each claw
  c.fill(cut('20,-140 -36,-140 -55,-74 6 .45; 10,-154 -84,-158 -102,-54 7 .5; 0,-168 -128,-172 -148,-34 8 .5; -10,-182 -186,-184 -203,-66 8 .5; -20,-196 -150,-206 -216,-148 7 .5; -14,-212 -100,-226 -168,-222 7 .5; -20,-228 -70,-240 -120,-238 5 .5')); c.restore();
}
// spray: flung drops off the crest
export function spray(c, t, col, n = 26, seed = 3) { const r = rng(seed); c.fillStyle = col; const p = new Path2D(); for (let i = 0; i < n; i++) { const a = r(), b = r(), s = 2 + r() * 6, u = kit.calm ? .4 : (r() + t * (.05 + r() * .06)) % 1, x = -120 - a * 170 - u * 70, y = -120 + b * 90 + u * u * 200 - a * 30, q = s * (1 - u * .7) * sin(min(1, u * 6) * PI / 2); p.moveTo(x - q, y); p.quadraticCurveTo(x - q * .2, y - q * 1.7, x + q * .7, y - q * 1.9); p.quadraticCurveTo(x + q * 1.4, y + q * .6, x, y + q); p.quadraticCurveTo(x - q, y + q, x - q, y) } c.fill(p) }
export function maria(c, r, col = DUSK2, d = 3.1) { c.save(); c.scale(r / 100, r / 100); const m = new Path2D(); spl('-96,-8 -84,-46 -58,-66 -30,-62 -14,-48 -26,-36 -48,-38 -50,-22 -72,-8 -66,10 -84,22', true, m); spl('22,-92 48,-86 62,-70 52,-62 34,-74', true, m); spl('58,-10 78,-16 96,2 94,34 76,56 66,46 74,28 62,14', true, m); spl('-40,40 -14,30 14,40 30,60 6,74 -26,68', true, m); halftone(c, m, [-100, -100, 100, 100], d, .42, col, (x, y) => .34 + .28 * sin(x * .06 + y * .05)); halftone(c, null, [-100, -100, 100, 100], d, .42, col, (x, y) => hypot(x, y) > 99 ? 0 : clamp((hypot(x + 16, y + 22) - 90) / 30) * .7); c.restore() }

// ---------- the errand girl from behind: her grandmother's coat, much too big. feet at 0,0, about 205 tall
export function girl(c, { ink = INK, bone = BONE, kw = 4 } = {}) {
  key(c, spl('-20,-46! -9,-46! -8,-24 -9,-12 -6,-1! -28,2! -31,-5 -21,-13 -20,-26'), ink, kw, bone); key(c, spl('8,-46! 20,-46! 22,-26 24,-13 38,-6 38,1! 12,2! 11,-12 9,-26'), ink, kw, bone);
  c.fillStyle = bone; c.fill(cut('-20,-35 -14,-33 -9,-35 3 .5; -20,-27 -14,-25 -8,-27 3 .5; 9,-35 15,-33 21,-35 3 .5; 10,-27 16,-25 22,-27 3 .5'));
  // hair got loose
  key(c, spl('10,-160! 26,-158 40,-164 58,-158! 48,-154 56,-146! 40,-148 30,-142 14,-144!'), ink, 2.6, bone);
  // the coat, hem taken by the wind
  key(c, spl('-14,-143! -25,-137 -32,-118 -35,-92 -42,-64 -54,-40! -38,-42 -30,-36! -16,-42 -2,-35 14,-42 26,-36! 40,-46 56,-44 74,-54! 58,-68 46,-92 36,-118 28,-136 15,-143!'), ink, kw, bone);
  // one arm down, the bottle by its neck
  key(c, spl('-20,-138! -36,-124 -47,-98 -55,-72! -47,-67 -37,-69! -32,-92 -22,-112!'), ink, kw * .55, bone);
  key(c, spl('-52,-70! -44,-70! -43,-61 -37,-54 -34,-46 -35,-25! -60,-25! -62,-46 -58,-54 -52,-61!'), bone, 2.6, ink); c.fillStyle = ink; c.fill(cut('-56,-46 -56,-38 -55,-30 2.4 .5; -48,-41 -42,-41 -39,-42 1.6 .5; -49,-35 -43,-35 -40,-36 1.6 .5; -53,-66 -48,-64 -43,-66 2 .5'));
  // head, a man's hat, and the other hand keeping it on
  key(c, spl('-13,-140! -21,-156 -18,-174 0,-182 18,-174 21,-157 14,-140! 0,-136'), ink, kw, bone);
  key(c, spl('-40,-166! -22,-170 0,-172 24,-174 45,-182! 32,-168 4,-158 -22,-159'), ink, 3, bone); key(c, spl('-20,-166! -25,-188 -20,-204 -6,-202 8,-210 21,-199 23,-172! 0,-168'), ink, 3, bone);
  key(c, spl('14,-141! 30,-138 48,-146 60,-162 56,-176 44,-187 33,-191! 27,-184 28,-177! 36,-174 41,-166 36,-158 24,-156!'), ink, kw * .55, bone); key(c, spl('34,-192! 27,-197 21,-194! 19,-188 24,-180! 29,-176!'), bone, 2, ink);
  c.fillStyle = bone; c.fill(cut('-14,-176 -18,-190 -13,-198 3 .5; -32,-164 -8,-166 18,-168 2 .5; -10,-132 -22,-92 -38,-46 4 .5; 1,-132 0,-86 -4,-40 3 .5; 12,-132 22,-92 40,-48 4 .5; 22,-126 34,-92 60,-54 3 .5; -28,-120 -40,-98 -46,-76 2.6 .5; 28,-146 44,-152 52,-166 2.6 .5; -24,-74 -17,-69 -8,-70 3 .5; 10,-70 20,-71 27,-76 3 .5; 20,-153 32,-156 46,-157 1.6 .5'));
}
// her scarf: the one red thing. Live. from the neck, out along the wind
export function scarf(c, t, len = 190, dir = 1, { bone = BONE, ink = INK, k = 1 } = {}) {
  const N = 11, T = kit.calm ? 1.7 : on3(t, 14), up = [], dn = []; for (let i = 0; i <= N; i++) { const u = i / N, x = dir * (6 + u * len), y = -141 - u * 34 + sin(u * 5.2 - T * 3.1) * 15 * u + sin(u * 11 - T * 4.7) * 4 * u, w = (11 + u * 12 + sin(u * 7 - T * 2.6) * 4) * k; up.push([x, y - w / 2, 0]); dn.push([x + sin(T * 2) * 2 * u, y + w / 2, 0]) }
  const e = up[N], f = dn[N]; e[2] = f[2] = 1; const tip = [[e[0] - dir * 13, lerp(e[1], f[1], .5), 1]]; const p = spl([...up, ...tip, ...dn.reverse()]); key(c, p, RED, 3, bone); c.fillStyle = RED2; const q = new Path2D(); for (let i = 1; i < N; i += 2) { const a = up[i], b = up[i + 1], m = dn[N - i] || a; wedge(q, a[0], lerp(a[1], m[1], .35), (a[0] + b[0]) / 2, lerp(a[1], m[1], .7), b[0] + dir * 14, lerp(a[1], m[1], .45), 3.4, .5) } c.fill(q);
  key(c, spl('-19,-146! 0,-138 20,-147! 23,-136 12,-128 -10,-128 -21,-136'), RED, 2.4, bone); c.fillStyle = RED2; c.fill(cut('-14,-139 0,-132 16,-140 2.6 .5'));
}

// ---------- one spoken line from src/story, remembered so it is not said twice. app.story may offer say(kind) itself.
import * as STORY from '../story/index.js';
import { pick, pickDawn, render, mark } from '../story/select.js';
export const memOf = app => app.mem || (app.profile && app.profile.flags && app.profile.flags.story) || STORY.newMemory();
export function keepMem(app, mem) { if (app.setMem) return app.setMem(mem); if (app.mem !== undefined) app.mem = mem; if (app.profile) { app.profile.flags = app.profile.flags || {}; app.profile.flags.story = mem } app.saveProfile && app.saveProfile() }
export function tell(app, kind, live = true) { try { const m = memOf(app), f = STORY.factsFor(m, app.profile || {}, live ? app.v : null), e = pick(kind, f, m.seen, Math.random); if (!e) return null; keepMem(app, { ...m, seen: mark(m.seen, e.id) }); return render(e, f) } catch (e) { return null } }
export function tellDawn(app) { try { const m = memOf(app), f = STORY.factsFor(m, app.profile || {}, null); return { facts: f, talks: pickDawn(f, m.seen, Math.random).map(e => ({ id: e.id, lines: render(e, f) })) } } catch (e) { return { facts: STORY.emptyFacts(), talks: [] } } }
export const heard = (app, id) => { const m = memOf(app); keepMem(app, { ...m, seen: mark(m.seen, id) }) };
export { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, STORY };
