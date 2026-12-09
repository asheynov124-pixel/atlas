import { after } from "next/server";
import { receiveExa } from "@/lib/webhooks/receive";
import { webhookDeps } from "@/lib/webhooks/deps";
import { runFollowUp } from "@/lib/webhooks/followup";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Exa Monitor deliveries: verify the signature, store, answer 200 at once, process afterwards (§8.5). */
export async function POST(req: Request) {
  try {
    const raw = await req.text();
    const result = await receiveExa(raw, req.headers, webhookDeps);
    if (result.followUp) {
      const f = result.followUp;
      after(() => runFollowUp(f));
    }
    return Response.json(result.body, { status: result.status });
  } catch (e) {
    await logError("webhooks/exa", e);
    // 500 lets Exa retry later; nothing was stored.
    return Response.json({ error: "server error" }, { status: 500 });
  }
}
