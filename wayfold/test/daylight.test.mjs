import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SHINE, TOP, lightAt, shine } from "../src/lib/daylight.ts";

/** Runs one of the two at this hour, and gives back the light and the colour behind the clock. */
function at(hour, dark, run) {
  const meta = { content: "", getAttribute: () => meta.content, setAttribute: (_, v) => (meta.content = v) };
  const was = { document: globalThis.document, window: globalThis.window, matchMedia: globalThis.matchMedia, Date: globalThis.Date };
  const set = {};
  globalThis.document = { documentElement: { dataset: set }, querySelectorAll: () => [meta] };
  globalThis.matchMedia = () => ({ matches: dark });
  globalThis.window = { matchMedia: globalThis.matchMedia };
  globalThis.Date = class { getHours() { return hour; } };
  try {
    run();
  } finally {
    Object.assign(globalThis, was);
  }
  return [set.light, meta.content];
}

test("the light before the first paint is the one that stays, at every hour", () => {
  for (const dark of [false, true])
    for (let h = 0; h < 24; h++) {
      const light = dark ? "night" : lightAt(h);
      assert.deepEqual(at(h, dark, shine), [light, TOP[light]]);
      assert.deepEqual(at(h, dark, () => new Function(SHINE)()), [light, TOP[light]]);
    }
  assert.deepEqual([4, 5, 10, 16, 20].map(lightAt), ["night", "dawn", "noon", "dusk", "night"]);
});

test("the strip behind the clock is the colour the sky begins with", () => {
  const css = readFileSync(new URL("../src/app/light.css", import.meta.url), "utf8");
  for (const [light, colour] of Object.entries(TOP)) assert.match(css, new RegExp(`\\[data-light="${light}"\\] \\{ --sky: ${colour};`));
});
