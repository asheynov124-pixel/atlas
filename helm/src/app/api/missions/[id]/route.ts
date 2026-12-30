import { getMission, listEvents } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^m_[a-z0-9-]+$/i.test(id)) return Response.json({ error: "Unknown mission" }, { status: 404 });
  const mission = await getMission(id);
  if (!mission) return Response.json({ error: "Unknown mission" }, { status: 404 });
  const events = await listEvents(id);
  return Response.json({ mission, events }, { headers: { "cache-control": "no-store" } });
}
