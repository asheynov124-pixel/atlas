import type { AgentId } from "./crew";
import { DOWN, LEFT, RIGHT, bend, boxIn, cubic, glyph, ink, ribbon, rowsOf, through, type Box, type Dir, type Piece, type Pt } from "./line";

// The line on the front page, for whatever the page is showing now.

const UP: Dir = [0, -1];

export type Shape = {
  roomy: boolean; // two pages side by side
  writing: boolean;
  open: AgentId[]; // who the strip has opened to
  sure: boolean;
};

const who = (el: Element) => el.getAttribute("data-who") as AgentId;

/** On from one symbol to the rest, in order. */
function chain(slots: Element[], host: HTMLElement, end: Pt, c0: string, o: { down: boolean; dash?: boolean }): { pieces: Piece[]; end: Pt; c: string } {
  const pieces: Piece[] = [];
  for (const s of slots) {
    const b = boxIn(s, host);
    const c = ink(s);
    const w = b.w > 40 ? 4 : 2.8;
    const g = glyph(who(s), b.x, b.y, b.w, !o.down);
    const a = g[0];
    pieces.push({ pts: o.down ? bend(end, DOWN, a, DOWN, 0.45) : cubic(end, [end[0] + (a[0] - end[0]) * 0.45, end[1] + b.w * 0.42], [a[0] - b.w * 0.35, a[1] + b.w * 0.55], a), c: c0, c2: c, w: w * 0.85, dash: o.dash }, { pts: g, c, w });
    end = g[g.length - 1];
    c0 = c;
  }
  return { pieces, end, c: c0 };
}

const inside = (b: Box, r: Box) => b.cy > r.y && b.cy < r.y + r.h;

export function homeLine(host: HTMLElement, s: Shape): Piece[] {
  const flat = ink(host, "--ink");
  const mirror = host.querySelector(".mirror")!;
  const cover = host.querySelector(".cover")!;
  const slots = [...host.querySelectorAll(".folds li:not([hidden]) .slot")];
  if (!slots.length) return [];
  const { rows } = rowsOf(mirror, host);
  const text = rows.at(-1);
  const page = boxIn(cover, host);

  if (!s.writing) {
    const news = host.querySelector(".news");
    const region = news && boxIn(news, host);
    const discs = region ? [...news.querySelectorAll(".fig[data-who]")].map((d) => ({ b: boxIn(d, host), c: ink(d) || flat })).filter((d) => inside(d.b, region)) : [];
    const pieces: Piece[] = [];
    if (s.roomy) {
      // Up the margin through the news, under "What do you need?", and across to everyone.
      if (!text) return [];
      let end: Pt = [text.x0, text.y];
      let c = flat;
      if (discs.length) {
        const up = [...discs].reverse();
        for (let i = 0; i < up.length; i++) {
          const next = up[i + 1];
          const at: Pt = [up[i].b.cx, up[i].b.cy];
          if (next) pieces.push({ pts: [at, [next.b.cx, next.b.cy]], c: up[i].c, c2: next.c, w: 3.4 });
          else {
            const turn: Pt = [at[0], text.y + 44];
            pieces.push({ pts: [at, turn], c: up[i].c, c2: flat, w: 3.4 }, { pts: bend(turn, UP, [text.x0 + 6, text.y], RIGHT, 0.55), c: flat, w: 3.4 });
          }
        }
        end = [text.x0 + 6, text.y];
        c = flat;
      }
      pieces.push({ pts: [end, [text.x1, text.y]], c, w: 3.4 });
      const first = through(who(slots[0]), boxIn(slots[0], host), [text.x1, text.y], RIGHT, ink(slots[0]), { side: true, c0: flat, w: 4 });
      pieces.push(...first.pieces);
      return [...pieces, ...chain(slots.slice(1), host, first.end, ink(slots[0]), { down: true }).pieces];
    }
    // Down the margin through the news, along the strip, and round to the line you write on.
    let end: Pt | null = null;
    let c = flat;
    for (const d of discs) {
      if (end) pieces.push({ pts: [end, [d.b.cx, d.b.cy]], c, c2: d.c, w: 3 });
      end = [d.b.cx, d.b.cy];
      c = d.c;
    }
    const b = boxIn(slots[0], host);
    if (!end) {
      const g = glyph(who(slots[0]), b.x, b.y, b.w)[0];
      end = [g[0], b.y - 40];
    }
    const first = through(who(slots[0]), b, end, DOWN, ink(slots[0]), { c0: c, w: 2.8 });
    const rest = chain(slots.slice(1), host, first.end, ink(slots[0]), { down: false });
    pieces.push(...first.pieces, ...rest.pieces);
    if (!text) return pieces;
    const w = host.clientWidth;
    const out: Pt = [w + 14, (rest.end[1] + text.y) / 2];
    const back: Pt = [w - 26, text.y];
    return [...pieces, { pts: bend(rest.end, RIGHT, out, DOWN, 0.5), c: rest.c, w: 2.6 }, { pts: bend(out, DOWN, back, LEFT, 0.5), c: rest.c, c2: flat, w: 3 }, { pts: [back, [text.x0, text.y]], c: flat, w: 3 }];
  }

  const one = s.open.length === 1;
  const c = one ? ink(slots.find((x) => who(x) === s.open[0]) ?? slots[0]) : flat;
  const dash = !s.sure && s.open.length > 0;
  // Text too long to set large scrolls, so its line runs from the foot of the page instead.
  const long = cover.scrollHeight > cover.clientHeight + 4;
  const r = long ? null : ribbon(mirror, host, c, { last: s.roomy ? "R" : undefined, dash, edge: page.x + page.w });
  const targets = s.open.length ? slots.filter((x) => s.open.includes(who(x))) : slots;
  const to = boxIn(targets[0], host);
  const start: { end: Pt; dir: Dir; pieces: Piece[] } = r
    ? { end: r.end, dir: r.dir, pieces: [r.piece] }
    : s.roomy
      ? { end: [page.x + page.w - 40, to.cy], dir: RIGHT, pieces: [] }
      : { end: [to.cx, page.y + page.h - 26], dir: DOWN, pieces: [] };
  const first = through(who(targets[0]), to, start.end, start.dir, ink(targets[0]), { side: s.roomy, c0: c, dash });
  return [...start.pieces, ...first.pieces, ...chain(targets.slice(1), host, first.end, ink(targets[0]), { down: s.roomy, dash: dash || !s.open.length }).pieces];
}
