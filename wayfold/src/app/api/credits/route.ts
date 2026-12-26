import { getVercelOidcToken } from "@vercel/oidc";
import { DIRECT } from "@/lib/claude-server";

export const runtime = "nodejs";

/** What's left in the owner's Vercel AI Gateway credit, or null when there's no telling. */
export async function GET() {
  let left: number | null = null;
  if (!DIRECT) {
    try {
      const key = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
      const res = await fetch("https://ai-gateway.vercel.sh/v1/credits", {
        headers: { Authorization: `Bearer ${key}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const n = Number.parseFloat(((await res.json()) as { balance?: string }).balance ?? "");
        if (Number.isFinite(n)) left = n;
      } else console.error("credits", res.status);
    } catch (err) {
      console.error("credits", err instanceof Error ? err.message : String(err));
    }
  }
  return Response.json({ left }, { headers: { "Cache-Control": "private, no-store" } });
}
