import { sql } from "./db";
import type { AgentId, AgentRun, DirectorId, Mission, MissionEvent, MissionPlan, MissionStatus, RunMode, WorkflowId } from "./types";

type MissionRow = {
  id: string;
  title: string;
  goal: string;
  workflow_id: string;
  template_id: string | null;
  director_id: string;
  skill_ids: string[] | string;
  agent_ids: string[] | string;
  status: string;
  mode: string;
  plan: MissionPlan | string | null;
  synthesis: string;
  created_at: string | Date;
  updated_at: string | Date;
};

type RunRow = {
  id: string;
  mission_id: string;
  agent_id: string;
  task: string;
  status: string;
  mode: string;
  output: string;
  started_at: string | Date | null;
  finished_at: string | Date | null;
};

type EventRow = {
  id: number | string;
  mission_id: string;
  at: string | Date;
  kind: string;
  agent_id: string | null;
  payload: Record<string, unknown> | string;
};

export async function listMissions(): Promise<Mission[]> {
  await ensureReclaimed();
  const rows = await sql<MissionRow>("select * from missions order by created_at desc limit 50");
  const missions: Mission[] = [];
  for (const row of rows) {
    missions.push(await hydrate(row));
  }
  return missions;
}

export async function getMission(id: string): Promise<Mission | null> {
  await ensureReclaimed();
  const rows = await sql<MissionRow>("select * from missions where id = $1", [id]);
  return rows[0] ? hydrate(rows[0]) : null;
}

export async function insertMission(mission: Omit<Mission, "runs" | "plan" | "synthesis">): Promise<void> {
  await sql(
    `insert into missions (id, title, goal, workflow_id, template_id, director_id, skill_ids, agent_ids, status, mode, plan, synthesis, heartbeat_at)
     values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,null,'', now())`,
    [
      mission.id,
      mission.title,
      mission.goal,
      mission.workflowId,
      mission.templateId,
      mission.directorId,
      JSON.stringify(mission.skillIds),
      JSON.stringify(mission.agentIds),
      mission.status,
      mission.mode,
    ],
  );
}

export async function updateMission(
  id: string,
  patch: Partial<{ status: MissionStatus; plan: MissionPlan | null; synthesis: string; mode: RunMode }>,
): Promise<void> {
  const current = await getMission(id);
  if (!current) return;
  if (isTerminal(current.status) && patch.status && patch.status !== current.status) return;
  await sql(
    `update missions set status = $2, plan = $3::jsonb, synthesis = $4, mode = $5, heartbeat_at = now(), updated_at = now() where id = $1`,
    [
      id,
      patch.status ?? current.status,
      JSON.stringify(patch.plan === undefined ? current.plan : patch.plan),
      patch.synthesis ?? current.synthesis,
      patch.mode ?? current.mode,
    ],
  );
}

export async function insertRun(run: AgentRun): Promise<void> {
  await sql(
    `insert into agent_runs (id, mission_id, agent_id, task, status, mode, output, started_at, finished_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [run.id, run.missionId, run.agentId, run.task, run.status, run.mode, run.output, run.startedAt, run.finishedAt],
  );
}

export async function updateRun(id: string, patch: Partial<Pick<AgentRun, "status" | "output" | "startedAt" | "finishedAt">>): Promise<void> {
  const rows = await sql<RunRow>("select * from agent_runs where id = $1", [id]);
  const current = rows[0];
  if (!current) return;
  await sql(
    `update agent_runs set status = $2, output = $3, started_at = $4, finished_at = $5 where id = $1`,
    [
      id,
      patch.status ?? current.status,
      patch.output ?? current.output,
      patch.startedAt === undefined ? current.started_at : patch.startedAt,
      patch.finishedAt === undefined ? current.finished_at : patch.finishedAt,
    ],
  );
}

export async function updateRunProgress(id: string, output: string): Promise<void> {
  await sql(`update agent_runs set output = $2 where id = $1 and status = 'running'`, [id, output]);
}

export async function touchMissionHeartbeat(id: string): Promise<void> {
  await sql(
    `update missions set heartbeat_at = now()
     where id = $1 and status in ('queued', 'planning', 'awaiting-approval', 'running', 'synthesizing')`,
    [id],
  );
}

const reclaimCache = globalThis as unknown as { helmReclaimed?: Promise<void> };

export async function ensureReclaimed(): Promise<void> {
  reclaimCache.helmReclaimed ??= reclaimOrphanedMissions().catch((error: unknown) => {
    reclaimCache.helmReclaimed = undefined;
    throw error;
  });
  await reclaimCache.helmReclaimed;
}

async function reclaimOrphanedMissions(): Promise<void> {
  const shared = (process.env.DATABASE_URL?.trim() ?? "") !== "";
  if (shared) {
    await sql(
      `update missions set status = 'stopped', updated_at = now()
       where status in ('queued', 'planning', 'awaiting-approval', 'running', 'synthesizing')
         and (heartbeat_at is null or heartbeat_at < now() - interval '20 seconds')`,
    );
  } else {
    await sql(
      `update missions set status = 'stopped', updated_at = now()
       where status in ('queued', 'planning', 'awaiting-approval', 'running', 'synthesizing')`,
    );
  }
  await sql(
    `update agent_runs set status = 'stopped', finished_at = coalesce(finished_at, now())
     where status in ('queued', 'running')
       and mission_id in (select id from missions where status in ('stopped', 'failed', 'done'))`,
  );
}

function isTerminal(status: MissionStatus): boolean {
  return status === "done" || status === "failed" || status === "stopped";
}

export async function appendEvent(missionId: string, kind: string, agentId: AgentId | null, payload: Record<string, unknown>): Promise<void> {
  await sql(`insert into mission_events (mission_id, kind, agent_id, payload) values ($1,$2,$3,$4::jsonb)`, [
    missionId,
    kind,
    agentId,
    JSON.stringify(payload),
  ]);
}

export async function listEvents(missionId: string, after = 0): Promise<MissionEvent[]> {
  const rows = await sql<EventRow>(
    "select * from mission_events where mission_id = $1 and id > $2 order by id asc limit 500",
    [missionId, after],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    missionId: row.mission_id,
    at: iso(row.at),
    kind: row.kind,
    agentId: (row.agent_id as AgentId | null) ?? null,
    payload: asObject(row.payload),
  }));
}

async function hydrate(row: MissionRow): Promise<Mission> {
  const runs = await sql<RunRow>("select * from agent_runs where mission_id = $1 order by started_at nulls last, id", [row.id]);
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    workflowId: row.workflow_id as WorkflowId,
    templateId: row.template_id,
    directorId: row.director_id as DirectorId,
    skillIds: asStringArray(row.skill_ids),
    agentIds: asStringArray(row.agent_ids) as AgentId[],
    status: row.status as MissionStatus,
    mode: row.mode as RunMode,
    plan: asPlan(row.plan),
    synthesis: row.synthesis ?? "",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    runs: runs.map((run) => ({
      id: run.id,
      missionId: run.mission_id,
      agentId: run.agent_id as AgentId,
      task: run.task,
      status: run.status as AgentRun["status"],
      mode: run.mode as RunMode,
      output: run.output,
      startedAt: run.started_at ? iso(run.started_at) : null,
      finishedAt: run.finished_at ? iso(run.finished_at) : null,
    })),
  };
}

function asStringArray(value: string[] | string): string[] {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function asPlan(value: MissionPlan | string | null): MissionPlan | null {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value) as MissionPlan;
  } catch {
    return null;
  }
}

function asObject(value: Record<string, unknown> | string): Record<string, unknown> {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(String(value)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
