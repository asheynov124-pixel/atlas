import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { env, missingEnv, optionalEnv } from "@/lib/env";
import { anthropicModelInfo } from "@/lib/vendors/anthropic";
import { exaPing } from "@/lib/vendors/exa";
import { courtListenerPing } from "@/lib/vendors/courtlistener";
import { resendPing } from "@/lib/vendors/resend";
import { errorMessage, recordHealth } from "@/lib/errors";

export interface CheckRow {
  service: string;
  result: "PASS" | "FAIL";
  detail: string;
}

async function row(service: string, fn: () => Promise<string>): Promise<CheckRow> {
  try {
    return { service, result: "PASS", detail: await fn() };
  } catch (e) {
    return { service, result: "FAIL", detail: errorMessage(e) };
  }
}

/** One cheap call per service (§3 step 2). No tokens are generated and no email is sent. */
export async function runKeysCheck(): Promise<{ rows: CheckRow[]; missing: string[] }> {
  const rows = await Promise.all([
    row("Supabase (database + service key)", async () => {
      const { count, error } = await adminDb().from("app_settings").select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      return `connected; tables present (${count ?? 0} settings row)`;
    }),
    row("Supabase (public sign-in key)", async () => {
      const res = await fetch(`${env("NEXT_PUBLIC_SUPABASE_URL")}/auth/v1/settings`, {
        headers: { apikey: env("NEXT_PUBLIC_SUPABASE_ANON_KEY") },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const s = (await res.json()) as { external?: { email?: boolean } };
      return s.external?.email === false ? "key works, but email sign-in is switched off" : "key works; email sign-in enabled";
    }),
    row("Anthropic (Haiku 5.5)", async () => `model available: ${(await anthropicModelInfo("default")).id}`),
    row("Anthropic (Sonnet 5.5)", async () => `model available: ${(await anthropicModelInfo("deep")).id}`),
    row("Exa", async () => {
      await exaPing();
      return "key accepted";
    }),
    row("CourtListener", async () => {
      const c = await courtListenerPing();
      return `token accepted (${c.name})`;
    }),
    row("Resend", async () => {
      const kind = await resendPing();
      const to = optionalEnv("ALERT_EMAIL");
      return `key accepted (${kind === "full" ? "full access" : "sending-only"}); alerts go to ${to ? to.replace(/^(.).*(@.*)$/, "$1…$2") : "(ALERT_EMAIL not set)"}`;
    }),
  ]);
  const missing = missingEnv();
  await recordHealth("keys_check", rows.every((r) => r.result === "PASS") && missing.length === 0 ? "ok" : "fail", { rows, missing });
  return { rows, missing };
}
