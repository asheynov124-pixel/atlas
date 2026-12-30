import { AGENTS, skillById } from "./catalog";
import { completeDirector } from "./models";
import { directorApiReady, modeForDirector } from "./probe";
import { samplePlan, sampleSynthesis } from "./sample";
import type { AgentId, DirectorId, MissionPlan, PlanStep, WorkflowId } from "./types";
import { isAgentId } from "./validate";

export function skillBlock(skillIds: string[]): string {
  return skillIds
    .map((id) => skillById(id))
    .filter((skill) => skill)
    .map((skill) => `- ${skill!.name}: ${skill!.instruction}`)
    .join("\n");
}

export async function planMission(input: {
  directorId: DirectorId;
  goal: string;
  workflowId: WorkflowId;
  agentIds: AgentId[];
  skillIds: string[];
  signal: AbortSignal;
}): Promise<MissionPlan> {
  throwIfAborted(input.signal);
  if (modeForDirector(input.directorId) === "sample" && !directorApiReady(input.directorId)) {
    return samplePlan(input.goal, input.workflowId, input.agentIds);
  }
  const system = [
    "You are the director of a coding crew.",
    "Return JSON only, with keys summary (string) and steps (array).",
    "Each step has agentId, title, task, dependsOn (array of agentIds).",
    `Allowed agentId values: ${input.agentIds.join(", ")}.`,
    `Workflow: ${input.workflowId}.`,
  ].join(" ");
  const prompt = [
    `Goal:\n${input.goal}`,
    input.skillIds.length ? `Skills:\n${skillBlock(input.skillIds)}` : "",
    "Assign work so the crew can build together. Keep tasks concrete.",
  ]
    .filter(Boolean)
    .join("\n\n");
  try {
    const raw = await completeDirector(pickDirector(input.directorId), system, prompt, input.signal);
    throwIfAborted(input.signal);
    return parsePlan(raw, input.goal, input.workflowId, input.agentIds);
  } catch (error) {
    if (isAbort(error, input.signal)) throw error instanceof Error ? error : new Error("Stopped");
    return samplePlan(input.goal, input.workflowId, input.agentIds);
  }
}

export async function synthesizeMission(input: {
  directorId: DirectorId;
  goal: string;
  outputs: Array<{ agentId: AgentId; output: string }>;
  signal: AbortSignal;
}): Promise<string> {
  throwIfAborted(input.signal);
  if (modeForDirector(input.directorId) === "sample" && !directorApiReady(input.directorId)) {
    return sampleSynthesis(input.goal, input.outputs);
  }
  const system = "You are the director. Merge the crew's work into one short verdict: what landed, what conflicted, what remains.";
  const prompt = [
    `Goal:\n${input.goal}`,
    ...input.outputs.map((item) => `## ${item.agentId}\n${item.output.slice(0, 6000)}`),
  ].join("\n\n");
  try {
    const text = await completeDirector(pickDirector(input.directorId), system, prompt, input.signal);
    throwIfAborted(input.signal);
    return text || sampleSynthesis(input.goal, input.outputs);
  } catch (error) {
    if (isAbort(error, input.signal)) throw error instanceof Error ? error : new Error("Stopped");
    return sampleSynthesis(input.goal, input.outputs);
  }
}

export function isAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!error || typeof error !== "object") return false;
  return "name" in error && error.name === "AbortError";
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("Stopped");
}

export function agentSystem(agentId: AgentId, skillIds: string[]): string {
  const agent = AGENTS.find((item) => item.id === agentId);
  return [
    `You are ${agent?.name ?? agentId}, a coding agent on a crew.`,
    "Do the assigned task. Be concrete. Name files and decisions.",
    skillBlock(skillIds),
  ]
    .filter(Boolean)
    .join("\n");
}

function pickDirector(directorId: DirectorId): DirectorId {
  if (directorApiReady(directorId)) return directorId;
  if (directorApiReady("hermes")) return "hermes";
  if (directorApiReady("claude")) return "claude";
  if (directorApiReady("gpt")) return "gpt";
  if (directorApiReady("grok")) return "grok";
  if (directorApiReady("gemini")) return "gemini";
  return directorId;
}

function parsePlan(raw: string, goal: string, workflowId: WorkflowId, agentIds: AgentId[]): MissionPlan {
  const json = extractJson(raw);
  if (!json || typeof json !== "object") return samplePlan(goal, workflowId, agentIds);
  const record = json as { summary?: unknown; steps?: unknown };
  const steps: PlanStep[] = [];
  if (Array.isArray(record.steps)) {
    for (const step of record.steps) {
      if (!step || typeof step !== "object") continue;
      const item = step as Record<string, unknown>;
      if (!isAgentId(item.agentId) || !agentIds.includes(item.agentId)) continue;
      const task = typeof item.task === "string" ? item.task.trim() : "";
      if (!task) continue;
      const dependsOn = Array.isArray(item.dependsOn) ? item.dependsOn.filter(isAgentId) : [];
      steps.push({
        agentId: item.agentId,
        title: typeof item.title === "string" && item.title.trim() ? item.title.trim().slice(0, 80) : "Work",
        task: task.slice(0, 8000),
        dependsOn,
      });
    }
  }
  if (steps.length === 0) return samplePlan(goal, workflowId, agentIds);
  return {
    summary: typeof record.summary === "string" && record.summary.trim() ? record.summary.trim() : "Crew plan",
    steps,
  };
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
      } catch {
        return null;
      }
    }
    return null;
  }
}
