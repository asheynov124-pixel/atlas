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
const saved = new Map([["wf_chats_v1", JSON.stringify([chat])]]);
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) };
const { byClass, press, settle } = await import("./helpers/screen.mjs");

test("three takes: cards that were never finished say so", async () => {
  await press("Tea or coffee?");
  await settle();
  assert.deepEqual(byClass("note"), ["Unfinished.", "Unfinished."]);
});
