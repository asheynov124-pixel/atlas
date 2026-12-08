import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";

/**
 * Processes one stored delivery. During the bare deploy (before the live capability check is complete)
 * only the drop rules run: deliveries with no Thread (unknown alerts, CourtListener test events, live-check
 * monitors) are marked processed without any AI call. Deliveries for real Threads stay unprocessed until the
 * materiality pipeline ships; the daily housekeeping job retries everything with processed_at = null.
 */
export async function processDelivery(deliveryId: string): Promise<void> {
  const db = adminDb();
  try {
    const { data: d, error } = await db
      .from("deliveries")
      .select("id,thread_id,source,processed_at,attempts,external_ref")
      .eq("id", deliveryId)
      .single();
    if (error) throw error;
    if (d.processed_at) return;

    if (!d.thread_id) {
      await db
        .from("deliveries")
        .update({ processed_at: new Date().toISOString(), reason: "No Thread for this delivery (test event, live check or unknown alert); dropped without an AI call." })
        .eq("id", d.id);
      return;
    }
    await db.from("deliveries").update({ attempts: (d.attempts ?? 0) + 1 }).eq("id", d.id);
  } catch (e) {
    await logError("deliveries/process", e, { deliveryId });
  }
}
