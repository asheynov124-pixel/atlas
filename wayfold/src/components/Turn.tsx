"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AGENTS, type AgentId } from "@/lib/crew";
import type { Face } from "@/lib/front";
import { DOWN, LEFT, RIGHT, UP, bend, boxIn, downTo, ends, fatOf, rowsOf, type Dir, type Pt } from "@/lib/line";

type Bar = { left: number; top: number; width: number; height: number };
type Join = { bars: Bar[]; d: string };

const pathOf = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
const SYMBOL = ".turn-a > .reply > .who > .slot, .turn-a > .reply > .takes > .three .slot"; // not one inside an earlier version

const SWOOP: Dir = [0.25, -0.97];

/** Across from the last of your words to the symbol, on a wide screen. */
function across(from: Pt, a: Pt, edge: number): Pt[] {
  if (from[1] - a[1] < 130) return bend(from, RIGHT, a, SWOOP, 0.5);
  // A long question ends far below the symbol: climb the empty strip at the sheet's edge, not through the answer.
  const x = Math.min(edge + 28, a[0] - 8);
  const top = a[1] + 60;
  return [...bend(from, RIGHT, [x, Math.max(top, from[1] - 60)], UP, 0.6), ...bend([x, top], UP, a, SWOOP, 0.5)];
}

/** One question on its answerer's paper, and what came back on a clean sheet, joined by a line. */
export function Turn({ face, fresh, wide, question, children }: { face: Face; fresh: boolean; wide: boolean; question: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [join, setJoin] = useState<Join | null>(null);
  const [past, setPast] = useState(false); // the symbol has scrolled away, so there's nothing to join

  useLayoutEffect(() => {
    const el = ref.current;
    const side = el?.querySelector(".turn-q > div");
    const answers = el?.querySelector(".turn-a");
    if (!el || !side || !answers) return;
    let watched: Element | null = null;
    let was = "";
    const seen = new IntersectionObserver(([e]) => setPast(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root: el.closest(".scroll"), rootMargin: "-70px 0px 0px 0px" });
    const find = (): Join | null => {
      const slot = el.querySelector(SYMBOL);
      if (slot !== watched) {
        if (watched) seen.unobserve(watched);
        if (slot) seen.observe(slot);
        watched = slot;
      }
      const q = el.querySelector(".turn-q .q");
      // Nobody to join to, or something open in between: no line, and no underline that looks like a link.
      if (!slot || !q || q.classList.contains("cut") || el.querySelector(".turn-a > .earlier .reply")) return null;
      const { rows, size } = rowsOf(q, side);
      const row = rows.at(-1);
      if (!row) return null;
      const fat = Math.max(4.5, fatOf(size));
      const bars = [
        { left: row.x0, top: row.y - 1.6, width: row.x1 - row.x0, height: 3.2 },
        ...rows.flatMap((r) => r.marks.map(([a, b]) => ({ left: a, top: r.y - fat / 2, width: b - a, height: fat }))),
      ];
      // On a computer the question stays in sight as the answer scrolls, so go by where it belongs, not where it is now.
      const home = side.parentElement!;
      const at = { ...boxIn(side, el), y: boxIn(home, el).y + home.clientTop };
      const { a } = ends(slot.getAttribute("data-who") as AgentId, boxIn(slot, el), wide);
      const y = at.y + row.y;
      const [x0, x1] = [at.x + row.x0, at.x + row.x1];
      return { bars, d: pathOf(wide ? across([x1, y], a, at.x + at.w) : downTo(a, [x0, y], LEFT)) };
    };
    const draw = () => {
      const next = find();
      const sign = JSON.stringify(next);
      if (sign === was) return; // an answer being written changes the height all the time
      was = sign;
      setJoin(next);
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(side);
    watch.observe(answers);
    // On a computer the sheet fills the window whatever is on it, so what's on it is watched too.
    const each = (list: Iterable<Node>, fn: (el: Element) => void) => [...list].forEach((n) => n instanceof Element && fn(n));
    each(answers.children, (n) => watch.observe(n));
    const changes = new MutationObserver((list) => {
      for (const m of list) {
        each(m.addedNodes, (n) => watch.observe(n));
        each(m.removedNodes, (n) => watch.unobserve(n));
      }
      draw();
    });
    changes.observe(answers, { childList: true });
    let here = true;
    void document.fonts?.ready.then(() => here && draw());
    return () => {
      here = false;
      watch.disconnect();
      changes.disconnect();
      seen.disconnect();
    };
  }, [face, wide]);

  return (
    <section ref={ref} className={`turn ${face in AGENTS ? `c-${face}` : "c-none"}`} data-face={face}>
      <div className="turn-q">
        <div>
          {question}
          {join?.bars.map((b, i) => (
            <span key={i} className={`under${fresh ? " draw" : ""}`} style={b} aria-hidden="true" />
          ))}
        </div>
      </div>
      <div className="turn-a">{children}</div>
      {join && (
        <svg className={`join${fresh ? " draw" : ""}${past && wide ? " past" : ""}`} aria-hidden="true">
          <path d={join.d} pathLength={1} />
        </svg>
      )}
    </section>
  );
}
