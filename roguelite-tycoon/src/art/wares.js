// The ten impossible goods. WARE_ART[id] = { icon(c), contents(c, fillY, t, slosh, g), silhouette(c, colour) }.
// icon and silhouette: a 100 x 100 box. contents: bottle units (x centred on 0, floor -13, brim -227), already clipped to the inside of the glass.
// fillY is 6 below the true level. g = { tell 0..1, holding, pos, rings, k }. Each ware moves its own way, and each has its own last half second.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, hypot, sign, clamp, lerp, ease, rng, spl, wedge, cut, key, halftone, sprite, put } from './ink.js';
import { kit } from '../ui/kit.js'; // only for kit.calm: no strobing, no shaking

const fl = (c, s, col) => { c.fillStyle = col; c.fill(s instanceof Path2D ? s : spl(s)) };
const ct = (c, s, col) => { c.fillStyle = col; c.fill(s instanceof Path2D ? s : cut(s)) };
const dot = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill() };
const line = (c, s, w, col = INK) => { c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = col; c.stroke(s instanceof Path2D ? s : spl(s, false)); c.lineCap = 'butt' };
const once = f => { let v; return () => v || (v = f()) };
const S = s => once(() => spl(s)), C = s => once(() => cut(s)); // paths that never change are built once
// half the inner width of the glass at height y
const half = y => y > -190 ? 64 : y > -216 ? 63 : y > -254 ? lerp(62, 36, (-216 - y) / 38) : y > -274 ? lerp(36, 18, (-254 - y) / 20) : 16;
// a clock of one's own, that can be slowed or stopped
const CK = {}; const clock = (n, t, rate = 1) => { const h = CK[n] || (CK[n] = { v: t, l: t }); h.v += clamp(t - h.l, 0, .1) * rate; h.l = t; return h.v };
const HT = new Map(); // halftone patches, one per name and scale
const patch = (n, k, w, h, ox, oy, d, col, f) => { const id = n + k; let s = HT.get(id); if (!s) { s = sprite(w, h, k, c => halftone(c, null, [ox, oy, ox + w, oy + h], d, .42, col, f), ox, oy); HT.set(id, s); if (HT.size > 24) HT.delete(HT.keys().next().value) } return s };
// lightning
function boltPts(x0, y0, x1, y1, j, r, d = 5) { let p = [[x0, y0], [x1, y1]]; for (let k = 0; k < d; k++) { const q = [p[0]]; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], o = (r() - .5) * j, L = hypot(b[0] - a[0], b[1] - a[1]) || 1; q.push([(a[0] + b[0]) / 2 - (b[1] - a[1]) / L * o, (a[1] + b[1]) / 2 + (b[0] - a[0]) / L * o], b) } p = q; j *= .52 } return p }
function blade(p, w0, w1, path = new Path2D()) { const L = [], R = [], n = p.length, W = typeof w0 === 'function' ? w0 : u => lerp(w0, w1, u); for (let i = 0; i < n; i++) { const a = p[max(0, i - 1)], b = p[min(n - 1, i + 1)], m = hypot(b[0] - a[0], b[1] - a[1]) || 1, h = W(i / (n - 1)) / 2, nx = -(b[1] - a[1]) / m, ny = (b[0] - a[0]) / m; L.push([p[i][0] + nx * h, p[i][1] + ny * h]); R.push([p[i][0] - nx * h, p[i][1] - ny * h]) } path.moveTo(...L[0]); for (const q of L) path.lineTo(...q); for (const q of R.reverse()) path.lineTo(...q); path.closePath(); return path }
// a scroll: a blade wound up on itself, like smoke in a woodcut
function curl(path, x, y, r, dir, a0, w, turns = 1.35, tail = 0) { const p = [], N = 18; if (tail) p.push([x + cos(a0) * r - dir * tail * -sin(a0) * -1, y + sin(a0) * r + tail]); for (let i = 0; i <= N; i++) { const u = i / N, a = a0 + dir * u * turns * TAU, q = r * (1 - u * .86); p.push([x + cos(a) * q, y + sin(a) * q]) } return blade(p, u => w * (u < .2 ? .35 + u * 3.2 : 1 - (u - .2) * .95), 0, path) }
// a body of liquid with authored lumps along its top. f(u) gives height above the level
const mass = (y, f, n = 8, bottom = 4) => { const p = [[-90, bottom, 1], [-90, y, 1]]; for (let i = 0; i <= n; i++) { const u = i / n, v = f(u, i); p.push([-78 + u * 156, y - v[0], v[1] || 0]) } p.push([90, y, 1], [90, bottom, 1]); return spl(p) };

// ================================================================== thunder: the approved storm
const ST = { bolts: [], next: 0, flash: 0 };
const BOLT = [[-4, 0], [-21, .3], [-5, .275], [-20, .56], [-5, .53], [-17, .8], [-7, .785], [-13, 1], [17, .68], [5, .695], [20, .43], [6, .455], [22, .185], [7, .205], [17, 0]];
function greatBolt(y, H, s, r, big = 1) { const p = new Path2D(), ox = (r() - .5) * 22 / big, sk = (r() - .5) * 24, Q = BOLT.map(([a, b]) => [ox + s * a * 1.2 * big + sk * b + (r() - .5) * 4, y + b * H + (r() - .5) * 5]); Q.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); p.closePath();
  for (const i of [1, 3, 10, 12]) { if (r() < .25) continue; const q = Q[i], o = sign(q[0] - ox) || 1; blade(boltPts(q[0] - o * 2, q[1] - 1, clamp(q[0] + o * (14 + r() * 24), -58, 58), min(-18, q[1] + 6 + r() * 16), 9, r, 3), 3, .5, p) } return p }
function stormTick(t, pos, top, big) {
  if (pos < .7) { ST.bolts = []; ST.next = 0; return } if (t < ST.next && t > ST.next - 1 && abs(ST.top - top) < 26) return; if (abs(ST.top - top) >= 26) ST.bolts = []; ST.top = top; const r = Math.random; ST.next = t + (kit.calm ? 1.2 : .07 + r() * .13); ST.flash = r() < .22 && !kit.calm ? 1 : ST.flash * .4;
  if (r() < .42 || !ST.bolts.length || big) { ST.bolts = []; const H = -top, n = pos > 2.5 ? 3 : 1, side = r() < .5 ? -1 : 1; for (let k = 0; k < n; k++) { const x0 = [-side * 12, side * 40, -side * 46][k] + (r() - .5) * 10, x1 = [side * 6, side * 50, -side * 40][k] + (r() - .5) * 16, y1 = top + H * [.98, .42, .32][k]; ST.bolts.push(k ? blade(boltPts(x0, top - 8, x1, y1, H * .22, r, 4), 3.4, 1) : greatBolt(top - 10, H, side, r, big ? 1.7 : 1)) } } }
function cloudTop(y, t, sl) { const p = [[-90, 0, 1], [-90, y + 6, 1]], K = 4; for (let i = 0; i < K; i++) { const x = -74 + i * 148 / K, w = 148 / K, b = sin(t * 1.3 + i * 1.7) * 3, h = 15 + 7 * sin(i * 2.3 + t * .6), dy = sl * (x / 70); p.push([x, y + 5 + dy, 1], [x + w * .12, y - h * .62 + b + dy, 0], [x + w * .5, y - h + b + dy, 0], [x + w * .92, y - h * .5 + b + dy, 0]) } p.push([80, y + 5, 1], [90, 0, 1]); return p }
function thunder(c, y, t, sl, g) {
  const k = g.tell || 0, on = kit.calm ? k > .3 : k > 0 && (k < .17 || (k > .33 && k < .52) || k > .68); stormTick(t, g.pos, y + 14, on);
  if (on) { // three flashes, each with the plate turned inside out
    c.fillStyle = PALE; c.fillRect(-80, -345, 160, 345); fl(c, cloudTop(y, t, sl), RED); c.save(); c.translate(3, 3); fl(c, cloudTop(y + 9, t + .5, sl), PALE); c.restore(); for (const b of ST.bolts) { c.save(); c.translate(-4, 3); fl(c, b, RED); c.restore(); fl(c, b, INK) } return }
  c.save(); c.translate(-3, -5); fl(c, cloudTop(y - 1, t + .25, sl), RED); c.restore(); fl(c, cloudTop(y, t, sl), INK);
  if (g.pos > .4) { c.save(); c.beginPath(); c.rect(-80, y + 7, 160, -y); c.clip(); c.globalAlpha = ST.flash > .5 ? 1 : .8; put(c, patch('storm', g.k, 140, 230, -70, -230, 7, RED, (x, Y) => clamp(1 - hypot(x / 62, (Y + 70) / 88)) * .8)); c.restore() }
  const w = new Path2D(); for (let i = 0; i < 9; i++) { const q = ((i * .37 + t * .05) % 1), yy = lerp(-14, y + 14, q), d = i % 2 ? 1 : -1, x = sin(t * .5 + i * 2) * 10, L = 26 + 18 * sin(i * 1.9); if (yy < y + 8) continue; wedge(w, -d * L + x, yy, x, yy + d * 9 + 5, d * L + x + 6, yy - 6, 2.6 * min(1, q * 5, (1 - q) * 5), .4) }
  for (let i = 0; i < 4; i++) { const x = -74 + i * 37 + sin(t + i) * 2, yy = y + 4 + sl * x / 70; wedge(w, x + 6, yy, x + 10, yy - 13, x + 24, yy - 12, 3, .4); wedge(w, x + 8, yy + 12, x + 16, yy - 1, x + 32, yy + 7, 2.6, .6) } fl(c, w, BONE);
  for (const b of ST.bolts) { c.save(); c.translate(-2.4, 1.6); c.strokeStyle = RED; c.lineWidth = 5; c.lineJoin = 'miter'; c.stroke(b); c.restore(); fl(c, b, PALE); if (ST.flash > .5) { c.lineWidth = 2; c.strokeStyle = PALE; c.stroke(b) } }
}

// ================================================================== a breath: a mouth at the bottom of the glass, breathing out
const LIPS = [S('-30,1! -20,-8 -10,-14 0,-9! 10,-14 20,-8 30,1! 16,-2 6,-4 0,-2 -6,-4 -16,-2'), S('-30,1! -16,3 -7,5 0,4 7,5 16,3 30,1! 20,13 8,18 0,18 -8,18 -20,13'), C('-14,-8 -9,-11 -4,-9 2.6 .5; -13,10 0,14 12,9 3 .5')];
function breath(c, y, t, sl, g) {
  const Y = y - 6, k = g.tell || 0, br = .5 + .5 * sin(t * 1.9), out = 1 - ease(clamp(k * 1.7)), n = 5;
  fl(c, mass(Y + 3, (u, i) => [i % 2 ? 9 + 3 * sin(t * 1.4 + i) - sl * (u - .5) * 2 : -3 - sl * (u - .5) * 2, i % 2 ? 0 : 1], 10), INK);
  // scrolls riding on the level
  const top = new Path2D(); for (let i = 0; i < 5; i++) { const x = -60 + i * 30 + sin(t * .8 + i) * 3; curl(top, x, Y + 9 - sl * x / 78, 7.4 + 1.4 * sin(t * 1.4 + i * 2), i % 2 ? 1 : -1, i % 2 ? PI : 0, 3.4, 1.2) } ct(c, top, out > .3 ? PALE : DUSK2);
  const y0 = -36, H = y0 - (Y + 17);
  if (H > 6 && out > .02) { // the plume: ribbons that wind round each other, each one ending in a scroll
    const n2 = H < 34 ? 2 : H < 90 ? 3 : 5, z = clamp(H / 110, .34, 1), b = new Path2D(), cu = new Path2D();
    for (let i = 0; i < n2; i++) { const s = i % 2 ? 1 : -1, h = H * [1, .8, .56, .36, .2][i], R = z * [15, 14, 12.5, 11, 9][i] * (.9 + .16 * br), ph = i * 2.2 - t * 1.1, p = [], X = s * [15, 24, 33, 35, 32][i] * z, N = 16;
      for (let j = 0; j <= N; j++) { const u = j / N; p.push([X * Math.pow(u, 1.3) + sin(u * 5.2 + ph) * 9 * z * u * (1 - u * .5), y0 + 4 - (h - R) * u]) }
      const e = p[N], cx = e[0] + s * R * .15; for (let j = 1; j <= 22; j++) { const u = j / 22, a = (s > 0 ? PI : 0) + s * u * 1.45 * TAU, r = R * (1 - u * .84); p.push([cx + s * R + cos(a) * r - s * R * .15 * (1 - u), e[1] + sin(a) * r]) }
      const W = z * [13, 12, 11, 9, 8][i] * out * (.86 + .2 * br); blade(p, u => W * (u < .1 ? .3 + u * 7 : u < .5 ? 1 : 1 - (u - .5) * 1.7), 0, b); const q = p[5], w = p[9], v = p[13]; wedge(cu, q[0], q[1], w[0] + s * 1.5, w[1], v[0], v[1], 2.6 * z * out, .5) }
    ct(c, b, PALE); ct(c, cu, INK) }
  c.save(); c.translate(0, -31 + br * 1.2); const s = 1 - .34 * (1 - out) + br * .06; c.scale(s * (1 - .1 * br), s * (1 + .12 * br)); if (k > .5) c.translate(sin(t * 60) * 1.6, 0);
  fl(c, '-31,1! -20,-10 0,-12 20,-10 31,1! 20,15 0,20 -20,15', RED); fl(c, `-19,1! -8,${-3 - 3.4 * br * out} 8,${-3 - 3.4 * br * out} 19,1! 8,${4 + 3.4 * br * out} -8,${4 + 3.4 * br * out}`, INK); ct(c, LIPS[2](), PALE); c.restore();
}

// ================================================================== frost: it does not rise, it snaps into place
const CRY = (() => { const r = rng(12), L = []; for (const [x, w, h, a] of [[-50, 26, .7, -.2], [48, 28, .8, .18], [-26, 30, .99, -.07], [22, 32, .93, .09], [-2, 24, .74, .02], [-60, 20, .42, -.42], [60, 20, .46, .4], [-14, 22, .44, -.18], [36, 20, .5, .3]]) L.push({ x, w, h, a, s: r() }); return L })();
const GLOVE = [S('-15,38! -17,14 -24,2 -35,-7 -34,-15 -25,-14 -15,-5! -18,-26 -17,-36 -10,-37 -7,-28 -4,-12! -4,-32 -2,-44 5,-44 7,-32 7,-12! 9,-20 14,-21 17,-15 17,-8! 20,-20 25,-26 30,-21 27,-4 22,16 20,38!'), C('-6,30 -8,14 -4,2 3.4 .5; 6,30 7,14 4,2 3.4 .5; -13,-30 -11,-20 -9,-8 2.4 .4; 1,-38 1,-26 2,-14 2.4 .4'), S('-19,30! 22,29! 24,42! -20,43!'), C('9,-18 13,-20 17,-16 2.6 .5; -14,36 2,34 20,36 3 .5')];
function frost(c, y, t, sl, g) {
  const Y = y - 6, k = g.tell || 0, D = -Y, j = k ? floor(t * (kit.calm ? 3 : 24)) : 0, R = rng(j + 3), sh = () => k ? (R() - .5) * 7 * k : 0, snap = floor(g.pos * 3);
  fl(c, mass(Y + 1, (u, i) => [i % 2 ? 9 + ((i * 7 + snap * 5) % 11) + k * 26 * ((i * 5) % 7) / 7 : -3, 1], 18), INK);
  const L = CRY.slice().sort((a, b) => b.h - a.h);
  for (const q of L) { const h = (D - 6) * (q.h + (((snap * 3 + q.s * 10) | 0) % 5) * .012) - 8, w = q.w * (.62 + .38 * clamp(D / 130)) * (g.pos < 1 ? .8 : 1); if (h < 10) continue;
    c.save(); c.translate(q.x + sh(), -6 + sh()); c.rotate(q.a + sh() * .012); const tip = min(w * .9, h * .4), a = -w / 2, b = w / 2, m = w * (.1 - q.s * .22), gap = k * 5;
    c.save(); c.translate(-gap, sh()); key(c, spl(`${a},0! ${a},${-h + tip}! ${m},${-h}! ${m},${-h * .02}!`), PALE, 1.7, INK); c.restore(); c.save(); c.translate(gap, sh()); key(c, spl(`${m},0! ${m},${-h}! ${b},${-h + tip * .72}! ${b},0!`), DUSK, 1.7, INK); c.restore();
    ct(c, `${a + 4},${-h * .74 + tip * .3} ${a + 4.4},${-h * .5} ${a + 4},${-h * .2} 2.8 .4; ${b - 4},${-h * .6} ${b - 5},${-h * .4} ${b - 4},${-h * .12} 4.6 .3; ${a},${-h + tip} ${(a + m) / 2},${-h + tip * 1.16} ${m},${-h + tip * .9} 2 .5`, INK); c.restore() }
  if (D > 92) { const s = clamp((D - 70) / 50, .5, 1); c.save(); c.translate(-2 + sh(), max(-92, Y + 62) + sh()); c.rotate(.2 + sh() * .03); c.scale(s, s); key(c, GLOVE[0](), RED, 3.6, INK); key(c, GLOVE[2](), INK, 0); ct(c, GLOVE[1](), INK); ct(c, GLOVE[3](), PALE); c.restore() }
  // a glint that hops from edge to edge
  for (let i = 0; i < 2; i++) { const n = floor(t * 1.6 + i * .5), u = (t * 1.6 + i * .5) % 1, q = CRY[(n * 4 + i * 3) % 9], z = sin(min(1, u * 1.8) * PI) * 13, x = q.x * .92, yy = -D * q.h * (.55 + ((n * 7) % 5) * .08) - 6; if (z > 1 && yy > Y) { fl(c, `${x},${yy - z}! ${x + 1.8},${yy - 1.8}! ${x + z * .7},${yy}! ${x + 1.8},${yy + 1.8}! ${x},${yy + z}! ${x - 1.8},${yy + 1.8}! ${x - z * .7},${yy}! ${x - 1.8},${yy - 1.8}!`, PALE); line(c, `${x},${yy - z - 1}! ${x + z * .7 + 1},${yy}! ${x},${yy + z + 1}! ${x - z * .7 - 1},${yy}! ${x},${yy - z - 1}!`, 1) } }
  if (k > .12) { const r = rng(7), p = new Path2D(); for (let i = 0; i < 5; i++) { const s = i % 2 ? 1 : -1; blade(boltPts(s * 66, Y + D * (.12 + i * .18), lerp(s * 66, -s * 58, clamp(k * 1.3 - i * .05)), Y + D * (.3 + r() * .5), 34, r, 4), 5, 1, p) } c.lineWidth = 3; c.strokeStyle = INK; c.stroke(p); ct(c, p, RED);
    for (let i = 0; i < 7; i++) { const x = -48 + i * 16, yy = Y - 14 - k * (16 + (i * 37) % 40), a = t * 9 + i; if (abs(x) < half(yy) - 4) fl(c, `${x + cos(a) * 7},${yy + sin(a) * 7}! ${x + cos(a + 2.2) * 5},${yy + sin(a + 2.2) * 5}! ${x + cos(a + 4) * 6},${yy + sin(a + 4) * 6}!`, INK) } }
}

// ================================================================== fog: banks sliding over something that would rather not be seen
const SHIP = [S('-34,6! -22,18 18,18 34,2! 20,6 -10,8'), C('-10,8 -12,-22 -8,-46 4 .4; 10,8 10,-14 12,-34 3.4 .4'), S('-8,-40! 6,-30 7,-14 -7,-8! -2,-24'), S('12,-30! 22,-22 23,-12 13,-6! 16,-18')];
const EYE = [S('-23,0! -10,-13 8,-13 23,2! 8,11 -10,11'), S('0,-11! 6,-1 0,10! -5,-1')];
function fog(c, y, t0, sl, g) {
  const k = g.tell || 0, t = clock('fog', t0, k ? 0 : 1), Y = y - 6, D = -Y;
  fl(c, mass(Y + 2, (u, i) => [6 + 6 * sin(i * 1.9 + t * .8) - sl * (u - .5) * 2, 0], 6), INK);
  if (D > 84) { const x = ((t * 7 + 40) % 210) - 105, yy = Y + D * .5 + sin(t * .9) * 2; c.save(); c.translate(x, yy); c.rotate(sin(t * .8) * .06); c.scale(1.55, 1.6); fl(c, SHIP[0](), PALE); ct(c, SHIP[1](), PALE); fl(c, SHIP[2](), PALE); fl(c, SHIP[3](), PALE); ct(c, '-24,10 0,14 26,8 2.4 .5; -4,-34 0,-24 -2,-14 2 .5', INK); dot(c, -24, 1, 3.4, RED); c.restore() }
  const n = 11; for (let i = 0; i < n; i++) { const yy = Y + 15 + i * 31.5; if (yy > 4) break; if (D > 84 && abs(yy - Y - D * .5 + 16) < 17) continue; const d = i % 2 ? 1 : -1, v = 5 + (i * 3) % 5, sp = 176; const col = i % 3 === 2 ? DUSK : PALE;
    for (let m = -1; m < 2; m++) { const L = 58 + (i * 13) % 22, x = ((i * 61 + t * v * d) % sp + sp) % sp - sp / 2 + m * sp, a = sin(t * .7 + i * 2) * 2.4; if (abs(x) > 70 + L) continue; // one bank: fat in the middle, combed at both ends
      fl(c, `${x - L},${yy + 2}! ${x - L * .7},${yy - 5} ${x - L * .4},${yy - 9 + a} ${x - L * .1},${yy - 8} ${x + L * .2},${yy - 12 - a} ${x + L * .55},${yy - 7} ${x + L},${yy - 3}! ${x + L * .7},${yy + 1}! ${x + L * .92},${yy + 5}! ${x + L * .5},${yy + 5}! ${x + L * .62},${yy + 11}! ${x + L * .1},${yy + 9 - a} ${x - L * .3},${yy + 11}! ${x - L * .42},${yy + 6}! ${x - L * .86},${yy + 9}! ${x - L * .66},${yy + 3}!`, col);
      ct(c, `${x - L * .5},${yy - 1} ${x - L * .1},${yy - 4} ${x + L * .3},${yy - 3} 2.8 .5; ${x - L * .1},${yy + 4} ${x + L * .2},${yy + 1} ${x + L * .56},${yy} 2.4 .5`, INK) } }
  if (k > 0) { // nothing moves. two eyes open
    const o = ease(clamp(k * 3)), yy = max(Y + 40, -128), s = D < 70 ? D / 90 : 1; for (const d of [-1, 1]) { c.save(); c.translate(d * 31, min(-24, yy)); c.scale(d * s, s * (.06 + o * 1.02)); key(c, EYE[0](), PALE, 7, INK); c.scale(1, 1); fl(c, EYE[1](), RED); c.restore() } }
}

// ================================================================== august: a red sky, a fat sun, and wasps
const SUNF = [C('-26,-9 -17,-17 -5,-10 5.4 .4; 5,-10 17,-17 26,-9 5.4 .6; -3,-12 -4,2 -8,10 3.6 .7; -8,10 -1,15 6,10 3.4 .5; -28,6 -22,18 -12,24 3 .5; 28,6 22,18 12,24 3 .5; -14,-22 0,-26 14,-22 3 .5'), S('-25,-4! -15,-8 -5,-3! -9,2 -20,2'), S('5,-3! 15,-8 25,-4! 20,2 9,2'), S('-11,18! -4,16 0,18 4,16 11,18! 4,24 -4,24'), C('-23,6 -15,8 -7,5 2.4 .5; 7,5 15,8 23,6 2.4 .5; -12,18.4 0,20.6 12,18.4 2 .5')];
const HEAD = once(() => { const p = new Path2D(); for (let i = 0; i < 13; i++) { const a = i / 13 * TAU, R = i % 2 ? 25 : 22, q = .24; p.moveTo(cos(a - q) * 11, sin(a - q) * 11); p.quadraticCurveTo(cos(a - q * 1.3) * 19, sin(a - q * 1.3) * 19, cos(a) * R, sin(a) * R); p.quadraticCurveTo(cos(a + q * 1.3) * 19, sin(a + q * 1.3) * 19, cos(a + q) * 11, sin(a + q) * 11) } return p });
const WASP = [S('-24,9! -18,-1 -10,-5 -4,-2 0,-1! 4,-6 10,-7 14,-3 18,-6 23,-3 23,2 18,4 14,2 9,5 3,3 0,1! -4,5 -11,9'), C('-16,-3 -14,3 -15,8 3 .5; -10.6,-5 -8.6,1 -9.6,7 3 .5; -5.6,-3 -4,1 -5,5 2 .5'), S('3,-5! -4,-20 -16,-27 -20,-22 -10,-10'), S('6,-6! 4,-22 -6,-32 -11,-28 -4,-13')], LEGS = C('5,4 2,10 6,17 1.8 .3; 9,5 8,11 12,17 1.8 .3; 2,3 -4,9 -2,16 1.8 .3; 21,-4 26,-9 31,-8 1.6 .3; 20,-5 24,-12 29,-13 1.6 .3');
let OFF = null;
function augustScene(c, y, t, sl, g) {
  const Y = y - 6, D = -Y, k = g.tell || 0; fl(c, mass(Y + 1, (u, i) => [3.4 * sin(i * 2.1 + t * 1.7) - sl * (u - .5) * 2, 0], 9), RED);
  const r = clamp(D * .2, 9, 33), sy = Y + r + 20 + sin(t * .5) * 2, ray = new Path2D(), N = 16; for (let i = 0; i < N; i++) { const a = i / N * TAU + t * .12 * (1 + k * 6), L = r + (i % 2 ? 24 : 15) + sin(t * 2.2 + i * 2) * 3; if (sy + sin(a) * L < Y + 5) continue; wedge(ray, cos(a) * (r + 5), sy + sin(a) * (r + 5), cos(a) * (r + 12), sy + sin(a) * (r + 12), cos(a) * L, sy + sin(a) * L, 6.4, .35) }
  c.save(); c.beginPath(); c.rect(-80, Y + 1, 160, D); c.clip(); ct(c, ray, INK); dot(c, 0, sy, r + 3.4, INK); dot(c, 0, sy, r, GOLD[4]); c.save(); c.beginPath(); c.arc(0, sy, r, 0, TAU); c.clip(); dot(c, r * .3, sy + r * .3, r, GOLD[3]); dot(c, -r * .12, sy - r * .1, r * .86, GOLD[4]); c.restore();
  if (r > 16) { c.save(); c.translate(0, sy); c.scale(r / 33, r / 33); ct(c, SUNF[0](), INK); fl(c, SUNF[1](), INK); fl(c, SUNF[2](), INK); fl(c, SUNF[3](), RED); ct(c, SUNF[4](), INK); c.restore() }
  put(c, patch('heat', g.k, 140, 96, -70, -96, 6, INK, (x, Yy) => clamp((Yy + 96) / 92) * .7)); c.restore();
  fl(c, `-80,4! -80,-20 -40,-32 -8,-22 30,-34 80,-22! 80,4!`, INK); const w = new Path2D(); for (let i = 0; i < 9; i++) { const x = -62 + i * 15.5, b = sin(t * 1.1 + i * .7) * 5; wedge(w, x, -6, x + b * .3, -22, x + b, -38 - (i % 3) * 5, 3, .5) } ct(c, w, INK);
  if (D > 74) for (const [x, h, s, a] of [[-38, 74, 1, .16], [40, 96, 1.1, -.14], [6, 56, .8, .04]]) { const H = min(h, D - 40), b = sin(t * 1.1 + x) * .05 + sl * .006, X = x + sin(a + b) * H * .4, yy = -10 - H; if (H < 24) continue; line(c, [[x, -8, 0], [x + (X - x) * .2, -10 - H * .55, 0], [X, yy, 0]], 5); fl(c, `${x},${-10 - H * .4}! ${x + 14 * s},${-20 - H * .5} ${x + 25 * s},${-14 - H * .5}! ${x + 14 * s},${-8 - H * .4}`, INK); c.save(); c.translate(X, yy); c.rotate(b * 3); c.scale(s, s); key(c, HEAD(), INK, 0); dot(c, 0, 0, 13, INK); dot(c, 0, 0, 10, BONE); dot(c, 1, 1, 8.4, INK); ct(c, '-6,-3 0,-6 6,-3 2 .5; -6,2 0,-1 6,2 2 .5; -4,6 0,4 4,6 1.8 .5', BONE); c.restore() }
}
function wasps(c, Y, t, k) { const D = -Y, n = D < 60 ? 1 : D < 165 ? 2 : 3; for (let i = 0; i < n; i++) { const z = t * (1.1 + i * .23) + i * 2.1, q = (1 - k) * min(1, D / 120), r = clamp(D * .2, 9, 33), wide = D > 110, x = (wide ? sin(z) * 47 : sin(z * 1.3) * 46 + sin(z * 3.7) * 7) * (k ? 1 - k * .7 : 1), yy = (wide ? Y + r + 24 - cos(z) * (r + 22 - i * 5) * (1 - k * .5) + (i ? 0 : 30) : Y + D * (.36 + .13 * i) + cos(z * 1.7) * 30 * q) + sin(z * 5) * 5, dx = cos(wide ? z : z * 1.3); c.save(); c.translate(x, yy); c.scale(dx > 0 ? .84 : -.84, .84); c.rotate(sin(z * 1.7) * .3); const f = floor(t * 24 + i) % 2; c.save(); c.scale(1, f ? 1 : .6); key(c, WASP[2](), PALE, 1.5, INK); key(c, WASP[3](), PALE, 1.5, INK); c.restore(); c.save(); c.lineWidth = 3.6; c.strokeStyle = PALE; c.stroke(LEGS()); ct(c, LEGS(), INK); c.restore(); key(c, WASP[0](), INK, 2.4, PALE); ct(c, WASP[1](), PALE); dot(c, 19.6, -1.4, 1.8, RED); c.restore() } }
function august(c, y, t, sl, g) {
  const k = g.tell || 0; if (!k) { augustScene(c, y, t, sl, g); wasps(c, y - 6, t, 0); return }
  const q = max(1, g.k || 1); if (!OFF || OFF.k !== q) { OFF = document.createElement('canvas'); OFF.width = 160 * q; OFF.height = 350 * q; OFF.k = q } const x = OFF.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, OFF.width, OFF.height); x.setTransform(q, 0, 0, q, 80 * q, 348 * q); augustScene(x, y, t, sl, g); wasps(x, y - 6, t, k);
  const h = 5; for (let i = 0; i < 70; i++) { const yy = -348 + i * h, a = sin(yy * .11 + t * 26) * (kit.calm ? 3 : 4 + 17 * k) + sin(yy * .05 - t * (kit.calm ? 3 : 17)) * 7 * k; if (yy + h < y - 40) continue; c.drawImage(OFF, 0, i * h * q, 160 * q, h * q, -80 + a, yy, 160, h + .6) } // the air itself comes loose
}

// ================================================================== a first kiss: two people getting closer
const FACE = [S('-78,-84! -44,-76 -24,-62 -17,-44 -17,-33! -5,-17 -4,-13! -14,-9! -3,-5 -2,-1! -9,1! -3,4 -5,10! -13,14 -12,26 -24,36! -36,42 -37,66 -28,130! -78,130!'), C('-24,-36 -33,-30 -44,-34 4.4 .5; -20,-46 -32,-50 -44,-44 3.6 .5; -10,-12 -17,-13 -17,-19 3 .5; -36,36 -48,22 -50,2 4 .5; -44,60 -54,40 -58,10 5 .5; -40,120 -50,90 -46,58 5 .5'), S('-14,-9! -3,-5 -2,-1! -9,1! -3,4 -5,10! -13,12 -20,1!')];
const HAIR = [S('-80,-92! -46,-92 -20,-78 -14,-56! -26,-62 -38,-58 -46,-40! -42,-22 -52,-10! -50,20 -62,40! -80,60!'), C('-66,-80 -40,-80 -24,-68 4 .5; -70,-62 -52,-66 -40,-56 4 .5; -72,-40 -58,-44 -52,-30 4 .5; -74,-14 -62,-16 -56,0 4 .5; -76,8 -66,8 -62,24 3.4 .5')];
const HEART = [S('0,17! -9,8 -19,-1 -18,-12 -9,-17 0,-9! 9,-17 18,-12 19,-1 9,8'), C('-13,-4 -13,-11 -6,-12 4 .5')];
function kiss(c, y, t, sl, g) {
  const Y = y - 6, D = -Y, k = g.tell || 0, bt = (t * 1.15) % 1, beat = exp(-(((bt - .08) / .07) ** 2)) + .7 * exp(-(((bt - .3) / .08) ** 2));
  fl(c, mass(Y + 3, (u, i) => [i % 2 ? 10 + 2 * sin(t * 1.3 + i) : -2, i % 2 ? 0 : 1], 8), INK); const cu = new Path2D(); for (let i = 0; i < 4; i++) curl(cu, -56 + i * 37 + sin(t * .9 + i) * 2, Y + 8, 7.5, i < 2 ? 1 : -1, i < 2 ? PI : 0, 3, 1.15); ct(c, cu, BONE);
  const near = lerp(11, .4, ease(clamp((g.pos - 1.2) / 4))) + sin(t * 1.6) * 1.2 * (g.pos < 5 ? 1 : .2), ly = -118;
  c.save(); c.beginPath(); c.moveTo(-80, 4); for (let i = 0; i < 5; i++) { const x = -80 + i * 32; c.quadraticCurveTo(x + (i ? 0 : 0), Y + 15, x + 16, Y + 15 + 9 * (i % 2)); c.quadraticCurveTo(x + 32, Y + 14, x + 32, Y + 22) } c.lineTo(80, 4); c.closePath(); c.clip(); put(c, patch('blush', g.k, 60, 170, -30, -200, 6, RED, (x, Yy) => clamp(1 - hypot(x / 27, (Yy + 118) / 74)) * .75));
  c.save(); c.translate(-near, ly); c.rotate(.03 * sin(t * .8)); key(c, FACE[0](), PALE, 3, INK); fl(c, FACE[2](), RED); ct(c, FACE[1](), INK); fl(c, HAIR[0](), INK); ct(c, HAIR[1](), BONE); c.restore();
  c.save(); c.translate(near, ly - 3); c.scale(-1, 1); c.rotate(.03 * sin(t * .7 + 1)); key(c, FACE[0](), RED, 3, INK); fl(c, FACE[2](), PALE); ct(c, FACE[1](), INK); c.restore();
  ct(c, '66,-196 50,-188 40,-170 5 .5; 68,-182 56,-172 50,-152 4 .5; 70,-160 62,-150 58,-130 4 .5', INK); c.restore();
  if (D > 176) for (let i = 0; i < 3; i++) { const u = (t * .22 + i / 3) % 1, yy = lerp(-168, Y + 26, u), s = .5 * sin(u * PI) * clamp((D - 176) / 30); if (s < .06) continue; c.save(); c.translate(sin(u * 7 + i * 2) * min(20, half(yy) - 10) - 4, yy); c.rotate(sin(u * 9 + i) * .3); c.scale(s, s); fl(c, HEART[0](), i % 2 ? PALE : RED); c.restore() } // small ones get away
  const big = k ? 1 + k * 3.4 + 1.5 * (exp(-(((k - .2) / .07) ** 2)) + exp(-(((k - .36) / .07) ** 2)) + exp(-(((k - .7) / .07) ** 2)) + exp(-(((k - .88) / .08) ** 2))) : 1; // lub dub. lub dub
  if (D > 26) { const s = (min(1, D / 58) * .86) * (1 + beat * .26) * big; c.save(); c.translate(0, k ? lerp(-38, max(-120, Y * .5), ease(k)) : max(-38, Y * .52)); c.scale(s, s); key(c, HEART[0](), RED, 3.4 / min(2.4, s), PALE); ct(c, HEART[1](), PALE); if (k) ct(c, '2,-8 -2,2 1,12 1.6 .5; 8,-10 10,-2 6,6 1.4 .5', INK); c.restore() }
}

// ================================================================== a king's shadow: it wears the level as a crown
function shadow(c, y, t, sl, g) {
  const Y = y - 6, D = -Y, k = g.tell || 0, w = min(66, half(Y - 12) + 3), lean = sin(t * .55) * 5 + sl * .8, up = 25 + k * k * 120, p = [[-90, 4, 1], [-90, Y + 9, 1], [-w - 4, Y + 7, 1]], tips = [];
  for (let i = 0; i < 5; i++) { const u = i / 4, x = lerp(-w + 4, w - 4, u), h = up * (i === 2 ? 1.14 : i % 2 ? .82 : .96) + sin(t * 1.3 + i * 1.8) * 2 + (k ? sin(t * 21 + i * 2) * 5 * k : 0), sq = lerp(1, clamp(half(Y - h) / w, .16, 1), k ? 1 : .6), X = x * sq + lean * (h / 30) * (k ? .5 : 1); if (i) p.push([lerp(-w + 4, w - 4, u - .125) + lean * .2, Y - 1, 1]); p.push([X, Y - h, 1]); tips.push([X, Y - h]) }
  p.push([w + 4, Y + 7, 1], [90, Y + 9, 1], [90, 4, 1]); fl(c, spl(p, true, undefined, .3), INK); tips.forEach(([X, yy], i) => dot(c, X, yy - 1, k > .2 ? 3 : 4.6, i === 2 ? RED : INK));
  ct(c, `${-w + 2},${Y + 7} 0,${Y + 14 + lean * .2} ${w - 2},${Y + 7} 3.4 .5`, BONE); if (D > 30) for (const x of [-.62, 0, .62]) fl(c, `${x * w},${Y - 2}! ${x * w + 5},${Y + 4}! ${x * w},${Y + 10}! ${x * w - 5},${Y + 4}!`, RED);
  const e = Y + 33, look = sin(t * .6) * 7, bl = sin(t * .83) > .97 ? .1 : 1, wide = 1 + k * 1.3; // the eyes ride just under the crown
  if (D > 26) { for (const d of [-1, 1]) { c.save(); c.translate(d * 22 + lean * .5, e); c.scale(d * (1 + k * .3), wide * bl); fl(c, '-14,3! -4,-6 10,-7! 15,-9! 11,3 0,7', k > .3 ? RED : PALE); c.restore(); if (bl > .5) fl(c, `${d * 22 + lean * .5 + look - 3},${e - 5 * wide}! ${d * 22 + lean * .5 + look + 3},${e - 5 * wide}! ${d * 22 + lean * .5 + look + 1},${e + 5 * wide}!`, INK) } }
  if (D > 62) { const x = lean * .4; let s = `${x - 3},${e + 4} ${x - 5},${e + 20} ${x + 5},${e + 27} 3.4 .6; ${x - 24},${e + 31} ${x - 8},${e + 26} ${x},${e + 33} 4.6 .5; ${x + 24},${e + 31} ${x + 8},${e + 26} ${x},${e + 33} 4.6 .5`; for (let i = 0; i < 7; i++) { const bx = -33 + i * 11, l = 30 + (3 - abs(i - 3)) * 13; s += `;${x + bx * .8},${e + 36 + (3 - abs(i - 3)) * 3} ${x + bx + sin(t * .9 + i) * 3},${e + 36 + l * .6} ${x + bx * .55 + sin(t * .7) * 5},${e + 38 + l} 3.6 .4` } ct(c, s, BONE) }
  if (D > 128) { fl(c, `${-52},${4}! ${-34 + lean * .2},${e + 78} ${-12},${e + 86}! 0,${e + 96} 12,${e + 86}! ${34 + lean * .2},${e + 78} 52,4!`, RED); fl(c, `-34,4! -20,${e + 104} 0,${e + 100} 20,${e + 104} 34,4!`, INK); // the lining of the robe, and ten patient fingers
    const f = new Path2D(); for (const d of [-1, 1]) for (let i = 0; i < 4; i++) { const x = d * (5 + i * 7), b = max(0, sin(t * 2.4 - i * .7 + (d > 0 ? 1 : 0))) * 5; wedge(f, x + d * 6, -34 - i * 2, x + d * 3, -22 - b, x - d, -14 - b * .5, 5, .3) } if (D > 150) ct(c, f, PALE) }
}

// ================================================================== a birthday: a tier for every ring, and candles that keep the tune
const TUNE = [[0, 2], [.75, 2], [1, 3], [2, 2], [3, 4], [4, 1], [6, 2], [6.75, 2], [7, 3], [8, 2], [9, 4], [10, 0]], BAR = 12;
function birthday(c, y, t, sl, g) {
  const Y = y - 6, k = g.tell || 0, n = 5, step = 33.5, cols = [RED, INK, PALE];
  c.save(); c.beginPath(); c.rect(-80, Y, 160, -Y + 4); c.clip();
  const N = Math.ceil(-Y / step) + 1; for (let i = 0; i < N; i++) { const b = -i * step + 7, a = b - step, col = cols[i % 3], ink = col === INK ? BONE : INK; c.fillStyle = k > .9 ? INK : col; c.fillRect(-80, a, 160, step + 1);
    if (i % 3 === 0) { let s = ''; for (let j = 0; j < 7; j++) s += `;${-68 + j * 21},${a + 27} ${-58 + j * 21},${a + 13} ${-46 + j * 21},${a + 27} 4 .5`; ct(c, s.slice(1), INK); for (let j = 0; j < 6; j++) dot(c, -47.5 + j * 21, a + 28, 2.6, PALE) }
    else if (i % 3 === 1) for (let j = 0; j < 6; j++) { const x = -58 + j * 23.4, yy = a + 20; fl(c, `${x},${yy - 7}! ${x + 2},${yy - 2}! ${x + 7},${yy}! ${x + 2},${yy + 2}! ${x},${yy + 7}! ${x - 2},${yy + 2}! ${x - 7},${yy}! ${x - 2},${yy - 2}!`, j % 2 ? RED : BONE) }
    else { const p = new Path2D(); for (let j = 0; j < 9; j++) wedge(p, -70 + j * 17, a + 31, -66 + j * 17, a + 20, -58 + j * 17, a + 12, 5, .5); ct(c, p, RED) }
    // icing slumps over the tier beneath
    if (i < N - 1 || 1) { const q = [[-90, a - 6, 1]]; for (let j = 0; j <= 7; j++) { const x = -78 + j * 22, l = 4 + ((j * 5 + i * 3) % 7) * 1.5; q.push([x, a + 3, 0], [x + 6, a + 3 + l, 0], [x + 13, a + 3, 0]) } q.push([90, a - 6, 1]); if (i) key(c, spl(q), col === PALE ? INK : PALE, 1.6, INK) } }
  c.restore();
  const q = [[-90, Y - 1, 1]]; for (let j = 0; j <= 7; j++) { const x = -80 + j * 22, l = 9 + ((j * 5) % 7) * 2.4 + sin(t * .9 + j) * 1.4; q.push([x, Y + 6, 0], [x + 6, Y + 6 + l, 0], [x + 13, Y + 6, 0]) } q.push([90, Y - 1, 1]); q.push([40, Y - 4 + sl * .3, 0], [0, Y - 2, 0], [-40, Y - 4 - sl * .3, 0]); key(c, spl(q), PALE, 2.6, INK);
  // which note are we on
  const bt = (t * 2.6) % BAR; let now = -1, at = 0; for (const [a, i] of TUNE) if (bt >= a) { now = i; at = bt - a }
  const wd = max(8, half(Y - 27) - 5); for (let i = 0; i < n; i++) { const u = i / (n - 1) * 2 - 1, x = u * wd * (wd < 26 ? .9 : .86), out = k > 0 && k > .06 + i * .19, h = i === now && !out ? max(0, sin(min(1, at * 2.2) * PI)) * 10 : 0, H = wd < 26 ? 16 : 23, yy = Y - 2 - h, w = wd < 26 ? 2.6 : 4.2;
    key(c, spl(`${x - w},${yy}! ${x - w},${yy - H}! ${x + w},${yy - H}! ${x + w},${yy}!`), i % 2 ? PALE : RED, 2, INK); ct(c, `${x - w},${yy - H * .3} ${x},${yy - H * .42} ${x + w},${yy - H * .56} 2.4 .5; ${x - w},${yy - H * .64} ${x},${yy - H * .76} ${x + w},${yy - H * .9} 2.4 .5`, INK);
    const fy = yy - H - 1, z = sin(t * 9 + i * 2) * 1.6; if (!out) { const s = 1 + h * .04 + (wd < 26 ? -.35 : 0); key(c, spl([[x, fy + 1, 0], [x - 5.4 * s, fy - 5 * s, 0], [x + z, fy - 18 * s, 1], [x + 5.4 * s, fy - 5 * s, 0]]), GOLD[3], 2, INK); fl(c, [[x, fy, 0], [x - 2.4 * s, fy - 4 * s, 0], [x + z * .4, fy - 10 * s, 1], [x + 2.4 * s, fy - 4 * s, 0]], PALE) }
    else { const s = clamp((k - .06 - i * .19) * 5), p = new Path2D(); curl(p, x + 4, fy - 10 - s * 22, 5 + s * 7, 1, PI * .6, 5.4, 1.2); wedge(p, x, fy, x - 7, fy - 8 - s * 8, x + 2, fy - 8 - s * 18, 4, .4); ct(c, p, INK) } }
}

// ================================================================== the colour blue. There is no blue ink. Engravers wrote it as level lines
const SWAL = [S('46,2! 34,-6 20,-7 8,-6! -4,-22 -26,-38 -52,-44! -34,-28 -22,-10 -14,0! -34,6 -58,16! -36,14 -22,12! -34,22 -48,36! -24,24 -4,14! 10,12 28,10 36,4!'), S('8,-6! 14,-24 6,-44 -10,-60! 24,-44 32,-22 26,-6!'), S('38,3! 34,-3 24,-2 20,4 26,9 34,7')];
function swallow(c, x, y, s, a, f, flip, hollow) { c.save(); c.translate(x, y); c.scale(flip ? -s : s, s); c.rotate(a); c.save(); c.translate(10, -6); c.scale(1, f); c.translate(-10, 6); key(c, SWAL[1](), hollow ? PALE : INK, 3.4, hollow ? INK : PALE); c.restore(); key(c, SWAL[0](), hollow ? PALE : INK, 3.4, hollow ? INK : PALE); if (!hollow) { fl(c, SWAL[2](), RED); ct(c, '-2,-12 -16,-26 -34,-36 3 .5; -18,4 -30,8 -44,12 2.4 .5', PALE) } dot(c, 36, -2, 1.8, hollow ? INK : PALE); c.restore() }
function blue(c, y, t, sl, g) {
  const Y = y - 6, D = -Y, k = g.tell || 0, gone = Y + D * ease(clamp(k * 1.12)), p = new Path2D(), d = 6.6, n = Math.ceil(D / d) + 2;
  for (let i = 0; i < n; i++) { const yy = Y + 2 + i * d; if (yy < gone - 10) continue; const u = (yy - Y) / 200, th = clamp((yy - gone + 10) / 26), L = [], R = []; for (let j = 0; j <= 13; j++) { const x = -72 + j * 11.1, wv = sin(x * .045 + t * .9 + yy * .028) * 3.6 + sin(x * .02 - t * .6 + yy * .05) * 3 + (i < 2 ? sl * x / 90 : 0), sh = .5 + .5 * sin(x * .036 - yy * .034 + t * .55 + 1.4 * sin(yy * .02 + t * .2)); const h = (i ? .55 + 2.35 * sh * (1.05 - u * .3) : 2.6) * th; L.push([x, yy + wv - h]); R.push([x, yy + wv + h]) }
    p.moveTo(...L[0]); for (const q of L) p.lineTo(...q); for (const q of R.reverse()) p.lineTo(...q); p.closePath() } fl(c, p, INK);
  if (D > 30) { const z = min(1, D / 110), m = D > 120 ? 2 : 1; for (let i = 0; i < m; i++) { const a = t * (.5 + i * .13) + i * 2.4, dx = cos(a), x = sin(a) * 27, yy = Y + D * (i ? .72 : .36) + sin(a * 1.7) * 9 * z, fp = sin(t * (i ? 6 : 5) + i) * (sin(t * .7 + i) > .1 ? 1 : .15); swallow(c, x, yy, (i ? .62 : .95) * z * (.35 + .65 * min(1, abs(dx) * 2.4)), -.1 + sin(a * 1.7) * .14, .55 + .5 * fp, dx < 0, gone > yy - 6) } }
  if (k > 0) for (let i = 0; i < 6; i++) { const x = -54 + i * 21.5, l = 16 + (i * 29) % 34, yy = min(-14, gone + l * k); fl(c, [[x, gone - 26, 1], [x + 2.6, yy - 4, 0], [x + 4, yy + 2, 0], [x, yy + 6, 0], [x - 4, yy + 2, 0], [x - 2.6, yy - 4, 0]], INK) } // it runs out of the picture
}

// ================================================================== the sea: she is held, and she knows it
const CLAW = [S('-86,8! -62,-2 -40,-22 -14,-40 14,-42 34,-28 38,-8! 30,-18! 28,-4! 20,-18! 16,-2! 8,-16! 2,-4! -4,-10 -8,4 0,18 18,26 46,24 86,10! 86,330! -86,330!'), C('-74,16 -44,-6 -8,-32 6 .5; -70,30 -40,10 -20,-14 6 .5; -62,44 -36,30 -18,8 5 .5; -40,48 -20,42 -8,26 5 .5; 2,34 26,36 60,24 4.4 .5; -10,46 20,48 66,38 4.4 .5; -6,-34 10,-34 26,-24 3 .5'), S('-86,14! -62,2 -40,-18 -14,-35 12,-38 32,-26 36,-14! 26,-26 6,-32 -12,-28 -38,-10 -60,10 -86,24!')];
const BOAT = [S('-22,-2! -12,7 12,7 24,-4! 12,-1 -10,0'), S('1,-3! 1,-30! 18,-12 16,-6!'), S('-2,-6! -2,-26! -13,-7!')];
const BONES = [S('-46,0! -20,-7 10,-6 26,-10 40,-4 44,2 36,8 22,6 6,3 -20,3!'), C('-30,-14 -28,0 -34,12 4 .5; -18,-18 -16,0 -22,16 4 .5; -6,-20 -4,0 -10,17 4 .5; 6,-20 8,0 3,16 4 .5; -46,0 -58,-8 -62,-18 5 .3; -46,2 -56,8 -64,18 5 .3')];
function sea(c, y, t, sl, g) {
  const Y0 = y - 6, D = -Y0, k = g.tell || 0, pull = ease(clamp(k * 1.5)) * D * .62, Y = Y0 + pull, sw = sin(t * .95) * 4;
  if (k > 0) { // the water has gone out. this is what it was standing on
    c.fillStyle = PALE; c.fillRect(-80, Y0 - 4, 160, D + 6); ct(c, `-66,${Y0} -40,${Y0 + 10} 0,${Y0 + 4} 4 .5; 6,${Y0 + 8} 34,${Y0 + 3} 66,${Y0 + 9} 3.4 .5; -60,${Y0 + 18} -56,${Y0 + 30} -58,${Y0 + 46} 4 .3; 52,${Y0 + 16} 54,${Y0 + 34} 50,${Y0 + 58} 4 .3; 14,${Y0 + 14} 12,${Y0 + 24} 14,${Y0 + 34} 3 .3`, INK);
    if (D > 60) { c.save(); c.translate(4, max(Y0 + D * .34, -150)); c.rotate(-.5); c.scale(.95, .95); fl(c, BONES[0](), INK); ct(c, BONES[1](), INK); dot(c, 34, -1, 2.6, PALE); c.restore(); ct(c, `-34,${Y + 14} -40,${Y - D * .2} -34,${Y - D * .34} 7 .4; -52,${Y - D * .2} -38,${Y - D * .24} -20,${Y - D * .2} 4.4 .5`, INK) } }
  const s = clamp(D / 70, .34, 1), yy = Y + 26 * s - (k ? 0 : 3); fl(c, `-90,${yy - 4}! -40,${yy + sw} 20,${yy - sw + sl} 90,${yy - 2}! 90,6! -90,6!`, INK);
  const by = Y + 12 * s + sin(t * 1.3 + 1) * 3; c.save(); c.translate(0, by - 3); c.translate(46 - k * 30, 2 + sw * .7); c.rotate(.12 * sin(t * 1.1) + k * .5); c.scale(.82 * s + .1, .82 * s + .1); if (g.pos > .8) { key(c, BOAT[0](), RED, 2.6, INK); fl(c, BOAT[1](), PALE); line(c, BOAT[1](), 2); fl(c, BOAT[2](), RED); line(c, BOAT[2](), 2) } c.restore();
  const rise = k > .55 ? ease(clamp((k - .55) / .42)) : 0, z = (.82 * s + .06) * (1 + rise * 1.25), cx = lerp(sin(t * .7) * 9 - 6, 8, rise), cy = Y + 12 * s + sw * .6 - rise * (pull + D * .1 + 40); c.save(); c.translate(cx, cy + 6); c.rotate(sin(t * .95 + .6) * .05 + sl * .004 - rise * .08); c.scale(z * 1.06, z); key(c, CLAW[0](), INK, 3, PALE); fl(c, CLAW[2](), PALE); ct(c, CLAW[1](), BONE); c.restore(); 
  if (D > 40 && rise < .5) { const p = new Path2D(); for (let i = 0; i < 12; i++) { const Yy = max(cy + 60 * z, yy) + 6 + i * 13.5; if (Yy > -8) break; const f = sin(t * .6 + i * 1.3) * 16, m = sin(t * .95 - i * .5) * 5; wedge(p, -64 + (i * 23) % 26 + f * .4, Yy + m, -20 + f, Yy - 9 - m, 20 + (i * 31) % 40, Yy + 2 - m, 2.4 + (i % 3), .5); if (i % 2) wedge(p, 20 + f * .5, Yy + 7, 40, Yy + 1 + m, 66, Yy + 6, 2.6, .4) } ct(c, p, BONE) }
  if (D > 150 && !k) { const o = clamp((sin(t * .5) + .5) * 2) * .9, X = -14 + sin(t * .3) * 10, Ey = -62; if (o > .05) { c.save(); c.translate(X, Ey); c.scale(1.15, o * 1.15); key(c, EYE[0](), PALE, 6, INK); dot(c, sin(t * .7) * 6, -1, 8, RED); fl(c, EYE[1](), INK); c.restore() } } // something large down there, awake
  const f = new Path2D(); for (let i = 0; i < 6; i++) { const u = (t * .7 + i * .29) % 1, x = cx + 26 * z + i * 5 - 8, q = cy - 22 * z - sin(u * PI) * 14 + u * 10, r = 2.6 * (1 - u) + .6; f.moveTo(x + u * 16 + r, q); f.arc(x + u * 16, q, r, 0, TAU) } fl(c, f, INK);
}

// ================================================================== icons
const flower = once(() => { const p = new Path2D(); for (let i = 0; i < 14; i++) { const a = i / 14 * TAU, x = 50, y = 34, q = .2, X = x + cos(a) * (i % 2 ? 37 : 32), Y = y + sin(a) * (i % 2 ? 34 : 30); p.moveTo(x + cos(a - q) * 17, y + sin(a - q) * 17); p.quadraticCurveTo(x + cos(a - q * 1.2) * 30, y + sin(a - q * 1.2) * 29, X, Y); p.quadraticCurveTo(x + cos(a + q * 1.2) * 30, y + sin(a + q * 1.2) * 29, x + cos(a + q) * 17, y + sin(a + q) * 17) } return p });
const ICON = {
  breath(c) { // somebody, leaning in
    const p = new Path2D(); curl(p, 77, 38, 19, -1, PI * .62, 12, 1.3, 0); curl(p, 82, 74, 12, 1, PI * 1.05, 8, 1.2, 0); wedge(p, 44, 66, 54, 66, 72, 56, 13, .7); wedge(p, 46, 71, 58, 80, 76, 86, 9, .6);
    c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = INK; c.stroke(p); fl(c, p, PALE);
    fl(c, '1,3! 18,2 27,12 28,28! 45,46 47,53! 36,58! 42,62 43,66! 36,69! 43,74 41,81! 33,86 33,93 24,98! 1,98!', INK); fl(c, '36,58! 42,62 43,66! 36,69! 43,74 41,81! 31,78 24,70 28,61', RED); ct(c, '10,27 18,21 26,27 5 .5; 9,34 17,38 25,33 4 .5; 34,51 28,50 28,43 4 .5; 4,50 12,66 8,92 5 .5; 13,60 20,76 19,94 4 .5; 24,68 30,69 36,69 2.6 .5', BONE) },
  frost(c) { // a splinter bouquet
    const q = (a, L, w) => { c.save(); c.translate(50, 88); c.rotate(a); key(c, spl(`${-w},0! ${-w * 1.05},${-L + w * 1.5}! ${-w * .2},${-L}! ${-w * .2},0!`), PALE, 3, INK); key(c, spl(`${-w * .2},0! ${-w * .2},${-L}! ${w},${-L + w * 1.2}! ${w},0!`), DUSK2, 3, INK); fl(c, `${w * .3},0! ${w * .3},${-L + w * 1.6}! ${w},${-L + w * 1.2}! ${w},0!`, INK); c.restore() };
    q(-.92, 50, 8); q(.95, 48, 8); q(-.5, 68, 10); q(.52, 66, 10); q(.02, 86, 13); key(c, spl('18,82! 34,74 50,78 66,73 84,82! 78,97! 24,97!'), INK, 0); fl(c, '30,84! 50,80 70,84! 66,92! 34,92!', RED) },
  fog(c) { key(c, spl('30,14! 70,14! 72,24! 66,26! 68,34 82,46 86,60 84,90 78,96! 22,96! 16,90 14,60 18,46 32,34 34,26! 28,24!'), INK); fl(c, '38,28! 62,28! 62,38 76,50 79,62 77,86 73,89! 27,89! 23,86 21,62 24,50 38,38', PALE);
    ct(c, '24,76 50,64 77,74 8 .5; 30,84 52,78 72,84 5 .5; 26,62 44,52 60,60 6 .5; 60,60 72,64 64,68 4 .5; 40,48 52,42 62,48 4 .5', INK); fl(c, '28,8! 72,8! 74,17! 26,17!', RED) },
  thunder(c) { key(c, spl('6,40! 10,24 26,20 34,8 54,6 66,16 84,16 94,30 90,44 76,50! 24,50! 12,50'), INK); ct(c, '18,36 28,24 40,32 4 .5; 42,22 54,12 66,24 4 .5; 62,38 76,26 86,36 4 .5; 30,44 50,38 70,44 3 .5', BONE); key(c, spl('50,44! 30,72! 46,70! 34,98! 72,62! 55,64! 68,44!'), RED, 2.4, INK) },
  august(c) { fl(c, flower(), INK); dot(c, 50, 34, 19, INK); dot(c, 50, 34, 15, RED); ct(c, '40,28 50,22 60,28 3.4 .5; 38,35 50,29 62,35 3.4 .5; 40,42 50,36 60,42 3.4 .5', INK); fl(c, '46,54! 54,54! 54,70 66,60 80,60! 74,74 56,80! 56,99! 46,99! 46,84! 30,80 24,66! 38,66 47,76!', INK) },
  kiss(c) { fl(c, '2,48! 14,34 30,20 42,20 50,28! 58,20 70,20 86,34 98,48! 84,72 66,84 50,84 34,84 16,72', INK); fl(c, '8,47! 20,35 32,26 41,26 50,34! 59,26 68,26 80,35 92,47! 74,43 60,43 50,48 40,43 26,43', RED); fl(c, '9,52! 26,49 40,50 50,54 60,50 74,49 91,52! 80,68 64,78 50,78 36,78 20,68', RED); fl(c, '26,46.5! 40,46 50,51 60,46 74,46.5! 60,49 50,53 40,49', PALE); ct(c, '24,38 34,30 41,32 5 .5; 32,68 46,73 62,69 6 .5; 72,36 77,39 82,43 3 .5', PALE); ct(c, '58,30 62,35 62,41 2.4 .4; 46,60 46,66 44,72 2.4 .4; 66,56 66,62 62,68 2.4 .4', INK) },
  shadow(c) { // small king, long consequences
    fl(c, '22,98! 26,70 24,48 34,38! 28,33! 25,4! 38,20! 50,1! 62,20! 75,4! 72,33! 66,38! 76,48 74,70 84,98!', INK); dot(c, 50, 4, 4.4, RED); dot(c, 25, 6, 3.4, INK); dot(c, 75, 6, 3.4, INK); ct(c, '29,33 50,38 71,33 4 .5', BONE); fl(c, '33,46! 40,42 47,49! 41,52', PALE); fl(c, '67,46! 60,42 53,49! 59,52', PALE); ct(c, '50,50 48,57 52,60 2.6 .6; 41,64 46,62 50,65 3 .5; 59,64 54,62 50,65 3 .5; 42,68 41,76 46,86 3.4 .4; 50,69 50,80 50,92 3.4 .4; 58,68 59,76 54,86 3.4 .4', BONE); fl(c, '24,98! 31,78 34,66! 37,82 38,98!', RED); fl(c, '76,98! 69,78 66,66! 63,82 62,98!', RED) },
  birthday(c) { fl(c, '6,56! 94,56! 90,97! 10,97!', INK); fl(c, '12,76! 88,76! 86,91! 14,91!', RED); ct(c, '20,90 26,80 34,90 3.4 .5; 38,90 44,80 52,90 3.4 .5; 56,90 62,80 70,90 3.4 .5; 72,90 77,80 84,90 3.4 .5', PALE); key(c, spl('4,56! 10,46 30,44 50,46 70,44 90,46 96,56! 92,68 84,66 80,60 74,72 64,72 60,62 52,66 46,62 40,74 30,72 26,62 18,68 8,66'), PALE, 3, INK);
    for (const [x, h, r] of [[26, 24, 1], [50, 30, 0], [74, 24, 1]]) { key(c, spl(`${x - 4.4},50! ${x - 4.4},${50 - h}! ${x + 4.4},${50 - h}! ${x + 4.4},50!`), r ? RED : PALE, 2.4, INK); ct(c, `${x - 5},${46 - h * .3} ${x},${43 - h * .3} ${x + 5},${40 - h * .3} 3 .5`, INK); key(c, spl(`${x},${49 - h}! ${x - 6},${42 - h} ${x + 1},${29 - h}! ${x + 6},${42 - h}`), GOLD[3], 2.4, INK) } },
  blue(c) { // a swallow, over the engraver's word for its colour
    const p = new Path2D(); for (let i = 0; i < 9; i++) { const y = 14 + i * 9.4, a = sqrt1(44, y - 52); wedge(p, 50 - a, y, 50, y - 2.4, 50 + a, y, 4.2 + (i > 5 ? 1.6 : 0), .5) } ct(c, p, INK); c.save(); c.translate(52, 58); c.rotate(-.24); c.scale(.92, .92); key(c, SWAL[1](), INK, 4.4, BONE); key(c, SWAL[0](), INK, 4.4, BONE); fl(c, SWAL[2](), RED); ct(c, '-2,-12 -16,-26 -34,-36 3.6 .5; 12,-18 14,-34 4,-46 3.4 .5', PALE); dot(c, 37, -2, 2, PALE); c.restore() },
  sea(c) { fl(c, '2,97! 3,64 16,46 34,24 58,10 82,14 94,30 93,48! 84,34! 81,50! 72,34! 68,52! 58,38! 54,54! 46,50 42,62 50,74 70,80 98,74! 97,97!', INK); fl(c, '7,68! 20,50 38,28 60,15 80,18 90,30! 76,24 60,24 42,38 26,58 10,80!', PALE); ct(c, '16,84 34,62 40,44 5 .5; 26,92 38,82 40,68 5 .5; 46,92 66,92 92,82 5 .5; 58,86 74,87 90,80 3 .5', PALE); key(c, spl('60,66! 68,75 84,74 92,62! 80,66 68,67'), RED, 2.6, INK); key(c, spl('75,65! 76,48! 88,60!'), RED, 2.4, INK) },
};
const sqrt1 = (r, d) => Math.sqrt(max(0, r * r - d * d));

// one flat ink, with the pale parts left out as paper: for goods you cannot afford yet
const SIL = new Map();
function silhouette(id) { return (c, col = INK) => { const m = c.getTransform(), k = clamp(Math.ceil(hypot(m.a, m.b) * 4) / 4, .25, 6), n = id + col + k; let s = SIL.get(n);
  if (!s) { s = sprite(108, 108, k, ICON[id], -4, -4); const x = s.getContext('2d'), im = x.getImageData(0, 0, s.width, s.height), d = im.data; for (let i = 0; i < d.length; i += 4) { const l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255; d[i + 3] *= clamp((.8 - l) * 4) } x.putImageData(im, 0, 0); x.globalCompositeOperation = 'source-in'; x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = col; x.fillRect(0, 0, s.width, s.height); SIL.set(n, s); if (SIL.size > 40) SIL.delete(SIL.keys().next().value) } put(c, s) } }
const wrapC = f => (c, y, t, sl = 0, g = {}) => { c.save(); f(c, y, t, sl || 0, { tell: 0, pos: clamp((-y - 20) / 33.5, 0, 9), rings: 6, k: 2, ...g }); c.restore() };
const CONT = { breath, frost, fog, thunder, august, kiss, shadow, birthday, blue, sea };
export const WARE_ART = Object.fromEntries(Object.keys(CONT).map(id => [id, { icon: c => { c.save(); ICON[id](c); c.restore() }, contents: wrapC(CONT[id]), silhouette: silhouette(id) }]));
