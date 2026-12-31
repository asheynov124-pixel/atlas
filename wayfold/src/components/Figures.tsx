import { AGENTS, type AgentId } from "@/lib/crew";
import type { Face } from "@/lib/front";
import { GLYPH } from "@/lib/glyphs";

// The symbol of each kind of help, and the app's own.

const MARK = "M3 6.500 8 18 12 8.500 16 18 21 6.500";
const TRIP = "M5 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M7.500 17.500H16a4 4 0 0 0 0-8H9.500a3.250 3.250 0 0 1 0-6.500H19";
const THREE = "M4.500 19 7 5M12 19V5M19.500 19 17 5";

const shape = (who: Face | "skill") => (who === "skill" ? I.skill : who in AGENTS ? GLYPH[who as AgentId] : who === "trip" ? TRIP : who === "three" ? THREE : MARK);

/** A kind of help as a tile in its own colour. Decorative: whoever uses it says the name in words too. */
export function Figure({ who, size = 36 }: { who: Face | "skill"; size?: number }) {
  return (
    <span className={`badge c-${who}`} data-who={who} style={{ "--size": `${size}px` } as React.CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d={shape(who)} />
      </svg>
    </span>
  );
}

/** The app's mark. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M4 10 18 15V59L4 54z" fill="#F5CF66" />
      <path d="M18 15 32 10V54L18 59z" fill="#F29DBE" />
      <path d="M32 10 46 15V59L32 54z" fill="#8FC0E8" />
      <path d="M46 15 60 10V54L46 59z" fill="#8FD0BC" />
      <path d="M10 21 21 47 32 25 43 47 54 21" fill="none" stroke="#14191F" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={d === I.more ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
  home: "M4 11 12 4l8 7v9h-5.500v-5.500h-5V20H4z",
  write: "M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6M10 14l.500-3L18 3.500l2.500 2.500L13 13.500z",
  chats: "M4 5h16v11H10l-5 4v-4H4z",
  kept: "M7 4h10v16l-5-4-5 4z",
  bell: "M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500a2.200 2.200 0 0 0 4 0",
  onit: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.500l3 3 5-6.500",
  apps: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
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
  down: "M6 9l6 6 6-6",
  right: "M5 12h14M13 6l6 6-6 6",
  into: "M9.500 6l6 6-6 6",
  money: "M3.500 7.500a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2zM3.500 10h17",
  skill: "M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6",
  warn: "M12 4 2.500 20h19zM12 10v4M12 17h.01",
  play: "M8 5v14l11-7z",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  sync: "M4 11a8 8 0 0 1 14-4.500l2 2M20 4v4.500h-4.500M20 13a8 8 0 0 1-14 4.500l-2-2M4 20v-4.500h4.500",
} as const;
