import type { AgentId, AgentInfo, DirectorInfo, Skill, Template, Workflow } from "./types";

export const AGENTS: AgentInfo[] = [
  {
    id: "codex",
    name: "Codex",
    maker: "OpenAI",
    blurb: "Fast repository work, refactors, and tight diffs.",
    cli: "codex",
    color: "#3dd6b5",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    maker: "Anthropic",
    blurb: "Careful reading, reviews, and longer reasoning.",
    cli: "claude",
    color: "#e08a62",
  },
  {
    id: "antigravity",
    name: "Antigravity",
    maker: "Google",
    blurb: "Planning, UI, and multi-step workspace edits.",
    cli: "agy",
    color: "#7aa7e0",
  },
  {
    id: "grok-build",
    name: "Grok Build",
    maker: "SpaceXSI",
    blurb: "Ship-minded builds, checks, and follow-through.",
    cli: "grok",
    color: "#eceef2",
  },
];

export const DIRECTORS: DirectorInfo[] = [
  { id: "hermes", name: "Hermes", blurb: "Default director. Splits work and keeps the crew aligned." },
  { id: "claude", name: "Claude", blurb: "Direct with Anthropic when a Hermes key is not set." },
  { id: "gpt", name: "GPT", blurb: "Direct with OpenAI." },
  { id: "grok", name: "Grok", blurb: "Direct with xAI." },
  { id: "gemini", name: "Gemini", blurb: "Direct with Google." },
];

export const WORKFLOWS: Workflow[] = [
  { id: "solo", name: "Solo", blurb: "One agent takes the whole goal.", needsApproval: false },
  { id: "pair", name: "Pair", blurb: "Two agents split the work, then the director merges.", needsApproval: false },
  { id: "parallel", name: "Parallel", blurb: "Every selected agent works at once.", needsApproval: true },
  { id: "pipeline", name: "Pipeline", blurb: "Plan, build, review, polish, then ship-check.", needsApproval: true },
  { id: "race", name: "Race", blurb: "Same brief to each agent. Director picks the strongest.", needsApproval: true },
  { id: "review-loop", name: "Review loop", blurb: "One builds, another reviews, then a fix pass.", needsApproval: false },
  { id: "handoff", name: "Handoff", blurb: "Each agent continues from the last one's notes.", needsApproval: false },
];

export const SKILLS: Skill[] = [
  {
    id: "plan-first",
    name: "Plan first",
    blurb: "Write the approach before editing.",
    instruction: "Start with a short plan: files, risks, and the order of work. Then execute.",
  },
  {
    id: "small-diffs",
    name: "Small diffs",
    blurb: "Change only what the goal needs.",
    instruction: "Keep the diff small. Do not restyle unrelated code or rename things without cause.",
  },
  {
    id: "tests",
    name: "Tests",
    blurb: "Prove the change with a focused test.",
    instruction: "Add or update a focused test for the behavior you changed. Run it if you can.",
  },
  {
    id: "review",
    name: "Review",
    blurb: "Look for bugs, not taste.",
    instruction: "Review for correctness, edge cases, and regressions. Name the file and the failure.",
  },
  {
    id: "security",
    name: "Security",
    blurb: "Watch inputs, secrets, and commands.",
    instruction: "Treat visitor input as untrusted. Do not log secrets. Do not build shell strings from input.",
  },
  {
    id: "ui",
    name: "UI pass",
    blurb: "Keep the interface quiet and clear.",
    instruction: "Prefer a minimal layout, readable type, and one primary action. Check empty and error states.",
  },
  {
    id: "a11y",
    name: "Accessibility",
    blurb: "Keyboard, contrast, and labels.",
    instruction: "Use real buttons, labels, and focus states. Do not rely on color alone.",
  },
  {
    id: "docs",
    name: "Docs",
    blurb: "Leave a short note of what changed.",
    instruction: "Update the README only where a user would be wrong without it. Keep it short.",
  },
  {
    id: "perf",
    name: "Performance",
    blurb: "Avoid extra work on the hot path.",
    instruction: "Do not add polling, unbounded lists, or heavy work on first paint unless the goal needs it.",
  },
  {
    id: "git",
    name: "Git hygiene",
    blurb: "Leave a clean, reviewable change.",
    instruction: "Do not commit secrets. Keep generated files out of the change unless asked.",
  },
];

export const TEMPLATES: Template[] = [
  {
    id: "new-app",
    name: "New app",
    blurb: "A small product from one sentence.",
    goal: "Build a small, usable web app from this brief. Include a README with how to run it.",
    workflowId: "pipeline",
    skillIds: ["plan-first", "ui", "tests"],
    agentIds: ["codex", "claude-code", "antigravity", "grok-build"],
  },
  {
    id: "api",
    name: "API",
    blurb: "A route, validation, and tests.",
    goal: "Add or fix an HTTP API: validate input, return clear errors, and cover the happy path with a test.",
    workflowId: "review-loop",
    skillIds: ["small-diffs", "tests", "security"],
    agentIds: ["codex", "claude-code"],
  },
  {
    id: "bug",
    name: "Bug hunt",
    blurb: "Reproduce, fix, and prove it.",
    goal: "Find the bug, reproduce it, fix the cause, and add a test that would have caught it.",
    workflowId: "handoff",
    skillIds: ["plan-first", "tests", "small-diffs"],
    agentIds: ["claude-code", "codex", "grok-build"],
  },
  {
    id: "refactor",
    name: "Refactor",
    blurb: "Same behavior, clearer code.",
    goal: "Refactor the named area without changing behavior. Keep the public surface stable.",
    workflowId: "pair",
    skillIds: ["small-diffs", "tests", "review"],
    agentIds: ["codex", "claude-code"],
  },
  {
    id: "review",
    name: "Code review",
    blurb: "Independent reads, then a verdict.",
    goal: "Review the current change. List real bugs first, then smaller notes. Do not rewrite the code.",
    workflowId: "race",
    skillIds: ["review", "security"],
    agentIds: ["claude-code", "codex", "antigravity", "grok-build"],
  },
  {
    id: "ui-polish",
    name: "UI polish",
    blurb: "Layout, empty states, and mobile.",
    goal: "Polish the interface: spacing, type, empty states, and a usable mobile layout. Keep the design quiet.",
    workflowId: "parallel",
    skillIds: ["ui", "a11y"],
    agentIds: ["antigravity", "claude-code", "grok-build"],
  },
  {
    id: "tests",
    name: "Test suite",
    blurb: "Cover the risky paths.",
    goal: "Add tests for the risky paths: empty input, bad input, and the main success case.",
    workflowId: "pair",
    skillIds: ["tests", "small-diffs"],
    agentIds: ["codex", "grok-build"],
  },
  {
    id: "docs",
    name: "Docs",
    blurb: "Make the project runnable.",
    goal: "Write or repair the README so a new person can install, run, and verify the project.",
    workflowId: "solo",
    skillIds: ["docs"],
    agentIds: ["claude-code"],
  },
  {
    id: "security",
    name: "Security pass",
    blurb: "Inputs, secrets, and commands.",
    goal: "Audit the change for injection, secret leaks, and unsafe file or network access. Fix what you can prove.",
    workflowId: "review-loop",
    skillIds: ["security", "review", "tests"],
    agentIds: ["claude-code", "codex"],
  },
  {
    id: "ship",
    name: "Ship check",
    blurb: "Build, test, and leftover risks.",
    goal: "Run the project's checks, fix what fails, and list anything still unsafe to ship.",
    workflowId: "pipeline",
    skillIds: ["tests", "git", "docs"],
    agentIds: ["codex", "claude-code", "antigravity", "grok-build"],
  },
];

export function agentById(id: string): AgentInfo | undefined {
  return AGENTS.find((agent) => agent.id === id);
}

export function workflowById(id: string): Workflow | undefined {
  return WORKFLOWS.find((workflow) => workflow.id === id);
}

export function templateById(id: string): Template | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

export function skillById(id: string): Skill | undefined {
  return SKILLS.find((skill) => skill.id === id);
}

export function defaultAgentsFor(workflowId: string): AgentId[] {
  switch (workflowId) {
    case "solo":
      return ["codex"];
    case "pair":
    case "review-loop":
      return ["codex", "claude-code"];
    case "handoff":
      return ["claude-code", "codex", "grok-build"];
    case "parallel":
    case "pipeline":
    case "race":
      return ["codex", "claude-code", "antigravity", "grok-build"];
    default:
      return ["codex"];
  }
}

export function maxAgentsFor(workflowId: string): number {
  switch (workflowId) {
    case "solo":
      return 1;
    case "pair":
    case "review-loop":
      return 2;
    default:
      return 4;
  }
}
