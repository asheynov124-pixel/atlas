import { currentUser } from "@/lib/supabase/server";
import { adminDb } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Records the first sign-in (starts the 14-day lean, §8.4) and the first sign-in from the home-screen app (§16 item 3). */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "not signed in" }, { status: 401 });
  try {
    const { standalone } = (await req.json().catch(() => ({}))) as { standalone?: boolean };
    const db = adminDb();
    const { data: s } = await db
      .from("app_settings")
      .select("first_signin_at,first_standalone_signin_at")
      .eq("user_id", user.id)
      .maybeSingle();
    const now = new Date().toISOString();
    const patch: Record<string, string> = {};
    if (!s?.first_signin_at) patch.first_signin_at = now;
    if (standalone && !s?.first_standalone_signin_at) patch.first_standalone_signin_at = now;
    if (Object.keys(patch).length) await db.from("app_settings").update(patch).eq("user_id", user.id);
    return Response.json({ ok: true });
  } catch (e) {
    await logError("api/me/signed-in", e, {}, user.id);
    return Response.json({ ok: false }, { status: 500 });
  }
}
