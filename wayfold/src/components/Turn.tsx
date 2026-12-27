"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AGENTS, type AgentId } from "@/lib/crew";
import type { Face } from "@/lib/front";
import { DOWN, RIGHT, bend, boxIn, cubic, glyph, rowsOf, type Pt } from "@/lib/line";

type Join = { under: { left: number; top: number; width: number }; d?: string };

const pathOf = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** One question on its answerer's paper, and what came back on a clean sheet, joined by a line. */
export function Turn({ face, fresh, wide, question, children }: { face: Face; fresh: boolean; wide: boolean; question: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [join, setJoin] = useState<Join | null>(null);
  const [past, setPast] = useState(false); // the symbol has scrolled away, so there's nothing to join

  useLayoutEffect(() => {
    const el = ref.current;
    const side = el?.querySelector(".turn-q > div");
    if (!el || !side) return;
    const draw = () => {
      const q = el.querySelector(".turn-q .q");
      const row = q && rowsOf(q, side).rows.at(-1);
      if (!row || q.classList.contains("cut")) return setJoin(null);
      const under = { left: row.x0, top: row.y - 1.5, width: row.x1 - row.x0 };
      const slot = el.querySelector(".turn-a .reply > .who > .slot");
      if (!slot) return setJoin({ under });
      const at = boxIn(side, el);
      const b = boxIn(slot, el);
      const a = glyph(slot.getAttribute("data-who") as AgentId, b.x, b.y, b.w, wide)[0];
      const y = at.y + row.y;
      const [x0, x1] = [at.x + row.x0, at.x + row.x1];
      const pts = wide ? bend([x1, y], RIGHT, a, [0.25, -0.97], 0.5) : cubic([x0, y], [x0 - 12, y], [a[0], a[1] - (a[1] - y) * 0.75], a);
      setJoin({ under, d: a[1] > y - 400 && (wide || a[1] > y) ? pathOf(pts) : pathOf(bend([x1, y], RIGHT, a, DOWN)) });
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(side);
    const slot = el.querySelector(".turn-a .reply > .who > .slot");
    let seen: IntersectionObserver | undefined;
    if (slot) {
      watch.observe(slot.closest(".who") ?? slot);
      seen = new IntersectionObserver(([e]) => setPast(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root: el.closest(".scroll"), rootMargin: "-70px 0px 0px 0px" });
      seen.observe(slot);
    }
    let here = true;
    void document.fonts?.ready.then(() => here && draw());
    return () => {
      here = false;
      watch.disconnect();
      seen?.disconnect();
    };
  }, [face, wide]);

  return (
    <section ref={ref} className={`turn ${face in AGENTS ? `c-${face}` : "c-none"}`} data-face={face}>
      <div className="turn-q">
        <div>
          {question}
          {join && <span className={`under${fresh ? " draw" : ""}`} style={join.under} aria-hidden="true" />}
        </div>
      </div>
      <div className="turn-a">{children}</div>
      {join?.d && (
        <svg className={`join${fresh ? " draw" : ""}${past && wide ? " past" : ""}`} aria-hidden="true">
          <path d={join.d} pathLength={1} />
        </svg>
      )}
    </section>
  );
}
