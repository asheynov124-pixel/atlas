import assert from "node:assert/strict";
import test from "node:test";
import { parseMissionInput, safePrompt } from "../src/lib/validate";
import { samplePlan } from "../src/lib/sample";
import { cliArgs } from "../src/lib/cli";
import { defaultAgentsFor } from "../src/lib/catalog";

test("rejects an empty brief", () => {
  const parsed = parseMissionInput({ goal: "   " });
  assert.equal(parsed.ok, false);
});

test("fills defaults and caps agents for solo", () => {
  const parsed = parseMissionInput({
    goal: "Ship a notes app",
    workflowId: "solo",
    agentIds: ["codex", "claude-code"],
    skillIds: ["plan-first", "nope"],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.agentIds, ["codex"]);
  assert.deepEqual(parsed.value.skillIds, ["plan-first"]);
  assert.equal(parsed.value.directorId, "hermes");
});

test("pair always has two agents", () => {
  const parsed = parseMissionInput({ goal: "Review the diff", workflowId: "pair", agentIds: ["antigravity"] });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.agentIds.length, 2);
});

test("safePrompt never starts with a flag", () => {
  assert.equal(safePrompt("--help").startsWith("Helm task follows."), true);
});

test("cli args keep the binary separate from the prompt", () => {
  const args = cliArgs("codex", "codex", "fix the parser");
  assert.equal(args[0], "exec");
  assert.equal(args.includes("fix the parser"), false);
  assert.equal(args.at(-1)?.includes("fix the parser"), true);
});

test("pipeline plan is sequential", () => {
  const plan = samplePlan("Build it", "pipeline", defaultAgentsFor("pipeline"));
  assert.equal(plan.steps.length, 4);
  assert.deepEqual(plan.steps[1]?.dependsOn, ["codex"]);
});
