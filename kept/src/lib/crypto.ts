import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * AES-256-GCM for secrets stored in the database (Exa per-monitor webhook secrets).
 * ENCRYPTION_KEY is 32 random bytes, base64-encoded. Stored format: "v1.<iv>.<tag>.<ciphertext>" (base64url parts).
 */
function key(raw?: string): Buffer {
  const material = raw ?? process.env.ENCRYPTION_KEY;
  if (!material) throw new Error("Missing environment variable ENCRYPTION_KEY");
  const buf = Buffer.from(material.trim(), "base64");
  if (buf.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return buf;
}

export function encryptSecret(plain: string, rawKey?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(rawKey), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(stored: string, rawKey?: string): string {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unrecognised encrypted value");
  const decipher = createDecipheriv("aes-256-gcm", key(rawKey), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** Constant-time string comparison (lengths may differ; never short-circuits on content). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHmac("sha256", "kept-compare").update(a).digest();
  const hb = createHmac("sha256", "kept-compare").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}
