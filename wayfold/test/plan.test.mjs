import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TANK_KEY, all, box, button, byClass, enter, press, requests, settle, type } from "./helpers/screen.mjs";

// A bigger job is planned first. While the plan waits, what you write is about the plan.

const { chats } = await import("../src/lib/vault.ts");
const { GOAL_MAX } = await import("../src/lib/trips.ts");
globalThis.CSS ??= { escape: (s) => s }; // both to find a finished job on the page
document.querySelectorAll ??= () => [];
const other = globalThis.fetch;
const plans = []; // requests for a plan, newest last
const starts = [];
let events = [];
globalThis.fetch = async (url, init) => {
  if (url === "/api/trips/plan") {
    return new Promise((ok, no) => {
      const answer = (data) => ok(Response.json(data));
      plans.push({ ...JSON.parse(init.body), answer });
      init.signal.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")));
    });
  }
  if (url === "/api/trips") return starts.push(JSON.parse(init.body)), Response.json({ run: "run1" });
  if (String(url).startsWith("/api/trips/run1")) {
    const from = +new URL(url, "http://x").searchParams.get("from");
    return Response.json({ events: events.slice(from) });
  }
  return other(url, init);
};

const plan = (name, ...tasks) => ({ name, stops: tasks.map((task, i) => ({ who: i ? "quill" : "voss", task })), cost: 0.01 });
const told = () => all((n) => n.props?.role === "status" && n.props?.className === "sr").map((n) => n.props.children).filter((t) => typeof t === "string" && t);
const live = () => chats.getList()[0].messages.filter((m) => !m.old);
const starters = () => all((n) => n.type === "button" && n.props.children === "Start").length;

async function job(text) {
  await press("Add to your message");
  await press("A bigger job", "last");
  await type(text);
  await enter();
}
async function answer(data) {
  plans.at(-1).answer(data);
  await settle();
}

after(() => chats.set(() => [])); // with no database here, a job that is over would try to be saved for ever
beforeEach(async () => {
  localStorage.removeItem(TANK_KEY);
  await press("New chat");
  await type("");
  requests.length = plans.length = starts.length = 0;
  events = [];
});

test("while a plan waits you can say what to change, and get a new one", async () => {
  await job("Plan a week in Lisbon");
  assert.deepEqual(told(), ["Making the plan."]);
  await answer(plan("Lisbon week", "Find flights", "Write it up"));
  assert.deepEqual(told(), ["The plan is ready."]);
  assert.equal(box().props.placeholder, "Say what to change in the plan");
  assert.equal(starters(), 1);

  await type("Leave out the flights");
  await enter();
  assert.deepEqual([requests.length, plans.length, starts.length], [0, 2, 0], "a new plan, and nothing is started");
  const { goal } = plans[1];
  assert.ok(goal.startsWith("Plan a week in Lisbon\n"));
  assert.match(goal, /1\. Dr\. Voss: Find flights\n2\. Quill: Write it up/);
  assert.match(goal, /- Leave out the flights$/);
  assert.equal(starters(), 0, "the first plan can't be started while the next is being made");
  await answer(plan("Lisbon by train", "Find trains", "Write it up"));
  assert.deepEqual(live().map((m) => m.role), ["user", "assistant", "user", "assistant"]);
  assert.deepEqual(byClass("by-name"), ["An earlier plan", "Here’s the plan"]);
  assert.equal(starters(), 1);

  await type("And the food");
  await enter();
  assert.match(plans[2].goal, /1\. Dr\. Voss: Find trains/);
  assert.doesNotMatch(plans[2].goal, /Find flights/, "only the plan you were looking at");
  assert.match(plans[2].goal, /- Leave out the flights\n- And the food$/);
  await answer(plan("Lisbon to eat", "Find food"));
  await press("Start");
  assert.equal(starts.length, 1);
  assert.match(starts[0].goal, /^Plan a week in Lisbon\n[^]*- Leave out the flights\n- And the food$/);
  assert.doesNotMatch(starts[0].goal, /Find trains/);
  assert.equal(starts[0].stops.length, 1);
});

test("a plan that fails or is stopped leaves the one before it ready to start", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights"));
  await type("Cheaper");
  await enter();
  await answer({ error: "Claude is busy.", cost: 0 });
  assert.deepEqual(byClass("err"), ["Claude is busy."]);
  assert.equal(starters(), 1);
  assert.equal(box().props.placeholder, "Say what to change in the plan");
  await type("Much cheaper");
  await enter();
  assert.match(plans.at(-1).goal, /- Cheaper\n- Much cheaper$/);
  await press("Stop");
  assert.deepEqual(byClass("err"), ["Claude is busy.", "Stopped."]);
  await press("Start");
  assert.equal(starts.length, 1);
  assert.equal(starts[0].goal, "Plan a week in Lisbon");
  assert.deepEqual(live().map((m) => m.trip?.state ?? m.content), ["Plan a week in Lisbon", "going"], "what came after it is folded away");
});

test("a first plan that fails can be put another way", async () => {
  await job("Plan a week");
  await answer({ error: "That is too vague." });
  assert.equal(box().props.placeholder, "Say more about the job");
  await type("In Lisbon");
  await enter();
  assert.deepEqual([requests.length, plans.length], [0, 2]);
  assert.match(plans[1].goal, /^Plan a week\n[^]*- In Lisbon$/);
  await press("Stop");
});

test("what you write while the plan is being made changes the plan", async () => {
  await job("Plan a week in Lisbon");
  await type("With children");
  await enter();
  assert.equal(plans.length, 1);
  await answer(plan("Lisbon week", "Find flights"));
  assert.deepEqual([requests.length, plans.length], [0, 2]);
  assert.match(plans[1].goal, /- With children$/);
  await press("Stop");
});

test("today's limit holds a change to the plan, and keeps your words", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights"));
  localStorage.setItem(TANK_KEY, JSON.stringify({ day: new Date().toLocaleDateString("en-CA"), spent: 99 }));
  await type("Cheaper");
  await enter();
  assert.equal(plans.length, 1);
  assert.equal(box().props.value, "Cheaper");
  await press("Close", "last");
});

test("plan again asks for the same thing, with what you've said since", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights"));
  await type("Cheaper");
  await enter();
  await answer(plan("Lisbon for less", "Find a bus"));
  const { goal } = plans.at(-1);
  await press("Plan again", "last");
  assert.equal(plans.length, 3);
  assert.equal(plans[2].goal, goal);
  await press("Stop");
});

test("plan again takes in a change that no plan came of", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights"));
  await type("Cheaper");
  await enter();
  await press("Stop");
  await press("Plan again");
  assert.equal(plans[2].goal, plans[1].goal);
  assert.match(plans[2].goal, /- Cheaper$/);
  await press("Stop");
});

test("a request that was too long doesn't count once you've said it in fewer words", async () => {
  await job("x".repeat(GOAL_MAX + 1));
  await answer({ error: "That is too long.", cost: 0 });
  await type("Plan a week in Lisbon");
  await enter();
  assert.equal(plans[1].goal, "Plan a week in Lisbon");
  await press("Stop");
});

test("a plan names the chat, unless you've named it yourself", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights"));
  await type("Cheaper");
  await enter();
  await answer(plan("Lisbon for less", "Find a bus"));
  assert.equal(chats.getList()[0].title, "Lisbon for less");
  chats.set((list) => list.map((c, i) => (i ? c : { ...c, title: "Our summer" })));
  await type("And the food");
  await enter();
  await answer(plan("Lisbon to eat", "Find food"));
  assert.equal(chats.getList()[0].title, "Our summer");
});

test("an older plan can start without folding away an answer that came after it", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights"));
  // Before you could change a plan, what you wrote while it was being made was answered on its own.
  chats.set((list) => list.map((c, i) => (i ? c : { ...c, messages: [...c.messages, { id: "q", role: "user", content: "Is it hot in May?" }, { id: "a", role: "assistant", agentId: "blip", content: "Warm.", at: 1 }] })));
  await settle();
  assert.equal(box().props.placeholder, "Ask a follow-up");
  await press("Start");
  assert.equal(starts.length, 1);
  assert.deepEqual(live().map((m) => m.trip?.state ?? m.content), ["Plan a week in Lisbon", "going", "Is it hot in May?", "Warm."]);
});

test("a plan too long to send along is left out, so the words still go", async () => {
  await job("x".repeat(GOAL_MAX - 300));
  await answer(plan("Long", "y".repeat(590)));
  await type("Shorter");
  await enter();
  assert.ok(plans[1].goal.length <= GOAL_MAX);
  assert.match(plans[1].goal, /- Shorter$/);
  assert.doesNotMatch(plans[1].goal, /yyy/);
  await press("Stop");
});

test("a job under way is told a step at a time", async () => {
  await job("Plan a week in Lisbon");
  await answer(plan("Lisbon week", "Find flights", "Write it up"));
  await press("Start");
  assert.deepEqual(told(), ["The job has started."]);
  const hears = async (more, says) => {
    events = [...events, ...more];
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    assert.deepEqual(told(), [says]);
  };
  await hears([{ k: "go", i: 0, cap: 1, fresh: true }], "The job has started.");
  await hears([{ k: "t", t: "Two flights.", cost: 0.1 }, { k: "end", i: 0, end: "done", cost: 0.1 }], "Step 1 of 2 is done.");
  await hears([{ k: "go", i: 1, cap: 1, fresh: true }, { k: "end", i: 1, end: "limit", cost: 0.2 }], "The job needs you. It has reached your $1.00 limit.");
  await hears([{ k: "go", i: 1, cap: 2, fresh: true }, { k: "t", t: "Fly on Monday.", cost: 0.1 }, { k: "end", i: 1, end: "done", cost: 0.1 }, { k: "over", how: "done" }], "The job is finished.");
  assert.deepEqual(byClass("by-name"), ["Finished"]);
  events = [];
  await press("Redo this step");
  await press("Redo it", "last");
  assert.equal(starts.length, 2);
  assert.deepEqual(told(), ["The job has started."]);
  await hears([{ k: "go", i: 0, cap: 1, fresh: true }, { k: "over", how: "stopped" }], "The job has stopped.");
  await press("Carry on");
  assert.deepEqual(told(), ["The job is under way again."]);
});
