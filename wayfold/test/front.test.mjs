import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

const { ago, changedCount, faceOf, gist, sameSubject, stories } = await import("../src/lib/front.ts");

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

test("the news is what needs you most, then what changed, what's back, what's under way", () => {
  const chats = [chat("Under way", "a", { trip: trip("going") }), chat("Back", "b", { trip: trip("done"), at: NOW - H }), chat("Stuck", "c", { trip: trip("paused", { why: "limit" }) })];
  const all = [kept(NOW - 2 * H)];
  const kinds = (c, k) => stories(c, k, {}, none, NOW).map((s) => s.kind);
  assert.deepEqual(kinds(chats, all), ["asks", "changed"]);
  assert.deepEqual(kinds(chats.slice(0, 2), all), ["changed", "back"]);
  assert.deepEqual(kinds(chats.slice(0, 2), []), ["back", "going"]);
  const [lead] = stories([], all, {}, none, NOW);
  assert.equal(lead.title, "It moved to May.");
  assert.equal(lead.note, "When is it?");
  assert.equal(stories(chats.slice(0, 1), [], {}, none, NOW)[0].note, "Research: Look into it");
});

test("what you set aside, old and minor news, and ordinary chats aren't news", () => {
  const k = kept(NOW - H);
  const seen = new Set([`kept:${k.updates[0].id}`]);
  assert.deepEqual(stories([chat("Older", "x")], [k], {}, seen, NOW), []);
  assert.deepEqual(stories([], [kept(NOW - 4 * DAY), kept(NOW, "Small.", "minor"), kept(0)], {}, none, NOW), []);
  assert.equal(changedCount([k, kept(NOW)], seen), 1);
});

test("the live copy of a job wins, and one set aside stays away", () => {
  const c = chat("Lisbon", "go", { trip: trip("going") }, { updatedAt: NOW });
  const live = { [c.messages[1].id]: { ...c.messages[1].trip, read: 5, state: "paused", why: "trouble" } };
  assert.deepEqual(stories([c, chat("Else", "z")], [], live, none, NOW).map((s) => s.title), ["“Lisbon” needs you"]);
  const done = chat("Porto", "go", { trip: trip("done"), at: NOW - H });
  const key = stories([done], [], {}, none, NOW)[0].key;
  assert.deepEqual(stories([done], [], {}, new Set([key]), NOW), []);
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

test("a gist never shows code", () => {
  assert.equal(gist("Open it on your phone. ```html\n<p>x</p>\n``` Next: a list."), "Open it on your phone. Next: a list.");
});
