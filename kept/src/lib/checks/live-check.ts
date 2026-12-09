import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { encryptSecret } from "@/lib/crypto";
import { isProductionBaseUrl, optionalEnv, webhookBaseUrl } from "@/lib/env";
import { ownerUserId } from "@/lib/owner";
import { errorMessage, recordHealth } from "@/lib/errors";
import { createMonitor, deleteMonitor, listRuns, triggerMonitor, updateMonitor } from "@/lib/vendors/exa";
import { citationLookup, createAlert, deleteAlert } from "@/lib/vendors/courtlistener";
import { claudeText } from "@/lib/vendors/anthropic";
import { sendEmail } from "@/lib/vendors/resend";
import { similarity } from "@/lib/text";

/**
 * Live capability check (§3 step 4). Each step is a separate call so the runner script can wait for
 * webhooks in between. Results are written to `health` as `live_check:<item>` rows and summarised in a table.
 */

export type LiveResult = "PASS" | "FALLBACK-USED" | "PENDING" | "FAIL";

export interface LiveRow {
  item: string;
  result: LiveResult;
  detail: string;
  facts?: Record<string, unknown>;
}

async function save(row: LiveRow): Promise<LiveRow> {
  const status = row.result === "PASS" ? "ok" : row.result === "PENDING" ? "info" : row.result === "FALLBACK-USED" ? "warn" : "fail";
  await recordHealth(`live_check:${row.item}`, status, { result: row.result, detail: row.detail, ...(row.facts ?? {}) });
  return row;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function openObject(kind: "exa_monitor" | "cl_alert") {
  const { data } = await adminDb()
    .from("live_check_objects")
    .select("id,external_id,created_at,notes")
    .eq("kind", kind)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as { id: string; external_id: string; created_at: string; notes: Record<string, unknown> } | null;
}

// ---------------- a. Exa ----------------

export async function exaStart(): Promise<LiveRow> {
  const existing = await openObject("exa_monitor");
  if (existing) return save({ item: "exa", result: "PENDING", detail: `Test monitor ${existing.external_id} already exists; waiting for its webhook.` });

  const base = webhookBaseUrl();
  if (!isProductionBaseUrl(base)) {
    return save({ item: "exa", result: "FAIL", detail: "WEBHOOK_BASE_URL is not a production https URL (never localhost or a preview URL)." });
  }
  const m = await createMonitor({
    name: "Kept live capability check",
    query: "New Jersey Appellate Division published opinions this week",
    period: "7d",
    webhookUrl: `${base}/api/webhooks/exa`,
    numResults: 3,
    metadata: { kept: "live-check" },
  });
  await adminDb()
    .from("live_check_objects")
    .insert({
      user_id: await ownerUserId(),
      kind: "exa_monitor",
      external_id: m.id,
      secret_enc: encryptSecret(m.webhookSecret),
      notes: { createdAt: m.createdAt, nextRunAt: m.nextRunAt, period: m.trigger?.period ?? null },
    });

  // Does a monitor run by itself at creation? Look before triggering.
  await sleep(8000);
  const before = await listRuns(m.id, 5);
  const runsAtCreation = before.length;
  await triggerMonitor(m.id);
  await adminDb()
    .from("live_check_objects")
    .update({ notes: { createdAt: m.createdAt, nextRunAt: m.nextRunAt, runsAtCreation, triggeredAt: new Date().toISOString() } })
    .eq("kind", "exa_monitor")
    .eq("external_id", m.id);
  return save({
    item: "exa",
    result: "PENDING",
    detail: `Created test monitor (7-day interval) and triggered it. Runs seen before triggering: ${runsAtCreation}.`,
    facts: { monitorId: m.id, runsAtCreation, nextRunAt: m.nextRunAt },
  });
}

async function exaDeliveries(monitorId: string) {
  const { data } = await adminDb()
    .from("deliveries")
    .select("id,signature_ok,ack_ms,received_at,idempotency_key")
    .eq("source", "exa")
    .eq("external_ref", monitorId)
    .order("received_at", { ascending: true });
  return data ?? [];
}

export async function exaStatus() {
  const obj = await openObject("exa_monitor");
  if (!obj) return { open: false };
  const runs = await listRuns(obj.external_id, 10);
  const deliveries = await exaDeliveries(obj.external_id);
  return {
    open: true,
    monitorId: obj.external_id,
    runs: runs.map((r) => ({ id: r.id, status: r.status, failReason: r.failReason, results: r.output?.results?.length ?? 0 })),
    deliveries,
  };
}

/** Finds the longest interval accepted, lists runs, deletes the monitor, and reports PASS or FALLBACK-USED. */
export async function exaFinish(): Promise<LiveRow> {
  const obj = await openObject("exa_monitor");
  if (!obj) return save({ item: "exa", result: "FAIL", detail: "No open test monitor; run exa-start first." });
  const monitorId = obj.external_id;
  const runs = await listRuns(monitorId, 20);
  const deliveries = await exaDeliveries(monitorId);
  const signed = deliveries.filter((d) => d.signature_ok);

  let longestAccepted: string | null = null;
  const tried: Record<string, string> = {};
  for (const period of ["365d", "180d", "90d", "30d", "14d", "7d"]) {
    try {
      await updateMonitor(monitorId, { trigger: { type: "interval", period } });
      tried[period] = "accepted";
      longestAccepted = period;
      break;
    } catch (e) {
      tried[period] = errorMessage(e).slice(0, 120);
    }
  }

  let deleted = false;
  try {
    await deleteMonitor(monitorId);
    deleted = true;
    await adminDb().from("live_check_objects").update({ deleted_at: new Date().toISOString() }).eq("id", obj.id);
  } catch (e) {
    tried.delete = errorMessage(e);
  }

  const facts = {
    monitorId,
    runsAtCreation: obj.notes?.runsAtCreation ?? null,
    runsListedViaApi: runs.length,
    runStatuses: runs.map((r) => r.status),
    signedDeliveries: signed.length,
    fastestAckMs: signed.length ? Math.min(...signed.map((d) => d.ack_ms ?? 99999)) : null,
    longestIntervalAccepted: longestAccepted,
    intervalAttempts: tried,
    monitorDeleted: deleted,
  };
  if (signed.length > 0 && deleted) {
    return save({
      item: "exa",
      result: "PASS",
      detail: `Signed webhook received and verified; ${runs.length} run(s) listed via API; longest interval accepted ${longestAccepted ?? "unknown"}; monitor ran at creation: ${Number(obj.notes?.runsAtCreation ?? 0) > 0 ? "yes" : "no"}; test monitor deleted.`,
      facts,
    });
  }
  return save({
    item: "exa",
    result: "FALLBACK-USED",
    detail: `No verified webhook arrived${deleted ? "" : " and the test monitor could not be deleted"}. Active Threads will use the daily batch job at Daily/Weekly cadence instead of Exa Monitors.`,
    facts,
  });
}

// ---------------- b. CourtListener alerts + webhook ----------------

export function courtListenerWebhookUrl(): string {
  return `${webhookBaseUrl()}/api/webhooks/cl/${optionalEnv("COURTLISTENER_WEBHOOK_PATH_SECRET") ?? "<missing>"}`;
}

export async function clStart(): Promise<LiveRow> {
  const existing = await openObject("cl_alert");
  if (existing) return save({ item: "courtlistener", result: "PENDING", detail: `Test alert ${existing.external_id} exists; waiting for the test event.` });
  try {
    const alert = await createAlert("Kept live check", 'q="summary judgment"&type=o&court=nj njsuperctappdiv', "dly");
    await adminDb()
      .from("live_check_objects")
      .insert({
        user_id: await ownerUserId(),
        kind: "cl_alert",
        external_id: String(alert.id),
        notes: { startedAt: new Date().toISOString(), estimatedHits: alert.estimated_hits ?? null },
      });
    return save({
      item: "courtlistener",
      result: "PENDING",
      detail: "Created a daily test search alert via the API. Waiting for the webhook to be registered and a test event sent.",
      facts: { alertId: alert.id, estimatedHits: alert.estimated_hits ?? null },
    });
  } catch (e) {
    return save({
      item: "courtlistener",
      result: "FALLBACK-USED",
      detail: `Alert creation via the API failed (${errorMessage(e)}). Litigator active Threads will use a daily CourtListener search for the last 7 days inside the batch job.`,
    });
  }
}

export async function clStatus() {
  const obj = await openObject("cl_alert");
  const since = obj?.created_at ?? new Date(Date.now() - 86_400_000).toISOString();
  const { data } = await adminDb()
    .from("deliveries")
    .select("id,ack_ms,received_at,external_ref")
    .eq("source", "cl")
    .gte("received_at", since)
    .order("received_at", { ascending: true });
  return { open: !!obj, alertId: obj?.external_id ?? null, webhookUrlPath: "/api/webhooks/cl/<secret>", deliveries: data ?? [] };
}

export async function clFinish(): Promise<LiveRow> {
  const obj = await openObject("cl_alert");
  const status = await clStatus();
  let deleted = false;
  let deleteError: string | null = null;
  if (obj) {
    try {
      await deleteAlert(obj.external_id);
      deleted = true;
      await adminDb().from("live_check_objects").update({ deleted_at: new Date().toISOString() }).eq("id", obj.id);
    } catch (e) {
      deleteError = errorMessage(e);
    }
  }
  const got = status.deliveries;
  const fastest = got.length ? Math.min(...got.map((d) => d.ack_ms ?? 99999)) : null;
  const facts = { alertId: obj?.external_id ?? null, testEventsReceived: got.length, fastestAckMs: fastest, alertDeleted: deleted, deleteError };
  if (got.length > 0 && (fastest ?? 99999) < 1000 && (deleted || !obj)) {
    return save({ item: "courtlistener", result: "PASS", detail: `Test alert created via API; test event received and answered with 2xx (stored in ${fastest} ms); test alert deleted.`, facts });
  }
  if (got.length === 0) {
    return save({
      item: "courtlistener",
      result: "FALLBACK-USED",
      detail: "No CourtListener webhook event reached the app. Litigator active Threads will use a daily CourtListener search for the last 7 days inside the batch job.",
      facts,
    });
  }
  return save({ item: "courtlistener", result: "FAIL", detail: `Event received but ${deleted ? "too slow" : "the test alert could not be deleted"}.`, facts });
}

// ---------------- c. Citation lookup ----------------

export async function citationsCheck(): Promise<LiveRow> {
  const known = "Brown v. Board of Education, 347 U.S. 483 (1954)";
  const fake = "Doe v. Roe, 999 N.J. Super. 999 (App. Div. 2099)";
  try {
    const [a, b] = [await citationLookup(known, { purpose: "live_check" }), await citationLookup(fake, { purpose: "live_check" })];
    const hit = a[0];
    const name = hit?.clusters?.[0]?.case_name ?? "";
    const knownOk = hit?.status === 200 && similarity(name, "Brown v. Board of Education") >= 0.8;
    const fakeOk = (b[0]?.status ?? 404) !== 200;
    const facts = { knownStatus: hit?.status ?? null, knownCaseName: name, fakeStatus: b[0]?.status ?? "no citation parsed" };
    return save({
      item: "citations",
      result: knownOk && fakeOk ? "PASS" : "FAIL",
      detail: `Known-good citation ${knownOk ? "verified" : "NOT verified"} ("${name}"); nonexistent citation ${fakeOk ? "correctly not found" : "unexpectedly matched"}.`,
      facts,
    });
  } catch (e) {
    return save({ item: "citations", result: "FAIL", detail: errorMessage(e) });
  }
}

// ---------------- d. Anthropic ----------------

export async function anthropicCheck(): Promise<LiveRow> {
  const out: Record<string, string> = {};
  let ok = true;
  for (const model of ["default", "deep"] as const) {
    try {
      const r = await claudeText({ model, prompt: "Reply with exactly one word: ready", maxTokens: 400, effort: "low", purpose: "live_check" });
      out[r.model] = r.refused ? "refused" : r.text.slice(0, 40) || `(empty, stop: ${r.stopReason})`;
      if (r.refused || !r.text) ok = false;
    } catch (e) {
      ok = false;
      out[model] = errorMessage(e);
    }
  }
  return save({ item: "anthropic", result: ok ? "PASS" : "FAIL", detail: Object.entries(out).map(([k, v]) => `${k}: ${v}`).join("; "), facts: out });
}

// ---------------- e. Resend ----------------

export async function resendCheck(): Promise<LiveRow> {
  try {
    const r = await sendEmail({
      subject: "Kept: test email from the live capability check",
      text: "This is Kept's one-time test email. If you can read this, alert emails will reach you. No action needed.",
      idempotencyKey: `live-check-${new Date().toISOString().slice(0, 13)}`,
    });
    return save({ item: "resend", result: "PASS", detail: "Test email accepted by Resend; check the inbox for ALERT_EMAIL.", facts: { id: r.id } });
  } catch (e) {
    return save({ item: "resend", result: "FAIL", detail: errorMessage(e) });
  }
}

// ---------------- f. Supabase sign-in ----------------

export async function supabaseCheck(): Promise<LiveRow> {
  const { data } = await adminDb().from("app_settings").select("user_id,first_signin_at,first_standalone_signin_at").limit(1).maybeSingle();
  if (!data) return save({ item: "supabase", result: "PENDING", detail: "Adi's account has not been created yet (Setup page on the iPhone)." });
  if (!data.first_standalone_signin_at) {
    return save({ item: "supabase", result: "PENDING", detail: "Account exists; waiting for a sign-in from the installed home-screen app." });
  }
  return save({ item: "supabase", result: "PASS", detail: `Account created by Adi on his phone; signed in from the home-screen app at ${data.first_standalone_signin_at}.` });
}

// ---------------- summary ----------------

export async function liveSummary(): Promise<LiveRow[]> {
  const items = ["exa", "courtlistener", "citations", "anthropic", "resend", "supabase"];
  const rows: LiveRow[] = [];
  for (const item of items) {
    const { data } = await adminDb()
      .from("health")
      .select("detail,at")
      .eq("check", `live_check:${item}`)
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const d = (data?.detail ?? {}) as { result?: LiveResult; detail?: string };
    rows.push({ item, result: d.result ?? "PENDING", detail: d.detail ?? "not run yet" });
  }
  return rows;
}
