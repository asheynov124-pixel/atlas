import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { runCheck } = await import("../src/lib/kept.ts");
const kept = { question: "q", answer: "a", answeredAt: 1, updates: [] };

/** Run a check against a server that sends these lines and then ends as `finish` says. */
function check(t, lines, finish) {
  const ctrl = new AbortController();
  t.mock.method(globalThis, "fetch", async () => {
    let sent = false;
    return new Response(
      new ReadableStream({
        pull(c) {
          if (sent) return finish(c, ctrl);
          sent = true;
          c.enqueue(new TextEncoder().encode(lines.map((l) => JSON.stringify(l) + "\n").join("")));
        },
      }),
    );
  });
  return runCheck(kept, () => {}, ctrl.signal);
}

const searched = [{ st: "Searching the web", spent: 0.1 }, { spent: 0.3 }];
const endings = {
  stopped: (c, ctrl) => (ctrl.abort(), c.error(ctrl.signal.reason)),
  dropped: (c) => c.error(new TypeError("network error")),
  "cut off": (c) => c.close(),
};

for (const [how, finish] of Object.entries(endings)) {
  test(`a check that is ${how} still counts what it cost`, async (t) => {
    const r = await check(t, searched, finish);
    assert.equal(r.ok, false);
    assert.equal(r.cost, 0.3);
    assert.equal(!!r.error, how !== "stopped");
  });
}

test("a finished check reports its result and final cost", async (t) => {
  const r = await check(t, [...searched, { done: true, verdict: "none", cost: 0.4, spent: 0.4 }], endings["cut off"]);
  assert.deepEqual([r.ok, r.verdict, r.cost], [true, "none", 0.4]);
});
