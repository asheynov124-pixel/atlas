/**
 * Server-side environment variables. Values are never logged or returned to the browser;
 * only the NAMES of missing variables are ever reported (keys check, Health page).
 */
export const ENV_NAMES = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ANTHROPIC_API_KEY",
  "EXA_API_KEY",
  "COURTLISTENER_TOKEN",
  "COURTLISTENER_WEBHOOK_PATH_SECRET",
  "COURTLISTENER_ALLOWED_IPS",
  "RESEND_API_KEY",
  "ALERT_EMAIL",
  "WEBHOOK_BASE_URL",
  "CRON_SECRET",
  "ENCRYPTION_KEY",
  "SETUP_CODE",
] as const;

export type EnvName = (typeof ENV_NAMES)[number];

export class MissingEnvError extends Error {
  constructor(public readonly envName: string) {
    super(`Missing environment variable ${envName}`);
    this.name = "MissingEnvError";
  }
}

/** Read a required variable; throws MissingEnvError (with the name only) if unset. */
export function env(name: EnvName): string {
  const v = process.env[name];
  if (!v || !v.trim()) throw new MissingEnvError(name);
  return v.trim();
}

export function optionalEnv(name: EnvName): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export function missingEnv(): EnvName[] {
  return ENV_NAMES.filter((n) => !optionalEnv(n));
}

/** WEBHOOK_BASE_URL without a trailing slash. Must be the production URL (never localhost or a preview). */
export function webhookBaseUrl(): string {
  return env("WEBHOOK_BASE_URL").replace(/\/+$/, "");
}

/** Monitors, alerts and webhooks must point at production: https, never localhost, never a preview deployment. */
export function isProductionBaseUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname)) return false;
    if (/-git-/.test(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function allowedCourtListenerIps(): string[] {
  return (optionalEnv("COURTLISTENER_ALLOWED_IPS") ?? "34.210.230.218,54.189.59.91")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
