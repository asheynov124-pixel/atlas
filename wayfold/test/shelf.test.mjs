import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { allApps, appOf, colorOf } = await import("../src/lib/apps.ts");
const { hashOf, parseHash } = await import("../src/lib/route.ts");

const app = (title, css = "") => [{ path: "index.html", text: `<!doctype html><html><head><title>${title}</title></head><body></body></html>` }, { path: "styles.css", text: css }];
const built = (id, files, more) => ({ id, role: "assistant", agentId: "chassis", content: "Done.", at: 10, build: { files }, ...more });
const chat = (id, messages, more) => ({ id, rootId: id, title: id, agentId: "chassis", model: "sonnet", dim: 1, createdAt: 1, updatedAt: 1, messages, ...more });

test("every chat that made an app has it on the shelf once, as it is now, newest change first", () => {
  const old = { id: "o", role: "assistant", content: "Here:\n```html\n<!doctype html><html><head><title>Old one</title></head></html>\n```", at: 5 };
  const chats = [
    chat("a", [built("a1", app("First")), built("a2", app("First, better"), { at: 20 })]),
    chat("b", [old]),
    chat("c", [{ id: "c1", role: "assistant", content: "Just words." }]),
    chat("d", [built("d1", [{ path: "sum.py", text: "print(1)" }])]),
    chat("e", [built("e1", app("Being built"), { streaming: true })]),
    chat("f", [built("f1", app("Cut off"), { at: 30, build: { files: app("Cut off"), rough: true } })]),
    chat("g", [built("g1", app("Replaced"), { old: true, oldAt: 3, oldAfter: "" })]),
  ];
  assert.deepEqual(allApps(chats).map((a) => [a.chatId, a.title, !!a.rough]), [["f", "Cut off", true], ["a", "First, better", false], ["b", "Old one", false]]);
  assert.equal(appOf(chats[2]), null);
});

test("a copy of a chat is on the shelf only once it has changed the app", () => {
  const first = built("a1", app("Log"));
  const a = chat("a", [first]);
  const copy = chat("b", [first], { rootId: "a", dim: 2, updatedAt: 2 });
  assert.deepEqual(allApps([a, copy]).map((x) => x.chatId), ["b"]);
  assert.deepEqual(allApps([a, { ...copy, messages: [first, built("b2", app("Log with dates"), { at: 11 })] }]).map((x) => x.title), ["Log with dates", "Log"]);
  assert.equal(allApps([a, chat("c", [first])]).length, 2, "the same files in another chat are another app, with its own data");
});

test("an app's colour is the one it uses most, dark enough for white letters", () => {
  assert.equal(colorOf(app("x", "a{color:#0b7285}b{color:#b3261e}i{color:#0B7285}")), "hsl(189 85% 28%)");
  assert.equal(colorOf(app("x", "a{color:#fff;background:#333}")), undefined);
  assert.match(colorOf(app("x", "a{color:#ffcc00}")) ?? "", /^hsl\(48 100% (1\d|2\d)%\)$/);
  assert.equal(colorOf(app("x", "a{color:rgb(179, 38, 30)}")), colorOf(app("x", "a{color:#b3261e}")));
  assert.equal(colorOf(app("x", "a{color:rgb(var(--x))}b{color:hsl(var(--y))}")), undefined);
});

test("the shelf and each app have an address", () => {
  for (const r of [{ view: "apps" }, { view: "app", id: "ab12" }, { view: "chat", id: "ab12" }, { view: "kept" }, { view: "home" }]) assert.deepEqual(parseHash(hashOf(r)), r);
});
