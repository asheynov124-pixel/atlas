import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import "./helpers/load.mjs";

const CODE = "Correct horse battery";
process.env.WAYFOLD_PASSCODE = CODE;
const { NextRequest } = await import("next/server.js");
const { proxy } = await import("../src/proxy.ts");
const { POST: login } = await import("../src/app/api/login/route.ts");
const { AUTH_COOKIE, passcodeToken } = await import("../src/lib/auth.ts");
const { addressOf, throttle } = await import("../src/lib/throttle.ts");

const from = (ip) => ({ "x-forwarded-for": ip });
const tryCode = (passcode, ip) => login(new Request("http://x/api/login", { method: "POST", headers: from(ip), body: JSON.stringify({ passcode }) }));
const visit = (cookie, ip, path = "/api/skills") =>
  proxy(new NextRequest(`http://x${path}`, { headers: { ...from(ip), ...(cookie ? { cookie: `${AUTH_COOKIE}=${cookie}` } : {}) } }));
const statuses = (all) => all.map((r) => r.status);
const passed = (res) => res.headers.get("x-middleware-next") === "1";

test("the passcode opens the app, in any letter case", async () => {
  for (const code of [CODE, CODE.toUpperCase(), ` ${CODE} `]) {
    const res = await tryCode(code, "10.0.0.1");
    assert.equal(res.status, 200);
    const cookie = res.cookies.get(AUTH_COOKIE);
    assert.ok(cookie.httpOnly && cookie.secure);
    assert.ok(passed(await visit(cookie.value, "10.0.0.1")));
  }
});

test("the cookie can't be worked out with a quick hash of the passcode", async () => {
  const token = await passcodeToken(CODE);
  for (const text of [CODE, CODE.toLowerCase(), `wayfold:${CODE}`, `wayfold:${CODE.toLowerCase()}`]) {
    assert.notEqual(token, createHash("sha256").update(text).digest("hex"));
  }
  const old = createHash("sha256").update(`wayfold:${CODE}`).digest("hex");
  assert.equal((await visit(old, "10.0.0.2")).status, 401);
});

test("wrong passcodes sent together are soon refused, and then so is the right one", async () => {
  const all = statuses(await Promise.all(Array.from({ length: 30 }, (_, i) => tryCode(`guess ${i}`, "10.0.1.1"))));
  assert.ok(all.filter((s) => s === 401).length <= 5, String(all));
  assert.ok(all.includes(429));
  // Keep going until this address itself is told to wait.
  let res;
  for (let i = 0; i < 6; i++) res = await tryCode("still guessing", "10.0.1.1");
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) >= 1);
  assert.match((await res.json()).error, /Too many tries/);
  assert.equal((await tryCode(CODE, "10.0.1.1")).status, 429);
  // Someone else isn't held up by it.
  assert.equal((await tryCode(CODE, "10.0.1.2")).status, 200);
});

test("wrong passcodes from many addresses at once are limited too", async () => {
  const all = statuses(await Promise.all(Array.from({ length: 40 }, (_, i) => tryCode("guess", `10.1.0.${i}`))));
  assert.ok(all.filter((s) => s === 401).length <= 5, String(all));
});

test("wrong cookies are throttled on every page, and a valid one never is", async () => {
  const good = await passcodeToken(CODE);
  const flood = Promise.all(Array.from({ length: 40 }, (_, i) => visit(`nope${i}`, "10.0.2.1", i % 2 ? "/api/chat" : "/")));
  const start = Date.now();
  const mine = await Promise.all(Array.from({ length: 40 }, () => visit(good, "10.0.2.1")));
  assert.ok(mine.every(passed));
  assert.ok(Date.now() - start < 500, "a valid cookie isn't held back");
  const all = await flood;
  assert.ok(all.filter((r) => r.status !== 429).length <= 5, String(statuses(all)));
  assert.ok(all.every((r) => !passed(r)));
  assert.ok(passed(await visit(good, "10.0.2.1")));
});

test("a cookie that no longer works is cleared, and having none isn't counted as a guess", async () => {
  const res = await visit("old", "10.0.3.1", "/");
  assert.equal(new URL(res.headers.get("location")).pathname, "/login");
  assert.equal(res.cookies.get(AUTH_COOKIE).value, "");
  const none = await Promise.all(Array.from({ length: 40 }, () => visit("", "10.0.3.2")));
  assert.ok(none.every((r) => r.status === 401));
});

test("without a passcode set, nothing opens", async (t) => {
  t.after(() => (process.env.WAYFOLD_PASSCODE = CODE));
  for (const unset of ["", "  "]) {
    process.env.WAYFOLD_PASSCODE = unset;
    assert.equal((await tryCode("", "10.0.4.1")).status, 500);
    assert.ok(!passed(await visit(await passcodeToken(""), "10.0.4.1")));
  }
});

test("a short passcode still works, with a warning in the server log", async (t) => {
  t.after(() => (process.env.WAYFOLD_PASSCODE = CODE));
  const log = [];
  t.mock.method(console, "warn", (...a) => log.push(a.join(" ")));
  process.env.WAYFOLD_PASSCODE = "k7m2";
  assert.equal((await tryCode("k7m2", "10.0.5.1")).status, 200);
  assert.equal((await tryCode("k7m2", "10.0.5.1")).status, 200);
  assert.equal(log.length, 1);
  assert.match(log[0], /WAYFOLD_PASSCODE is short/);
  assert.doesNotMatch(log[0], /k7m2/);
});

test("each wrong try makes that address wait longer, up to a limit", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const tries = throttle();
  const waits = [];
  for (let i = 0; i < 20; i++) {
    assert.equal(tries.wait("a"), 0);
    const answer = tries.wrong("a");
    t.mock.timers.tick(1000);
    await answer;
    waits.push(tries.wait("a"));
    t.mock.timers.tick(waits.at(-1));
  }
  assert.deepEqual(waits.slice(0, 8), [0, 0, 0, 0, 1000, 3000, 7000, 15000]);
  assert.equal(waits.at(-1), 15 * 60_000 - 1000);
  assert.equal(tries.wait("b"), 0);
  tries.right("a");
  void tries.wrong("a");
  assert.equal(tries.wait("a"), 0);
});

test("addresses are told apart by what the nearest server reports", () => {
  const of = (x) => addressOf(new Headers(x ? { "x-forwarded-for": x } : {}));
  assert.equal(of("1.1.1.1, 2.2.2.2"), "2.2.2.2");
  assert.equal(of("::ffff:2.2.2.2"), "2.2.2.2");
  assert.equal(of("2001:db8:1:2:3:4:5:6"), of("2001:0db8:1:2::9"));
  assert.notEqual(of("2001:db8:1:2::1"), of("2001:db8:1:3::1"));
  assert.equal(of(""), "unknown");
});

test("the cookie depends on a server secret when there is one", async (t) => {
  t.after(() => delete process.env.WAYFOLD_SKILLS_KEY);
  const before = await passcodeToken(CODE);
  process.env.WAYFOLD_SKILLS_KEY = "f".repeat(64);
  assert.notEqual(await passcodeToken(CODE), before);
});
