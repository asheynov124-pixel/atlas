// Firm sign-in through Microsoft Entra ID, the same accounts the firm already uses for Microsoft 365.
// Two pieces: a device-code sign-in that gets a Microsoft Graph token for SharePoint / OneDrive without a
// password ever touching this program, and verification of the signed token a colleague's Word pane presents,
// so a shared service knows who asked and can keep an audit trail. No client secret is stored anywhere.
import { createPublicKey, createVerify, type webcrypto } from "node:crypto";
import { appendFile } from "node:fs/promises";

export interface Tenant { tenant: string; clientId: string; fetchFn?: typeof fetch; authority?: string }
const authority = (t: Tenant) => `${t.authority ?? "https://login.microsoftonline.com"}/${t.tenant}`;
const form = (o: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });

/**
 * Sign in by device code: the lawyer opens the Microsoft page shown, types the code, and approves.
 * `prompt` receives Microsoft's instruction to display. Returns an access token for the scopes asked.
 */
export async function deviceCodeSignIn(t: Tenant, scopes: string[], prompt: (message: string) => void, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<{ accessToken: string; expiresIn: number }> {
  const f = t.fetchFn ?? fetch;
  const start = await f(`${authority(t)}/oauth2/v2.0/devicecode`, form({ client_id: t.clientId, scope: scopes.join(" ") }));
  if (!start.ok) throw new Error(`Sign-in could not start (${start.status}). Check the tenant and application (client) ID.`);
  const d = (await start.json()) as { device_code: string; message: string; interval?: number; expires_in: number };
  prompt(d.message);
  let interval = (d.interval ?? 5) * 1000;
  for (const deadline = Date.now() + d.expires_in * 1000; Date.now() < deadline; ) {
    await wait(interval);
    const r = await f(`${authority(t)}/oauth2/v2.0/token`, form({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", client_id: t.clientId, device_code: d.device_code }));
    const body = (await r.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (body.access_token) return { accessToken: body.access_token, expiresIn: body.expires_in ?? 3600 };
    if (body.error === "authorization_pending") continue;
    if (body.error === "slow_down") { interval += 5000; continue; }
    throw new Error(`Sign-in failed: ${body.error_description?.split("\n")[0] ?? body.error ?? r.status}`);
  }
  throw new Error("Sign-in timed out before the code was entered.");
}

export interface FirmUser { id: string; name: string; email: string }
type Jwk = webcrypto.JsonWebKey & { kid?: string };
const b64 = (s: string) => Buffer.from(s, "base64url");

/**
 * Verifies tokens issued by the firm's tenant for this application: signature against Microsoft's published keys,
 * issuer, audience, tenant and expiry. Anything else is refused. Keys are fetched once and refreshed when an unknown key id appears.
 */
export function tokenVerifier(t: Tenant, opts: { audience?: string[]; now?: () => number } = {}) {
  const f = t.fetchFn ?? fetch, now = opts.now ?? (() => Date.now() / 1000);
  const audiences = opts.audience ?? [t.clientId, `api://${t.clientId}`];
  let keys: Jwk[] | undefined;
  const load = async () => { const r = await f(`${authority(t)}/discovery/v2.0/keys`); if (!r.ok) throw new Error(`Could not fetch the tenant's signing keys (${r.status})`); keys = ((await r.json()) as { keys: Jwk[] }).keys; return keys; };
  return async (token: string): Promise<FirmUser> => {
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Not a signed token");
    const header = JSON.parse(b64(parts[0]).toString()) as { alg: string; kid?: string };
    const claims = JSON.parse(b64(parts[1]).toString()) as Record<string, any>;
    if (header.alg !== "RS256") throw new Error("Unexpected signing algorithm");
    const key = (keys ?? await load()).find((k) => k.kid === header.kid) ?? (await load()).find((k) => k.kid === header.kid);
    if (!key) throw new Error("Token signed with an unknown key");
    if (!createVerify("RSA-SHA256").update(`${parts[0]}.${parts[1]}`).verify(createPublicKey({ key, format: "jwk" }), b64(parts[2]))) throw new Error("Signature does not verify");
    // The tenant may be configured by id or by domain name; an id is checked exactly, and the issuer must always name the token's tenant.
    const byId = /^[0-9a-f-]{36}$/i.test(t.tenant);
    if (typeof claims.tid !== "string" || typeof claims.iss !== "string" || !claims.iss.startsWith(`${t.authority ?? "https://login.microsoftonline.com"}/${claims.tid}/`) || (byId && claims.tid.toLowerCase() !== t.tenant.toLowerCase())) throw new Error("Token is from another organisation");
    if (!audiences.includes(claims.aud)) throw new Error("Token was issued for a different application");
    if (!(claims.exp > now()) || (claims.nbf && claims.nbf > now() + 300)) throw new Error("Token has expired");
    return { id: claims.oid ?? claims.sub, name: claims.name ?? "", email: claims.preferred_username ?? claims.upn ?? claims.email ?? "" };
  };
}

/** One line per request in the matter folder: who did what, and when. Document contents are never written to it. */
export const audit = (file: string, user: FirmUser, action: string) => appendFile(file, `${new Date().toISOString()}\t${user.email || user.id}\t${action}\n`);
