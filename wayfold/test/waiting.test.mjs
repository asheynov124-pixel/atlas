import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TANK_KEY, all, box, button, byClass, enter, press, requests, settle, type } from "./helpers/screen.mjs";

// What you write while an answer is on its way, when there is more than one screen, or something gets in its way.

const { chats } = await import("../src/lib/vault.ts");
const boxes = () => all((n) => n.type === "textarea");
const values = () => boxes().map((b) => b.props.value);
const DONE = [{ t: "Yes." }, { done: true, cost: 0 }];

async function say(n, text) {
  boxes()[n].props.onChange({ target: { value: text } });
  await settle();
  boxes()[n].props.onKeyDown({ key: "Enter", nativeEvent: {}, preventDefault() {} });
  await settle();
  return requests.at(-1);
}
async function width(px) {
  window.innerWidth = px;
  window.dispatchEvent(new Event("resize"));
  await settle();
}
async function add(n, ...names) {
  const files = names.map((name) => new File(["Words"], name, { type: "text/plain" }));
  all((x) => x.type === "input" && x.props["aria-label"] === "Photo or file")[n].props.onChange({ target: { files, value: "" } });
  await settle();
}

beforeEach(async () => {
  while (button("Close this screen")) await press("Close this screen", "last");
  await width(390);
  localStorage.removeItem(TANK_KEY);
  await press("New chat");
  await type("");
  requests.length = 0;
});

test("with two screens a waiting message goes once, whichever screen it was written on", async () => {
  await width(1180);
  await press("Side by side");
  const r = await say(1, "Right?");
  await say(1, "And then?");
  assert.equal(requests.length, 1);
  r.finish(...DONE);
  await settle();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].body.messages.map((m) => m.content), ["Right?", "Yes.", "And then?"]);
  requests[1].finish(...DONE);
  await settle();
  assert.equal(requests.length, 2);
});

test("closing the screen it was written on doesn't lose it", async () => {
  await width(1180);
  await press("Side by side");
  const r = await say(1, "Right?");
  await say(1, "And then?");
  await press("Close this screen", "last");
  assert.equal(boxes().length, 1);
  r.finish(...DONE);
  await settle();
  assert.deepEqual(requests.at(-1).body.messages.map((m) => m.content), ["Right?", "Yes.", "And then?"]);
  requests.at(-1).finish(...DONE);
  await settle();
});

test("held back with its chat on no screen, it's in the box when you open that chat", async () => {
  await width(1180);
  await press("Side by side");
  const r = await say(1, "Which boat?");
  await say(1, "And then?");
  await press("Close this screen", "last");
  r.drop();
  await settle();
  assert.equal(requests.length, 1);
  assert.deepEqual(values(), [""], "not in another chat's box");
  await press("Which boat?");
  assert.deepEqual(values(), ["And then?"]);
  await type("");
});

test("a screen closed at the very moment its words come back doesn't take them along", async () => {
  await width(1180);
  for (let ticks = 0; ticks < 40; ticks++) {
    await press("Side by side");
    await say(1, `Boat ${ticks}?`);
    await say(1, "And then?");
    button("Stop").props.onClick();
    for (let i = 0; i < ticks; i++) await null;
    button("Close this screen", "last").props.onClick();
    await settle();
    const undo = button("Undo"); // it closed with them in its box
    if (undo) undo.props.onClick();
    else await press(`Boat ${ticks}?`);
    await settle();
    assert.equal(values().filter((v) => v === "And then?").length, 1, `closed ${ticks} ticks later`);
    if (button("Close this screen")) await press("Close this screen", "last");
    await press("New chat");
    await type("");
  }
});

test("stopping three takes gives back what was waiting", async () => {
  await press("Add to your message");
  await press("Three takes", "last");
  await say(0, "Rent or buy?");
  await say(0, "And parking?");
  await press("Stop");
  assert.equal(requests.length, 3);
  assert.equal(box().props.value, "And parking?");
  await type("");
});

test("three takes chosen while an answer is on its way are for the message that waits", async () => {
  const r = await say(0, "Hello?");
  await press("Add to your message");
  await press("Three takes", "last");
  await say(0, "Rent or buy?");
  assert.ok(byClass("chip").some((c) => c.startsWith("Goes next, to all three")));
  await press("Take it back");
  assert.equal(box().props.value, "Rent or buy?");
  assert.ok(byClass("chip").some((c) => c === "Three takes on this question"), "and taken back, they still are");
  await enter();
  r.finish(...DONE);
  await settle();
  assert.deepEqual(requests.slice(1).map((q) => q.body.mode), ["council", "council", "council"]);
  for (const q of requests.slice(1)) q.drop();
  await settle();
});

test("no file is dropped: a message that would hold too many stays in the box, and says so", async () => {
  const r = await say(0, "Hello?");
  await add(0, "1.txt", "2.txt", "3.txt");
  await say(0, "These");
  await add(0, "4.txt", "5.txt", "6.txt");
  await say(0, "And these");
  assert.equal(box().props.value, "And these");
  assert.ok(byClass("toast").some((t) => t.startsWith("Up to 5 files fit in one message.")));
  await press("Take it back");
  assert.equal(box().props.value, "These\n\nAnd these");
  assert.equal(all((n) => n.type === "button" && /^Remove \d\.txt/.test(n.props["aria-label"] ?? "")).length, 6);
  r.finish(...DONE);
  await settle();
  await enter();
  assert.equal(requests.length, 1, "six don't go, and none is cut off");
  await press("Add to your message");
  await press("Three takes", "last");
  assert.equal(requests.length, 1, "nor to all three");
  assert.equal(box().props.value, "These\n\nAnd these");
  await press("Remove 6.txt");
  await enter();
  assert.equal(requests.length, 2);
  assert.equal(chats.getList()[0].messages.at(-2).files.length, 5);
  requests[1].finish(...DONE);
  await settle();
});

test("when today's limit holds it back, it says why", async () => {
  const r = await say(0, "Hello?");
  await say(0, "And then?");
  r.finish({ t: "Yes." }, { done: true, cost: 50 });
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(box().props.value, "And then?");
  assert.ok(byClass("toast").some((t) => t.startsWith("Your next message is waiting: today’s limit was reached.")));
  await press("Open");
  assert.ok(button("Allow"));
  await press("Close");
  await type("");
});

test("whatever goes wrong inside, the answer ends, keeps what it had, and says so", async (t) => {
  t.mock.method(console, "error", () => {});
  const r = await say(0, "Hello?");
  r.say({ t: "Half an answer", spent: 0.2 });
  await settle();
  r.finish({ turn: {}, spent: 0.3 }); // work to do, with nothing in it
  await settle();
  assert.equal(byClass("stop-it").length, 0);
  const last = chats.getList()[0].messages.at(-1);
  assert.deepEqual([last.streaming, last.did[0].text], [false, "Half an answer"]);
  assert.deepEqual(byClass("note"), ["Something went wrong in Wayfold, so this stopped here. What was done so far is kept."]);
  assert.equal(JSON.parse(localStorage.getItem(TANK_KEY)).spent, 0.3);
});
