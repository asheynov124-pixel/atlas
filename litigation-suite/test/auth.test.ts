import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import http from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deviceCodeSignIn, tokenVerifier } from "../src/auth.ts";
import { createHandler } from "../src/server.ts";
import { amendmentsSince, statuteHistory } from "../src/statute.ts";

const TENANT = "11111111-2222-3333-4444-555555555555", CLIENT = "app-id";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] };
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const mint = (claims: Record<string, unknown>, key = privateKey) => {
  const body = `${enc({ alg: "RS256", kid: "k1" })}.${enc({ iss: `https://login.microsoftonline.com/${TENANT}/v2.0`, tid: TENANT, aud: CLIENT, exp: 2000, oid: "u1", name: "A. Associate", preferred_username: "associate@firm.example", ...claims })}`;
  return `${body}.${createSign("RSA-SHA256").update(body).sign(key).toString("base64url")}`;
};
const keysFetch = (async () => new Response(JSON.stringify(jwks))) as typeof fetch;
const verify = tokenVerifier({ tenant: TENANT, clientId: CLIENT, fetchFn: keysFetch }, { now: () => 1000 });

test("firm sign-in: a token from the firm's tenant for this application is accepted", async () => {
  assert.deepEqual(await verify(mint({})), { id: "u1", name: "A. Associate", email: "associate@firm.example" });
});

test("firm sign-in: forged, expired, foreign-tenant and wrong-application tokens are refused", async () => {
  await assert.rejects(verify(mint({}, other.privateKey)), /Signature/);
  await assert.rejects(verify(mint({ exp: 999 })), /expired/);
  await assert.rejects(verify(mint({ tid: "99999999-2222-3333-4444-555555555555", iss: "https://login.microsoftonline.com/99999999-2222-3333-4444-555555555555/v2.0" })), /another organisation/);
  await assert.rejects(verify(mint({ iss: "https://evil.example/" + TENANT + "/v2.0" })), /another organisation/);
  await assert.rejects(verify(mint({ aud: "someone-else" })), /different application/);
  const none = `${enc({ alg: "none" })}.${enc({ tid: TENANT })}.`;
  await assert.rejects(verify(none), /algorithm/);
});

test("device-code sign-in shows Microsoft's instruction, waits while pending, and returns the token", async () => {
  const calls: string[] = []; let polls = 0; const shown: string[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push(`${url} ${init.body}`);
    if (url.endsWith("/devicecode")) return new Response(JSON.stringify({ device_code: "D", message: "Go to microsoft.com/devicelogin and enter ABC123", interval: 1, expires_in: 60 }));
    return polls++ === 0 ? new Response(JSON.stringify({ error: "authorization_pending" }), { status: 400 }) : new Response(JSON.stringify({ access_token: "T", expires_in: 3600 }));
  }) as typeof fetch;
  const r = await deviceCodeSignIn({ tenant: TENANT, clientId: CLIENT, fetchFn: f }, ["Files.Read.All"], (m) => shown.push(m), async () => {});
  assert.equal(r.accessToken, "T");
  assert.match(shown[0], /ABC123/);
  assert.equal(calls.length, 3);
  assert.ok(!calls.some((c) => /secret|password/i.test(c)));
});

test("shared service: no token is 401, a firm token works and is written to the audit log without document text", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ls-auth-"));
  const server = http.createServer(createHandler(dir, { verify })).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    assert.equal((await fetch(`${base}/api/record`)).status, 401);
    assert.equal((await fetch(`${base}/api/record`, { headers: { authorization: `Bearer ${mint({}, other.privateKey)}` } })).status, 401);
    assert.equal((await (await fetch(`${base}/api/capabilities`)).json()).signIn, true);
    assert.equal((await fetch(`${base}/api/record`, { headers: { authorization: `Bearer ${mint({})}` } })).status, 200);
    const log = await readFile(join(dir, "audit.log"), "utf8");
    assert.match(log, /\tassociate@firm\.example\tGET \/api\/record\n$/);
    assert.equal(log.trim().split("\n").length, 1);
  } finally { server.close(); }
});

test("statute history: reads a New Jersey source note and finds amendments after the claim arose", () => {
  const note = "L.1972, c.45, s.59:9-2; amended 1975, c.20; 1978, c.56, s.1; 2000, c.126, s.32; 2025, c.29, s.3, eff. July 1, 2025.";
  const h = statuteHistory(note);
  assert.deepEqual(h.map((e) => `${e.kind} ${e.year} c.${e.chapter}`), ["enacted 1972 c.45", "amended 1975 c.20", "amended 1978 c.56", "amended 2000 c.126", "amended 2025 c.29"]);
  assert.equal(h[0].section, "59:9-2");
  assert.equal(h[4].effective, "July 1, 2025");
  assert.deepEqual(amendmentsSince(note, 2023).map((e) => e.year), [2025]);
  assert.deepEqual(amendmentsSince("L.1972, c.45, s.59:4-2.", 2023), []);
});

test("opinion cache: a fetched opinion is not fetched twice; a throttled reply is not cached and says when to retry", async () => {
  const { cachingFetch, courtListener } = await import("../src/citator.ts");
  const dir = await mkdtemp(join(tmpdir(), "ls-cache-"));
  let calls = 0, throttle = false;
  const f = (async () => { calls++; return throttle ? new Response("{}", { status: 429, headers: { "retry-after": "133" } }) : new Response(JSON.stringify({ results: [{ plain_text: "Opinion text." }] })); }) as typeof fetch;
  const cf = cachingFetch(dir, f);
  await cf("https://x/api/opinions/?cluster=1"); await cf("https://x/api/opinions/?cluster=1");
  assert.equal(calls, 1);
  throttle = true;
  await assert.rejects(courtListener("t", cachingFetch(dir, f)).lookup(1, "N.J.", 1), /limit is reached; it reopens in about 3 minute/);
  throttle = false;
  assert.equal((await cf("https://x/api/opinions/?cluster=2")).status, 200);
});

test("personal Claude key provider: needs a key, and says in its name that it is not the firm's cloud", async () => {
  const { providerFromEnv } = await import("../src/model.ts");
  await assert.rejects(providerFromEnv({ LS_MODEL_PROVIDER: "anthropic" }), /needs a Claude API key/);
  const p = await providerFromEnv({ LS_MODEL_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "sk-ant-test" });
  assert.match(p!.name, /testing only, not firm cloud: claude-opus-5-5/);
  assert.equal(await providerFromEnv({}), undefined);
});

test("local certificate: made for localhost, valid about two years, reused until 30 days before expiry", async () => {
  const { ensureCerts } = await import("../src/certs.ts");
  const { X509Certificate } = await import("node:crypto");
  const dir = await mkdtemp(join(tmpdir(), "ls-cert-"));
  const a = await ensureCerts(dir);
  const x = new X509Certificate(a.cert);
  assert.equal(a.created, true);
  assert.match(x.subjectAltName ?? "", /DNS:localhost/);
  assert.ok(new Date(x.validTo).getTime() - Date.now() > 700 * 864e5);
  assert.equal(x.verify(new X509Certificate(await readFile(a.caPath)).publicKey), true);
  assert.equal((await ensureCerts(dir)).created, false);
  assert.equal((await ensureCerts(dir, Date.now() + 790 * 864e5)).created, true);
});
