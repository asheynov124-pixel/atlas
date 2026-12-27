import type { AgentId } from "./crew";
import { GLYPH, SIDE } from "./glyphs";

// The line that runs from your words to the person who answers. It has two parts: what stays with your words,
// drawn at once on every letter, and the way to the person, drawn on afresh when who that is changes. The
// symbols themselves are on the page; the line only runs into them and out again. It's decoration: the page
// says everything without it.

export type Pt = [x: number, y: number, width?: number, thin?: number];
export type Piece = { pts: Pt[]; c: string; c2?: string; w?: number; w2?: number; dash?: boolean };
/** `ways` are drawn from their start, all at the same time. */
/** Still parts are there at once, the ways are drawn on, and what comes later fades in once the strip has settled. */
export type Drawing = { still: Piece[]; ways: Piece[][]; later?: Piece[] };
export type Box = { x: number; y: number; w: number; h: number; cx: number; cy: number };
export type Dir = [number, number];

export const RIGHT: Dir = [1, 0];
export const LEFT: Dir = [-1, 0];
export const DOWN: Dir = [0, 1];
export const UP: Dir = [0, -1];

/** How thick a symbol's own stroke is, so the line can match it. */
export const penOf = (size: number) => size * 0.081;

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where a symbol that is still moving will come to rest. */
export const landing = new Map<Element, Box>();

export function boxIn(el: Element, host: Element): Box {
  const rest = landing.get(el);
  if (rest) return rest;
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

/** Where the line enters a symbol, and where it comes out. */
export function ends(id: AgentId, b: Box, side = false): { a: Pt; z: Pt } {
  const g = glyph(id, b.x, b.y, b.w, side);
  return { a: g[0], z: g[g.length - 1] };
}

/** Down a page to a symbol below. Heading left it takes the margin, past everything above `clear`. */
export function downTo(a: Pt, from: Pt, dir: Dir, clear = 0): Pt[] {
  if (dir === LEFT) {
    const x = Math.max(9, from[0] - 12);
    const y = from[1] + 15;
    const low = Math.max(y, Math.min(clear, a[1] - 26));
    return [...bend(from, LEFT, [x, y], DOWN, 0.55), ...bend([x, low], DOWN, a, DOWN, 0.45)];
  }
  if (dir === RIGHT && a[0] < from[0]) {
    // The symbol is back to the left: turn round first.
    const h = Math.min(26, Math.max(8, (a[1] - from[1]) / 2));
    const [x, y] = [from[0], from[1] + h];
    return [...cubic(from, [x + h * 0.75, from[1]], [x + h * 0.75, y], [x, y], 24), ...cubic([x, y], [a[0] + (x - a[0]) * 0.3, y], [a[0], a[1] - (a[1] - from[1]) * 0.85], a)];
  }
  return bend(from, dir, a, DOWN);
}

/** Across to a symbol on the facing page. Whatever sits below the words is passed in the clear strip at the page's edge. */
export function acrossTo(a: Pt, from: Pt, edge: number, size: number): Pt[] {
  const swoop: Dir = [0.25, -0.97];
  const level: Pt[] = from[0] < edge - 66 ? cubic(from, from, [edge - 66, from[1]], [edge - 66, from[1]], 8) : [from];
  const at = level[level.length - 1];
  if (a[1] < from[1] + 46) return [...level, ...bend(at, RIGHT, a, swoop, 0.5)];
  const x = Math.max(at[0] + 14, edge - 30);
  const foot: Pt = [x, Math.max(from[1] + 40, a[1] - size * 0.35)];
  return [...level, ...bend(at, RIGHT, [x, from[1] + 34], DOWN, 0.6), ...bend(foot, DOWN, a, swoop, 0.7)];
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

export const thinOf = (size: number) => Math.max(1.6, size * 0.036);
export const fatOf = (size: number) => Math.max(3.5, size * 0.125);

/** Underline a few rows the way you would with a pen that never lifts: out along one, back along the next, pressing harder under the words that matter. */
export function ribbon(rows: Row[], size: number, c: string, o: { last?: "L" | "R"; dash?: boolean; edge?: number } = {}): { piece: Piece; end: Pt; dir: Dir } {
  const flip = o.last ? (rows.length % 2 === 1) !== (o.last === "R") : false;
  const [thin, fat] = [thinOf(size), fatOf(size)];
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
      pts.push([x, row.y, press(x, row), thin]);
    }
    if (next) {
      const s = right ? 1 : -1;
      // The turn stays inside the page, however close the words run to its edge.
      const out = Math.min(24, size * 0.62, Math.max(4, (right ? edge - b : b) - 5));
      const [wa, wb] = [press(b, row), press(b, next)];
      cubic([b, row.y], [b + s * out * 1.33, row.y], [b + s * out * 1.33, next.y], [b, next.y], 26)
        .slice(1, -1)
        .forEach((q, k) => pts.push([q[0], q[1], wa + ((wb - wa) * k) / 25, thin]));
    }
  });
  const last = pts[pts.length - 1];
  return { piece: { pts, c, dash: o.dash }, end: [last[0], last[1]], dir: (rows.length % 2 === 1) !== flip ? RIGHT : LEFT };
}

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0);

const lengthOf = (pts: Pt[]) => pts.reduce((n, q, i) => (i ? n + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0);
const signOf = (list: Piece[]) => list.map((p) => `${p.c}${p.c2 ?? ""}${p.dash ? "d" : ""}${p.w ?? ""}:${p.pts.map((q) => `${Math.round(q[0] * 2)},${Math.round(q[1] * 2)},${Math.round((q[2] ?? 0) * 4)}`).join(" ")}`).join("|");

/** The canvas the line is drawn on. */
export class Line {
  private cx: CanvasRenderingContext2D | null;
  private goal: Drawing = { still: [], ways: [] };
  private key: string | null = null;
  private sign = "";
  private start = 0;
  private ms = 0;
  private raf = 0;

  constructor(
    private cv: HTMLCanvasElement,
    private host: HTMLElement,
  ) {
    this.cx = cv.getContext("2d");
  }

  /**
   * Draw this. The way is drawn on again only when `key` changes. Until then new letters just move where it's
   * heading, without starting it over, so it arrives however fast you type.
   */
  to(d: Drawing, key: string, still = false) {
    const sign = `${this.fit()}/${signOf(d.still)}/${d.ways.map(signOf).join("/")}/${signOf(d.later ?? [])}`;
    if (key === this.key && sign === this.sign) return;
    this.goal = d;
    this.sign = sign;
    if (key !== this.key) {
      this.ms = still || calm() || !(d.ways.length || d.later?.length) ? 0 : this.key === null ? 900 : 380;
      this.key = key;
      this.start = performance.now();
    }
    this.frame();
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  private frame = () => {
    cancelAnimationFrame(this.raf);
    const u = this.ms ? Math.min(1, Math.max(0, (performance.now() - this.start) / this.ms)) : 1;
    this.draw(1 - (1 - u) ** 2.4, Math.max(0, (u - 0.6) / 0.4));
    if (u < 1) this.raf = requestAnimationFrame(this.frame);
  };

  private fit(): string {
    const [w, h] = [this.host.clientWidth, this.host.clientHeight];
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(h * d)) {
      this.cv.width = Math.round(w * d);
      this.cv.height = Math.round(h * d);
    }
    this.cx?.setTransform(d, 0, 0, d, 0, 0);
    return `${w},${h},${d}`;
  }

  private draw(upto: number, later: number) {
    const c = this.cx;
    if (!c) return;
    c.clearRect(0, 0, this.host.clientWidth, this.host.clientHeight);
    c.lineCap = c.lineJoin = "round";
    const press = Math.min(1, upto * 1.6);
    for (const p of this.goal.still) this.trace(p, Infinity, press);
    c.globalAlpha = later;
    if (later) for (const p of this.goal.later ?? []) this.trace(p, Infinity, 1);
    c.globalAlpha = 1;
    for (const way of this.goal.ways) {
      let left = upto < 1 ? way.reduce((n, p) => n + lengthOf(p.pts), 0) * upto : Infinity;
      for (const p of way) {
        if (left <= 0) break;
        this.trace(p, left, 1);
        left -= lengthOf(p.pts);
      }
    }
  }

  /** One piece, as far as `left` goes. Its colour and width can change along the way. */
  private trace(p: Piece, left: number, press: number) {
    const c = this.cx!;
    const a = rgb(p.c);
    const b = p.c2 ? rgb(p.c2) : a;
    const total = lengthOf(p.pts) || 1;
    const w0 = p.w ?? 3;
    const look = (q: Pt, far: number) => {
      const t = far / total;
      const w = q[2] === undefined ? w0 + ((p.w2 ?? w0) - w0) * t : (q[3] ?? q[2]) + (q[2] - (q[3] ?? q[2])) * press;
      return [w, ...a.map((v, i) => v + (b[i] - v) * t)];
    };
    c.setLineDash(p.dash ? [7, 8] : []);
    let far = 0;
    let now = look(p.pts[0], 0);
    const begin = (q: Pt) => {
      c.beginPath();
      c.moveTo(q[0], q[1]);
      c.lineWidth = now[0];
      c.strokeStyle = `rgb(${now[1] | 0},${now[2] | 0},${now[3] | 0})`;
      c.lineDashOffset = far;
    };
    begin(p.pts[0]);
    for (let i = 1; i < p.pts.length && far < left; i++) {
      const [m, q] = [p.pts[i - 1], p.pts[i]];
      const step = Math.hypot(q[0] - m[0], q[1] - m[1]);
      const f = step > left - far ? (left - far) / step : 1;
      const at: Pt = f < 1 ? [m[0] + (q[0] - m[0]) * f, m[1] + (q[1] - m[1]) * f, q[2], q[3]] : q;
      c.lineTo(at[0], at[1]);
      far += step * f;
      const next = look(at, far);
      // A new stroke wherever the width or colour has changed enough to see.
      if (Math.abs(next[0] - now[0]) > 0.12 || Math.abs(next[1] - now[1]) + Math.abs(next[2] - now[2]) + Math.abs(next[3] - now[3]) > 9) {
        c.stroke();
        now = next;
        begin(at);
      }
    }
    c.stroke();
    c.setLineDash([]);
  }
}
