import { randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE = "helm_session";
const cache = globalThis as unknown as { helmToken?: string };

export function helmToken(): string {
  const fromEnv = process.env.HELM_TOKEN?.trim() ?? "";
  if (fromEnv) return fromEnv;
  cache.helmToken ??= randomBytes(24).toString("hex");
  return cache.helmToken;
}

export function sessionCookieName(): string {
  return COOKIE;
}

export function requestHasBearer(request: Request): boolean {
  const bearer = request.headers.get("authorization") ?? "";
  return bearer.toLowerCase().startsWith("bearer ") && safeEqual(bearer.slice(7).trim(), helmToken());
}

export function requestAuthorized(request: Request): boolean {
  if (requestHasBearer(request)) return true;
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  if (!match) return false;
  try {
    return safeEqual(decodeURIComponent(match.slice(COOKIE.length + 1)), helmToken());
  } catch {
    return false;
  }
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
