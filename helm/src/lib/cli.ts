import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { cliBinary, envKey } from "./probe";
import { safePrompt } from "./validate";
import type { AgentId } from "./types";

const TIMEOUT_MS = 8 * 60_000;
const MAX_OUTPUT = 24_000;

const AGENT_KEYS: Record<AgentId, string[]> = {
  "claude-code": ["ANTHROPIC_API_KEY"],
  codex: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  antigravity: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  "grok-build": ["XAI_API_KEY", "CURSOR_API_KEY"],
};

export function workspaceRoot(): string {
  return path.resolve(process.cwd(), "workspaces", "default");
}

export async function ensureWorkspace(): Promise<string> {
  const root = workspaceRoot();
  await mkdir(root, { recursive: true });
  return root;
}

export function cliArgs(agentId: AgentId, binary: string, prompt: string): string[] {
  const task = safePrompt(prompt);
  switch (agentId) {
    case "claude-code": {
      const args = ["-p", task, "--output-format", "text", "--permission-mode", "acceptEdits", "--allowedTools", "Bash,Read,Edit,Write", "--permission-prompts", "none"];
      if (envKey("ANTHROPIC_API_KEY")) args.unshift("--bare");
      return args;
    }
    case "codex":
      return ["exec", "--sandbox", "workspace-write", task];
    case "antigravity":
      return ["-p", task, "--output-format", "text"];
    case "grok-build":
      return binary === "grok"
        ? ["--no-auto-update", "-p", task, "--output-format", "plain"]
        : ["-p", task];
    default: {
      const exhaustive: never = agentId;
      return exhaustive;
    }
  }
}

export async function runCli(
  agentId: AgentId,
  prompt: string,
  onChunk: (text: string) => void,
  signal: AbortSignal,
): Promise<string> {
  if (signal.aborted) throw new Error("Stopped");
  const binary = cliBinary(agentId);
  if (!binary) throw new Error("CLI is not available");
  const cwd = await ensureWorkspace();
  if (signal.aborted) throw new Error("Stopped");
  const args = cliArgs(agentId, binary, prompt);
  return await new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("Stopped"));
      return;
    }
    const child = spawn(binary, args, {
      cwd,
      env: childEnv(agentId),
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });
    let output = "";
    const take = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      output = clip(output + text);
      onChunk(text);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
    }, TIMEOUT_MS);
    const onAbort = () => child.kill("SIGTERM");
    if (signal.aborted) child.kill("SIGTERM");
    else signal.addEventListener("abort", onAbort, { once: true });
    child.on("error", (error) => {
      cleanup();
      reject(error);
    });
    child.on("close", (code) => {
      cleanup();
      if (signal.aborted) {
        reject(new Error("Stopped"));
        return;
      }
      if (code === 0) resolve(output.trim() || `${binary} finished with no output.`);
      else reject(new Error(output.trim() || `${binary} exited with ${code}`));
    });
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  });
}

export function childEnv(agentId: AgentId): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV ?? "development", TERM: "dumb" };
  for (const key of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  for (const key of AGENT_KEYS[agentId]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function clip(text: string): string {
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n…` : text;
}
