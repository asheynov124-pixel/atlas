// The lock on synced chats. Your devices share a sync code. The key comes from that code and is never
// sent anywhere, so the server holds only data it can't read.

const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O or U: easy to mix up
const SECRET = 20; // letters that make the key: 100 random bits
const CHECK = 4; // letters that catch a typo

export type Bytes = Uint8Array<ArrayBuffer>;
export type Keys = { space: string; lock: CryptoKey }; // space: where this code's data is kept on the server

const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes;

async function checkOf(secret: string): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(`wayfold:${secret}`)));
  return [...sum.slice(0, CHECK)].map((b) => LETTERS[b & 31]).join("");
}

export async function newCode(): Promise<string> {
  const secret = [...crypto.getRandomValues(new Uint8Array(SECRET))].map((b) => LETTERS[b & 31]).join("");
  return secret + (await checkOf(secret));
}

/** The code as people read it: groups of four. */
export const showCode = (code: string) => code.match(/.{4}/g)!.join("-");

/** What someone typed or pasted, tidied. Null when it can't be a sync code. */
export async function readCode(text: string): Promise<string | null> {
  const code = text.toUpperCase().replace(/[\s\-–—.]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (code.length !== SECRET + CHECK || [...code].some((c) => !LETTERS.includes(c))) return null;
  return (await checkOf(code.slice(0, SECRET))) === code.slice(SECRET) ? code : null;
}

export async function keysOf(code: string): Promise<Keys> {
  const from = await crypto.subtle.importKey("raw", utf8(code.slice(0, SECRET)), "HKDF", false, ["deriveBits", "deriveKey"]);
  const way = (info: string) => ({ name: "HKDF", hash: "SHA-256", salt: utf8("wayfold-sync-v1"), info: utf8(info) });
  const space = new Uint8Array(await crypto.subtle.deriveBits(way("space"), from, 128));
  return {
    space: [...space].map((b) => b.toString(16).padStart(2, "0")).join(""),
    lock: await crypto.subtle.deriveKey(way("lock"), from, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
  };
}

async function through(data: Bytes, stream: CompressionStream | DecompressionStream): Promise<Bytes> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
}

// Sealed: one version byte, 12 random bytes, then the locked part. Inside: one byte of flags, then the data.
const VERSION = 1;
const ZIPPED = 1;
const BINARY = 2; // the text was base64, so it is stored as the bytes it stands for

/** Lock text. `name` is locked in too, so the server can't pass one record off as another. */
export async function seal(keys: Keys, name: string, text: string): Promise<Bytes> {
  let flags = 0;
  let data: Bytes;
  const raw = fromBase64(text);
  if (raw) {
    flags = BINARY;
    data = raw;
  } else {
    data = utf8(text);
    if (typeof CompressionStream !== "undefined") {
      flags = ZIPPED;
      data = await through(data, new CompressionStream("gzip"));
    }
  }
  const inside = new Uint8Array(data.length + 1);
  inside[0] = flags;
  inside.set(data, 1);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(name) }, keys.lock, inside));
  const out = new Uint8Array(13 + locked.length);
  out[0] = VERSION;
  out.set(iv, 1);
  out.set(locked, 13);
  return out;
}

/** Unlock text. Throws when the key is wrong or anything was changed on the way. */
export async function unseal(keys: Keys, name: string, sealed: Bytes): Promise<string> {
  if (sealed[0] !== VERSION) throw new Error("This was saved by a newer Wayfold.");
  const inside = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(1, 13), additionalData: utf8(name) }, keys.lock, sealed.slice(13)));
  const data = inside.slice(1);
  if (inside[0] & BINARY) return toBase64(data);
  return new TextDecoder().decode(inside[0] & ZIPPED ? await through(data, new DecompressionStream("gzip")) : data);
}

function toBase64(b: Bytes): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Photos and PDFs are kept as base64. Null for anything that isn't, or wouldn't come back exactly the same. */
function fromBase64(text: string): Bytes | null {
  if (text.length < 64 || text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return toBase64(out.slice(-(s.length % 3 || 3))) === text.slice(-4) ? out : null;
}
