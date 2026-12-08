import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";

export type UsageKind = "claude" | "exa_search" | "exa_contents" | "exa_monitor_run_est" | "courtlistener";

export interface UsageEvent {
  kind: UsageKind;
  userId?: string | null;
  threadId?: string | null;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  units?: number;
  estCostUSD: number;
  purpose?: string;
}

/** Every vendor call is logged here (§8.1 step 7, §11). Never throws. */
export async function logUsage(e: UsageEvent): Promise<void> {
  try {
    await adminDb()
      .from("usage_events")
      .insert({
        kind: e.kind,
        user_id: e.userId ?? null,
        thread_id: e.threadId ?? null,
        model: e.model ?? null,
        input_tokens: e.inputTokens ?? null,
        output_tokens: e.outputTokens ?? null,
        units: e.units ?? null,
        est_cost_usd: Number(e.estCostUSD.toFixed(6)),
        purpose: e.purpose ?? null,
      });
  } catch (err) {
    await logError("usage", err, { kind: e.kind, purpose: e.purpose });
  }
}
