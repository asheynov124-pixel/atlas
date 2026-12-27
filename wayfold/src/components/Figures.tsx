import { AGENTS, type AgentId } from "@/lib/crew";
import type { Face } from "@/lib/front";
import { GLYPH } from "@/lib/glyphs";

// The crew's symbols, and the app's own.

const MARK = "M3 6.500 8 18 12 8.500 16 18 21 6.500";
const TRIP = "M5 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M7.500 17.500H16a4 4 0 0 0 0-8H9.500a3.250 3.250 0 0 1 0-6.500H19";
const THREE = "M4.500 19 7 5M12 19V5M19.500 19 17 5";

/** A person's symbol by itself, in their own colour. The line runs into it, so it carries their name for the drawing. */
export function Glyph({ who, className = "" }: { who: AgentId; className?: string }) {
  return (
    <svg className={`slot ${className}`} data-who={who} viewBox="0 0 24 24" aria-hidden="true">
      <path d={GLYPH[who]} pathLength={100} />
    </svg>
  );
}

/** A person as a badge. Decorative: whoever uses it says the name in words too, or hides it for screen readers only. */
export function Figure({ who, size = 40, thinking }: { who: Face; size?: number; thinking?: boolean }) {
  const own = who in AGENTS;
  return (
    <svg className={`fig ${own ? `c-${who}` : "plain"}${thinking ? " thinking" : ""}`} data-who={who} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill={own ? AGENTS[who as AgentId].color : undefined} />
      <path d={own ? GLYPH[who as AgentId] : who === "trip" ? TRIP : who === "three" ? THREE : MARK} transform="translate(15 15) scale(1.42)" fill="none" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" />
      {thinking && <circle className="sweep" cx="32" cy="32" r="29" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray="42 141" />}
    </svg>
  );
}

/** The app's mark: a sheet folded in four, and one line across it. */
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
  ask: "M4 20h16M6 15.500 16.500 5l2.500 2.500L8.500 18H6z",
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
