import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import "./helpers/load.mjs";

const { baseOf, elsewhere, filesAt, filesOf, findApp, framePage, frozeLast, isWeb, onePage, ownPage, plainly, readSaved, scriptsIn, starting, titleOf, toStore, versionsOf } = await import("../src/lib/apps.ts");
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

const built = (id, text, more = {}) => ({ id, role: "assistant", content: "Done.", build: { files: [{ path: "index.html", text }], ...more } });

test("versions count apps made with tools and older ones in the answer alike", () => {
  const old = { id: "a", role: "assistant", content: answer("One") };
  const list = [old, built("b", page("Two")), built("c", page("Two")), { id: "d", role: "assistant", content: "Words.", build: { files: [] } }, built("e", page("Three"), { rough: true })];
  assert.deepEqual([...versionsOf(list)], [["a", 1], ["b", 2], ["e", 3]]); // c left the files as they were
  assert.equal(titleOf(filesOf(old)), "One");
  assert.equal(titleOf(filesAt(list, 2)), "Two");
  assert.equal(filesAt(list, 4), null);
  assert.deepEqual(baseOf(list), { files: list[4].build.files, version: 3, rough: true });
  assert.deepEqual(baseOf([old, { ...list[4], old: true }]).version, 1); // set aside by an edit
  assert.deepEqual(baseOf([]), { files: [], version: 0 });
});

test("an answer that was finished later no longer counts as unfinished", () => {
  const half = built("a", page("A"), { rough: true });
  assert.equal(baseOf([half, built("b", page("A"))]).rough, undefined); // checked now, though the files are the same
});

test("files that aren't a web app go by the first one's name", () => {
  const files = [{ path: "tips.py", text: "print(1)" }];
  assert.deepEqual([isWeb(files), titleOf(files), onePage(files).problem.slice(0, 22)], [false, "tips.py", "There is no index.html"]);
});

/* ---------- files to one page ---------- */

const APP = [
  { path: "index.html", text: `<!doctype html><title>T</title><link rel="stylesheet" href="./styles.css"><script src="app.js" defer></script>\n<!-- <script src="gone.js"></script> -->\n<body><p>Hi</p>\n<script>\nlet n = "$&";\n</script></body>` },
  { path: "styles.css", text: "p{color:red}/* </style> */" },
  { path: "app.js", text: 'const end = "</script><!--";' },
];

test("puts the files in one page that works on its own", () => {
  const { html, problem } = onePage(APP);
  assert.equal(problem, "");
  assert.match(html, /<style>\np\{color:red\}/);
  assert.match(html, /let n = "\$&";/);
  assert.doesNotMatch(html, /src="app\.js"|href=|<\/style> \*\/|sourceURL/);
  assert.match(html, /<!-- <script src="gone\.js"><\/script> -->/); // what is commented out stays out
  assert.ok(html.indexOf("const end") > html.indexOf("<p>Hi</p>"), "a script that waits for the page comes after it");
  assert.match(html, /"\\x3c\/script>\\x3c!--"/); // a script can't end itself early
});

test("a page about to run has its scripts guarded, with the file's own line numbers", () => {
  const seen = [];
  const { html } = onePage(APP, { guard: (code, module, path, line) => (seen.push([path, line, module]), `/* safe */${code}`) });
  assert.deepEqual(seen, [["app.js", 1, false], ["index.html", 4, false]]);
  const own = scriptsIn(html).find((s) => s.code.includes("let n"));
  assert.equal(own.code.split("\n").findIndex((l) => l.startsWith("let n")) + 1, 5); // where it is in index.html
  assert.match(html, /\/\/# sourceURL=app\.js/);
});

test("says what keeps a page from working", () => {
  const of = (text, guard) => onePage([{ path: "index.html", text }], { guard }).problem;
  assert.match(of('<script src="https://cdn.example/x.js"></script>'), /no network\. Write that part yourself/);
  assert.match(of('<link rel="stylesheet" href="x.css">'), /loads x\.css, but there is no such file/);
  assert.equal(of('<link rel="icon" href="x.png"><script type="application/json">{</script>'), "");
  const no = () => {
    throw new Error("index.html line 1: Unexpected token");
  };
  assert.equal(of("<script>let = 1</script>", no), "index.html line 1: Unexpected token");
});

test("the user's own copy is guarded, and opens even with a mistake in it", async () => {
  assert.match(await ownPage([{ path: "index.html", text: "<script>for (;;) {}</script>" }], {}), /for \(;;\) \{__lap\("index\.html",1\);\}/);
  assert.match(await ownPage([{ path: "index.html", text: "<p>Hi</p><script>let = ;</script>" }], {}), /<p>Hi<\/p>/);
});

test("what went wrong, for someone who doesn't write code", () => {
  assert.equal(plainly("app.js line 16: ReferenceError: x is not defined"), "It hit an error in app.js, line 16");
  assert.equal(plainly("the loop on line 3 of app.js ran for 3 seconds without ending, so it was stopped"), "It got stuck in a loop in app.js, line 3");
  assert.equal(plainly("Blocked: connect-src https://a.example"), "It tried to use the internet, which apps here can’t do");
  assert.equal(plainly("no good"), "It hit an error");
});

/* ---------- an app that froze ---------- */

test("a start that Wayfold didn't live through is remembered, and one that went well isn't", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const notes = new Map();
  globalThis.localStorage = { getItem: (k) => notes.get(k) ?? null, setItem: (k, v) => void notes.set(k, v), removeItem: (k) => void notes.delete(k) };
  globalThis.window = new EventTarget();
  t.after(() => (delete globalThis.localStorage, delete globalThis.window));

  starting("a");
  assert.equal(notes.size, 1);
  assert.equal(frozeLast("a"), false); // it is only just starting
  t.mock.timers.tick(4000);
  assert.equal(notes.size, 0);

  starting("b")(); // closed before that
  starting("c");
  window.dispatchEvent(new Event("pagehide")); // Wayfold was closed: not a freeze
  assert.equal(notes.size, 0);

  notes.set("wf_start:d", "1"); // left behind by the last time
  assert.deepEqual([frozeLast("d"), frozeLast("e")], [true, false]);
});

test("an app that is only just starting in another window didn't freeze", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const [notes, own] = [new Map(), new Map()];
  const store = (m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) });
  globalThis.localStorage = store(notes);
  globalThis.sessionStorage = store(own);
  globalThis.window = new EventTarget();
  t.after(() => (delete globalThis.localStorage, delete globalThis.sessionStorage, delete globalThis.window));

  starting("f");
  const note = notes.get("wf_start:f");
  const here = own.get("wf_window");
  assert.deepEqual(JSON.parse(note), { at: 1_000_000, by: here });
  assert.equal(elsewhere(note, "other", 1_004_000), true);
  assert.equal(elsewhere(note, "other", 1_006_000), false); // long enough: that window went down
  assert.equal(elsewhere(note, here, 1_001_000), false); // this window, reloaded after a freeze
  assert.equal(elsewhere("1", here, 1_001_000), false); // a note from before they said when and where
  assert.equal(elsewhere(JSON.stringify({ at: 1_000_000, by: "" }), here, 1_001_000), false);

  notes.set("wf_start:g", JSON.stringify({ at: 999_000, by: "other" }));
  assert.equal(frozeLast("g"), false);
  t.mock.timers.tick(5000);
  assert.equal(frozeLast("g"), true);
});

/* ---------- the locked frame ---------- */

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

test("each save says whether anyone has touched the app", () => {
  const start = (navigator) => {
    const html = framePage(page("X"), {});
    const [told, hears, window] = [[], {}, { navigator }];
    vm.runInNewContext(html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>")), { window, parent: { postMessage: (m) => told.push(m) }, setTimeout: (f) => f(), addEventListener: (k, f) => (hears[k] ??= []).push(f) });
    return { save: () => ((window.localStorage.a = "1"), told.at(-1).touched), press: (isTrusted, k = "keydown") => hears[k][0]({ isTrusted }) };
  };
  const userActivation = { hasBeenActive: false };
  const app = start({ userActivation });
  assert.equal(app.save(), false);
  userActivation.hasBeenActive = true;
  assert.equal(app.save(), true);

  const old = start(undefined); // a browser that can't say
  old.press(false); // the app pressed a key itself
  assert.equal(old.save(), false);
  old.press(true);
  assert.equal(old.save(), true);
  const board = start(undefined);
  board.press(true, "drop"); // a card dragged across: no click comes with it
  assert.equal(board.save(), true);
});

test("only what someone changed is stored", () => {
  const had = JSON.stringify(readSaved('{"items":"eggs"}'));
  const saved = { items: "eggs, milk", opened: "today" };
  assert.equal(toStore({ saved: { items: "eggs" }, touched: true }, had), undefined); // what it was started with
  assert.equal(toStore({ saved, touched: false }, had), undefined); // by itself, as it started
  assert.equal(toStore({ saved, touched: true }, had), JSON.stringify(saved)); // all of it, once it's touched
  assert.equal(toStore({ saved: { items: "eggs" }, touched: true }, ""), had); // the last one couldn't be stored
  assert.equal(toStore({ saved }, had), JSON.stringify(saved));
});

test("a running app starts over for newer data of its own, and for nothing else", async () => {
  const { outdated } = await import("../src/components/AppView.tsx");
  const app = { store: "app:x", had: '{"items":"eggs"}' };
  assert.equal(outdated(app, "app:x", '{ "items": "eggs" }'), false); // what it has already
  assert.equal(outdated(app, "app:x", '{"items":"milk"}', app), false); // it saved that itself
  assert.equal(outdated(app, "app:y", '{"items":"milk"}'), false);
  assert.equal(outdated(app, "app:x", '{"items":"milk"}', {}), true); // the same app, in another place
  assert.equal(outdated(app, "app:y", "{}"), false, "another app that saves all the time doesn't hold it up");
  assert.deepEqual([app.old, outdated(app, "app:x", app.had)], [true, true]); // it's on its way out, whatever comes next
});

test("what drives a test goes in the same script as the rest, where the app can't reach it", () => {
  const html = framePage(page("X"), {}, "tell({ ready: true });");
  assert.equal(html.match(/<script>/g).length, 1);
  assert.match(html, /tell\(\{ ready: true \}\);\}\)\(\);<\/script>/);
});

test("damaged saved data starts fresh", () => {
  assert.deepEqual(readSaved("{oops"), {});
  assert.deepEqual(readSaved(null), {});
  assert.deepEqual(readSaved('{"a":"1","b":2}'), { a: "1" });
});
