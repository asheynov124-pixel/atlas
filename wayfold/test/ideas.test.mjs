import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

const { ASKS, blankIn, IDEAS, ideasFor, NEXT, SHOWN } = await import("../src/lib/ideas.ts");
const { AGENTS, CREW } = await import("../src/lib/crew.ts");

const at = (day, hour) => new Date(2026, 5, day, hour); // June 1, 2026 is a Monday

test("four ideas of different kinds, at any hour of any day", () => {
  for (let day = 1; day <= 14; day++)
    for (let hour = 0; hour < 24; hour++)
      for (let turn = 0; turn < 6; turn++) {
        const got = ideasFor(undefined, turn, at(day, hour));
        assert.equal(got.length, SHOWN, `day ${day}, ${hour}:00, turn ${turn}`);
        assert.equal(new Set(got.map((i) => i.for)).size, SHOWN);
      }
});

test("they suit the moment, change each day, and change when you ask for more", () => {
  const seen = (h, d = 1) => new Set([...Array(12).keys()].flatMap((t) => ideasFor(undefined, t, at(d, h)).map((i) => i.when)));
  assert.deepEqual([...seen(8)].sort(), ["morning", undefined]);
  assert.ok(!seen(20).has("morning") && seen(20).has("evening"));
  assert.ok(!seen(14).has("weekend") && seen(14, 6).has("weekend"));
  const titles = (turn, d) => ideasFor(undefined, turn, at(d, 14)).map((i) => i.title).join();
  assert.notEqual(titles(0, 1), titles(1, 1));
  assert.notEqual(titles(0, 1), titles(0, 2));
  assert.equal(titles(0, 1), titles(0, 1));
});

test("every kind of help has ideas, something to ask for in the box, and what to ask next", () => {
  for (const k of [...CREW.map((a) => a.id), "three", "trip"]) {
    const got = ideasFor(k, 0);
    assert.ok(got.length >= 2 && got.length <= 4 && got.every((i) => i.for === k), k);
    assert.ok(ASKS[k], k);
  }
  for (const a of CREW) assert.equal(NEXT[a.id].length, 3);
  assert.equal(new Set(IDEAS.map((i) => i.title)).size, IDEAS.length);
});

test("only the blanks of the idea you took hold a message back", () => {
  const idea = "Is [thing] worth the money?";
  assert.deepEqual(blankIn(idea, idea), [3, 10]);
  assert.equal(blankIn("Is it worth the money?", idea), undefined);
  assert.equal(blankIn("Hi [name], see [1] and [link](x)", idea), undefined);
  const two = "I’m going to Porto in [month].";
  assert.equal(two.slice(...blankIn(two, "I’m going to [place] in [month].")), "[month]");
});

test("nobody has a name of their own, on screen or in what Claude is told", () => {
  for (const a of CREW) assert.doesNotMatch(JSON.stringify(a), /\b(Dr\. Voss|Voss|Chassis|Vee|Quill|Milo|Pip|Blip)\b/);
  assert.equal(AGENTS.voss.name, "Research");
});
