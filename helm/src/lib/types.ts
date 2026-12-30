export const AGENT_IDS = ["codex", "claude-code", "antigravity", "grok-build"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const DIRECTOR_IDS = ["hermes", "claude", "gpt", "grok", "gemini"] as const;
export type DirectorId = (typeof DIRECTOR_IDS)[number];

export const WORKFLOW_IDS = ["solo", "pair", "parallel", "pipeline", "race", "review-loop", "handoff"] as const;
export type WorkflowId = (typeof WORKFLOW_IDS)[number];

export type RunMode = "cli" | "api" | "sample";
export type MissionStatus =
  | "queued"
  | "planning"
  | "awaiting-approval"
  | "running"
  | "synthesizing"
  | "done"
  | "failed"
  | "stopped";

export type AgentStatus = "idle" | "queued" | "running" | "done" | "failed" | "stopped";

export type AgentInfo = {
  id: AgentId;
  name: string;
  maker: string;
  blurb: string;
  cli: string;
  color: string;
};

export type DirectorInfo = {
  id: DirectorId;
  name: string;
  blurb: string;
};

export type Skill = {
  id: string;
  name: string;
  blurb: string;
  instruction: string;
};

export type Template = {
  id: string;
  name: string;
  blurb: string;
  goal: string;
  workflowId: WorkflowId;
  skillIds: string[];
  agentIds: AgentId[];
};

export type Workflow = {
  id: WorkflowId;
  name: string;
  blurb: string;
  needsApproval: boolean;
};

export type PlanStep = {
  agentId: AgentId;
  title: string;
  task: string;
  dependsOn: AgentId[];
};

export type MissionPlan = {
  summary: string;
  steps: PlanStep[];
};

export type AgentRun = {
  id: string;
  missionId: string;
  agentId: AgentId;
  task: string;
  status: AgentStatus;
  mode: RunMode;
  output: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type Mission = {
  id: string;
  title: string;
  goal: string;
  workflowId: WorkflowId;
  templateId: string | null;
  directorId: DirectorId;
  skillIds: string[];
  agentIds: AgentId[];
  status: MissionStatus;
  mode: RunMode;
  plan: MissionPlan | null;
  synthesis: string;
  createdAt: string;
  updatedAt: string;
  runs: AgentRun[];
};

export type MissionEvent = {
  id: number;
  missionId: string;
  at: string;
  kind: string;
  agentId: AgentId | null;
  payload: Record<string, unknown>;
};

export type Connection = {
  id: AgentId | DirectorId | "ollama";
  name: string;
  cli: boolean;
  api: boolean;
  ready: boolean;
  detail: string;
};

export type StatusPayload = {
  sample: boolean;
  published: boolean;
  cliAllowed: boolean;
  connections: Connection[];
};
