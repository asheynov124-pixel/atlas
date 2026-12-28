import test, { after } from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";
import { fakeClaude, refuse, sse } from "./helpers/fake-claude.mjs";

// Through Vercel's AI Gateway: it says which pages a search found, but not which one a claim rests on, so Claude marks that.

const claude = await fakeClaude();
delete process.env.ANTHROPIC_API_KEY;
process.env.AI_GATEWAY_API_KEY = "test-key";
const { fetch } = globalThis;
globalThis.fetch = (url, init) => {
  const u = new URL(url.url ?? url);
  assert.ok(["ai-gateway.vercel.sh", "127.0.0.1"].includes(u.hostname), `${u.hostname} isn't for tests`);
  return fetch(u.hostname === "127.0.0.1" ? u : new URL(u.pathname + u.search, process.env.ANTHROPIC_BASE_URL), init);
};
const { POST: chat } = await import("../src/app/api/chat/route.ts");
const { POST: check } = await import("../src/app/api/check/route.ts");
const { doStop } = await import("../src/lib/trip-server.ts");
const { skillsPack } = await import("../src/lib/skills-server.ts");
after(claude.close);

const post = (route, body) => route(new Request("http://127.0.0.1/", { method: "POST", body: JSON.stringify(body) }));
const events = async (res) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
const voss = async (extra) => events(await post(chat, { messages: [{ role: "user", content: "wage?" }], agentId: "voss", ...extra }));
const said = (out) => out.map((l) => l.t ?? "").join("");
const system = (body) => body.system.map((b) => b.text).join("\n");

const LABOR = { url: "https://nj.gov/wage?a=1", title: "Labor Department" };
const WIKI = { url: "https://en.wikipedia.org/wiki/Wage_(law)", title: "Wage" };
const site = (n) => ({ url: `https://site${n}.com/a`, title: `Page ${n}` });
const used = { input_tokens: 10, output_tokens: 5 };

/** A reply after a search: its words arrive in these pieces. `pages` can be the code of what went wrong, or null for no search. */
const wrote = (pieces, pages = [LABOR, WIKI]) => (res) => {
  const s = sse(res);
  s.start(10);
  if (pages) {
    s.look("s1", "wage");
    s.back("s1", pages);
  }
  s.open({ type: "text", text: "" });
  for (const text of [pieces].flat()) s.add({ type: "text_delta", text });
  s.close();
  s.end("end_turn", used);
};
const answer = async (pieces, pages, extra) => {
  claude.script.push(wrote(pieces, pages));
  return voss(extra);
};

test("a page Claude marks becomes a number, however the words are cut up on the way", async () => {
  const text =
    "It rises to $16.48 [[https://www.nj.gov/wage?a=1]]. By law [[https://en.wikipedia.org/wiki/Wage_(law)]] it follows prices [[https://nj.gov/wage?a=1]][[https://en.wikipedia.org/wiki/Wage_(law)]]. Invented [[https://made-up.com/x]]. Both[[https://nj.gov/wage?a=1, https://en.wikipedia.org/wiki/Wage_%28law%29]]!";
  const [a, b] = ["(https://nj.gov/wage?a=1)", "(https://en.wikipedia.org/wiki/Wage_%28law%29)"];
  for (const size of [1, 2, 3, 7, 31, 1000]) {
    const out = await answer(text.match(new RegExp(`[^]{1,${size}}`, "g")));
    assert.equal(said(out), `It rises to $16.48 [1]${a}. By law [2]${b} it follows prices [1]${a} [2]${b}. Invented. Both [1]${a} [2]${b}!`, `in pieces of ${size}`);
    assert.deepEqual(out.at(-1).sources, [LABOR, WIKI]);
  }
});

test("links, code and brackets of any other kind arrive as they were written", async () => {
  const text = "See [the form](https://nj.gov/wage?a=1), ![chart](https://nj.gov/wage?a=1), [12](https://nj.gov/wage?a=1) counties, `list[0]`, [[1, 2], [3]], [0, 1), if [[ -f x ]], [[h]], [[http]] and   a gap [";
  for (const size of [1, 5, 1000]) assert.equal(said(await answer(text.match(new RegExp(`[^]{1,${size}}`, "g")))), text);
});

test("every row and every sentence keeps its number, but the same one never comes twice in a row", async () => {
  const m = "[[https://nj.gov/wage?a=1]]";
  const n = "[1](https://nj.gov/wage?a=1)";
  assert.equal(said(await answer(`| 2026 | $15.92 ${m} |\n| 2027 | $16.48 ${m} |\n\nIt rose ${m} ${m}. And again ${m}.`)), `| 2026 | $15.92 ${n} |\n| 2027 | $16.48 ${n} |\n\nIt rose ${n}. And again ${n}.`);
});

test("a page no search returned is never shown, whether the search failed, found nothing or never ran", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const pages of ["unavailable", [], null]) {
    const out = await answer("It is $16.48 [[https://made-up.com/x]], up from $15.92.", pages);
    assert.equal(said(out), "It is $16.48, up from $15.92.");
    assert.deepEqual(out.at(-1).sources, []);
  }
  t.mock.method(console, "error", () => {});
  claude.script.push(refuse(400), refuse(400), wrote("It is $16.48 [[https://made-up.com/x]].", null));
  const out = await voss();
  assert.equal(said(out), "It is $16.48.");
  assert.match(out.at(-1).note, /isn't available/);
});

test("half a mark at the end is dropped, and other words that were held back still arrive", async (t) => {
  assert.equal(said(await answer(["It ends here [[https://nj.g"])), "It ends here");
  t.mock.method(console, "error", () => {});
  for (const [end, want] of [["So far [", "So far ["], ["So far [[https://nj", "So far"]]) {
    claude.script.push((res) => {
      const s = sse(res);
      s.start(10);
      s.look("s1", "wage");
      s.back("s1", [LABOR]);
      s.open({ type: "text", text: "" });
      s.add({ type: "text_delta", text: end });
      setTimeout(() => res.destroy(), 30);
    });
    const out = await voss();
    assert.equal(said(out), want);
    assert.ok(out.at(-1).error);
  }
});

test("words come before what Claude does next, and a mark can be cut in two by a pause", async () => {
  claude.script.push(
    (res) => {
      const s = sse(res);
      s.start(10);
      s.look("s1", "wage");
      s.back("s1", [LABOR]);
      s.text("It is up [");
      s.look("s2", "more");
      s.back("s2", [WIKI]);
      s.text("By law [[https://en.wiki");
      s.end("pause_turn", used);
    },
    (res) => {
      const s = sse(res);
      s.start(10);
      s.text("pedia.org/wiki/Wage_(law)]].");
      s.end("end_turn", used);
    },
  );
  const out = (await voss()).map(({ spent, ...l }) => l).filter((l) => "t" in l || l.st);
  assert.deepEqual(out, [
    { st: "Searching the web" },
    { st: "Reading sources" },
    { t: "It is up" },
    { t: " [" },
    { st: "Searching the web" },
    { st: "Reading sources" },
    { t: "By law" },
    { t: " [1](https://en.wikipedia.org/wiki/Wage_%28law%29)" },
    { t: "." },
  ]);
});

test("at most 20 numbers, and each has its page in the list", async () => {
  const pages = Array.from({ length: 24 }, (_, i) => site(i + 1));
  const out = await answer(pages.map((p, i) => `Fact ${i + 1} [[${p.url}]]. `), pages);
  assert.equal(out.at(-1).sources.length, 20);
  assert.ok(said(out).includes("Fact 20 [20](https://site20.com/a). Fact 21. Fact 22."));
});

test("a long address is held for a while and no longer", async () => {
  const text = `[[https://x.com/${"y".repeat(200_000)}`;
  const began = performance.now();
  const out = await answer(text.match(/[^]{1,50}/g));
  assert.equal(said(out), text);
  assert.ok(performance.now() - began < 5000);
});

test("only whoever can search is asked for marks, and others' words are left alone", async () => {
  await answer("Hi.", null);
  assert.match(system(claude.seen.at(-1)), /double square brackets/);
  for (const extra of [{ mode: "council" }, { mode: "verdict" }, { agentId: "quill" }]) {
    const out = await answer("Hi [[https://a.com/x]].", null, extra);
    assert.doesNotMatch(system(claude.seen.at(-1)), /double square brackets/);
    assert.equal(said(out), "Hi [[https://a.com/x]].");
  }
});

test("a skill doesn't tell a researcher that the web is out of reach", async () => {
  const pack = skillsPack();
  pack.index.push({ id: "test-only", name: "Test only" });
  pack.bodies["test-only"] = "Do it well.";
  await answer("Hi.", null, { skillId: "test-only" });
  assert.match(system(claude.seen.at(-1)), /you can search the web, but/);
  await answer("Hi.", null, { skillId: "test-only", agentId: "quill" });
  assert.match(system(claude.seen.at(-1)), /can't run scripts, open files, browse/);
});

const asked = { question: "wage?", answer: "It is $15.92.", since: Date.now() - 1e9, answeredAt: Date.now() - 1e9, updates: [], earlier: [] };

test("a check on a kept question numbers its pages, all of them in its list", async () => {
  const pages = Array.from({ length: 14 }, (_, i) => site(i + 1));
  claude.script.push(wrote(`I looked at [[${pages[13].url}]].\nVERDICT: CHANGED\n${pages.map((p, i) => `Fact ${i + 1} [[${p.url}]].`).join(" ")}`, pages));
  const done = (await events(await post(check, asked))).at(-1);
  assert.ok(done.body.startsWith("Fact 1 [1](https://site1.com/a). Fact 2 [2](https://site2.com/a)."), done.body);
  assert.ok(done.body.endsWith("Fact 12 [12](https://site12.com/a). Fact 13. Fact 14."), done.body);
  assert.equal(done.cited, true);
  assert.deepEqual(done.sources.map((s) => s.url), pages.slice(0, 12).map((p) => p.url));
  assert.match(claude.seen.at(-1).system, /double square brackets/);
});

test("a check that says nothing but a page that isn't there can't tell", async () => {
  claude.script.push(wrote("VERDICT: CHANGED\n[[https://made-up.com/x]]"));
  assert.match((await events(await post(check, asked))).at(-1).error, /couldn't tell/);
});

test("a step of a bigger job lists the pages its words link to", async () => {
  const pages = Array.from({ length: 8 }, (_, i) => site(i + 1));
  const trip = { name: "Wages", goal: "Compare", stops: [{ who: "voss", task: "Look it up" }], you: { name: "", notes: "" } };
  const step = async (text) => {
    const told = [];
    claude.script.push(wrote(text, pages));
    await doStop({ trip, i: 0, sofar: "", left: 5 }, async (x) => void told.push(x), new AbortController().signal);
    return told.findLast((x) => x.k === "end").sources.map((s) => s.title);
  };
  assert.deepEqual(await step("Up 5% ([Page 8](https://site8.com/a)). Down 3% ([Page 7](https://site7.com/a/)). [No](https://made-up.com/x)."), ["Page 8", "Page 7"]);
  assert.deepEqual(await step("Up 5%."), [1, 2, 3, 4, 5, 6].map((n) => `Page ${n}`));
});
