// Every building is drawn from plain faces that carry their own ruler (uv in world units),
// so the shader can lay burin lines along the masonry instead of across the screen.
export const M = { WALL: 0, ROOF: 1, STONE: 2, ARCADE: 3, AWNING: 4, SMOKE: 5, PLATE: 6, POND: 7, LEAF: 8, BRICK: 9, SOLID: 10, CLOCK: 11, PAVE: 12, SEA: 13, HILL: 14, GLASS: 15, BALLOON: 16, HOUSEWALL: 17, STACKTOP: 18, TEXT: 19, DASH: 20, FLAME: 21, COIN: 22, ROAD: 23 };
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

// plots are 1 x 1, centred on the origin; buildings keep inside 0.44. Fronts face +z and +x, where the reader stands.
export function plate(g: Mesh) { g.top(-0.46, -0.46, 0.46, 0.46, 0.02, M.PLATE); g.walls(-0.46, -0.46, 0.46, 0.46, 0, 0.02, M.STONE); }
export const TOP_TIER = 24; // taller than this only stretches
const up = (t: number) => t ** 0.87; // height bought by a tier: generous early, never stops
const skirt = (g: Mesh, x: number, z: number, r: number, y: number, o = 0.1, drop = 0.07, seg = 12) => g.lathe(x, z, [[r + o, y - drop], [r, y]], M.AWNING, seg);
const spike = (g: Mesh, x: number, y: number, z: number, h: number, r = 0.012) => g.lathe(x, z, [[r, y], [0.001, y + h]], M.SOLID, 5);
const awnZ = (g: Mesh, x0: number, x1: number, z: number, y: number, o = 0.09) => g.quad([x0, y - 0.06, z + o], [x1, y - 0.06, z + o], [x1, y, z], [x0, y, z], M.AWNING);
const awnX = (g: Mesh, z0: number, z1: number, x: number, y: number, o = 0.09) => g.quad([x + o, y - 0.06, z1], [x + o, y - 0.06, z0], [x, y, z0], [x, y, z1], M.AWNING);
const column = (g: Mesh, x: number, z: number, y: number, h: number, r = 0.022) => g.lathe(x, z, [[r * 1.35, y], [r * 1.35, y + 0.015], [r, y + 0.02], [r * 0.85, y + h - 0.02], [r * 1.4, y + h]], M.STONE, 8);
const statue = (g: Mesh, x: number, y: number, z: number, s = 1) => { g.lathe(x, z, [[0.022 * s, y], [0.018 * s, y + 0.02 * s], [0.02 * s, y + 0.05 * s], [0.008 * s, y + 0.085 * s]], M.SOLID, 6); g.ball(x, y + 0.1 * s, z, 0.014 * s, M.SOLID, 6); };
const turret = (g: Mesh, x: number, z: number, r: number, y0: number, y1: number, cone: number, m = M.HOUSEWALL) => { g.lathe(x, z, [[r, y0], [r, y1]], m, 12); g.lathe(x, z, [[r + 0.018, y1], [r + 0.018, y1 + 0.02]], M.STONE, 12); g.lathe(x, z, [[r + 0.014, y1 + 0.02], [r * 0.45, y1 + cone * 0.55], [0.001, y1 + cone]], M.ROOF, 12); };
export interface Built { mesh: Mesh; top: number; vents: V3[]; kind: 'smoke' | 'steam' | '' }
export function building(type: number, tier: number, v: number): Built {
  const g = new Mesh(); plate(g); const t = Math.min(tier, TOP_TIER); const vents: V3[] = [];
  [kiosk, homes, cafe, works, market, theatre, depot, hotel, tower][type](g, t, v, vents);
  let top = 0; for (let i = 1; i < g.d.length; i += STRIDE) if (g.d[i] > top) top = g.d[i]; return { mesh: g, top, vents, kind: type === 3 ? 'smoke' : type === 2 ? 'steam' : '' };
}
type Draw = (g: Mesh, t: number, v: number, vents: V3[]) => void;
const kiosk: Draw = (g, t) => { // an eight-sided bandstand under a striped skirt and an onion roof; it stacks up like a pagoda
  const n = 1 + Math.min(9, Math.floor((t + 1) / 2.5)); let r = 0.19 + Math.min(t, 8) * 0.011, y = 0.02; g.lathe(0, 0, [[r + 0.07, 0.02], [r + 0.07, 0.05]], M.STONE, 8); g.lathe(0, 0, [[r + 0.07, 0.05], [0.01, 0.05]], M.STONE, 8); y = 0.05;
  for (let i = 0; i < n; i++) { const h = i ? 0.15 : 0.2; g.lathe(0, 0, [[r, y], [r, y + h]], M.ARCADE, 8); skirt(g, 0, 0, r * 0.98, y + h + 0.05, 0.11, 0.085, 8); y += h + 0.05; r *= 0.89; }
  g.lathe(0, 0, [[r * 1.05, y - 0.02], [r * 1.25, y + 0.05], [r * 0.95, y + 0.13], [r * 0.3, y + 0.2], [0.001, y + 0.3]], M.ROOF, 12); g.flag(0, y + 0.24, 0, 0.17);
  const c: [number, number][] = [[0.34, 0.34], [-0.34, 0.34], [0.34, -0.34], [-0.34, -0.34]]; c.forEach(([x, z], i) => { if (i < Math.floor((t + 1) / 1.5)) { g.walls(x - 0.06, z - 0.06, x + 0.06, z + 0.06, 0.02, 0.13, M.STONE); g.frustum(x - 0.095, z - 0.095, x + 0.095, z + 0.095, 0.12, 0.1, 0.09, M.AWNING); spike(g, x, 0.2, z, 0.07, 0.008); } else g.tree(x, z, 0.75); });
};
const homes: Draw = (g, t, v) => { // steep gables and chimney pots in rows, growing into tall stepped mansions
  const row = (z0: number, z1: number, n: number, h: number, step: boolean, xa = -0.42, xb = 0.42) => { const w = (xb - xa) / n; for (let i = 0; i < n; i++) { const x0 = xa + i * w, x1 = x0 + w - 0.008, hh = h * (1 + (((i * 5 + v * 3 + (z0 > 0 ? 1 : 0)) % 3) - 1) * 0.06), gh = Math.min(0.2, w * 0.95); g.walls(x0, z0, x1, z1, 0.02, hh, M.HOUSEWALL); g.gable(x0, z0, x1, z1, hh, gh, false, M.HOUSEWALL, 0.01);
      if (step) { const m = (x0 + x1) / 2, q = (x1 - x0) / 2; for (const [f, k] of [[0.98, 0.3], [0.68, 0.62], [0.36, 0.95]]) g.block(m - q * f, z1 - 0.01, m + q * f, z1 + 0.014, hh - 0.02, hh + gh * k, M.STONE); }
      if ((i + v) % 2 === 0) g.block(x0 + w * 0.7, (z0 + z1) / 2 - 0.03, x0 + w * 0.7 + 0.045, (z0 + z1) / 2 + 0.03, hh, hh + gh + 0.09, M.BRICK, M.STACKTOP); } };
  const hb = 0.21 + 0.125 * up(t), hf = 0.17 + 0.062 * up(t); if (t === 0) { row(-0.3, 0.04, 3, 0.2, false); g.tree(-0.3, 0.29); g.tree(0, 0.32, 0.8); g.tree(0.29, 0.28, 0.95); return; }
  row(-0.42, -0.08, t > 7 ? 3 : 4, hb, t > 3); if (t < 3) row(0.12, 0.4, 4, hf, false); else { row(0.14, 0.42, 3, hf, false, -0.42, 0.14); g.walls(0.2, -0.08, 0.42, 0.3, 0.02, hb * 0.78, M.HOUSEWALL); g.gable(0.2, -0.1, 0.42, 0.3, hb * 0.78, 0.17, false, M.HOUSEWALL, 0.01); }
  if (t > 4) turret(g, 0.34, 0.33, 0.085, 0.02, hb * 0.95, 0.28); if (t > 8) turret(g, -0.36, -0.08, 0.08, 0.02, hb * 1.16, 0.34); if (t > 12) { g.block(-0.12, -0.36, 0.12, -0.12, hb, hb * 1.28, M.HOUSEWALL); g.frustum(-0.13, -0.37, 0.13, -0.11, hb * 1.28, 0.3, 0.12); g.flag(0, hb * 1.28 + 0.28, -0.24); }
};
const cafe: Draw = (g, t, _v, vents) => { // a round corner house, parasols on the pavement, a great cup steaming on the roof
  const h = 0.25 + 0.105 * up(t), r = 0.215; g.walls(-0.42, -0.4, 0.06, 0.1, 0.02, 0.2, M.ARCADE); g.walls(-0.42, -0.4, 0.06, 0.1, 0.2, h, M.WALL); g.cornice(-0.42, -0.4, 0.06, 0.1, h); g.frustum(-0.42, -0.4, 0.06, 0.1, h + 0.03, 0.1, 0.1); awnZ(g, -0.41, -0.12, 0.1, 0.19); g.walls(0.06, -0.4, 0.3, -0.05, 0.02, h * 0.8, M.WALL); g.cornice(0.06, -0.4, 0.3, -0.05, h * 0.8); awnX(g, -0.39, -0.14, 0.3, 0.19);
  const H = h + 0.08; g.lathe(0.06, 0.06, [[r, 0.02], [r, 0.2]], M.ARCADE, 16); g.lathe(0.06, 0.06, [[r, 0.2], [r, H]], M.WALL, 16); skirt(g, 0.06, 0.06, r, 0.2, 0.11, 0.07, 16); for (let i = 1; i <= Math.min(6, Math.floor(t / 2)); i++) { const y = 0.2 + ((H - 0.2) * i) / (Math.min(6, Math.floor(t / 2)) + 1); g.lathe(0.06, 0.06, [[r + 0.035, y], [r + 0.035, y + 0.022]], M.STONE, 16); }
  g.lathe(0.06, 0.06, [[r + 0.03, H], [r + 0.03, H + 0.03], [0.02, H + 0.03]], M.STONE, 16); let y = H + 0.03; if (t > 5) { g.lathe(0.06, 0.06, [[0.15, y], [0.15, y + 0.12]], M.ARCADE, 14); g.lathe(0.06, 0.06, [[0.18, y + 0.12], [0.18, y + 0.14], [0.02, y + 0.14]], M.STONE, 14); y += 0.14; }
  const k = 1 + Math.min(0.35, t * 0.03); g.lathe(0.06, 0.06, [[0.05, y], [0.19 * k, y + 0.025], [0.19 * k, y + 0.035]], M.STONE, 18); g.lathe(0.06, 0.06, [[0.06 * k, y + 0.035], [0.1 * k, y + 0.07], [0.135 * k, y + 0.15 * k], [0.14 * k, y + 0.19 * k]], M.ROOF, 18); g.lathe(0.06, 0.06, [[0.14 * k, y + 0.19 * k], [0.115 * k, y + 0.19 * k]], M.STONE, 18); g.lathe(0.06, 0.06, [[0.115 * k, y + 0.185 * k], [0.001, y + 0.185 * k]], M.SOLID, 18);
  for (const [a, b, c, d] of [[0.19, 0.27, 0.13, 0.16], [0.24, 0.27, 0.07, 0.16], [0.17, 0.27, 0.05, 0.08]]) g.block(0.06 + a * k, 0.045, 0.06 + b * k, 0.075, y + c * k, y + d * k, M.SOLID, M.SOLID); vents.push([0.06, y + 0.2 * k, 0.06]);
  const p: [number, number][] = [[-0.33, 0.33], [-0.1, 0.38], [0.36, 0.33], [0.4, 0.04]]; p.slice(0, 2 + Math.min(2, t)).forEach(([x, z]) => { g.lathe(x, z, [[0.008, 0.02], [0.008, 0.16]], M.SOLID, 5); g.lathe(x, z, [[0.1, 0.12], [0.001, 0.19]], M.AWNING, 10); g.lathe(x, z, [[0.045, 0.06], [0.001, 0.06]], M.STONE, 8); });
};
const works: Draw = (g, t, v, vents) => { // saw-tooth sheds under tall brick chimneys, more of them every tier or two
  const h = 0.2 + 0.045 * up(t), n = t > 2 ? 4 : 3, x0 = -0.44, x1 = 0.24, w = (x1 - x0) / n, z0 = -0.24, z1 = 0.42; g.walls(x0, z0, x1, z1, 0.02, h, M.BRICK);
  for (let i = 0; i < n; i++) { const a = x0 + i * w, b = a + w, q = h + 0.15; g.quad([a, h, z1], [b, h, z1], [b, q, z1], [a, h + 0.001, z1], M.BRICK); g.quad([b, h, z1], [b, h, z0], [b, q, z0], [b, q, z1], M.GLASS); g.quad([a, h, z0], [a, h, z1], [b, q, z1], [b, q, z0], M.ROOF); }
  g.block(-0.1, z1 - 0.01, 0.06, z1 + 0.02, 0.02, 0.17, M.SOLID, M.STONE); const pos: [number, number][] = [[0.35, 0.3], [-0.3, -0.35], [0.35, 0.06], [0.02, -0.35], [0.35, -0.16], [0.3, -0.37], [-0.14, -0.35]]; const c = 1 + Math.min(6, Math.floor((t + 1) * 0.6)); for (let i = 0; i < c; i++) { const [x, z] = pos[i], H = 0.66 + 0.105 * up(t) + ((i * 5 + v) % 3) * 0.1; const r = 0.062; g.block(x - 0.07, z - 0.07, x + 0.07, z + 0.07, 0.02, 0.12, M.BRICK); g.lathe(x, z, [[r, 0.12], [0.036, H - 0.06], [0.052, H - 0.045], [0.052, H], [0.03, H]], [M.BRICK, M.STONE, M.STACKTOP, M.STACKTOP], 10); vents.push([x, H, z]); }
  if (t > 3) { g.lathe(-0.27, -0.1, [[0.13, h], [0.13, h + 0.26 + t * 0.02]], M.GLASS, 14); g.lathe(-0.27, -0.1, [[0.14, h + 0.26 + t * 0.02], [0.14, h + 0.29 + t * 0.02], [0.001, h + 0.36 + t * 0.02]], [M.STONE, M.ROOF], 14); } if (t > 6) { g.block(-0.12, -0.2, 0.2, 0.05, h, h + 0.32 + t * 0.03, M.BRICK); g.gable(-0.12, -0.2, 0.2, 0.05, h + 0.32 + t * 0.03, 0.12, true, M.BRICK); }
  if (t > 10) { const H = 0.75 + 0.05 * up(t); g.lathe(-0.27, 0.22, [[0.15, h], [0.1, h + (H - h) * 0.7], [0.12, H], [0.1, H]], [M.BRICK, M.STONE, M.STACKTOP], 16); vents.push([-0.27, H, 0.22]); }
};
const market: Draw = (g, t) => { // iron and glass: arcades below, barrel vaults above, then domes and a clock
  const h = 0.22 + 0.045 * up(t), V = 0.2 + 0.03 * up(t); g.walls(-0.44, -0.42, 0.44, 0.4, 0.02, h, M.ARCADE); g.cornice(-0.44, -0.42, 0.44, 0.4, h, 0.01, 0.02); g.top(-0.44, -0.42, 0.44, 0.4, h + 0.02, M.STONE); awnZ(g, -0.43, -0.16, 0.4, 0.16); awnZ(g, 0.16, 0.43, 0.4, 0.16); awnX(g, -0.4, 0.38, 0.44, 0.16, 0.05);
  const y = h + 0.02; if (t < 2) g.vault(-0.42, -0.4, 0.42, 0.4, y, V * 1.15, M.GLASS); else { g.vault(-0.43, -0.4, -0.15, 0.39, y, V * 0.62, M.GLASS); g.vault(0.15, -0.4, 0.43, 0.39, y, V * 0.62, M.GLASS); g.walls(-0.15, -0.41, 0.15, 0.41, y, y + V * 0.55, M.ARCADE); g.vault(-0.16, -0.42, 0.16, 0.42, y + V * 0.55, V * 0.8, M.GLASS); }
  const c: [number, number][] = [[0.37, 0.33], [-0.37, 0.33], [0.37, -0.35], [-0.37, -0.35]]; for (let i = 0; i < Math.min(4, Math.floor(t / 1.5) + (t ? 1 : 0)); i++) { const [x, z] = c[i], q = h + 0.1 + 0.05 * up(t); g.lathe(x, z, [[0.075, h], [0.075, q]], M.ARCADE, 10); g.dome(x, q, z, 0.09, M.ROOF, 1.3, 12); spike(g, x, q + 0.11, z, 0.12); }
  if (t > 3) { const b = y + V * 1.05, D = 0.1 + 0.055 * up(t); g.lathe(0, -0.02, [[0.21, b], [0.21, b + D]], M.ARCADE, 18); g.lathe(0, -0.02, [[0.23, b + D], [0.23, b + D + 0.025]], M.STONE, 18); g.dome(0, b + D + 0.025, -0.02, 0.21, M.GLASS, 1.05, 18); g.lathe(0, -0.02, [[0.05, b + D + 0.22], [0.05, b + D + 0.32], [0.001, b + D + 0.42]], [M.STONE, M.ROOF], 8); g.flag(0, b + D + 0.38, -0.02, 0.2); } else g.flag(0, y + V * (t < 2 ? 1.12 : 1.32), 0.3, 0.22);
  if (t > 7) { const H = h + 0.55 + 0.1 * up(t); g.block(-0.1, 0.3, 0.1, 0.45, 0.02, H, M.WALL); g.quad([-0.075, H - 0.18, 0.455], [0.075, H - 0.18, 0.455], [0.075, H - 0.03, 0.455], [-0.075, H - 0.03, 0.455], M.CLOCK); g.frustum(-0.11, 0.29, 0.11, 0.46, H, 0.3, 0.084); }
};
const theatre: Draw = (g, t, v) => { // a temple front with columns, a green dome behind, statues along the roof
  const h = 0.27 + 0.05 * up(t), b = 0.07; for (let i = 0; i < 3; i++) g.block(-0.42 + i * 0.02, -0.42, 0.42 - i * 0.02, 0.45 - i * 0.035, 0.02 + i * 0.017, 0.037 + i * 0.017, M.STONE); g.walls(-0.38, -0.4, 0.38, 0.22, b, b + h, M.ARCADE); g.cornice(-0.38, -0.4, 0.38, 0.22, b + h); g.top(-0.38, -0.4, 0.38, 0.22, b + h + 0.03, M.STONE);
  const n = t > 4 ? 7 : 5, pw = 0.27 + Math.min(0.06, t * 0.01); for (let i = 0; i < n; i++) column(g, -pw + (i * 2 * pw) / (n - 1), 0.34, b, h, 0.024); g.block(-pw - 0.04, 0.2, pw + 0.04, 0.38, b + h, b + h + 0.045, M.STONE); g.gable(-pw - 0.04, 0.18, pw + 0.04, 0.38, b + h + 0.045, 0.13, false, M.STONE, 0.012); for (const x of [-pw - 0.02, 0, pw + 0.02]) statue(g, x, b + h + (x ? 0.05 : 0.17), 0.37, 1.1);
  const r = 0.2 + Math.min(0.07, t * 0.01), y = b + h + 0.03, D = 0.06 + 0.075 * up(t), z = -0.1; g.lathe(0, z, [[r, y], [r, y + D]], M.ARCADE, 20); g.lathe(0, z, [[r + 0.025, y + D], [r + 0.025, y + D + 0.025]], M.STONE, 20); g.dome(0, y + D + 0.025, z, r, M.ROOF, 1.05, 20); const q = y + D + r * 1.05; g.lathe(0, z, [[0.045, q], [0.045, q + 0.08], [0.06, q + 0.08], [0.001, q + 0.17]], [M.ARCADE, M.STONE, M.ROOF], 10); statue(g, 0, q + 0.14, z, 1.6);
  if (t > 2) for (const s of [-1, 1]) { const H = b + h + 0.08 + 0.04 * up(t); g.walls(s * 0.33 - 0.09, 0.06, s * 0.33 + 0.09, 0.24, b, H, M.WALL); g.cornice(s * 0.33 - 0.09, 0.06, s * 0.33 + 0.09, 0.24, H, 0.012, 0.02); g.dome(s * 0.33, H + 0.02, 0.15, 0.085, M.ROOF, 1.25, 12); spike(g, s * 0.33, H + 0.11, 0.15, 0.12); }
  if (t > 6) for (const s of [-1, 1]) turret(g, s * 0.34, -0.33, 0.075, b, b + h + 0.32 + 0.085 * up(t), 0.24, M.WALL); if (t > 9) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) statue(g, s * 0.36, b + h + 0.03, -0.24 + i * 0.09, 0.9); if (v) g.flag(0.36, b + h + 0.05, 0.36, 0.2);
};
const depot: Draw = (g) => { // a train shed, a crane and crates
  g.walls(-0.44, -0.4, 0.06, 0.34, 0.02, 0.2, M.BRICK); g.vault(-0.45, -0.41, 0.07, 0.35, 0.2, 0.24, M.ROOF); g.block(-0.3, 0.335, -0.08, 0.36, 0.02, 0.2, M.SOLID, M.STONE); g.block(-0.24, -0.38, -0.14, 0.28, 0.42, 0.5, M.GLASS);
  for (const z of [-0.3, -0.12, 0.06]) awnX(g, z - 0.06, z + 0.06, 0.06, 0.2, 0.07); for (const [x, z, y] of [[0.2, 0.3, 0], [0.31, 0.3, 0], [0.25, 0.3, 0.09], [0.36, 0.17, 0], [0.18, 0.4, 0]]) g.block(x - 0.05, z - 0.045, x + 0.05, z + 0.045, 0.02 + y, 0.105 + y, M.HOUSEWALL, M.STONE);
  const x = 0.28, z = -0.16; g.block(x - 0.08, z - 0.08, x + 0.08, z + 0.08, 0.02, 0.14, M.BRICK); for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.quad([x + a * 0.06 - 0.008, 0.14, z + b * 0.06], [x + a * 0.06 + 0.008, 0.14, z + b * 0.06], [x + a * 0.025 + 0.008, 0.72, z + b * 0.025], [x + a * 0.025 - 0.008, 0.72, z + b * 0.025], M.SOLID); g.block(x - 0.05, z - 0.05, x + 0.05, z + 0.05, 0.6, 0.72, M.HOUSEWALL); g.frustum(x - 0.06, z - 0.06, x + 0.06, z + 0.06, 0.72, 0.08, 0.055);
  g.quad([x, 0.6, z + 0.04], [x, 0.63, z + 0.04], [x, 0.9, z + 0.5], [x, 0.87, z + 0.5], M.SOLID, true); g.quad([x + 0.012, 0.63, z + 0.04], [x + 0.012, 0.6, z + 0.04], [x + 0.012, 0.87, z + 0.5], [x + 0.012, 0.9, z + 0.5], M.SOLID, true); g.walls(x - 0.004, z + 0.485, x + 0.004, z + 0.493, 0.4, 0.88, M.SOLID); g.block(x - 0.045, z + 0.445, x + 0.045, z + 0.535, 0.31, 0.4, M.HOUSEWALL, M.STONE); g.flag(-0.19, 0.5, -0.3, 0.2);
};
const hotel: Draw = (g, t, v) => { // the grand front: floor on floor of windows under a slate mansard, a cone at every corner
  const h = 0.5 + 0.2 * up(t), z0 = -0.38, z1 = 0.12; g.block(-0.42, z0 - 0.02, 0.42, z1 + 0.02, 0.02, 0.07, M.STONE); g.walls(-0.38, z0, 0.38, z1, 0.07, 0.24, M.ARCADE); g.walls(-0.38, z0, 0.38, z1, 0.24, h, M.WALL); const c = 1 + Math.floor(t / 3); for (let i = 0; i <= c; i++) g.cornice(-0.38, z0, 0.38, z1, 0.24 + ((h - 0.24) * i) / c, i === c ? 0.03 : 0.012, i === c ? 0.03 : 0.014);
  const m = 0.17 + Math.min(0.12, t * 0.012); g.frustum(-0.39, z0 - 0.01, 0.39, z1 + 0.01, h + 0.03, m, 0.075); for (let i = 0; i < 5; i++) { const x = -0.26 + i * 0.13; g.block(x - 0.028, z1 - 0.06, x + 0.028, z1 - 0.005, h + 0.05, h + 0.13, M.SOLID, M.STONE); }
  const e = 0.12 + Math.min(0.1, t * 0.01); g.walls(-e, z1, e, 0.3, 0.07, h + 0.06, M.WALL); g.cornice(-e, z1, e, 0.3, h + 0.06, 0.02, 0.03); g.frustum(-e - 0.01, z1 - 0.1, e + 0.01, 0.31, h + 0.09, m + 0.12, e * 0.8); g.flag(0, h + m + 0.19, 0.14, 0.26); g.block(-0.1, 0.3, 0.1, 0.42, 0.17, 0.19, M.STONE); awnZ(g, -0.12, 0.12, 0.4, 0.19, 0.05); for (const x of [-0.09, 0.09]) column(g, x, 0.41, 0.02, 0.15, 0.012);
  for (const [x, z] of [[0.38, z1], [-0.38, z1], [0.38, z0], [-0.38, z0]]) turret(g, x, z, 0.062, 0.07, h + 0.05, 0.27 + t * 0.012, M.WALL); g.tree(-0.32, 0.34, 0.8); g.tree(0.32, 0.34, 0.8);
  if (t > 5) { const H = h + m + 0.1 + 0.05 * up(t); g.block(-0.17, -0.27, 0.17, -0.02, h, H, M.WALL); g.cornice(-0.17, -0.27, 0.17, -0.02, H); g.frustum(-0.18, -0.28, 0.18, -0.01, H + 0.03, 0.2, 0.12); spike(g, v ? 0.08 : -0.08, H + 0.2, -0.14, 0.3); }
};
const tower: Draw = (g, t, v) => { // slender and stepped, a clock below the crown, always a spire
  const H = 1.0 + 0.44 * up(t), base = 0.36; g.block(-0.42, -0.42, 0.42, 0.42, 0.02, 0.06, M.STONE); g.walls(-base, -base, base, base, 0.06, 0.28, M.ARCADE); g.cornice(-base, -base, base, base, 0.28); g.top(-base, -base, base, base, 0.31, M.STONE); const n = 2 + Math.min(4, Math.floor(t / 2)); let r = 0.27, y = 0.31; const cut = 0.13 / n;
  for (let i = 0; i < n; i++) { const q = 0.31 + (H - 0.31) * ((i + 1) / n) ** 0.86; g.walls(-r, -r, r, r, y, q, M.WALL); if (q - y > 0.42) for (const s of [-1, 1]) { g.block(s * r * 0.62 - 0.018, r, s * r * 0.62 + 0.018, r + 0.02, y, q, M.STONE); g.block(r, s * r * 0.62 - 0.018, r + 0.02, s * r * 0.62 + 0.018, y, q, M.STONE); } g.cornice(-r, -r, r, r, q, 0.02, 0.028); if (i < n - 1) for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) spike(g, a * (r - 0.025), q + 0.02, b * (r - 0.025), 0.15, 0.02); y = q + 0.028; r -= cut; }
  r += cut; const k = r * 0.78, o = r + 0.024, c = y - 0.08 - k * 2; g.quad([-k, c, o], [k, c, o], [k, c + k * 2, o], [-k, c + k * 2, o], M.CLOCK); g.quad([o, c, k], [o, c, -k], [o, c + k * 2, -k], [o, c + k * 2, k], M.CLOCK);
  if (t > 6) { g.walls(-r * 0.8, -r * 0.8, r * 0.8, r * 0.8, y, y + 0.2, M.ARCADE); g.cornice(-r * 0.8, -r * 0.8, r * 0.8, r * 0.8, y + 0.2, 0.02, 0.025); y += 0.225; r *= 0.82; } if (v) { g.dome(0, y, 0, r, M.ROOF, 1.25); g.lathe(0, 0, [[0.03, y + r * 1.15], [0.001, y + r + 0.45 + t * 0.03]], M.SOLID, 6); } else g.frustum(-r, -r, r, r, y, 0.4 + t * 0.035, r - 0.004); g.flag(0, y + (v ? 0.32 : 0.3), 0, 0.3);
};
// ---- things that come and go
export function frame(): Mesh { const g = new Mesh(), a = 0.5, b = 0.42, y = 0.045; g.quad([-a, y, a], [a, y, a], [a, y, b], [-a, y, b], M.DASH); g.quad([a, y, a], [a, y, -a], [b, y, -a], [b, y, a], M.DASH); g.quad([a, y, -a], [-a, y, -a], [-a, y, -b], [a, y, -b], M.DASH); g.quad([-a, y, -a], [-a, y, a], [-b, y, a], [-b, y, -a], M.DASH); return g; }
export function ring(): Mesh { const g = new Mesh(); g.lathe(0, 0, [[1, 0.03], [0.86, 0.03]], M.SOLID, 36); g.lathe(0, 0, [[0.8, 0.03], [0.76, 0.03]], M.SOLID, 36); return g; }
export function flame(): Mesh { const g = new Mesh(); g.lathe(0, 0, [[0.1, 0], [0.135, 0.09], [0.115, 0.2], [0.06, 0.34], [0.03, 0.5], [0.001, 0.74]], M.FLAME, 9); return g; }
export function scaffold(): Mesh { const g = new Mesh(), a = 0.43, p = 0.008; for (const s of [-a, 0, a]) for (const [x, z] of [[s, a], [a, s]]) g.walls(x - p, z - p, x + p, z + p, 0.02, 1, M.SOLID); for (let i = 1; i < 5; i++) { const y = i * 0.23; g.walls(-a, a - p, a, a + p, y, y + 0.014, M.SOLID); g.walls(a - p, -a, a + p, a, y, y + 0.014, M.SOLID); g.top(-a, a - 0.06, a, a + p, y, M.STONE); } return g; }
export function cart(): Mesh { const g = new Mesh(); g.block(-0.12, -0.07, 0.1, 0.07, 0.05, 0.19, M.SOLID, M.STONE); g.gable(-0.13, -0.08, 0.11, 0.08, 0.19, 0.08, true, M.SOLID); g.block(0.1, -0.05, 0.22, 0.05, 0.05, 0.13, M.SOLID, M.SOLID); for (const x of [-0.07, 0.09]) for (const s of [-0.08, 0.08]) g.ball(x, 0.05, s, 0.045, M.SOLID, 7); return g; }
export function coin(): Mesh { const g = new Mesh(), n = 18; for (const [z, s] of [[0.02, 1], [-0.02, -1]]) for (let i = 0; i < n; i++) { const a = (i / n) * 6.28318 * s, b = ((i + 1) / n) * 6.28318 * s; const N: V3 = [0, 0, s]; g.tri([0, 0, z], [Math.cos(a), Math.sin(a), z], [Math.cos(b), Math.sin(b), z], [N, N, N], [[0.5, 0.5], [0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2], [0.5 + Math.cos(b) / 2, 0.5 + Math.sin(b) / 2]], [1, 1], M.COIN); } return g; }
export function label(aspect: number): Mesh { const g = new Mesh(), w = aspect / 2; const n: V3 = [0, 1, 0]; g.tri([-w, 0, 0.5], [w, 0, 0.5], [w, 0, -0.5], [n, n, n], [[0, 1], [1, 1], [1, 0]], [1, 1], M.TEXT); g.tri([-w, 0, 0.5], [w, 0, -0.5], [-w, 0, -0.5], [n, n, n], [[0, 1], [1, 0], [0, 0]], [1, 1], M.TEXT); return g; }
// ---- the ground: two banks, the river, the streets that exist and the garden walls where one is missing
export const U = 0.68, F = 0.9, COLS = 12, ROWS = 10; export const px = (p: number) => ((p % COLS) - 5.5) * U; export const pz = (p: number) => { const r = Math.floor(p / COLS); return (r < 5 ? r - 5.12 : r - 3.88) * U; };
const BANK = 0.6 * U, EDGE = 4.5;
export function streets(edges: number[][]): Mesh {
  const g = new Mesh(), has = new Set(edges.map(([a, b]) => Math.min(a, b) * 120 + Math.max(a, b))); const h = 0.46 * U * F, m = 0.5 * U, l = 0.007;
  for (let p = 0; p < 120; p++) { const c = p % COLS, r = Math.floor(p / COLS), x = px(p), z = pz(p);
    if (c < COLS - 1) { if (has.has(p * 120 + p + 1)) g.top(x + m - l, z - h, x + m + l, z + h, 0.006, M.SOLID); else { g.block(x + m - 0.012, z - h, x + m + 0.012, z + h, 0, 0.075, M.BRICK, M.SOLID); for (let i = 0; i < 3; i++) g.tree(x + m, z - h * 0.7 + i * h * 0.7, 0.62); } }
    if (r < ROWS - 1 && r !== 4 && has.has(p * 120 + p + COLS)) g.top(x - h, z + m - l, x + h, z + m + l, 0.006, M.SOLID); else if (r < ROWS - 1 && r !== 4) { g.block(x - h, z + m - 0.012, x + h, z + m + 0.012, 0, 0.075, M.BRICK, M.SOLID); for (let i = 0; i < 3; i++) g.tree(x - h * 0.7 + i * h * 0.7, z + m, 0.62); }
    if (r === 4 && has.has(p * 120 + p + COLS)) bridge(g, x); }
  return g;
}
function bridge(g: Mesh, x: number) { // three arches and a hump
  const L = BANK + 0.1, w = 0.115, n = 10; const Y = (f: number) => 0.012 + 0.1 * Math.sin(f * Math.PI); for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, za = -L + 2 * L * a, zb = -L + 2 * L * b; g.quad([x - w, Y(b), zb], [x + w, Y(b), zb], [x + w, Y(a), za], [x - w, Y(a), za], M.ROAD); for (const s of [-1, 1]) { const q = x + s * w; const lo = (z: number) => { const k = (z + BANK) / (2 * BANK) * 3, f = k - Math.floor(k); return Math.abs(z) > BANK ? -0.12 : f < 0.14 || f > 0.86 ? -0.12 : -0.12 + 0.13 * Math.sin(((f - 0.14) / 0.72) * Math.PI); }; if (s > 0) g.quad([q, lo(zb), zb], [q, lo(za), za], [q, Y(a) + 0.045, za], [q, Y(b) + 0.045, zb], M.STONE, true); else g.quad([q, lo(za), za], [q, lo(zb), zb], [q, Y(b) + 0.045, zb], [q, Y(a) + 0.045, za], M.STONE, true); g.quad([q + 0.012 * s, Y(b) + 0.045, zb], [q + 0.012 * s, Y(a) + 0.045, za], [q - 0.012 * s, Y(a) + 0.045, za], [q - 0.012 * s, Y(b) + 0.045, zb], M.SOLID); } }
  for (const s of [-1, 1]) for (const z of [-L, L]) { g.block(x + s * w - 0.02, z - 0.02, x + s * w + 0.02, z + 0.02, 0, 0.13, M.STONE); g.ball(x + s * w, 0.15, z, 0.02, M.SOLID, 6); }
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
export function surroundings(): Mesh { // the quays, the old town behind on both banks, a cathedral, a bridge, hills
  const g = new Mesh(), r = R(4242); const slab = (x0: number, z0: number, x1: number, z1: number, y: number) => { g.walls(x0, z0, x1, z1, -0.12, y, M.BRICK); g.top(x0, z0, x1, z1, y, M.PAVE); }; const E = EDGE;
  slab(-E, -E, E, -BANK, 0); slab(-E, BANK, E, E, 0); slab(-9.8, -9.8, E, -E - 0.01, -0.004); slab(-9.8, -E, -E - 0.01, -BANK, -0.004); slab(-9.8, BANK, -E - 0.01, E, -0.004);
  for (const z of [-BANK - 0.03, BANK + 0.03]) for (let i = 0; i < 27; i++) g.lathe(-4.4 + i * 0.338, z, [[0.012, 0], [0.012, 0.045], [0.018, 0.05], [0.001, 0.06]], M.SOLID, 5);
  const house = (x: number, z: number) => { const w = 0.13 + r() * 0.12, d = 0.12 + r() * 0.1, h = 0.12 + r() * 0.22; g.walls(x - w, z - d, x + w, z + d, 0, h, M.HOUSEWALL); g.gable(x - w, z - d, x + w, z + d, h, 0.12 + r() * 0.05, r() > 0.5, M.HOUSEWALL, 0.012); };
  for (let i = 0; i < 26; i++) for (let j = 0; j < 7; j++) { const x = 4.1 - i * 0.52, z = -5.1 - j * 0.58; if (r() > 0.2 && Math.hypot(x + 1, z + 7) > 1.05) house(x + r() * 0.12, z + r() * 0.14); }
  for (let i = 0; i < 16; i++) for (let j = 0; j < 7; j++) { const z = 4.1 - i * 0.52, x = -5.1 - j * 0.58; if (r() > 0.2 && Math.abs(z) > BANK + 0.3 && Math.hypot(x + 7, z + 2.2) > 1.05) house(x + r() * 0.12, z + r() * 0.14); }
  { const x = -1, z = -7; g.walls(x - 0.3, z - 0.9, x + 0.3, z + 0.7, 0, 0.72, M.ARCADE); g.gable(x - 0.3, z - 0.9, x + 0.3, z + 0.7, 0.72, 0.4, false, M.STONE); for (const s of [-1, 1]) { g.walls(x + s * 0.34 - 0.15, z + 0.6, x + s * 0.34 + 0.15, z + 0.9, 0, 1.35, M.WALL); g.cornice(x + s * 0.34 - 0.15, z + 0.6, x + s * 0.34 + 0.15, z + 0.9, 1.35); g.frustum(x + s * 0.34 - 0.15, z + 0.6, x + s * 0.34 + 0.15, z + 0.9, 1.38, 0.95, 0.148); } }
  { const x = -7, z = -2.2; g.walls(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0, 0.5, M.ARCADE); g.cornice(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0.5); g.lathe(x, z, [[0.45, 0.53], [0.45, 0.95]], M.ARCADE, 24); g.lathe(x, z, [[0.49, 0.95], [0.49, 1]], M.STONE, 24); g.dome(x, 1, z, 0.46, M.ROOF, 1.25, 24); g.lathe(x, z, [[0.09, 1.55], [0.09, 1.72], [0.001, 2.05]], [M.WALL, M.ROOF], 10); }
  { const bz = -6; for (const x of [6.2, 9.4]) { for (const s of [-0.17, 0.17]) g.block(x - 0.09, bz + s - 0.06, x + 0.09, bz + s + 0.06, -0.12, 1.5, M.BRICK); g.block(x - 0.1, bz - 0.24, x + 0.1, bz + 0.24, 1.32, 1.5, M.STONE); } g.block(4.4, bz - 0.13, 16, bz + 0.13, 0.3, 0.36, M.STONE);
    const cab = (xa: number, xb: number, ya: number, yb: number, sag: number) => { const n = 12; for (let i = 0; i < n; i++) { const f = i / n, q = (i + 1) / n; const Y = (t: number) => ya + (yb - ya) * t - sag * 4 * t * (1 - t); const xs = xa + (xb - xa) * f, xe = xa + (xb - xa) * q; g.quad([xs, Y(f), bz + 0.14], [xe, Y(q), bz + 0.14], [xe, Y(q) + 0.025, bz + 0.14], [xs, Y(f) + 0.025, bz + 0.14], M.SOLID, true); g.quad([xs, 0.35, bz + 0.14], [xs + 0.014, 0.35, bz + 0.14], [xs + 0.014, Y(f), bz + 0.14], [xs, Y(f), bz + 0.14], M.SOLID, true); } };
    cab(4.6, 6.2, 0.4, 1.45, 0.2); cab(6.2, 9.4, 1.45, 1.45, 0.95); cab(9.4, 15, 1.45, 0.4, 0.5); }
  const hill = (x: number, z: number, rr: number, h: number) => { const p: [number, number][] = []; for (let i = 0; i <= 7; i++) { const t = i / 7; p.push([Math.max(0.01, rr * (1 - t)), -0.1 + h * (1 - Math.cos(t * Math.PI)) / 2]); } g.lathe(x, z, p, M.HILL, 28); };
  const H2 = (back: number, side: number, r: number, h: number) => hill(-0.7071 * back + 0.7071 * side, -0.7071 * back - 0.7071 * side, r, h); H2(13, -9, 4.2, 1.5); H2(13.5, 9.5, 4.6, 1.7); H2(12.6, -4.6, 3, 0.75); H2(12.8, 4.4, 3.2, 0.9); H2(14, -14, 5, 2); H2(14, 15, 5, 1.9); return g;
}
export function ship(): Mesh { const g = new Mesh(); const Y = -0.12; g.quad([-0.62, Y, 0.09], [0.55, Y, 0.09], [0.7, 0.03, 0.12], [-0.68, 0.03, 0.12], M.BRICK); g.quad([0.55, Y, 0.09], [0.55, Y, -0.09], [0.7, 0.03, -0.12], [0.7, 0.03, 0.12], M.BRICK); g.quad([0.55, Y, -0.09], [-0.62, Y, -0.09], [-0.68, 0.03, -0.12], [0.7, 0.03, -0.12], M.BRICK); g.top(-0.68, -0.12, 0.7, 0.12, 0.03, M.STONE); g.block(-0.3, -0.07, 0.34, 0.07, 0.03, 0.15, M.WALL); for (const x of [-0.12, 0.14]) g.lathe(x, 0, [[0.045, 0.15], [0.042, 0.42]], M.BRICK, 9); for (const x of [-0.5, 0.52]) g.lathe(x, 0, [[0.012, 0], [0.004, 0.7]], M.SOLID, 5); return g; }
export function balloon(): Mesh { const g = new Mesh(); g.lathe(0, 0, [[0.05, 0.1], [0.2, 0.32], [0.27, 0.52], [0.24, 0.72], [0.13, 0.84], [0.001, 0.88]], M.BALLOON, 18); g.block(-0.05, -0.05, 0.05, 0.05, -0.08, 0, M.BRICK); for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.walls(a * 0.045 - 0.004, b * 0.045 - 0.004, a * 0.045 + 0.004, b * 0.045 + 0.004, 0, 0.13, M.SOLID); return g; }
export function puff(): Mesh { const g = new Mesh(); g.ball(0, 0, 0, 1, M.SMOKE, 9); return g; }
