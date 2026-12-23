import { all, run as dbRun, get } from '../db.js';
import { id, HttpError } from '../util.js';
import { nextRun, parseCron, describeCron } from './cron.js';
import { startAgentRun } from './runner.js';
import { budgetStatus } from '../llm/budget.js';

/**
 * Cron scheduler for agents. Ticks every 30s. For each enabled schedule it finds the first
 * fire time after the last run; if that time has passed, it runs once — so a Mac mini that
 * was asleep for a day catches up with a single run, not a burst.
 */
export function listSchedules(agentId: string) {
  return all<any>('SELECT * FROM schedules WHERE agent_id = ? ORDER BY created_at', agentId).map(decorate);
}

function decorate(s: any) {
  let next: number | null = null;
  try {
    next = s.enabled ? (nextRun(s.cron, new Date())?.getTime() ?? null) : null;
  } catch {
    /* invalid cron */
  }
  return { ...s, enabled: !!s.enabled, next_run_at: next, summary: describeCron(s.cron) };
}

export function createSchedule(agentId: string, cron: string, input: string, enabled = true) {
  try {
    parseCron(cron);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const sid = id('sch_');
  dbRun('INSERT INTO schedules (id, agent_id, cron, input, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)', sid, agentId, cron.trim(), input, enabled ? 1 : 0, Date.now());
  return decorate(get('SELECT * FROM schedules WHERE id = ?', sid));
}

export function updateSchedule(sid: string, patch: { cron?: string; input?: string; enabled?: boolean }) {
  const s = get<any>('SELECT * FROM schedules WHERE id = ?', sid);
  if (!s) throw new HttpError(404, 'Schedule not found');
  if (patch.cron) {
    try {
      parseCron(patch.cron);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  }
  // Re-enabling starts the clock now, so it doesn't immediately "catch up".
  const resetClock = patch.enabled === true && !s.enabled;
  dbRun(
    'UPDATE schedules SET cron = ?, input = ?, enabled = ?, last_run_at = ? WHERE id = ?',
    patch.cron?.trim() ?? s.cron,
    patch.input ?? s.input,
    patch.enabled === undefined ? s.enabled : patch.enabled ? 1 : 0,
    resetClock ? Date.now() : s.last_run_at,
    sid,
  );
  return decorate(get('SELECT * FROM schedules WHERE id = ?', sid));
}

export function deleteSchedule(sid: string) {
  dbRun('DELETE FROM schedules WHERE id = ?', sid);
}

/** One scheduler pass. Exposed for tests. Returns the schedule ids that fired. */
export async function tick(now = new Date()): Promise<string[]> {
  const fired: string[] = [];
  // At the monthly limit schedules wait, then catch up with a single run once there's room.
  if (budgetStatus().state === 'paused') return fired;
  const rows = all<any>('SELECT s.* FROM schedules s JOIN agents a ON a.id = s.agent_id WHERE s.enabled = 1');
  for (const s of rows) {
    let due: Date | null = null;
    try {
      due = nextRun(s.cron, new Date(s.last_run_at ?? s.created_at));
    } catch {
      continue;
    }
    if (!due || due.getTime() > now.getTime()) continue;
    dbRun('UPDATE schedules SET last_run_at = ? WHERE id = ?', now.getTime(), s.id);
    fired.push(s.id);
    try {
      await startAgentRun(s.agent_id, { input: s.input, trigger: `schedule:${s.id}` });
    } catch (e) {
      console.error('[scheduler]', s.id, (e as Error).message);
    }
  }
  return fired;
}

let timer: NodeJS.Timeout | null = null;
export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => {
    tick().catch((e) => console.error('[scheduler]', e));
  }, 30_000);
  timer.unref?.();
}
export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
