import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import "./helpers/load.mjs";

const dir = mkdtempSync(join(tmpdir(), "alerts-"));
process.env.WAYFOLD_SYNC_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const push = await import("web-push");
const A = await import("../src/lib/alerts.ts");

const device = (endpoint) => ({ endpoint, keys: { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: randomBytes(16).toString("base64url") } });
const phone = device("https://web.push.apple.com/abc");
const mac = device("https://fcm.googleapis.com/fcm/send/xyz");
const note = { title: "Book it?", body: "It is low.", url: "/#/g/a", tag: "goal:a" };

test("only real push services can be signed up", () => {
  assert.ok(A.readSub(phone));
  assert.ok(A.readSub(mac));
  for (const endpoint of ["http://web.push.apple.com/a", "https://web.push.apple.com.evil.com/a", "https://localhost/a", "https://web.push.apple.com:8080/a", "https://169.254.169.254/a", "nope"]) assert.equal(A.readSub({ ...phone, endpoint }), null);
  assert.equal(A.readSub({ endpoint: phone.endpoint, keys: {} }), null);
});

test("the keys are made once, and every device gets each alert until it turns them off", async () => {
  const keys = await Promise.all([A.alertKey(), A.alertKey(), A.alertKey()]);
  assert.equal(new Set(keys).size, 1);
  await A.addDevice(phone);
  await A.addDevice(phone);
  await A.addDevice(mac);
  const sent = [];
  A.post.send = async (to, text, o) => {
    const d = push.generateRequestDetails(to, text, o); // it can really be locked for this device
    assert.ok(d.body.length > 0 && !d.body.includes("Book it?"));
    if (to.endpoint === mac.endpoint) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push([to.endpoint, JSON.parse(text).title]);
    return { statusCode: 201 };
  };
  assert.equal(await A.alert(note), 1);
  assert.deepEqual(sent, [[phone.endpoint, "Book it?"]]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "alerts/v1.json"), "utf8")).to.map((x) => x.endpoint), [phone.endpoint]);
});
