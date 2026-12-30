import assert from "node:assert/strict";
import test from "node:test";
import {
  addSessionHours,
  libraryStats,
  nextStatus,
  parseGameInput,
  trophyPercent,
} from "../src/lib/progress.ts";
import { parseConsoleInput, readyToConnect } from "../src/lib/remote.ts";
import { searchCatalog } from "../src/lib/catalog.ts";

test("progress of 100 marks a game completed", () => {
  assert.equal(nextStatus("playing", 100), "completed");
  assert.equal(nextStatus("backlog", 12), "playing");
  assert.equal(nextStatus("completed", 80), "playing");
});

test("parseGameInput rejects a blank title and trophy overflow", () => {
  assert.equal(parseGameInput({ title: "  " }), "Give the game a title.");
  assert.equal(
    parseGameInput({ title: "Astro Bot", trophiesEarned: 12, trophiesTotal: 10 }),
    "Trophies earned cannot be more than the total.",
  );
  const parsed = parseGameInput({ title: "  Astro   Bot  ", progressPct: 140, hoursPlayed: 3.26 });
  assert.equal(typeof parsed, "object");
  if (typeof parsed === "object") {
    assert.equal(parsed.title, "Astro Bot");
    assert.equal(parsed.progressPct, 100);
    assert.equal(parsed.status, "completed");
    assert.equal(parsed.hoursPlayed, 3.26);
  }
});

test("library stats and session hours", () => {
  const stats = libraryStats([
    { status: "playing", progressPct: 40, hoursPlayed: 10 },
    { status: "completed", progressPct: 100, hoursPlayed: 20 },
    { status: "backlog", progressPct: 0, hoursPlayed: 0 },
  ]);
  assert.deepEqual(stats, {
    total: 3,
    playing: 1,
    completed: 1,
    backlog: 1,
    hours: 30,
    averageProgress: 47,
  });
  assert.equal(addSessionHours(1.5, 30), 2);
  assert.equal(addSessionHours(0, 1), 0.02);
  assert.equal(addSessionHours(0.02, 1), 0.04);
  assert.equal(trophyPercent(5, 20), 25);
});

test("console profile and remote readiness", () => {
  assert.equal(parseConsoleInput({ nickname: "" }), "Give the console a name.");
  const parsed = parseConsoleInput({
    nickname: "Living room",
    onlineId: "Player_One",
    restModeReady: true,
    remotePlayEnabled: true,
  });
  assert.equal(typeof parsed, "object");
  if (typeof parsed === "object") {
    assert.equal(readyToConnect(parsed), true);
  }
});

test("catalog search finds PS5 titles", () => {
  const hits = searchCatalog("astro");
  assert.equal(hits[0]?.title, "Astro Bot");
});
