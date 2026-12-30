import { workflowById } from "./catalog";
import { runCli } from "./cli";
import { agentSystem, planMission, synthesizeMission } from "./director";
import { completeAgent } from "./models";
import { modeForAgent, modeForDirector } from "./probe";
import { sampleAgentOutput, streamSample } from "./sample";
import {
  appendEvent,
  getMission,
  insertMission,
  insertRun,
  updateMission,
  updateRun,
} from "./store";
import type { AgentId, AgentRun, Mission, PlanStep, RunMode } from "./types";
import type { MissionInput } from "./validate";

const MAX_ACTIVE = 2;
const controllers = new Map<string, AbortController>();
const approvals = new Map<string, { resolve: (ok: boolean) => void }>();

export function activeCount(): number {
  return controllers.size;
}

export async function createAndStart(input: MissionInput): Promise<Mission> {
  if (controllers.size >= MAX_ACTIVE) {
    throw new Error("Two missions are already running. Stop one before starting another.");
  }
  const id = `m_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const modes = input.agentIds.map((agentId) => modeForAgent(agentId));
  const mode: RunMode = modes.every((item) => item === "sample") && modeForDirector(input.directorId) === "sample" ? "sample" : modes.includes("cli") ? "cli" : "api";
  const now = new Date().toISOString();
  await insertMission({
    id,
    title: input.title,
    goal: input.goal,
    workflowId: input.workflowId,
    templateId: input.templateId,
    directorId: input.directorId,
    skillIds: input.skillIds,
    agentIds: input.agentIds,
    status: "queued",
    mode,
    createdAt: now,
    updatedAt: now,
  });
  const mission = await getMission(id);
  if (!mission) throw new Error("Mission was not saved");
  void runMission(id);
  return mission;
}

export function stopMission(id: string): void {
  controllers.get(id)?.abort();
  approvals.get(id)?.resolve(false);
}

export function approveMission(id: string, ok: boolean): boolean {
  const pending = approvals.get(id);
  if (!pending) return false;
  pending.resolve(ok);
  return true;
}

async function runMission(id: string): Promise<void> {
  const controller = new AbortController();
  controllers.set(id, controller);
  try {
    const mission = await getMission(id);
    if (!mission) return;
    await updateMission(id, { status: "planning" });
    await appendEvent(id, "status", null, { status: "planning" });
    const plan = await planMission({
      directorId: mission.directorId,
      goal: mission.goal,
      workflowId: mission.workflowId,
      agentIds: mission.agentIds,
      skillIds: mission.skillIds,
      signal: controller.signal,
    });
    await updateMission(id, { plan, status: "planning" });
    await appendEvent(id, "plan", null, { plan });

    const workflow = workflowById(mission.workflowId);
    if (workflow?.needsApproval) {
      await updateMission(id, { status: "awaiting-approval" });
      await appendEvent(id, "status", null, { status: "awaiting-approval" });
      const ok = await waitForApproval(id, controller.signal);
      if (!ok) {
        await updateMission(id, { status: "stopped" });
        await appendEvent(id, "status", null, { status: "stopped" });
        return;
      }
    }

    await updateMission(id, { status: "running" });
    await appendEvent(id, "status", null, { status: "running" });
    const outputs = await runSteps(mission, plan.steps, controller.signal);

    await updateMission(id, { status: "synthesizing" });
    await appendEvent(id, "status", null, { status: "synthesizing" });
    const synthesis = await synthesizeMission({
      directorId: mission.directorId,
      goal: mission.goal,
      outputs,
      signal: controller.signal,
    });
    await updateMission(id, { status: "done", synthesis });
    await appendEvent(id, "synthesis", null, { text: synthesis });
    await appendEvent(id, "status", null, { status: "done" });
  } catch (error) {
    const stopped = controller.signal.aborted;
    await updateMission(id, { status: stopped ? "stopped" : "failed" });
    await appendEvent(id, "status", null, {
      status: stopped ? "stopped" : "failed",
      error: error instanceof Error ? error.message : "Mission failed",
    });
  } finally {
    controllers.delete(id);
    approvals.delete(id);
  }
}

async function runSteps(
  mission: Mission,
  steps: PlanStep[],
  signal: AbortSignal,
): Promise<Array<{ agentId: AgentId; output: string }>> {
  const sequential = mission.workflowId === "pipeline" || mission.workflowId === "handoff" || mission.workflowId === "review-loop";
  const outputs: Array<{ agentId: AgentId; output: string }> = [];
  if (sequential) {
    for (const step of steps) {
      if (signal.aborted) throw new Error("Stopped");
      const prior = outputs.map((item) => `## ${item.agentId}\n${item.output}`).join("\n\n");
      const task = prior ? `${step.task}\n\nPrevious crew notes:\n${prior}` : step.task;
      const output = await runOne(mission, step.agentId, task, signal);
      outputs.push({ agentId: step.agentId, output });
    }
    return outputs;
  }
  const results = await Promise.all(steps.map((step) => runOne(mission, step.agentId, step.task, signal)));
  return steps.map((step, index) => ({ agentId: step.agentId, output: results[index] ?? "" }));
}

async function runOne(mission: Mission, agentId: AgentId, task: string, signal: AbortSignal): Promise<string> {
  const mode = modeForAgent(agentId);
  const run: AgentRun = {
    id: `r_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
    missionId: mission.id,
    agentId,
    task,
    status: "running",
    mode,
    output: "",
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  await insertRun(run);
  await appendEvent(mission.id, "agent-start", agentId, { runId: run.id, mode, task });
  let output = "";
  let lastWrite = 0;
  const onChunk = (chunk: string) => {
    output += chunk;
    const now = Date.now();
    if (now - lastWrite > 200) {
      lastWrite = now;
      void updateRun(run.id, { output });
    }
  };
  try {
    if (mode === "cli") {
      output = await runCli(agentId, `${agentSystem(agentId, mission.skillIds)}\n\n${task}`, onChunk, signal);
    } else if (mode === "api") {
      const text = await completeAgent(agentId, agentSystem(agentId, mission.skillIds), task, signal);
      await streamSample(text, onChunk, signal);
    } else {
      await streamSample(sampleAgentOutput(agentId, task), onChunk, signal);
    }
    await updateRun(run.id, { status: "done", output, finishedAt: new Date().toISOString() });
    await appendEvent(mission.id, "agent-done", agentId, { runId: run.id });
    return output;
  } catch (error) {
    const stopped = signal.aborted;
    await updateRun(run.id, {
      status: stopped ? "stopped" : "failed",
      output: output || (error instanceof Error ? error.message : "Failed"),
      finishedAt: new Date().toISOString(),
    });
    await appendEvent(mission.id, "agent-done", agentId, {
      runId: run.id,
      error: error instanceof Error ? error.message : "Failed",
    });
    if (stopped) throw error;
    return output || (error instanceof Error ? error.message : "Failed");
  }
}

function waitForApproval(id: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 10 * 60_000);
    approvals.set(id, {
      resolve: (ok) => {
        clearTimeout(timer);
        approvals.delete(id);
        resolve(ok);
      },
    });
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve(false);
      },
      { once: true },
    );
  });
}
