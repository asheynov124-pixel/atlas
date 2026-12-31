import { planGoal } from "@/lib/goal-server";
import { GOAL_WORDS } from "@/lib/goals";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Work out how to handle a goal, for you to look over. Nothing starts yet. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { goal?: unknown; notes?: unknown } | null;
  const goal = typeof b?.goal === "string" ? b.goal.trim() : "";
  if (!goal) return Response.json({ error: "Bad request." }, { status: 400 });
  if (goal.length > GOAL_WORDS) return Response.json({ error: "That’s too long for one goal. Say it in a few sentences.", cost: 0 });
  return Response.json(await planGoal(goal, typeof b?.notes === "string" ? b.notes.slice(0, 2000) : "", request.signal));
}
