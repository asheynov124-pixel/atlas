import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./helpers/load.mjs";
import { fakeClaude, oneWord, refuse, sse } from "./helpers/fake-claude.mjs";

const claude = await fakeClaude();
const { POST: chat } = await import("../src/app/api/chat/route.ts");
const { POST: check } = await import("../src/app/api/check/route.ts");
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
