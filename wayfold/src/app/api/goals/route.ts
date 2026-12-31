import { Busy, Full } from "@/lib/cupboard";
import { Nowhere, changeGoal, changeGoals, readGoals } from "@/lib/goal-store";
import { ID, MOST_GOALS, alarmOf, asleep, begin, obey, readOrder, readStart, revive, type Goal } from "@/lib/goals";
import { setAlarm } from "@/workflows/goal";

export const runtime = "nodejs";

const answer = (x: object, status = 200) => Response.json(x, { status, headers: { "Cache-Control": "no-store" } });

function wrong(e: unknown) {
  if (e instanceof Nowhere) return answer({ error: "This server has nowhere to keep goals." }, 501);
  if (e instanceof Full) return answer({ error: "The free storage for this month is used up, so goals are resting." }, 507);
  if (e instanceof Busy) return answer({ error: "Too much at once. Try again in a minute." }, 429);
  console.error("goals", e instanceof Error ? e.name : "failed");
  return answer({ error: "That didn’t get through. Try again in a moment." }, 503);
}

/** Every goal. One whose alarm never went off, or whose check died, is set going again. */
export async function GET() {
  try {
    let goals = await readGoals();
    if (goals.some((g) => asleep(g))) {
      const now = Date.now();
      let woken: Goal[] = [];
      goals = await changeGoals((list) => {
        const next = list.map((g) => (asleep(g, now) ? revive(g, now) : g));
        woken = next.filter((g, i) => g !== list[i] && alarmOf(g));
        return woken.length || next.some((g, i) => g !== list[i]) ? next : list;
      });
      for (const g of woken) await setAlarm(g.id, g.turn);
    }
    return answer({ goals });
  } catch (e) {
    return wrong(e);
  }
}

/** Hand one over, or tell one something. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { do?: unknown; id?: unknown } | null;
  const now = Date.now();
  try {
    if (b?.do === "start") {
      const x = readStart(b);
      if (!x) return answer({ error: "Bad request." }, 400);
      let full = false;
      const goals = await changeGoals((list) => {
        const was = list.find((g) => g.id === x.id);
        // Asked twice: the second time counts, as you may have changed the plan. Once it has begun, it's the first.
        if (was) return was.turn > 1 || was.run ? list : list.map((g) => (g === was ? begin(x.id, x, now) : g));
        full = list.filter((g) => g.state === "on").length >= MOST_GOALS;
        return full ? list : [...list, begin(x.id, x, now)];
      });
      if (full) return answer({ error: `That’s ${MOST_GOALS} under way already. Pause or finish one first.` }, 409);
      const g = goals.find((x2) => x2.id === x.id)!;
      if (alarmOf(g)) await setAlarm(g.id, g.turn);
      return answer({ goals });
    }
    if (typeof b?.id !== "string" || !ID.test(b.id)) return answer({ error: "Bad request." }, 400);
    const id = b.id;
    if (b.do === "remove") return answer({ goals: await changeGoals((list) => (list.some((g) => g.id === id) ? list.filter((g) => g.id !== id) : list)) });
    const order = readOrder(b);
    if (!order) return answer({ error: "Bad request." }, 400);
    const g = await changeGoal(id, (x) => obey(x, order, now));
    if (g && alarmOf(g)) await setAlarm(g.id, g.turn); // even if nothing changed: the last try may have failed here
    return answer({ goals: await readGoals() });
  } catch (e) {
    return wrong(e);
  }
}
