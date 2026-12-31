import { sleep } from "workflow";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { tellGoal } from "@/lib/alerts";
import { checkGoal } from "@/lib/goal-server";
import { changeGoal, readGoals } from "@/lib/goal-store";
import { LOST, alarmOf, record, take, type Result } from "@/lib/goals";

// The alarm of one goal. It waits, does one check, sets the next alarm and ends, so each check runs on the newest
// version of Wayfold. The goal itself is in lib/goal-store.ts. An alarm that finds it has moved on does nothing.
// Every step but the paid one may run twice, and each ends by saying which alarm the goal should have now. So a server
// lost at any moment costs at most one check, never the goal.

/** When this alarm is for, or null if it no longer counts. */
async function due(id: string, turn: number): Promise<number | null> {
  "use step";
  const g = (await readGoals()).find((x) => x.id === id);
  return g && alarmOf(g) === turn ? g.next : null;
}
due.maxRetries = 8;

/** Claim the check. If there's none to do, `next` is the alarm to set instead. */
async function claim(id: string, turn: number): Promise<{ go: boolean; next: number | null }> {
  "use step";
  const g = (await changeGoal(id, (x) => take(x, turn, Date.now()))) ?? (await readGoals()).find((x) => x.id === id) ?? null;
  return { go: g?.run?.turn === turn, next: alarmOf(g) };
}
claim.maxRetries = 8;

async function check(id: string, turn: number): Promise<Result> {
  "use step";
  const g = (await readGoals()).find((x) => x.id === id);
  return g?.run?.turn === turn ? checkGoal(g, g.run.most) : { ok: false, cost: 0, said: "The goal changed first." };
}
check.maxRetries = 0; // each try is paid for

async function save(id: string, turn: number, r: Result): Promise<number | null> {
  "use step";
  return alarmOf(await changeGoal(id, (x) => record(x, turn, r, Date.now())));
}
save.maxRetries = 8; // it's paid for: don't lose it

async function again(id: string, turn: number) {
  "use step";
  await setAlarm(id, turn);
}
again.maxRetries = 8;

async function tell(id: string, turn: number) {
  "use step";
  await tellGoal(id, turn);
}
tell.maxRetries = 2;

export async function goalAlarm(id: string, turn: number) {
  "use workflow";
  const at = await due(id, turn);
  if (at === null) return;
  await sleep(new Date(at));
  let { go, next } = await claim(id, turn);
  if (go) {
    let r: Result;
    try {
      r = await check(id, turn);
    } catch {
      r = LOST;
    }
    next = await save(id, turn, r);
  }
  if (next) await again(id, next);
  // Last, so that an alert that can't be sent never costs a check.
  if (go) await tell(id, turn).catch(() => {});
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
