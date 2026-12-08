import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/** Per-request client acting as the signed-in user (RLS applies). */
export async function userDb() {
  const store = await cookies();
  return createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only; proxy.ts refreshes them.
        }
      },
    },
  });
}

/** The signed-in user, verified with Supabase Auth, or null. */
export async function currentUser(): Promise<User | null> {
  const db = await userDb();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}
