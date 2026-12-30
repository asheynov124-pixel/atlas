import { localRequest } from "@/lib/guard";
import { statusPayload } from "@/lib/probe";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const blocked = localRequest(request);
  if (blocked) return blocked;
  return Response.json(statusPayload(), { headers: { "cache-control": "no-store" } });
}
