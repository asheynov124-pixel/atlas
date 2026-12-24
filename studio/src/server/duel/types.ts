/**
 * The shared contract for Forecast duel. Each week everyone gives a 0-100% chance on the same
 * yes/no questions about official numbers that aren't out yet, the answers lock, and code works
 * out the scores when the figures are published. Types and small pure helpers only, so the web
 * app can import it.
 *
 * Fair-play rules the server enforces:
 *  - Every question is about a figure not published yet, and answers close before it is due.
 *  - The AIs answer first. Their answers stay hidden (null) until he locks his or answers close.
 *  - Nothing can be entered or changed after locking.
 *  - If the figure was out before everyone had answered, the question is cancelled for everyone.
 *  - An answer that wasn't given is shown as missing and never scored.
 */

/** 'coin' is a free yardstick that always says 50%. */
export type PlayerId = 'you' | 'openai' | 'google' | 'xai' | 'coin';
export type AiPlayer = 'openai' | 'google' | 'xai';
export const AI_PLAYERS: AiPlayer[] = ['openai', 'google', 'xai'];
export const PLAYER_NAMES: Record<PlayerId, string> = { you: 'You', openai: 'ChatGPT', google: 'Gemini', xai: 'Grok', coin: 'Coin flip' };

export type Unit = 'dollars' | 'percent' | 'people' | 'index';

export interface Answer {
  player: PlayerId;
  /** 0-100. Null while an AI's answer is still hidden. */
  chance: number | null;
  /** One plain sentence. AI players only, hidden along with the chance. */
  reason: string | null;
  lockedAt: number;
  /** Null until the question is settled. */
  pointsOff: number | null;
}

export interface Question {
  id: string;
  /** Short name, e.g. "New jobless claims". */
  title: string;
  /** The full yes/no question in plain English. */
  ask: string;
  /** One sentence on what the number is. */
  about: string;
  unit: Unit;
  decimals: number;
  /** Yes means the figure is above this: the latest official figure when the week started. */
  threshold: number;
  /** The figure behind the threshold, in words: "week ending Saturday, December 19". */
  lastWhen: string;
  /** Recent official figures, oldest first. The AIs were shown exactly these. */
  history: { date: string; value: number }[];
  /** Estimate of when the figure is published. */
  dueAt: number;
  sourceUrl: string;
  result: { value: number; yes: boolean; seenAt: number; /** Atlas looked after the next figure was out, so this may include a later correction. */ corrected: boolean } | null;
  /** Why the question was cancelled, or null. */
  cancelled: string | null;
  answers: Answer[];
}

export type WeekStatus =
  /** The AIs are answering. */
  | 'asking'
  /** His turn. */
  | 'open'
  /** Locked, waiting for official figures. */
  | 'waiting'
  /** Every question is settled or cancelled. */
  | 'scored'
  /** Couldn't start: no AI answered. He can try again. */
  | 'failed'
  /** The weekly switch was on but this week never started. */
  | 'skipped';

export interface Week {
  /** Monday of the week it was played in, YYYY-MM-DD (US Eastern). One duel per week. */
  id: string;
  /** Monday of the week whose figures settle it. */
  figuresFrom: string;
  status: WeekStatus;
  startedBy: 'you' | 'weekly';
  startedAt: number;
  locksAt: number;
  youLockedAt: number | null;
  /** Live progress while the AIs are being asked: /api/runs/:id/events. */
  runId: string | null;
  questions: Question[];
  /** Players who couldn't take part, with a plain reason. */
  absent: { player: AiPlayer; why: string }[];
  /** Plain remarks, such as a figure that couldn't be loaded, or why the week was skipped. */
  notes: string[];
  /** Estimate. */
  spentUsd: number;
}

export interface Standing {
  player: PlayerId;
  /** Average points off over the questions this player answered. Null until something is scored. */
  average: number | null;
  scored: number;
}

/** GET /api/duel, and the reply to every POST below. */
export interface DuelResponse {
  /** This week's duel, or null until it starts. */
  current: Week | null;
  /** Earlier weeks, newest first. */
  past: Week[];
  /** Whether this week can still be started, and if not, why. */
  start: { ok: boolean; why: string | null };
  standings: Standing[];
  verdict: { state: 'early' | 'close' | 'ahead'; text: string };
  /** Starts a new week by itself. Off until he turns it on. */
  weekly: { on: boolean; nextAt: number | null };
  limitUsd: number;
}

/** POST /start (no body) starts this week. POST /check looks for official figures now. */
/** POST /:weekId/lock. Every question still in play needs a whole number from 0 to 100. */
export interface LockRequest {
  chances: Record<string, number>;
}
/** POST /weekly */
export interface WeeklyRequest {
  on?: boolean;
  limitUsd?: number;
}

/** The most one week's questions to the AIs may cost, shared equally between the three. */
export const DEFAULT_LIMIT_USD = 0.5;
export const LIMIT_CHOICES = [0.25, 0.5, 1, 2];
/** Scored questions two players need before Atlas names a leader: about four weeks. */
export const ENOUGH = 20;

/**
 * How far a chance was from what happened, squared (the Brier score, times 100). 0 is perfect,
 * a coin flip always gets 25, certain and wrong gets 100. Squaring means nobody can do better
 * by saying anything other than what they really think.
 */
export function pointsOff(chance: number, yes: boolean): number {
  return (chance - (yes ? 100 : 0)) ** 2 / 100;
}

export function showValue(q: { unit: Unit; decimals: number }, value: number): string {
  const n = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: q.decimals, maximumFractionDigits: q.decimals });
  return `${value < 0 ? '-' : ''}${q.unit === 'dollars' ? '$' : ''}${n}${q.unit === 'percent' ? '%' : ''}`;
}
