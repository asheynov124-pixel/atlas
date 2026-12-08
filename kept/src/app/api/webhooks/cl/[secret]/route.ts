import { after } from "next/server";
import { receiveCourtListener } from "@/lib/webhooks/receive";
import { webhookDeps } from "@/lib/webhooks/deps";
import { runFollowUp } from "@/lib/webhooks/followup";
import { allowedCourtListenerIps, optionalEnv } from "@/lib/env";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * CourtListener search-alert webhooks. Only on the secret path, only from CourtListener's published IPs.
 * CourtListener needs a 2xx within one second and disables an endpoint after eight failures, so this route
 * stores the raw event and answers immediately; processing runs afterwards (§8.5).
 */
export async function POST(req: Request, ctx: { params: Promise<{ secret: string }> }) {
  try {
    const { secret } = await ctx.params;
    const raw = await req.text();
    const result = await receiveCourtListener(
      secret,
      optionalEnv("COURTLISTENER_WEBHOOK_PATH_SECRET") ?? "",
      allowedCourtListenerIps(),
      raw,
      req.headers,
      webhookDeps,
    );
    if (result.followUp) {
      const f = result.followUp;
      after(() => runFollowUp(f));
    }
    return Response.json(result.body, { status: result.status });
  } catch (e) {
    await logError("webhooks/cl", e);
    return Response.json({ error: "server error" }, { status: 500 });
  }
}
