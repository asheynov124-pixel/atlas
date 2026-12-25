// Every building is drawn from plain faces that carry their own ruler (uv in world units),
// so the shader can lay burin lines along the masonry instead of across the screen.
export const M = { WALL: 0, ROOF: 1, STONE: 2, ARCADE: 3, AWNING: 4, SMOKE: 5, PLATE: 6, POND: 7, LEAF: 8, BRICK: 9, SOLID: 10, CLOCK: 11, PAVE: 12, SEA: 13, HILL: 14, GLASS: 15, BALLOON: 16, HOUSEWALL: 17, STACKTOP: 18 };
type V3 = [number, number, number];
export const STRIDE = 12; // pos3 normal3 uv2 size2 mat1 y0
export class Mesh {
  d: number[] = [];
  get count() { return this.d.length / STRIDE; }
  tri(a: V3, b: V3, c: V3, n: V3[], uv: number[][], sz: number[], m: number) {
    const p = [a, b, c]; for (let i = 0; i < 3; i++) this.d.push(...p[i], ...n[i], uv[i][0], uv[i][1], sz[0], sz[1], m, 0);
  }
  quad(a: V3, b: V3, c: V3, d: V3, m: number, seam = false, ns?: V3[]) { // a b along the bottom, c d back along the top
    const e1 = sub(b, a), e2 = sub(d, a), e3 = sub(c, d); const w = Math.max(len(e1), len(e3)), h = len(e2);
    const n = ns ?? (() => { const q = norm(cross(len(e1) > 1e-5 ? e1 : e3, len(e2) > 1e-5 ? e2 : sub(c, b))); return [q, q, q, q]; })();
    const wt = len(e3), o = (w - len(e1)) / 2, ot = (w - wt) / 2; const uv = [[o, 0], [w - o, 0], [w - ot, h], [ot, h]]; const sz = [seam ? -w : w, h];
    this.tri(a, b, c, [n[0], n[1], n[2]], [uv[0], uv[1], uv[2]], sz, m); this.tri(a, c, d, [n[0], n[2], n[3]], [uv[0], uv[2], uv[3]], sz, m);
  }
  gableEnd(a: V3, b: V3, top: V3, m: number) { const n = norm(cross(sub(b, a), sub(top, a))); const w = len(sub(b, a)), h = top[1] - a[1]; this.tri(a, b, top, [n, n, n], [[0, 0], [w, 0], [w / 2, h]], [-w, h * 9], m); }
  walls(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, m: number) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], m); this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], m);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], m); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], m);
  }
  top(x0: number, z0: number, x1: number, z1: number, y: number, m: number) { this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], m); }
  block(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, m: number, t = M.STONE) { this.walls(x0, z0, x1, z1, y0, y1, m); this.top(x0, z0, x1, z1, y1, t); }
  cornice(x0: number, z0: number, x1: number, z1: number, y: number, o = 0.02, h = 0.03) { this.block(x0 - o, z0 - o, x1 + o, z1 + o, y, y + h, M.STONE); }
  gable(x0: number, z0: number, x1: number, z1: number, y: number, h: number, alongX: boolean, wall: number, o = 0.02) {
    if (alongX) { const zm = (z0 + z1) / 2; this.quad([x0 - o, y - o, z1 + o], [x1 + o, y - o, z1 + o], [x1 + o, y + h, zm], [x0 - o, y + h, zm], M.ROOF); this.quad([x1 + o, y - o, z0 - o], [x0 - o, y - o, z0 - o], [x0 - o, y + h, zm], [x1 + o, y + h, zm], M.ROOF);
      this.gableEnd([x1, y, z1], [x1, y, z0], [x1, y + h, zm], wall); this.gableEnd([x0, y, z0], [x0, y, z1], [x0, y + h, zm], wall); }
    else { const xm = (x0 + x1) / 2; this.quad([x1 + o, y - o, z1 + o], [x1 + o, y - o, z0 - o], [xm, y + h, z0 - o], [xm, y + h, z1 + o], M.ROOF); this.quad([x0 - o, y - o, z0 - o], [x0 - o, y - o, z1 + o], [xm, y + h, z1 + o], [xm, y + h, z0 - o], M.ROOF);
      this.gableEnd([x0, y, z1], [x1, y, z1], [xm, y + h, z1], wall); this.gableEnd([x1, y, z0], [x0, y, z0], [xm, y + h, z0], wall); }
  }
  frustum(x0: number, z0: number, x1: number, z1: number, y: number, h: number, inset: number, m = M.ROOF, cap = M.STONE) {
    const a = x0 + inset, b = x1 - inset, c = z0 + inset, d = z1 - inset, t = y + h;
    this.quad([x0, y, z1], [x1, y, z1], [b, t, d], [a, t, d], m); this.quad([x1, y, z1], [x1, y, z0], [b, t, c], [b, t, d], m); this.quad([x1, y, z0], [x0, y, z0], [a, t, c], [b, t, c], m); this.quad([x0, y, z0], [x0, y, z1], [a, t, d], [a, t, c], m);
    if (b - a > 0.01 && d - c > 0.01) this.top(a, c, b, d, t, cap);
  }
  lathe(x: number, z: number, prof: [number, number][], m: number | number[], seg = 14) { // profile of radius, height
    for (let j = 0; j < prof.length - 1; j++) { const [r0, y0] = prof[j], [r1, y1] = prof[j + 1]; const dy = y1 - y0, dr = r0 - r1, l = Math.hypot(dy, dr) || 1; const ny = dr / l, nr = dy / l; const mm = Array.isArray(m) ? m[j] : m;
      for (let i = 0; i < seg; i++) { const a = (i / seg) * 6.28318, b = ((i + 1) / seg) * 6.28318; const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
        const na: V3 = [ca * nr, ny, -sa * nr], nb: V3 = [cb * nr, ny, -sb * nr];
        this.quad([x + ca * r0, y0, z - sa * r0], [x + cb * r0, y0, z - sb * r0], [x + cb * r1, y1, z - sb * r1], [x + ca * r1, y1, z - sa * r1], mm, true, [na, nb, nb, na]); } }
  }
  ball(x: number, y: number, z: number, r: number, m: number, seg = 10, sq = 1) { const p: [number, number][] = []; for (let i = 0; i <= 6; i++) { const a = (i / 6 - 0.5) * Math.PI; p.push([Math.max(0.0005, Math.cos(a) * r), y + Math.sin(a) * r * sq]); } this.lathe(x, z, p, m, seg); }
  dome(x: number, y: number, z: number, r: number, m = M.ROOF, h = 1, seg = 16) { const p: [number, number][] = []; for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; p.push([Math.max(0.0005, Math.cos(a) * r), y + Math.sin(a) * r * h]); } this.lathe(x, z, p, m, seg); }
  vault(x0: number, z0: number, x1: number, z1: number, y: number, h: number, m: number) { // barrel roof along z
    const n = 8, xm = (x0 + x1) / 2, r = (x1 - x0) / 2; let P: V3[] = []; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; P.push([xm + Math.cos(a) * r, y + Math.sin(a) * h, 0]); }
    for (let i = 0; i < n; i++) { const p = P[i], q = P[i + 1]; const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI; const n0 = norm([Math.cos(a0) / r, Math.sin(a0) / h, 0]), n1 = norm([Math.cos(a1) / r, Math.sin(a1) / h, 0]);
      this.quad([p[0], p[1], z1], [p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], m, false, [n0, n0, n1, n1]);
      this.tri([xm, y, z1], [p[0], p[1], z1], [q[0], q[1], z1], [[0, 0, 1], [0, 0, 1], [0, 0, 1]], [[r, 0], [p[0] - x0, p[1] - y], [q[0] - x0, q[1] - y]], [-r * 2, 99], M.ARCADE); }
  }
  flag(x: number, y: number, z: number, h = 0.2) { this.walls(x - 0.007, z - 0.007, x + 0.007, z + 0.007, y, y + h, M.SOLID); this.quad([x, y + h - 0.09, z], [x + 0.16, y + h - 0.09, z], [x + 0.16, y + h, z], [x, y + h, z], M.SOLID); this.quad([x + 0.16, y + h - 0.09, z - 0.002], [x, y + h - 0.09, z - 0.002], [x, y + h, z - 0.002], [x + 0.16, y + h, z - 0.002], M.SOLID); }
  tree(x: number, z: number, s = 1) { this.lathe(x, z, [[0.012 * s, 0], [0.01 * s, 0.09 * s]], M.SOLID, 5); this.ball(x, 0.15 * s, z, 0.085 * s, M.LEAF, 8, 1.15); }
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; const len = (a: V3) => Math.hypot(...a);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// lots are 1 x 1, centred on the origin; buildings keep inside 0.42
export function plate(g: Mesh) { g.top(-0.47, -0.47, 0.47, 0.47, 0.02, M.PLATE); g.walls(-0.47, -0.47, 0.47, 0.47, 0, 0.02, M.STONE); }
export function building(type: number, lv: number, v: number): Mesh {
  const g = new Mesh(); plate(g);
  if (type === 1) shop(g, lv, v); else if (type === 2) homes(g, lv, v); else if (type === 3) works(g, lv, v); else tower(g, lv, v);
  return g;
}
function shop(g: Mesh, lv: number, v: number) { // low and wide: arcades, awnings, then a glass market hall with domes
  const awn = (x0: number, x1: number, z: number, y: number, o = 0.09) => g.quad([x0, y - 0.05, z + o], [x1, y - 0.05, z + o], [x1, y + 0.02, z], [x0, y + 0.02, z], M.AWNING);
  const awnX = (z0: number, z1: number, x: number, y: number, o = 0.09) => g.quad([x + o, y - 0.05, z1], [x + o, y - 0.05, z0], [x, y + 0.02, z0], [x, y + 0.02, z1], M.AWNING);
  if (lv <= 2) {
    const h = lv === 1 ? 0.24 : 0.42;
    if (v === 0) { g.walls(-0.36, -0.3, 0.3, 0.28, 0.02, 0.22, M.ARCADE); if (lv > 1) g.walls(-0.36, -0.3, 0.3, 0.28, 0.22, h, M.WALL); g.cornice(-0.36, -0.3, 0.3, 0.28, h); g.frustum(-0.36, -0.3, 0.3, 0.28, h + 0.03, 0.12, 0.13); }
    else if (v === 1) { g.walls(-0.32, -0.34, 0.28, 0.02, 0.02, h, M.ARCADE); g.gable(-0.32, -0.34, 0.28, 0.02, h, 0.17, true, M.STONE); g.walls(-0.32, 0.02, 0.02, 0.3, 0.02, h * 0.8, M.ARCADE); g.gable(-0.32, 0, 0.02, 0.3, h * 0.8, 0.13, false, M.STONE); if (lv > 1) { g.block(-0.02, -0.24, 0.12, -0.1, h, h + 0.26, M.WALL); g.frustum(-0.03, -0.25, 0.13, -0.09, h + 0.26, 0.14, 0.08); } }
    else { g.lathe(0.12, 0.1, [[0.2, 0.02], [0.2, h]], M.ARCADE, 16); g.lathe(0.12, 0.1, [[0.22, h], [0.22, h + 0.03]], M.STONE, 16); g.dome(0.12, h + 0.03, 0.1, 0.19, M.ROOF, 0.75); g.walls(-0.36, -0.34, 0.12, 0.1, 0.02, h, M.ARCADE); g.cornice(-0.36, -0.34, 0.12, 0.1, h); g.frustum(-0.36, -0.34, 0.12, 0.1, h + 0.03, 0.1, 0.12); }
    if (v !== 2) { awn(-0.34, v ? 0 : 0.28, v ? 0.3 : 0.28, 0.17); awnX(v ? -0.32 : -0.28, v ? 0 : 0.26, v ? 0.28 : 0.3, 0.17); }
    g.flag(v === 2 ? 0.12 : -0.12, v === 2 ? h + 0.17 : h + 0.13, v === 2 ? 0.1 : -0.1, 0.2); if (lv === 1) g.tree(0.38, 0.38, 0.8); return;
  }
  const n = lv - 2, h = 0.34 + n * 0.05; g.walls(-0.42, -0.4, 0.38, 0.36, 0.02, 0.24, M.ARCADE); g.walls(-0.42, -0.4, 0.38, 0.36, 0.24, h, M.WALL); g.cornice(-0.42, -0.4, 0.38, 0.36, h); awn(-0.4, 0.36, 0.36, 0.2); awnX(-0.38, 0.34, 0.38, 0.2);
  g.walls(-0.2, -0.38, 0.18, 0.37, h, h + 0.05, M.STONE); g.vault(-0.2, -0.38, 0.18, 0.375, h + 0.05, 0.2 + n * 0.03, M.GLASS);
  const cor: [number, number][] = [[0.29, 0.27], [-0.33, 0.27], [0.29, -0.31], [-0.33, -0.31]]; for (let i = 0; i < Math.min(4, n * 2 - (n === 1 ? 0 : 0)); i++) { const [x, z] = cor[i]; g.lathe(x, z, [[0.08, h + 0.03], [0.08, h + 0.1 + n * 0.05]], M.WALL, 10); g.dome(x, h + 0.1 + n * 0.05, z, 0.09, M.ROOF, 1.25, 12); g.lathe(x, z, [[0.012, h + 0.2 + n * 0.05], [0.001, h + 0.32 + n * 0.05]], M.SOLID, 5); }
  if (n === 3) { g.lathe(-0.01, 0, [[0.16, h + 0.2], [0.16, h + 0.42]], M.ARCADE, 16); g.dome(-0.01, h + 0.42, 0, 0.18, M.ROOF, 1.1); g.flag(-0.01, h + 0.6, 0, 0.26); } else g.flag(-0.01, h + 0.24, 0, 0.26);
}
function homes(g: Mesh, lv: number, v: number) { // steep gables and chimney pots, in rows
  const s = v === 1 ? 1 : 0; const fl = 0.13; const row = (z0: number, z1: number, n: number, h: number) => { const w = 0.78 / n; for (let i = 0; i < n; i++) { const x0 = -0.39 + i * w, hh = h + ((i * 7 + v * 3 + (z0 > 0 ? 1 : 0)) % 3) * 0.025; g.walls(x0, z0, x0 + w - 0.008, z1, 0.02, hh, M.HOUSEWALL); g.gable(x0, z0, x0 + w - 0.008, z1, hh, 0.17, false, M.HOUSEWALL, 0.012); if ((i + s) % 2 === 0) g.block(x0 + w * 0.68, (z0 + z1) / 2 - 0.03, x0 + w * 0.68 + 0.05, (z0 + z1) / 2 + 0.03, hh, hh + 0.24, M.BRICK, M.STACKTOP); } };
  if (lv === 1) { row(-0.3, 0.02, 3, 0.18); g.tree(-0.28, 0.28); g.tree(0, 0.3, 0.8); g.tree(0.27, 0.27, 0.95); }
  else if (lv === 2) { row(-0.38, -0.1, 3, 0.24); row(0.12, 0.38, 4, 0.18); }
  else if (lv === 3) { row(-0.4, -0.1, 4, 0.2 + fl * 2); row(0.1, 0.39, 4, 0.2 + fl); }
  else { const h = lv === 4 ? 0.62 : 0.86; g.walls(-0.4, -0.4, 0.4, -0.06, 0.02, h, M.HOUSEWALL); g.cornice(-0.4, -0.4, 0.4, -0.06, h); for (let i = 0; i < 4; i++) { const x = -0.4 + i * 0.2; g.gable(x + 0.005, -0.4, x + 0.195, -0.06, h + 0.03, 0.2, false, M.HOUSEWALL, 0.005); } for (const x of [-0.2, 0.2]) g.block(x - 0.03, -0.27, x + 0.03, -0.19, h, h + 0.34, M.BRICK, M.STACKTOP);
    row(0.1, 0.39, 4, lv === 4 ? 0.32 : 0.42); if (lv === 5) { g.walls(-0.4, -0.06, -0.16, 0.1, 0.02, 0.6, M.HOUSEWALL); g.gable(-0.4, -0.06, -0.16, 0.1, 0.6, 0.12, true, M.HOUSEWALL); } }
}
function works(g: Mesh, lv: number, v: number) { // saw-tooth sheds; one chimney for every level
  const h = 0.2 + lv * 0.022, n = 2 + (lv > 2 ? 1 : 0), x0 = -0.41, x1 = 0.22, w = (x1 - x0) / n; g.walls(x0, -0.36, x1, 0.38, 0.02, h, M.BRICK);
  for (let i = 0; i < n; i++) { const a = x0 + i * w, b = a + w, t = h + 0.16; g.quad([a, h, 0.38], [b, h, 0.38], [b, t, 0.38], [a, h + 0.001, 0.38], M.BRICK); g.quad([b, h, 0.38], [b, h, -0.36], [b, t, -0.36], [b, t, 0.38], M.GLASS); g.quad([a, h, -0.36], [a, h, 0.38], [b, t, 0.38], [b, t, -0.36], M.ROOF); }
  const pos: [number, number][] = [[0.33, 0.28], [0.33, 0.1], [0.33, -0.08], [0.33, -0.26], [0.33, -0.4]]; for (let i = 0; i < lv; i++) { const [x, z] = pos[i], H = 0.72 + ((i * 5 + v) % 3) * 0.09 + lv * 0.03; g.lathe(x, z, [[0.065, 0.02], [0.062, 0.1], [0.036, H - 0.04], [0.05, H - 0.03], [0.05, H], [0.02, H]], [M.STONE, M.BRICK, M.STONE, M.STACKTOP, M.STACKTOP], 9); }
  if (lv >= 4) { g.lathe(-0.28, -0.24, [[0.12, h], [0.12, h + 0.42], [0.001, h + 0.52]], [M.GLASS, M.ROOF], 12); }
}
export const stacks = (lv: number, v: number) => Array.from({ length: lv }, (_, i) => [0.33, 0.72 + ((i * 5 + v) % 3) * 0.09 + lv * 0.03, [0.28, 0.1, -0.08, -0.26, -0.4][i]] as V3);
function tower(g: Mesh, lv: number, v: number) { // slender, stepped, always ends in a spire
  const H = 0.55 + lv * 0.36; g.block(-0.36, -0.36, 0.36, 0.36, 0.02, 0.1, M.STONE); g.walls(-0.3, -0.3, 0.3, 0.3, 0.1, 0.3, M.ARCADE); g.cornice(-0.3, -0.3, 0.3, 0.3, 0.3);
  let r = 0.235, y = 0.33; const steps = Math.min(4, lv); for (let i = 0; i < steps; i++) { const t = 0.33 + (H - 0.33) * ((i + 1) / steps); g.walls(-r, -r, r, r, y, t, M.WALL); g.cornice(-r, -r, r, r, t, 0.018, 0.028); if (i < steps - 1) for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.lathe(a * (r - 0.03), b * (r - 0.03), [[0.02, t], [0.001, t + 0.14]], M.SOLID, 5); y = t + 0.028; r -= 0.03; }
  r += 0.02; const k = r * 0.72; g.quad([-k, y - 0.32, r + 0.028], [k, y - 0.32, r + 0.028], [k, y - 0.32 + k * 2, r + 0.028], [-k, y - 0.32 + k * 2, r + 0.028], M.CLOCK); g.quad([r + 0.028, y - 0.32, k], [r + 0.028, y - 0.32, -k], [r + 0.028, y - 0.32 + k * 2, -k], [r + 0.028, y - 0.32 + k * 2, k], M.CLOCK);
  if (v === 1) { g.dome(0, y, 0, r, M.ROOF, 1.2); g.lathe(0, 0, [[0.025, y + r * 1.1], [0.001, y + r + 0.42]], M.SOLID, 6); } else g.frustum(-r, -r, r, r, y, 0.36 + lv * 0.03, r - 0.004); g.flag(0, y + 0.3 + (v === 1 ? 0.1 : lv * 0.03), 0, 0.3);
}
const R = (s: number) => () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296);
export function hamlet(v: number, n: number): Mesh { // the ordinary town on lots nobody owns; more people, more roofs
  const g = new Mesh(), r = R(v * 977 + n * 31 + 5); g.top(-0.47, -0.47, 0.47, 0.47, 0.012, M.PAVE);
  const cells = [[-0.24, -0.24], [0.2, -0.22], [-0.22, 0.2], [0.22, 0.22], [0, 0]]; for (let i = 0; i < n; i++) { const [cx, cz] = cells[i], w = 0.09 + r() * 0.06, d = 0.08 + r() * 0.05, h = 0.09 + r() * 0.08; const f = r() > 0.5; g.walls(cx - w, cz - d, cx + w, cz + d, 0.012, h, M.HOUSEWALL); g.gable(cx - w, cz - d, cx + w, cz + d, h, 0.09, f, M.HOUSEWALL, 0.01); }
  for (let i = n; i < 5; i++) if (r() > 0.45) g.tree(cells[i][0] + r() * 0.1, cells[i][1], 0.6 + r() * 0.4); return g;
}
export function park(v: number): Mesh { const g = new Mesh(), r = R(v * 71 + 9); g.top(-0.49, -0.49, 0.49, 0.49, 0.014, M.PAVE); for (let i = 0; i < 11; i++) { const a = i * 0.571 + r() * 0.3, q = 0.24 + r() * 0.17; g.tree(Math.cos(a) * q, Math.sin(a) * q, 0.9 + r() * 0.6); } g.lathe(0, 0, [[0.1, 0.014], [0.1, 0.05], [0.02, 0.05], [0.02, 0.16], [0.05, 0.18]], M.STONE, 12); return g; }
export function pond(): Mesh { const g = new Mesh(); g.top(-0.5, -0.5, 0.5, 0.5, 0.006, M.POND); g.lathe(0.12, -0.1, [[0.001, 0.02], [0.05, 0.03], [0.001, 0.034]], M.SOLID, 8); return g; }
export function sea(): Mesh { const g = new Mesh(); g.quad([-30, -0.12, 30], [30, -0.12, 30], [30, -0.12, -30], [-30, -0.12, -30], M.SEA); return g; }
export function surroundings(): Mesh { // the quay, the old town behind, a cathedral, a bridge, hills
  const g = new Mesh(), r = R(4242); g.walls(-4.25, -4.25, 4.25, 4.25, -0.12, 0, M.BRICK); g.top(-4.25, -4.25, 4.25, 4.25, 0, M.PAVE);
  g.walls(-9.6, -9.6, 4.25, -4.24, -0.12, -0.004, M.BRICK); g.top(-9.6, -9.6, 4.25, -4.24, -0.004, M.PAVE); g.walls(-9.6, -4.25, -4.24, 4.25, -0.12, -0.004, M.BRICK); g.top(-9.6, -4.25, -4.24, 4.25, -0.004, M.PAVE);
  const house = (x: number, z: number) => { const w = 0.13 + r() * 0.12, d = 0.12 + r() * 0.1, h = 0.12 + r() * 0.22; g.walls(x - w, z - d, x + w, z + d, 0, h, M.HOUSEWALL); g.gable(x - w, z - d, x + w, z + d, h, 0.12 + r() * 0.05, r() > 0.5, M.HOUSEWALL, 0.012); };
  for (let i = 0; i < 26; i++) for (let j = 0; j < 7; j++) { const x = 3.9 - i * 0.52, z = -4.75 - j * 0.58; if (r() > 0.2 && Math.hypot(x + 1, z + 7) > 1.05) house(x + r() * 0.12, z + r() * 0.14); }
  for (let i = 0; i < 16; i++) for (let j = 0; j < 7; j++) { const z = 3.8 - i * 0.52, x = -4.75 - j * 0.58; if (r() > 0.2 && Math.hypot(x + 7, z + 1) > 1.05) house(x + r() * 0.12, z + r() * 0.14); }
  { const x = -1, z = -7; g.walls(x - 0.3, z - 0.9, x + 0.3, z + 0.7, 0, 0.72, M.ARCADE); g.gable(x - 0.3, z - 0.9, x + 0.3, z + 0.7, 0.72, 0.4, false, M.STONE); for (const s of [-1, 1]) { g.walls(x + s * 0.34 - 0.15, z + 0.6, x + s * 0.34 + 0.15, z + 0.9, 0, 1.35, M.WALL); g.cornice(x + s * 0.34 - 0.15, z + 0.6, x + s * 0.34 + 0.15, z + 0.9, 1.35); g.frustum(x + s * 0.34 - 0.15, z + 0.6, x + s * 0.34 + 0.15, z + 0.9, 1.38, 0.95, 0.148); } }
  { const x = -7, z = -1; g.walls(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0, 0.5, M.ARCADE); g.cornice(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0.5); g.lathe(x, z, [[0.45, 0.53], [0.45, 0.95]], M.ARCADE, 24); g.lathe(x, z, [[0.49, 0.95], [0.49, 1]], M.STONE, 24); g.dome(x, 1, z, 0.46, M.ROOF, 1.25, 24); g.lathe(x, z, [[0.09, 1.55], [0.09, 1.72], [0.001, 2.05]], [M.WALL, M.ROOF], 10); }
  { const bz = -6; for (const x of [6.2, 9.4]) { for (const s of [-0.17, 0.17]) g.block(x - 0.09, bz + s - 0.06, x + 0.09, bz + s + 0.06, -0.12, 1.5, M.BRICK); g.block(x - 0.1, bz - 0.24, x + 0.1, bz + 0.24, 1.32, 1.5, M.STONE); } g.block(4.2, bz - 0.13, 16, bz + 0.13, 0.3, 0.36, M.STONE);
    const cab = (xa: number, xb: number, ya: number, yb: number, sag: number) => { const n = 12; for (let i = 0; i < n; i++) { const f = i / n, q = (i + 1) / n; const Y = (t: number) => ya + (yb - ya) * t - sag * 4 * t * (1 - t); const xs = xa + (xb - xa) * f, xe = xa + (xb - xa) * q; g.quad([xs, Y(f), bz + 0.14], [xe, Y(q), bz + 0.14], [xe, Y(q) + 0.025, bz + 0.14], [xs, Y(f) + 0.025, bz + 0.14], M.SOLID, true); g.quad([xs, 0.35, bz + 0.14], [xs + 0.014, 0.35, bz + 0.14], [xs + 0.014, Y(f), bz + 0.14], [xs, Y(f), bz + 0.14], M.SOLID, true); } };
    cab(4.3, 6.2, 0.4, 1.45, 0.2); cab(6.2, 9.4, 1.45, 1.45, 0.95); cab(9.4, 15, 1.45, 0.4, 0.5); }
  const hill = (x: number, z: number, rr: number, h: number) => { const p: [number, number][] = []; for (let i = 0; i <= 7; i++) { const t = i / 7; p.push([Math.max(0.01, rr * (1 - t)), -0.1 + h * (1 - Math.cos(t * Math.PI)) / 2]); } g.lathe(x, z, p, M.HILL, 28); };
  const H2 = (back: number, side: number, r: number, h: number) => hill(-0.7071 * back + 0.7071 * side, -0.7071 * back - 0.7071 * side, r, h); H2(13, -9, 4.2, 1.5); H2(13.5, 9.5, 4.6, 1.7); H2(12.6, -4.6, 3, 0.75); H2(12.8, 4.4, 3.2, 0.9); H2(14, -14, 5, 2); H2(14, 15, 5, 1.9); return g;
}
export function ship(): Mesh { const g = new Mesh(); const Y = -0.12; g.quad([-0.62, Y, 0.09], [0.55, Y, 0.09], [0.7, 0.03, 0.12], [-0.68, 0.03, 0.12], M.BRICK); g.quad([0.55, Y, 0.09], [0.55, Y, -0.09], [0.7, 0.03, -0.12], [0.7, 0.03, 0.12], M.BRICK); g.quad([0.55, Y, -0.09], [-0.62, Y, -0.09], [-0.68, 0.03, -0.12], [0.7, 0.03, -0.12], M.BRICK); g.top(-0.68, -0.12, 0.7, 0.12, 0.03, M.STONE); g.block(-0.3, -0.07, 0.34, 0.07, 0.03, 0.15, M.WALL); for (const x of [-0.12, 0.14]) g.lathe(x, 0, [[0.045, 0.15], [0.042, 0.42]], M.BRICK, 9); for (const x of [-0.5, 0.52]) g.lathe(x, 0, [[0.012, 0], [0.004, 0.7]], M.SOLID, 5); return g; }
export function balloon(): Mesh { const g = new Mesh(); g.lathe(0, 0, [[0.05, 0.1], [0.2, 0.32], [0.27, 0.52], [0.24, 0.72], [0.13, 0.84], [0.001, 0.88]], M.BALLOON, 18); g.block(-0.05, -0.05, 0.05, 0.05, -0.08, 0, M.BRICK); for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.walls(a * 0.045 - 0.004, b * 0.045 - 0.004, a * 0.045 + 0.004, b * 0.045 + 0.004, 0, 0.13, M.SOLID); return g; }
export function puff(): Mesh { const g = new Mesh(); g.ball(0, 0, 0, 1, M.SMOKE, 9); return g; }
