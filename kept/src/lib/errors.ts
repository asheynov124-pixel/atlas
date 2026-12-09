import "server-only";
import { adminDb } from "@/lib/supabase/admin";

const SECRET_KEY_PATTERN = /(key|token|secret|password|authorization|cookie|signature)/i;
const SECRET_VALUE_PATTERN = /(sk-ant-[\w-]+|re_[A-Za-z0-9]{8,}|Bearer\s+\S+|Token\s+\S+|eyJ[\w-]{10,}\.[\w-]+\.[\w-]+)/g;

/** Remove anything that looks like a credential from a context object before it is stored. */
export function scrub(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (typeof value === "string") return value.replace(SECRET_VALUE_PATTERN, "[redacted]").slice(0, 2000);
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrub(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_PATTERN.test(k) ? "[redacted]" : scrub(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return String(scrub(err.message));
  return String(scrub(String(err)));
}

/**
 * Every server error is written to the `errors` table (Vercel keeps logs for only an hour).
 * Never throws: a failure to log must not break the request that hit the error.
 */
export async function logError(route: string, err: unknown, context: Record<string, unknown> = {}, userId?: string | null) {
  try {
    console.error(`[${route}]`, errorMessage(err));
    await adminDb()
      .from("errors")
      .insert({ route, message: errorMessage(err), context: scrub(context), user_id: userId ?? null });
  } catch (e) {
    console.error("[logError] could not record error", errorMessage(e));
  }
}

export async function recordHealth(check: string, status: "ok" | "warn" | "fail" | "info", detail: Record<string, unknown> = {}, userId?: string | null) {
  try {
    await adminDb().from("health").insert({ check, status, detail: scrub(detail), user_id: userId ?? null });
  } catch (e) {
    console.error("[recordHealth] could not record health row", errorMessage(e));
  }
}
