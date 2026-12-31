"use client";

// What this device has spent today, and the daily limit that pauses new messages.

const SPENT_KEY = "wf_fluid_v1";
const LIMIT_KEY = "wf_limit_v1";
const MORE_KEY = "wf_more_v1";

export const DEFAULT_LIMIT = Number(process.env.NEXT_PUBLIC_WAYFOLD_TANK_USD || "5");

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

const memory = new Map<string, string>(); // used when the browser won't save, so the limit still holds

/** A number saved for today only: yesterday's reads as null. */
function readToday(key: string, field: string): number | null {
  try {
    const v = JSON.parse(read(key) ?? "null") as Record<string, unknown> | null;
    const n = v?.[field];
    return v?.day === today() && typeof n === "number" ? n : null;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    return memory.get(key) ?? localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(key, text);
    memory.delete(key);
  } catch {
    memory.set(key, text);
  }
}

export const loadSpent = () => readToday(SPENT_KEY, "spent") ?? 0;

export function addSpent(usd: number): number {
  const spent = loadSpent() + usd;
  write(SPENT_KEY, { day: today(), spent });
  return spent;
}

/** Dollars a day, or null for no limit. */
export function loadLimit(): number | null {
  try {
    const v = JSON.parse(read(LIMIT_KEY) ?? "0") as unknown;
    if (v === "none") return null;
    return typeof v === "number" && v > 0 ? v : DEFAULT_LIMIT;
  } catch {
    return DEFAULT_LIMIT;
  }
}

export function saveLimit(limit: number | null) {
  write(LIMIT_KEY, limit ?? "none");
  write(MORE_KEY, null);
}

/** Let today go one more limit's worth past where it is now. */
export function allowMore() {
  const limit = loadLimit();
  if (limit) write(MORE_KEY, { day: today(), upTo: loadSpent() + limit });
}

/** Dollars left of today's limit. */
export function leftToday(): number {
  const limit = loadLimit();
  return limit === null ? Infinity : Math.max(limit, readToday(MORE_KEY, "upTo") ?? 0) - loadSpent();
}

/** Whether a new message may start. A reply already on its way always finishes. */
export const roomToday = () => leftToday() > 0;

export function money(usd: number): string {
  return usd > 0 && usd < 0.01 ? "under 1¢" : `$${usd.toFixed(2)}`;
}
