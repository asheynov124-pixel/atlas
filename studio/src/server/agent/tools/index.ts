import path from 'node:path';
import fs from 'node:fs';
import type { Tool } from '../loop.js';
import { fsTools } from './fs.js';
import { shellTool, codeTools } from './shell.js';
import { webTools } from './web.js';
import { memoryTools } from './memory.js';
import { subagentTool } from './subagent.js';
import { skillTools } from '../skills.js';
import { mcpTools } from '../../mcp/manager.js';
import { paths } from '../../config.js';
import { getSettings } from '../../settings.js';

/** Tool groups a user can switch on per agent in the Agent Builder. */
export const TOOL_CATALOG = [
  { id: 'web', label: 'Web search & reading', description: 'Search engines, academic, legal and code sources; read pages and PDFs.' },
  { id: 'research', label: 'Deep research', description: 'Run a full cited, verified research pass as a single tool call.' },
  { id: 'files', label: 'Workspace files', description: 'A private folder the agent can read and write across runs.' },
  { id: 'code', label: 'Code execution', description: 'Run JavaScript or Python snippets for experiments and analysis.' },
  { id: 'shell', label: 'Shell', description: 'Run shell commands in the agent workspace (off by default; enable in Settings).' },
  { id: 'memory', label: 'Long-term memory', description: 'Recall and save facts and lessons between runs.' },
  { id: 'skills', label: 'Skills', description: 'Load installed Agent Skills on demand.' },
  { id: 'subagents', label: 'Sub-agents', description: 'Delegate sub-tasks to copies of itself (recursion bounded by budget and depth).' },
] as const;

export type ToolGroup = (typeof TOOL_CATALOG)[number]['id'];

export interface AgentToolSpec {
  agentId: string;
  groups: string[];
  mcpServers?: string[];
  skills?: string[]; // undefined = all enabled skills
  maxDepth?: number;
  system: string;
  onNotice?: (msg: string) => void;
}

export function agentWorkspace(agentId: string) {
  const dir = path.join(paths.workspaces, 'agents', agentId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function buildAgentTools(spec: AgentToolSpec): Promise<(depth: number) => Tool[]> {
  const settings = getSettings();
  const ws = agentWorkspace(spec.agentId);
  const base: Tool[] = [];
  const g = new Set(spec.groups);
  if (g.has('web')) base.push(...webTools());
  if (g.has('research')) {
    const { researchTool } = await import('../../research/tool.js');
    base.push(researchTool());
  }
  if (g.has('files')) base.push(...fsTools(ws));
  if (g.has('code') && settings.agents.allowCodeExec) base.push(...codeTools(path.join(ws, '.scratch')));
  if (g.has('shell') && settings.agents.allowShell) base.push(shellTool(ws));
  if (g.has('memory')) base.push(...memoryTools(spec.agentId));
  if (g.has('skills')) base.push(...skillTools(spec.skills));
  if (spec.mcpServers?.length) base.push(...(await mcpTools(spec.mcpServers, spec.onNotice)));

  const maxDepth = spec.maxDepth ?? 2;
  const getTools = (depth: number): Tool[] => {
    if (!g.has('subagents') || depth >= maxDepth) return base;
    return [...base, subagentTool({ maxDepth, system: spec.system, getTools })];
  };
  return getTools;
}
