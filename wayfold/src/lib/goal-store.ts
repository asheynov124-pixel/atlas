import "server-only";
import { Moved, cupboard } from "./cupboard";
import type { Goal } from "./goals";

// Every goal, in one private file. Two changes at once can't lose either: the second starts over from the first.

const PATH = "goals/v1.json";

export class Nowhere extends Error {}

async function look(): Promise<{ goals: Goal[]; tag: string | null }> {
  const box = cupboard();
  if (!box) throw new Nowhere();
  const found = await box.read(PATH, true);
  if (!found || found === "same") return { goals: [], tag: null };
  const text = await new Response(found.body).text();
  return { goals: (JSON.parse(text) as { goals: Goal[] }).goals, tag: found.tag };
}

export const readGoals = async () => (await look()).goals;

/** Change the list. `fn` can run more than once, and gives back the same list when there's nothing to change. */
export async function changeGoals(fn: (goals: Goal[]) => Goal[]): Promise<Goal[]> {
  for (let go = 0; ; go++) {
    const { goals, tag } = await look();
    const next = fn(goals);
    if (next === goals) return goals;
    try {
      await cupboard()!.write(PATH, Buffer.from(JSON.stringify({ goals: next })), tag);
      return next;
    } catch (e) {
      if (!(e instanceof Moved) || go >= 6) throw e;
      await new Promise((r) => setTimeout(r, 40 * 2 ** go * (0.5 + Math.random())));
    }
  }
}

/** Change one goal, and give it back. Null if it's gone or `fn` leaves it alone. */
export async function changeGoal(id: string, fn: (g: Goal) => Goal | null): Promise<Goal | null> {
  let mine: Goal | null = null;
  await changeGoals((list) => {
    const g = list.find((x) => x.id === id);
    mine = (g && fn(g)) || null;
    return mine && mine !== g ? list.map((x) => (x.id === id ? mine! : x)) : list;
  });
  return mine;
}
