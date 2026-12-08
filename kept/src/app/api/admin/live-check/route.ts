import { isCronAuthorized, unauthorized } from "@/lib/admin-auth";
import {
  anthropicCheck,
  citationsCheck,
  clFinish,
  clStart,
  clStatus,
  courtListenerWebhookUrl,
  exaFinish,
  exaStart,
  exaStatus,
  liveSummary,
  resendCheck,
  supabaseCheck,
} from "@/lib/checks/live-check";
import { errorMessage, logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const steps: Record<string, () => Promise<unknown>> = {
  "exa-start": exaStart,
  "exa-status": exaStatus,
  "exa-finish": exaFinish,
  "cl-start": clStart,
  "cl-status": clStatus,
  "cl-finish": clFinish,
  "cl-webhook-url": async () => ({ url: courtListenerWebhookUrl() }),
  citations: citationsCheck,
  anthropic: anthropicCheck,
  resend: resendCheck,
  supabase: supabaseCheck,
  summary: liveSummary,
};

/** POST /api/admin/live-check?step=<name> — one step of the live capability check (scripts/live-check.mjs drives it). */
export async function POST(req: Request) {
  if (!isCronAuthorized(req)) return unauthorized();
  const step = new URL(req.url).searchParams.get("step") ?? "";
  const fn = steps[step];
  if (!fn) return Response.json({ error: `unknown step; use one of: ${Object.keys(steps).join(", ")}` }, { status: 400 });
  try {
    return Response.json({ step, result: await fn() });
  } catch (e) {
    await logError("admin/live-check", e, { step });
    return Response.json({ step, error: errorMessage(e) }, { status: 500 });
  }
}
