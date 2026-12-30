import { localRequest } from "@/lib/guard";
import { createAndStart } from "@/lib/runner";
import { listMissions } from "@/lib/store";
import { parseMissionInput } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const blocked = localRequest(request);
  if (blocked) return blocked;
  const missions = await listMissions();
  return Response.json({ missions }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const blocked = localRequest(request);
  if (blocked) return blocked;
  const body = await request.json().catch(() => null);
  const parsed = parseMissionInput(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    const mission = await createAndStart(parsed.value);
    return Response.json({ mission }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not start" }, { status: 429 });
  }
}
