import type { AgentId, Pick } from "@/lib/crew";
import { AGENTS } from "@/lib/crew";

// The crew. Each one has a symbol for the job, on a disc in their own colour.

const INK = "#14212B";
const SIGN: Record<AgentId, string> = {
  voss: "M10.5 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.300 15.300 20.500 20.500M7.500 10.500a3 3 0 0 1 3-3",
  chassis: "M14.500 5.500a4 4 0 0 0-5 5L4 16l4 4 5.500-5.500a4 4 0 0 0 5-5L16 12l-2.500-.5L13 9z",
  vee: "M4 10v4h3l7 4V6l-7 4zM17 9.500a4 4 0 0 1 0 5M19.500 7a8 8 0 0 1 0 10",
  quill: "M20 4C12 4 7 9 6 18M6 18l-2 3M6 18c6 1 11-2 12-8h-4M20 4c0 2-.5 4-2 6",
  milo: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM16 8l-2.500 5.500L8 16l2.500-5.500z",
  pip: "M4 6.500h16v14H4zM4 11h16M8.500 4v4M15.500 4v4M9 15.500l2 2 4-3.500",
  blip: "M12 3c4 5 6.500 8 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3zM12 17.500a3 3 0 0 0 3-3",
};

/** A crew member, or the Auto sign. Decorative: the name is always written beside it. */
export function Figure({ who, size = 40, thinking }: { who: Pick; size?: number; thinking?: boolean }) {
  if (who === "auto") {
    return (
      <svg className="fig" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <path d="M32 3 61 32 32 61 3 32z" fill="var(--marker)" stroke="var(--marker)" strokeWidth="4" strokeLinejoin="round" />
        <path d="M32 49V33M32 33 21 22M32 33 43 22M21 30v-8h8M43 30v-8h-8" fill="none" stroke={INK} strokeWidth="3.500" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className={`fig${thinking ? " thinking" : ""}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill={AGENTS[who].color} />
      <path d={SIGN[who]} transform="translate(14 14) scale(1.500)" fill="none" stroke="#fff" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" />
      {thinking && <circle className="sweep" cx="32" cy="32" r="29" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray="42 141" />}
    </svg>
  );
}

/** The mark: a map folded in three, with a route across it. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M4 14 23 6v44L4 58z" fill="#1C5F69" />
      <path d="M23 6 42 14v44L23 50z" fill="#3C8579" />
      <path d="M42 14 60 6v44L42 58z" fill="#8DB9A0" />
      <path d="M12 26 19 42 32 24 45 42 53 20" fill="none" stroke="#F0502B" strokeWidth="6.500" strokeLinecap="round" strokeLinejoin="round" />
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
