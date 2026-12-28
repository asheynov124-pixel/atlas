import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./helpers/load.mjs";

const { blocksOf, doing, kindOf, lastLine, linesOf, nowLine, partOf, stillRough, sumUp, triedSay, pagesOf } = await import("../src/lib/work-log.ts");

const at = 1000;
const wrote = (path) => ({ at, k: "wrote", path, lines: 10 });
const edited = (path) => ({ at, k: "edited", path, add: 1, del: 1, diff: "-a\n+b" });
const search = (found) => ({ at, k: "search", q: "x", found, pages: [] });
const pass = { at, k: "ran", ok: true, tried: [] };
const fail = (problem) => ({ at, k: "ran", ok: false, tried: [], problem });
const thought = (ms) => ({ at, k: "thought", ms });

test("a problem and what was done about it are one block, up to the run that passed", () => {
  const lines = linesOf([wrote("a.js"), pass, fail("No"), thought(1000), edited("a.js"), pass, wrote("b.js")]);
  assert.deepEqual(lines.map((l) => l.k), ["wrote", "ran", "fix", "wrote"]);
  assert.deepEqual([lines[2].ok, lines[2].steps.map((s) => s.k)], [true, ["ran", "thought", "edited", "ran"]]);
});

test("a second failure stays in the same block, and one that never passed says so", () => {
  const [fix, ...more] = linesOf([fail("One"), edited("a.js"), fail("Two"), edited("a.js")]);
  assert.deepEqual([fix.ok, fix.steps.length, more], [false, 4, []]);
});

test("the work is summed up in plain words, and never claims a fix that wasn't checked", () => {
  assert.equal(sumUp([search(10), search(4)]), "2 searches, 14 pages found");
  assert.equal(sumUp([search(1)]), "1 search, 1 page found");
  assert.equal(sumUp([search(0)]), "1 search, nothing found");
  assert.equal(sumUp([wrote("index.html"), wrote("a.js"), wrote("a.js"), wrote("s.css"), pass, fail("No"), edited("a.js"), fail("No"), edited("a.js"), pass]), "Wrote 3 files, ran it 4 times, fixed 1 problem");
  assert.equal(sumUp([edited("a.js"), pass]), "Changed 1 file, ran it once");
  assert.equal(sumUp([wrote("a.js"), fail("One"), edited("a.js"), fail("Two"), edited("a.js"), pass]), "Wrote 1 file, ran it 3 times, fixed 2 problems");
  assert.equal(sumUp([wrote("a.js"), fail("No"), edited("a.js")]), "Wrote 1 file, ran it once, 1 problem not fixed");
  assert.equal(sumUp([thought(9000)]), "");
});

test("a second test that passes with nothing changed in between fixed nothing", () => {
  assert.equal(sumUp([wrote("a.js"), fail("No"), pass]), "Wrote 1 file, ran it twice");
  assert.equal(sumUp([wrote("a.js"), fail("No"), thought(3000), fail("No"), pass]), "Wrote 1 file, ran it 3 times");
  assert.equal(sumUp([wrote("a.js"), fail("One"), fail("Two"), edited("a.js"), pass]), "Wrote 1 file, ran it 3 times, fixed 1 problem");
});

test("each file is named by what it is for, and only in a web app", () => {
  const app = ["index.html", "styles.css", "app.js"];
  assert.deepEqual(app.map((p) => partOf(p, app)), ["the page", "the look", "how it works"]);
  const more = [...app, "data.js", "about.html", "notes.md"];
  assert.deepEqual(more.map((p) => partOf(p, more)), ["the page", "the look", "part of how it works", "part of how it works", "another page", ""]);
  assert.equal(partOf("sort.js", ["sort.js"]), "");
});

test("a version is finished once anything made of it came out whole", () => {
  const files = [];
  const rough = { build: { files, rough: true } };
  assert.equal(stillRough([rough]), true);
  assert.equal(stillRough([rough, {}]), true, "an answer that tested nothing changes nothing");
  assert.equal(stillRough([rough, {}, { build: { files } }]), false);
  assert.equal(stillRough([rough, rough]), true);
  assert.equal(stillRough([{ build: { files } }, rough]), false);
  assert.equal(stillRough([{}]), false, "one from before builds were saved");
});

test("a moment's thought leaves nothing to look at, a longer one does, and old messages keep theirs", () => {
  assert.equal(kindOf({ thinking: "Hm", took: 900 }), "");
  assert.equal(kindOf({ thinking: "Hm", took: 2000, did: [thought(1500)] }), "");
  assert.equal(kindOf({ thinking: "Hm", took: 20_000, did: [thought(12_000)] }), "thought");
  assert.equal(kindOf({ thinking: "Hm" }), "old");
  assert.equal(kindOf({}), "");
  assert.equal(kindOf({ did: [thought(1500), search(3)], took: 4000 }), "work");
  // While it is written: a longer think shows as soon as the words start, so nothing is pushed down at the end.
  const live = { streaming: true, content: "", thinking: "Hm" };
  assert.equal(kindOf(live), "");
  assert.equal(kindOf({ ...live, did: [thought(5000)] }), "work");
  assert.equal(kindOf({ ...live, content: "So", did: [thought(5000)] }), "thought");
  assert.equal(kindOf({ ...live, content: "So", did: [thought(1500)] }), "");
  assert.equal(kindOf({ ...live, content: "So" }), "");
});

test("the current step is said as it is", () => {
  assert.deepEqual(nowLine({ k: "writing", path: "app.js", text: "a\nb\n" }), { verb: "Writing", path: "app.js", side: "2 lines" });
  assert.deepEqual(nowLine({ k: "running", n: 3, of: 7, say: "Tapped “Add”" }), { verb: "Testing it, step 3 of 7", small: "Tapped “Add”" });
  assert.equal(nowLine({ k: "running", n: 0, of: 0, say: "" }).verb, "Starting the app");
  assert.equal(nowLine({ k: "searching", q: "heat pumps" }).about, "“heat pumps”");
  assert.equal(doing({ k: "writing", path: "a", text: "" }), "Working");
  assert.equal(triedSay([{ say: "Typed “Milk”", ok: true }, { say: "Tapped “Add”", ok: true }]), "Typed “Milk”, tapped “Add”");
  assert.equal(triedSay([1, 2, 3].map((n) => ({ say: `Tapped ${n}`, ok: true })), 2), "Tapped 1, tapped 2, and 1 more");
  assert.equal(lastLine("One\n\n**Two** `three`\n"), "Two three");
});

const html = (text) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, text));
const whole = (text) => html(text).replace(/\n+/g, "\n").trim();
const pieces = (text) => blocksOf(text).map(html).join("\n").replace(/\n+/g, "\n").trim();

const PARTS = [
  "Plain words.", "Two\nlines", "# Heading", "Title\n===", "**bold** and [1](https://a.example/x)", "- one\n- two", "- one\n\n- two\n\n  still two", "1. one\n2. two", "2) two\n\n   more\n\n3) three",
  "- a\n  ```js\n  let x;\n\n  let y;\n  ```", "- ```\n  in a list\n\n  ```", "- unclosed\n  ```\n  code", "* a\n  - b\n\n    c", "```js\nconst a = 1;\n\nconst b = 2;\n```", "~~~\n```\n\nx\n~~~", "````md\n```\n\n# no\n```\n````", "```\nno end\n\nhere",
  "   ```\n   in by three\n\nout\n   ```", "> quote\n> more\n\n> another", "> - a\n>\n> b", "| a | b |\n|---|--:|\n| 1 | 2 |", "- [ ] to do\n- [x] done", "---", "* * *", "    indented\n\n    code", "  leading spaces", "<div>\n\ntext\n\n</div>", "<!-- a\n\nb -->", "<pre>\n\n# not a heading\n</pre>", "<script>x</script>",
  "-\ttabbed\n\n\tmore", "text\n- list after", "- a\nlazy", "1986. A year.", "+ plus\n\n\n+ plus", "word\\\nbreak", "a  \nb", "-", "10", "***\nafter",
];

test("an answer in pieces looks the same as the whole", () => {
  // Every pair, and longer mixes, always the same ones. The parser itself misses a list that follows indented code
  // with an empty line in it, unless the two are read apart, so those are left out.
  const same = (text) => /    code\n{2,}(\d+[.)]|-)/.test(text) || assert.equal(pieces(text), whole(text), JSON.stringify(text));
  for (const a of PARTS) for (const b of PARTS) for (const gap of ["\n", "\n\n"]) same(a + gap + b);
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 500; i++) {
    const text = Array.from({ length: 3 + next(4) }, () => PARTS[next(PARTS.length)] + ["\n", "\n\n", "\n\n\n"][next(3)]).join("");
    same(text);
  }
});

test("links and footnotes given apart from their use keep the text in one piece", () => {
  for (const text of ["See [the site][a].\n\nMore.\n\n[a]: https://a.example", "A claim[^1].\n\nMore.\n\n[^1]: The note.", "> [a]: https://a.example\n\n[a]"]) {
    assert.equal(blocksOf(text).length, 1);
    assert.equal(pieces(text), whole(text));
  }
});

test("pieces already finished stay as they are while the rest is written", () => {
  const text = "# Plan\n\nFirst this.\n\n1. One\n\n2. Two\n\n```js\nlet a;\n\nlet b;\n```\n\nThe end.";
  assert.equal(blocksOf(text).join(""), text);
  assert.equal(blocksOf(text).length, 5);
  let done = [];
  for (let n = 1; n <= text.length; n++) {
    const now = blocksOf(text.slice(0, n)).slice(0, -1);
    assert.deepEqual(now.slice(0, done.length), done, text.slice(0, n));
    done = now;
  }
});

test("pages found so far are listed once each, newest first", () => {
  const page = (url) => ({ url, title: url });
  const did = [{ at: 1, k: "search", q: "a", found: 2, pages: [page("x"), page("y")] }, { at: 2, k: "thought", ms: 5 }, { at: 3, k: "search", q: "b", found: 2, pages: [page("y"), page("z")] }];
  assert.deepEqual(pagesOf(did).map((p) => p.url), ["z", "y", "x"]);
  assert.deepEqual(pagesOf(), []);
});
