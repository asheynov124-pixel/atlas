import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TANK_KEY, all, box, button, byClass, enter, press, requests, settle, type } from "./helpers/screen.mjs";

const spent = () => JSON.parse(localStorage.getItem(TANK_KEY) ?? '{"spent":0}').spent;
const FORK = "Fork from here into a new dimension";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Start a new chat and ask something. Returns the request the app made. */
async function ask(text) {
  await type(text);
  await enter();
  return requests.at(-1);
}

beforeEach(async () => {
  localStorage.removeItem(TANK_KEY);
  await press("New chat");
  requests.length = 0;
});

test("a finished reply is shown and paid for", async () => {
  (await ask("hello")).finish({ t: "Hi there.", spent: 0.1 }, { done: true, cost: 0.25 });
  await settle();
  assert.deepEqual(byClass("px-prose"), ["Hi there."]);
  assert.deepEqual(byClass("note"), []);
  assert.equal(spent(), 0.25);
});

test("a stopped reply counts what it cost, and keeps the thinking already shown", async () => {
  const r = await ask("hello");
  r.say({ th: "Let me see.", spent: 0.05 }, { t: "The first half", spent: 0.2 });
  await settle();
  await press("Stop");
  assert.ok(r.stopped);
  assert.deepEqual(byClass("note"), ["Stopped."]);
  assert.equal(spent(), 0.2);
  await press("Show thinking");
  assert.deepEqual(byClass("thought"), ["Let me see."]);
});

test("a reply that breaks counts what it cost", async () => {
  (await ask("one")).drop();
  await settle();
  assert.equal(spent(), 0);
  let r = await ask("two");
  r.say({ t: "Half", spent: 0.2 });
  await settle();
  r.drop();
  await settle();
  assert.equal(spent(), 0.2);
  r = await ask("three");
  r.finish({ t: "Half", spent: 0.1 }, { error: "Too many requests right now.", cost: 0.3 });
  await settle();
  assert.equal(spent(), 0.5);
  assert.deepEqual(byClass("note"), ["The connection dropped.", "Too many requests right now."]);
});

test("a reply that ends early says so", async () => {
  (await ask("hello")).finish({ t: "The first half of the answer and then", spent: 0.2 });
  await settle();
  assert.deepEqual(byClass("note"), ["This reply was cut off before it finished."]);
  assert.equal(spent(), 0.2);
  (await ask("again")).finish();
  await settle();
  assert.deepEqual(byClass("err"), ["This reply was cut off before it finished."]);
});

test("three takes: a card that ends early says so, and counts", async () => {
  await type("which one?");
  await press("Portal");
  await press("Get three takes");
  assert.equal(requests.length, 3);
  requests[0].finish({ t: "Whole.", spent: 0.1 }, { done: true, cost: 0.1 });
  requests[1].finish({ t: "Half", spent: 0.1 });
  requests[2].finish({ t: "Long", spent: 0.1 }, { done: true, cost: 0.1, note: "The reply hit its length limit. Ask to continue." });
  await settle();
  assert.deepEqual(byClass("note"), ["This reply was cut off before it finished.", "The reply hit its length limit. Ask to continue."]);
  assert.ok(Math.abs(spent() - 0.3) < 1e-9);
});

test("three takes with an empty box answers your last question, as often as you like", async () => {
  (await ask("Tea or coffee?")).finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  for (let i = 0; i < 2; i++) {
    requests.length = 0;
    await press("Portal");
    await press("Get three takes");
    assert.equal(requests.length, 3);
    for (const r of requests) {
      assert.deepEqual(r.body.messages, [{ role: "user", content: "Tea or coffee?" }]);
      r.finish({ t: "Mine." }, { done: true, cost: 0 });
    }
    await settle();
  }
  // The earlier answers are all still there.
  assert.equal(byClass("px-prose").length, 7);
});

test("nothing else starts while a new dimension is opening", async () => {
  (await ask("Tea or coffee?")).finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  requests.length = 0;
  await type("and milk?");
  await press("Portal");
  await press("Random dimension");
  await enter();
  await press(FORK);
  assert.equal(requests.length, 0);
  assert.equal(box().props.value, "and milk?", "what you typed is still in the box");
  await wait(1000);
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.mode, "reroll");
  assert.ok(button("Stop"));
  requests[0].finish({ t: "Coffee." }, { done: true, cost: 0 });
  await settle();
  assert.ok(!button("Stop"));
  assert.equal(all((n) => n.props?.className === "dim-banner").length, 1);
  await enter();
  assert.equal(requests.length, 2, "and then you can send it");
  requests[1].finish({ done: true, cost: 0 });
  await settle();
});

test("pressing Fork twice makes one copy", async () => {
  (await ask("Copy me")).finish({ t: "Done." }, { done: true, cost: 0 });
  await settle();
  const chats = () => all((n) => n.props?.c?.title === "Copy me").length;
  const { onClick } = button(FORK).props;
  onClick();
  onClick();
  await wait(1000);
  await settle();
  assert.equal(chats(), 2);
});

test("the tank is full again the next day, without a reload", async (t) => {
  (await ask("hello")).finish({ t: "Hi." }, { done: true, cost: 2.5 });
  await settle();
  assert.match(byClass("fuel-head")[0], /50%/);
  // A day later the stored day no longer matches.
  const Real = Date;
  t.after(() => (globalThis.Date = Real));
  globalThis.Date = class extends Real {
    constructor(...a) {
      super(...(a.length ? a : [Real.now() + 24 * 3600_000]));
    }
    static now = () => Real.now() + 24 * 3600_000;
  };
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.match(byClass("fuel-head")[0], /100%/);
});

test("an empty tank doesn't read as if replies had stopped", async () => {
  (await ask("hello")).finish({ t: "Hi." }, { done: true, cost: 6 });
  await settle();
  assert.match(byClass("fuel-head")[0], /0%/);
  assert.match(byClass("fuel-note")[0], /not a limit/);
});
