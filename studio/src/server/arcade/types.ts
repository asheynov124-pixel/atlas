/**
 * The shared contract for the Arcade: a playful way into the App factory's races and finished apps.
 * Chips are only for play. They can't be bought, sold or spent, and nothing gives more of them for spending more.
 */
import type { JobStatus, Side } from '../factory/types.js';

export const START_CHIPS = 100;
export const BETS = [0, 5, 10, 25] as const;
/** With fewer than the smallest bet, the house tops them up to this. */
export const TOP_UP = 20;
/** For the first time an app earns each metal. Racing isn't needed: the free app test earns them too. */
export const PRIZE = { gold: 25, silver: 10, bronze: 5 } as const;
export const GOLDS_FOR_LOOK = 3;

/** 'plain' until something has really tested the app as it is now. */
export type Metal = 'gold' | 'silver' | 'bronze' | 'plain';

export interface ArcadeCard {
  projectId: string;
  name: string;
  metal: Metal;
  /** What the metal is for, e.g. "9 of 10 checks passed". */
  line: string;
  /** What would earn a better one. Empty for gold. */
  next: string;
  /** The AI that built it, for apps from a race. */
  by: string | null;
  /** Its race, where "Finish it" lives. */
  jobId: string | null;
  /** A picture the app test took. */
  picture: string | null;
  at: number;
}

export interface Score {
  name: string;
  passed: number;
  of: number;
  serious: number;
}
export interface Result {
  /** 'none': it couldn't be judged fairly, so every chip goes back. */
  winner: Side | 'tie' | 'none';
  /** Null for a version that didn't work out. */
  a: Score | null;
  b: Score | null;
}

export interface ArcadeRace {
  id: string;
  name: string;
  status: JobStatus;
  message: string;
}

export interface ArcadeResponse {
  chips: number;
  cards: ArcadeCard[];
  /** Races from the App factory that are under way or waiting for them, newest first. */
  races: ArcadeRace[];
  /** Who will probably race, orange car first. Null when fewer than two companies are set up. */
  racers: [string, string] | null;
  /** Races won and run, by the name of the AI. */
  record: Record<string, { won: number; ran: number }>;
  /** False when workflows are switched off in Settings. Practice always works. */
  racesOn: boolean;
}

/** GET /race/:id */
export interface RaceBet {
  side: Side | null;
  chips: number;
  /** Chips that came back, bet included. Null while it is still open. */
  paid: number | null;
  result: Result | null;
}
/** POST /race starts a real race, with real spending up to `limitUsd`. */
export interface StartRaceRequest {
  ask: string;
  limitUsd?: number;
  side: Side;
  chips: number;
}
/** POST /practice is free: no AI is used and nothing is built. */
export interface PracticeRequest {
  side: Side;
  chips: number;
}
export interface PracticeResponse {
  winner: Side;
  paid: number;
}
