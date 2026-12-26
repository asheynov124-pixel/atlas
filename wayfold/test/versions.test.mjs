import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { bringBack, current, replaceFrom, toApiMessages, versionsAfter } = await import("../src/lib/store.ts");
const { mergeChat } = await import("../src/lib/merge.ts");
const { splitRemember, withNote } = await import("../src/lib/you.ts");

const m = (id, role = id[0] === "q" ? "user" : "assistant") => ({ id, role, content: id });
const ids = (list) => current(list).map((x) => x.id).join(" ");
const chat = (messages, updatedAt = 1) => ({ id: "c", rootId: "c", title: "t", agentId: "blip", model: "haiku", dim: 1, createdAt: 1, updatedAt, messages });

test("an edit sets aside what followed, and you can go back and forth", () => {
  const first = [m("q1"), m("a1"), m("q2"), m("a2")];
  const edited = [...replaceFrom(first, "q1", 10), m("q1b"), m("a1b")];
  assert.equal(ids(edited), "q1b a1b");
  const back = bringBack(edited, 10, 20);
  assert.equal(ids(back), "q1 a1 q2 a2");
  assert.equal(ids(bringBack(back, 20, 30)), "q1b a1b");
  assert.equal(first.some((x) => x.old), false, "the original list isn't changed");
});

test("a retry inside an edited chat keeps its own earlier answer", () => {
  let list = [...replaceFrom([m("q1"), m("a1")], "a1", 10), m("a1x")]; // retry
  list = [...replaceFrom(list, "q1", 20), m("q1b"), m("a1b")]; // then edit the question
  assert.equal(ids(list), "q1b a1b");
  list = bringBack(list, 20, 30);
  assert.equal(ids(list), "q1 a1x");
  assert.equal(ids(bringBack(list, 10, 40)), "q1 a1");
});

test("earlier versions show where they split off, and only on the version they belong to", () => {
  let list = [...replaceFrom([m("q1"), m("a1")], "a1", 10), m("a1x")];
  assert.deepEqual(versionsAfter(list, "q1").map((g) => g.map((x) => x.id)), [["a1"]]);
  list = [...replaceFrom(list, "a1x", 15), m("a1y")];
  assert.deepEqual(versionsAfter(list, "q1").map((g) => g.map((x) => x.id)), [["a1"], ["a1x"]]);
  list = [...replaceFrom(list, "q1", 20), m("q1b")];
  assert.deepEqual(versionsAfter(list, "").map((g) => g.map((x) => x.id)), [["q1", "a1y"]]);
  assert.deepEqual(versionsAfter(list, "q1b"), []);
});

test("only the version in use goes to Claude", () => {
  const list = [...replaceFrom([m("q1"), m("a1")], "q1", 10), m("q1b")];
  assert.deepEqual(toApiMessages(list, {}), [{ role: "user", content: "q1b" }]);
});

test("a message with only a file still counts", () => {
  const files = [{ id: "f", name: "menu.jpg", kind: "image", type: "image/jpeg", size: 1 }];
  assert.deepEqual(toApiMessages([{ id: "q", role: "user", content: "", files }], {}), [{ role: "user", content: "", files }]);
});

test("an edit survives another window saving its older copy", () => {
  const before = chat([m("q1"), m("a1")]);
  const mine = chat([...replaceFrom(before.messages, "q1", 10), m("q1b")], 10);
  assert.equal(ids(mergeChat(mine, { ...before, pinned: true }).messages), "q1b");
  assert.equal(ids(mergeChat(before, mine).messages), "q1b");
  // And going back isn't undone by a copy from before that.
  const back = chat(bringBack(mine.messages, 10, 20), 20);
  assert.equal(ids(mergeChat(back, mine).messages), "q1 a1");
});

test("a note to remember is taken out of the answer, even half written", () => {
  assert.deepEqual(splitRemember("Done.\n<remember>They like tea.</remember>\n"), { text: "Done.", remember: "They like tea." });
  for (const half of ["Done.\n<rem", "Done.\n<remember>They li", "Done.\n<remember>They like tea.</remem"]) assert.equal(splitRemember(half).text.trim(), "Done.");
  assert.equal(splitRemember("Use <remember>x</remember> tags like that.").text, "Use <remember>x</remember> tags like that.");
  assert.equal(splitRemember("5 < 6").text, "5 < 6");
});

test("notes don't repeat or overflow", () => {
  assert.equal(withNote({ notes: "Likes tea." }, "Vegetarian.").notes, "Likes tea.\nVegetarian.");
  assert.equal(withNote({ notes: "Likes tea." }, " Likes tea. "), null);
  assert.equal(withNote({ notes: "x".repeat(1999) }, "More."), null);
});
