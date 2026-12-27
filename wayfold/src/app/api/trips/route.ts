import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { readLaunch, tokenOf } from "@/lib/trips";
import { trip } from "@/workflows/trip";

export const runtime = "nodejs";

/** Set off. Asking twice for the same leg gives back the same run, so a dropped connection never pays twice. */
export async function POST(request: Request) {
  const t = readLaunch(await request.json().catch(() => null));
  if (!t) return Response.json({ error: "Bad request." }, { status: 400 });
  try {
    const run = await start(trip, [t], {
      hook: { token: tokenOf(t.id, t.leg), minRetention: "1 day" },
      experimental_retention: 0, // when a run ends, its goal and work are deleted
    });
    return Response.json({ run: run.runId });
  } catch (err) {
    if (HookConflictError.is(err)) return Response.json({ run: err.conflictingRunId });
    console.error("trip didn't start", err instanceof Error ? err.message : String(err));
    return Response.json({ error: "The trip couldn't set off. Try again in a moment." }, { status: 503 });
  }
}
