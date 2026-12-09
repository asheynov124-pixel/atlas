import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

let cached: SupabaseClient | null = null;

/**
 * Service-role client. Bypasses Row Level Security, so it is used only on the server, only in
 * webhooks, cron jobs and admin checks, and every query it runs filters by user_id explicitly.
 */
export function adminDb(): SupabaseClient {
  if (cached) return cached;
  cached = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}
