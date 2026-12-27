import type { AgentId } from "./crew";
import { DOWN, LEFT, RIGHT, UP, acrossTo, bend, boxIn, cubic, downTo, ends, fatOf, ink, penOf, ribbon, rowsOf, thinOf, type Box, type Dir, type Drawing, type Piece, type Pt } from "./line";

// The line on the front page, for whatever the page is showing now.

export type Shape = {
  roomy: boolean; // two pages side by side
  writing: boolean;
  open: AgentId[]; // who the strip has opened to
  sure: boolean;
  three: boolean;
};

const FEW = 3; // rows that can be underlined without a lift before they look like a stack
const who = (el: Element) => el.getAttribute("data-who") as AgentId;

/** From one symbol to the next, in order. */
function chain(slots: Element[], host: HTMLElement, down: boolean): Piece[] {
  return slots.slice(1).map((s, i) => {
    const [b0, b] = [boxIn(slots[i], host), boxIn(s, host)];
    const z = ends(who(slots[i]), b0, !down || i === 0).z;
    const a = ends(who(s), b, !down).a;
    const pts = down ? bend(z, DOWN, a, DOWN, 0.45) : cubic(z, [z[0] + (a[0] - z[0]) * 0.45, z[1] + b.w * 0.42], [a[0] - b.w * 0.35, a[1] + b.w * 0.55], a);
    return { pts, c: ink(slots[i]), c2: ink(s), w: penOf(b0.w), w2: penOf(b.w) };
  });
}

const inside = (b: Box, r: Box) => b.cy > r.y && b.cy < r.y + r.h;

export function homeLine(host: HTMLElement, s: Shape): { d: Drawing; key: string } {
  const flat = ink(host, "--ink");
  const mirror = host.querySelector(".mirror")!;
  const page = boxIn(host.querySelector(".cover")!, host);
  const strip = boxIn(host.querySelector(".people")!, host);
  const slots = [...host.querySelectorAll(".folds li:not([hidden]) .slot")];
  const all = rowsOf(mirror, host);
  const { size } = all;
  if (!slots.length) return { d: { still: [], ways: [] }, key: "" };

  if (!s.writing) return { d: { still: [], ways: [resting(host, s.roomy, flat, slots, all.rows.at(-1))] }, key: "rest" };

  // Only the rows that can be seen: long text scrolls.
  const rows = all.rows.filter((r) => r.y > page.y + size * 0.6 && r.y < page.y + page.h - 1);
  const last = rows.at(-1);
  const few = all.rows.length <= FEW && rows.length === all.rows.length;
  const under = (r: typeof rows[number], c: string): Piece => ({ pts: [[r.x0, r.y], [r.x1, r.y]], c, w: thinOf(size) });

  if (!s.open.length) {
    // Nobody yet. Your words are underlined, and the line ends there.
    const still = !last ? [] : few ? [ribbon(rows, size, flat, { edge: page.x + page.w }).piece] : [under(last, flat)];
    return { d: { still, ways: [], later: inside(boxIn(slots[0], host), strip) ? chain(slots, host, s.roomy) : [] }, key: "ask" };
  }

  const targets = slots.filter((x) => s.open.includes(who(x)));
  const c = targets.length === 1 ? ink(targets[0]) : flat;
  const dash = !s.sure;
  const key = `${s.sure}:${s.open}:${s.roomy}`;
  const chips = host.querySelector(".cover > .chips");
  const clear = Math.max(last?.y ?? 0, chips?.childElementCount ? boxIn(chips, host).y + boxIn(chips, host).h : 0);
  const still: Piece[] = [];
  let from: Pt = s.roomy ? [page.x + page.w - 30, page.y + size] : [9, page.y];
  let dir: Dir = s.roomy ? RIGHT : DOWN;
  if (few && last) {
    // With hardly any room above the strip, leave from the right: turning round there would run into the others.
    const tight = !chips?.childElementCount && strip.y - last.y < 60;
    const r = ribbon(rows, size, c, { last: s.roomy || tight ? "R" : chips?.childElementCount ? "L" : undefined, dash, edge: page.x + page.w });
    still.push(r.piece);
    [from, dir] = [r.end, r.dir];
  } else {
    // Too many rows for that: just the words that decided it, and one line from the last of them.
    const hits = rows.flatMap((r) => r.marks.map(([a, b]) => ({ r, a, b })));
    for (const h of hits) still.push({ pts: [[h.a, h.r.y, fatOf(size), thinOf(size)], [h.b, h.r.y, fatOf(size), thinOf(size)]], c });
    const hit = hits.at(-1);
    const row = hit?.r ?? (all.rows.some((r) => r.marks.length) ? undefined : last);
    if (row) {
      [from, dir] = s.roomy ? [[row.x1, row.y], RIGHT] : [[row.x0, row.y], LEFT];
      still.push(hit ? { pts: s.roomy ? [[hit.b, row.y], from] : [[hit.a, row.y], from], c, w: thinOf(size), dash } : { ...under(row, c), dash });
    }
  }
  const way = (t: Element): Piece => {
    const b = boxIn(t, host);
    const { a } = ends(who(t), b, s.roomy);
    return { pts: s.roomy ? acrossTo(a, from, page.x + page.w, b.w) : downTo(a, from, dir, clear), c, c2: ink(t), w: Math.max(2, thinOf(size)), w2: penOf(b.w), dash };
  };
  const seen = targets.filter((t) => inside(boxIn(t, host), strip));
  if (seen.length < targets.length) return { d: { still, ways: [] }, key };
  // All three in turn, or a fork when it could be either.
  return { d: { still, ways: s.three ? [[way(targets[0]), ...chain(targets, host, s.roomy)]] : targets.map((t) => [way(t)]) }, key };
}

/** Through the news, along the strip and under "What do you need?", as one line. */
function resting(host: HTMLElement, roomy: boolean, flat: string, slots: Element[], text?: { x0: number; x1: number; y: number }): Piece[] {
  const news = host.querySelector(".news");
  const region = news && boxIn(news, host);
  const discs = region ? [...news.querySelectorAll(".fig[data-who]")].map((d) => ({ b: boxIn(d, host), c: ink(d) || flat })).filter((d) => inside(d.b, region)) : [];
  const b = boxIn(slots[0], host);
  const first = ink(slots[0]);
  const pieces: Piece[] = [];
  if (roomy) {
    if (!text) return [];
    const up = [...discs].reverse();
    up.forEach((d, i) => {
      const next = up[i + 1];
      const at: Pt = [d.b.cx, d.b.cy];
      if (next) return pieces.push({ pts: [at, [next.b.cx, next.b.cy]], c: d.c, c2: next.c, w: 3.4 });
      const turn: Pt = [at[0], text.y + 44];
      pieces.push({ pts: [at, turn], c: d.c, c2: flat, w: 3.4 }, { pts: bend(turn, UP, [text.x0 + 6, text.y], RIGHT, 0.55), c: flat, w: 3.4 });
    });
    pieces.push({ pts: [[text.x0 + (up.length ? 6 : 0), text.y], [text.x1, text.y]], c: flat, w: 3.4 });
    pieces.push({ pts: bend([text.x1, text.y], RIGHT, ends(who(slots[0]), b, true).a, [0.25, -0.97], 0.5), c: flat, c2: first, w: 3.4, w2: penOf(b.w) });
    return [...pieces, ...chain(slots, host, true)];
  }
  // Down the margin through the news, along the strip, and round to the line you write on.
  discs.forEach((d, i) => i && pieces.push({ pts: [[discs[i - 1].b.cx, discs[i - 1].b.cy], [d.b.cx, d.b.cy]], c: discs[i - 1].c, c2: d.c, w: 3 }));
  const { a } = ends(who(slots[0]), b);
  const low = discs.at(-1);
  pieces.push({ pts: bend(low ? [low.b.cx, low.b.cy] : [a[0], b.y - 40], DOWN, a, DOWN, 0.5), c: low?.c ?? flat, c2: first, w: 3, w2: penOf(b.w) }, ...chain(slots, host, false));
  if (!text) return pieces;
  const end = slots.at(-1)!;
  const { z } = ends(who(end), boxIn(end, host), true);
  const w = host.clientWidth;
  const out: Pt = [w + 14, (z[1] + text.y) / 2];
  const back: Pt = [w - 26, text.y];
  return [...pieces, { pts: bend(z, RIGHT, out, DOWN, 0.5), c: ink(end), w: penOf(b.w), w2: 3 }, { pts: bend(out, DOWN, back, LEFT, 0.5), c: ink(end), c2: flat, w: 3 }, { pts: [back, [text.x0, text.y]], c: flat, w: 3 }];
}
