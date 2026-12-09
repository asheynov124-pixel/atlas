import "server-only";
import { env } from "@/lib/env";
import { ProviderError } from "@/lib/vendors/provider-error";

/**
 * Resend without a custom domain: the sender is Resend's shared onboarding address, and the only allowed
 * recipient is the account owner's own email (ALERT_EMAIL). A custom domain is a Phase 3 item.
 */
const FROM = "Kept <onboarding@resend.dev>";

export interface EmailMessage {
  subject: string;
  text: string;
  html?: string;
  /** Resend de-duplicates sends with the same key for 24 hours. */
  idempotencyKey?: string;
}

export async function sendEmail(msg: EmailMessage): Promise<{ id: string }> {
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env("RESEND_API_KEY")}`,
        "content-type": "application/json",
        ...(msg.idempotencyKey ? { "Idempotency-Key": msg.idempotencyKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify({ from: FROM, to: [env("ALERT_EMAIL")], subject: msg.subject, text: msg.text, ...(msg.html ? { html: msg.html } : {}) }),
      cache: "no-store",
    });
  } catch (e) {
    throw new ProviderError("resend", "network", e instanceof Error ? e.message : "network error");
  }
  const body = await res.text();
  if (!res.ok) {
    const kind = res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate_limited" : res.status === 422 || res.status === 400 ? "bad_request" : "http";
    throw new ProviderError("resend", kind, `HTTP ${res.status}: ${body.slice(0, 300)}`, res.status);
  }
  return JSON.parse(body) as { id: string };
}

/** Keys check without sending mail. A sending-only key cannot list domains, which still proves the key is valid. */
export async function resendPing(): Promise<"full" | "sending_only"> {
  const res = await fetch("https://api.resend.com/domains", {
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}` },
    cache: "no-store",
  });
  if (res.ok) return "full";
  const body = await res.text();
  if (res.status === 401 && /restricted_api_key/i.test(body)) return "sending_only";
  throw new ProviderError("resend", res.status === 401 || res.status === 403 ? "auth" : "http", `HTTP ${res.status}: ${body.slice(0, 200)}`, res.status);
}
