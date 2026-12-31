import { planTrip } from "@/lib/trip-server";
import { GOAL_MAX } from "@/lib/trips";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Turn a goal into stops for you to look over. Nothing sets off yet. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { goal?: unknown; notes?: unknown } | null;
  const goal = typeof b?.goal === "string" ? b.goal.trim() : "";
  if (!goal) return Response.json({ error: "Bad request." }, { status: 400 });
  if (goal.length > GOAL_MAX) return Response.json({ error: "That’s too long for one job. Say it in under a page.", cost: 0 });
  return Response.json(await planTrip(goal, typeof b?.notes === "string" ? b.notes.slice(0, 2000) : "", request.signal));
}
