import { AGENTS, type AgentId, type Pick } from "@/lib/crew";
import { Figure } from "./Figures";
import { Terrain, useLight } from "./Terrain";

// The home page map: tap a stop to choose who answers. The trails have two layouts, one for phones and one for wide screens.

type Stop = Exclude<AgentId, "blip">;
type P = [number, number];
/** Each stop's trail starts where the one before it ends, and keeps clear of the names. */
type Layout = { w: number; h: number; start: P; at: Record<Stop, P>; leg: Record<Stop, string>; after: Partial<Record<Stop, Stop>>; cross: string };

const PHONE: Layout = {
  w: 390,
  h: 440,
  start: [195, 440],
  at: { voss: [70, 122], chassis: [203, 104], vee: [325, 146], quill: [88, 286], milo: [208, 232], pip: [322, 306] },
  leg: {
    quill: "C195 390 180 304 88 286",
    voss: "C6 276 -8 140 70 122",
    milo: "C195 384 129 352 129 290S156 232 208 232",
    chassis: "C300 232 300 104 203 104",
    vee: "C270 232 262 146 325 146",
    pip: "C195 390 240 306 322 306",
  },
  after: { voss: "quill", chassis: "milo", vee: "milo" },
  cross: "M70 122C110 86 160 92 203 104S290 110 325 146",
};

const WIDE: Layout = {
  w: 900,
  h: 420,
  start: [450, 420],
  at: { voss: [140, 130], chassis: [378, 108], vee: [640, 126], quill: [214, 282], milo: [450, 248], pip: [716, 268] },
  leg: {
    quill: "C450 360 360 290 214 282",
    voss: "C60 274 40 140 140 130",
    milo: "C450 370 350 360 350 300S390 248 450 248",
    chassis: "C540 248 500 108 378 108",
    vee: "C560 248 540 126 640 126",
    pip: "C450 350 580 268 716 268",
  },
  after: { voss: "quill", chassis: "milo", vee: "milo" },
  cross: "M140 130C220 84 300 92 378 108S560 100 640 126C710 146 716 200 716 268",
};

const STOPS = Object.keys(PHONE.at) as Stop[];

function Trails({ m, who, className }: { m: Layout; who: Pick; className: string }) {
  const from = (id: Stop) => `M${(m.after[id] ? m.at[m.after[id]] : m.start).join(" ")}${m.leg[id]}`;
  const before = who !== "auto" && who !== "blip" ? m.after[who] : undefined;
  const way = who === "auto" || who === "blip" ? "" : before ? from(before) + m.leg[who] : from(who);
  const box = { viewBox: `0 0 ${m.w} ${m.h}`, preserveAspectRatio: "none", "aria-hidden": true } as const;
  return (
    <>
      <svg className={className} {...box}>
        <path d={STOPS.map(from).join("") + m.cross} className="trail" />
      </svg>
      {way && (
        <svg key={who} className={`${className} rise`} {...box}>
          <path d={way} className="been-edge" />
          <path d={way} className="been" />
        </svg>
      )}
    </>
  );
}

export function MapPicker({ who, onPick }: { who: Pick; onPick: (p: Pick) => void }) {
  return (
    <div className="map" data-light={useLight()} role="group" aria-label="Choose who answers">
      <Terrain />
      <Trails m={PHONE} who={who} className="map-phone" />
      <Trails m={WIDE} who={who} className="map-wide" />
      {STOPS.map((id) => {
        const a = AGENTS[id];
        const pos = (m: Layout, i: 0 | 1) => `${(m.at[id][i] / (i ? m.h : m.w)) * 100}%`;
        const style = { "--x": pos(PHONE, 0), "--y": pos(PHONE, 1), "--wx": pos(WIDE, 0), "--wy": pos(WIDE, 1) } as React.CSSProperties;
        return (
          <button key={id} className="stop" style={style} aria-pressed={who === id} onClick={() => onPick(who === id ? "auto" : id)}>
            <Figure who={id} size={48} />
            <span className="stop-name">
              <b>{a.role}</b>
              <span>{a.name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
