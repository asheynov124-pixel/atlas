import test from "node:test";
import assert from "node:assert/strict";
import { Tries, waitText } from "../src/lib/tries.ts";

const MIN = 60_000;

test("a few typos cost nothing, then the wait grows", () => {
  const t = new Tries();
  for (let i = 0; i < 5; i++) assert.equal(t.start("me", 0), 0);
  assert.equal(t.start("me", 0), 30_000);
  assert.equal(t.start("me", 10_000), 20_000); // asking early doesn't restart the clock
  assert.equal(t.start("me", 30_000), 0);
  assert.equal(t.start("me", 30_000), MIN);
});

test("the wait stops growing at an hour", () => {
  const t = new Tries();
  let now = 0;
  for (let i = 0; i < 40; i++) {
    const w = t.start("me", now);
    assert.ok(w <= 60 * MIN);
    now += w;
  }
  t.start("me", now);
  assert.equal(t.start("me", now), 60 * MIN);
});

test("many at once count one by one", () => {
  const t = new Tries();
  const allowed = Array.from({ length: 100 }, () => t.start("me", 0)).filter((w) => w === 0);
  assert.equal(allowed.length, 5);
});

test("the right passcode clears the count, and nobody else's tries slow you down", () => {
  const t = new Tries();
  for (let i = 0; i < 9; i++) t.start("them", 0);
  assert.equal(t.start("me", 0), 0);
  t.right("me");
  for (let i = 0; i < 5; i++) assert.equal(t.start("me", 0), 0);
});

test("a day without tries starts fresh, and memory stays small", () => {
  const t = new Tries(100);
  for (let i = 0; i < 9; i++) t.start("me", 0);
  assert.equal(t.start("me", 25 * 60 * MIN), 0);
  for (let i = 0; i < 500; i++) t.start("x" + i, 0);
  assert.ok(t.size <= 100);
});

test("says how long in plain words", () => {
  assert.equal(waitText(30_000), "30 seconds");
  assert.equal(waitText(1), "1 second");
  assert.equal(waitText(61_000), "2 minutes");
  assert.equal(waitText(60 * MIN), "1 hour");
});
