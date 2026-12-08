import "server-only";
import { adminDb } from "@/lib/supabase/admin";

/**
 * Kept has one owner (Adi). Server jobs and webhooks look up the owner's user id here
 * and filter every service-role query by it.
 */
export async function ownerUserId(): Promise<string | null> {
  const { data, error } = await adminDb().from("app_settings").select("user_id").order("created_at").limit(1).maybeSingle();
  if (error) throw error;
  return (data?.user_id as string | undefined) ?? null;
}
