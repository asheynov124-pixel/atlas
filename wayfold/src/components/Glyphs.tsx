import type { Agent } from "@/lib/crew";

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13.5" fill="none" stroke="#8BE04E" strokeWidth="2" />
      <path d="M16 6.5a9.5 9.5 0 0 1 9.5 9.5 6.5 6.5 0 0 1-6.5 6.5 4.5 4.5 0 0 1-4.5-4.5 2.5 2.5 0 0 1 2.5-2.5" fill="none" stroke="#3FD9C9" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Swirl({ size = 18, spin = true }: { size?: number; spin?: boolean }) {
  return (
    <svg className={spin ? "pn-swirl" : undefined} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 4a12 12 0 0 1 12 12 8 8 0 0 1-8 8 5.5 5.5 0 0 1-5.5-5.5A3.5 3.5 0 0 1 18 15" fill="none" stroke="#8BE04E" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Blip({ size = 58 }: { size?: number }) {
  return (
    <svg className="pn-bob" width={size} height={(size * 64) / 58} viewBox="0 0 58 64" aria-hidden="true">
      <path d="M29 4C29 4 8 28 8 41a21 21 0 0 0 42 0C50 28 29 4 29 4z" fill="#142017" stroke="#8BE04E" strokeWidth="2" />
      <circle cx="29" cy="40" r="8" fill="#F5EDE0" />
      <circle cx="30" cy="41" r="4" fill="#0B0D0C" />
    </svg>
  );
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function AgentAv({ agent, size = 26 }: { agent: Agent; size?: number }) {
  const g = Math.round(size * 0.6);
  return (
    <span className={size > 30 ? "px-av" : "av-sm"} style={{ width: size, height: size, background: hexA(agent.color, 0.14) }}>
      <svg width={g} height={g} viewBox="0 0 24 24" fill="none" stroke={agent.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={agent.glyph} />
      </svg>
    </span>
  );
}

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const I = {
  plus: "M12 5v14M5 12h14",
  menu: "M4 7h16M4 12h16M4 17h16",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M7 7h10v10H7z",
  copy: "M9 9h10v10H9zM5 15V5h10",
  fork: "M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 1 3 3v6M6 21v-4",
  reroll: "M4 4v6h6M20 20v-6h-6M5.6 15a7 7 0 0 0 12.3 2M18.4 9A7 7 0 0 0 6.1 7",
  check: "M5 12l5 5 9-10",
  crew: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a6 6 0 0 1 12 0M12 20a6 6 0 0 1 10 0",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
};
