import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { linkedPages, numberedPages, restsOn, samePage } = await import("../src/lib/pages.ts");
const { Log } = await import("../src/lib/stream.ts");
const { splitRemember } = await import("../src/lib/you.ts");
const { runCheck } = await import("../src/lib/kept.ts");
const { resultOf } = await import("../src/lib/trips.ts");

const LAW = "https://en.wikipedia.org/wiki/Wage_(law)";
const page = (n) => ({ url: `https://site${n}.com/a`, title: `Page ${n}` });

test("a page is the same page however its address was copied", () => {
  for (const other of ["https://en.wikipedia.org/wiki/Wage_%28law%29", "http://www.en.wikipedia.org/wiki/Wage_(law)/", `${LAW}#History`]) assert.ok(samePage(LAW, other), other);
  assert.ok(!samePage(LAW, "https://en.wikipedia.org/wiki/Wage"));
});

test("the pages an answer links to are found in every way a link is written", () => {
  const found = new Map([1, 2, 3, 4, 5, 6].map((n) => [page(n).url, n]));
  found.set(LAW, 7);
  const text = `[a](https://site3.com/a) (see https://site1.com/a). <https://site5.com/a> [b](${LAW}), [c]: https://site2.com/a "T" **https://site6.com/a** https://site4.com/another`;
  assert.deepEqual([...linkedPages(text, found).values()], [3, 1, 5, 7, 2, 6]);
});

test("an answer rests on pages it quotes or links to, and not on ones that were only found", () => {
  assert.ok(restsOn("It rose [1](https://en.wikipedia.org/wiki/Wage_%28law%29).", [{ url: LAW, title: "Wage" }]));
  assert.ok(restsOn("It rose.", [{ ...page(1), quote: "It rose" }]));
  assert.ok(!restsOn("It rose.", [page(1)]));
});

test("a reply that is stopped or breaks off still lists the pages behind its numbers", () => {
  for (const end of [{ end: "stopped" }, { end: "failed", why: "The connection dropped." }]) {
    const log = new Log(false);
    log.hear({ did: { k: "search", q: "wage", found: 2, pages: [page(1), { url: LAW, title: "Wage" }] } });
    log.hear({ t: "It rose [1](https://en.wikipedia.org/wiki/Wage_%28law%29). Tips [2](https://unlisted.com/x) rose [1](https://en.wikipedia.org/wiki/Wage_%28law%29). Then" });
    const r = log.result(end);
    assert.ok(r.broke);
    assert.deepEqual(r.sources, [{ url: LAW, title: "Wage" }, { url: "https://unlisted.com/x", title: "" }]);
  }
  const log = new Log(false);
  log.hear({ t: "No numbers" });
  assert.equal(log.result({ end: "stopped" }).sources, undefined);
  assert.deepEqual(numberedPages("A figure of [12](https://a.com/x).", []), []);
});

test("a note to remember is kept without its numbers", () => {
  assert.deepEqual(splitRemember("Noted.\n<remember>Their wage is $16.48 [1](https://nj.gov/wage)</remember>"), { text: "Noted.", remember: "Their wage is $16.48" });
});

test("a check sends the answer and what was reported since without their numbers", async (t) => {
  let sent;
  t.mock.method(globalThis, "fetch", async (_url, init) => ((sent = JSON.parse(init.body)), new Response("{}")));
  await runCheck({ question: "q", answer: "It is 5 [1](https://a.com/x).", answeredAt: 1, updates: [{ at: 2, body: "Now 6 [1](https://b.com/x)." }] }, () => {}, new AbortController().signal);
  assert.equal(sent.answer, "It is 5.");
  assert.match(sent.updates[0], /: Now 6\.$/);
});

test("a bigger job that ends with someone who didn't search lists the pages the work links to", () => {
  const stops = [
    { state: "done", text: "Up 5% ([P](https://site1.com/a)).", sources: [page(1), page(2)] },
    { state: "done", text: "It rose 5% ([P](https://site1.com/a))." },
  ];
  assert.deepEqual(resultOf({ stops }).sources, [page(1)]);
  stops[1].text = "It rose 5%.";
  assert.equal(resultOf({ stops }).sources, undefined);
});
