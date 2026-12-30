import assert from "node:assert/strict";
import test from "node:test";
import { parseMissionInput, safePrompt } from "../src/lib/validate";
import { samplePlan } from "../src/lib/sample";
import { childEnv, cliArgs } from "../src/lib/cli";
import { defaultAgentsFor, maxAgentsFor } from "../src/lib/catalog";
import { localRequest } from "../src/lib/guard";
import { isAbort } from "../src/lib/director";
import { helmToken } from "../src/lib/session";

test("rejects an empty brief", () => {
  const parsed = parseMissionInput({ goal: "   " });
  assert.equal(parsed.ok, false);
});

test("fills defaults and rejects extra agents for solo", () => {
  const parsed = parseMissionInput({
    goal: "Ship a notes app",
    workflowId: "solo",
    agentIds: ["codex", "claude-code"],
    skillIds: ["plan-first", "nope"],
  });
  assert.equal(parsed.ok, false);
});

test("solo keeps the one selected agent", () => {
  const parsed = parseMissionInput({
    goal: "Ship a notes app",
    workflowId: "solo",
    agentIds: ["claude-code"],
    skillIds: ["plan-first", "nope"],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.agentIds, ["claude-code"]);
  assert.deepEqual(parsed.value.skillIds, ["plan-first"]);
  assert.equal(parsed.value.directorId, "hermes");
});

test("pair always has two agents", () => {
  const parsed = parseMissionInput({ goal: "Review the diff", workflowId: "pair", agentIds: ["antigravity"] });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.agentIds.length, 2);
});

test("pair rejects a third agent", () => {
  const parsed = parseMissionInput({
    goal: "Review the diff",
    workflowId: "pair",
    agentIds: ["codex", "claude-code", "antigravity"],
  });
  assert.equal(parsed.ok, false);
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

test("claude cli uses login unless an API key is set", () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const loginArgs = cliArgs("claude-code", "claude", "edit the readme");
    assert.equal(loginArgs.includes("--bare"), false);
    assert.equal(loginArgs.includes("acceptEdits"), true);
    assert.equal(loginArgs.includes("Bash,Read,Edit,Write"), true);
    process.env.ANTHROPIC_API_KEY = "test-key";
    const keyedArgs = cliArgs("claude-code", "claude", "edit the readme");
    assert.equal(keyedArgs[0], "--bare");
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test("cli env only forwards that agent's keys", () => {
  const previous = {
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    XAI_API_KEY: process.env.XAI_API_KEY,
  };
  process.env.ANTHROPIC_API_KEY = "anthropic";
  process.env.OPENAI_API_KEY = "openai";
  process.env.XAI_API_KEY = "xai";
  try {
    const env = childEnv("claude-code");
    assert.equal(env.ANTHROPIC_API_KEY, "anthropic");
    assert.equal(env.OPENAI_API_KEY, undefined);
    assert.equal(env.XAI_API_KEY, undefined);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("pipeline plan is sequential", () => {
  const plan = samplePlan("Build it", "pipeline", defaultAgentsFor("pipeline"));
  assert.equal(plan.steps.length, 4);
  assert.deepEqual(plan.steps[1]?.dependsOn, ["codex"]);
});

test("workflow agent caps match the deck", () => {
  assert.equal(maxAgentsFor("solo"), 1);
  assert.equal(maxAgentsFor("pair"), 2);
  assert.equal(maxAgentsFor("parallel"), 4);
});

test("local guard blocks a remote host", () => {
  const blocked = localRequest(new Request("http://example.com/api/missions", { headers: { host: "example.com" } }));
  assert.equal(blocked?.status, 403);
});

test("published hosts can use their own hostname", () => {
  const previousApp = process.env.CURSOR_APP_ID;
  const previousToken = process.env.HELM_TOKEN;
  process.env.CURSOR_APP_ID = "helm-app";
  process.env.HELM_TOKEN = "test-helm-token";
  try {
    const allowed = localRequest(
      new Request("https://helm.example/api/missions", {
        headers: { host: "helm.example", cookie: `helm_session=${helmToken()}` },
      }),
    );
    assert.equal(allowed, null);
  } finally {
    if (previousApp === undefined) delete process.env.CURSOR_APP_ID;
    else process.env.CURSOR_APP_ID = previousApp;
    if (previousToken === undefined) delete process.env.HELM_TOKEN;
    else process.env.HELM_TOKEN = previousToken;
  }
});

test("local guard requires the session cookie or token", () => {
  const previous = process.env.HELM_TOKEN;
  process.env.HELM_TOKEN = "test-helm-token";
  try {
    const bare = localRequest(new Request("http://127.0.0.1:4310/api/missions", { headers: { host: "127.0.0.1:4310" } }));
    assert.equal(bare?.status, 401);
    const cookie = localRequest(
      new Request("http://127.0.0.1:4310/api/missions", {
        headers: { host: "127.0.0.1:4310", cookie: `helm_session=${helmToken()}` },
      }),
    );
    assert.equal(cookie, null);
    const bearer = localRequest(
      new Request("http://127.0.0.1:4310/api/missions", {
        headers: { host: "127.0.0.1:4310", authorization: "Bearer test-helm-token" },
      }),
    );
    assert.equal(bearer, null);
  } finally {
    if (previous === undefined) delete process.env.HELM_TOKEN;
    else process.env.HELM_TOKEN = previous;
  }
});

test("writes reject another local origin", () => {
  const previous = process.env.HELM_TOKEN;
  process.env.HELM_TOKEN = "test-helm-token";
  try {
    const blocked = localRequest(
      new Request("http://127.0.0.1:4310/api/missions", {
        method: "POST",
        headers: {
          host: "127.0.0.1:4310",
          origin: "http://127.0.0.1:9999",
          cookie: `helm_session=${helmToken()}`,
        },
      }),
    );
    assert.equal(blocked?.status, 403);
    const allowed = localRequest(
      new Request("http://127.0.0.1:4310/api/missions", {
        method: "POST",
        headers: {
          host: "127.0.0.1:4310",
          origin: "http://127.0.0.1:4310",
          cookie: `helm_session=${helmToken()}`,
        },
      }),
    );
    assert.equal(allowed, null);
  } finally {
    if (previous === undefined) delete process.env.HELM_TOKEN;
    else process.env.HELM_TOKEN = previous;
  }
});

test("published writes allow the app origin when the host is rewritten", () => {
  const previousApp = process.env.CURSOR_APP_ID;
  const previousToken = process.env.HELM_TOKEN;
  process.env.CURSOR_APP_ID = "helm-app";
  process.env.HELM_TOKEN = "test-helm-token";
  try {
    const allowed = localRequest(
      new Request("https://provider.internal/api/missions", {
        method: "POST",
        headers: {
          host: "provider.internal",
          origin: "https://helm.example",
          "sec-fetch-site": "same-origin",
          cookie: `helm_session=${helmToken()}`,
        },
      }),
    );
    assert.equal(allowed, null);
    const blocked = localRequest(
      new Request("https://provider.internal/api/missions", {
        method: "POST",
        headers: {
          host: "provider.internal",
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
          cookie: `helm_session=${helmToken()}`,
        },
      }),
    );
    assert.equal(blocked?.status, 403);
  } finally {
    if (previousApp === undefined) delete process.env.CURSOR_APP_ID;
    else process.env.CURSOR_APP_ID = previousApp;
    if (previousToken === undefined) delete process.env.HELM_TOKEN;
    else process.env.HELM_TOKEN = previousToken;
  }
});

test("abort detection follows the signal", () => {
  const controller = new AbortController();
  controller.abort();
  assert.equal(isAbort(new Error("nope"), controller.signal), true);
  assert.equal(isAbort(new Error("nope")), false);
});
