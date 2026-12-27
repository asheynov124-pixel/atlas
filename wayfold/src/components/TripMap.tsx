import { AGENTS } from "@/lib/crew";
import type { Trip } from "@/lib/trips";
import { Figure, I, Icon } from "./Figures";
import { Terrain, useLight } from "./Terrain";

// The road a trip takes, drawn for however many stops it has. Two drawings, for phones and wide screens.

type P = [number, number];
type Layout = { w: number; h: number; at: P[]; legs: string[] };

function layout(n: number, per: number, w: number, row: number): Layout {
  const at = Array.from({ length: n }, (_, i): P => {
    const r = Math.floor(i / per);
    const c = i % per;
    const x = ((r % 2 ? per - 1 - c : c) + 0.5) * (w / per);
    return [n <= per ? ((i + 0.5) * w) / n : x, r * row + 44 + (i % 2 ? 8 : -6)];
  });
  const legs = at.map(([x, y], i) => {
    const [px, py] = at[i - 1] ?? [-12, y + 22];
    const turns = i > 0 && Math.floor(i / per) !== Math.floor((i - 1) / per) && n > per;
    if (turns) {
      const out = Math.floor((i - 1) / per) % 2 ? -1 : 1;
      const far = (w / per) * 0.62;
      return `M${px} ${py}C${px + out * far} ${py} ${x + out * far} ${y} ${x} ${y}`;
    }
    const mid = (px + x) / 2;
    return `M${px} ${py}C${mid} ${py} ${mid} ${y} ${x} ${y}`;
  });
  return { w, h: Math.ceil(n / per) * row + 10, at, legs };
}

function Drawing({ m, done, going, className }: { m: Layout; done: number; going: number; className: string }) {
  const { w, h, legs } = m;
  const roads = legs.join("");
  return (
    <svg className={className} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={roads} className="trail" />
      {done > 0 && <path d={legs.slice(0, done).join("")} className="been-edge" />}
      {done > 0 && <path d={legs.slice(0, done).join("")} className="been" />}
      {going >= 0 && <path d={legs[going]} className="way" />}
    </svg>
  );
}

export function TripMap({ trip, onStop }: { trip: Trip; onStop: (i: number) => void }) {
  const n = trip.stops.length;
  const phone = layout(n, 2, 320, 112);
  const wide = layout(n, 3, 720, 116);
  const first = trip.stops.findIndex((s) => s.state !== "done");
  const done = first < 0 ? n : first;
  const going = trip.state === "going" || trip.state === "paused" ? first : -1;
  return (
    <div className="map trip-map" data-light={useLight()} style={{ "--h": `${phone.h}px`, "--wh": `${wide.h}px` } as React.CSSProperties} role="group" aria-label="The stops on this trip">
      <Terrain />
      <Drawing m={phone} done={done} going={going} className="map-phone" />
      <Drawing m={wide} done={done} going={going} className="map-wide" />
      {trip.stops.map((s, i) => {
        const a = AGENTS[s.who];
        const pos = (m: Layout, k: 0 | 1) => `${(m.at[i][k] / (k ? m.h : m.w)) * 100}%`;
        const style = { "--x": pos(phone, 0), "--y": pos(phone, 1), "--wx": pos(wide, 0), "--wy": pos(wide, 1) } as React.CSSProperties;
        return (
          <button key={s.id} className="stop" style={style} aria-current={i === going ? "step" : undefined} onClick={() => onStop(i)}>
            <Figure who={s.who} size={44} thinking={i === going && trip.state === "going"} />
            <span className="stop-name">
              <b>
                {s.state === "done" ? <Icon d={I.check} size={13} /> : `${i + 1}.`} {a.role}
              </b>
              <span>{a.name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
