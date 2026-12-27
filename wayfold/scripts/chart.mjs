// Draws the landscape behind the crew's map: contour lines of a made-up coast.
// Run it to change the land: node scripts/chart.mjs
import { writeFileSync } from "node:fs";

const W = 1200;
const H = 480;
const G = 8; // grid
const PAD = 24; // the land runs past the edges, so no line shows where it closes
// x, y, reach, height
const HILLS = [
  [90, 110, 130, 0.95], [330, 60, 110, 0.6], [250, 300, 120, 0.75], [470, 130, 100, 0.95], [610, 40, 90, 0.55],
  [560, 300, 95, 0.6], [730, 190, 115, 0.9], [690, 370, 70, 0.4], [900, 80, 120, 0.8], [880, 300, 110, 0.7],
  [1090, 180, 130, 1], [1130, 380, 90, 0.45], [40, 360, 90, 0.5], [420, 390, 70, 0.4],
];
const height = (x, y) =>
  HILLS.reduce((s, [a, b, r, h]) => s + h * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / (r * r)), 0) +
  0.05 * Math.sin(x / 23 + y / 31) + 0.04 * Math.cos(x / 17 - y / 19) - Math.max(0, (y - 385) / 95);

/** The closed rings where the land crosses height t. */
function rings(t) {
  const cols = Math.ceil((W + 2 * PAD) / G);
  const rows = Math.ceil((H + 2 * PAD) / G);
  const at = (i, j) => (i <= 0 || j <= 0 || i >= cols || j >= rows ? -1 : height(i * G - PAD, j * G - PAD));
  const next = new Map();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const v = c.map(([a, b]) => at(a, b));
      const cross = [];
      for (let k = 0; k < 4; k++) {
        const n = (k + 1) % 4;
        if (v[k] >= t === v[n] >= t) continue;
        const f = (t - v[k]) / (v[n] - v[k]);
        const p = [(c[k][0] + (c[n][0] - c[k][0]) * f) * G - PAD, (c[k][1] + (c[n][1] - c[k][1]) * f) * G - PAD];
        const [q, r] = [c[k], c[n]].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        cross.push({ down: v[k] >= t, p, key: `${q}|${r}` });
      }
      cross.forEach((a, k) => {
        if (a.down) next.set(a.key, { p: a.p, to: cross[(k + 1) % cross.length].key });
      });
    }
  }
  const out = [];
  while (next.size) {
    const ring = [];
    let key = next.keys().next().value;
    while (next.has(key)) {
      const { p, to } = next.get(key);
      next.delete(key);
      ring.push(p);
      key = to;
    }
    if (ring.length > 7) out.push(ring);
  }
  return out;
}

/** Leaves out points that don't change the shape. */
function thin(p, tol = 0.9) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let far = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / len;
    if (d > far) [far, at] = [d, i];
  }
  return far <= tol ? [a, b] : [...thin(p.slice(0, at + 1), tol).slice(0, -1), ...thin(p.slice(at), tol)];
}

function draw(t) {
  return rings(t).map((ring) => {
    const half = Math.floor(ring.length / 2);
    const p = [...thin(ring.slice(0, half + 1)).slice(0, -1), ...thin([...ring.slice(half), ring[0]]).slice(0, -1)];
    const n = Math.round;
    const mid = (i) => { const [a, b] = [p[i % p.length], p[(i + 1) % p.length]]; return `${n((a[0] + b[0]) / 2)} ${n((a[1] + b[1]) / 2)}`; };
    return `M${mid(0)}` + p.map((_, i) => { const q = p[(i + 1) % p.length]; return `Q${n(q[0])} ${n(q[1])} ${mid(i + 1)}`; }).join("") + "z";
  }).join("");
}

const levels = Array.from({ length: 18 }, (_, i) => draw(0.1 + i * 0.056));
const out = `// Made by scripts/chart.mjs. Contour lines from the shore up; every third one starts a new colour.
export const CHART = { w: ${W}, h: ${H} };
export const LAND: string[] = ${JSON.stringify(levels.filter((_, i) => i % 3 === 0), null, 2)};
export const LINES = ${JSON.stringify(levels.filter((_, i) => i % 3 !== 0).join(""))};
`;
writeFileSync(new URL("../src/lib/chart.ts", import.meta.url), out);
console.log(`${(out.length / 1024).toFixed(1)} KB`);
