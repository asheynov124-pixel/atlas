"use client";

import { useEffect, useMemo, useState } from "react";
import { AGENTS, DIRECTORS, SKILLS, TEMPLATES, WORKFLOWS, defaultAgentsFor, maxAgentsFor } from "@/lib/catalog";
import type {
  AgentId,
  DirectorId,
  Mission,
  Skill,
  StatusPayload,
  Template,
  WorkflowId,
} from "@/lib/types";

type View = "deck" | "missions" | "library" | "agents";

const emptyStatus: StatusPayload = { sample: true, published: false, cliAllowed: true, connections: [] };

export function Helm() {
  const [view, setView] = useState<View>("deck");
  const [status, setStatus] = useState<StatusPayload>(emptyStatus);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const [workflowId, setWorkflowId] = useState<WorkflowId>("parallel");
  const [directorId, setDirectorId] = useState<DirectorId>("hermes");
  const [skillIds, setSkillIds] = useState<string[]>(["plan-first", "small-diffs"]);
  const [agentIds, setAgentIds] = useState<AgentId[]>(defaultAgentsFor("parallel"));
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const active = missions.find((mission) => mission.id === activeId) ?? missions[0] ?? null;

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(activeId), 700);
    return () => clearInterval(timer);
  }, [activeId]);

  async function refresh(id?: string | null) {
    const [statusRes, listRes] = await Promise.all([fetch("/api/status"), fetch("/api/missions")]);
    if (statusRes.status === 401 || listRes.status === 401) {
      if (!sessionStorage.getItem("helm-reauth")) {
        sessionStorage.setItem("helm-reauth", "1");
        window.location.reload();
      }
      return;
    }
    sessionStorage.removeItem("helm-reauth");
    if (statusRes.ok) setStatus((await statusRes.json()) as StatusPayload);
    if (listRes.ok) {
      const data = (await listRes.json()) as { missions: Mission[] };
      setMissions(data.missions);
      if (!id && data.missions[0] && !activeId) setActiveId(data.missions[0].id);
    }
    const watch = id ?? activeId;
    if (watch) {
      const one = await fetch(`/api/missions/${watch}`);
      if (one.ok) {
        const data = (await one.json()) as { mission: Mission };
        setMissions((current) => {
          const index = current.findIndex((mission) => mission.id === data.mission.id);
          if (index === -1) return [data.mission, ...current];
          const next = current.slice();
          next[index] = data.mission;
          return next;
        });
      }
    }
  }

  function applyTemplate(template: Template) {
    setTemplateId(template.id);
    setGoal(template.goal);
    setWorkflowId(template.workflowId);
    setSkillIds(template.skillIds);
    setAgentIds(template.agentIds);
    setView("deck");
  }

  function toggleSkill(id: string) {
    setSkillIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(0, 8)));
  }

  function toggleAgent(id: AgentId) {
    const max = maxAgentsFor(workflowId);
    setAgentIds((current) => {
      if (current.includes(id)) return current.length === 1 ? current : current.filter((item) => item !== id);
      if (max === 1) return [id];
      if (current.length >= max) return [...current.slice(1), id];
      return [...current, id];
    });
  }

  const running = Boolean(active && ["queued", "planning", "awaiting-approval", "running", "synthesizing"].includes(active.status));

  async function start() {
    if (busy || running || !goal.trim()) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/missions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ goal, workflowId, directorId, skillIds, agentIds, templateId }),
      });
      const data = (await response.json()) as { mission?: Mission; error?: string };
      if (!response.ok || !data.mission) throw new Error(data.error || "Could not start");
      setActiveId(data.mission.id);
      setMissions((current) => [data.mission!, ...current]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!active) return;
    await fetch(`/api/missions/${active.id}/stop`, { method: "POST" });
    await refresh(active.id);
  }

  async function approve(ok: boolean) {
    if (!active) return;
    await fetch(`/api/missions/${active.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ok }),
    });
    await refresh(active.id);
  }

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <circle cx="32" cy="32" r="14" stroke="currentColor" strokeWidth="3" />
            <circle cx="32" cy="32" r="3.2" fill="currentColor" />
            <path d="M32 10v8M32 46v8M10 32h8M46 32h8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <b>Helm</b>
        </div>
        <nav className="nav">
          {(
            [
              ["deck", "Deck"],
              ["missions", "Missions"],
              ["library", "Library"],
              ["agents", "Agents"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </nav>
        <p className="hint">Codex, Claude Code, Antigravity, Grok Build. Hermes can direct the crew.</p>
      </aside>
      <section className="main">
        <header className="top">
          <h1>{titleFor(view)}</h1>
          {active && view === "deck" ? <span className="muted">{labelStatus(active.status)}</span> : null}
        </header>
        {status.sample ? (
          <p className="banner">
            <strong>Sample mode.</strong> Lanes play a dry run until a CLI or API key is available. Missions still plan, approve, and synthesize.
          </p>
        ) : (
          <p className="banner">Live connections are on. Sample lanes fill in only where a CLI or key is missing.</p>
        )}
        {view === "deck" ? (
          <Deck
            goal={goal}
            setGoal={setGoal}
            workflowId={workflowId}
            setWorkflowId={(id) => {
              setWorkflowId(id);
              setAgentIds(defaultAgentsFor(id));
            }}
            directorId={directorId}
            setDirectorId={setDirectorId}
            skillIds={skillIds}
            toggleSkill={toggleSkill}
            agentIds={agentIds}
            toggleAgent={toggleAgent}
            error={error}
            busy={busy}
            start={start}
            stop={stop}
            approve={approve}
            active={active}
            running={running}
          />
        ) : null}
        {view === "missions" ? (
          <div className="list">
            {missions.length === 0 ? <p className="muted">No missions yet. Start one from the deck.</p> : null}
            {missions.map((mission) => (
              <button
                key={mission.id}
                className="item"
                onClick={() => {
                  setActiveId(mission.id);
                  setView("deck");
                }}
              >
                <span>
                  <b>{mission.title}</b>
                  <br />
                  <small>
                    {mission.workflowId} · {mission.directorId} · {labelStatus(mission.status)}
                  </small>
                </span>
                <small>{new Date(mission.createdAt).toLocaleString()}</small>
              </button>
            ))}
          </div>
        ) : null}
        {view === "library" ? <Library applyTemplate={applyTemplate} toggleSkill={toggleSkill} skillIds={skillIds} /> : null}
        {view === "agents" ? <Agents status={status} /> : null}
      </section>
    </div>
  );
}

function Deck(props: {
  goal: string;
  setGoal: (value: string) => void;
  workflowId: WorkflowId;
  setWorkflowId: (id: WorkflowId) => void;
  directorId: DirectorId;
  setDirectorId: (id: DirectorId) => void;
  skillIds: string[];
  toggleSkill: (id: string) => void;
  agentIds: AgentId[];
  toggleAgent: (id: AgentId) => void;
  error: string;
  busy: boolean;
  start: () => void;
  stop: () => void;
  approve: (ok: boolean) => void;
  active: Mission | null;
  running: boolean;
}) {
  const lanes = useMemo(() => AGENTS, []);
  return (
    <div className="deck">
      <div className="composer">
        <textarea
          value={props.goal}
          onChange={(event) => props.setGoal(event.target.value)}
          placeholder="What should the crew build?"
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !props.running && !props.busy && props.goal.trim()) {
              props.start();
            }
          }}
        />
        <div className="row">
          {WORKFLOWS.map((workflow) => (
            <button
              key={workflow.id}
              className="chip"
              aria-pressed={props.workflowId === workflow.id}
              title={workflow.blurb}
              onClick={() => props.setWorkflowId(workflow.id)}
            >
              {workflow.name}
            </button>
          ))}
        </div>
        <div className="row">
          {DIRECTORS.map((director) => (
            <button
              key={director.id}
              className="chip"
              aria-pressed={props.directorId === director.id}
              title={director.blurb}
              onClick={() => props.setDirectorId(director.id)}
            >
              {director.name}
            </button>
          ))}
        </div>
        <div className="row">
          {AGENTS.map((agent) => (
            <button
              key={agent.id}
              className="chip"
              aria-pressed={props.agentIds.includes(agent.id)}
              onClick={() => props.toggleAgent(agent.id)}
            >
              {agent.name}
            </button>
          ))}
        </div>
        <div className="row">
          {SKILLS.map((skill) => (
            <button
              key={skill.id}
              className="chip"
              aria-pressed={props.skillIds.includes(skill.id)}
              title={skill.blurb}
              onClick={() => props.toggleSkill(skill.id)}
            >
              {skill.name}
            </button>
          ))}
          {props.running ? (
            <button className="ghost" onClick={props.stop}>
              Stop
            </button>
          ) : (
            <button className="go" disabled={props.busy || !props.goal.trim()} onClick={props.start}>
              Start crew
            </button>
          )}
        </div>
        {props.error ? <p className="muted">{props.error}</p> : null}
        {props.active?.status === "awaiting-approval" ? (
          <div className="row">
            <span className="muted">Director plan is ready. Approve to send the crew.</span>
            <button className="go" onClick={() => props.approve(true)}>
              Approve
            </button>
            <button className="ghost" onClick={() => props.approve(false)}>
              Decline
            </button>
          </div>
        ) : null}
      </div>
      {props.active?.plan ? (
        <div className="panel">
          <h2>Director plan</h2>
          <p className="muted">{props.active.plan.summary}</p>
        </div>
      ) : null}
      <div className="lanes">
        {lanes.map((agent) => {
          const runs = props.active?.runs.filter((run) => run.agentId === agent.id) ?? [];
          const latest = runs[runs.length - 1];
          return (
            <article key={agent.id} className="lane">
              <header>
                <div>
                  <h2>{agent.name}</h2>
                  <small>
                    {latest ? `${latest.mode} · ${latest.status}` : agent.blurb}
                  </small>
                </div>
                <span className={`dot ${dotClass(latest?.status)}`} />
              </header>
              <pre className="log">{runs.map((run) => run.output).filter(Boolean).join("\n\n") || "Idle"}</pre>
            </article>
          );
        })}
      </div>
      {props.active?.synthesis ? (
        <div className="panel">
          <h2>Synthesis</h2>
          <div className="synth">{props.active.synthesis}</div>
        </div>
      ) : null}
    </div>
  );
}

function Library(props: { applyTemplate: (template: Template) => void; toggleSkill: (id: string) => void; skillIds: string[] }) {
  return (
    <>
      <div className="grid">
        {TEMPLATES.map((template) => (
          <button key={template.id} className="card" onClick={() => props.applyTemplate(template)}>
            <b>{template.name}</b>
            <span>{template.blurb}</span>
          </button>
        ))}
      </div>
      <div className="grid">
        {WORKFLOWS.map((workflow) => (
          <div key={workflow.id} className="card">
            <b>{workflow.name}</b>
            <span>{workflow.blurb}</span>
          </div>
        ))}
      </div>
      <div className="grid">
        {SKILLS.map((skill: Skill) => (
          <button key={skill.id} className="card" onClick={() => props.toggleSkill(skill.id)}>
            <b>
              {skill.name}
              {props.skillIds.includes(skill.id) ? " · on" : ""}
            </b>
            <span>{skill.blurb}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Agents({ status }: { status: StatusPayload }) {
  return (
    <div className="agents">
      {AGENTS.map((agent) => {
        const connection = status.connections.find((item) => item.id === agent.id);
        return (
          <div key={agent.id} className="agent">
            <span className="swatch" style={{ background: agent.color }} />
            <div>
              <b>{agent.name}</b>
              <div className="muted">
                {agent.maker} · CLI {agent.cli} · {connection?.detail ?? "Checking…"}
              </div>
            </div>
            <small>{connection?.ready ? "Live" : "Sample"}</small>
          </div>
        );
      })}
      {DIRECTORS.map((director) => {
        const connection = status.connections.find((item) => item.id === director.id);
        return (
          <div key={director.id} className="agent">
            <span className="swatch" style={{ background: "#9eb6d4" }} />
            <div>
              <b>{director.name}</b>
              <div className="muted">{connection?.detail ?? director.blurb}</div>
            </div>
            <small>{connection?.ready ? "Live" : "Planner"}</small>
          </div>
        );
      })}
    </div>
  );
}

function titleFor(view: View): string {
  switch (view) {
    case "deck":
      return "Deck";
    case "missions":
      return "Missions";
    case "library":
      return "Library";
    case "agents":
      return "Agents";
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
}

function labelStatus(status: Mission["status"]): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "planning":
      return "Planning";
    case "awaiting-approval":
      return "Needs approval";
    case "running":
      return "Running";
    case "synthesizing":
      return "Synthesizing";
    case "done":
      return "Done";
    case "failed":
      return "Failed";
    case "stopped":
      return "Stopped";
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

function dotClass(status?: string): string {
  if (status === "running" || status === "queued") return "run";
  if (status === "done") return "done";
  if (status === "failed" || status === "stopped") return "fail";
  return "";
}
