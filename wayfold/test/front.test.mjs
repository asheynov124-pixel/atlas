import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

const { ago, changedCount, faceOf, gist, sameSubject, stories, usualFor } = await import("../src/lib/front.ts");

const NOW = new Date(2026, 11, 27, 15).getTime();
const H = 3_600_000;
const DAY = 24 * H;
let n = 0;
const chat = (title, asked, reply = {}, x = {}) => {
  const id = `c${++n}`;
  return { id, rootId: id, title, agentId: "blip", model: "haiku", dim: 1, createdAt: NOW - DAY, updatedAt: NOW - DAY, messages: [{ id: `${id}u`, role: "user", content: asked }, { id: `${id}a`, role: "assistant", content: "Fine.", agentId: "blip", ...reply }], ...x };
};
const kept = (at, body = "It moved to May.", verdict = "changed") => ({ id: `k${++n}`, msgId: "m", chatId: "c", question: "When is it?", answer: "April.", sources: [], answeredAt: 0, keptAt: 0, updates: at ? [{ id: `u${n}`, at, verdict, body, sources: [], cited: true }] : [] });
const trip = (state, x = {}) => ({ id: `t${++n}`, leg: 1, name: "Lisbon", goal: "Go", stops: [{ id: "s1", who: "voss", task: "Look into it", state: state === "done" ? "done" : "going" }], cap: 1, paid: 0, now: 0, state, read: 1, at: NOW - 5 * H, ...x });
const none = new Set();

test("the lead is what needs you most, then what changed, what's back, what's under way", () => {
  const chats = [chat("Under way", "a", { trip: trip("going") }), chat("Back", "b", { trip: trip("done"), at: NOW - H }), chat("Stuck", "c", { trip: trip("paused", { why: "limit" }) })];
  const all = [kept(NOW - 2 * H)];
  assert.deepEqual(stories(chats, all, {}, none, NOW).map((s) => s.kind), ["asks", "changed", "back"]);
  assert.deepEqual(stories(chats.slice(0, 2), all, {}, none, NOW).map((s) => s.kind), ["changed", "back", "going"]);
  const lead = stories([], all, {}, none, NOW)[0];
  assert.equal(lead.why, "First because a change was found 2 hours ago");
  assert.equal(lead.title, "It moved to May.");
  assert.equal(lead.note, "When is it?");
});

test("what you set aside, and old or minor news, gives way to your latest chats", () => {
  const chats = [chat("Older", "x", {}, { updatedAt: NOW - 2 * DAY }), chat("Newer", "y", {}, { updatedAt: NOW - H })];
  const k = kept(NOW - H);
  const seen = new Set([`kept:${k.updates[0].id}`]);
  assert.deepEqual(stories(chats, [k], {}, seen, NOW).map((s) => s.title), ["Newer", "Older"]);
  assert.deepEqual(stories(chats, [kept(NOW - 4 * DAY), kept(NOW, "Small.", "minor"), kept(0)], {}, none, NOW).map((s) => s.kind), ["chat", "chat"]);
  assert.equal(stories(chats, [], {}, none, NOW)[0].why, undefined);
  assert.equal(changedCount([k, kept(NOW)], seen), 1);
  assert.deepEqual(stories([], [], {}, none, NOW), []);
});

test("a trip in the news isn't told twice, and the live copy wins", () => {
  const c = chat("Lisbon", "go", { trip: trip("going") }, { updatedAt: NOW });
  const live = { [c.messages[1].id]: { ...c.messages[1].trip, read: 5, state: "paused", why: "trouble" } };
  const got = stories([c, chat("Else", "z")], [], live, none, NOW);
  assert.deepEqual(got.map((s) => s.title), ["The crew needs you on “Lisbon”", "Else"]);
  // Set aside, it doesn't come straight back lower down. Going on with it in the chat brings it back as one.
  const done = chat("Porto", "go", { trip: trip("done"), at: NOW - H });
  const key = stories([done], [], {}, none, NOW)[0].key;
  assert.deepEqual(stories([done], [], {}, new Set([key]), NOW), []);
  const on = { ...done, messages: [...done.messages, { id: "q2", role: "user", content: "And day five?" }, { id: "a2", role: "assistant", agentId: "pip", content: "Sintra." }] };
  assert.deepEqual(stories([on], [], {}, new Set([key]), NOW).map((s) => [s.kind, s.who]), [["chat", "pip"]]);
});

test("a gist ends at a sentence, not at a title or a decimal point", () => {
  assert.equal(gist("Dr. Lee says it costs $1.5 million now. " + "More about that follows here. ".repeat(8), 60), "Dr. Lee says it costs $1.5 million now.");
  assert.equal(gist("## Heading\n\n**Short.**"), "Short.");
  const cut = gist("word ".repeat(80), 50);
  assert.ok(cut.length <= 51 && cut.endsWith("word…"), cut);
  assert.equal(gist(""), "");
});

test("how long ago, in words", () => {
  assert.deepEqual([30_000, 5 * 60_000, H, 3 * H, DAY, 3 * DAY].map((d) => ago(NOW - d, NOW)), ["just now", "5 minutes ago", "an hour ago", "3 hours ago", "a day ago", "3 days ago"]);
  assert.equal(ago(NOW + H, NOW), "just now");
});

test("lists show who really answered", () => {
  assert.equal(faceOf(chat("a", "b", { agentId: "quill" })), "quill");
  assert.equal(faceOf(chat("a", "b", { trip: trip("done") })), "trip");
  assert.equal(faceOf(chat("a", "b", { council: [] })), "three");
  assert.equal(faceOf({ ...chat("a", "b"), messages: [], autoPick: true }), "auto");
});

test("a usual cost needs three real answers, and is the middle one", () => {
  const of = (...costs) => costs.map((cost) => chat("a", "b", { agentId: "voss", cost }));
  assert.equal(usualFor("voss", of(0.1, 0.2)), undefined);
  assert.equal(usualFor("voss", of(0.9, 0.05, 0.06)), 0.06);
  assert.equal(usualFor("milo", of(0.9, 0.05, 0.06)), undefined);
  assert.equal(usualFor("voss", [...of(0.1, 0.2), chat("a", "b", { agentId: "voss", cost: 3, error: "x" })]), undefined);
});

test("only a chat clearly about the same thing is offered", () => {
  const chats = [chat("Heat pump rebates in New Jersey", "When do heat pump rebates open in New Jersey?"), chat("Tip calculator", "Build me a tip calculator that splits the bill"), chat("Garden plan", "Plan a garden for shade"), chat("Heat wave", "How long will the heat wave last")];
  assert.equal(sameSubject("are the heat pump rebates still open", chats)?.title, "Heat pump rebates in New Jersey");
  assert.equal(sameSubject("a calculator for tips when we split a bill", chats)?.title, "Tip calculator");
  // Two everyday words in common isn't the same subject.
  const car = [...chats, chat("Buy the used Outback or wait?", "Should I buy the used Outback or wait until spring?")];
  for (const t of ["Should I wait until spring to repaint the kitchen", "Is it worth it to wait for the spring sale on tires"]) assert.equal(sameSubject(t, car), undefined, t);
  assert.equal(sameSubject("so should I buy that used Outback or wait", car)?.title, "Buy the used Outback or wait?");
  for (const t of ["what's the weather", "write an email to my landlord", "heat", "open the garden gate", "help me plan", "", "x".repeat(900)]) assert.equal(sameSubject(t, chats), undefined, t);
});

test("a chat to pick up says who answered, and never shows code", () => {
  const [s] = stories([chat("Toast", "Tighten it", { agentId: "quill", content: "Here it is." })], [], {}, none, NOW);
  assert.match(s.note, /^Quill, .*\. Here it is\.$/);
  const app = stories([chat("Timer", "Build a timer", { agentId: "chassis", content: "```html\n<p>hi</p>\n```" })], [], {}, none, NOW)[0];
  assert.match(app.note, /An app you can open\.$/);
  assert.equal(gist("Open it on your phone. ```html\n<p>x</p>\n``` Next: a list."), "Open it on your phone. Next: a list.");
});
