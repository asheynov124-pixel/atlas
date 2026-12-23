/** Client-side mirrors of the Marketplace API shapes. */
export type ItemType = 'template' | 'skill' | 'mcp' | 'plugin' | 'agent';

export interface EnvVarSpec {
  name: string;
  description?: string;
  required?: boolean;
  secret?: boolean;
  default?: string;
}

export interface McpConfig {
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  inputs: EnvVarSpec[];
  summary: string;
  derivedFrom: string;
}

export interface AgentTemplate {
  name: string;
  description: string;
  system: string;
  model?: string;
  tools: string[];
  kind?: string;
  source?: string;
}

export interface MarketItem {
  id: string;
  type: ItemType;
  name: string;
  description: string;
  owner?: string;
  repo?: string;
  ref?: string;
  path?: string;
  url?: string;
  homepage?: string;
  stars?: number;
  license?: string;
  updatedAt?: string;
  topics?: string[];
  language?: string;
  image?: string;
  avatar?: string;
  official?: boolean;
  featured?: boolean;
  installed?: boolean;
  category?: string;
  mcp?: McpConfig;
  agent?: AgentTemplate;
  pluginSource?: { owner: string; repo: string; ref?: string; path?: string };
  version?: string;
}

export interface Review {
  item: MarketItem;
  type: ItemType;
  actions: { kind: string; text: string }[];
  risk: { level: 'low' | 'medium' | 'high'; notes: string[] };
  files?: { path: string; size?: number }[];
  inputs?: EnvVarSpec[];
  skills?: { dir: string; name: string; description: string; files: number }[];
  skillMd?: string;
  mcp?: McpConfig;
  mcpServers?: { name: string; config: McpConfig }[];
  agents?: AgentTemplate[];
  commands?: string[];
  note?: string;
  framework?: string;
  subdir?: string;
  plugins?: MarketItem[];
  readme?: string;
}

export const TYPE_LABEL: Record<ItemType, string> = {
  template: 'Template',
  skill: 'Skill',
  mcp: 'MCP server',
  plugin: 'Plugin',
  agent: 'Agent',
};

export function fmtStars(n?: number) {
  if (n == null) return '';
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}
