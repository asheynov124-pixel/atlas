export const STATUSES = ["backlog", "playing", "paused", "completed", "dropped"] as const;
export type GameStatus = (typeof STATUSES)[number];

export const PLATFORMS = ["ps5", "ps4"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type GameInput = {
  title: string;
  platform: Platform;
  status: GameStatus;
  progressPct: number;
  hoursPlayed: number;
  trophiesEarned: number | null;
  trophiesTotal: number | null;
  platinum: boolean;
  notes: string;
};

export function isStatus(value: unknown): value is GameStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === "string" && (PLATFORMS as readonly string[]).includes(value);
}

export function clampPercent(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

export function clampHours(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export function clampCount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

export function cleanTitle(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, 120);
}

export function cleanNotes(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 2000);
}

export function nextStatus(status: GameStatus, progressPct: number): GameStatus {
  if (progressPct >= 100) return "completed";
  if (progressPct > 0 && status === "backlog") return "playing";
  if (progressPct < 100 && status === "completed") return "playing";
  return status;
}

export function trophyPercent(earned: number | null, total: number | null): number | null {
  if (earned === null || total === null || total <= 0) return null;
  return clampPercent((earned / total) * 100);
}

export function parseGameInput(body: Record<string, unknown>, fallback?: Partial<GameInput>): GameInput | string {
  const title = cleanTitle(body.title ?? fallback?.title ?? "");
  if (title === "") return "Give the game a title.";
  const platform = isPlatform(body.platform) ? body.platform : (fallback?.platform ?? "ps5");
  const status = isStatus(body.status) ? body.status : (fallback?.status ?? "backlog");
  const progressPct = clampPercent(body.progressPct ?? fallback?.progressPct ?? 0);
  const hoursPlayed = clampHours(body.hoursPlayed ?? fallback?.hoursPlayed ?? 0);
  const trophiesEarned = clampCount(body.trophiesEarned ?? fallback?.trophiesEarned ?? null);
  const trophiesTotal = clampCount(body.trophiesTotal ?? fallback?.trophiesTotal ?? null);
  if (trophiesEarned !== null && trophiesTotal !== null && trophiesEarned > trophiesTotal) {
    return "Trophies earned cannot be more than the total.";
  }
  const platinum = Boolean(body.platinum ?? fallback?.platinum ?? false);
  const notes = cleanNotes(body.notes ?? fallback?.notes ?? "");
  return {
    title,
    platform,
    status: nextStatus(status, progressPct),
    progressPct,
    hoursPlayed,
    trophiesEarned,
    trophiesTotal,
    platinum,
    notes,
  };
}

export type LibraryStats = {
  total: number;
  playing: number;
  completed: number;
  backlog: number;
  hours: number;
  averageProgress: number;
};

export function libraryStats(
  games: { status: GameStatus; progressPct: number; hoursPlayed: number }[],
): LibraryStats {
  const total = games.length;
  const playing = games.filter((g) => g.status === "playing").length;
  const completed = games.filter((g) => g.status === "completed").length;
  const backlog = games.filter((g) => g.status === "backlog").length;
  const hours = Math.round(games.reduce((sum, g) => sum + g.hoursPlayed, 0) * 100) / 100;
  const averageProgress =
    total === 0 ? 0 : Math.round(games.reduce((sum, g) => sum + g.progressPct, 0) / total);
  return { total, playing, completed, backlog, hours, averageProgress };
}

export function addSessionHours(hoursPlayed: number, minutes: number): number {
  return clampHours(hoursPlayed + minutes / 60);
}
