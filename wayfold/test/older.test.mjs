import test from "node:test";
import assert from "node:assert/strict";

// An app with two versions. The second was cut off, and a later answer tested it and found that it works.
const app = (text) => [{ path: "index.html", text: `<!doctype html><title>Tip jar</title><p>${text}` }];
const user = (id, content) => ({ id, role: "user", content });
const made = (id, text, rough) => ({ id, role: "assistant", agentId: "chassis", model: "opus", content: "Done.", build: { files: app(text), ...(rough ? { rough } : {}) } });
const chat = { id: "a", rootId: "a", title: "Make a tip jar", agentId: "chassis", model: "opus", dim: 1, createdAt: 1, updatedAt: 1 };
const messages = [user("1", "Make a tip jar"), made("2", "One"), user("3", "Make it bigger"), made("4", "Two", true)];
const saved = new Map([["wf_chats_v1", JSON.stringify([{ ...chat, messages: [...messages, user("5", "Does it work?"), made("6", "Two")] }, { ...chat, id: "b", rootId: "b", title: "Cut off", messages }])]]);
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) };
const { all, box, button, byClass, enter, press, requests, settle, type } = await import("./helpers/screen.mjs");

const versions = () => byClass("row-text").filter((t) => /^Version \d/.test(t));
async function open(title) {
  await press("New chat");
  requests.length = 0;
  await press(title);
}
async function pick(name) {
  await press("More");
  await press("Versions", "last");
  await press(name, "last");
}
async function ask(text) {
  await type(text);
  await enter();
  return requests.at(-1).body.build;
}

test("a version isn't unfinished once an answer has tested it and found it works", async () => {
  for (const [title, unfinished] of [["Make a tip jar", false], ["Cut off", true]]) {
    await open(title);
    await press("More");
    await press("Versions", "last");
    const [second] = versions();
    assert.ok(second.startsWith("Version 2"), second);
    assert.equal(/unfinished/i.test(second), unfinished, title);
    assert.ok(second.includes("Make it bigger"), "with what you asked for");
    await press("Close", "last");
  }
});

test("what you ask for is done to the version you're looking at", async () => {
  await open("Make a tip jar");
  assert.equal(box().props.placeholder, "Say what to change");
  await pick("Version 1");
  assert.equal(box().props.placeholder, "Say what to change in version 1");
  const build = await ask("Make it red");
  assert.deepEqual([build.files, build.version, build.latest], [app("One"), 1, 2]);
  requests.at(-1).finish({ t: "It is red." }, { done: true, cost: 0 });
  await settle();
  // Nothing new was made, so you are still looking at that one. The newest is a press away.
  assert.equal(box().props.placeholder, "Say what to change in version 1");
  await pick("Version 2");
  const next = await ask("Make it blue");
  assert.deepEqual([next.files, next.version, next.latest], [app("Two"), 2, undefined]);
  requests.at(-1).finish({ t: "It is blue." }, { done: true, cost: 0 });
  await settle();
});

test("a message that waits keeps to the version you were looking at when you wrote it", async () => {
  await open("Make a tip jar");
  const first = (await ask("Hello?"), requests.at(-1));
  await pick("Version 1");
  await type("Make it green");
  await enter();
  first.finish({ t: "Hello." }, { done: true, cost: 0 });
  await settle();
  assert.deepEqual([requests.at(-1).body.build.version, requests.at(-1).body.build.files], [1, app("One")]);
  requests.at(-1).finish({ t: "Green." }, { done: true, cost: 0 });
  await settle();
});

test("a newer version shows by itself, whichever one you were looking at", async () => {
  await open("Cut off");
  await pick("Version 1");
  assert.equal(box().props.placeholder, "Say what to change in version 1");
  const { chats } = await import("../src/lib/vault.ts");
  chats.set((list) => list.map((c) => (c.id === "b" ? { ...c, messages: [...c.messages, user("7", "Make it tall"), { ...made("8", "Three"), at: 1 }] } : c)));
  await settle();
  assert.equal(box().props.placeholder, "Say what to change");
});
