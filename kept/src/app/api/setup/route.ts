import { adminDb } from "@/lib/supabase/admin";
import { optionalEnv } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/**
 * Creates the one and only Kept account. Refuses once any account exists, unless the email is
 * ALERT_EMAIL, and unless the one-time SETUP_CODE matches. The password is chosen by Adi on his phone.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string; code?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    const code = (body.code ?? "").trim();
    const allowedEmail = (optionalEnv("ALERT_EMAIL") ?? "").toLowerCase();
    const setupCode = optionalEnv("SETUP_CODE") ?? "";

    if (!allowedEmail || !setupCode) return Response.json({ error: "Setup isn't configured yet." }, { status: 503 });
    if (!safeEqual(code, setupCode)) return Response.json({ error: "That setup code isn't right." }, { status: 403 });
    if (email !== allowedEmail) return Response.json({ error: "Use the email address Kept sends alerts to." }, { status: 403 });
    if (password.length < 10) return Response.json({ error: "Use at least 10 characters." }, { status: 400 });

    const db = adminDb();
    const { data: existing, error: listErr } = await db.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (listErr) throw listErr;
    if ((existing?.users?.length ?? 0) > 0) return Response.json({ error: "An account already exists. Sign in instead." }, { status: 409 });

    const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !created.user) throw error ?? new Error("createUser returned no user");

    const { error: settingsErr } = await db.from("app_settings").insert({ user_id: created.user.id, owner_email: email });
    if (settingsErr) throw settingsErr;

    return Response.json({ ok: true });
  } catch (e) {
    await logError("api/setup", e);
    return Response.json({ error: "Setup failed; the error has been recorded." }, { status: 500 });
  }
}
