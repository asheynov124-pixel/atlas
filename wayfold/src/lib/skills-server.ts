import "server-only";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { SKILLS_PACK } from "./skills-pack";

export type SkillInfo = { id: string; name: string; blurb: string; group: string; pinned: boolean };
type Pack = { index: SkillInfo[]; bodies: Record<string, string> };

let cache: Pack | null = null;

/** Decrypt the skills pack once per server instance. Empty if the key is missing or wrong. */
export function skillsPack(): Pack {
  if (cache) return cache;
  const keyHex = process.env.WAYFOLD_SKILLS_KEY ?? "";
  cache = { index: [], bodies: {} };
  if (!SKILLS_PACK || !/^[0-9a-f]{64}$/.test(keyHex)) return cache;
  try {
    const raw = Buffer.from(SKILLS_PACK, "base64");
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const decipher = crypto.createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
    decipher.setAuthTag(tag);
    const gz = Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]);
    cache = JSON.parse(zlib.gunzipSync(gz).toString("utf8")) as Pack;
  } catch (err) {
    console.error("skills pack could not be decrypted", err instanceof Error ? err.message : String(err));
  }
  return cache;
}
