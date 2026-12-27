import type { AgentId } from "./crew";
import { GLYPH, SIDE } from "./glyphs";

// The line that runs from your words to the person who answers. A drawing is a list of pieces, each a run of
// points with a colour, a width and maybe a dash. Every drawing is resampled to the same number of points, so
// any one can be pulled into any other. It's decoration: the page says everything without it.

export type Pt = [x: number, y: number, width?: number];
export type Piece = { pts: Pt[]; c: string; c2?: string; w?: number; dash?: boolean };
export type Box = { x: number; y: number; w: number; h: number; cx: number; cy: number };
export type Dir = [number, number];

export const RIGHT: Dir = [1, 0];
export const LEFT: Dir = [-1, 0];
export const DOWN: Dir = [0, 1];

const POINTS = 1000;
type Dot = number[] & { 6?: number }; // x, y, width, r, g, b, dashed

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function boxIn(el: Element, host: Element): Box {
  const a = el.getBoundingClientRect();
  const b = host.getBoundingClientRect();
  const x = a.left - b.left;
  const y = a.top - b.top;
  return { x, y, w: a.width, h: a.height, cx: x + a.width / 2, cy: y + a.height / 2 };
}

/** A colour set on an element, as #rrggbb. */
export const ink = (el: Element, name = "--line") => getComputedStyle(el).getPropertyValue(name).trim();

export function cubic(a: Pt, b: Pt, c: Pt, d: Pt, n = 36): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    const at = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return [at(0), at(1)];
  });
}

/** From a point heading one way to a point heading another. */
export function bend(a: Pt, from: Dir, b: Pt, to: Dir, k = 0.5): Pt[] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) * k;
  return cubic(a, [a[0] + from[0] * l, a[1] + from[1] * l], [b[0] - to[0] * l, b[1] - to[1] * l], b);
}

const shapes = new Map<string, Pt[]>();
/** A symbol as points, `size` wide with its corner at x, y. */
export function glyph(id: AgentId, x: number, y: number, size: number, side = false): Pt[] {
  const key = id + side;
  let pts = shapes.get(key);
  if (!pts) {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", (side && SIDE[id]) || GLYPH[id]);
    const l = p.getTotalLength();
    pts = Array.from({ length: 261 }, (_, i) => {
      const q = p.getPointAtLength((l * i) / 260);
      return [q.x, q.y];
    });
    if (id === "chassis") {
      // A closed shape: start at its highest point (or lowest, from the side), and end at its lowest.
      pts.pop();
      const best = (sign: number) => pts!.reduce((m, q, i) => (sign * q[1] < sign * pts![m][1] - 0.01 ? i : m), 0);
      const low = best(-1);
      const top = side ? low : best(1);
      const k = pts.length;
      const ring = pts;
      pts = Array.from({ length: k + ((low - top + k) % k) + 1 }, (_, i) => ring[(top + i) % k]);
    }
    shapes.set(key, pts);
  }
  return pts.map(([u, v]) => [x + (u * size) / 24, y + (v * size) / 24]);
}

/** Run into a symbol and draw it. */
export function through(id: AgentId, b: Box, from: Pt, dir: Dir, c: string, o: { side?: boolean; c0?: string; dash?: boolean; w?: number; k?: number } = {}): { pieces: Piece[]; end: Pt } {
  const g = glyph(id, b.x, b.y, b.w, o.side);
  const a = g[0];
  const w = o.w ?? (b.w > 80 ? 5.5 : b.w > 40 ? 4 : 2.8);
  let way: Pt[] = [];
  if (dir === RIGHT && !o.side && a[0] < from[0]) {
    // Heading right, but the symbol is back to the left: turn round first.
    const h = Math.min(26, Math.max(8, (a[1] - from[1]) / 2));
    way = cubic(from, [from[0] + h * 0.75, from[1]], [from[0] + h * 0.75, from[1] + h], [from[0], from[1] + h], 24);
    from = [from[0], from[1] + h];
    way.push(...cubic(from, [a[0] + (from[0] - a[0]) * 0.3, from[1]], [a[0], a[1] - (a[1] - from[1]) * 0.85], a));
  } else if (dir === LEFT && !o.side) {
    // Heading left, off the edge of the page: turn down in the margin.
    const down: Pt = [from[0] - 11, from[1] + 15];
    way = [...bend(from, LEFT, down, DOWN, 0.55), ...bend(down, DOWN, a, DOWN, 0.45)];
  } else way = bend(from, dir, a, o.side ? [0.25, -0.97] : DOWN, o.k ?? 0.5);
  return { pieces: [{ pts: way, c: o.c0 ?? c, c2: c, w: w * 0.8, dash: o.dash }, { pts: g, c, w }], end: g[g.length - 1] };
}

let probe: CanvasRenderingContext2D | null = null;

export type Row = { y: number; x0: number; x1: number; marks: [number, number][] };

/** The rows of set text, with where to underline each one: clear of the letters' tails. */
export function rowsOf(el: Element, host: Element): { rows: Row[]; size: number } {
  const at = host.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const size = parseFloat(cs.fontSize);
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return { rows: [], size };
  probe.font = `${size}px ${cs.fontFamily}`;
  const drop = probe.measureText("x").fontBoundingBoxAscent + size * 0.2;
  const range = document.createRange();
  range.selectNodeContents(el);
  const rows: Row[] = [];
  const near = (y: number) => rows.find((r) => Math.abs(r.y - y) < size * 0.5);
  for (const q of range.getClientRects()) {
    if (q.width < 1) continue;
    const y = q.top - at.top + drop;
    const [x0, x1] = [q.left - at.left, q.right - at.left];
    const row = near(y);
    if (row) {
      row.x0 = Math.min(row.x0, x0);
      row.x1 = Math.max(row.x1, x1);
    } else rows.push({ y, x0, x1, marks: [] });
  }
  el.querySelectorAll("mark").forEach((m) => {
    for (const q of m.getClientRects()) if (q.width > 1) near(q.top - at.top + drop)?.marks.push([q.left - at.left, q.right - at.left]);
  });
  return { rows, size };
}

/** Underline text the way you would with a pen that never lifts: out along one line, back along the next, pressing harder under the words that matter. */
export function ribbon(el: Element, host: Element, c: string, o: { last?: "L" | "R"; dash?: boolean; edge?: number } = {}): { piece: Piece; end: Pt; dir: Dir } | null {
  const { rows, size } = rowsOf(el, host);
  if (!rows.length || rows.length > 5) return null;
  const flip = o.last ? (rows.length % 2 === 1) !== (o.last === "R") : false;
  const thin = Math.max(1.6, size * 0.036);
  const fat = Math.max(3.5, size * 0.125);
  const press = (x: number, row: Row) => {
    let w = thin;
    for (const [a, b] of row.marks) {
      const t = Math.min(x - a, b - x);
      if (t > -6) w = Math.max(w, thin + (fat - thin) * Math.min(1, (t + 6) / 9));
    }
    return w;
  };
  const edge = o.edge ?? 1e4;
  const pts: Pt[] = [];
  rows.forEach((row, i) => {
    const right = (i % 2 === 0) !== flip;
    const next = rows[i + 1];
    const before = rows[i - 1];
    let a = right ? row.x0 : row.x1;
    let b = right ? row.x1 : row.x0;
    if (before) a = right ? Math.min(row.x0, before.x0) : Math.max(row.x1, before.x1);
    if (next) b = right ? Math.max(row.x1, next.x1) : Math.min(row.x0, next.x0);
    const n = Math.max(2, Math.ceil(Math.abs(b - a) / 3));
    for (let k = 0; k <= n; k++) {
      const x = a + ((b - a) * k) / n;
      pts.push([x, row.y, press(x, row)]);
    }
    if (next) {
      const s = right ? 1 : -1;
      // The turn stays inside the page, however close the words run to its edge.
      const out = Math.min(24, size * 0.62, Math.max(4, (right ? edge - b : b) - 5));
      const [wa, wb] = [press(b, row), press(b, next)];
      cubic([b, row.y], [b + s * out * 1.33, row.y], [b + s * out * 1.33, next.y], [b, next.y], 26)
        .slice(1, -1)
        .forEach((q, k) => pts.push([q[0], q[1], wa + ((wb - wa) * k) / 25]));
    }
  });
  const last = pts[pts.length - 1];
  return { piece: { pts, c, dash: o.dash }, end: [last[0], last[1]], dir: (rows.length % 2 === 1) !== flip ? RIGHT : LEFT };
}

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0);

/** One dot per step along the whole drawing. */
function flat(pieces: Piece[]): number[][] {
  const all: number[][] = [];
  for (const p of pieces) {
    const a = rgb(p.c);
    const b = p.c2 ? rgb(p.c2) : a;
    const n = p.pts.length;
    p.pts.forEach((q, i) => {
      const t = n > 1 ? i / (n - 1) : 0;
      all.push([q[0], q[1], q[2] ?? p.w ?? 3, ...a.map((v, k) => v + (b[k] - v) * t), p.dash ? 1 : 0]);
    });
  }
  const far = [0];
  for (let i = 1; i < all.length; i++) far.push(far[i - 1] + Math.hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]));
  const total = far[far.length - 1] || 1;
  const out: number[][] = [];
  let j = 0;
  for (let i = 0; i < POINTS; i++) {
    const s = (total * i) / (POINTS - 1);
    while (j < far.length - 2 && far[j + 1] < s) j++;
    const f = Math.min(1, Math.max(0, (s - far[j]) / (far[j + 1] - far[j] || 1)));
    const [a, b] = [all[j], all[j + 1] ?? all[j]];
    out.push(a.map((v, k) => (k === 6 ? v : v + (b[k] - v) * f)));
  }
  return out;
}

/** The canvas the line is drawn on. */
export class Line {
  private cx: CanvasRenderingContext2D | null;
  private cur: number[][] | null = null;
  private raf = 0;
  private dims = "";

  constructor(
    private cv: HTMLCanvasElement,
    private host: HTMLElement,
  ) {
    this.cx = cv.getContext("2d");
  }

  /** Draw this next: drawn on from nothing the first time, and pulled across from the last drawing after that. */
  to(pieces: Piece[], still = false) {
    cancelAnimationFrame(this.raf);
    if (!pieces.length) {
      this.cur = null;
      this.draw(0);
      return;
    }
    const goal = flat(pieces);
    const from = this.cur;
    if (still || calm() || !this.cx) {
      this.cur = goal;
      this.draw(1);
      return;
    }
    const start = performance.now();
    const ms = from ? 560 : 760;
    const step = (now: number) => {
      const u = Math.min(1, Math.max(0, (now - start) / ms));
      if (from) {
        this.cur = goal.map((b, i) => {
          const v = Math.min(1, Math.max(0, u * 1.45 - (0.45 * i) / POINTS));
          const e = 1 - (1 - v) ** 3;
          const sway = Math.sin(i * 0.045 + u * 5) * 6 * v * (1 - v);
          const q = b.map((x, k) => (k === 6 ? x : from[i][k] + (x - from[i][k]) * e));
          q[0] += sway;
          q[1] += sway * 0.6;
          return q;
        });
        this.draw(1);
      } else {
        this.cur = goal;
        this.draw(1 - (1 - u) ** 2.6);
      }
      if (u < 1) this.raf = requestAnimationFrame(step);
      else {
        this.cur = goal;
        this.draw(1);
      }
    };
    this.raf = requestAnimationFrame(step);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  private draw(upto: number) {
    const c = this.cx;
    if (!c) return;
    const [w, h] = [this.host.clientWidth, this.host.clientHeight];
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (this.dims !== `${w},${h},${d}`) {
      this.dims = `${w},${h},${d}`;
      this.cv.width = w * d;
      this.cv.height = h * d;
    }
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, w, h);
    const p = this.cur;
    if (!p) return;
    c.lineCap = c.lineJoin = "round";
    const n = Math.floor((POINTS - 1) * upto);
    let gone = 0;
    for (let i = 0; i < n; ) {
      const a = p[i];
      let j = i;
      let pen = true;
      c.beginPath();
      c.moveTo(a[0], a[1]);
      while (j < n) {
        const [m, q] = [p[j], p[j + 1]];
        // A new stroke wherever the width, colour or dash changes enough to see.
        if (j > i && (q[6] !== a[6] || Math.abs(q[2] - a[2]) > 0.12 || Math.abs(q[3] - a[3]) + Math.abs(q[4] - a[4]) + Math.abs(q[5] - a[5]) > 9)) break;
        gone += Math.hypot(q[0] - m[0], q[1] - m[1]);
        const on = !a[6] || gone % 14 <= 7;
        if (on) {
          if (!pen) c.moveTo(m[0], m[1]);
          c.lineTo(q[0], q[1]);
        }
        pen = on;
        j++;
      }
      c.strokeStyle = `rgb(${a[3] | 0},${a[4] | 0},${a[5] | 0})`;
      c.lineWidth = a[2];
      c.stroke();
      i = j;
    }
  }
}
