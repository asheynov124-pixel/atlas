import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import "./helpers/load.mjs";

const { findApp, framePage, readSaved, versionsOf } = await import("../src/lib/apps.ts");
const page = (title) => `<!doctype html><html><head><title>${title}</title></head><body>Hi</body></html>`;
const answer = (title) => `Here it is.\n\n\`\`\`html\n${page(title)}\n\`\`\`\n\nNext: sounds.`;

test("finds a whole page in an answer, with the words around it", () => {
  const app = findApp(answer("Tip jar"));
  assert.equal(app.title, "Tip jar");
  assert.equal(app.before, "Here it is.");
  assert.equal(app.after, "Next: sounds.");
  assert.equal(app.code.trim(), page("Tip jar"));
  assert.ok(app.done);
});

test("a page still being written isn't done, and a snippet isn't an app", () => {
  assert.equal(findApp("Ok\n```html\n<!doctype html><html><title>Half").done, false);
  assert.equal(findApp("```html\n<div>Hi</div>\n```"), null);
  assert.equal(findApp("```js\nlet a = '<!doctype html>'\n```"), null);
  assert.equal(findApp("```html\n<div>Hi</div>\n```\n" + answer("Second")).title, "Second");
});

test("versions count up, and set-aside answers don't count", () => {
  const m = (id, content, more) => ({ id, role: "assistant", content, ...more });
  const v = versionsOf([m("a", answer("One")), m("b", "No app."), m("c", answer("Old"), { old: true }), m("d", answer("Two"))]);
  assert.deepEqual([...v], [["a", 1], ["d", 2]]);
});

test("the rules come before anything the app contains, and saved data can't break out", () => {
  const html = framePage(page("X"), { note: "</script><script>alert(1)</script>" });
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<script>"));
  assert.match(html, /default-src 'none'/);
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /alert\(1\)<\/script>/);
});

test("the stand-in for storage behaves like the real one and reports what's saved", () => {
  const html = framePage(page("X"), { best: "7" });
  const code = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
  const told = [];
  const window = {};
  vm.runInNewContext(code, { window, parent: { postMessage: (m) => told.push(m) }, setTimeout: (f) => f(), addEventListener() {} });
  const s = window.localStorage;
  assert.equal(s.getItem("best"), "7");
  assert.equal(s.getItem("none"), null);
  s.setItem("best", 9);
  s.name = "Sam";
  assert.equal(s.best, "9");
  assert.equal(s.length, 2);
  assert.deepEqual([...Object.keys(s)], ["best", "name"]);
  assert.equal(JSON.stringify(told.at(-1).saved), '{"best":"9","name":"Sam"}');
  delete s.name;
  assert.equal(s.getItem("name"), null);
  s.clear();
  assert.equal(s.length, 0);
  assert.equal(window.sessionStorage.getItem("best"), null);
});

test("damaged saved data starts fresh", () => {
  assert.deepEqual(readSaved("{oops"), {});
  assert.deepEqual(readSaved(null), {});
  assert.deepEqual(readSaved('{"a":"1","b":2}'), { a: "1" });
});
