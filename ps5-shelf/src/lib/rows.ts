import type { Game, Session, ConsoleRecord } from "./types";
import type { GameStatus, Platform } from "./progress";

type GameRow = {
  id: string;
  title: string;
  platform: Platform;
  status: GameStatus;
  progress_pct: number;
  hours_played: string | number;
  trophies_earned: number | null;
  trophies_total: number | null;
  platinum: boolean;
  notes: string;
  last_played_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
};

type SessionRow = {
  id: string;
  game_id: string;
  game_title: string;
  started_at: string | Date;
  ended_at: string | Date | null;
  minutes: number | null;
  remote: boolean;
  device: string;
  notes: string;
};

type ConsoleRow = {
  nickname: string;
  online_id: string;
  rest_mode_ready: boolean;
  remote_play_enabled: boolean;
  notes: string;
};

function iso(value: string | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapGame(row: GameRow): Game {
  return {
    id: row.id,
    title: row.title,
    platform: row.platform,
    status: row.status,
    progressPct: Number(row.progress_pct),
    hoursPlayed: Number(row.hours_played),
    trophiesEarned: row.trophies_earned,
    trophiesTotal: row.trophies_total,
    platinum: Boolean(row.platinum),
    notes: row.notes,
    lastPlayedAt: iso(row.last_played_at),
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

export function mapSession(row: SessionRow): Session {
  return {
    id: row.id,
    gameId: row.game_id,
    gameTitle: row.game_title,
    startedAt: iso(row.started_at) ?? new Date().toISOString(),
    endedAt: iso(row.ended_at),
    minutes: row.minutes,
    remote: Boolean(row.remote),
    device: row.device,
    notes: row.notes,
  };
}

export function mapConsole(row: ConsoleRow | undefined): ConsoleRecord {
  return {
    nickname: row?.nickname ?? "PS5",
    onlineId: row?.online_id ?? "",
    restModeReady: Boolean(row?.rest_mode_ready),
    remotePlayEnabled: Boolean(row?.remote_play_enabled),
    notes: row?.notes ?? "",
  };
}
