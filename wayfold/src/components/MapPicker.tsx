import { AGENTS, type AgentId, type Pick } from "@/lib/crew";
import { Figure } from "./Figures";

// The home page map: tap a stop to choose who answers. Two drawings, one for phones and one for wide screens.

type Stop = Exclude<AgentId, "blip">;
type Seg = "trunk" | "milo" | "quill" | "voss" | "chassis" | "vee" | "pip";
type Layout = { w: number; h: number; at: Record<Stop, [number, number]>; seg: Record<Seg, string>; cross: string; way: Record<Stop, Seg[]>; water: string; parks: string[]; folds: number[] };

const PHONE: Layout = {
  w: 320,
  h: 336,
  at: { voss: [66, 74], chassis: [172, 57], vee: [264, 101], quill: [64, 214], milo: [168, 186], pip: [262, 236] },
  seg: {
    trunk: "M160 336V262",
    milo: "M160 262C160 236 168 220 168 186",
    quill: "M160 262C150 246 84 262 64 214",
    voss: "M64 214C54 180 66 150 66 74",
    chassis: "M168 186C168 140 172 120 172 57",
    pip: "M160 262C196 250 240 262 262 236",
    vee: "M262 236C284 190 250 150 264 101",
  },
  cross: "M66 74C100 90 130 57 172 57S230 74 264 101",
  way: { voss: ["trunk", "quill", "voss"], chassis: ["trunk", "milo", "chassis"], vee: ["trunk", "pip", "vee"], quill: ["trunk", "quill"], milo: ["trunk", "milo"], pip: ["trunk", "pip"] },
  water: "M0 262C44 244 84 288 130 276S214 286 240 308 292 326 320 316V336H0z",
  parks: ["M196 116c28-22 72-14 92 6s-4 42-34 42-84-28-58-48z", "M0 120c26-20 40-6 36 14S14 160 0 152z"],
  folds: [80, 160, 240],
};

const WIDE: Layout = {
  w: 720,
  h: 380,
  at: { voss: [104, 118], chassis: [272, 74], vee: [452, 96], quill: [180, 266], milo: [372, 232], pip: [612, 196] },
  seg: {
    trunk: "M360 380V316",
    milo: "M360 316C360 292 372 280 372 232",
    quill: "M360 316C320 300 230 330 180 266",
    voss: "M180 266C130 230 104 200 104 118",
    chassis: "M372 232C372 160 272 170 272 74",
    vee: "M372 232C400 170 452 180 452 96",
    pip: "M360 316C450 300 612 310 612 196",
  },
  cross: "M104 118C160 64 214 66 272 74S390 80 452 96 600 100 612 196",
  way: { voss: ["trunk", "quill", "voss"], chassis: ["trunk", "milo", "chassis"], vee: ["trunk", "milo", "vee"], quill: ["trunk", "quill"], milo: ["trunk", "milo"], pip: ["trunk", "pip"] },
  water: "M0 320C90 296 150 346 250 330S430 340 510 322 650 336 720 296V380H0z",
  parks: ["M470 176c40-30 90-18 104 8s-10 54-50 54-92-34-54-62z", "M0 40c50-30 78-6 66 22S20 104 0 92z", "M232 150c30-16 60-4 56 18s-36 30-58 18-16-28 2-36z"],
  folds: [120, 240, 360, 480, 600],
};

function Drawing({ m, who, className }: { m: Layout; who: Pick; className: string }) {
  const roads = [...Object.values(m.seg), m.cross].join("");
  const way = who === "auto" || who === "blip" ? "" : m.way[who].map((s) => m.seg[s]).join("");
  return (
    <svg className={className} viewBox={`0 0 ${m.w} ${m.h}`} preserveAspectRatio="none" aria-hidden="true">
      <rect width={m.w} height={m.h} fill="var(--land)" />
      <path d={m.water} fill="var(--water)" />
      {m.parks.map((d) => (
        <path key={d} d={d} fill="var(--park)" />
      ))}
      <path d={roads} className="road-edge" />
      <path d={roads} className="road" />
      {way && <path key={who} d={way} className="way" />}
      {m.folds.map((x, i) => (
        <g key={x}>
          <path d={`M${x} 0V${m.h}`} stroke="#000" strokeOpacity=".07" strokeWidth="1.500" />
          {i % 2 === 0 && <rect x={x} width={(m.folds[i + 1] ?? m.w) - x} height={m.h} fill="#000" fillOpacity=".035" />}
        </g>
      ))}
    </svg>
  );
}

export function MapPicker({ who, onPick }: { who: Pick; onPick: (p: Pick) => void }) {
  return (
    <div className="map" role="group" aria-label="Choose who answers">
      <Drawing m={PHONE} who={who} className="map-phone" />
      <Drawing m={WIDE} who={who} className="map-wide" />
      {(Object.keys(PHONE.at) as Stop[]).map((id) => {
        const a = AGENTS[id];
        const pos = (m: Layout, i: 0 | 1) => `${(m.at[id][i] / (i ? m.h : m.w)) * 100}%`;
        const style = { "--x": pos(PHONE, 0), "--y": pos(PHONE, 1), "--wx": pos(WIDE, 0), "--wy": pos(WIDE, 1) } as React.CSSProperties;
        return (
          <button key={id} className="stop" style={style} aria-pressed={who === id} onClick={() => onPick(who === id ? "auto" : id)}>
            <Figure who={id} size={46} />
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
