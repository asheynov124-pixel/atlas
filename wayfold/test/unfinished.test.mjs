import test from "node:test";
import assert from "node:assert/strict";

// What is left on the device when the app closed while three takes were still being written.
const part = (agentId, content, extra) => ({ agentId, content, done: true, ...extra });
const chat = {
  id: "c",
  rootId: "c",
  title: "Tea or coffee?",
  agentId: "blip",
  model: "sonnet",
  dim: 1,
  createdAt: 1,
  updatedAt: 1,
  messages: [
    { id: "1", role: "user", content: "Tea or coffee?" },
    { id: "2", role: "assistant", content: "", streaming: false, council: [part("voss", "Tea.", { cost: 0.1 }), part("quill", "Cof"), part("milo", "")] },
  ],
};
// And one closed while an app was still being built: the first version is whole, the second was under way.
const app = (text) => ({ files: [{ path: "index.html", text: `<!doctype html><title>Tip jar</title><p>${text}` }] });
const build = {
  ...chat,
  id: "b",
  rootId: "b",
  title: "Make a tip jar",
  agentId: "chassis",
  messages: [
    { id: "3", role: "user", content: "Make a tip jar" },
    { id: "4", role: "assistant", agentId: "chassis", content: "It works.", did: [{ k: "wrote", at: 1, path: "index.html", lines: 1 }], build: app("One") },
    { id: "5", role: "user", content: "Make it bigger" },
    { id: "6", role: "assistant", agentId: "chassis", content: "", streaming: true, did: [{ k: "edited", at: 1, path: "index.html", add: 1, del: 1, diff: "-One\n+Two" }], build: app("Two") },
  ],
};
const saved = new Map([["wf_chats_v1", JSON.stringify([chat, build])]]);
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) };
const { byClass, press, settle } = await import("./helpers/screen.mjs");

test("three takes: cards that were never finished say so", async () => {
  await press("Tea or coffee?");
  await settle();
  assert.deepEqual(byClass("note"), ["Unfinished.", "Unfinished."]);
});

test("a build that was cut off keeps what it had made, marked as unfinished", async () => {
  await press("Make a tip jar");
  await settle();
  const { versionsOf } = await import("../src/lib/apps.ts");
  const { chats } = await import("../src/lib/vault.ts");
  const { messages } = chats.getList().find((c) => c.id === "b");
  assert.deepEqual([...versionsOf(messages).values()], [1, 2]);
  assert.deepEqual(messages.map((m) => m.build?.rough), [undefined, undefined, undefined, true]);
  assert.equal(messages[3].streaming, false);
});
