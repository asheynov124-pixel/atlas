import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AGENTS, type AgentId } from "@/lib/crew";
import { DOWN, bend, boxIn, cubic, glyph, ink, type Pt } from "@/lib/line";
import type { Trip, TripStop } from "@/lib/trips";
import { Glyph } from "./Figures";

// A trip, folded like a map: a panel for each stop, and one line through them. Solid where the crew has been.

type Leg = { d: string; from: string; to: string; box: [Pt, Pt] };

const pathOf = (pts: Pt[]) => pts.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** The line through the symbols in here, in order. With `into`, it carries on from the last one and becomes that part's edge. */
export function useLegs(ref: RefObject<HTMLElement | null>, key: string, into?: string, ahead?: (i: number) => boolean) {
  const id = useId();
  const [legs, setLegs] = useState<Leg[]>([]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const draw = () => {
      const slots = [...el.querySelectorAll(".slot")];
      const across = slots.length > 1 && Math.abs(slots[1].getBoundingClientRect().top - slots[0].getBoundingClientRect().top) < 40;
      let end: Pt | null = null;
      let from = "";
      const next = slots.flatMap((s, i): Leg[] => {
        const b = boxIn(s, el);
        const g = glyph(s.getAttribute("data-who") as AgentId, b.x, b.y, b.w, across && i > 0);
        const a = g[0];
        const to = ink(s);
        const pts = !end ? null : across ? cubic(end, [end[0] + (a[0] - end[0]) * 0.45, end[1] + b.w * 0.5], [a[0] - b.w * 0.35, a[1] + b.w * 0.55], a) : bend(end, DOWN, a, DOWN, 0.45);
        const leg = pts && { d: pathOf(pts), from, to, box: [pts[0], pts[pts.length - 1]] as [Pt, Pt] };
        end = g[g.length - 1];
        from = to;
        return leg ? [leg] : [];
      });
      const goal = into && el.querySelector(into);
      const strip = el.querySelector(".three");
      if (end && goal && strip) {
        const [g, s] = [boxIn(goal, el), boxIn(strip, el)];
        const z: Pt = end;
        // Past the last name to the strip's far edge, down and out, back underneath, and into the verdict's edge.
        const [y, x] = [(s.y + s.h + g.y) / 2, g.x + 1.8];
        const r = Math.min(16, (g.y - s.y - s.h) / 2);
        const far = s.x + s.w - 8;
        const down = z[1] + Math.min(46, Math.max(24, (far - z[0]) * 0.5));
        const pts = [...cubic(z, [z[0] + (far - z[0]) * 0.55, z[1] + 4], [far, z[1] + 4], [far, down]), ...cubic([far, y - r], [far, y - r * 0.4], [far - r * 0.6, y], [far - r, y]), [x + r, y] as Pt, ...cubic([x + r, y], [x + r * 0.4, y], [x, y + r * 0.4], [x, y + r]), [x, g.y + 3] as Pt];
        next.push({ d: pathOf(pts), from, to: ink(el, "--ink"), box: [pts[0], pts[pts.length - 1]] });
      }
      setLegs(next);
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", draw);
    return () => {
      watch.disconnect();
      dark.removeEventListener("change", draw);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <svg className="legs" aria-hidden="true">
      {legs.map((l, i) => (
        <g key={i}>
          <linearGradient id={`${id}-${i}`} gradientUnits="userSpaceOnUse" x1={l.box[0][0]} y1={l.box[0][1]} x2={l.box[1][0]} y2={l.box[1][1] + 0.1}>
            <stop stopColor={l.from} />
            <stop offset="1" stopColor={l.to} />
          </linearGradient>
          <path d={l.d} stroke={`url(#${id}-${i})`} className={ahead?.(i + 1) ? "ahead" : undefined} />
        </g>
      ))}
    </svg>
  );
}

const say = (t: Trip, s: TripStop, i: number, at: number) => {
  if (s.skipped) return "Skipped";
  if (s.state === "done") return "Done";
  if (s.state === "cut") return "Cut short";
  if (t.state === "plan") return "";
  if (i !== at) return t.state === "stopped" ? "Not started" : i === at + 1 ? "Goes next" : "Still to come";
  if (t.state === "stopped") return "Stopped here";
  if (t.state === "paused") return "Waiting for you";
  return `${s.status || (s.text ? "Writing" : "Starting")}…`;
};

export function Leaves({ trip, onStop, verb }: { trip: Trip; onStop: (i: number) => void; verb: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const { stops, state } = trip;
  const first = stops.findIndex((s) => s.state !== "done");
  const at = first < 0 ? stops.length : first;
  const moving = state === "going" || state === "paused";

  const legs = useLegs(ref, `${stops.map((s) => s.who)}:${at}:${state}`, undefined, (i) => i > at || state === "plan");

  return (
    <ol ref={ref} className={`leaves${stops.length <= 4 ? " few" : ""}`} aria-label="The stops on this trip">
      {stops.map((s, i) => {
        const a = AGENTS[s.who];
        const now = moving && i === at;
        const line = say(trip, s, i, at);
        return (
          <li key={s.id} className={`leaf c-${s.who}${now ? " now" : ""}${state !== "plan" && i > at ? " later" : ""}`} aria-current={now ? "step" : undefined}>
            <span className="bg" aria-hidden="true" />
            <button onClick={() => onStop(i)} aria-label={`${verb} stop ${i + 1}: ${a.name}, ${a.role}. ${s.task} ${line}`}>
              <Glyph who={s.who} className={now && state === "going" ? "thinking" : ""} />
              <span className="leaf-text">
                <b>{s.task}</b>
                <small>
                  {i + 1}. {a.name}, {a.role}
                  {line && <em>{line}</em>}
                </small>
              </span>
            </button>
          </li>
        );
      })}
      {legs}
    </ol>
  );
}
