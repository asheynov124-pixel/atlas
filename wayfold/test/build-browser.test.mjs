import "./helpers/load.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { work } = await import("../src/lib/build-files.ts");
const { DRIVER, guard, syntax } = await import("../src/lib/build-page.ts");
const { framePage } = await import("../src/lib/apps.ts");
const { runApp, stays } = await import("../src/lib/build-run.ts");
const { readBuild } = await import("../src/lib/build-wire.ts");
const { buildReply, peek } = await import("../src/lib/builder.ts");
const { changes, inShort, marks } = await import("../src/lib/diff.ts");
const { attach } = await import("../src/lib/files.ts");
const { streamReply } = await import("../src/lib/stream.ts");

/* ---------- files ---------- */

const FILES = [{ path: "app.js", text: "let a = 1;\nfunction draw() {\n  list();\n}\nlet b = 1;\n" }];
const edit = (edits, missed = 0) => work(FILES, { name: "edit_file", path: "app.js", edits }, missed, () => null);
const write = (path, content, files = FILES) => work(files, { name: "write_file", path, content }, 0, () => null);
const read = (more, older = () => null) => work(FILES, { name: "read_file", path: "app.js", ...more }, 0, older);

test("edits are exact, run in order, and all go in or none do", () => {
  const good = edit([{ find: "let b = 1;", replace: "let b = $&2;" }, { find: "list();", replace: "list(b);" }]);
  assert.equal(good.files[0].text, "let a = 1;\nfunction draw() {\n  list(b);\n}\nlet b = $&2;\n");
  assert.match(good.text, /2 changes, now 6 lines/);

  const half = edit([{ find: "let b", replace: "let c" }, { find: "let b", replace: "let d" }]);
  assert.ok(half.error);
  assert.equal(half.files, FILES);
  assert.match(half.text, /edit 2 of 2 isn't in app\.js \(after the edits before it\)/);

  assert.match(edit([{ find: "= 1;", replace: "= 2;" }]).text, /appears 2 times in app\.js, on lines 1, 5/);
  assert.equal(edit([{ find: "= 1;", replace: "= 2;", all: true }]).error, undefined);
  assert.match(edit([{ find: "let a", replace: "let a" }]).text, /Nothing changed/);
});

test("an edit that doesn't match shows the closest text, and after three asks for the whole file", () => {
  const near = [{ find: "function draw() {\n  lists();", replace: "" }];
  assert.match(edit(near).text, /closest text is:\n1\| let a = 1;\n2\| function draw\(\) \{\n3\| {3}list/);
  assert.doesNotMatch(edit(near, 1).text, /write_file/);
  assert.match(edit(near, 2).text, /3 edits in a row that didn't match\. Send the whole file/);
});

test("a file with a mistake in it is saved, and the mistake is named", () => {
  const w = write("app.js", "let a = 1;\nlet = ;");
  assert.equal(w.files[0].text, "let a = 1;\nlet = ;");
  assert.match(w.bad, /^app\.js line 2: /);
  assert.match(w.text, /Replaced app\.js, 2 lines\.\nIt has a syntax error/);
});

test("files that are too big, or too many, aren't saved", () => {
  assert.match(write("app.js", "x".repeat(120_001)).text, /Not saved: app\.js would be 120,001 characters/);
  const dozen = Array.from({ length: 12 }, (_, i) => ({ path: `${i}.txt`, text: "" }));
  assert.match(write("one-more.txt", "", dozen).text, /Not saved: an app holds 12 files/);
  const heavy = ["a", "b", "c"].map((path) => ({ path, text: "x".repeat(99_000) }));
  assert.match(write("d", "x".repeat(9000), heavy).text, /Not saved: all the files together/);
});

test("reads with line numbers, and from older versions", () => {
  assert.equal(read({ from: 2, to: 3 }).text, "app.js, lines 2 to 3 of 6:\n2| function draw() {\n3|   list();");
  assert.match(read({ version: 1 }, (n) => n === 1 && [{ path: "app.js", text: "old" }]).text, /1\| old/);
  assert.match(read({ version: 9 }).text, /There is no version 9/);
  assert.match(read({ from: 90 }).text, /has only 6 lines/);
});

/* ---------- scripts ---------- */

test("checks the syntax of what it can, and lets the rest be", () => {
  const ok = [["a.mjs", "import x from 'x';\nexport default x;"], ["a.py", "def x(:"], ["a.html", `<script type="application/json">{"a":</script><!-- <script>let = </script> -->`], ["a.json", "[1]"]];
  for (const [path, text] of ok) assert.equal(syntax({ path, text }), "", path);
  assert.match(syntax({ path: "a.html", text: "<p>\n<script>\nlet a;\nlet = ;\n</script>" }), /^a\.html line 4: /);
  assert.match(syntax({ path: "a.json", text: "{" }), /^a\.json: /);
});

test("every kind of loop gets a check, and still does what it did", () => {
  const code = `const out = [];
outer: for (let i = 0; i < 3; i++) for (const c of "ab") { if (i === 1) continue outer; out.push(c + i); }
let n = 0; while (n < 2) n++; do n++; while (n < 5);
for (const k in { x: 1 }) out.push(k);
return [...out, n];`;
  const laps = [];
  const run = new Function("__lap", guard(`(() => {${code}})`, false, "app.js", 10).replace("(() => {", "").replace(/\}\)$/, ""));
  assert.deepEqual(run((file, line) => laps.push(`${file} ${line}`)), ["a0", "b0", "a2", "b2", "x", 5]);
  assert.deepEqual([...new Set(laps)], ["app.js 11", "app.js 12", "app.js 13"]);
});

test("the hands that use an app are a script the browser can read", () => {
  assert.equal(syntax({ path: "driver.js", text: `(() => {${DRIVER}})();` }), "");
  const whole = framePage("", {}, DRIVER); // it shares its place with the helper every app gets
  assert.equal(syntax({ path: "helper.js", text: whole.slice(whole.indexOf("<script>") + 8, whole.lastIndexOf("</script>")) }), "");
});

/* ---------- what changed ---------- */

test("shows what changed with two lines around it, and groups that touch as one", () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const after = lines.with(4, "five").with(8, "nine").toSpliced(20, 1);
  const [c, ...rest] = changes([{ path: "a", text: lines.join("\n") }, { path: "same", text: "x" }], [{ path: "a", text: after.join("\n") }, { path: "same", text: "x" }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([c.path, c.add, c.del], ["a", 2, 3]);
  assert.equal(c.lines.map((l) => l.t).join(""), "  -+   -+  …  -  ");
  assert.deepEqual(c.lines[0], { t: " ", text: "line 3", n: 3 });
  assert.deepEqual(c.lines[3], { t: "+", text: "five", n: 5 });
  assert.equal(c.lines.filter((l) => l.t === " ").every((l) => after[l.n - 1] === l.text), true);
});

test("new and deleted files are all plus and all minus", () => {
  const [made, gone] = changes([{ path: "old.js", text: "a\nb" }], [{ path: "new.js", text: "c\n" }]);
  assert.deepEqual([made.path, made.add, made.del], ["new.js", 1, 0]);
  assert.deepEqual([gone.path, gone.add, gone.del], ["old.js", 0, 2]);
});

test("a file of 3,000 lines is compared in good time", () => {
  const before = Array.from({ length: 3000 }, (_, i) => `const x${i} = ${i % 7};`);
  const after = before.map((l, i) => (i % 10 ? l : `${l} // changed`));
  const from = performance.now();
  const [c] = changes([{ path: "a.js", text: before.join("\n") }], [{ path: "a.js", text: after.join("\n") }]);
  assert.deepEqual([c.add, c.del], [300, 300]);
  assert.ok(performance.now() - from < 3000);
});

test("one edit in short: at most 8 lines, with both sides of it", () => {
  const long = (word) => Array.from({ length: 9 }, (_, i) => `${word} ${i}`).join("\n");
  const s = inShort(`top\n${long("old")}\nend`, `top\n${long("new")}\nend`);
  assert.deepEqual([s.add, s.del], [9, 9]);
  assert.deepEqual(s.diff.split("\n").map((l) => l[0]).join(""), "---+++++");
  assert.equal(inShort("a\nb\nc", "a\nB\nc").diff, " a\n-b\n+B\n c");
});

test("which lines a change made, and where to look", () => {
  assert.deepEqual(marks("a\nb\nc", "a\nB\nb2\nc"), { lines: [2, 3], at: 3 });
  assert.deepEqual(marks("a\nb\nc", "a\nc"), { lines: [], at: 1 });
  assert.deepEqual(marks("a\nb", "b"), { lines: [], at: 1 });
  assert.deepEqual(marks("a", "a"), { lines: [], at: 0 });
});

/* ---------- a file on its way ---------- */

test("shows a file while it arrives, wherever the line is cut", () => {
  const content = 'let a = "x";\n// é \\ \u{1F600} "path": "no"\nend';
  const whole = JSON.stringify({ path: "app.js", content }).replace("é", "\\u00e9");
  for (let i = 0; i <= whole.length; i++) assert.ok(content.startsWith(peek(whole.slice(0, i)).text.replace(/[\ud800-\udbff]$/, "")), whole.slice(0, i));
  assert.deepEqual(peek(whole), { path: "app.js", text: content });
  assert.deepEqual(peek('{"path":"a.js","edits":[{"find":"q","replace":"one"},{"find":"w","replace":"tw'), { path: "a.js", text: "tw", edits: [{ find: "q", replace: "one" }, { find: "w", replace: "tw" }] });
  assert.deepEqual(peek('{"path":"a.js","edits":[{"find":"q","replace":"\\"find\\": 1"},{"find":"w'), { path: "a.js", text: '"find": 1', edits: [{ find: "q", replace: '"find": 1' }] });
  assert.deepEqual(peek("nonsense"), { path: "", text: "" });
});

/* ---------- a test of an app ---------- */

const PAGE = [{ path: "index.html", text: "<p>Hi" }];
const ran = { steps: [], problems: [], asked: [], console: [], screen: "Hi", size: [390, 700], wide: "" };
const on = new AbortController().signal;
const tryOut = (actions, outcome, files = PAGE, saved = false) => runApp(files, { actions, saved }, { chatId: "c", store: "app:x" }, () => {}, on, async () => outcome);

test("a test that went well, told to Claude and to the user", async () => {
  const actions = [{ do: "type", target: "New task", text: "Milk" }, { do: "tap", target: "Add" }, { do: "see", text: "Milk" }, { do: "wait", ms: 100 }];
  const r = await tryOut(actions, { ran: { ...ran, steps: actions.map(() => ({ ok: true, say: "done" })) } });
  assert.ok(r.ok);
  assert.match(r.text, /^Ran the app at 390 by 700\. No errors\. 4 of 4 steps/);
  assert.deepEqual(r.tried.map((t) => t.say), ["Typed “Milk” in New task", "Tapped “Add”", "Saw “Milk”", "Waited"]);
  assert.equal(r.problem, undefined);
});

test("what the user reads stops at the first step that failed, and says why in plain words", async () => {
  const cases = [
    [{ do: "see", text: "Milk" }, "no, it isn't on screen", "“Milk” never showed up"],
    [{ do: "not_see", text: "Milk" }, "it is still on screen", "“Milk” was still there"],
    [{ do: "tap", target: "Add" }, "nothing on screen has that name", "There was no “Add” to tap"],
    [{ do: "type", target: "Name", text: "x" }, "nothing on screen has that name", "There was no “Name” to type in"],
    [{ do: "tap", target: "Add" }, "it is turned off (disabled)", "“Add” was turned off"],
    [{ do: "tap", target: "Add" }, "something is on top of it: Hello", "Something was covering “Add”"],
    [{ do: "tap", target: "css:.x" }, "nothing on screen has that name", "Part of the screen it needed wasn’t there to use"],
  ];
  for (const [step, say, problem] of cases) {
    const r = await tryOut([{ do: "wait" }, step, { do: "wait" }], { ran: { ...ran, steps: [{ ok: true, say: "" }, { ok: false, say }, { ok: true, say: "" }] } });
    assert.equal(r.problem, problem);
    assert.ok(!r.ok && r.detail.endsWith(say));
    assert.deepEqual(r.tried.map((t) => t.ok), [true, false]);
  }
});

test("errors, loops and freezes in plain words, with the browser's own kept", async () => {
  const problem = "app.js line 16: ReferenceError: item is not defined";
  const r = await tryOut([], { ran: { ...ran, problems: [problem] } });
  assert.deepEqual([r.ok, r.problem, r.detail], [false, "It hit an error in app.js, line 16", problem]);

  const start = { do: "tap", target: "Start" };
  const froze = await tryOut([start], { early: "silent", at: 0, steps: [] });
  assert.equal(froze.problem, "It froze when “Start” was tapped");
  assert.match(froze.text, /stopped responding during step 1 \(tap "Start"\)/);
  assert.deepEqual(froze.tried, [{ ok: false, say: "Tried to tap “Start”" }]);

  assert.match((await tryOut([start], { early: "reloaded", at: 0, steps: [] })).problem, /started itself over/);
  assert.equal(await tryOut([start], { early: "stopped", at: 0, steps: [] }), null);
});

test("a test that has ended stays in view until there is new code to see, or its answer is done", () => {
  const after = (now, msgId = "m") => stays("m", { msgId, now });
  assert.deepEqual([after({ k: "running", n: 2, of: 2, say: "" }), after({ k: "thinking" }), after({ k: "answering" })], [true, true, true]);
  assert.deepEqual([after({ k: "writing", path: "app.js", text: "" }), stays("m", undefined), stays(undefined, undefined)], [false, false, false]);
  assert.equal(after({ k: "thinking" }, "next"), false); // a waiting message went the moment this answer ended
});

test("an app that can't start isn't run", async () => {
  const never = async (files) => runApp(files, { actions: [], saved: false }, { chatId: "c", store: "app:x" }, () => {}, on, () => assert.fail("it ran"));
  assert.match((await never([])).problem, /no page to open/);
  assert.match((await never([{ path: "index.html", text: '<script src="gone.js"></script>' }])).problem, /gone\.js is missing/);
  assert.match((await never([{ path: "index.html", text: '<script src="https://cdn.example/x.js"></script>' }])).problem, /something from the internet/);
  assert.match((await never([{ path: "index.html", text: "<script>let = ;</script>" }])).problem, /a mistake in index\.html, line 1/);
});

test("what the user saved isn't sent to Claude, but what's wrong with the code is", async () => {
  const says = ['done, but the field now holds "secret"', "done; then an error: a.js line 2: Error: secret", "it has no such option. It has: secret, other"];
  const steps = says.map((say, i) => ({ ok: i < 2, say }));
  const problems = ["a.js line 2: Error: secret", 'SyntaxError: "secret" is not valid JSON', "a.js line 9: TypeError: x.map is not a function", "TypeError: Iterator value secret is not an entry object", "a.js line 4: RangeError: Invalid time zone specified: secret", "TypeError: No rate for secret", "TypeError: Cannot set properties of undefined (setting 'secret')"];
  const actions = [{ do: "type", target: "Name", text: "x" }, { do: "tap", target: "Add" }, { do: "choose", target: "Sort", text: "Old" }];
  const { text } = await tryOut(actions, { ran: { ...ran, steps, problems, screen: "secret", console: ["secret"], asked: ["secret"] } }, PAGE, true);
  assert.doesNotMatch(text, /secret/);
  assert.match(text, /- a\.js line 2: Error: an error whose words aren't shown\n/);
  assert.match(text, /- a\.js line 4: RangeError: an error whose words aren't shown\n/);
  assert.match(text, /Cannot set properties of undefined\n/);
  assert.match(text, /x\.map is not a function/);
  assert.match(text, /3\. choose "Sort" with "Old": FAILED, it has no such option\. It has: \(not shown\)/);
});

/* ---------- the whole loop ---------- */

let made = 0;
const use = (name, input) => ({ type: "tool_use", id: `t${++made}`, name, input });
const W = (content = "<p>Hi") => use("write_file", { path: "index.html", content });
const E = (find, replace) => use("edit_file", { path: "index.html", edits: [{ find, replace }] });
const R = () => use("run_app", { actions: [] });
/** The lines of a turn that ends in tools. */
const turn = (...content) => [
  ...content.flatMap((b) => (b.type === "text" ? [{ t: b.text }] : [{ tool: b.name }, { in: JSON.stringify(b.input) }])),
  { turn: { content: [{ type: "thinking", thinking: "", signature: `s${++made}` }, ...content] } },
];
const DONE = [{ st: "" }, { t: "It works." }, { done: true, cost: 0 }];
const OK = { text: "Ran.", ok: true, tried: [] };

/** Answers each request with the next list of lines (the last one again when they run out), and keeps every post. */
function world(answers, { usd = 0.01, args = {}, run = async () => OK, signal = on } = {}) {
  const w = { posts: [], runs: 0, kept: [], now: [], spent: [] };
  globalThis.fetch = async (_, { body, signal: s }) => {
    const post = JSON.parse(body);
    if (post.build) assert.equal(typeof readBuild(post.build), "object", `the server would refuse it: ${readBuild(post.build)}`);
    w.posts.push(post);
    let lines = answers[Math.min(w.posts.length, answers.length) - 1];
    if (typeof lines === "function") lines = lines(post, s);
    if (lines instanceof Response) return lines;
    const spent = post.build.spent + usd;
    return new Response(lines.map((l) => JSON.stringify({ ...l, spent, ...(l.done ? { cost: spent } : {}) }) + "\n").join(""));
  };
  const hear = { now: (n) => w.now.push(n), keep: (p) => w.kept.push(p), spent: (usd) => w.spent.push(usd) };
  const ask = { agentId: "chassis", model: "opus", messages: [{ role: "user", content: "Make it" }], older: () => null, left: () => 5, chatId: "c", store: "app:x", ...args };
  w.reply = buildReply(ask, hear, signal, async (...a) => (w.runs++, run(...a)));
  return w;
}
const kinds = (r) => r.did.map((d) => d.k);
const same = ({ steps, spent, wrap, again, ...rest }) => rest;

test("writes, tests, fixes and finishes, and no request changes what came before", async () => {
  const w = world([turn({ type: "text", text: "A page first." }, W(), R()), turn(E("Hi", "Hello"), R()), DONE]);
  const r = await w.reply;
  assert.equal(r.text, "It works.");
  assert.deepEqual(r.build, { files: [{ path: "index.html", text: "<p>Hello" }] });
  assert.deepEqual(kinds(r), ["said", "wrote", "ran", "edited", "ran"]);
  assert.deepEqual([r.did[1].lines, r.did[3].diff], [1, "-<p>Hi\n+<p>Hello"]);
  assert.ok(r.did.every((d) => d.at >= 0) && r.took >= 0);
  assert.equal(r.cost.toFixed(2), "0.03");
  assert.deepEqual(w.spent.map((x) => x.toFixed(2)), ["0.01", "0.02", "0.03"]);
  for (const [i, p] of w.posts.entries()) {
    assert.deepEqual(same(p.build), same(w.posts[0].build));
    if (i) assert.deepEqual(p.build.steps.slice(0, i - 1), w.posts[i - 1].build.steps);
  }
  assert.deepEqual(w.posts[2].build.files, []); // the files from before the message, not the ones it has made since
});

test("an ordinary answer is one request, and comes back as streamReply would give it", async () => {
  const lines = [{ agent: "quill", model: "sonnet" }, { st: "" }, { t: "Hello." }, { done: true }];
  const w = world([lines], { args: { agentId: "auto" } });
  const r = await w.reply;
  assert.deepEqual([r.text, r.did, r.build, r.note, w.posts.length], ["Hello.", [], undefined, undefined, 1]);
  assert.deepEqual(w.now.map((n) => n.k), ["picking", "thinking", "answering"]);
  assert.deepEqual(w.kept.filter((p) => p.agent).map((p) => [p.agent, p.model]), [["quill", "sonnet"]]);
  const plain = await streamReply(w.posts[0], () => {}, on);
  assert.deepEqual({ ...plain, took: 0 }, { ...r, took: 0 });
});

test("once Auto has picked, later requests ask for that crew member", async () => {
  const w = world([[{ agent: "chassis", model: "opus" }, ...turn(W())], DONE], { args: { agentId: "auto", model: "sonnet" } });
  await w.reply;
  assert.deepEqual(w.posts.map((p) => [p.agentId, p.model]), [["auto", "sonnet"], ["chassis", "opus"]]);
});

test("starts from the files there are, and leaves old code out of the messages", async () => {
  const files = [{ path: "index.html", text: "<p>Old" }];
  const old = "Here.\n\n```html\n<!doctype html><title>A</title>\n```";
  const messages = [{ role: "user", content: "Make it" }, { role: "assistant", content: old }, { role: "user", content: "Again" }];
  const w = world([turn(E("Old", "New")), DONE], { args: { messages, base: { files, version: 3, rough: true } } });
  assert.equal((await w.reply).build.files[0].text, "<p>New");
  assert.deepEqual(same(w.posts[1].build), { ...same(w.posts[1].build), files, version: 3, rough: true });
  assert.equal(w.posts[0].messages[1].content, "Here.");

  // One too big for the tools goes in its message, as it always did.
  const big = world([DONE], { args: { messages, base: { files: [{ path: "index.html", text: "x".repeat(120_001) }], version: 1 } } });
  await big.reply;
  assert.deepEqual([big.posts[0].build.files, big.posts[0].messages[1].content], [[], old]);
});

test("no test after a change that wasn't saved, and every call gets an answer", async () => {
  const w = world([turn(W()), turn(E("zz", ""), R(), use("bash", { x: 1 })), DONE]);
  const r = await w.reply;
  assert.equal(w.runs, 0);
  const answers = w.posts[2].build.steps[1].results;
  assert.deepEqual(answers.map((a) => a.error), [true, true, true]);
  assert.match(answers[1].text, /^Not run/);
  assert.deepEqual(kinds(r), ["wrote", "missed"]);

  const other = world([turn(W(), use("bash", { x: 1 }), R()), DONE]); // a tool there isn't changes nothing
  await other.reply;
  assert.equal(other.runs, 1);
});

test("a dropped line is asked again, twice at most, and nothing is written double", async (t) => {
  const real = setTimeout;
  t.mock.method(globalThis, "setTimeout", (f) => real(f, 0));
  const half = turn({ type: "text", text: "Now" }, W()).slice(0, -1);
  let w = world([half, half, turn({ type: "text", text: "Now" }, W()), DONE]);
  assert.deepEqual(kinds(await w.reply), ["said", "wrote"]);
  assert.equal(w.posts.length, 4);

  w = world([half]);
  assert.equal((await w.reply).error, "This reply was cut off before it finished.");
  assert.equal(w.posts.length, 3);

  w = world([[{ t: "Hel" }]]); // an ordinary answer isn't asked for again
  assert.equal((await w.reply).note, "This reply was cut off before it finished.");
  assert.equal(w.posts.length, 1);
});

test("when it breaks off after making something, the reason goes under it, not in its place", async () => {
  const r = await world([turn(W()), [{ error: "Claude is busy." }]]).reply;
  assert.deepEqual([r.note, r.error, r.build], ["Claude is busy.", undefined, { files: PAGE, rough: true }]);
});

test("a turn that was too long is asked for once more, then given up", async () => {
  const long = [{ tool: "write_file" }, { long: true }];
  const w = world([long]);
  assert.match((await w.reply).error, /too much to write in one go/);
  assert.deepEqual(w.posts.map((p) => p.build.again), [false, true]);
});

test("a turn the server starts over is forgotten", async () => {
  const w = world([[{ t: "First try" }, { tool: "write_file" }, { redo: true }, ...turn({ type: "text", text: "Second" }, W())], DONE]);
  const r = await w.reply;
  assert.deepEqual(r.did.map((d) => d.text ?? d.k), ["Second", "wrote"]);
});

test("it always ends", async () => {
  const until = (go) => [(post) => (post.build.wrap ? DONE : go())];
  const posts = async (answers, more) => {
    const w = world(answers, more);
    const r = await w.reply;
    assert.equal(r.text, "It works.");
    assert.equal(w.posts.at(-1).build.wrap, true);
    return [w.posts.length, r.build?.rough];
  };
  const change = () => turn(W(`x${++made}`));
  assert.deepEqual(await posts(until(change)), [16, true], "16 turns");
  assert.deepEqual(await posts(until(change), { usd: 0.3 }), [4, true], "75 cents");
  let left = 2;
  assert.deepEqual(await posts(until(change), { args: { left: () => --left } }), [2, true], "today's limit");
  const bad = async () => ({ text: "x", ok: false, tried: [], problem: "It hit an error", detail: `app.js line ${++made}: no` });
  assert.deepEqual(await posts(until(() => turn(W(`y${++made}`), R())), { run: bad }), [5, true], "the same problem four times");
  const lost = until(() => turn(E("nowhere", "")));
  assert.deepEqual(await posts(lost, { args: { base: { files: PAGE, version: 1 } } }), [6, undefined], "five edits that didn't fit");
  assert.deepEqual(await posts(until(() => turn(W("x".repeat(110_000)))), {}), [12, true], "more than can be sent");
});

test("a build cut short by today's limit says so, and one that was tested and works doesn't", async () => {
  const cut = async (run) => {
    let left = 2;
    const calls = [() => turn(W(`x${++made}`), R()), (post) => (post.build.wrap ? DONE : turn(W(`x${++made}`)))];
    return world(calls, { args: { left: () => --left }, ...(run ? { run } : {}) }).reply;
  };
  const bad = async () => ({ text: "x", ok: false, tried: [], problem: "It hit an error", detail: "app.js line 1: no" });
  assert.match((await cut(bad)).note, /stopped at today’s limit/);
  const good = await cut();
  assert.deepEqual([good.note, good.build.rough], [undefined, undefined]);
  const other = await world([(post) => (post.build.wrap ? DONE : turn(W(`x${++made}`)))], { usd: 0.3 }).reply;
  assert.equal(other.note, undefined, "the limit for one message is another matter");
});

test("the log keeps a real error, and not the shorthand for a step that couldn't be done", async () => {
  const detail = async (text) => {
    const run = async () => ({ text: "x", ok: false, tried: [], problem: "No", detail: text });
    return (await world([turn(W(), R()), DONE], { run }).reply).did.find((d) => d.k === "ran").detail;
  };
  assert.equal(await detail("app.js line 3: TypeError: x is null"), "app.js line 3: TypeError: x is null");
  assert.equal(await detail("see Milk: no, it isn't on screen"), undefined);
});

test("out of turns just after a test that went well isn't unfinished", async () => {
  const w = world([(post) => (post.build.wrap ? DONE : turn(W(`x${++made}`), R()))]);
  assert.equal((await w.reply).build.rough, undefined);
});

test("Stop keeps what was finished", async () => {
  const c = new AbortController();
  const hang = (_, s) => new Response(new ReadableStream({ start: (x) => (x.enqueue(new TextEncoder().encode('{"t":"Next"}\n')), s.addEventListener("abort", () => x.error(new Error("aborted")))) }));
  const w = world([turn(W()), hang], { signal: c.signal });
  while (w.kept.at(-1)?.text !== "Next") await new Promise((f) => setTimeout(f, 5));
  c.abort();
  const r = await w.reply;
  assert.deepEqual([r.note, r.text, r.build.rough, r.build.files.length], ["Stopped.", "Next", true, 1]);

  const d = new AbortController(); // and in the middle of a test
  const mid = world([turn(W(), R())], { signal: d.signal, run: async () => (d.abort(), null) });
  assert.deepEqual([(await mid.reply).note, mid.posts.length], ["Stopped.", 1]);

  const e = new AbortController(); // and while it waits to ask again after a dropped line
  const cut = world([turn({ type: "text", text: "Now" }, W()).slice(0, -1)], { signal: e.signal });
  setTimeout(() => e.abort(), 50);
  const last = await cut.reply;
  assert.deepEqual([last.note, kinds(last), cut.posts.length], ["Stopped.", ["said"], 1]);
});

test("files that were left as they were aren't something it built", async () => {
  const read = turn(use("read_file", { path: "index.html" }));
  const from = (rough) => ({ args: { base: { files: PAGE, version: 1, rough } } });
  let w = world([read, turn(E("nowhere", "")), DONE], from());
  let r = await w.reply;
  assert.deepEqual([kinds(r), r.build, w.kept.some((p) => p.build)], [["read", "missed"], undefined, false]);

  r = await world([read, [{ error: "Claude is busy." }]], from()).reply;
  assert.deepEqual([r.error, r.note, r.build], ["Claude is busy.", undefined, undefined]);

  // Work that was cut off and then tested is finished, though nothing had to change.
  r = await world([turn(R()), DONE], from(true)).reply;
  assert.deepEqual(r.build, { files: PAGE });
  r = await world([read, DONE], from(true)).reply;
  assert.equal(r.build, undefined);
});

test("what to remember is kept, wherever it was said", async () => {
  const note = "Noted.\n<remember>Likes big buttons.</remember>";
  let r = await world([turn({ type: "text", text: note }, W()), DONE]).reply;
  assert.deepEqual([r.remember, r.did[0].text, r.text], ["Likes big buttons.", "Noted.", "It works."]);
  r = await world([[{ t: note }, { tool: "write_file" }, { redo: true }, ...turn(W())], DONE]).reply;
  assert.equal(r.remember, undefined);
});

test("what is made is kept after every step, so a closed tab loses little", async () => {
  const w = world([turn(W("<p>One"), W("<p>Two"), R()), DONE]);
  await w.reply;
  const texts = w.kept.map((p) => p.build?.files[0].text).filter((x, i, all) => x !== all[i - 1]);
  assert.deepEqual(texts, ["<p>One", "<p>Two"]);
});

test("lost thinking is taken out of every earlier turn, and stays in the new one", async () => {
  const second = turn(R());
  second.at(-1).turn.lost = true;
  const w = world([turn(W()), second, DONE]);
  await w.reply;
  assert.deepEqual(w.posts[2].build.steps.map((s) => s.content.some((b) => b.type === "thinking")), [false, true]);
});

test("says what is happening as it happens", async () => {
  const steps = async (files, call, where, onStep) => (onStep(1, "Tapping “Add”"), OK);
  const w = world([turn(W("<p>Hi"), use("run_app", { actions: [{ do: "tap", target: "Add" }] })), DONE], { run: steps });
  await w.reply;
  assert.deepEqual(w.now.map((n) => n.k).filter((k, i, all) => k !== all[i - 1]), ["thinking", "writing", "thinking", "running", "thinking", "answering"]);
  assert.deepEqual(w.now.filter((n) => n.k === "running"), [
    { k: "running", n: 0, of: 1, say: "Starting the app" },
    { k: "running", n: 1, of: 1, say: "Tapping “Add”" },
  ]);
});

test("attachments leave room for the app and the steps so far", async () => {
  const files = [{ id: "a", name: "a.png", type: "image/png", kind: "image", size: 2_500_000 }];
  const left = async (building) => (await attach([{ role: "user", content: "Look", files }], async () => "data", building)).left;
  assert.deepEqual([await left(false), await left(true)], [[], ["a.png"]]);
});

/* ---------- an ordinary reply ---------- */

test("a search and the thinking before it are written down", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const enc = new TextEncoder();
  const pages = [{ url: "https://a.example", title: "A" }];
  const lines = [[{ st: "Thinking" }, 0], [{ th: "Hm" }, 1500], [{ st: "Searching the web" }, 0], [{ q: "rain" }, 200], [{ did: { k: "search", q: "rain", found: 1, pages } }, 0], [{ st: "" }, 0], [{ t: "Wet." }, 0], [{ done: true, cost: 0.1, sources: [] }, 0]];
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        async pull(c) {
          const next = lines.shift();
          if (!next) return c.close();
          c.enqueue(enc.encode(`${JSON.stringify(next[0])}\n`));
          await new Promise((f) => setTimeout(f, 5)); // so it is read before the clock moves
          t.mock.timers.tick(next[1]);
        },
      }, { highWaterMark: 0 }),
    );
  const now = [];
  const r = await streamReply({ agentId: "quill", model: "sonnet", messages: [] }, () => {}, on, (n) => now.push(n));
  assert.deepEqual(r.did, [{ k: "thought", ms: 1500, at: 1500 }, { k: "search", q: "rain", found: 1, pages, at: 1700 }]);
  assert.equal(r.took, 1700);
  assert.deepEqual(now, [{ k: "thinking" }, { k: "searching" }, { k: "searching", q: "rain" }, { k: "reading", q: "rain" }, { k: "answering" }]);
});

test("what it says before it looks something up is a step, and what it says between searches stays in the answer", async () => {
  const say = async (...lines) => {
    globalThis.fetch = async () => new Response([...lines, { done: true, cost: 0.1 }].map((l) => `${JSON.stringify(l)}\n`).join(""));
    const r = await streamReply({ agentId: "voss", model: "sonnet", messages: [] }, () => {}, on);
    return [r.text, r.did.filter((d) => d.k === "said").map((d) => d.text)];
  };
  const go = { st: "Searching the web" };
  const back = { did: { k: "search", q: "rain", found: 0, pages: [] } };
  assert.deepEqual(await say({ t: "I'll check " }, { t: "that." }, go, { q: "rain" }, back, { st: "" }, { t: "Dry." }), ["Dry.", ["I'll check that."]]);
  assert.deepEqual(await say(go, back, { t: "Dry in May." }, go, { q: "June" }, back, { t: "Wet in June." }), ["Dry in May.\n\nWet in June.", []]);
  const long = "A long start. ".repeat(30).trim();
  assert.deepEqual(await say({ t: long }, go, back, { t: "More." }), [`${long}\n\nMore.`, []], "too much to be a line about what comes next");
});
