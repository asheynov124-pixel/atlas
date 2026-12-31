import "./helpers/load.mjs";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { fakeClaude, refuse, sse } from "./helpers/fake-claude.mjs";

const claude = await fakeClaude();
after(claude.close);
const { LIMITS, goodPath, readCall, toolName } = await import("../src/lib/build-tools.ts");
const { conversation, filesText, readBuild, toKeep } = await import("../src/lib/build-wire.ts");
const { buildTurn } = await import("../src/lib/build-turn.ts");
const { meter } = await import("../src/lib/meter.ts");
const { noMarks } = await import("../src/lib/work.ts");
const { plain, snippetOf } = await import("../src/lib/lists.ts");
const { gist } = await import("../src/lib/front.ts");
const { toApiMessages } = await import("../src/lib/store.ts");

// What Claude gives its tools

test("only plain relative paths are taken", () => {
  for (const p of ["index.html", "js/app.js", "a_b-c.py", "Budget.md"]) assert.ok(goodPath(p), p);
  for (const p of ["", "/etc/x", "../x", "a/../b", "a//b", "a/", ".env", "a b.js", "C:\\x", "a\nb", 'a"b', "x".repeat(81), 5]) assert.ok(!goodPath(p), String(p));
});

test("a near miss is understood", () => {
  assert.equal(toolName("Write_File"), "write_file");
  assert.equal(toolName("editFile"), "edit_file");
  assert.equal(toolName("bash"), null);
  assert.deepEqual(readCall("write_file", { file_path: "a.js", content: "x\r\ny" }), { name: "write_file", path: "a.js", content: "x\ny" });
  assert.deepEqual(readCall("edit_file", { path: "a.js", edits: [{ old_string: "a", new_string: "b" }] }).edits, [{ find: "a", replace: "b", all: false }]);
  assert.deepEqual(readCall("run_app", {}), { name: "run_app", actions: [], saved: false });
});

test("anything else is explained to Claude, and nothing is run", () => {
  const says = (name, input, why) => assert.match(readCall(name, input), why);
  says("shell", {}, /There is no tool called shell/);
  says("write_file", "x", /needs an object/);
  says("write_file", { path: "a.js" }, /content is missing/);
  says("write_file", { path: "../a.js", content: "" }, /isn't a path/);
  says("write_file", { path: "a.js", content: "", mode: "w" }, /no parameter called mode/);
  says("read_file", { path: "a.js", from: 0 }, /whole numbers/);
  says("edit_file", { path: "a.js", edits: [] }, /1 to 20 changes/);
  says("edit_file", { path: "a.js", edits: [{ find: "", replace: "b" }] }, /Edit 1 needs find/);
  const step = (a, why) => says("run_app", { actions: [{ do: "tap", target: "Add" }, a] }, why);
  step({ do: "drag", target: "x" }, /Step 2 needs do to be one of/);
  step({ do: "tap" }, /Step 2 \(tap\) needs a target/);
  step({ do: "type", target: "Task" }, /\(type\) needs text/);
  step({ do: "see", text: " " }, /\(see\) needs text/);
  step({ do: "tap", target: "x", near: 5 }, /to be words/);
  step({ do: "wait", ms: "long" }, /ms to be a number/);
  says("run_app", { actions: Array(26).fill({ do: "wait" }) }, /at most 25 steps/);
});

// What the browser sends back

const NOW = Date.parse("2026-12-27T20:00:00Z");
const thinking = { type: "thinking", thinking: "", signature: "sig==" };
const step = (id, name = "write_file", more = {}) => ({
  content: [thinking, { type: "text", text: "Writing it." }, { type: "tool_use", id, name, input: { path: "index.html", content: "<p>" } }],
  results: [{ id, text: "Created.", ...more }],
});
const good = { id: "11111111-2222", day: "2026-12-27", files: [{ path: "index.html", text: "<p>Hi" }], version: 3, steps: [step("toolu_1"), step("toolu_2")], spent: 0.02 };
const read = (more) => readBuild({ ...good, ...more }, NOW);

test("a good build is taken as it is, and no build is fine too", () => {
  assert.equal(readBuild(undefined), null);
  const b = read();
  assert.deepEqual(b.steps[0].content, good.steps[0].content);
  assert.deepEqual([b.wrap, b.again, b.rough], [false, false, false]);
  assert.equal(typeof read({ steps: [step("a", "bash", { error: true })] }), "object", "a tool that isn't ours is fine once it was answered with an error");
});

test("a build that isn't right is refused", () => {
  const { content, results } = step("a");
  const bad = {
    "an old day": { day: "2026-12-20" },
    "no day": { day: "today" },
    "an odd id": { id: "a b c d e f" },
    "less than nothing spent": { spent: -1 },
    "half a version": { version: 1.5 },
    "a path that climbs out": { files: [{ path: "../x", text: "" }] },
    "a file twice": { files: [good.files[0], good.files[0]] },
    "a file too big": { files: [{ path: "a.js", text: "x".repeat(LIMITS.file + 1) }] },
    "files too big together": { files: ["a", "b", "c"].map((path) => ({ path, text: "x".repeat(110_000) })) },
    "too many steps": { steps: Array.from({ length: 17 }, (_, i) => step("t" + i)) },
    "a tool id twice": { steps: [step("a"), step("a")] },
    "a step without tools": { steps: [{ content: [{ type: "text", text: "hi" }], results: [] }] },
    "a tool without its result": { steps: [{ content, results: [] }] },
    "a result for something else": { steps: [{ content, results: [{ id: "b", text: "x" }] }] },
    "a result too many": { steps: [{ content, results: [...results, { id: "b", text: "x" }] }] },
    "a result with a tool that isn't ours": { steps: [step("a", "bash")] },
    "thinking without its signature": { steps: [{ content: [{ type: "thinking", thinking: "x" }, ...content], results }] },
    "a block Claude can't write": { steps: [{ content: [{ type: "image", source: {} }, ...content], results }] },
    "a block named after something built in": { steps: [{ content: [{ type: "toString" }, ...content], results }] },
    "a cache mark": { steps: [{ content: [{ type: "text", text: "x", cache_control: { type: "ephemeral" } }, ...content], results }] },
  };
  for (const [what, more] of Object.entries(bad)) assert.equal(typeof read(more), "string", what);
});

test("the last turn is for words, whatever the browser says", () => {
  const steps = (n) => Array.from({ length: n }, (_, i) => step("t" + i));
  assert.equal(read({ steps: steps(14), spent: 0.74 }).wrap, false);
  assert.equal(read({ steps: steps(15) }).wrap, true);
  assert.equal(read({ spent: 0.75 }).wrap, true);
  assert.equal(read({ wrap: true }).wrap, true);
});

test("the conversation only grows from turn to turn, with room for four cache marks", () => {
  const history = [{ role: "user", content: "Make it" }, { role: "assistant", content: "Done." }, { role: "user", content: [{ type: "text", text: "Now blue" }] }];
  const before = JSON.stringify(history);
  const at = (n) => conversation(history, read({ steps: good.steps.slice(0, n) }));
  const unmarked = (m) => JSON.stringify(m, (k, v) => (k === "cache_control" ? undefined : v));
  for (const n of [0, 1]) assert.equal(unmarked(at(n)), unmarked(at(n + 1).slice(0, at(n).length)));
  assert.equal(JSON.stringify(history), before, "the chat itself isn't touched");

  const all = at(2);
  assert.deepEqual(all.map((m) => m.role), ["user", "assistant", "user", "assistant", "user", "assistant", "user"]);
  assert.match(all[2].content[0].text, /<app_files>/);
  assert.equal(all[2].content[1].text, "Now blue");
  assert.deepEqual(all[3].content, good.steps[0].content);
  assert.deepEqual(all.at(-1).content.map((b) => b.type), ["tool_result"], "nothing after the results");
  assert.equal(JSON.stringify(all).match(/cache_control/g).length, 2, "the system prompt and older attachments have the other two");

  const [result] = conversation(history, read({ steps: [step("a", "bash", { error: true })] })).at(-1).content;
  assert.deepEqual(result, { type: "tool_result", tool_use_id: "a", content: "Created.", is_error: true, cache_control: { type: "ephemeral" } });
});

test("Claude is given the app's files, or told they're too long to show", () => {
  const text = (files, version, rough = false) => filesText({ files, version, rough });
  assert.equal(text([], 0), "");
  assert.match(text(good.files, 1), /as they are now, version 1\.\n<file path="index\.html">\n<p>Hi\n<\/file>/);
  assert.match(text(good.files, 2), /Version 1 is kept too/);
  assert.match(text(good.files, 3, true), /Versions 1 to 2 are kept too.*cut off before it was finished/);
  const back = filesText(read({ version: 1, latest: 3 }));
  assert.match(back, /as they are now, version 1\..*went back to this version from version 3.*becomes version 4/);
  for (const latest of [3, 2, 0, 1.5, "4", 10_000]) assert.equal(read({ latest }).latest, undefined, "only a later version than these files");
  const long = text([{ path: "big.js", text: "x\n".repeat(55_000) }, { path: "small.js", text: "y".repeat(20_000) }], 1);
  assert.match(long, /<file path="big\.js" lines="55001">Too long to show/);
  assert.match(long, /<file path="small\.js">\ny/);
});

test("when a model declines partway, its tools aren't run and its thinking isn't sent back", () => {
  const run = (id) => ({ type: "tool_use", id, name: "run_app", input: {} });
  const content = [thinking, { type: "text", text: "a" }, run("x"), { type: "fallback", from: {}, to: {} }, thinking, run("y")];
  assert.deepEqual(toKeep(content).map((b) => b.id ?? b.type), ["text", "fallback", "thinking", "y"]);
  assert.deepEqual(toKeep(content.slice(4)), content.slice(4));
  assert.deepEqual(toKeep([thinking, { type: "text", text: "" }, run("x")]), [thinking, run("x")], "Claude won't take back text with nothing in it");
});

// One turn with Claude

const write = { path: "a.js", content: 'say("hi")' };
const answer = (stop, ...blocks) => (res) => {
  const s = sse(res);
  s.start(10);
  for (const [kind, ...args] of blocks) s[kind](...args);
  s.end(stop, { input_tokens: 10, output_tokens: 5 });
};
async function play(script, more = {}) {
  claude.script.push(...script);
  const from = claude.seen.length;
  const lines = [];
  const turn = buildTurn({
    client: new Anthropic({ apiKey: "none", maxRetries: 0 }),
    model: "x",
    system: [{ type: "text", text: "s", cache_control: { type: "ephemeral" } }],
    history: [{ role: "user", content: "Make it" }],
    build: read(more),
    effort: "medium",
    maxTokens: 32000,
    fallback: false,
    direct: false,
    signal: new AbortController().signal,
    see() {},
    send: (l) => lines.push(l),
  });
  await turn.finally(() => (claude.script.length = 0));
  return { lines, last: lines.at(-1), seen: claude.seen.slice(from), heads: claude.heads.slice(from) };
}

test("a turn streams what Claude writes, then hands its tools to the browser", async () => {
  const { lines, last, seen, heads } = await play([answer("tool_use", ["think"], ["text", "On it."], ["call", "t1", "write_file", write])]);
  assert.deepEqual(last.turn.content, [thinking, { type: "text", text: "On it.", citations: null }, { type: "tool_use", id: "t1", name: "write_file", input: write }]);
  assert.deepEqual(lines.filter((l) => l.t || l.tool), [{ t: "On it." }, { tool: "write_file" }]);
  const pieces = lines.filter((l) => l.in).map((l) => l.in);
  assert.ok(pieces.length > 1, "the code comes in pieces");
  assert.deepEqual(JSON.parse(pieces.join("")), write);
  assert.equal(typeof read({ steps: [{ content: JSON.parse(JSON.stringify(last.turn.content)), results: [{ id: "t1", text: "Saved." }] }] }), "object", "and it can be sent straight back");

  const [{ tools, tool_choice, providerOptions }] = seen;
  assert.deepEqual(tools.map((t) => [t.name, !!t.eager_input_streaming]), [["write_file", true], ["edit_file", true], ["read_file", false], ["run_app", false]]);
  assert.equal(tool_choice.type, "auto");
  assert.deepEqual(providerOptions, { gateway: { order: ["anthropic"] } });
  assert.equal(heads[0]["x-session-id"], good.id);
});

test("a tool that was cut off isn't run, however whole it looks", async () => {
  const { last } = await play([answer("max_tokens", ["call", "t1", "write_file", '{"path":"a.js","content":"say('])]);
  assert.deepEqual(last, { long: true });
});

test("words end the build, and the last turn asks for nothing else", async () => {
  const { last, seen } = await play([answer("end_turn", ["text", "Done."])], { wrap: true });
  assert.deepEqual(last, { done: true, note: undefined });
  assert.equal(seen[0].tool_choice.type, "none");
  assert.equal(seen[0].tools.length, 4, "the tools stay, or Claude's thinking wouldn't be valid");
});

test("a tool call that isn't JSON is asked for again, but not for ever", async () => {
  const broken = answer("tool_use", ["call", "t1", "write_file", '{"path" "a.js"}']);
  const { lines, last } = await play([broken, answer("tool_use", ["call", "t1", "write_file", write])]);
  assert.equal(lines.filter((l) => l.redo).length, 1);
  assert.ok(last.turn);
  await assert.rejects(play([broken, broken, broken]), /tool parameter JSON/);

  // The first of two edits, and then nothing: it mustn't pass for one edit.
  const cut = answer("tool_use", ["call", "t1", "edit_file", '{"path":"a.js","edits":[{"find":"a","replace":"b"},']);
  const again = await play([cut, answer("tool_use", ["call", "t1", "write_file", write])]);
  assert.deepEqual(again.last.turn.content.map((b) => b.input), [write]);
  assert.equal(again.lines.filter((l) => l.redo).length, 1);
});

test("a turn whose line to Claude drops is asked for again", async () => {
  const drop = (res) => {
    const s = sse(res);
    s.start(10);
    s.open({ type: "tool_use", id: "t1", name: "write_file", input: {} });
    s.add({ type: "input_json_delta", partial_json: '{"path":"a.js","content":"say(' });
    setTimeout(() => res.destroy(), 20);
  };
  const { lines, last } = await play([drop, answer("tool_use", ["call", "t1", "write_file", write])]);
  assert.deepEqual(lines.filter((l) => l.tool || l.redo), [{ tool: "write_file" }, { redo: true }, { tool: "write_file" }]);
  assert.deepEqual(last.turn.content[0].input, write);
  await assert.rejects(play([drop, drop, drop]), Anthropic.APIConnectionError);
});

test("when Claude won't take its thinking back, all of it is taken out, once", async () => {
  const no = refuse(400, "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.");
  const { last, seen } = await play([no, answer("tool_use", ["call", "t1", "write_file", write])]);
  assert.equal(last.turn.lost, true);
  assert.equal(seen.length, 2);
  assert.doesNotMatch(JSON.stringify(seen[1].messages), /"thinking"/);
  await assert.rejects(play([no, no]), Anthropic.APIError);
});

test("any other trouble is passed on", async () => {
  await assert.rejects(play([refuse(400, "prompt is too long")]), Anthropic.APIError);
  await assert.rejects(play([refuse(529, "overloaded")]), Anthropic.APIError);
});

// This one stays last: once refused, the field is left off for as long as the server runs.
test("a way to Claude that can't stream files as they're written still works", async () => {
  const { last, seen } = await play([refuse(400, "tools.0.custom.eager_input_streaming: Extra inputs are not permitted"), answer("tool_use", ["call", "t1", "write_file", write])]);
  assert.ok(last.turn);
  assert.deepEqual(seen.map((b) => !!b.tools[0].eager_input_streaming), [true, false]);
});

// Money

const near = (got, want) => assert.ok(Math.abs(got - want) < 1e-9, `${got} should be ${want}`);

test("a build that's stopped partway is charged for the code it had written", () => {
  const bill = meter("sonnet", 0.5);
  bill.see({ type: "message_start", message: { usage: { input_tokens: 1000, output_tokens: 0 } } });
  bill.see({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json: "x".repeat(3000) } });
  near(bill.total(), 0.5 + (1000 * 2 + 1000 * 10) / 1e6);
});

test("reading from the cache costs what each model charges for it", () => {
  const cost = (model) => {
    const bill = meter(model);
    bill.see({ type: "message_start", message: { usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 } } });
    return bill.total();
  };
  near(cost("opus"), 0.2);
  near(cost("sonnet"), 0.1);
  near(cost("haiku"), 0.01);
});

test("what searches add is counted as they come back, and gives way to the real count", () => {
  const pages = (n) => ({ type: "content_block_start", content_block: { type: "web_search_tool_result", content: Array.from({ length: n }, () => ({ type: "web_search_result" })) } });
  const start = (type) => ({ type: "content_block_start", content_block: { type } });
  const run = (usage) => {
    const bill = meter("sonnet");
    bill.see({ type: "message_start", message: { usage: { input_tokens: 2000, output_tokens: 0, ...usage } } });
    for (const e of [start("server_tool_use"), pages(10), start("server_tool_use"), pages(10), start("text")]) bill.see(e);
    return bill;
  };
  const fees = 2 * 0.01;
  // 10 pages are 16,500 tokens. It read the 2,000 three times, the first ten pages twice and the second ten once.
  near(run({}).total(), fees + ((2000 * 3 + 16_500 * 3) * 2) / 1e6);
  const cheap = run({ input_tokens: 0, cache_creation_input_tokens: 2000 });
  near(cheap.total(), fees + ((2000 * 1.25 + 33_000 * 1.25 + (2000 + 2000 + 16_500) * 0.05) * 2) / 1e6);
  cheap.see({ type: "message_delta", usage: { input_tokens: 50_000, cache_creation_input_tokens: 0, output_tokens: 100, server_tool_use: { web_search_requests: 2 } } });
  near(cheap.total(), fees + (50_000 * 2 + 100 * 10) / 1e6);
});

test("a search that failed adds nothing to read", () => {
  const bill = meter("sonnet");
  bill.see({ type: "message_start", message: { usage: { input_tokens: 1000, output_tokens: 0 } } });
  bill.see({ type: "content_block_start", content_block: { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "unavailable" } } });
  bill.see({ type: "content_block_start", content_block: { type: "text" } });
  near(bill.total(), (1000 * 2) / 1e6);
});

// Source numbers

test("source numbers are left out wherever they'd read as a stray number", () => {
  const text = "Close [1](https://a.com/x) [12](https://b.com/%28y%29), but not there. See [the report](https://c.com).";
  assert.equal(noMarks(text), "Close, but not there. See [the report](https://c.com).");
  assert.equal(noMarks("Run list[0](x) in [2024](https://a.com)."), "Run list[0](x) in [2024](https://a.com).");
  assert.equal(plain(text), "Close, but not there. See the report.");
  assert.equal(gist(text), "Close, but not there. See the report.");
  const said = (content) => ({ messages: [{ id: "a", role: "assistant", content }] });
  assert.equal(snippetOf(said(text)), "Close, but not there. See the report.");
  assert.equal(snippetOf(said("*".repeat(585) + text)), "Close, but not", "not even half of one, where a long answer is cut");
});

test("Claude gets its old answers back without the numbers, and your words as you wrote them", () => {
  const mark = "Yes [1](https://a.com).";
  const got = toApiMessages(
    [
      { id: "a", role: "user", content: mark },
      { id: "b", role: "assistant", content: mark },
      { id: "c", role: "user", content: "And?" },
      { id: "d", role: "assistant", content: "", council: [{ agentId: "milo", content: mark, done: true }], verdict: { content: mark, done: true } },
    ],
    { milo: "Second opinion" },
  );
  assert.deepEqual(got.map((m) => m.content), [mark, "Yes.", "And?", "**Second opinion:** Yes.\n\n**Verdict:** Yes."]);
});
