import { sleep } from "workflow";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { checkGoal } from "@/lib/goal-server";
import { changeGoal, readGoals } from "@/lib/goal-store";
import { leftOf, record, take } from "@/lib/goals";

// The alarm of one goal. It waits, does one check, sets the next alarm and ends, so each check runs on the newest
// version of Wayfold. The goal itself is in lib/goal-store.ts. An alarm that finds it has moved on does nothing.

const newId = () => Math.random().toString(36).slice(2, 12);

/** When this alarm is for, or null if it no longer counts. */
async function due(id: string, turn: number): Promise<number | null> {
  "use step";
  const g = (await readGoals()).find((x) => x.id === id);
  return g && g.state === "on" && g.turn === turn && !g.busy ? g.next : null;
}

/** Do the check. Gives back the number of the next alarm, if there is to be one. */
async function check(id: string, turn: number): Promise<number | null> {
  "use step";
  const g = await changeGoal(id, (x) => take(x, turn, Date.now()));
  if (!g) return null;
  if (!g.busy) return g.turn; // out of money until next month
  const r = await checkGoal(g, leftOf(g));
  const did = newId();
  const after = await changeGoal(id, (x) => record(x, turn, r, Date.now(), did));
  return after && after.state === "on" && after.turn === turn + 1 ? after.turn : null;
}
check.maxRetries = 0; // each try is paid for

/** It died partway, perhaps with its server. Count that as a failed check, and carry on tomorrow. */
async function lost(id: string, turn: number): Promise<number | null> {
  "use step";
  const did = newId();
  const g = await changeGoal(id, (x) => (x.turn === turn && x.busy ? record(x, turn, { ok: false, cost: 0, said: "The server lost this check partway." }, Date.now(), did) : null));
  return g?.state === "on" ? g.turn : null;
}

async function again(id: string, turn: number) {
  "use step";
  await setAlarm(id, turn);
}

export async function goalAlarm(id: string, turn: number) {
  "use workflow";
  const at = await due(id, turn);
  if (at === null) return;
  await sleep(new Date(at));
  let next: number | null;
  try {
    next = await check(id, turn);
  } catch {
    next = await lost(id, turn);
  }
  if (next) await again(id, next);
}

/** Asking twice for the same alarm sets one. */
export async function setAlarm(id: string, turn: number) {
  try {
    await start(goalAlarm, [id, turn], { deploymentId: "latest", hook: { token: `goal:${id}:${turn}`, minRetention: "1 day" } });
  } catch (e) {
    if (!HookConflictError.is(e)) throw e;
    // it is set already
  }
}
