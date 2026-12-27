import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

const { lightAt } = await import("../src/lib/light.ts");
const { AGENTS, CREW, hostOf } = await import("../src/lib/crew.ts");
const { LAND } = await import("../src/lib/chart.ts");

test("the light covers every hour of the day", () => {
  const all = Array.from({ length: 24 }, (_, h) => lightAt(h));
  assert.deepEqual([4, 5, 7, 8, 16, 17, 19, 20].map((h) => all[h]), ["night", "dawn", "dawn", "day", "day", "dusk", "dusk", "night"]);
});

test("someone new greets you each day, never Blip, and only once a day", () => {
  const days = Array.from({ length: 12 }, (_, i) => hostOf(new Date(2026, 11, 26 + i, 9)).id);
  assert.equal(new Set(days.slice(0, 6)).size, 6);
  assert.deepEqual(days.slice(0, 6), days.slice(6));
  assert.ok(!days.includes("blip"));
  assert.equal(hostOf(new Date(2026, 11, 26, 0, 1)), hostOf(new Date(2026, 11, 26, 23, 59)));
});

test("white symbols are easy to see on every crew colour", () => {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const a of CREW) assert.ok(1.05 / (lum(a.color) + 0.05) >= 4.5, `${AGENTS[a.id].name} ${a.color}`);
});

test("the land has a drawing for each of its six colours", () => {
  assert.equal(LAND.length, 6);
  for (const d of LAND) assert.match(d, /^M[-\d. ]+Q.*z$/);
});
