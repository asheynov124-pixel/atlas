import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import "./helpers/load.mjs";
import { fakeClaude, sse } from "./helpers/fake-claude.mjs";

const dir = mkdtempSync(join(tmpdir(), "goals-"));
process.env.WAYFOLD_SYNC_DIR = dir;
const claude = await fakeClaude();
after(() => (claude.close(), rmSync(dir, { recursive: true, force: true })));

const G = await import("../src/lib/goals.ts");
const { goalCount, stories } = await import("../src/lib/front.ts");
const { changeGoal, changeGoals, readGoals } = await import("../src/lib/goal-store.ts");
const { checkGoal, planGoal } = await import("../src/lib/goal-server.ts");

const TZ = "America/New_York";
const NOW = Date.parse("2026-12-10T20:00:00Z"); // 3 in the afternoon
const WAY = { name: "Lisbon in May", every: "day", watch: "Look for fares.", tell: "When one is under $600." };
const goal = (x = {}) => ({ ...G.begin("goal01", { goal: "Get us to Lisbon", way: WAY, cap: 2, tz: TZ }, NOW), ...x });
const good = (x = {}) => ({ ok: true, cost: 0.05, answer: "It is $548.", sources: [], news: "It fell to $548.", ...x });
const local = (at) => new Date(at).toLocaleString("en-US", { timeZone: TZ, month: "numeric", day: "numeric", hour: "numeric", hour12: false });

test("a check is written down, and the next one is tomorrow morning where you are", () => {
  const g = G.take(goal(), 1, NOW);
  assert.deepEqual(g.run, { turn: 1, at: NOW, most: 0.2 });
  const after = G.record(g, 1, good(), NOW + 60_000);
  assert.equal(local(after.next), "12/11, 07");
  assert.equal(after.turn, 2);
  assert.equal(after.run, undefined);
  assert.equal(after.spent, 0.05);
  assert.equal(after.did[0].text, "It fell to $548.");
  assert.equal(local(G.record({ ...g, every: "week" }, 1, good(), NOW).next), "12/17, 07");
});

test("an alarm that no longer counts does nothing, so nothing is paid for twice", () => {
  assert.equal(G.take(goal(), 2, NOW), null);
  assert.equal(G.take(goal({ turn: 2, run: { turn: 1, at: NOW, most: 0.2 } }), 2, NOW), null);
  assert.equal(G.take(goal({ state: "paused" }), 1, NOW), null);
});

test("at the limit it rests until next month, and raising the limit starts it again", () => {
  const g = G.take(goal({ spent: 1.95 }), 1, NOW);
  assert.equal(g.why, "limit");
  assert.equal(g.run, undefined);
  assert.equal(local(g.next), "1/1, 07");
  assert.equal(G.take(g, g.turn, g.next).run.at, g.next); // a new month, a new allowance
  const more = G.obey(g, { do: "cap", cap: 5 }, NOW);
  assert.equal(more.why, undefined);
  assert.equal(more.next, NOW);
  assert.ok(more.turn > g.turn);
  assert.equal(G.obey(g, { do: "cap", cap: 1 }, NOW).why, "limit");
});

test("what a check cost counts even when you paused the goal meanwhile", () => {
  const paused = G.obey(G.take(goal(), 1, NOW), { do: "pause" }, NOW);
  const g = G.record(paused, 1, good({ need: { title: "Book?", text: "", choices: [] } }), NOW);
  assert.equal(g.state, "paused");
  assert.equal(g.spent, 0.05);
  assert.equal(g.turn, paused.turn);
  assert.equal(g.need, undefined);
});

test("three failed checks in a row stop it, and one that works starts the count again", () => {
  let g = goal();
  for (let i = 0; i < 2; i++) g = G.record(G.take(g, g.turn, NOW), g.turn, { ok: false, cost: 0.01, said: "No." }, NOW);
  assert.equal(g.state, "on");
  assert.equal(G.record(G.take(g, g.turn, NOW), g.turn, good(), NOW).misses, 0);
  g = G.record(G.take(g, g.turn, NOW), g.turn, { ok: false, cost: 0.01, said: "No." }, NOW);
  assert.deepEqual([g.state, g.why], ["paused", "trouble"]);
  assert.equal(G.obey(g, { do: "go" }, NOW).state, "on");
});

test("a question goes once you answer it, and one asked before you spoke isn't shown", () => {
  const need = { title: "Book it?", text: "It is low.", choices: ["Yes", "No"] };
  const asked = G.record(G.take(goal(), 1, NOW), 1, good({ need }), NOW);
  assert.equal(asked.need.title, "Book it?");
  const said = G.obey(asked, { do: "say", text: "No early flights" }, NOW + 1);
  assert.equal(said.need, undefined);
  assert.equal(said.turn, asked.turn); // it waits for the next check
  const mid = G.obey(G.take(goal(), 1, NOW), { do: "say", text: "Nonstop only" }, NOW + 5);
  assert.equal(G.record(mid, 1, good({ need }), NOW + 9).need, undefined);
});

test("it can wait for a date, but never more than a month, and stops when it's done", () => {
  const g = G.take(goal(), 1, NOW);
  assert.equal(local(G.record(g, 1, good({ next: "2026-12-20" }), NOW).next).slice(0, 5), "12/20");
  assert.ok(G.record(g, 1, good({ next: "2030-01-01" }), NOW).next <= NOW + 31 * 86_400_000);
  assert.equal(local(G.record(g, 1, good({ next: "2020-01-01" }), NOW).next), "12/11, 07");
  const done = G.record(g, 1, good({ finished: "You booked it." }), NOW);
  assert.deepEqual([done.state, done.did[0].text], ["done", "You booked it."]);
});

test("an alarm that never went off, or a check that died, is noticed", () => {
  assert.equal(G.asleep(goal(), NOW + 60_000), false);
  assert.equal(G.asleep(goal(), NOW + 600_000), true);
  const dead = goal({ run: { turn: 1, at: NOW, most: 0.2 } });
  assert.equal(G.asleep(dead, NOW + 200_000), false);
  assert.equal(G.asleep(dead, NOW + 500_000), true);
  assert.equal(G.revive(dead, NOW + 500_000).did[0].found, "trouble");
});

test("only what a browser may ask for gets through", () => {
  const ask = { id: "abc123", goal: "Go", way: WAY, cap: 3, tz: "Nowhere/Land" };
  assert.equal(G.readStart(ask).tz, TZ);
  for (const bad of [{ cap: 500 }, { id: "../x" }, { goal: " " }, { way: {} }]) assert.equal(G.readStart({ ...ask, ...bad }), null);
  assert.equal(G.readOrder({ do: "cap", cap: 999 }), null);
  assert.equal(G.readOrder({ do: "say", text: "" }), null);
  assert.deepEqual(G.readOrder({ do: "pause", x: 1 }), { do: "pause" });
});

test("two changes at once both last", async () => {
  await changeGoals((l) => [...l, goal()]);
  await Promise.all([...Array(4).keys()].map((i) => changeGoal("goal01", (g) => ({ ...g, total: g.total + 1, said: [...g.said, { at: i, text: `${i}` }] }))));
  const [g] = await readGoals();
  assert.equal(g.total, 4);
  assert.equal(g.said.length, 4);
});

test("the front page shows a goal that needs you before one with news", () => {
  const need = goal({ id: "g1", need: { at: NOW, title: "Book it?", text: "", choices: [] } });
  const news = goal({ id: "g2", at: NOW, did: [{ id: "d", at: NOW, found: "changed", text: "It fell.", cost: 0 }] });
  const s = stories([], [], {}, new Set(), NOW, [news, need]);
  assert.deepEqual(s.map((x) => [x.kind, x.to.goal]), [["asks", "g1"], ["back", "g2"]]);
  assert.equal(goalCount([need, news], new Set([s[1].key])), 1);
});

test("a plan comes back ready to look over", async () => {
  claude.script.push((res) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "f", content: [{ type: "text", text: `Here: ${JSON.stringify({ ...WAY, ask: "Which dates?", limit: "" })}` }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100 } })));
  const r = await planGoal("Get us to Lisbon", "");
  assert.equal(r.way.ask, "Which dates?");
  assert.ok(!("limit" in r.way) && r.cost > 0);
});

const pages = "https://a.com/x";
const reply = (text, found = pages) => (res) => {
  const m = sse(res);
  m.start(2000);
  if (found) (m.look("s1", "lisbon fares"), m.found(found));
  m.text(text);
  m.end("end_turn", { output_tokens: 300 });
};

test("a check brings back where things stand, what's new and what it needs", async () => {
  claude.script.push(reply("<now>It is $548.</now><new>It fell by $90.</new><ask>Book it?</ask><why>It is low.</why><choices>Yes\n- Wait</choices>"));
  const r = await checkGoal(goal({ answer: "It was $638.", said: [{ at: NOW, text: "Nonstop <now>only</now>" }] }), 2);
  assert.equal(r.ok, true, r.said);
  assert.deepEqual([r.answer, r.news, r.need.choices], ["It is $548.", "It fell by $90.", ["Yes", "Wait"]]);
  assert.ok(r.cost > 0);
  const sent = JSON.stringify(claude.seen.at(-1).messages);
  assert.match(sent, /Nonstop only/);
  assert.match(sent, /It was \$638/);
});

test("a check without pages, or without an answer, is never “nothing new”", async () => {
  claude.script.push(reply("<now>Same.</now><new>nothing</new>", null));
  assert.equal((await checkGoal(goal(), 2)).ok, false);
  claude.script.push(reply("I looked around."));
  assert.equal((await checkGoal(goal(), 2)).ok, false);
  claude.script.push(reply("<now>Same.</now><new>Nothing.</new>"));
  const r = await checkGoal(goal({ answer: "Same." }), 2);
  assert.deepEqual([r.ok, r.news], [true, ""]);
});

test("a check stops when the money does", async () => {
  claude.script.push((res) => {
    const m = sse(res);
    m.start(2_000_000);
  });
  const r = await checkGoal(goal(), 0.1);
  assert.equal(r.ok, false);
  assert.match(r.said, /most one check/);
});

test("pausing and going on again never runs two checks at once, and a result is written once", () => {
  const taken = G.take(goal({ cap: 1, spent: 0.9 }), 1, NOW);
  assert.ok(Math.abs(taken.run.most - 0.1) < 1e-9);
  assert.equal(G.take(taken, 1, NOW), taken); // asked twice
  const back = G.obey(G.obey(taken, { do: "pause" }, NOW + 1), { do: "go" }, NOW + 2);
  assert.equal(back.state, "on");
  assert.equal(G.alarmOf(back), null); // the one that is running is enough
  assert.equal(G.take(back, back.turn, NOW + 3), null);
  const g = G.record(back, 1, good(), NOW + 9);
  assert.ok(Math.abs(g.spent - 0.95) < 1e-9);
  assert.equal(G.alarmOf(g), g.turn);
  assert.equal(G.record(g, 1, good(), NOW + 10), g);
});

test("what you say while it looks can't be closed over, and an odd date does no harm", () => {
  const mid = G.obey(G.take(goal(), 1, NOW), { do: "say", text: "A hotel too" }, NOW + 5);
  assert.equal(G.record(mid, 1, good({ finished: "Booked." }), NOW + 9).state, "on");
  for (const next of ["2027-03-00", "2027-13-01"]) assert.equal(local(G.record(G.take(goal(), 1, NOW), 1, good({ next }), NOW).next), "12/11, 07");
});

test("an answer keeps its question, and a goal that gave up is shown", () => {
  const asked = goal({ need: { at: NOW, title: "Thursday or Friday?", text: "", choices: [] } });
  assert.equal(G.obey(asked, { do: "say", text: "The second one" }, NOW).said[0].text, "Thursday or Friday? The second one");
  const gone = goal({ state: "paused", why: "trouble" });
  assert.equal(goalCount([gone], new Set()), 1);
  assert.equal(stories([], [], {}, new Set(), NOW, [gone])[0].kind, "asks");
});

test("only plain words end a goal, and choices keep their numbers", () => {
  const say = (x) => G.readCheck(`<now>x</now>${x}`);
  assert.equal(say("<done>Not yet.</done>").finished, "");
  assert.equal(say("<done>met: You booked it.</done>").finished, "You booked it.");
  assert.equal(say("<new>Nothing has changed since Monday.</new>").news, "");
  assert.equal(say("<new>Nothing under $600 is left.</new>").news, "Nothing under $600 is left.");
  assert.deepEqual(say("<ask>How long?</ask><choices>2 nights\n3 nights\n1. 10 May</choices>").need.choices, ["2 nights", "3 nights", "10 May"]);
});

test("yesterday's numbered links don't come back as today's sources", async () => {
  claude.script.push(reply("<now>Fare $548 [1](https://old.com/a). Hotel $90 [[https://a.com/x]].</now>"));
  const r = await checkGoal(goal({ answer: "Fare $548 [1](https://old.com/a)." }), 2);
  assert.ok(!r.answer.includes("old.com"));
  assert.match(r.answer, /\[1\]\(https:\/\/a\.com\/x\)/);
  assert.ok(!JSON.stringify(claude.seen.at(-1).messages).includes("old.com"));
});

test("your phone hears about news and questions, not about nothing", () => {
  const need = { title: "Book it?", text: "It is low.", choices: [] };
  const run = (g, r, at = NOW) => G.record(G.take(g, g.turn, at), g.turn, r, at);
  const quiet = run(goal({ answer: "x" }), good({ news: "" }));
  assert.equal(G.alertFor(quiet, 1), null);
  assert.equal(G.alertFor(run(goal(), good()), 1).body, "It fell to $548.");
  const asked = run(goal(), good({ need }));
  assert.deepEqual([G.alertFor(asked, 1).title, G.alertFor(asked, 1).url], ["Book it?", "/#/g/goal01"]);
  const still = run(asked, good({ news: "", need }), NOW + 86_400_000);
  assert.equal(G.alertFor(still, 2), null); // the same question isn't worth a second buzz
  assert.match(G.alertFor(run(goal(), good({ finished: "You booked it." })), 1).title, /finished/);
  const no = { ok: false, cost: 0, said: "No." };
  assert.equal(G.alertFor(run(goal(), no), 1), null);
  assert.match(G.alertFor(run(goal({ misses: 2 }), no), 1).title, /stopped/);
});
