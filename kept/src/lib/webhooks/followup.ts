import "server-only";
import { processDelivery } from "@/lib/deliveries/process";
import { deleteMonitor } from "@/lib/vendors/exa";
import { logError, recordHealth } from "@/lib/errors";
import type { FollowUp } from "@/lib/webhooks/receive";

/** Work done after the webhook has already answered (run inside Next.js `after()`). */
export async function runFollowUp(f: FollowUp): Promise<void> {
  try {
    if (f.kind === "process") {
      await processDelivery(f.deliveryId);
    } else if (f.kind === "delete_exa_monitor") {
      await deleteMonitor(f.monitorId);
      await recordHealth("exa_monitor_cleanup", "info", { monitorId: f.monitorId, reason: f.reason });
    }
  } catch (e) {
    await logError("webhooks/followup", e, { kind: f.kind });
    if (f.kind === "delete_exa_monitor") {
      await recordHealth("exa_monitor_cleanup", "fail", { monitorId: f.monitorId, reason: f.reason, retry: "daily orphan sweep" });
    }
  }
}
