import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";
const { putBy, backAgain, pickUp } = await import("../src/lib/waiting.ts");

const shelf = () => {
  const m = new Map();
  return { m, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const next = (text, more = {}) => ({ text, files: [], ...more });

test("what waited in a window that closed goes back in the box, once", () => {
  const s = shelf();
  s.setItem("other", "stays");
  assert.equal(putBy(s, "a", { c1: next("and then?", { files: [{ id: "f" }], three: true }) }), true);
  assert.deepEqual(pickUp(s), { c1: { text: "and then?", files: [{ id: "f" }], three: true, held: true } });
  assert.deepEqual(pickUp(s), {});
  assert.equal(s.getItem("other"), "stays");
});

test("a window that comes back keeps what is its own, unless another window has it", () => {
  const s = shelf();
  putBy(s, "a", { c: next("x") });
  assert.equal(backAgain(s, "a"), true);
  putBy(s, "a", { c: next("x") });
  pickUp(s);
  assert.equal(backAgain(s, "a"), false);
});

test("two windows that left something for one chat, nothing to leave, and a damaged entry", () => {
  const s = shelf();
  putBy(s, "a", { c: next("one") });
  putBy(s, "b", { c: next("two", { three: true }) });
  assert.deepEqual(pickUp(s), { c: { text: "one\n\ntwo", files: [], three: true, held: true } });
  assert.equal(putBy(s, "a", {}), false);
  s.setItem("wf_waiting:z", "{oops");
  assert.deepEqual(pickUp(s), {});
  assert.equal(s.length, 0);
});
