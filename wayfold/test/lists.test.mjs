import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { findChats, groupChats, roadsOf, snippetOf } = await import("../src/lib/lists.ts");
const { hashOf, hashOfAll, parseAll, parseHash, roomFor } = await import("../src/lib/route.ts");

const NOW = new Date(2026, 11, 25, 12).getTime();
const DAY = 24 * 3600_000;
const chat = (id, texts, x = {}) => ({ id, rootId: id, title: id, agentId: "blip", model: "sonnet", dim: 1, createdAt: NOW, updatedAt: NOW, messages: texts.map((content, i) => ({ id: id + i, role: i % 2 ? "assistant" : "user", content })), ...x });

test("finds a chat by any words in it, in any order and case", () => {
  const list = [chat("Dinner", ["What can I cook?", "Chickpeas with **spinach**."]), chat("Car", ["Lease or buy?", "Buy it."])];
  assert.deepEqual(findChats(list, "SPINACH cook").map((h) => h.chat.id), ["Dinner"]);
  assert.deepEqual(findChats(list, "car").map((h) => h.chat.id), ["Car"]);
  assert.deepEqual(findChats(list, "zebra"), []);
  assert.equal(findChats(list, "   ").length, 2);
});

test("finds words inside three takes, and shows the words around a match", () => {
  const c = chat("Takes", ["Which?"]);
  c.messages.push({ id: "x", role: "assistant", content: "", council: [{ agentId: "milo", content: `${"padding ".repeat(30)}the warranty matters most${" padding".repeat(30)}`, done: true }] });
  const [hit] = findChats([c], "warranty");
  assert.match(hit.snippet, /warranty matters/);
  assert.ok(hit.snippet.length < 130);
});

test("accents don't get in the way", () => {
  assert.equal(findChats([chat("Trip", ["Montréal by train"])], "montreal").length, 1);
});

test("groups pinned first, then by day, newest first, and leaves out empty groups", () => {
  const list = [chat("old", [], { updatedAt: NOW - 30 * DAY }), chat("today", []), chat("pin", [], { pinned: true, updatedAt: NOW - 90 * DAY }), chat("week", [], { updatedAt: NOW - 3 * DAY }), chat("today2", [], { updatedAt: NOW + 5 })];
  assert.deepEqual(groupChats(list, NOW).map((g) => [g.name, g.chats.map((c) => c.id)]), [
    ["Pinned", ["pin"]],
    ["Today", ["today2", "today"]],
    ["This week", ["week"]],
    ["Earlier", ["old"]],
  ]);
});

test("a chat's line says something useful, without Markdown marks", () => {
  assert.equal(snippetOf(chat("a", ["Hi", "# Title\n\n**Buy** it."])), "Title Buy it.");
  assert.equal(snippetOf(chat("a", ["Just asked"])), "Just asked");
  assert.equal(snippetOf(chat("a", [])), "");
});

test("roads of one chat come in order, each with what it asked last", () => {
  const one = chat("a", ["Close?", "No."]);
  const two = chat("b", ["Close?", "No.", "Who leads?"], { rootId: "a", dim: 2 });
  const other = chat("c", ["Else"]);
  assert.deepEqual(roadsOf(one, [two, other, one]).map((r) => [r.chat.id, r.asked]), [["a", "Close?"], ["b", "Who leads?"]]);
  assert.equal(roadsOf(other, [one, other]).length, 1);
});

test("page addresses go both ways, and nonsense goes home", () => {
  for (const r of [{ view: "home" }, { view: "chats" }, { view: "kept" }, { view: "chat", id: "ab12cd34" }]) assert.deepEqual(parseHash(hashOf(r)), r);
  for (const h of ["", "#", "#/nope", "#/c/", "#/c/a%20b", "javascript:1"]) assert.deepEqual(parseHash(h), { view: "home" });
});

test("screens side by side survive a reload, and old links still work", () => {
  const three = [{ view: "chat", id: "ab12" }, { view: "home" }, { view: "kept" }];
  assert.deepEqual(parseAll(hashOfAll(three)), three);
  assert.equal(hashOfAll([{ view: "chat", id: "ab12" }]), "#/c/ab12");
  assert.deepEqual(parseAll("#/c/ab12"), [{ view: "chat", id: "ab12" }]);
  assert.deepEqual(parseAll(""), [{ view: "home" }]);
  assert.equal(parseAll("#/~/~/~/~/").length, 3);
});

test("how many screens fit: phones 1, iPads 2, MacBooks 3", () => {
  for (const [width, n] of [[390, 1], [744, 2], [820, 2], [834, 2], [1024, 2], [1180, 2], [1280, 2], [1440, 3], [1728, 3]]) assert.equal(roomFor(width), n, String(width));
});
