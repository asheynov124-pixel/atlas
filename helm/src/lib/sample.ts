import { agentById } from "./catalog";
import type { AgentId, MissionPlan, WorkflowId } from "./types";

export function samplePlan(goal: string, workflowId: WorkflowId, agentIds: AgentId[]): MissionPlan {
  const agents = agentIds.length ? agentIds : (["codex"] as AgentId[]);
  const first = agents[0] ?? "codex";
  switch (workflowId) {
    case "solo":
      return {
        summary: `One agent takes the brief: ${short(goal)}`,
        steps: [{ agentId: first, title: "Build", task: goal, dependsOn: [] }],
      };
    case "pair":
      return {
        summary: "Split the brief across two agents, then merge.",
        steps: agents.slice(0, 2).map((agentId, index) => ({
          agentId,
          title: index === 0 ? "Core" : "Support",
          task: `${goal}\n\nYour slice: ${index === 0 ? "the main implementation" : "tests, edge cases, and notes"}.`,
          dependsOn: [],
        })),
      };
    case "pipeline": {
      const roles = ["Plan the change", "Implement it", "Review it", "Polish it", "Ship-check it"];
      return {
        summary: "Work moves down the line. Each agent sees the previous notes.",
        steps: agents.map((agentId, index) => ({
          agentId,
          title: roles[index] ?? "Continue",
          task: `${goal}\n\nStage: ${roles[index] ?? "Continue"}.`,
          dependsOn: index === 0 ? [] : [agents[index - 1]!],
        })),
      };
    }
    case "race":
      return {
        summary: "Same brief to each agent. The director compares the results.",
        steps: agents.map((agentId) => ({
          agentId,
          title: "Independent take",
          task: goal,
          dependsOn: [],
        })),
      };
    case "review-loop": {
      const builder = agents[0] ?? "codex";
      const reviewer = agents[1] ?? "claude-code";
      return {
        summary: "Build, review, then a fix pass.",
        steps: [
          { agentId: builder, title: "Build", task: goal, dependsOn: [] },
          { agentId: reviewer, title: "Review", task: `Review the build for: ${goal}`, dependsOn: [builder] },
          { agentId: builder, title: "Fix", task: `Fix the review notes for: ${goal}`, dependsOn: [reviewer] },
        ],
      };
    }
    case "handoff":
      return {
        summary: "Each agent continues from the last one's notes.",
        steps: agents.map((agentId, index) => ({
          agentId,
          title: index === 0 ? "Start" : "Continue",
          task: goal,
          dependsOn: index === 0 ? [] : [agents[index - 1]!],
        })),
      };
    case "parallel":
      return {
        summary: "Every selected agent works the brief at once, from a different angle.",
        steps: agents.map((agentId) => ({
          agentId,
          title: angle(agentId),
          task: `${goal}\n\nAngle: ${angle(agentId)}.`,
          dependsOn: [],
        })),
      };
    default: {
      const exhaustive: never = workflowId;
      return exhaustive;
    }
  }
}

export function sampleAgentOutput(agentId: AgentId, task: string): string {
  const agent = agentById(agentId);
  const name = agent?.name ?? agentId;
  return [
    `${name} · sample run`,
    "",
    `Brief: ${short(task, 220)}`,
    "",
    "What I would do",
    `- Read the current project and name the files this brief touches.`,
    `- Make the smallest change that satisfies the brief.`,
    `- Leave a note of anything I could not verify.`,
    "",
    "Result",
    sampleResult(agentId),
    "",
    "This lane is in sample mode. Connect the CLI or an API key to run the real agent.",
  ].join("\n");
}

export function sampleSynthesis(goal: string, outputs: Array<{ agentId: AgentId; output: string }>): string {
  const names = outputs.map((item) => agentById(item.agentId)?.name ?? item.agentId).join(", ");
  return [
    "Director synthesis · sample",
    "",
    `Goal: ${short(goal, 240)}`,
    `Crew: ${names || "none"}`,
    "",
    "The crew finished a dry run. In live mode this note would merge their diffs, keep the strongest path, and list leftover risks.",
    "",
    "Next",
    "- Connect Hermes or another director key for a live plan.",
    "- Connect each agent's CLI or API key to replace sample lanes.",
  ].join("\n");
}

function angle(agentId: AgentId): string {
  switch (agentId) {
    case "codex":
      return "implementation and diffs";
    case "claude-code":
      return "review and edge cases";
    case "antigravity":
      return "plan and interface";
    case "grok-build":
      return "checks and ship readiness";
    default: {
      const exhaustive: never = agentId;
      return exhaustive;
    }
  }
}

function sampleResult(agentId: AgentId): string {
  switch (agentId) {
    case "codex":
      return "I would land a tight patch and a short test.";
    case "claude-code":
      return "I would list the real risks first, then the smaller notes.";
    case "antigravity":
      return "I would sketch the flow, then fill the missing screens.";
    case "grok-build":
      return "I would run the checks and say what is still unsafe to ship.";
    default: {
      const exhaustive: never = agentId;
      return exhaustive;
    }
  }
}

function short(text: string, max = 140): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

export async function streamSample(text: string, onChunk: (chunk: string) => void, signal: AbortSignal): Promise<string> {
  const size = 48;
  let out = "";
  for (let i = 0; i < text.length; i += size) {
    if (signal.aborted) throw new Error("Stopped");
    const part = text.slice(i, i + size);
    out += part;
    onChunk(part);
    await wait(18);
  }
  return out;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}