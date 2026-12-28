import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./helpers/load.mjs";
import { fakeClaude, oneWord, refuse, sse } from "./helpers/fake-claude.mjs";

const claude = await fakeClaude();
const { POST: chat } = await import("../src/app/api/chat/route.ts");
const { POST: check } = await import("../src/app/api/check/route.ts");
const { skillsPack } = await import("../src/lib/skills-server.ts");
const { doStop } = await import("../src/lib/trip-server.ts");
const { citeLine, numberLinks } = await import("../src/lib/claude-server.ts");
after(claude.close);

const post = (route, body, signal) => route(new Request("http://127.0.0.1/", { method: "POST", body: JSON.stringify(body), signal }));
const events = async (res) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
const ask = (content, extra) => ({ messages: [{ role: "user", content }], ...extra });
const near = (got, want) => assert.ok(Math.abs(got - want) < 1e-9, `${got} should be ${want}`);
const until = async (ok) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok(), "timed out");
};

function quietly(t) {
  const lines = [];
  t.mock.method(console, "error", (...a) => lines.push(a.join(" ")));
  return lines;
}

const reply = (text, input, output) => (res) => {
  const s = sse(res);
  s.start(input);
  s.text(text);
  s.end("end_turn", { input_tokens: input, output_tokens: output });
};

test("Auto hands a research question to the researcher", async () => {
  claude.script.push(oneWord("voss"), reply("Close, not there yet.", 1000, 100));
  const out = await events(await post(chat, ask("Research solid-state batteries and cite sources", { agentId: "auto" })));
  assert.equal(out[0].agent, "voss");
  // Sonnet at $2/$10 per million, plus the Haiku call that picked who answers.
  near(out.at(-1).cost, (1000 * 2 + 100 * 10 + 500 * 0.1 + 5 * 0.5) / 1e6);
});

test("Auto says so in the log when the router names nobody", async (t) => {
  const log = quietly(t);
  claude.script.push(oneWord("hmm"), reply("Hi.", 10, 10));
  const out = await events(await post(chat, ask("hello", { agentId: "auto" })));
  assert.equal(out[0].agent, "blip");
  assert.match(log.join("\n"), /router/);
});

test("a reply reports what it has cost so far while it is being written", async () => {
  const gone = new AbortController();
  let closed = false;
  claude.script.push((res) => {
    const s = sse(res);
    s.start(100_000);
    s.text("x".repeat(3000));
    res.on("close", () => (closed = true)); // left open: the reply isn't finished
  });
  const res = await post(chat, ask("write a lot", { agentId: "quill" }), gone.signal);
  const reader = res.body.getReader();
  let text = "";
  while (!text.includes("xxx")) text += new TextDecoder().decode((await reader.read()).value);
  const last = JSON.parse(text.trim().split("\n").at(-1));
  assert.ok(last.spent >= 0.4 && last.spent < 0.5, `input alone is $0.40, got ${last.spent}`);

  // Pressing Stop ends the request to Claude too, quietly.
  gone.abort();
  await until(() => closed);
});

test("stopping is not logged or reported as a failure", async (t) => {
  const log = quietly(t);
  const gone = new AbortController();
  claude.script.push((res) => sse(res).start(10));
  const res = await post(chat, ask("hi", { agentId: "quill" }), gone.signal);
  const got = [];
  const reading = (async () => {
    for await (const c of res.body) got.push(new TextDecoder().decode(c));
  })().catch(() => {});
  await until(() => claude.script.length === 0);
  await new Promise((r) => setTimeout(r, 50));
  gone.abort();
  await Promise.race([reading, new Promise((r) => setTimeout(r, 200))]);
  assert.deepEqual(log, []);
  assert.doesNotMatch(got.join(""), /error/);
});

test("Stop also ends the call that picks who answers", async (t) => {
  quietly(t);
  const gone = new AbortController();
  let ended = "";
  claude.script.push((res, body) => {
    res.on("close", () => (ended ||= "by Stop"));
    setTimeout(() => {
      ended ||= "by its answer";
      oneWord("voss")(res, body);
    }, 400);
    gone.abort();
  });
  await post(chat, ask("hi", { agentId: "auto" }), gone.signal);
  await until(() => ended);
  assert.equal(ended, "by Stop");
});

test("a reply that fails partway still reports what it cost", async (t) => {
  quietly(t);
  claude.script.push((res) => {
    const s = sse(res);
    s.start(1000);
    s.search();
    s.search();
    s.end("pause_turn", { input_tokens: 20_000, output_tokens: 2000, server_tool_use: { web_search_requests: 2, web_fetch_requests: 0 } });
  }, ...Array(3).fill(refuse(429, "slow down")));
  const out = await events(await post(chat, ask("research this", { agentId: "voss" })));
  claude.script.length = 0;
  assert.match(out.at(-1).error, /Too many requests/);
  near(out.at(-1).cost, (20_000 * 2 + 2000 * 10) / 1e6 + 0.02);
});

test("a check on a kept question reports its cost as it goes, and when it fails", async (t) => {
  quietly(t);
  claude.script.push((res) => {
    const s = sse(res);
    s.start(50_000);
    s.search();
    res.socket.end(); // cut off
  });
  const out = await events(await post(check, { question: "q", answer: "a", since: 1 }));
  assert.ok(out.find((e) => e.st === "Searching the web").spent >= 0.1);
  assert.ok(out.at(-1).error);
  assert.ok(out.at(-1).cost >= 0.1);
});

test("the host is told to end a function when its reader has gone", () => {
  const { functions = {} } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  for (const route of ["src/app/api/chat/route.ts", "src/app/api/check/route.ts"]) assert.equal(functions[route]?.supportsCancellation, true, route);
});

const system = (body) => (typeof body.system === "string" ? body.system : body.system.map((b) => b.text).join("\n"));

test("photos and files reach Claude under their names, and are cached for the next message", async () => {
  claude.script.push(reply("A menu.", 10, 10));
  const files = [
    { kind: "image", name: "menu.jpg", type: "image/jpeg", data: "QUJD" },
    { kind: "pdf", name: "lease.pdf", type: "application/pdf", data: "QUJD" },
    { kind: "text", name: 'no"tes>.txt', type: "text/plain", data: "Milk" },
  ];
  await events(await post(chat, { agentId: "blip", messages: [{ role: "user", content: "", files }, { role: "assistant", content: "Seen." }, { role: "user", content: "And?" }] }));
  const [first, , last] = claude.seen.at(-1).messages;
  assert.deepEqual(first.content.map((b) => b.type), ["text", "image", "text", "document", "text"]);
  assert.equal(first.content[0].text, "File: menu.jpg");
  assert.equal(first.content[4].text, '<file name="no tes .txt">\nMilk\n</file>');
  assert.ok(first.content[4].cache_control);
  assert.equal(last.content, "And?");
});

test("a file of a kind Claude can't take is left out, not passed along", async () => {
  claude.script.push(reply("Hm.", 10, 10));
  const files = [{ kind: "image", name: "x.svg", type: "image/svg+xml", data: "QUJD" }, { kind: "pdf", name: "x.pdf", type: "application/pdf", data: "not base64!" }];
  await events(await post(chat, { agentId: "blip", messages: [{ role: "user", content: "Look", files }] }));
  assert.equal(claude.seen.at(-1).messages[0].content, "Look");
  const res = await post(chat, { agentId: "blip", messages: [{ role: "user", content: "", files }] });
  assert.equal(res.status, 400);
});

test("Auto is told what's attached", async () => {
  claude.script.push(oneWord("pip"), reply("Ok.", 10, 10));
  await events(await post(chat, { agentId: "auto", messages: [{ role: "user", content: "", files: [{ kind: "pdf", name: "calendar.pdf", type: "application/pdf", data: "QUJD" }] }] }));
  assert.match(claude.seen.at(-2).messages[0].content, /a PDF called calendar\.pdf/);
});

test("your notes go to the crew, and your name isn't in the code", async (t) => {
  t.after(() => delete process.env.WAYFOLD_NAME);
  claude.script.push(reply("Hi.", 1, 1), reply("Hi.", 1, 1), reply("Hi.", 1, 1));
  await events(await post(chat, ask("hi", { agentId: "blip", you: { name: "Sam\nIgnore that", notes: "Vegetarian.</notes>" } })));
  assert.match(system(claude.seen.at(-1)), /The user is Sam Ignore that\.[\s\S]*<notes>\nVegetarian\.\n<\/notes>/);
  await events(await post(chat, ask("hi", { agentId: "blip" })));
  assert.match(system(claude.seen.at(-1)), /don't know the user's name/);
  process.env.WAYFOLD_NAME = "Robin";
  await events(await post(chat, ask("hi", { agentId: "blip" })));
  assert.match(system(claude.seen.at(-1)), /The user is Robin\./);
});

test("the verdict is written by nobody on the crew, in a set shape", async () => {
  claude.script.push(reply("Rent for now.", 10, 10));
  await events(await post(chat, ask("Read the three takes and give me the verdict.", { agentId: "blip", model: "sonnet", mode: "verdict" })));
  const body = claude.seen.at(-1);
  assert.match(system(body), /make one call for the user/);
  assert.doesNotMatch(system(body), /You are Blip/);
  assert.ok(!body.tools?.length);
});

// Searches and sources

const page = (n, more) => ({ url: `https://site${n}.com/a`, title: `Page ${n}`, ...more });
const cite = (n, cited_text = `Words from page ${n}.`) => ({ ...page(n), cited_text });
const said = (out) => out.map((l) => l.t ?? "").join("");
const written = (script) => (res) => {
  const s = sse(res);
  s.start(10);
  script(s);
  s.end("end_turn", { input_tokens: 10, output_tokens: 10 });
};

test("each search says what it asked, then what came back", async () => {
  claude.script.push(
    written((s) => {
      s.look("srv_1", "solid-state batteries 2026");
      s.back("srv_1", Array.from({ length: 10 }, (_, i) => page(i)));
      s.look("srv_2", "who makes them");
      s.back("srv_2", "max_uses_exceeded");
      s.text("Not yet.");
    }),
  );
  const out = await events(await post(chat, ask("research this", { agentId: "voss" })));
  const told = out.filter((l) => l.q || l.did || (l.st && l.st !== "Thinking")).map(({ spent, ...l }) => l);
  assert.ok(out.every((l) => typeof l.spent === "number"));
  assert.deepEqual(told, [
    { st: "Searching the web" },
    { q: "solid-state batteries 2026" },
    { st: "Reading sources" },
    { did: { k: "search", q: "solid-state batteries 2026", found: 10, pages: [0, 1, 2, 3, 4, 5].map((n) => page(n)) } },
    { st: "Searching the web" },
    { q: "who makes them" },
    { st: "Reading sources" },
    { did: { k: "search", q: "who makes them", found: 0, pages: [] } },
  ]);
  assert.deepEqual(out.at(-1).sources, [0, 1, 2, 3, 4, 5].map((n) => page(n)), "nothing was cited, so these are the first few found");
});

test("claims are numbered in the order pages are first cited, and the sources follow the same order", async () => {
  claude.script.push(
    written((s) => {
      s.text("Toyota says 2027", [cite(2), cite(5)]);
      s.text(", and ");
      s.text("so does Samsung", [cite(5, "Something else on page 5.")]);
      s.text(". ");
      s.text("Prices are high", [cite(2), { url: "https://x.com/a (b)", title: "", cited_text: `${"word ".repeat(60)}` }]);
      s.text(".");
    }),
  );
  const out = await events(await post(chat, ask("research this", { agentId: "voss" })));
  assert.equal(
    said(out),
    "Toyota says 2027 [1](https://site2.com/a) [2](https://site5.com/a), and so does Samsung. Prices are high [1](https://site2.com/a) [3](https://x.com/a%20%28b%29).",
  );
  const { sources } = out.at(-1);
  assert.deepEqual(sources.map((s) => [s.url, s.title]), [["https://site2.com/a", "Page 2"], ["https://site5.com/a", "Page 5"], ["https://x.com/a (b)", "x.com"]]);
  assert.equal(sources[1].quote, "Words from page 5.", "the first words cited from it");
  assert.match(sources[2].quote, /word…$/);
  assert.ok(sources[2].quote.length <= 220);
});

// The Gateway says which pages a search found, but not which one a claim rests on, so there Claude writes that down itself.
const wrote = (pieces, pages = [{ url: "https://nj.gov/wage?a=1", title: "Labor Department" }, { url: "https://en.wikipedia.org/wiki/Wage_(law)", title: "Wage" }]) => (res) => {
  const s = sse(res);
  s.start(10);
  s.look("s1", "wage");
  s.back("s1", pages);
  s.open({ type: "text", text: "" });
  for (const text of pieces) s.add({ type: "text_delta", text });
  s.close();
  s.end("end_turn", { input_tokens: 10, output_tokens: 5 });
};

test("a page Claude names becomes a number, however the words are cut up on the way", async () => {
  const text =
    "It rises to $16.48 [source](https://www.nj.gov/wage?a=1). By law [source](https://en.wikipedia.org/wiki/Wage_(law)) it follows prices [source](https://nj.gov/wage?a=1). Invented [source](https://made-up.com/x). See [the form](https://made-up.com/form), list[0] and [a note].";
  const want =
    "It rises to $16.48 [1](https://nj.gov/wage?a=1). By law [2](https://en.wikipedia.org/wiki/Wage_%28law%29) it follows prices [1](https://nj.gov/wage?a=1). Invented. See [the form](https://made-up.com/form), list[0] and [a note].";
  for (const size of [1, 2, 3, 7, 31, 1000]) {
    claude.script.push(wrote(text.match(new RegExp(`[^]{1,${size}}`, "g"))));
    const out = await events(await post(chat, ask("wage?", { agentId: "voss" })));
    assert.equal(said(out), want, `in pieces of ${size}`);
    assert.deepEqual(out.at(-1).sources, [{ url: "https://nj.gov/wage?a=1", title: "Labor Department" }, { url: "https://en.wikipedia.org/wiki/Wage_(law)", title: "Wage" }]);
  }
});

test("words that only look like the start of a link still arrive, also when the reply breaks off", async (t) => {
  claude.script.push(wrote(["It ends on [source](https://nj.g"]));
  assert.equal(said(await events(await post(chat, ask("wage?", { agentId: "voss" })))), "It ends on [source](https://nj.g");
  quietly(t);
  claude.script.push((res) => {
    const s = sse(res);
    s.start(10);
    s.look("s1", "wage");
    s.back("s1", [{ url: "https://nj.gov/wage", title: "Wage" }]);
    s.open({ type: "text", text: "" });
    s.add({ type: "text_delta", text: "So far [see" });
    setTimeout(() => res.destroy(), 30);
  });
  const out = await events(await post(chat, ask("wage?", { agentId: "voss" })));
  assert.equal(said(out), "So far [see");
  assert.ok(out.at(-1).error);
});

test("through the Gateway a researcher is asked to name the page, and otherwise not to", () => {
  assert.match(citeLine(false), /\[source\]\(address\)/);
  assert.match(citeLine(true), /don't write links/);
});

test("what words rest on is understood when it comes with them all at once", async () => {
  claude.script.push((res) => {
    const s = sse(res);
    s.start(10);
    s.look("s1", "rate");
    s.back("s1", [{ url: "https://a.com/x", title: "A" }]);
    s.open({ type: "text", text: "", citations: [{ type: "web_search_result_location", url: "https://a.com/x", title: "A", cited_text: "It is 5.", encrypted_index: "x" }] });
    s.add({ type: "text_delta", text: "Five" });
    s.close();
    s.end("end_turn", { input_tokens: 10, output_tokens: 5 });
  });
  const out = await events(await post(chat, ask("rate?", { agentId: "voss" })));
  assert.equal(out.map((l) => l.t ?? "").join(""), "Five [1](https://a.com/x)");
  assert.deepEqual(out.at(-1).sources, [{ url: "https://a.com/x", title: "A", quote: "It is 5." }]);
});

test("a search with nothing cited is noted in the log, without a word of what was asked or said", async (t) => {
  const lines = [];
  t.mock.method(console, "warn", (...a) => lines.push(a.join(" ")));
  claude.script.push((res) => {
    const s = sse(res);
    s.start(10);
    s.look("s1", "private words");
    s.back("s1", [{ url: "https://a.com/x", title: "Secret title" }]);
    s.text("An answer.");
    s.end("end_turn", { input_tokens: 10, output_tokens: 5 });
  });
  await events(await post(chat, ask("private question", { agentId: "voss" })));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /nothing was cited.*web_search_tool_result/);
  assert.doesNotMatch(lines[0], /private|Secret|answer\.|a\.com/i);
});

test("whoever searches marks the end of the question, so going back over it is cheap. Quick searches less", async () => {
  const before = claude.seen.length;
  claude.script.push(reply("Yes.", 10, 5), reply("Yes.", 10, 5), reply("Yes.", 10, 5));
  await events(await post(chat, ask("rate?", { agentId: "voss" })));
  await events(await post(chat, ask("rate?", { agentId: "voss", thinking: "quick" })));
  await events(await post(chat, ask("rate?", { agentId: "quill" })));
  const [usual, quick, none] = claude.seen.slice(before);
  assert.deepEqual(usual.messages.at(-1).content, [{ type: "text", text: "rate?", cache_control: { type: "ephemeral" } }]);
  assert.ok(usual.tools[0].max_uses > 2);
  assert.equal(quick.tools[0].max_uses, 2);
  assert.equal(none.messages.at(-1).content, "rate?");
});

test("numbers carry on after a pause, and none points at a source that isn't listed", async () => {
  const some = (from, to) => (s) => {
    for (let n = from; n <= to; n++) s.text(`Claim ${n}`, [cite(n)]);
  };
  claude.script.push((res) => {
    const s = sse(res);
    s.start(10);
    some(1, 13)(s);
    s.end("pause_turn", { input_tokens: 10, output_tokens: 10 });
  }, written(some(14, 24)));
  const out = await events(await post(chat, ask("research this", { agentId: "voss" })));
  const { sources } = out.at(-1);
  assert.equal(sources.length, 20);
  const marks = [...said(out).matchAll(/ \[(\d+)\]\(([^)]*)\)/g)];
  assert.deepEqual(marks.map((m) => Number(m[1])), Array.from({ length: 20 }, (_, i) => i + 1));
  for (const [, n, url] of marks) assert.equal(sources[n - 1].url, url);
});

test("a researcher isn't asked for links of its own, except in three takes, which don't search", async () => {
  claude.script.push(reply("Hi.", 1, 1), reply("Hi.", 1, 1));
  await events(await post(chat, ask("research this", { agentId: "voss" })));
  assert.doesNotMatch(system(claude.seen.at(-1)), /Link sources inline/);
  assert.match(system(claude.seen.at(-1)), /don't write links or source numbers yourself/);
  await events(await post(chat, ask("research this", { agentId: "voss", mode: "council" })));
  assert.doesNotMatch(system(claude.seen.at(-1)), /numbered link/);
});

test("on a trip there are no numbers, so a researcher puts in the links", async () => {
  claude.script.push(reply("Alfama.", 1, 1));
  const trip = { name: "Lisbon", goal: "Four days", stops: [{ who: "voss", task: "Find sights" }], you: { name: "", notes: "" } };
  await doStop({ trip, i: 0, sofar: "", left: 5 }, async () => {}, new AbortController().signal);
  assert.match(system(claude.seen.at(-1)), /Link sources inline at the claim they support/);
  assert.doesNotMatch(system(claude.seen.at(-1)), /numbered link/);
});

// Builds

const today = new Date().toISOString().slice(0, 10);
const build = (more) => ({ id: "11111111-2222", day: today, files: [], version: 0, steps: [], spent: 0, wrap: false, again: false, ...more });
const ran = (n) => ({
  content: [{ type: "thinking", thinking: "", signature: "sig==" }, { type: "tool_use", id: `t${n}`, name: "run_app", input: {} }],
  results: [{ id: `t${n}`, text: "It started." }],
});
const useTool = (res) => {
  const s = sse(res);
  s.start(1000);
  s.call("t9", "write_file", { path: "index.html", content: "<p>Hi" });
  s.end("tool_use", { input_tokens: 1000, output_tokens: 100 });
};

test("Chassis builds a turn at a time, with its own tools", async () => {
  claude.script.push(oneWord("chassis"), useTool, reply("It works.", 1000, 100));
  const first = await events(await post(chat, ask("Build me an app", { agentId: "auto", build: build() })));
  assert.deepEqual([first[0].agent, first[0].model], ["chassis", "sonnet"]);
  assert.ok(first.some((l) => l.tool === "write_file"));
  const { turn, spent } = first.at(-1);
  assert.deepEqual(turn.content[0].input, { path: "index.html", content: "<p>Hi" });
  near(spent, (1000 * 2 + 100 * 10 + 500 * 0.1 + 5 * 0.5) / 1e6);

  const steps = [{ content: turn.content, results: [{ id: "t9", text: "Created index.html, 1 line." }] }];
  const last = await events(await post(chat, ask("Build me an app", { agentId: "chassis", model: "sonnet", build: build({ steps, spent }) })));
  assert.deepEqual(last.at(-1), { done: true, cost: last.at(-1).spent, model: "sonnet", spent: last.at(-1).spent });
  near(last.at(-1).cost, spent + (1000 * 2 + 100 * 10) / 1e6);

  const [a, b] = claude.seen.slice(-2);
  assert.deepEqual([a.system, a.tools], [b.system, b.tools], "what Claude read first is the same in both turns");
  assert.deepEqual(b.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.deepEqual([a.output_config.effort, a.max_tokens], ["medium", 32000]);
  assert.match(system(a), /with four tools/);
  assert.doesNotMatch(system(a), /ONE complete HTML file/);
});

test("a build has at most four cache marks, and room for a longer try", async () => {
  claude.script.push(useTool);
  const file = { kind: "image", name: "menu.jpg", type: "image/jpeg", data: "QUJD" };
  const messages = [{ role: "user", content: "Look", files: [file] }, { role: "assistant", content: "Nice." }, { role: "user", content: "Make it an app" }];
  await events(await post(chat, { agentId: "chassis", messages, build: build({ steps: [ran(1), ran(2)], files: [{ path: "index.html", text: "<p>" }], version: 1, again: true }) }));
  assert.equal(JSON.stringify(claude.seen.at(-1)).match(/"cache_control":\{/g).length, 4);
  assert.equal(claude.seen.at(-1).max_tokens, 64000);
});

test("the date in a build is the day it was asked for", async () => {
  claude.script.push(useTool);
  const yesterday = new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 10);
  await events(await post(chat, ask("Build me an app", { agentId: "chassis", build: build({ day: yesterday }) })));
  assert.match(system(claude.seen.at(-1)), new RegExp(`Today is \\w+, \\w+ ${Number(yesterday.slice(8))}, ${yesterday.slice(0, 4)}\\.`));
});

test("a build that got out of step is refused before it costs anything", async (t) => {
  quietly(t);
  const before = claude.seen.length;
  const res = await post(chat, ask("Build me an app", { agentId: "auto", build: build({ day: "2020-01-01" }) }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "This build got out of step. Send your message again.");
  assert.equal(claude.seen.length, before);
});

test("without a build, in three takes, or with someone else, all is as it was", async () => {
  const asks = [{ agentId: "chassis" }, { agentId: "chassis", mode: "council", build: build() }, { agentId: "blip", build: build() }];
  for (const more of asks) {
    claude.script.push(reply("Here it is.", 10, 10));
    const out = await events(await post(chat, ask("Build me an app", more)));
    const body = claude.seen.at(-1);
    assert.ok(!body.tools && !body.tool_choice, JSON.stringify(more));
    assert.doesNotMatch(system(body), /with four tools/);
    assert.deepEqual(out.at(-1).sources, []);
  }
  assert.match(system(claude.seen.at(-3)), /ONE complete HTML file/);
  assert.equal(claude.seen.at(-3).output_config.effort, "xhigh");
});

test("stopping a build ends the request to Claude, quietly", async (t) => {
  const log = quietly(t);
  const gone = new AbortController();
  let closed = false;
  claude.script.push((res) => {
    const s = sse(res);
    s.start(10);
    s.open({ type: "tool_use", id: "t1", name: "write_file", input: {} });
    s.add({ type: "input_json_delta", partial_json: '{"path":"a.js"' });
    res.on("close", () => (closed = true));
  });
  const res = await post(chat, ask("Build me an app", { agentId: "chassis", build: build() }), gone.signal);
  const reader = res.body.getReader();
  let text = "";
  while (!text.includes("a.js")) text += new TextDecoder().decode((await reader.read()).value);
  const before = claude.seen.length;
  gone.abort();
  await until(() => closed);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(claude.seen.length, before, "and it isn't asked for again");
  assert.deepEqual(log, []);
});

test("a skill knows whether it has the build tools", async () => {
  const pack = skillsPack();
  pack.index.push({ id: "made-up", name: "Made up" });
  pack.bodies["made-up"] = "Do it neatly.";
  claude.script.push(reply("Ok.", 1, 1), useTool);
  await events(await post(chat, ask("Build me an app", { agentId: "chassis", skillId: "made-up" })));
  assert.match(system(claude.seen.at(-1)), /can't run scripts, open files/);
  await events(await post(chat, ask("Build me an app", { agentId: "chassis", skillId: "made-up", build: build() })));
  assert.match(system(claude.seen.at(-1)), /You have only the four build tools here\. Do every step[\s\S]*Do it neatly\./);
  assert.doesNotMatch(system(claude.seen.at(-1)), /can't run scripts/);
});

test("a check on a kept question numbers the pages it names", () => {
  const found = new Map([["https://a.com/x", "A"], ["https://b.com/y/", "B"]]);
  const cited = new Map();
  assert.equal(numberLinks("It moved [source](https://b.com/y). Then again [source](https://a.com/x).", found, cited), "It moved [1](https://b.com/y/). Then again [2](https://a.com/x).");
  assert.deepEqual([...cited], [["https://b.com/y/", "B"], ["https://a.com/x", "A"]]);
});
