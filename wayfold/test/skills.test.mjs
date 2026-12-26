import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { searchSkills, suggestSkill } = await import("../src/lib/skills.ts");
const skill = (id, name, blurb, group, pinned = false) => ({ id, name, blurb, group, pinned });
const list = [
  skill("motion", "Motion", "Argue a court motion with cases.", "Litigation"),
  skill("claims", "Claim check", "Trace every claim in a draft to its source.", "Write & voice"),
  skill("odd", "Odd one", "Something else.", "New group"),
  skill("plan", "Plan", "Turn an idea into a plan.", "Think & plan"),
  skill("fav", "Favourite", "Used most.", "Create & media", true),
];

test("with nothing typed, favourites come first and unknown groups last", () => {
  assert.deepEqual(searchSkills(list, " ").map((k) => k.id), ["fav", "plan", "claims", "motion", "odd"]);
});

test("a match in the name beats one in the description", () => {
  assert.deepEqual(searchSkills(list, "claim").map((k) => k.id), ["claims"]);
  assert.deepEqual(searchSkills(list, "plan").map((k) => k.id), ["plan"]);
  assert.deepEqual(searchSkills(list, "source").map((k) => k.id), ["claims"]);
  assert.deepEqual(searchSkills(list, "zebra"), []);
});

test("suggests a skill only when it plainly fits, and never a litigation one", () => {
  assert.equal(suggestSkill(list, "Can you check the claims and sources in this draft?")?.id, "claims");
  assert.equal(suggestSkill(list, "What's for dinner?"), undefined);
  assert.equal(suggestSkill(list, "Help me argue a court motion using cases"), undefined);
});
