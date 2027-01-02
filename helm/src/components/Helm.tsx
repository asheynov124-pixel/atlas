"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AGENTS, DIRECTORS, SKILLS, TEMPLATES, WORKFLOWS, defaultAgentsFor, maxAgentsFor } from "@/lib/catalog";
import type {
  AgentId,
  DirectorId,
  Mission,
  StatusPayload,
  Template,
  WorkflowId,
} from "@/lib/types";

type View = "deck" | "missions" | "library" | "agents";

const emptyStatus: StatusPayload = { sample: true, published: false, cliAllowed: true, connections: [] };
const LIVE_STATUSES: Mission["status"][] = ["queued", "planning", "awaiting-approval", "running", "synthesizing"];

function isLive(status: Mission["status"]): boolean {
  return LIVE_STATUSES.includes(status);
}

function mergeMissionList(incoming: Mission[], current: Mission[], keepMissingActive: boolean, activeId: string | null): Mission[] {
  if (!keepMissingActive || !activeId || incoming.some((mission) => mission.id === activeId)) return incoming;
  const local = current.find((mission) => mission.id === activeId);
  return local ? [local, ...incoming] : incoming;
}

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
  const [actingId, setActingId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<"crew" | "skills" | null>(null);
  const refreshGen = useRef(0);
  const appliedGen = useRef(0);
  const listEpoch = useRef(0);
  const actingRef = useRef<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const hydrated = useRef(false);
  activeIdRef.current = activeId;

  const active = missions.find((mission) => mission.id === activeId) ?? null;

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(activeId), 700);
    return () => clearInterval(timer);
  }, [activeId]);

  useEffect(() => {
    function closeMenu(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".menu")) setOpenMenu(null);
    }
    document.addEventListener("mousedown", closeMenu);
    return () => document.removeEventListener("mousedown", closeMenu);
  }, []);

  async function refresh(id?: string | null) {
    const gen = ++refreshGen.current;
    const epoch = listEpoch.current;
    try {
      const [statusRes, listRes] = await Promise.all([fetch("/api/status"), fetch("/api/missions")]);
      if (statusRes.status === 401 || listRes.status === 401) {
        if (gen < appliedGen.current) return;
        if (!sessionStorage.getItem("helm-reauth")) {
          sessionStorage.setItem("helm-reauth", "1");
          window.location.reload();
        }
        return;
      }
      sessionStorage.removeItem("helm-reauth");
      const statusData = statusRes.ok ? ((await statusRes.json()) as StatusPayload) : null;
      const listData = listRes.ok ? ((await listRes.json()) as { missions: Mission[] }) : null;
      if (gen < appliedGen.current) return;
      appliedGen.current = gen;
      if (statusData) setStatus(statusData);
      if (listData) {
        const stale = epoch !== listEpoch.current;
        setMissions((current) => mergeMissionList(listData.missions, current, stale, activeIdRef.current));
        if (!hydrated.current) {
          hydrated.current = true;
          if (!activeIdRef.current) {
            const live = listData.missions.find((mission) => isLive(mission.status));
            if (live) setActiveId(live.id);
          }
        }
      }
      const watch = id ?? activeIdRef.current;
      if (!watch) return;
      const one = await fetch(`/api/missions/${watch}`);
      if (!one.ok) return;
      const data = (await one.json()) as { mission: Mission };
      if (gen < appliedGen.current) return;
      setMissions((current) => {
        const index = current.findIndex((mission) => mission.id === data.mission.id);
        if (index === -1) return [data.mission, ...current];
        const next = current.slice();
        next[index] = data.mission;
        return next;
      });
    } catch {
      // A later poll retries. A failed refresh must not block newer results.
    }
  }

  function applyTemplate(template: Template) {
    setTemplateId(template.id);
    setGoal(template.goal);
    setWorkflowId(template.workflowId);
    setSkillIds(template.skillIds);
    setAgentIds(template.agentIds);
    setActiveId(null);
    setError("");
    hydrated.current = true;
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

  const running = Boolean(active && isLive(active.status));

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
      listEpoch.current += 1;
      setActiveId(data.mission.id);
      setMissions((current) => [data.mission!, ...current.filter((mission) => mission.id !== data.mission!.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!active || actingRef.current === active.id) return;
    const id = active.id;
    actingRef.current = id;
    setActingId(id);
    try {
      const response = await fetch(`/api/missions/${id}/stop`, { method: "POST" });
      if (activeIdRef.current === id) {
        if (!response.ok) setError("Could not stop this mission.");
        else setError("");
      }
      await refresh(id);
    } finally {
      if (actingRef.current === id) actingRef.current = null;
      setActingId((current) => (current === id ? null : current));
    }
  }

  async function approve(ok: boolean) {
    if (!active || actingRef.current === active.id) return;
    const id = active.id;
    actingRef.current = id;
    setActingId(id);
    try {
      const response = await fetch(`/api/missions/${id}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ok }),
      });
      if (activeIdRef.current === id) {
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as { error?: string } | null;
          setError(data?.error || "Could not approve this plan.");
        } else {
          setError("");
        }
      }
      await refresh(id);
    } finally {
      if (actingRef.current === id) actingRef.current = null;
      setActingId((current) => (current === id ? null : current));
    }
  }

  const idle = view === "deck" && !active;

  return (
    <div className="app">
      <header className="bar">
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
            <button
              key={id}
              aria-current={view === id ? "page" : undefined}
              onClick={() => {
                setError("");
                if (id === "deck" && hydrated.current) {
                  const current = missions.find((mission) => mission.id === activeId);
                  if (!current || !isLive(current.status)) {
                    const live = missions.find((mission) => isLive(mission.status));
                    setActiveId(live?.id ?? null);
                  }
                }
                setView(id);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <span className="mode">{status.sample ? "Sample mode" : "Live"}</span>
      </header>

      {view === "deck" ? (
        <section className={idle ? "stage idle" : "stage"}>
          {idle ? (
            <div className="intro">
              <h1>What should the crew build?</h1>
              <p>One brief. A director plans it. The agents build together.</p>
            </div>
          ) : null}
          {idle ? (
            <Composer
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
              openMenu={openMenu}
              setOpenMenu={setOpenMenu}
            />
          ) : active ? (
            <MissionView
              mission={active}
              running={running}
              acting={actingId === active.id}
              error={error}
              stop={stop}
              approve={approve}
              onNew={() => {
                setError("");
                hydrated.current = true;
                setActiveId(null);
              }}
            />
          ) : null}
        </section>
      ) : null}

      {view === "missions" ? (
        <section className="page">
          <h1>Missions</h1>
          {missions.length === 0 ? <p className="empty">No missions yet.</p> : null}
          <div className="stack">
            {missions.map((mission) => (
              <button
                key={mission.id}
                className="row-btn"
                onClick={() => {
                  setError("");
                  setActiveId(mission.id);
                  setView("deck");
                }}
              >
                <span>
                  <b>{mission.title}</b>
                  <br />
                  <span>
                    {mission.workflowId} · {mission.directorId} · {labelStatus(mission.status)}
                  </span>
                </span>
                <span>{new Date(mission.createdAt).toLocaleString()}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {view === "library" ? <Library applyTemplate={applyTemplate} toggleSkill={toggleSkill} skillIds={skillIds} /> : null}
      {view === "agents" ? <Agents status={status} /> : null}
    </div>
  );
}

function Composer(props: {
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
  openMenu: "crew" | "skills" | null;
  setOpenMenu: (menu: "crew" | "skills" | null) => void;
}) {
  return (
    <div className="composer">
      <textarea
        value={props.goal}
        onChange={(event) => props.setGoal(event.target.value)}
        placeholder="Describe the work"
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !props.busy && props.goal.trim()) {
            props.start();
          }
        }}
      />
      <div className="tools">
        <select aria-label="Workflow" value={props.workflowId} onChange={(event) => props.setWorkflowId(event.target.value as WorkflowId)}>
          {WORKFLOWS.map((workflow) => (
            <option key={workflow.id} value={workflow.id}>
              {workflow.name}
            </option>
          ))}
        </select>
        <select aria-label="Director" value={props.directorId} onChange={(event) => props.setDirectorId(event.target.value as DirectorId)}>
          {DIRECTORS.map((director) => (
            <option key={director.id} value={director.id}>
              {director.name}
            </option>
          ))}
        </select>
        <details className="menu" open={props.openMenu === "crew"}>
          <summary
            onClick={(event) => {
              event.preventDefault();
              props.setOpenMenu(props.openMenu === "crew" ? null : "crew");
            }}
          >
            Crew · {props.agentIds.length}
          </summary>
          <div className="menu-panel">
            {AGENTS.map((agent) => (
              <label key={agent.id}>
                <input type="checkbox" checked={props.agentIds.includes(agent.id)} onChange={() => props.toggleAgent(agent.id)} />
                {agent.name}
              </label>
            ))}
          </div>
        </details>
        <details className="menu" open={props.openMenu === "skills"}>
          <summary
            onClick={(event) => {
              event.preventDefault();
              props.setOpenMenu(props.openMenu === "skills" ? null : "skills");
            }}
          >
            Skills · {props.skillIds.length}
          </summary>
          <div className="menu-panel tall">
            {SKILLS.map((skill) => (
              <label key={skill.id}>
                <input type="checkbox" checked={props.skillIds.includes(skill.id)} onChange={() => props.toggleSkill(skill.id)} />
                {skill.name}
              </label>
            ))}
          </div>
        </details>
        <button className="go" disabled={props.busy || !props.goal.trim()} onClick={props.start}>
          Start
        </button>
      </div>
      {props.error ? <p className="error">{props.error}</p> : null}
    </div>
  );
}

function MissionView(props: {
  mission: Mission;
  running: boolean;
  acting: boolean;
  error: string;
  stop: () => void;
  approve: (ok: boolean) => void;
  onNew: () => void;
}) {
  const lanes = useMemo(
    () => AGENTS.filter((agent) => props.mission.agentIds.includes(agent.id)),
    [props.mission.agentIds],
  );
  return (
    <div className="mission">
      <div className="mission-head">
        <div>
          <h1>{props.mission.title}</h1>
          <p>
            {labelStatus(props.mission.status)} · {props.mission.workflowId} · {props.mission.directorId}
          </p>
        </div>
        <div className="actions">
          {props.mission.status === "awaiting-approval" ? (
            <>
              <button className="go" disabled={props.acting} onClick={() => props.approve(true)}>
                Approve
              </button>
              <button className="ghost" disabled={props.acting} onClick={() => props.approve(false)}>
                Decline
              </button>
            </>
          ) : null}
          {props.running ? (
            <button className="ghost" disabled={props.acting} onClick={props.stop}>
              Stop
            </button>
          ) : (
            <button className="ghost" onClick={props.onNew}>
              New brief
            </button>
          )}
        </div>
      </div>
      {props.error ? <p className="error">{props.error}</p> : null}
      {props.mission.plan ? (
        <div className="panel">
          <h2>Plan</h2>
          <p className="plan">{props.mission.plan.summary}</p>
        </div>
      ) : null}
      <div className="lanes">
        {lanes.map((agent) => {
          const runs = props.mission.runs.filter((run) => run.agentId === agent.id);
          const latest = runs[runs.length - 1];
          return (
            <article key={agent.id} className="lane">
              <header>
                <div>
                  <h2>{agent.name}</h2>
                  <small>{latest ? `${latest.mode} · ${latest.status}` : "Waiting"}</small>
                </div>
                <span className={`dot ${dotClass(latest?.status)}`} />
              </header>
              <pre className="log">{runs.map((run) => run.output).filter(Boolean).join("\n\n") || "Waiting"}</pre>
            </article>
          );
        })}
      </div>
      {props.mission.synthesis ? (
        <div className="panel">
          <h2>Synthesis</h2>
          <div className="synth">{props.mission.synthesis}</div>
        </div>
      ) : null}
    </div>
  );
}

function Library(props: { applyTemplate: (template: Template) => void; toggleSkill: (id: string) => void; skillIds: string[] }) {
  return (
    <section className="page">
      <h1>Library</h1>
      <div className="section">
        <h2>Templates</h2>
        <div className="stack">
          {TEMPLATES.map((template) => (
            <button key={template.id} className="row-btn" onClick={() => props.applyTemplate(template)}>
              <span>
                <b>{template.name}</b>
                <br />
                <span>{template.blurb}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="section">
        <h2>Workflows</h2>
        <div className="stack">
          {WORKFLOWS.map((workflow) => (
            <div key={workflow.id} className="row">
              <span>
                <b>{workflow.name}</b>
                <br />
                <span>{workflow.blurb}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="section">
        <h2>Skills</h2>
        <div className="stack">
          {SKILLS.map((skill) => (
            <button key={skill.id} className="row-btn" onClick={() => props.toggleSkill(skill.id)}>
              <span>
                <b>{skill.name}</b>
                <br />
                <span>{skill.blurb}</span>
              </span>
              <span>{props.skillIds.includes(skill.id) ? "On" : "Off"}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function Agents({ status }: { status: StatusPayload }) {
  return (
    <section className="page">
      <h1>Agents</h1>
      <div className="stack">
        {AGENTS.map((agent) => {
          const connection = status.connections.find((item) => item.id === agent.id);
          return (
            <div key={agent.id} className="row">
              <span>
                <b>{agent.name}</b>
                <br />
                <span>
                  {agent.maker} · {connection?.detail ?? "Checking…"}
                </span>
              </span>
              <span>{connection?.ready ? "Live" : "Sample"}</span>
            </div>
          );
        })}
        {DIRECTORS.map((director) => {
          const connection = status.connections.find((item) => item.id === director.id);
          return (
            <div key={director.id} className="row">
              <span>
                <b>{director.name}</b>
                <br />
                <span>{connection?.detail ?? director.blurb}</span>
              </span>
              <span>{connection?.ready ? "Live" : "Director"}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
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
