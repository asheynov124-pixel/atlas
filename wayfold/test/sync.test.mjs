import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import "./helpers/load.mjs";

const { keysOf, newCode, readCode, seal, showCode, unseal } = await import("../src/lib/locker.ts");
const { join, stampChat } = await import("../src/lib/merge.ts");
const { printOf, savesIn } = await import("../src/lib/sync.ts");
const { joinNotes } = await import("../src/lib/you.ts");

/* ---------- the code and the lock ---------- */

test("a sync code reads back however it's typed, and a typo is caught", async () => {
  const code = await newCode();
  assert.match(showCode(code), /^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/);
  assert.equal(await readCode(showCode(code)), code);
  assert.equal(await readCode(` ${showCode(code).toLowerCase().replace(/-/g, " ")} `), code);
  assert.equal(await readCode(code.replace(/0/g, "o").replace(/1/g, "l")), code);
  const other = (c) => (c === "7" ? "8" : "7");
  for (let i = 0; i < code.length; i++) assert.equal(await readCode(code.slice(0, i) + other(code[i]) + code.slice(i + 1)), null, `letter ${i}`);
  for (const bad of ["", "hello", code.slice(1), code + "A"]) assert.equal(await readCode(bad), null);
  assert.notEqual(await newCode(), code);
});

test("locked text opens only with the same code, under the same name, unchanged", async () => {
  const [a, b] = await Promise.all([keysOf(await newCode()), keysOf(await newCode())]);
  assert.match(a.space, /^[0-9a-f]{32}$/);
  assert.notEqual(a.space, b.space);
  const photo = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256)).toString("base64");
  for (const text of ["", "héllo 🌍", "a".repeat(100_000), photo, "abcd".repeat(40), photo.slice(0, -1) + "!"]) {
    const sealed = await seal(a, "head", text);
    assert.equal(await unseal(a, "head", sealed), text);
    await assert.rejects(unseal(b, "head", sealed));
    await assert.rejects(unseal(a, "p/other", sealed));
    const bent = sealed.slice();
    bent[bent.length - 1] ^= 1;
    await assert.rejects(unseal(a, "head", bent));
  }
  const secret = "the words in my chat";
  assert.ok(!Buffer.from(await seal(a, "head", secret)).includes(secret));
  assert.ok((await seal(a, "f/x", photo)).length < photo.length * 0.8); // photos go as bytes, not as text
});

/* ---------- one chat from two devices ---------- */

const msg = (id, content, x = {}) => ({ id, role: "assistant", content, ...x });
const chat = (messages, x = {}) => ({ id: "a", rootId: "a", title: "t", agentId: "blip", model: "sonnet", dim: 1, createdAt: 1, updatedAt: 1, messages, ...x });

test("the latest rename wins, whichever device syncs first", () => {
  const early = chat([], { title: "early", setAt: 5 });
  const late = chat([], { title: "late", setAt: 9 });
  assert.equal(join(early, late).title, "late");
  assert.equal(join(late, early).title, "late");
  assert.ok(stampChat(chat([]), chat([], { title: "new" })).setAt > 0);
  assert.equal(stampChat(chat([]), chat([msg("1", "hi")])).setAt, undefined); // a message is not a setting
});

test("a verdict that came later is never lost to a copy without it", () => {
  const council = [{ agentId: "voss", content: "x", done: true }];
  const without = chat([msg("1", "", { council })]);
  const withIt = chat([msg("1", "", { council, verdict: { content: "Do it.", done: true } })]);
  assert.equal(join(without, withIt).messages[0].verdict.content, "Do it.");
  assert.equal(join(withIt, without).messages[0].verdict.content, "Do it.");
});

test("devices that sync in any order end up with the same chat, and nothing is lost", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
  for (let round = 0; round < 300; round++) {
    let now = 10;
    let shared = chat([msg("q", "start")]);
    const devices = [shared, shared, shared];
    const made = new Set(["q"]);
    for (let step = 0; step < 14; step++) {
      const d = rnd(3);
      now += 1;
      const mine = devices[d];
      const what = rnd(5);
      if (what === 0) devices[d] = { ...mine, title: `t${now}`, setAt: now };
      else if (what === 1) devices[d] = { ...mine, updatedAt: now, messages: mine.messages.map((m, i) => (i === rnd(mine.messages.length) ? { ...m, old: !m.old, oldAt: now } : m)) };
      else if (what === 2) {
        made.add(`m${now}`);
        devices[d] = { ...mine, updatedAt: now, messages: [...mine.messages, msg(`m${now}`, "x".repeat(rnd(9)), { at: now })] };
      } else {
        shared = join(shared, mine); // sync: take theirs in, then save the result back
        devices[d] = shared;
        assert.equal(printOf(join(shared, devices[d])), printOf(shared)); // and it settles at once
      }
    }
    for (const _ of [0, 1]) for (let d = 0; d < 3; d++) devices[d] = shared = join(shared, devices[d]);
    assert.equal(new Set(devices.map(printOf)).size, 1);
    assert.deepEqual(new Set(shared.messages.map((m) => m.id)), made);
    assert.equal(shared.messages.length, made.size);
  }
});

test("a print ignores the order of fields and missing ones, but nothing else", () => {
  assert.equal(printOf({ a: 1, b: [{ c: 2, d: undefined }] }), printOf({ b: [{ c: 2 }], a: 1 }));
  assert.notEqual(printOf({ a: 1 }), printOf({ a: 2 }));
  assert.notEqual(printOf({ a: [1, 2] }), printOf({ a: [2, 1] }));
});

test("notes from both devices are kept when one joins", () => {
  assert.deepEqual(joinNotes({ notes: "one\ntwo", name: "Sam", at: 3 }, { notes: "two\nthree" }), { notes: "one\ntwo\nthree", name: "Sam", at: 3 });
  assert.equal(joinNotes({ notes: "" }, { notes: "mine", name: "Ann" }).name, "Ann");
});

test("only the last month of saves counts toward the limit", () => {
  const now = Date.parse("2026-03-15T12:00:00Z");
  assert.equal(savesIn({ "2026-03-15": 5, "2026-02-20": 7, "2025-12-01": 900 }, now), 12);
});

/* ---------- the server ---------- */

test("the server stores only locked records, needs the passcode, and lets nobody overwrite unseen work", async (t) => {
  const dir = mkdtempSync(path(tmpdir(), "wf-sync-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.WAYFOLD_PASSCODE = "a test passcode";
  process.env.WAYFOLD_SYNC_DIR = dir;
  const { NextRequest } = await import("next/server");
  const { DELETE, GET, PUT } = await import("../src/app/api/sync/route.ts");
  const { passcodeToken } = await import("../src/lib/auth.ts");
  const cookie = `wf_auth=${await passcodeToken("a test passcode")}`;
  const space = "0123456789abcdef0123456789abcdef";
  const ask = (fn, method, name, init = {}, s = space) => fn(new NextRequest(`http://x/api/sync?space=${s}&name=${encodeURIComponent(name)}`, { method, ...init, headers: { cookie, ...init.headers } }));
  const body = (s) => new TextEncoder().encode(s);

  assert.equal((await ask(GET, "GET", "head", { headers: { cookie: "wf_auth=nope" } })).status, 401);
  assert.equal((await ask(PUT, "PUT", "head", { body: body("x"), headers: { cookie: "" } })).status, 401);
  assert.equal((await ask(GET, "GET", "head")).status, 404);
  for (const bad of ["../../etc/passwd", "p/../head", "f/a b", "", "p/", "HEAD"]) assert.equal((await ask(PUT, "PUT", bad, { body: body("x") })).status, 400, bad);
  assert.equal((await ask(GET, "GET", "head", {}, "../secrets")).status, 400);

  const first = await (await ask(PUT, "PUT", "head", { body: body("one") })).json();
  assert.equal((await ask(PUT, "PUT", "head", { body: body("two") })).status, 412); // somebody's there already
  const second = await (await ask(PUT, "PUT", "head", { body: body("two"), headers: { "x-was": first.tag } })).json();
  assert.equal((await ask(PUT, "PUT", "head", { body: body("three"), headers: { "x-was": first.tag } })).status, 412);
  const got = await ask(GET, "GET", "head");
  assert.equal(await got.text(), "two");
  assert.equal(got.headers.get("x-tag"), second.tag);
  assert.equal((await ask(GET, "GET", "head", { headers: { "x-have": second.tag } })).status, 204);
  const race = await Promise.all(["a", "b", "c", "d"].map((x) => ask(PUT, "PUT", "head", { body: body(x), headers: { "x-was": second.tag } })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 412, 412, 412]); // saved at the same moment: exactly one wins
  await ask(PUT, "PUT", "head", { body: body("two"), headers: { "x-was": (await race.find((r) => r.ok).json()).tag } });
  assert.equal((await ask(PUT, "PUT", "f/abcd1234", { body: new Uint8Array(4_400_001) })).status, 413);

  await ask(PUT, "PUT", "f/abcd1234", { body: body("photo") });
  assert.equal((await ask(DELETE, "DELETE", "", { body: JSON.stringify({ names: ["head"] }) })).status, 400); // only on purpose
  assert.equal((await ask(DELETE, "DELETE", "", { body: JSON.stringify({ names: ["f/abcd1234"] }) })).status, 200);
  assert.equal((await ask(GET, "GET", "f/abcd1234")).status, 404);
  assert.equal(readFileSync(path(dir, "v1", space, "head"), "utf8"), "two");
  assert.equal((await ask(DELETE, "DELETE", "", { body: JSON.stringify({ names: "all" }) })).status, 200);
  assert.equal((await ask(GET, "GET", "head")).status, 404);
  assert.ok(!readdirSync(path(dir, "v1")).includes(space));
});
