import { localRequest } from "@/lib/guard";
import { approveMission } from "@/lib/runner";
import { getMission } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = localRequest(request);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!/^m_[a-z0-9-]+$/i.test(id)) return Response.json({ error: "Unknown mission" }, { status: 404 });
  const mission = await getMission(id);
  if (!mission) return Response.json({ error: "Unknown mission" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { ok?: unknown } | null;
  if (body?.ok !== true && body?.ok !== false) {
    return Response.json({ error: "Send ok: true or ok: false." }, { status: 400 });
  }
  const accepted = approveMission(id, body.ok);
  if (!accepted) return Response.json({ error: "Nothing is waiting for approval." }, { status: 409 });
  return Response.json({ ok: true });
}
