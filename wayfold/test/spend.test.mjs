import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const box = new Map();
globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => void box.set(k, String(v)), removeItem: (k) => void box.delete(k) };
const { DEFAULT_LIMIT, addSpent, allowMore, loadLimit, money, roomToday, saveLimit } = await import("../src/lib/spend.ts");
beforeEach(() => box.clear());

test("pauses once today's spending reaches the limit", () => {
  assert.equal(loadLimit(), DEFAULT_LIMIT);
  assert.equal(roomToday(), true);
  addSpent(DEFAULT_LIMIT);
  assert.equal(roomToday(), false);
});

test("allowing more lasts for today only", () => {
  saveLimit(2);
  addSpent(2.5);
  assert.equal(roomToday(), false);
  allowMore();
  assert.equal(roomToday(), true); // another $2 from here, not from the old mark
  addSpent(1.9);
  assert.equal(roomToday(), true);
  addSpent(0.2);
  assert.equal(roomToday(), false);
  const Real = Date;
  try {
    globalThis.Date = class extends Real {
      constructor(...a) {
        super(...(a.length ? a : [Real.now() + 24 * 3600_000]));
      }
    };
    assert.equal(roomToday(), true);
    addSpent(2);
    assert.equal(roomToday(), false);
  } finally {
    globalThis.Date = Real;
  }
});

test("no limit means no limit, and damaged settings fall back", () => {
  saveLimit(null);
  addSpent(500);
  assert.equal(roomToday(), true);
  for (const bad of ["x", "-1", "{}"]) {
    box.set("wf_limit_v1", bad);
    assert.equal(loadLimit(), DEFAULT_LIMIT);
  }
});

test("shows dollars people can read", () => {
  assert.equal(money(0), "$0.00");
  assert.equal(money(0.0013), "under 1¢");
  assert.equal(money(0.42), "$0.42");
  assert.equal(money(13.1), "$13.10");
});

test("the limit still holds when the browser won't save", (t) => {
  t.mock.method(localStorage, "setItem", () => {
    throw new Error("full");
  });
  saveLimit(1);
  addSpent(1.5);
  assert.equal(roomToday(), false);
  t.mock.restoreAll();
  saveLimit(1); // room again: back to normal storage
  addSpent(0);
});
