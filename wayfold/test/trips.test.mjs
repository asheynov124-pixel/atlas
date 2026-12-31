import "./helpers/load.mjs";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fakeClaude, oneWord, refuse, sse } from "./helpers/fake-claude.mjs";

const claude = await fakeClaude();
after(claude.close);
const T = await import("../src/lib/trips.ts");
const { doStop, planTrip } = await import("../src/lib/trip-server.ts");
const { mergeChat } = await import("../src/lib/merge.ts");
const { findChats, snippetOf } = await import("../src/lib/lists.ts");

const STOPS = [
  { who: "voss", task: "Find sights." },
  { who: "pip", task: "Make a schedule." },
  { who: "chassis", task: "Build a page." },
];
const trip = (change = {}) => ({ id: "trip123", leg: 1, name: "Lisbon", goal: "Four days in Lisbon", stops: STOPS.map((s, i) => ({ id: `s${i}`, ...s })), cap: 1, paid: 0, now: 0, state: "going", read: 0, at: 1, ...change });
const EVENTS = [
  { k: "go", i: 0, cap: 1, fresh: true },
  { k: "st", st: "Searching the web" },
  { k: "t", t: "Alfama. ", cost: 0.02 },
  { k: "end", i: 0, end: "more", cost: 0.03, sources: [{ url: "https://a.example", title: "A" }] },
  { k: "go", i: 0, cap: 1, fresh: false },
  { k: "t", t: "Belem.", cost: 0.01 },
  { k: "end", i: 0, end: "done", cost: 0.02, sources: [{ url: "https://a.example", title: "A" }, { url: "https://b.example", title: "B" }] },
  { k: "go", i: 1, cap: 1, fresh: true },
  { k: "t", t: "Day 1", cost: 0.01 },
  { k: "end", i: 1, end: "limit", cost: 0.04 },
  { k: "go", i: 1, cap: 2, fresh: false },
  { k: "t", t: ", day 2", cost: 0.01 },
  { k: "end", i: 1, end: "done", cost: 0.01 },
  { k: "go", i: 2, cap: 2, fresh: true },
  { k: "end", i: 2, end: "trouble", cost: 0, said: "Declined." },
  { k: "skip", i: 2 },
  { k: "over", how: "done" },
];
const run = (t, events) => T.follow(t, events).live;

test("a trip adds up the same however its events arrive", () => {
  const whole = run(trip(), EVENTS);
  assert.equal(whole.state, "done");
  assert.equal(whole.read, EVENTS.length);
  assert.equal(whole.stops[0].text, "Alfama. Belem.");
  assert.equal(whole.stops[0].sources.length, 2);
  assert.equal(whole.stops[1].text, "Day 1, day 2");
  assert.equal(whole.stops[2].skipped, true);
  assert.equal(T.resultOf(whole).text, "Day 1, day 2", "a skipped stop has no result");
  assert.ok(Math.abs(T.spentOf(whole) - 0.1) < 1e-9);
  for (let cut = 1; cut < EVENTS.length; cut++) {
    // Only what was saved at the last landmark survives a reload, and the rest is read again.
    const first = T.follow(trip(), EVENTS.slice(0, cut));
    const kept = first.saved ?? trip();
    assert.deepEqual(run(kept, EVENTS.slice(kept.read)), whole, `cut at ${cut}`);
  }
});

test("a pause says why, and going on clears it", () => {
  const at = (n) => run(trip(), EVENTS.slice(0, n));
  assert.deepEqual([at(10).state, at(10).why, T.whereIs(at(10))], ["paused", "limit", "Paused at your limit"]);
  assert.deepEqual([at(11).state, at(11).why, at(11).cap], ["going", undefined, 2]);
  assert.deepEqual([at(15).why, at(15).said], ["trouble", "Declined."]);
  const lost = run(at(9), [{ k: "end", i: 1, end: "trouble", cost: 0, said: "Lost." }]);
  assert.ok(Math.abs(T.spentOf(lost) - 0.06) < 1e-9, "what a lost stop had spent stays on the bill");
  const stopped = run(at(9), [{ k: "end", i: 1, end: "stopped", cost: 0.01 }, { k: "over", how: "stopped" }]);
  assert.deepEqual([stopped.state, stopped.stops[1].state, stopped.held], ["stopped", "cut", true]);
});

test("setting off again sends finished work and leaves the rest to do", () => {
  const done = run(trip(), EVENTS);
  const l = T.launchOf({ ...done, leg: 2 }, { name: "Sam", notes: "" });
  assert.deepEqual(l.stops.map((s) => s.text), ["Alfama. Belem.", "Day 1, day 2", ""]);
  const half = T.launchOf(run(trip(), EVENTS.slice(0, 9)), { name: "", notes: "" });
  assert.deepEqual(half.stops.map((s) => typeof s.text), ["string", "undefined", "undefined"], "half-done work isn't passed off as done");
  const redo = T.again({ ...done, stops: done.stops.map((s) => ({ ...s, skipped: undefined, text: s.text || "page" })) }, 0, "Fewer hills", false, { trip: "trip456" });
  assert.deepEqual(redo.stops.map((s) => s.state), [undefined, "done", undefined]);
  assert.deepEqual(redo.stops[0].redo, { note: "Fewer hills", text: "Alfama. Belem." });
  assert.equal(T.spentOf(redo), 0);
  assert.deepEqual(T.again(done, 0, "", true, { trip: "x" }).stops.map((s) => s.state), [undefined, undefined, undefined]);
});

test("only a sensible launch or order gets through", () => {
  const good = T.launchOf(trip(), { name: "Sam", notes: "Likes trains" });
  assert.deepEqual(T.readLaunch(JSON.parse(JSON.stringify(good))), good);
  for (const bad of [null, {}, { ...good, id: "../x" }, { ...good, cap: 0 }, { ...good, cap: 1e9 }, { ...good, cap: "1" }, { ...good, paid: -1 }, { ...good, goal: " " }, { ...good, stops: [] }, { ...good, stops: [{ who: "bob", task: "x" }] }, { ...good, stops: Array(7).fill(STOPS[0]) }, { ...good, stops: [{ ...STOPS[0], text: "all done" }] }])
    assert.equal(T.readLaunch(bad), null, JSON.stringify(bad));
  assert.deepEqual(T.readOrder({ do: "go", cap: 2, paid: 0.5, x: 1 }), { do: "go", cap: 2, paid: 0.5 });
  assert.deepEqual(T.readOrder({ do: "stop", id: "a" }), { do: "stop" });
  for (const bad of [null, {}, { do: "go" }, { do: "go", cap: 1e9, paid: 0 }, { do: "delete" }]) assert.equal(T.readOrder(bad), null);
});

test("a plan is read out of whatever Claude wraps it in", async () => {
  const json = JSON.stringify({ name: "Lisbon", stops: [...STOPS, { who: "bob", task: "?" }, { who: "pip", task: "" }] });
  assert.deepEqual(T.readPlan("Here you go:\n```json\n" + json + "\n```").stops, STOPS);
  assert.deepEqual(T.readPlan(JSON.stringify({ name: "Lisbon", steps: STOPS })).stops, STOPS); // the words it's asked in call them steps
  for (const bad of ["", "no", "{", '{"stops":[]}', '{"stops":[{"who":"bob","task":"x"}]}']) assert.equal(T.readPlan(bad), null);
  claude.script.push(oneWord(json), oneWord("sorry"), refuse(402, "no credit"));
  const plan = await planTrip("Four days in Lisbon", "");
  assert.equal(plan.stops.length, 3);
  assert.ok(plan.cost > 0);
  assert.match((await planTrip("x", "")).error, /didn't come out right/);
  assert.match((await planTrip("x", "")).error, /out of credit/);
});

test("between two copies of a chat, the trip that is further along wins", () => {
  const chat = (t, extra = {}) => ({ id: "c", rootId: "c", title: "t", agentId: "blip", model: "sonnet", dim: 1, createdAt: 1, updatedAt: 1, messages: [{ id: "m", role: "assistant", content: "", trip: t, ...extra }] });
  const early = run(trip(), EVENTS.slice(0, 7));
  const late = run(trip(), EVENTS);
  for (const tie of ["mine", "saved"]) {
    assert.equal(mergeChat(chat(early), chat(late, { content: "Result" }), tie).messages[0].content, "Result");
    assert.equal(mergeChat(chat(late, { content: "Result" }), chat(early), tie).messages[0].content, "Result");
    assert.equal(mergeChat(chat(late), chat(trip({ leg: 2 })), tie).messages[0].trip.leg, 2, "a new leg beats the finished one before it");
    assert.equal(mergeChat(chat(late), chat({ ...late, held: undefined }), tie).messages[0].trip.held, undefined, "once let go, it stays let go");
    assert.equal(mergeChat(chat(trip({ state: "plan", at: 5, cap: 2 })), chat(trip({ state: "plan", at: 3 })), tie).messages[0].trip.cap, 2, "the latest change to a plan wins");
  }
  assert.equal(snippetOf(chat(early)), "Working on step 2 of 3");
  assert.equal(findChats([chat(late, { content: "Day 1, day 2" })], "belem").length, 1, "search looks inside every stop");
});

// One stop, with a pretend Claude.
const job = (i, change = {}) => ({ trip: { name: "Lisbon", goal: "Four days in Lisbon", you: { name: "Sam", notes: "" }, stops: STOPS.map((s, n) => ({ ...s, ...(n < i ? { text: `Work ${n + 1}` } : {}) })) }, i, sofar: "", left: 1, ...change });
async function go(j, ms, signal = new AbortController().signal) {
  const said = [];
  const piece = await doStop(j, async (e) => void said.push(e), signal, ms);
  const text = said.filter((e) => e.k === "t").map((e) => e.t).join("");
  assert.equal(text, piece.text, "what was told is what was written");
  assert.equal(said.at(-1).k, "end");
  assert.equal(said.at(-1).cost, piece.cost);
  return { ...piece, last: said.at(-1), said };
}
const writes = (text, stop = "end_turn", u = {}) => (res) => {
  const s = sse(res);
  s.start(1000);
  s.text(text);
  s.end(stop, { input_tokens: 1000, output_tokens: 500, ...u });
};

test("a stop gets the goal, the plan and the work before it, and nothing after it", async () => {
  claude.script.push(writes("Day 1: Alfama"));
  const r = await go(job(1));
  const sent = claude.seen.at(-1);
  assert.deepEqual([r.end, r.text], ["done", "Day 1: Alfama"]);
  assert.match(sent.messages[0].content, /Four days in Lisbon[\s\S]*you are here[\s\S]*<work step="1" by="Research">\nWork 1/);
  assert.match(sent.system, /never ask a question/);
  assert.match(sent.system, /goes to the next step/);
  assert.ok(Math.abs(r.cost - (1000 * 2 + 500 * 10) / 1e6) < 1e-9);
  claude.script.push(writes("page"));
  await go(job(2));
  assert.match(claude.seen.at(-1).system, /Yours is the last step/);
});

test("a stop never starts without the money for it, and can't write past the limit", async () => {
  const before = claude.seen.length;
  for (const [i, left] of [[0, 0.03], [1, 0.02], [2, 0.05], [1, -1]]) assert.equal((await go(job(i, { left }))).end, "limit");
  assert.equal(claude.seen.length, before, "nothing was asked, so nothing was spent");
  claude.script.push(writes("half", "max_tokens"));
  const r = await go(job(1, { left: 0.05 }));
  assert.equal(r.end, "limit");
  assert.ok(claude.seen.at(-1).max_tokens * 10 / 1e6 <= 0.05, "the most it may write costs no more than what's left");
});

test("cut off partway, it reports what it wrote and carries on from there", async () => {
  claude.script.push(async (res) => {
    const s = sse(res);
    s.start(1000);
    s.text("Day 1: Alf");
    await new Promise((r) => res.on("close", r));
  });
  const a = await go(job(1), 300);
  assert.deepEqual([a.end, a.text], ["more", "Day 1: Alf"]);
  assert.ok(a.cost > 0);
  claude.script.push(writes("ama"));
  const b = await go(job(1, { sofar: a.text }));
  const { messages } = claude.seen.at(-1);
  assert.deepEqual(messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(messages[1].content, "Day 1: Alf");
  assert.equal(a.text + b.text, "Day 1: Alfama");
});

test("Stop ends it at once and keeps what was written", async () => {
  const ctl = new AbortController();
  claude.script.push(async (res) => {
    const s = sse(res);
    s.start(1000);
    s.text("Day 1");
    setTimeout(() => ctl.abort(), 50);
    await new Promise((r) => res.on("close", r));
  });
  const r = await go(job(1), 5000, ctl.signal);
  assert.deepEqual([r.end, r.text], ["stopped", "Day 1"]);
});

test("trouble is told in plain words, and a passing hiccup is marked to try again", async () => {
  claude.script.push(refuse(402, "no credit"));
  const poor = await go(job(1));
  assert.deepEqual([poor.end, poor.soon, poor.last.end], ["trouble", false, "trouble"]);
  assert.match(poor.last.said, /out of credit/);
  claude.script.push(refuse(529, "Overloaded"));
  const busy = await go(job(1));
  assert.deepEqual([busy.end, busy.soon, busy.last.end], ["trouble", true, "more"], "nobody is asked about a hiccup");
  claude.script.push(writes("", "refusal"));
  assert.match((await go(job(1))).last.said, /declined/);
  claude.script.push(writes("  "));
  assert.match((await go(job(1))).last.said, /empty/);
});

test("research searches the web, within the money, and falls back when a search tool is refused", async () => {
  claude.script.push(refuse(400, "unknown tool"), writes("Found it", "end_turn", { server_tool_use: { web_search_requests: 2 } }));
  const r = await go(job(0));
  assert.equal(r.text, "Found it");
  assert.ok(claude.seen.at(-1).tools[0].name === "web_search");
  assert.notEqual(claude.seen.at(-1).tools[0].type, claude.seen.at(-2).tools[0].type);
  assert.ok(r.cost > 0.02, "searches are counted");
  claude.script.push(writes("Found it"));
  await go(job(0, { left: 0.15 }));
  assert.equal(claude.seen.at(-1).tools[0].max_uses, 1);
});

test("what's said between searches doesn't run together", async () => {
  claude.script.push((res) => {
    const s = sse(res);
    s.start(1000);
    s.text("Looking.");
    s.search();
    s.found("https://a.example/x");
    s.search();
    s.found("https://a.example/y");
    s.text("Found it.");
    s.end("end_turn", { input_tokens: 1000, output_tokens: 500 });
  });
  const r = await go(job(0));
  assert.equal(r.text, "Looking.\n\nFound it.");
  assert.equal(r.last.sources.length, 2, "with nothing cited, the pages it read are listed");
});

test("a redo shows the earlier version and your note", async () => {
  claude.script.push(writes("Better"));
  const j = job(1);
  j.trip.stops[1].redo = { note: "Start later", text: "Up at 6" };
  await go(j);
  assert.match(claude.seen.at(-1).messages[0].content, /<your_earlier_version>\nUp at 6[\s\S]*asked for this change: Start later/);
});

test("a plan with one stop is said in the singular", () => {
  const plan = (n) => T.whereIs({ state: "plan", stops: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, who: "voss", task: "Look" })) });
  assert.deepEqual([plan(1), plan(3)], ["A plan with 1 step, ready to start", "A plan with 3 steps, ready to start"]);
});

test("whoever is asked about a waiting plan gets its steps", async () => {
  const { toApiMessages } = await import("../src/lib/store.ts");
  const stops = [{ id: "a", who: "voss", task: "Find what is open" }, { id: "b", who: "pip", task: "Put it in order" }];
  const list = (state) => toApiMessages([{ id: "1", role: "user", content: "Four days in Lisbon" }, { id: "2", role: "assistant", content: "", trip: { state, stops } }, { id: "3", role: "user", content: "Too much walking?" }], { voss: "Research", pip: "Admin" });
  assert.equal(list("plan")[1].content, "The plan, not started yet:\n1. Research: Find what is open\n2. Admin: Put it in order");
  assert.equal(list("going").length, 1);
});
