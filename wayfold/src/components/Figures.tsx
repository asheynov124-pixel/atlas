import type { AgentId, Pick } from "@/lib/crew";
import { AGENTS } from "@/lib/crew";

// The crew, as folded paper. Each one is shaped like the job. `.eyes` blink while they think.

const INK = "#14212B";
/** One fold of paper. `m` lightens (+) or darkens (-) the crew member's colour, in percent. */
const Fold = ({ d, m = 0 }: { d: string; m?: number }) => (
  <path d={`M${d}z`} style={{ fill: m ? `color-mix(in srgb, currentColor ${100 - Math.abs(m)}%, ${m > 0 ? "#fff" : "#0c1a26"})` : "currentColor" }} />
);
const Line = ({ d, w = 2.4, edge }: { d: string; w?: number; edge?: boolean }) => (
  <path d={d} fill="none" stroke={edge ? "var(--ink)" : INK} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
);
const Eye = ({ x, y, r = 5 }: { x: number; y: number; r?: number }) => (
  <>
    <circle cx={x} cy={y} r={r} fill="#fff" />
    <circle cx={x + r * 0.2} cy={y + r * 0.1} r={r * 0.5} fill={INK} />
  </>
);

const BODY: Record<AgentId, React.ReactNode> = {
  voss: (
    <>
      <Fold d="39 45 45 39 61 54 54 61" m={-35} />
      <Fold d="27 3 44 10 51 27 44 44 27 51 10 44 3 27 10 10" />
      <Fold d="27 3 44 10 51 27 44 44 27 51" m={-18} />
      <path d="M27 11 38 16 43 27 38 38 27 43 16 38 11 27 16 16z" fill="#EAF6FB" />
      <g className="eyes">
        <circle cx="28" cy="28" r="8.5" fill={INK} />
        <circle cx="31" cy="25" r="2.8" fill="#fff" />
      </g>
    </>
  ),
  chassis: (
    <>
      <Fold d="3 41 13 37 21 20 44 20 53 36 61 41 58 51 6 51" />
      <Fold d="44 20 53 36 61 41 58 51 32 51 34 20" m={-16} />
      <path d="M24 24h17l6 12H18z" fill="#EAF6FB" />
      <g className="eyes">
        <Eye x={27} y={31} r={4.6} />
        <Eye x={38} y={31} r={4.6} />
      </g>
      <Fold d="10 55 26 55 23 59 13 59" m={45} />
      <Fold d="38 55 54 55 51 59 41 59" m={45} />
      <Line d="M27 44q5 4 10 0" />
    </>
  ),
  vee: (
    <>
      <Fold d="6 11 57 6 59 43 32 45 18 60 19 46 7 44" />
      <Fold d="57 6 59 43 32 45" m={-18} />
      <g className="eyes">
        <Eye x={24} y={25} r={6} />
        <Eye x={41} y={24} r={6} />
      </g>
      <Line d="M17 18l-4-3M21 16l-2-4M46 16l3-4M49 19l5-2" />
      <Line d="M27 36q6 5 12 0" />
    </>
  ),
  quill: (
    <>
      <Fold d="3 47 24 11 37 40" m={35} />
      <Fold d="3 47 37 40 31 57" m={-22} />
      <Fold d="24 11 48 17 47 36 31 57 27 34" />
      <Fold d="48 17 47 36 31 57 38 32" m={-15} />
      <path d="M47 21 63 28 47 32z" fill="var(--ink)" />
      <path d="M51 27h7" stroke="var(--paper)" strokeWidth="1.6" />
      <g className="eyes">
        <Eye x={39} y={25} />
      </g>
    </>
  ),
  milo: (
    <>
      <Fold d="32 4 62 57 2 57" />
      <Fold d="32 4 62 57 32 57" m={-16} />
      <g className="eyes">
        <Eye x={24} y={40} r={5.6} />
        <Eye x={40} y={40} r={5.6} />
      </g>
      <Line d="M16 32l9-5M48 32l-9-5" />
      <Line d="M26 51q3-3 6 0t6 0" />
    </>
  ),
  pip: (
    <>
      <Line d="M32 24V12M16 11l16 2 16-2" w={3} edge />
      <Fold d="6 24 58 24 58 58 6 58" />
      <Fold d="58 24 58 58 6 58" m={-14} />
      <Fold d="6 24 58 24 32 42" m={38} />
      <g className="eyes">
        <Eye x={23} y={47} r={4.6} />
        <Eye x={41} y={47} r={4.6} />
      </g>
      <Line d="M29 53q3 2 6 0" />
    </>
  ),
  blip: (
    <>
      <Fold d="32 2 53 34 48 52 32 61 16 52 11 34" />
      <Fold d="32 2 53 34 48 52 32 61" m={-16} />
      <Fold d="32 2 32 26 17 40 11 34" m={30} />
      <g className="eyes">
        <Eye x={24} y={41} r={5.6} />
        <Eye x={40} y={41} r={5.6} />
      </g>
      <Line d="M28 51q4 3 8 0" />
    </>
  ),
};

/** A crew member, or the Auto badge. Decorative: the name is always written beside it. */
export function Figure({ who, size = 40, thinking }: { who: Pick; size?: number; thinking?: boolean }) {
  if (who === "auto") {
    return (
      <svg className="fig" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <path d="M32 3 61 32 32 61 3 32z" fill="var(--marker)" />
        <path d="M32 3 61 32 32 61z" fill="#000" fillOpacity=".08" />
        <path d="M32 49V33M32 33 21 22M32 33 43 22M21 30v-8h8M43 30v-8h-8" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className={`fig${thinking ? " thinking" : ""}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ color: AGENTS[who].color }}>
      {BODY[who]}
    </svg>
  );
}

/** The mark: a map folded in three, with a route across it. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M4 14 23 6v44L4 58z" fill="#7CC4DF" />
      <path d="M23 6 42 14v44L23 50z" fill="#A9D494" />
      <path d="M42 14 60 6v44L42 58z" fill="#FFD84A" />
      <path d="M12 26 19 42 32 24 45 42 53 20" fill="none" stroke="#C9361A" strokeWidth="6.500" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const I = {
  plus: "M12 5v14M5 12h14",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M7 7h10v10H7z",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6 6 18",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
  map: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14",
  chats: "M4 5h16v11H10l-5 4v-4H4z",
  kept: "M7 4h10v16l-5-4-5 4z",
  copy: "M9 9h10v11H9zM5 15V4h10",
  check: "M5 12l5 5 9-10",
  road: "M7 21v-9M7 12c0-4 10-3 10-9M7 12V3",
  angle: "M4 8h14l-4-4M20 16H6l4 4",
  three: "M5 19l3-14M12 19V5M19 19 16 5",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  brain: "M12 5v14M12 6.500a3.500 3.500 0 0 0-6.500 1.800 3.800 3.800 0 0 0 0 7.400A3.500 3.500 0 0 0 12 17.500M12 6.500a3.500 3.500 0 0 1 6.500 1.800 3.800 3.800 0 0 1 0 7.400 3.500 3.500 0 0 1-6.500 1.800",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.500 2.600 3.800 5.600 3.800 9s-1.300 6.400-3.800 9c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z",
  pin: "M9 3h6l-1 6 3 4H7l3-4zM12 13v8",
  pencil: "M4 20l4-1 11-11-3-3L5 16zM14 7l3 3",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  save: "M12 4v11M7 11l5 5 5-5M5 20h14",
  file: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  photo: "M4 6h16v13H4zM4 16l5-5 4 4 3-3 4 4",
  retry: "M20 11a8 8 0 1 0-2.300 6.200M20 5v6h-6",
  you: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.500-6 8-6s8 2 8 6",
  split: "M4 5h16v14H4zM12 5v14",
  grow: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
  past: "M4 12a8 8 0 1 0 2.500-5.800M4 4v5h5M12 8v5l3 2",
  open: "M12 16V5M7 9l5-5 5 5M5 20h14",
  trip: "M5 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 19h9a4 4 0 0 0 0-8H9a3.500 3.500 0 0 1 0-7h5M14 2v7l6-3.500z",
  sync: "M4 11a8 8 0 0 1 14-4.500l2 2M20 4v4.500h-4.500M20 13a8 8 0 0 1-14 4.500l-2-2M4 20v-4.500h4.500",
} as const;
