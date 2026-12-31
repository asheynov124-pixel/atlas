import "./helpers/load.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { absorbChat, mergeChat, mergeKept, planImport, readBackup, settle } = await import("../src/lib/merge.ts");

const msg = (id, content, x = {}) => ({ id, role: "assistant", content, ...x });
const chat = (id, messages, x = {}) => ({ id, rootId: id, title: id, agentId: "blip", model: "sonnet", dim: 1, createdAt: 1, updatedAt: 1, messages, ...x });
const ids = (c) => c.messages.map((m) => m.id);

test("keeps messages from both windows, in order", () => {
  const saved = chat("a", [msg("1", "hi"), msg("2", "from window one")], { updatedAt: 5 });
  const mine = chat("a", [msg("1", "hi"), msg("3", "from window two")], { updatedAt: 6 });
  const out = mergeChat(saved, mine);
  assert.deepEqual(ids(out), ["1", "2", "3"]);
  assert.equal(out.updatedAt, 6);
});

test("the window writing now decides the title and who answers", () => {
  assert.equal(mergeChat(chat("a", [], { title: "old", updatedAt: 9 }), chat("a", [], { title: "new", updatedAt: 2 })).title, "new");
  assert.equal(mergeChat(chat("a", [], { updatedAt: 9 }), chat("a", [], { updatedAt: 2 })).updatedAt, 9);
});

test("a finished reply is never replaced by an unfinished copy of it", () => {
  const done = chat("a", [msg("1", "the whole answer")]);
  for (const x of [{ streaming: true }, { partial: true }]) {
    const half = chat("a", [msg("1", "the who", x)]);
    assert.equal(mergeChat(done, half).messages[0].content, "the whole answer");
    assert.equal(mergeChat(half, done).messages[0].content, "the whole answer");
  }
});

test("a reply still arriving beats a copy another window froze on load", () => {
  const live = chat("a", [msg("1", "the whole ans", { streaming: true })]);
  const frozen = chat("a", [msg("1", "the", { partial: true })]);
  assert.equal(mergeChat(frozen, live).messages[0].content, "the whole ans");
  assert.equal(mergeChat(live, frozen).messages[0].content, "the whole ans");
});

test("between two unfinished copies the longer one wins", () => {
  const a = chat("a", [msg("1", "one two three", { streaming: true })]);
  const b = chat("a", [msg("1", "one", { streaming: true })]);
  assert.equal(mergeChat(a, b).messages[0].content, "one two three");
});

test("a chat closed mid-reply opens as a finished, partial message", () => {
  const c = settle(chat("a", [msg("1", "half", { streaming: true, status: "Thinking", council: [{ agentId: "voss", content: "x", done: false }] })]));
  assert.equal(c.messages[0].streaming, false);
  assert.equal(c.messages[0].partial, true);
  assert.equal(c.messages[0].status, undefined);
  assert.equal(c.messages[0].council[0].done, true);
  const whole = chat("b", [msg("1", "done")]);
  assert.equal(settle(whole), whole); // untouched chats keep their identity, so they aren't saved again
});

const FILES = [{ path: "index.html", text: "<p>Hi" }];
const did = (n) => Array.from({ length: n }, (_, i) => ({ k: "wrote", at: i, path: "index.html", lines: 1 }));

test("a build closed partway opens as unfinished, with what it had made", () => {
  const c = settle(chat("a", [msg("1", "", { streaming: true, did: did(1), build: { files: FILES } })]));
  assert.deepEqual([c.messages[0].partial, c.messages[0].build], [true, { files: FILES, rough: true }]);
});

test("between two copies of a build, the one with more steps done wins, whatever its length", () => {
  const early = chat("a", [msg("1", "A long line of words said first", { streaming: true, did: did(1), build: { files: [{ path: "a", text: "x".repeat(5000) }] } })]);
  const later = chat("a", [msg("1", "", { streaming: true, did: did(2), build: { files: FILES } })]);
  assert.equal(mergeChat(early, later).messages[0].did.length, 2);
  assert.equal(mergeChat(later, early).messages[0].did.length, 2);
});

test("a chat with every kind of step comes through a backup as it was", async () => {
  const { mend } = await import("../src/lib/merge.ts");
  const all = [
    { k: "thought", at: 1, ms: 1200 },
    { k: "said", at: 2, text: "First the page." },
    { k: "search", at: 3, q: "rain", found: 1, pages: [{ url: "https://a.b", title: "A" }] },
    { k: "wrote", at: 4, path: "app.js", lines: 3, bad: "app.js line 1: no" },
    { k: "edited", at: 5, path: "app.js", add: 1, del: 0, diff: "+a" },
    { k: "missed", at: 6, path: "app.js" },
    { k: "read", at: 7, path: "app.js", version: 1 },
    { k: "ran", at: 8, ok: false, tried: [{ ok: false, say: "Tried to tap “Add”" }], problem: "There was no “Add” to tap", detail: "x" },
  ];
  const good = chat("a", [msg("1", "Done.", { did: all, took: 9000, build: { files: FILES, rough: true }, sources: [{ url: "https://a.b", title: "A", quote: "Rain." }] })]);
  assert.equal(mend(good), good);
  const back = readBackup(JSON.stringify({ app: "wayfold", version: 1, savedAt: 1, chats: [good], kept: [] }));
  assert.deepEqual(back.chats[0], good);
});

test("damaged steps and files are dropped, and the good ones stay", async () => {
  const { mend } = await import("../src/lib/merge.ts");
  const fix = (x) => mend(chat("a", [msg("1", "Done.", x)])).messages[0];
  const bad = [null, { k: "wrote", path: "a", lines: 1 }, { k: "danced", at: 1 }, { k: "toString", at: 1 }, { k: "ran", at: 1, ok: true, tried: [{}] }, { k: "search", at: 1, q: "x", found: 0 }, { k: "wrote", at: 1, path: "a", lines: 1, bad: {} }];
  assert.deepEqual(fix({ did: [...bad, ...did(1)] }).did, did(1));
  const none = fix({ did: "none", took: "long", build: "x" });
  assert.deepEqual([none.content, none.did, none.took, none.build], ["Done.", undefined, undefined, undefined]);
  assert.deepEqual(fix({ build: { files: [...FILES, { path: "a" }, null], rough: "yes" } }).build, { files: FILES, rough: undefined });
  assert.equal(fix({ build: { files: "x" } }).build, undefined);
  assert.deepEqual(fix({ sources: [{ url: "https://a.b", title: "A", quote: 5 }] }).sources, []);
});

test("kept questions keep the updates each window found", () => {
  const k = (updates, x = {}) => ({ id: "k", msgId: "1", chatId: "a", question: "q", answer: "", sources: [], answeredAt: 1, keptAt: 1, updates, ...x });
  const u = (id, at) => ({ id, at, verdict: "changed", body: id, sources: [], cited: true });
  const out = mergeKept(k([u("x", 5)], { checkedAt: 5 }), k([u("y", 8)], { checkedAt: 8, question: "edited" }));
  assert.deepEqual(out.updates.map((x) => x.id), ["y", "x"]);
  assert.equal(out.checkedAt, 8);
  assert.equal(out.question, "edited");
  assert.equal(mergeKept(k([], { checkedAt: 9 }), k([])).checkedAt, 9);
});

test("moving from the old storage takes everything once, then only what's newer", () => {
  const old = [chat("a", [], { updatedAt: 10 }), chat("b", [], { updatedAt: 30 })];
  assert.deepEqual(planImport(old, 0).map((c) => c.id), ["a", "b"]);
  // After the move, a chat deleted in the new app must not come back from the old copy.
  assert.deepEqual(planImport(old, 20).map((c) => c.id), ["b"]);
});

test("reads its own backups and refuses anything else", () => {
  const good = { app: "wayfold", version: 1, savedAt: 1, chats: [chat("a", [msg("1", "hi")])], kept: [] };
  assert.equal(readBackup(JSON.stringify(good)).chats.length, 1);
  for (const bad of ["", "hello", "[]", "{}", JSON.stringify({ app: "wayfold", version: 1, chats: "x" }), JSON.stringify({ ...good, app: "other" })]) assert.equal(readBackup(bad), null);
  // One damaged entry doesn't cost you the rest.
  assert.equal(readBackup(JSON.stringify({ ...good, chats: [...good.chats, { id: 5 }, null] })).chats.length, 1);
});

test("news from another window doesn't disturb a reply arriving in this one", () => {
  const mine = chat("a", [msg("1", "one two", { streaming: true })], { title: "here" });
  const saved = chat("a", [msg("1", "one", { streaming: true }), msg("2", "theirs", { streaming: true })], { title: "there" });
  const clean = absorbChat(saved, mine, false);
  assert.equal(clean.title, "there");
  assert.equal(clean.messages[0].streaming, true);
  assert.equal(clean.messages[0].content, "one two");
  assert.equal(clean.messages[1].streaming, false); // theirs isn't live here
  assert.equal(absorbChat(saved, mine, true).title, "here");
  assert.equal(absorbChat(saved, undefined, false).messages.length, 2);
});

test("a damaged chat is patched up just enough to open, and a good one is left alone", async () => {
  const { mend } = await import("../src/lib/merge.ts");
  const good = { id: "a", rootId: "a", title: "Fine", agentId: "voss", model: "sonnet", dim: 1, createdAt: 1, updatedAt: 2, messages: [{ id: "m", role: "user", content: "Hi" }] };
  assert.equal(mend(good), good);
  const bad = mend({ ...good, title: undefined, agentId: "nobody", model: "none", messages: [null, { id: "t", role: "assistant", trip: { id: "x", state: "done" } }, { id: "c", role: "assistant", content: "ok", agentId: "gone", council: "?" }] });
  assert.deepEqual([bad.title, bad.agentId, bad.updatedAt, bad.messages.length], ["Chat", "blip", 2, 2]);
  assert.deepEqual([bad.messages[0].trip.stops, bad.messages[0].content, bad.messages[1].agentId, bad.messages[1].council], [[], "", undefined, undefined]);
  assert.deepEqual(mend({ ...good, messages: undefined }).messages, []);
});

test("a trip or a take from someone who isn't on the crew is repaired, and a whole one is left alone", async () => {
  const { mend } = await import("../src/lib/merge.ts");
  const trip = { id: "t", stops: [{ id: "s", who: "zed", task: "Look" }, null, { id: "s2", who: "milo" }] };
  const m = mend(chat("a", [msg("1", "", { trip }), msg("2", "", { council: [{ agentId: "zed", content: "x" }, { agentId: "voss", content: "y" }], sources: "none", files: {} })]));
  assert.deepEqual(m.messages[0].trip.stops.map((s) => [s.who, s.task]), [["blip", "Look"], ["milo", ""]]);
  assert.deepEqual([m.messages[1].council.map((p) => p.agentId), m.messages[1].sources, m.messages[1].files], [["voss"], undefined, undefined]);
  const whole = { id: "t", leg: 1, name: "N", goal: "G", stops: [{ id: "s", who: "pip", task: "Plan" }], cap: 2, paid: 0.1, now: 0, state: "paused", why: "limit", read: 3, at: 5 };
  const good = chat("b", [msg("1", "", { trip: whole, council: [{ agentId: "voss", content: "y", done: true }], verdict: { content: "v", done: true }, sources: [{ url: "https://a.b", title: "A" }], files: [{ id: "f", name: "a.png" }], marks: [[0, 2]], cost: 0.01 })]);
  assert.equal(mend(good), good);
});

test("whatever is wrong with a trip, every part a screen reads is there", async () => {
  const { mend } = await import("../src/lib/merge.ts");
  const { spentOf, resultOf } = await import("../src/lib/trips.ts");
  const fix = (trip) => mend(chat("a", [msg("1", "", { trip })])).messages[0].trip;
  for (const cap of [undefined, null, "one", NaN]) {
    const t = fix({ id: "t", cap, paid: null, now: "z", state: "odd", why: "?", stops: [{ who: "voss", task: "Look", state: "done", text: 5, sources: "none", redo: {} }] });
    assert.deepEqual([t.cap, spentOf(t), t.leg, t.read, t.name, t.goal, t.state, t.why], [1, 0, 1, 0, "", "", "stopped", undefined]);
    assert.deepEqual([t.stops[0].id, t.stops[0].text, t.stops[0].sources, t.stops[0].redo, resultOf(t).text], ["stop-0", undefined, undefined, undefined, ""]);
  }
  assert.equal(fix("a trip"), undefined);
  // One that lost its place is read again from the start, and ends up as it would have, not doubled.
  const { follow } = await import("../src/lib/trips.ts");
  const events = [{ k: "go", i: 0, cap: 1, fresh: true }, { k: "t", t: "Hello", cost: 0.1 }, { k: "end", i: 0, end: "done", cost: 0.2 }, { k: "go", i: 1, cap: 1, fresh: true }, { k: "t", t: "Next", cost: 0.05 }];
  const start = { id: "t", leg: 1, run: "r", name: "N", goal: "G", stops: [{ id: "a", who: "voss", task: "A" }, { id: "b", who: "pip", task: "B" }], cap: 1, paid: 0, now: 0, state: "going", read: 0, at: 1 };
  const { live } = follow(start, events);
  const again = follow(fix({ ...live, read: undefined }), events).live;
  assert.deepEqual([again.stops[0].text, again.stops[1].text, spentOf(again), again.read], ["Hello", "Next", spentOf(live), 5]);
  // After carrying on, what it spent before that is kept.
  const second = follow({ ...start, leg: 2, from: 0.4, paid: 0.4 }, events).live;
  assert.equal(spentOf(follow(fix({ ...second, read: undefined }), events).live), spentOf(second));
  // One that won't be followed again keeps its total, and so does one that can't say what came before.
  for (const t of [{ state: "done" }, { state: "stopped" }, { held: true }, { run: undefined }, { leg: 2 }]) assert.equal(spentOf(fix({ ...live, ...t, read: undefined })), spentOf(live), JSON.stringify(t));
  assert.equal(fix({ id: "t", cap: 5, paid: 0.4, now: 0.1, state: "done", stops: [] }).cap, 5); // only what's wrong changes
  const m = mend(chat("a", [msg("1", "", { verdict: { done: true }, sources: [null, { url: "u", title: "T" }], files: [{}], marks: "x", note: {}, cost: "free" })])).messages[0];
  assert.deepEqual([m.verdict, m.sources.length, m.files, m.marks, m.note, m.cost], [undefined, 1, [], undefined, undefined, undefined]);
});

test("a kept question that lost its updates can still be shown", async () => {
  const { mendKept } = await import("../src/lib/merge.ts");
  const k = { id: "k", chatId: "c", question: "Q", answer: "A", sources: [], updates: [], keptAt: 1 };
  assert.equal(mendKept(k), k);
  assert.deepEqual([mendKept({ ...k, updates: undefined }).updates, mendKept({ ...k, sources: null }).sources, mendKept({ ...k, updates: [null, { id: "u", body: "B" }] }).updates.length], [[], [], 1]);
});

test("a kept question with no updates yet can be joined with one that has some", async () => {
  const { mergeKept } = await import("../src/lib/merge.ts");
  const k = { id: "k", chatId: "c", question: "Q", answer: "A", sources: [], keptAt: 1 };
  assert.equal(mergeKept(k, { ...k, updates: [{ id: "u", at: 2, verdict: "changed", body: "B", sources: [] }] }).updates.length, 1);
});
