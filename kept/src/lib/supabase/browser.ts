"use client";
import { createBrowserClient } from "@supabase/ssr";

let cached: ReturnType<typeof createBrowserClient> | null = null;

/** Browser client using the public (anon) key; Row Level Security limits it to the signed-in user's rows. */
export function browserDb() {
  if (cached) return cached;
  cached = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  return cached;
}
