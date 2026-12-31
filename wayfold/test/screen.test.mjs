import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TANK_KEY, all, box, button, byClass, enter, press, requests, settle, type } from "./helpers/screen.mjs";

const spent = () => JSON.parse(localStorage.getItem(TANK_KEY) ?? '{"spent":0}').spent;
const FORK = "Copy this chat from here";
const MORE = "Add to your message";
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
  assert.deepEqual(byClass("prose"), ["Hi there."]);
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
  const { chats } = await import("../src/lib/vault.ts");
  assert.equal(chats.getList()[0].messages.at(-1).thinking, "Let me see."); // too short a thought to show, but not lost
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
  await press(MORE);
  await press("Three takes", "last");
  assert.equal(requests.length, 3);
  requests[0].finish({ t: "Whole.", spent: 0.1 }, { done: true, cost: 0.1 });
  requests[1].finish({ t: "Half", spent: 0.1 });
  requests[2].finish({ t: "Long", spent: 0.1 }, { done: true, cost: 0.1, note: "The reply hit its length limit. Ask to continue." });
  await settle();
  assert.deepEqual(byClass("note"), ["This reply was cut off before it finished.", "The reply hit its length limit. Ask to continue."]);
  assert.ok(Math.abs(spent() - 0.3) < 1e-9);
  requests[3].finish({ t: "This one." }, { done: true, cost: 0.05 }); // the verdict counts too
  await settle();
  assert.ok(Math.abs(spent() - 0.35) < 1e-9);
});

test("three takes under an answer asks your last question again, as often as you like", async () => {
  (await ask("Tea or coffee?")).finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  for (let i = 0; i < 2; i++) {
    requests.length = 0;
    await press("Another way", "last");
    await press("Three takes", "last");
    assert.equal(requests.length, 3);
    for (const r of requests) {
      assert.deepEqual(r.body.messages, [{ role: "user", content: "Tea or coffee?" }]);
      r.finish({ t: "Mine." }, { done: true, cost: 0 });
    }
    await settle();
    assert.equal(requests.length, 4);
    requests[3].finish({ t: "Drink tea.\n\nIt settles it." }, { done: true, cost: 0 });
    await settle();
  }
  // The earlier answers are all still there: one, then twice three takes and a verdict.
  assert.equal(byClass("prose").length, 9);
});

test("nothing else starts while a copy is opening", async () => {
  (await ask("Tea or coffee?")).finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  requests.length = 0;
  await type("and milk?");
  await press("Another way");
  const { onClick: again } = button(FORK).props;
  await press("Another angle");
  await enter();
  again();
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
  assert.equal(byClass("fine").filter((t) => t.startsWith("Copy 2.")).length, 1);
  await enter();
  assert.equal(requests.length, 2, "and then you can send it");
  requests[1].finish({ done: true, cost: 0 });
  await settle();
});

test("copying a chat twice makes one copy", async () => {
  (await ask("Copy me")).finish({ t: "Done." }, { done: true, cost: 0 });
  await settle();
  const chats = () => byClass("chatrow").filter((t) => t.includes("Copy me")).length;
  await press("Another way");
  const { onClick } = button(FORK).props;
  onClick();
  onClick();
  await wait(1000);
  await settle();
  assert.equal(chats(), 2);
});

test("what you write while an answer is on its way goes when it's done", async () => {
  const first = await ask("Tea or coffee?");
  first.say({ t: "Te" });
  await settle();
  await type("With milk?");
  await enter();
  await type("Or lemon?");
  await enter();
  assert.equal(requests.length, 1, "one answer at a time");
  assert.equal(box().props.value, "");
  first.finish({ t: "a." }, { done: true, cost: 0 });
  await settle();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].body.messages.map((m) => m.content), ["Tea or coffee?", "Tea.", "With milk?\n\nOr lemon?"]);
  requests[1].finish({ t: "Neither." }, { done: true, cost: 0 });
  await settle();
  assert.equal(requests.length, 2);
});

test("if that answer is stopped or fails, your words come back to the box", async () => {
  for (const end of [() => press("Stop"), () => requests[0].drop()]) {
    await press("New chat");
    requests.length = 0;
    (await ask("Tea or coffee?")).say({ t: "Te" });
    await settle();
    await type("With milk?");
    await enter();
    await end();
    await settle();
    assert.equal(requests.length, 1);
    assert.equal(box().props.value, "With milk?");
    await type("");
  }
});

test("it goes even if you've moved on to another page, and to the chat you wrote it in", async () => {
  const first = await ask("Tea or coffee?");
  await type("With milk?");
  await enter();
  await press("New chat");
  assert.equal(box().props.value, "");
  first.finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].body.messages.map((m) => m.content), ["Tea or coffee?", "Tea.", "With milk?"]);
  requests[1].finish({ t: "Yes." }, { done: true, cost: 0 });
  await settle();
  assert.ok(byClass("chatrow").some((t) => t.includes("Yes.")));
});

test("the day starts from zero again, without a reload", async (t) => {
  (await ask("hello")).finish({ t: "Hi." }, { done: true, cost: 2.5 });
  await settle();
  await press("New chat");
  assert.ok(!byClass("home").join().includes("$")); // no money on the front page: it's in the menu
  await press("Menu");
  assert.ok(button("Spending$2.50 today"));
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
  assert.ok(button("Spending$0.00 today"));
  await press("Close", "last");
});

test("the daily limit pauses the next message, keeps what you typed, and can be lifted for today", async () => {
  (await ask("hello")).finish({ t: "Hi." }, { done: true, cost: 6 });
  await settle();
  requests.length = 0;
  await type("one more");
  await enter();
  assert.equal(requests.length, 0);
  assert.equal(box().props.value, "one more");
  await press("Allow $5.00 more today");
  await enter();
  assert.equal(requests.length, 1);
  requests[0].finish({ t: "Yes?" }, { done: true, cost: 5 });
  await settle();
  // Another way is held back too.
  await press("Another way", "last");
  await press("Three takes", "last");
  assert.equal(requests.length, 1);
  assert.ok(button("Allow $5.00 more today"));
});

test("asking for another kind of help adds their answer to the same chat", async () => {
  (await ask("Tea or coffee?")).finish({ agent: "blip", model: "haiku" }, { t: "Tea." }, { done: true, cost: 0 });
  await settle();
  await press("Another way");
  await press("Ask for another kind of help");
  await press("Second opinion", "last");
  const { body } = requests.at(-1);
  assert.deepEqual([body.agentId, body.mode], ["milo", "second"]);
  assert.deepEqual(body.messages.map((m) => m.content), ["Tea or coffee?", "Tea.", "Same question, for Second opinion."]);
  requests.at(-1).finish({ t: "Coffee." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("prose"), ["Tea.", "Coffee."]);
});

test("an idea fills the box and picks the kind of help, and isn't sent until its blanks are filled", async () => {
  await press("Second opinion");
  await press("Talk me out of it");
  assert.match(box().props.value, /^I’m about to \[the plan\]\./);
  await enter();
  assert.equal(requests.length, 0);
  assert.match(byClass("toast")[0], /Fill in “the plan” first/);
  const { body } = await ask("I’m about to buy a boat. Talk me out of it.");
  assert.equal(body.agentId, "milo");
  requests.at(-1).finish({ t: "Don’t." }, { done: true, cost: 0 });
  await settle();
  // What people ask next is a press away, and goes as a message of yours.
  await press("What should I do first?");
  assert.deepEqual(requests.at(-1).body.messages.at(-1), { role: "user", content: "What should I do first?" });
  requests.at(-1).finish({ t: "Wait a week." }, { done: true, cost: 0 });
  await settle();
});

test("an idea never costs you your own words, and leaves no trace once it's gone", async () => {
  requests.length = 0;
  await press("New chat");
  // Brackets in a message of your own hold nothing back.
  (await ask("Improve this: Hi [name], see you on [date].")).finish({ t: "Done." }, { done: true, cost: 0 });
  await settle();
  await press("New chat");
  await type("My landlord hasn’t fixed the heat");
  await press("Second opinion");
  await press("Talk me out of it");
  await press("Undo");
  assert.equal(box().props.value, "My landlord hasn’t fixed the heat");
  // Three takes from the menu waits for the blank as well.
  await press("Talk me out of it");
  requests.length = 0;
  await press("Add to your message");
  await press("Three takes", "last");
  assert.equal(requests.length, 0);
  assert.match(box().props.value, /\[the plan\]/);
  await type("");
});

test("another way under an older answer leaves this chat as it is", async () => {
  (await ask("First?")).finish({ t: "One." }, { done: true, cost: 0 });
  await settle();
  (await ask("Second?")).finish({ t: "Two." }, { done: true, cost: 0 });
  await settle();
  requests.length = 0;
  await press("Another way");
  await press("Three takes", "last");
  await wait(400);
  await settle();
  assert.equal(requests.length, 3);
  for (const r of requests) {
    assert.deepEqual(r.body.messages, [{ role: "user", content: "First?" }]);
    r.finish({ t: "Mine." }, { done: true, cost: 0 });
  }
  await settle();
  requests[3].finish({ t: "Mine wins." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("prose"), ["One.", "Mine.", "Mine.", "Mine."]);
  await press("2 copies");
  await press("The original");
  assert.deepEqual(byClass("prose"), ["One.", "Two."]);
});

test("retry answers again in place, and the first answer can come back", async () => {
  (await ask("Tea or coffee?")).finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  await press("Retry");
  assert.deepEqual(requests.at(-1).body.messages, [{ role: "user", content: "Tea or coffee?" }]);
  requests.at(-1).finish({ t: "Coffee." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("prose"), ["Coffee."]);
  await press("Earlier version");
  assert.deepEqual(byClass("prose"), ["Tea.", "Coffee."]);
  await press("Go back to this version");
  assert.deepEqual(byClass("prose"), ["Tea."]);
});

test("a reply that failed can be tried again", async () => {
  (await ask("hello")).drop();
  await settle();
  await press("Retry");
  requests.at(-1).finish({ t: "Hi." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("err"), []);
  assert.deepEqual(byClass("prose"), ["Hi."]);
});

test("changing a message asks again from there", async () => {
  (await ask("Tea or cofee?")).finish({ t: "Tea." }, { done: true, cost: 0 });
  await settle();
  (await ask("Why?")).finish({ t: "Because." }, { done: true, cost: 0 });
  await settle();
  await press("Change this message");
  all((n) => n.props?.["aria-label"] === "Change your message")[0].props.onChange({ target: { value: "Tea or coffee?" } });
  await settle();
  all((n) => n.props?.className === "q-edit")[0].props.onSubmit({ preventDefault() {} });
  await settle();
  assert.deepEqual(requests.at(-1).body.messages, [{ role: "user", content: "Tea or coffee?" }]);
  requests.at(-1).finish({ t: "Coffee." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("prose"), ["Coffee."]);
});

test("a note is saved only when you say so", async () => {
  (await ask("Remember I'm vegetarian")).finish({ t: "Suggested.\n<remember>Is vegetarian.</remember>" }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("prose"), ["Suggested."]);
  assert.equal(localStorage.getItem("wf_you_v1"), null);
  await press("Add", "last");
  assert.match(localStorage.getItem("wf_you_v1"), /Is vegetarian/);
  assert.deepEqual(byClass("memo"), []);
  (await ask("Dinner?")).finish({ t: "Lentils." }, { done: true, cost: 0 });
  await settle();
  assert.equal(requests.at(-1).body.you.notes, "Is vegetarian.");
  localStorage.removeItem("wf_you_v1");
});

const threeTakes = async (question) => {
  (await ask(question)).finish({ t: "Hm." }, { done: true, cost: 0 });
  await settle();
  requests.length = 0;
  await press("Another way", "last");
  await press("Three takes", "last");
};

test("a verdict is asked for once, from the takes that came through, and goes along with a follow-up", async () => {
  await threeTakes("Rent or buy?");
  requests[0].finish({ t: "Rent." }, { done: true, cost: 0 });
  requests[1].finish({ t: "Buy." }, { done: true, cost: 0 });
  requests[2].drop();
  await settle();
  assert.equal(requests.length, 4);
  assert.equal(requests[3].body.mode, "verdict");
  assert.match(requests[3].body.messages.at(-2).content, /Rent\.[\s\S]*Buy\./);
  requests[3].finish({ t: "Rent for now.\n\nIt keeps you free." }, { done: true, cost: 0 });
  await settle();
  assert.equal(all((n) => n.type === "h4" && n.props.children === "Rent for now.").length, 1);
  (await ask("Why?")).finish({ t: "Because." }, { done: true, cost: 0 });
  await settle();
  assert.match(requests.at(-1).body.messages.at(-2).content, /\*\*Verdict:\*\* Rent for now\./);
});

test("with only one take there's nothing to weigh, so no verdict is bought", async () => {
  await threeTakes("Rent or buy?");
  requests[0].finish({ t: "Rent." }, { done: true, cost: 0 });
  requests[1].drop();
  requests[2].drop();
  await settle();
  assert.equal(requests.length, 3);
});

test("three takes can be chosen before you've typed anything", async () => {
  await press(MORE);
  assert.ok(!button("Three takes", "last").props.disabled);
  await press("Three takes", "last");
  assert.equal(requests.length, 0);
  await ask("Rent or buy?");
  assert.deepEqual(requests.map((r) => r.body.mode), ["council", "council", "council"]);
  for (const r of requests.slice(0, 3)) r.drop();
  await settle();
  // Only that one question: the next goes to one of them again.
  requests.length = 0;
  (await ask("And parking?")).finish({ t: "Street." }, { done: true, cost: 0 });
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.mode, undefined);
});

test("two screens each hold a chat and answer at the same time", async (t) => {
  t.after(async () => {
    window.innerWidth = 390;
    window.dispatchEvent(new Event("resize"));
    while (button("Close this screen")) await press("Close this screen", "last");
  });
  window.innerWidth = 1180;
  window.dispatchEvent(new Event("resize"));
  await settle();
  const boxes = () => all((n) => n.type === "textarea");
  const say = async (n, text) => {
    boxes()[n].props.onChange({ target: { value: text } });
    await settle();
    boxes()[n].props.onKeyDown({ key: "Enter", nativeEvent: {}, preventDefault() {} });
    await settle();
    return requests.at(-1);
  };
  await press("Side by side");
  assert.equal(boxes().length, 2);
  assert.equal(button("Side by side"), undefined, "an iPad has room for two");
  const one = await say(0, "Left?");
  const two = await say(1, "Right?");
  assert.equal(requests.length, 2, "the second didn't wait for the first");
  assert.equal(byClass("stop-it").length, 2);
  two.finish({ t: "To the right." }, { done: true, cost: 0 });
  await settle();
  one.finish({ t: "To the left." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual(byClass("prose"), ["To the left.", "To the right."]);
});

test("closing a screen keeps its reply coming, and gives back what you hadn't sent", async (t) => {
  t.after(async () => {
    window.innerWidth = 390;
    window.dispatchEvent(new Event("resize"));
    while (button("Close this screen")) await press("Close this screen", "last");
  });
  window.innerWidth = 1180;
  window.dispatchEvent(new Event("resize"));
  await settle();
  const r = await ask("Long one?");
  await press("Side by side");
  all((n) => n.type === "textarea")[1].props.onChange({ target: { value: "half a thought" } });
  await settle();
  await press("Close this screen", "last");
  assert.equal(all((n) => n.type === "textarea").length, 1);
  await press("Undo");
  assert.equal(all((n) => n.type === "textarea")[1].props.value, "half a thought");
  await press("Close this screen");
  assert.ok(!r.stopped);
  r.finish({ t: "Done at last." }, { done: true, cost: 0 });
  await settle();
  assert.match(JSON.stringify(all((n) => n.props?.className?.startsWith?.("chatrow")).map((n) => n.props.children)), /Done at last/);
});
