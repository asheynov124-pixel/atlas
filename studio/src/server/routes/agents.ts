import { Hono } from 'hono';

/** Agents API — mounted at /api/agents. */
export const router = new Hono();

/** Unauthenticated (API-key protected) agent endpoints — mounted at /api/public. */
export const publicRouter = new Hono();

/** Starts the cron scheduler for agent schedules. */
export function startScheduler() {}
