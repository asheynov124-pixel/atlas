// Every piece is cut here: real floors, fins, setbacks and roof furniture, not textures.
// slots: 0 body 1 infill 2 light trim 3 roof 4 brass 5 water 6 foliage 7 printed ground 8 table 9 dark 10 board edge 11 figure
export class Mesh {
  constructor() { this.a = []; this.s = []; this.marks = []; }
  v(x, y, z, nx, ny, nz, s) { this.a.push(x, y, z); this.s.push(nx * 127 | 0, ny * 127 | 0, nz * 127 | 0, s); }
  quad(p, n, s) { const v = (i) => this.v(p[i][0], p[i][1], p[i][2], n[0], n[1], n[2], s); v(0); v(1); v(2); v(0); v(2); v(3); }
  tri(p, n, s) { for (const q of p) this.v(q[0], q[1], q[2], n[0], n[1], n[2], s); }
  box(x0, y0, z0, x1, y1, z1, s, top = s) {
    this.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], top);
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], s);
    this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], s);
    this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], s);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], s);
  }
  cyl(cx, cz, r, y0, y1, s, n = 14, r1 = r, cap = s) {
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.28318, b = (i + 1) / n * 6.28318, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      this.v(cx + ca * r, y0, cz + sa * r, ca, 0, sa, s); this.v(cx + ca * r1, y1, cz + sa * r1, ca, 0, sa, s); this.v(cx + cb * r1, y1, cz + sb * r1, cb, 0, sb, s);
      this.v(cx + ca * r, y0, cz + sa * r, ca, 0, sa, s); this.v(cx + cb * r1, y1, cz + sb * r1, cb, 0, sb, s); this.v(cx + cb * r, y0, cz + sb * r, cb, 0, sb, s);
      if (r1 > 0.004) this.tri([[cx, y1, cz], [cx + cb * r1, y1, cz + sb * r1], [cx + ca * r1, y1, cz + sa * r1]], [0, 1, 0], cap);
    }
  }
  ball(cx, cy, cz, r, s, n = 9, m = 6, from = -1, sy = 1) {
    const pt = (i, j) => { const a = i / n * 6.28318, t = from + (1 - from) * j / m, e = Math.asin(Math.max(-1, Math.min(1, t))), c = Math.cos(e); return [Math.cos(a) * c, Math.sin(e), Math.sin(a) * c]; };
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      const p = [pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j)];
      for (const k of [0, 1, 2, 0, 2, 3]) { const q = p[k]; this.v(cx + q[0] * r, cy + q[1] * r * sy, cz + q[2] * r, q[0], q[1], q[2], s); }
    }
  }
  vault(x0, x1, z0, z1, y, h, s, ribs = 0, end = 1) { // runs along x
    const n = 12, zc = (z0 + z1) / 2, rz = (z1 - z0) / 2;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI, b = (i + 1) / n * Math.PI, A = [Math.cos(a), Math.sin(a)], B = [Math.cos(b), Math.sin(b)];
      const pa = [zc + A[0] * rz, y + A[1] * h], pb = [zc + B[0] * rz, y + B[1] * h];
      this.v(x0, pa[1], pa[0], 0, A[1], A[0], s); this.v(x1, pa[1], pa[0], 0, A[1], A[0], s); this.v(x1, pb[1], pb[0], 0, B[1], B[0], s);
      this.v(x0, pa[1], pa[0], 0, A[1], A[0], s); this.v(x1, pb[1], pb[0], 0, B[1], B[0], s); this.v(x0, pb[1], pb[0], 0, B[1], B[0], s);
      this.tri([[x1, y, zc], [x1, pb[1], pb[0]], [x1, pa[1], pa[0]]], [1, 0, 0], end); this.tri([[x0, y, zc], [x0, pa[1], pa[0]], [x0, pb[1], pb[0]]], [-1, 0, 0], end);
    }
    for (let k = 0; k <= ribs && ribs; k++) { const x = x0 + (x1 - x0) * k / ribs; for (let i = 0; i < n; i++) { const a = i / n * Math.PI, b = (i + 1) / n * Math.PI; const p = (t, e) => [y + Math.sin(t) * (h + e), zc + Math.cos(t) * (rz + e)]; const q = p(a, .012), r = p(b, .012); this.quad([[x - .008, q[0], q[1]], [x + .008, q[0], q[1]], [x + .008, r[0], r[1]], [x - .008, r[0], r[1]]], [0, Math.sin((a + b) / 2), Math.cos((a + b) / 2)], 2); } }
  }
  gable(x0, x1, z0, z1, y, h, s, wall = 0, o = .012) { // ridge along z
    const xc = (x0 + x1) / 2, w = (x1 - x0) / 2, l = Math.hypot(w, h), nx = h / l, ny = w / l;
    this.quad([[x0 - o, y - o * h / w, z1 + o], [xc, y + h, z1 + o], [xc, y + h, z0 - o], [x0 - o, y - o * h / w, z0 - o]], [-nx, ny, 0], s);
    this.quad([[xc, y + h, z1 + o], [x1 + o, y - o * h / w, z1 + o], [x1 + o, y - o * h / w, z0 - o], [xc, y + h, z0 - o]], [nx, ny, 0], s);
    this.tri([[x0, y, z1], [x1, y, z1], [xc, y + h, z1]], [0, 0, 1], wall); this.tri([[x1, y, z0], [x0, y, z0], [xc, y + h, z0]], [0, 0, -1], wall);
  }
  saw(x0, x1, z0, z1, y, h, s) { // one north-light tooth, glass faces -x
    this.quad([[x0, y, z0], [x0, y, z1], [x0, y + h, z1], [x0, y + h, z0]], [-1, 0, 0], 2);
    const l = Math.hypot(x1 - x0, h); this.quad([[x0, y + h, z1], [x1, y, z1], [x1, y, z0], [x0, y + h, z0]], [h / l, (x1 - x0) / l, 0], s);
    this.tri([[x0, y, z1], [x1, y, z1], [x0, y + h, z1]], [0, 0, 1], 0); this.tri([[x1, y, z0], [x0, y, z0], [x0, y + h, z0]], [0, 0, -1], 0);
    const n = 5; for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * i / n; this.box(x0 - .008, y, z - .005, x0 + .004, y + h, z + .005, 0); }
  }
  mark(f) { const st = this.s.length / 4; f(this); return [st, this.s.length / 4 - st]; }
}
// Facades carry ownership: acrylic is stacked in horizontal sheets, timber stands in vertical fins, card is plain with cut windows.
export function fac(m, o, x0, y0, z0, x1, y1, z1, fh = .085, roof = true) {
  const e = .013;
  m.box(x0 + e, y0, z0 + e, x1 - e, y1, z1 - e, 1, 3);
  const n = Math.max(1, Math.round((y1 - y0) / fh)), f = (y1 - y0) / n;
  if (o === 0) { for (let i = 1; i <= n; i++) { const y = y0 + i * f; m.box(x0 - .004, y - f * .34, z0 - .004, x1 + .004, y, z1 + .004, 0, i === n ? 3 : 0); } for (const [x, z] of [[x0, z0], [x1 - .02, z0], [x0, z1 - .02], [x1 - .02, z1 - .02]]) m.box(x, y0, z, x + .02, y1, z + .02, 2); }
  else if (o === 1) {
    const nx = Math.max(2, Math.round((x1 - x0) / .072)), nz = Math.max(2, Math.round((z1 - z0) / .072)), t = .0125;
    for (let i = 0; i <= nx; i++) { const x = x0 + (x1 - x0 - 2 * t) * i / nx + t; m.box(x - t, y0, z0 - .006, x + t, y1, z0 + .02, 0); m.box(x - t, y0, z1 - .02, x + t, y1, z1 + .006, 0); }
    for (let i = 0; i <= nz; i++) { const z = z0 + (z1 - z0 - 2 * t) * i / nz + t; m.box(x0 - .006, y0, z - t, x0 + .02, y1, z + t, 0); m.box(x1 - .02, y0, z - t, x1 + .006, y1, z + t, 0); }
    for (let i = 3; i < n; i += 3) m.box(x0 - .002, y0 + i * f - .012, z0 - .002, x1 + .002, y0 + i * f + .008, z1 + .002, 2);
    m.box(x0 - .01, y1 - .022, z0 - .01, x1 + .01, y1, z1 + .01, 0, 3);
  } else {
    m.box(x0, y1 - .02, z0, x1, y1, z1, 0, 3); for (let i = 0; i < n; i++) m.box(x0, y0 + i * f, z0, x1, y0 + i * f + f * .5, z1, 0);
    const nx = Math.max(1, Math.round((x1 - x0) / .15)), nz = Math.max(1, Math.round((z1 - z0) / .15));
    for (let i = 0; i <= nx; i++) { const x = x0 + (x1 - x0 - .04) * i / nx; m.box(x, y0, z0, x + .04, y1, z1, 0); } for (let i = 0; i <= nz; i++) { const z = z0 + (z1 - z0 - .04) * i / nz; m.box(x0, y0, z, x1, y1, z + .04, 0); }
  }
  if (roof) parapet(m, x0, z0, x1, z1, y1, o);
}
function parapet(m, x0, z0, x1, z1, y, o, h = .022, t = .014) { m.box(x0, y, z0, x1, y + h, z0 + t, 0); m.box(x0, y, z1 - t, x1, y + h, z1, 0); m.box(x0, y, z0, x0 + t, y + h, z1, 0); m.box(x1 - t, y, z0, x1, y + h, z1, 0); }
const unit = (m, x, y, z, w = .05, h = .035, d = .07) => { m.box(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, 2); m.cyl(x, z, w * .32, y + h, y + h + .008, 9, 10); };
const tank = (m, x, y, z, r = .045) => { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) m.box(x + a * r * .6 - .005, y, z + b * r * .6 - .005, x + a * r * .6 + .005, y + .06, z + b * r * .6 + .005, 4); m.cyl(x, z, r, y + .055, y + .13, 0, 14); m.cyl(x, z, r * 1.1, y + .13, y + .17, 4, 14, 0); };
export const tree = (m, x, y, z, r = .06) => { m.cyl(x, z, .006, y, y + r * 1.4, 9, 5); m.ball(x, y + r * 1.9, z, r, 6, 9, 6, -1, 1.12); };
export const person = (m, x, y, z, s = 11) => { m.cyl(x, z, .0115, y, y + .046, s, 6, .0075); m.ball(x, y + .055, z, .0085, s, 6, 4); };
const plate = (m) => { m.box(-.425, 0, -.425, .425, .03, .425, 0, 3); };

function awning(m, x0, x1, z, y, d = .075) { const n = Math.max(4, Math.round((x1 - x0) / .055)); for (let i = 0; i < n; i++) { const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n, s = i & 1 ? 0 : 2; m.quad([[a, y, z], [a, y - .035, z + d], [b, y - .035, z + d], [b, y, z]], [0, .9, .42], s); m.quad([[a, y - .055, z + d], [b, y - .055, z + d], [b, y - .035, z + d], [a, y - .035, z + d]], [0, 0, 1], s); } }
function awningX(m, z0, z1, x, y, d = .06) { const n = Math.max(4, Math.round((z1 - z0) / .055)); for (let i = 0; i < n; i++) { const a = z0 + (z1 - z0) * i / n, b = z0 + (z1 - z0) * (i + 1) / n, s = i & 1 ? 0 : 2; m.quad([[x, y, a], [x - d, y - .035, a], [x - d, y - .035, b], [x, y, b]], [-.42, .9, 0], s); m.quad([[x - d, y - .055, a], [x - d, y - .055, b], [x - d, y - .035, b], [x - d, y - .035, a]], [-1, 0, 0], s); } }
function shopfront(m, x0, x1, z0, z1, y, h) { m.box(x0 + .03, y, z0 + .03, x1 - .03, y + h, z1 - .03, 2); const n = Math.round((x1 - x0) / .11); for (let i = 0; i <= n; i++) { const x = x0 + .012 + (x1 - x0 - .024) * i / n; m.box(x - .01, y, z1 - .03, x + .01, y + h, z1 - .012, 0); } for (let i = 0; i <= 5; i++) { const z = z0 + .012 + (z1 - z0 - .024) * i / 5; m.box(x0 + .012, y, z - .01, x0 + .03, y + h, z + .01, 0); } for (let i = 0; i < n; i++) { const x = x0 + .012 + (x1 - x0 - .024) * (i + .5) / n; m.box(x - .032, y + .012, z1 - .036, x + .032, y + h * .62, z1 - .026, 9); } }

export function shop(m, o, L) {
  plate(m); const y = .03, g = .115;
  const W = [.3, .34, .37, .38, .38][L - 1], D = [.22, .29, .33, .34, .34][L - 1], z0 = -D + (L < 2 ? -.06 : -.03), z1 = D - (L < 2 ? .06 : .05);
  shopfront(m, -W, W, z0, z1, y, g); const up = [.10, .15, .25, .33, .5][L - 1], t = y + g;
  m.box(-W - .01, t - .012, z0 - .01, W + .01, t + .014, z1 + .01, 0, 3);
  fac(m, o, -W, t + .012, z0, W, t + up, z1, .1); awning(m, -W + .02, W - .02, z1, t - .002); awningX(m, z0 + .04, z1 - .04, -W, t - .002);
  const R = t + up;
  if (L === 1) { m.box(-.2, R, -.02, .2, R + .012, .0, 4); for (const x of [-.17, 0, .17]) m.box(x - .005, R, -.015, x + .005, R + .12, -.005, 4); m.box(-.23, R + .05, -.022, .23, R + .15, .002, 2); m.box(-.235, R + .04, -.026, .235, R + .052, .006, 0); m.box(-.235, R + .148, -.026, .235, R + .16, .006, 0); unit(m, .16, R, -.15); }
  if (L === 2) { m.vault(-W + .06, W - .06, -.14, .06, R, .1, 1, 6, 1); m.box(-W - .03, y + .1, z1 - .02, -W - .008, R + .16, z1 + .06, 2); m.box(-W - .036, R + .02, z1 - .026, -W - .002, R + .17, z1 + .066, 4); unit(m, .2, R, .15); unit(m, .1, R, .15); }
  if (L === 3) { m.vault(-W + .05, W - .05, -.13, .11, R, .14, 1, 8, 1); m.box(-W - .03, y + .1, z1 - .02, -W - .008, R + .2, z1 + .06, 2); for (let i = 0; i < 4; i++) unit(m, -.24 + i * .1, R, -.24); m.box(.1, R, z1 - .05, W - .02, R + .1, z1 - .035, 2); }
  if (L >= 4) { m.vault(-W + .05, W - .05, -.12, .12, R, .19, 1, 9, 1); for (let i = 0; i < 6; i++) unit(m, -.26 + i * .1, R, -.25); const r = L === 5 ? .13 : .1, cx = -W + .06, cz = z1 - .05, h = R + (L === 5 ? .12 : .05); m.cyl(cx, cz, r, y, h, 1, 22); const n = Math.round((h - y) / .1); for (let i = 1; i <= n; i++) m.cyl(cx, cz, r + .008, y + (h - y) * i / n - .035, y + (h - y) * i / n, i === n ? 2 : 0, 22); if (o === 1) for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; m.cyl(cx + Math.cos(a) * (r + .006), cz + Math.sin(a) * (r + .006), .009, y, h, 0, 5); }
    m.ball(cx, h, cz, r * .92, L === 5 ? 4 : 2, 20, 7, 0, .85); m.cyl(cx, cz, .008, h, h + r + .14, 4, 6); }
  if (L === 5) { m.vault(.04, .3, .12, .28, R, .1, 1, 4, 1); fac(m, o, .1, R, -.31, W - .02, R + .2, -.12, .1); }
}
export function house(m, o, L) {
  plate(m); const y = .03;
  const bal = (x0, x1, z, y0, n, f) => { for (let i = 1; i < n; i++) { const yy = y0 + i * f; m.box(x0, yy, z, x1, yy + .01, z + .045, 2); m.box(x0, yy + .01, z + .038, x1, yy + .04, z + .045, 0); } };
  const row = (n, x0, x1, z0, z1, h, r) => { const w = (x1 - x0) / n; for (let i = 0; i < n; i++) { const a = x0 + i * w + .006, b = a + w - .012, H = h + (i & 1 ? .035 : 0); fac(m, o, a, y, z0, b, H, z1, .085, false); m.gable(a, b, z0, z1, H, r, 3, 0); m.box(b - .05, H, z0 + .06, b - .015, H + r + .03, z0 + .1, 2); m.box((a + b) / 2 - .02, y, z1, (a + b) / 2 + .02, y + .06, z1 + .014, 2); m.box((a + b) / 2 - .02, H + .02, z1 + .001, (a + b) / 2 + .02, H + .06, z1 + .012, 9); } };
  if (L === 1) { row(3, -.36, .36, -.16, .14, .19, .13); for (const x of [-.24, 0, .24]) tree(m, x, y, .31, .04); }
  if (L === 2) { row(4, -.39, .39, -.36, -.08, .27, .12); row(3, -.39, .2, .1, .34, .19, .12); tree(m, .31, y, .22, .055); tree(m, .3, y, .06, .04); }
  if (L === 3) { const h = .42; fac(m, o, -.39, y, -.39, .39, h, -.15, .08); fac(m, o, -.39, y, -.15, -.15, h, .39, .08); fac(m, o, .15, y, -.15, .39, h - .08, .39, .08); bal(-.12, .12, -.15, y, 5, .08); bal(-.37, -.17, .39, y, 5, .08); bal(.17, .37, .39, y, 4, .08); m.gable(-.38, -.16, -.12, .38, h, .1, 3, 0); m.gable(.16, .38, -.12, .38, h - .08, .1, 3, 0); for (let i = 0; i < 3; i++) unit(m, -.2 + i * .2, h, -.27); tree(m, 0, y, .05, .06); tree(m, .03, y, .24, .05); tree(m, -.05, y, .3, .04); }
  if (L === 4) { for (let i = 0; i < 5; i++) { const a = -.39 + i * .075, h = y + (i + 1) * .125; fac(m, o, a, i ? h - .125 : y, -.38, .02, h, -.06, .0625); if (i < 4) for (let k = 0; k < 3; k++) m.ball(a + .035, h + .02, -.33 + k * .11, .022, 6, 7, 4); } fac(m, o, -.2, y, .1, .39, .4, .36, .075); bal(-.18, .37, .36, y, 5, .075); m.gable(-.19, .09, .11, .35, .4, .1, 3, 0); m.gable(.1, .38, .11, .35, .4, .1, 3, 0); fac(m, o, .1, y, -.38, .39, .5, -.1, .075); bal(.12, .37, -.1, y, 6, .075); unit(m, .24, .5, -.24); tree(m, -.31, y, .2, .05); }
  if (L === 5) { for (const [z0, z1, s, top] of [[-.4, -.08, 1, 8], [.07, .39, -1, 6]]) for (let i = 0; i < top; i++) { const w = .39 - i * .048, h = y + (i + 1) * .118, c = s * i * .018; fac(m, o, c - w, y + i * .118, z0, c + w, h, z1, .059); bal(c - w + .02, c + w - .02, z1, h - .118, 2, .059); if (i < top - 1) for (const q of [-1, 1]) for (let k = 0; k < 3; k++) m.ball(c + q * (w - .024), h + .018, z0 + .06 + k * .1, .021, 6, 7, 4); else { tank(m, c - .02, h, (z0 + z1) / 2, .04); } } }
}
export function factory(m, o, L) {
  plate(m); const y = .03, bays = [2, 3, 4, 4, 4][L - 1], x1 = .39, x0 = x1 - [.42, .56, .62, .62, .62][L - 1], z1 = [.16, .2, .24, .24, .3][L - 1], z0 = -[.2, .26, .3, .36, .38][L - 1], h = [.16, .19, .23, .27, .32][L - 1];
  const wall = (a, b, c, d, y0, H) => { m.box(a, y0, b, c, H, d, 0, 3); const n = Math.round((c - a) / .085); for (let i = 0; i < n; i++) { const x = a + (c - a) * (i + .5) / n; m.box(x - .026, y0 + (H - y0) * .4, d - .002, x + .026, H - .03, d + .003, 1); if (o === 1) m.box(x + .036, y0, d, x + .046, H, d + .01, 2); } if (o === 0) for (const t of [.25, .9]) m.box(a - .004, y0 + (H - y0) * t, b - .004, c + .004, y0 + (H - y0) * t + .012, d + .007, 2); const k = Math.round((d - b) / .1); for (let i = 0; i < k; i++) { const z = b + (d - b) * (i + .5) / k; m.box(a - .003, y0 + (H - y0) * .4, z - .03, a, H - .03, z + .03, 1); } };
  wall(x0, z0, x1, z1, y, h); const w = (x1 - x0) / bays; for (let i = 0; i < bays; i++) m.saw(x0 + i * w, x0 + (i + 1) * w, z0, z1, h, .085 + L * .008, 3);
  m.box(x0 + .05, y, z1, x0 + .17, y + .1, z1 + .008, 9); m.box(x0 + .03, y + .1, z1, x0 + .19, y + .112, z1 + .06, 2);
  const stack = (x, z, r, H) => { m.cyl(x, z, r * 1.5, y, y + .06, 2, 16); m.cyl(x, z, r, y, H, 0, 18, r * .72, 9); for (const t of [.62, .78, .94]) m.cyl(x, z, r * (1 - .28 * t) + .006, y + (H - y) * t, y + (H - y) * t + .028, 2, 18); };
  stack(-.3, -.3 + (L > 3 ? 0 : .06), .042 + L * .003, [.62, .74, .88, 1.02, 1.2][L - 1]); if (L >= 3) stack(-.3, -.13, .044, [0, 0, .7, .86, 1.04][L - 1]); if (L === 5) stack(-.3, .04, .042, .88);
  const silo = (x, z, r, H) => { m.cyl(x, z, r, y, H, 4, 18); m.ball(x, H, z, r, 2, 16, 5, 0, .5); for (let i = 1; i < 4; i++) m.cyl(x, z, r + .004, y + (H - y) * i / 4, y + (H - y) * i / 4 + .008, 0, 18); };
  if (L >= 2) silo(-.31, .3, .06, .22 + L * .03); if (L >= 3) silo(-.17, .32, .055, .2 + L * .03); if (L >= 4) silo(-.04, .33, .05, .2 + L * .03);
  if (L >= 4) { const g = .36; for (const x of [.1, .36]) { m.box(x - .01, y, .27, x + .01, y + g, .29, 4); m.box(x - .01, y, .38, x + .01, y + g, .4, 4); } m.box(.06, y + g, .265, .4, y + g + .022, .285, 4); m.box(.06, y + g, .385, .4, y + g + .022, .405, 4); m.box(.2, y + g + .02, .26, .25, y + g + .05, .41, 2); for (let i = 0; i < 3; i++) m.box(.1 + i * .09, y, .31, .17 + i * .09, y + .05, .37, i & 1 ? 2 : 0); }
  if (L === 5) { wall(.02, -.36, .36, -.1, h, h + .22); unit(m, .1, h + .22, -.22); unit(m, .2, h + .22, -.22); tank(m, .3, h + .22, -.22, .04); }
  if (L <= 2) for (let i = 0; i < 3; i++) m.box(.02 + i * .1, y, .26, .1 + i * .1, y + .045, .34, i & 1 ? 2 : 0);
}
export function tower(m, o, L) {
  plate(m); const y = .03, H = [.95, 1.35, 1.85, 2.4, 3.05][L - 1];
  shopfront(m, -.35, .35, -.35, .35, y, .1); fac(m, o, -.36, y + .1, -.36, .36, y + .1 + .03 + L * .025, .36, .08); let b = y + .13 + L * .025;
  const tiers = [[[.25, .23, 1]], [[.27, .25, .7], [.21, .19, 1]], [[.28, .27, .5], [.23, .22, .82], [.17, .16, 1]], [[.29, .28, .42], [.24, .23, .72], [.18, .18, .92], [.11, .11, 1]], [[.3, .29, .36], [.25, .25, .62], [.2, .2, .83], [.14, .14, .95], [.085, .085, 1]]][L - 1];
  tiers.forEach(([w, d, t], i) => { const top = y + H * t, dx = L > 1 ? (i & 1 ? .02 : -.02) * (i < 3 ? 1 : 0) : 0; fac(m, o, -w + dx, b, -d, w + dx, top, d, .066); const nx = tiers[i + 1]; if (nx && i < 2) { m.ball(w + dx - .03, top + .015, d - .03, .02, 6, 7, 4); m.ball(-w + dx + .03, top + .015, d - .03, .02, 6, 7, 4); unit(m, 0, top, -d + .035, .06, .02, .03); } b = top; });
  const [w, d] = tiers[tiers.length - 1];
  if (L < 4) { m.box(-w * .55, b, -d * .55, w * .55, b + .07, d * .55, 2); for (let i = 0; i < 4; i++) m.box(-w * .56, b + .012 + i * .015, -d * .56, w * .56, b + .018 + i * .015, d * .56, 0); unit(m, w * .72, b, d * .3, .04, .03, .06); if (L > 1) m.cyl(-w * .2, 0, .007, b + .07, b + .28 + L * .04, 4, 6); }
  else { m.cyl(0, 0, w * .8, b, b + .05, 4, 16); m.cyl(0, 0, w * .62, b + .05, b + .17, 2, 16, w * .2); m.cyl(0, 0, .009, b + .1, b + .5 + (L - 4) * .15, 4, 6, .003); }
}
export const PIECES = [null, shop, house, factory, tower];
