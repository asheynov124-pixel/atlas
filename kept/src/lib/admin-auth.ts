import "server-only";
import { safeEqual } from "@/lib/crypto";
import { optionalEnv } from "@/lib/env";

/**
 * Cron jobs and admin checks are called with `Authorization: Bearer <CRON_SECRET>`.
 * Vercel adds this header itself when it runs a cron job.
 */
export function isCronAuthorized(req: Request): boolean {
  const secret = optionalEnv("CRON_SECRET");
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  return !!m && safeEqual(m[1].trim(), secret);
}

export function unauthorized() {
  return Response.json({ error: "unauthorized" }, { status: 401 });
}
