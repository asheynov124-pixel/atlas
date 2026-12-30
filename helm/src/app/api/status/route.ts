import { statusPayload } from "@/lib/probe";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(statusPayload(), { headers: { "cache-control": "no-store" } });
}
