import { AGENT_IDS, DIRECTOR_IDS, WORKFLOW_IDS, type AgentId, type DirectorId, type WorkflowId } from "./types";
import { maxAgentsFor, skillById, templateById } from "./catalog";

export const MAX_GOAL = 8000;
export const MAX_TITLE = 80;
export const MAX_SKILLS = 8;

export type MissionInput = {
  title: string;
  goal: string;
  workflowId: WorkflowId;
  templateId: string | null;
  directorId: DirectorId;
  skillIds: string[];
  agentIds: AgentId[];
};

export function isAgentId(value: unknown): value is AgentId {
  return typeof value === "string" && (AGENT_IDS as readonly string[]).includes(value);
}

export function isDirectorId(value: unknown): value is DirectorId {
  return typeof value === "string" && (DIRECTOR_IDS as readonly string[]).includes(value);
}

export function isWorkflowId(value: unknown): value is WorkflowId {
  return typeof value === "string" && (WORKFLOW_IDS as readonly string[]).includes(value);
}

export function parseMissionInput(body: unknown): { ok: true; value: MissionInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a mission." };
  const raw = body as Record<string, unknown>;
  const goal = typeof raw.goal === "string" ? raw.goal.trim() : "";
  if (!goal) return { ok: false, error: "Say what the crew should build." };
  if (goal.length > MAX_GOAL) return { ok: false, error: "That brief is too long." };

  const workflowId = isWorkflowId(raw.workflowId) ? raw.workflowId : "parallel";
  const directorId = isDirectorId(raw.directorId) ? raw.directorId : "hermes";
  const templateId = typeof raw.templateId === "string" && templateById(raw.templateId) ? raw.templateId : null;

  const skillIds = uniqueStrings(raw.skillIds)
    .filter((id) => skillById(id))
    .slice(0, MAX_SKILLS);

  let agentIds = uniqueStrings(raw.agentIds).filter(isAgentId);
  if (agentIds.length === 0) agentIds = ["codex"];
  const maxAgents = maxAgentsFor(workflowId);
  if (agentIds.length > maxAgents) {
    return { ok: false, error: `${workflowId} takes at most ${maxAgents} agent${maxAgents === 1 ? "" : "s"}.` };
  }
  if ((workflowId === "pair" || workflowId === "review-loop") && agentIds.length < 2) {
    agentIds = agentIds[0] === "claude-code" ? ["claude-code", "codex"] : [agentIds[0] ?? "codex", "claude-code"];
    agentIds = uniqueStrings(agentIds).filter(isAgentId);
  }

  const titleSource = typeof raw.title === "string" ? raw.title.trim() : "";
  const title = (titleSource || goal.split("\n")[0] || "Untitled mission").slice(0, MAX_TITLE);

  return {
    ok: true,
    value: { title, goal, workflowId, templateId, directorId, skillIds, agentIds },
  };
}

export function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || out.includes(trimmed)) continue;
    out.push(trimmed);
  }
  return out;
}

export function safePrompt(text: string): string {
  const trimmed = text.trim();
  return `Helm task follows.\n\n${trimmed}`;
}
