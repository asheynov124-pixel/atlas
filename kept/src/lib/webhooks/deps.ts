import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { decryptSecret } from "@/lib/crypto";
import { ownerUserId } from "@/lib/owner";
import { recordHealth } from "@/lib/errors";
import type { KnownSource, ReceiveDeps } from "@/lib/webhooks/receive";

/** Production dependencies for the webhook receivers (service-role database access). */
export const webhookDeps: ReceiveDeps = {
  async findExaMonitor(monitorId) {
    const db = adminDb();
    const { data: t } = await db
      .from("threads")
      .select("id,user_id,status,exa_monitor_secret")
      .eq("exa_monitor_id", monitorId)
      .limit(1)
      .maybeSingle();
    if (t) {
      return { userId: t.user_id, threadId: t.id, status: t.status, secretEnc: t.exa_monitor_secret } as KnownSource;
    }
    const { data: lc } = await db
      .from("live_check_objects")
      .select("user_id,secret_enc")
      .eq("kind", "exa_monitor")
      .eq("external_id", monitorId)
      .limit(1)
      .maybeSingle();
    if (lc) return { userId: lc.user_id, threadId: null, status: "live_check", secretEnc: lc.secret_enc };
    return null;
  },

  async findClAlert(alertId) {
    const db = adminDb();
    const { data: t } = await db.from("threads").select("id,user_id,status").eq("cl_alert_id", alertId).limit(1).maybeSingle();
    if (t) return { userId: t.user_id, threadId: t.id, status: t.status } as KnownSource;
    const { data: lc } = await db
      .from("live_check_objects")
      .select("user_id")
      .eq("kind", "cl_alert")
      .eq("external_id", alertId)
      .limit(1)
      .maybeSingle();
    if (lc) return { userId: lc.user_id, threadId: null, status: "live_check" };
    return null;
  },

  ownerUserId,

  decrypt: (enc) => decryptSecret(enc),

  async insertDelivery(d) {
    const { data, error } = await adminDb().from("deliveries").insert(d).select("id").single();
    if (error) {
      if (error.code === "23505") return null; // unique idempotency_key: already received
      throw error;
    }
    return data.id as string;
  },

  async logProblem(route, message, context) {
    await recordHealth(route, "warn", { message, ...context });
  },

  now: () => performance.now(),
};
