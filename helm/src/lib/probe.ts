import { spawnSync } from "node:child_process";
import { AGENTS, DIRECTORS } from "./catalog";
import type { AgentId, Connection, DirectorId, RunMode, StatusPayload } from "./types";

const CLI_FALLBACKS: Record<AgentId, string[]> = {
  codex: ["codex"],
  "claude-code": ["claude"],
  antigravity: ["agy"],
  "grok-build": ["grok", "agent"],
};

export function publishedHost(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export function cliAllowed(): boolean {
  if (publishedHost()) return false;
  return process.env.HELM_ALLOW_CLI !== "0";
}

export function commandExists(name: string): boolean {
  if (!/^[a-z0-9._-]+$/i.test(name)) return false;
  return spawnSync("sh", ["-c", `command -v ${name}`], { stdio: "ignore" }).status === 0;
}

export function cliBinary(agentId: AgentId): string | null {
  if (!cliAllowed()) return null;
  for (const name of CLI_FALLBACKS[agentId]) {
    if (commandExists(name)) return name;
  }
  return null;
}

export function envKey(...names: string[]): string {
  for (const name of names) {
    const value = process.env[name]?.trim() ?? "";
    if (value) return value;
  }
  return "";
}

export function agentApiReady(agentId: AgentId): boolean {
  switch (agentId) {
    case "codex":
      return Boolean(envKey("CODEX_API_KEY", "OPENAI_API_KEY"));
    case "claude-code":
      return Boolean(envKey("ANTHROPIC_API_KEY"));
    case "antigravity":
      return Boolean(envKey("GEMINI_API_KEY", "GOOGLE_API_KEY"));
    case "grok-build":
      return Boolean(envKey("XAI_API_KEY"));
    default: {
      const exhaustive: never = agentId;
      return exhaustive;
    }
  }
}

export function directorApiReady(directorId: DirectorId): boolean {
  switch (directorId) {
    case "hermes":
      return Boolean(envKey("OPENROUTER_API_KEY", "HERMES_API_KEY")) || ollamaReady();
    case "claude":
      return Boolean(envKey("ANTHROPIC_API_KEY"));
    case "gpt":
      return Boolean(envKey("OPENAI_API_KEY", "CODEX_API_KEY"));
    case "grok":
      return Boolean(envKey("XAI_API_KEY"));
    case "gemini":
      return Boolean(envKey("GEMINI_API_KEY", "GOOGLE_API_KEY"));
    default: {
      const exhaustive: never = directorId;
      return exhaustive;
    }
  }
}

export function ollamaReady(): boolean {
  return Boolean(envKey("OLLAMA_HOST")) || commandExists("ollama");
}

export function modeForAgent(agentId: AgentId): RunMode {
  if (cliBinary(agentId)) return "cli";
  if (agentApiReady(agentId)) return "api";
  return "sample";
}

export function modeForDirector(directorId: DirectorId): RunMode {
  if (directorApiReady(directorId)) return "api";
  if (directorId !== "hermes") {
    for (const fallback of DIRECTORS) {
      if (directorApiReady(fallback.id)) return "api";
    }
  }
  return "sample";
}

export function anyLive(): boolean {
  return AGENTS.some((agent) => modeForAgent(agent.id) !== "sample") || DIRECTORS.some((d) => directorApiReady(d.id));
}

export function statusPayload(): StatusPayload {
  const connections: Connection[] = [
    ...AGENTS.map((agent) => {
      const cli = Boolean(cliBinary(agent.id));
      const api = agentApiReady(agent.id);
      const mode = modeForAgent(agent.id);
      return {
        id: agent.id,
        name: agent.name,
        cli,
        api,
        ready: mode !== "sample",
        detail:
          mode === "cli"
            ? `${agent.cli} is on this computer`
            : mode === "api"
              ? "API key is set"
              : "Sample mode until a CLI or key is available",
      };
    }),
    ...DIRECTORS.map((director) => {
      const api = directorApiReady(director.id);
      return {
        id: director.id,
        name: director.name,
        cli: director.id === "hermes" && ollamaReady(),
        api,
        ready: api,
        detail: api ? "Director can call a live model" : "Built-in planner until a director key is set",
      };
    }),
  ];
  return {
    sample: !anyLive(),
    published: publishedHost(),
    cliAllowed: cliAllowed(),
    connections,
  };
}
