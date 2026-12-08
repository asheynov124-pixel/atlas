import { isCronAuthorized, unauthorized } from "@/lib/admin-auth";
import { runKeysCheck } from "@/lib/checks/keys-check";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return unauthorized();
  try {
    return Response.json(await runKeysCheck());
  } catch (e) {
    await logError("admin/keys-check", e);
    return Response.json({ error: "keys check failed to run" }, { status: 500 });
  }
}
