// Fingers for the hands that fill the sky, sit on strike and point at you. A finger is a centre line with a width at each joint;
// creases, nails and gouges are written in the finger's own space (u along it 0..1, v across it -1..1), so they bend with it.
import { hypot, sin, cos, PI, wedge, clamp, floor, min, spl, key, BONE, INK, PALE } from '../ink.js';

export function digit(p, N = 22) { // p: [[x, y, halfWidth], ...]
  const n = p.length - 1, S = [];
  const g = i => p[clamp(i, 0, n)];
  for (let i = 0; i <= N; i++) {
    const f = i / N * n, k = min(n - 1, floor(f)), t = f - k, a = g(k - 1), b = g(k), c = g(k + 1), d = g(k + 2), q = [];
    for (let j = 0; j < 3; j++) q.push(.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t));
    S.push(q);
  }
  for (let i = 0; i <= N; i++) { const a = S[i ? i - 1 : 0], b = S[i < N ? i + 1 : N], m = hypot(b[0] - a[0], b[1] - a[1]) || 1; S[i][3] = (b[0] - a[0]) / m; S[i][4] = (b[1] - a[1]) / m }
  const at = (u, v = 0) => { const f = clamp(u) * N, k = min(N - 1, floor(f)), t = f - k, a = S[k], b = S[k + 1], m = j => a[j] + (b[j] - a[j]) * t, o = u > 1 ? (u - 1) * N * 10 : 0; return [m(0) - m(4) * m(2) * v + m(3) * o, m(1) + m(3) * m(2) * v + m(4) * o] };
  const E = S[N];
  const D = {
    S, at,
    path(path = new Path2D(), root = 0) { // closed skin with a rounded tip, and a rounded root if asked
      const L = [], R = []; for (const q of S) { L.push([q[0] + q[4] * q[2], q[1] - q[3] * q[2]]); R.push([q[0] - q[4] * q[2], q[1] + q[3] * q[2]]) }
      path.moveTo(...L[0]); for (let i = 1; i < L.length; i++) path.lineTo(...L[i]);
      const w = E[2]; for (let i = 1; i < 8; i++) { const a = i / 8 * PI, x = cos(a), y = sin(a) * 1.12; path.lineTo(E[0] + (E[4] * x + E[3] * y) * w, E[1] + (-E[3] * x + E[4] * y) * w) }
      for (const q of R.reverse()) path.lineTo(...q);
      if (root) { const s = S[0], h = s[2]; for (let i = 1; i < 8; i++) { const a = PI + i / 8 * PI, x = cos(a), y = sin(a) * root; path.lineTo(s[0] + (s[4] * x + s[3] * y) * h, s[1] + (-s[3] * x + s[4] * y) * h) } } path.closePath(); return path },
    // gouge from (u1,v1) to (u2,v2) bowed through the middle by (du,dv)
    cut(path, u1, v1, u2, v2, w, du = 0, dv = 0, bias = .5) { const a = at(u1, v1), b = at(u2, v2), m = at((u1 + u2) / 2 + du, (v1 + v2) / 2 + dv); return wedge(path, a[0], a[1], m[0] * 2 - (a[0] + b[0]) / 2, m[1] * 2 - (a[1] + b[1]) / 2, b[0], b[1], w, bias) },
    // a long gouge that follows the finger at height v
    run(path, u1, u2, v, w, v2 = v) { const K = 12, A = [], B = []; for (let i = 0; i <= K; i++) { const t = i / K, u = u1 + (u2 - u1) * t, h = w * .5 * sin(t * PI) / (S[min(N, floor(u * N))][2] || 1), V = v + (v2 - v) * t; A.push(at(u, V - h)); B.push(at(u, V + h)) } path.moveTo(...A[0]); for (const q of A) path.lineTo(...q); for (const q of B.reverse()) path.lineTo(...q); path.closePath(); return path },
    uv(list) { return list.map(([u, v, c]) => [...at(u, v), c || 0]) },
  };
  return D;
}
// knuckle: three short creases across a joint
export const knuckle = (D, path, u, w = 3, s = 1, v0 = -.55, v1 = .55) => { D.cut(path, u - .022, v0, u - .022, v1, w * .8, -.014 * s); D.cut(path, u, v0 * 1.15, u, v1 * 1.15, w, -.02 * s); D.cut(path, u + .026, v0 * .8, u + .026, v1 * .8, w * .7, -.012 * s) };
// a nail, seen from above. side = where across the finger it sits
export function nail(c, D, u0 = .87, v = 0, hw = .56, fill = PALE, ink = INK, lw = 2) {
  const p = spl(D.uv([[u0, v - hw * .8, 0], [u0 - .012, v, 0], [u0 + .0, v + hw * .8, 0], [.965, v + hw, 0], [1.006, v + hw * .5, 0], [1.012, v, 0], [1.004, v - hw * .5, 0], [.965, v - hw, 0]]));
  key(c, p, fill, lw, ink); return p;
}
