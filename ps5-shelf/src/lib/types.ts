import type { GameStatus, Platform } from "./progress";

export type Game = {
  id: string;
  title: string;
  platform: Platform;
  status: GameStatus;
  progressPct: number;
  hoursPlayed: number;
  trophiesEarned: number | null;
  trophiesTotal: number | null;
  platinum: boolean;
  notes: string;
  lastPlayedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Session = {
  id: string;
  gameId: string;
  gameTitle: string;
  startedAt: string;
  endedAt: string | null;
  minutes: number | null;
  remote: boolean;
  device: string;
  notes: string;
};

export type ConsoleRecord = {
  nickname: string;
  onlineId: string;
  restModeReady: boolean;
  remotePlayEnabled: boolean;
  notes: string;
};
