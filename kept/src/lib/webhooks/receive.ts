import { safeEqual } from "@/lib/crypto";
import { clientIp, isAllowedIp, verifyExaSignature } from "@/lib/webhooks/verify";

/**
 * Store-and-acknowledge logic for the two webhook routes (§8.5), written against injected dependencies
 * so tests can run it without a database. The route answers as soon as the raw delivery is stored;
 * all real processing happens afterwards (Next.js `after()`), keeping the reply far under one second.
 */

export interface KnownSource {
  userId: string | null;
  threadId: string | null;
  /** Thread status, or "live_check" for objects created by the capability check. */
  status: "active" | "dormant" | "muted" | "expired" | "live_check";
  /** Encrypted per-monitor Exa secret (Exa only). */
  secretEnc?: string | null;
}

export interface NewDelivery {
  user_id: string | null;
  thread_id: string | null;
  source: "exa" | "cl";
  raw_payload: unknown;
  idempotency_key: string;
  external_ref: string | null;
  signature_ok: boolean | null;
  ack_ms: number;
}

export interface ReceiveDeps {
  findExaMonitor(monitorId: string): Promise<KnownSource | null>;
  findClAlert(alertId: string): Promise<KnownSource | null>;
  ownerUserId(): Promise<string | null>;
  decrypt(enc: string): string;
  /** Returns the new row id, or null if the idempotency key already exists (duplicate delivery). */
  insertDelivery(d: NewDelivery): Promise<string | null>;
  logProblem(route: string, message: string, context: Record<string, unknown>): Promise<void>;
  now(): number;
}

export type FollowUp =
  | { kind: "process"; deliveryId: string }
  | { kind: "delete_exa_monitor"; monitorId: string; reason: string };

export interface ReceiveResult {
  status: number;
  body: Record<string, unknown>;
  followUp?: FollowUp;
}

export async function receiveExa(rawBody: string, headers: Headers, deps: ReceiveDeps): Promise<ReceiveResult> {
  const started = deps.now();
  let event: { type?: string; data?: { id?: string; monitorId?: string; metadata?: Record<string, string> | null } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "invalid json" } };
  }
  if (event.type !== "monitor.run.completed") return { status: 200, body: { ignored: event.type ?? "unknown" } };

  const monitorId = event.data?.monitorId;
  const runId = event.data?.id;
  if (!monitorId || !runId) return { status: 400, body: { error: "missing monitor or run id" } };

  const known = await deps.findExaMonitor(monitorId);
  if (!known || !known.secretEnc) {
    await deps.logProblem("webhooks/exa", "Delivery for an unknown monitor was dropped", { monitorId, runId });
    return { status: 200, body: { dropped: "unknown monitor" }, followUp: { kind: "delete_exa_monitor", monitorId, reason: "unknown monitor" } };
  }

  let secret: string;
  try {
    secret = deps.decrypt(known.secretEnc);
  } catch {
    await deps.logProblem("webhooks/exa", "Could not decrypt the stored monitor secret", { monitorId });
    return { status: 500, body: { error: "secret unavailable" } };
  }
  if (!verifyExaSignature(rawBody, headers.get("exa-signature"), secret)) {
    await deps.logProblem("webhooks/exa", "Signature check failed; delivery rejected", { monitorId, runId });
    return { status: 401, body: { error: "bad signature" } };
  }

  if (known.status !== "active" && known.status !== "live_check") {
    await deps.logProblem("webhooks/exa", "Delivery for a Thread that is no longer active was dropped", { monitorId, threadId: known.threadId, status: known.status });
    return { status: 200, body: { dropped: "inactive thread" }, followUp: { kind: "delete_exa_monitor", monitorId, reason: "inactive thread" } };
  }

  const id = await deps.insertDelivery({
    user_id: known.userId ?? (await deps.ownerUserId()),
    thread_id: known.threadId,
    source: "exa",
    raw_payload: event,
    idempotency_key: `exa:${runId}`,
    external_ref: monitorId,
    signature_ok: true,
    ack_ms: Math.round(deps.now() - started),
  });
  if (!id) return { status: 200, body: { duplicate: true } };
  return { status: 200, body: { stored: true }, followUp: { kind: "process", deliveryId: id } };
}

export async function receiveCourtListener(
  pathSecret: string,
  expectedSecret: string,
  allowedIps: string[],
  rawBody: string,
  headers: Headers,
  deps: ReceiveDeps,
): Promise<ReceiveResult> {
  const started = deps.now();
  // Wrong path: behave like any unknown URL.
  if (!expectedSecret || !safeEqual(pathSecret, expectedSecret)) return { status: 404, body: { error: "not found" } };

  const ip = clientIp(headers);
  if (!isAllowedIp(ip, allowedIps)) {
    await deps.logProblem("webhooks/cl", "Rejected a CourtListener delivery from an IP not on the allow list", { ip });
    return { status: 403, body: { error: "forbidden" } };
  }

  const idem = headers.get("idempotency-key")?.trim();
  if (!idem) return { status: 400, body: { error: "missing Idempotency-Key" } };

  let event: { webhook?: { event_type?: number }; payload?: { alert?: { id?: number | string }; results?: unknown[] } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "invalid json" } };
  }

  const alertId = event.payload?.alert?.id != null ? String(event.payload.alert.id) : null;
  const known = alertId ? await deps.findClAlert(alertId) : null;

  // Unknown alerts (including CourtListener's own test events) are stored so the capability check can see them;
  // the processor drops them without any AI call.
  const id = await deps.insertDelivery({
    user_id: known?.userId ?? (await deps.ownerUserId()),
    thread_id: known && known.status !== "live_check" ? known.threadId : null,
    source: "cl",
    raw_payload: event,
    idempotency_key: `cl:${idem}`,
    external_ref: alertId,
    signature_ok: true,
    ack_ms: Math.round(deps.now() - started),
  });
  if (!id) return { status: 200, body: { duplicate: true } };
  return { status: 200, body: { stored: true }, followUp: { kind: "process", deliveryId: id } };
}
