import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pure verification helpers for the two webhook routes (kept free of server-only imports so tests can load them).
 */

/** Exa: header `Exa-Signature: t=<timestamp>,v1=<hex hmac-sha256 of "<t>.<raw body>">`. */
export function verifyExaSignature(rawBody: string, header: string | null | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const parts: Record<string, string> = {};
  for (const piece of header.split(",")) {
    const i = piece.indexOf("=");
    if (i > 0) {
      const k = piece.slice(0, i).trim();
      const v = piece.slice(i + 1).trim();
      // Several v1 values may appear during secret rotation; keep them all.
      parts[k] = parts[k] ? `${parts[k]} ${v}` : v;
    }
  }
  const t = parts.t;
  const candidates = (parts.v1 ?? "").split(" ").filter(Boolean);
  if (!t || candidates.length === 0) return false;
  const expected = createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest();
  return candidates.some((sig) => {
    if (!/^[0-9a-f]+$/i.test(sig)) return false;
    const actual = Buffer.from(sig, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

/** Test helper and live-check aid: produce a valid Exa-Signature header. */
export function signExaPayload(rawBody: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

/**
 * The caller's IP as Vercel reports it. Vercel overwrites `x-forwarded-for` and sets `x-real-ip`,
 * so clients cannot spoof them; we read `x-real-ip` first, then the first `x-forwarded-for` entry.
 */
export function clientIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const fwd = headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return null;
}

export function isAllowedIp(ip: string | null, allowed: string[]): boolean {
  if (!ip) return false;
  const norm = ip.replace(/^::ffff:/, "");
  return allowed.includes(norm);
}

/** Lower-case, strip tracking parameters, fragments, `www.` and trailing slashes (de-duplication key for seen_items). */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|ref$|ref_src|cmpid|ocid|smid|sh$)/i.test(k)) u.searchParams.delete(k);
    }
    u.searchParams.sort();
    const q = u.searchParams.toString();
    const path = u.pathname.replace(/\/+$/, "") || "";
    return `${u.hostname}${path}${q ? `?${q}` : ""}`.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}
