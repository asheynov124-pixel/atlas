/** Shared shapes for the Marketplace (server and API responses). */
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
  /** Static env/headers (non-secret) plus placeholders to be filled from `env` specs. */
  env?: Record<string, string>;
  headers?: Record<string, string>;
  /** Values the user must (or may) supply at install time. */
  inputs: EnvVarSpec[];
  /** Human summary, e.g. "npx -y @modelcontextprotocol/server-memory@2.2.2". */
  summary: string;
  /** Where the config was derived from. */
  derivedFrom: 'registry-package' | 'registry-remote' | 'readme' | 'package.json' | 'plugin' | 'manual' | 'curated';
}

export interface AgentTemplate {
  name: string;
  description: string;
  system: string;
  model?: string;
  tools: string[];
  kind?: 'standard' | 'researcher';
  mcpServers?: string[];
  source?: string;
}

export interface MarketItem {
  /** Stable id: gh:owner/repo[#path], mcp:<registry name>, agent:<slug>, plugin:<marketplace>/<name>. */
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
  /** For plugins listed in a marketplace.json — where the plugin's files live. */
  pluginSource?: { owner: string; repo: string; ref?: string; path?: string };
  version?: string;
}

export interface ReviewAction {
  kind: 'download' | 'write' | 'run' | 'network' | 'config' | 'prompt';
  text: string;
}

export interface Review {
  item: MarketItem;
  type: ItemType;
  actions: ReviewAction[];
  risk: { level: 'low' | 'medium' | 'high'; notes: string[] };
  files?: { path: string; size?: number }[];
  inputs?: EnvVarSpec[];
  /** Skills found in the repo/plugin: user can pick which to install. */
  skills?: { dir: string; name: string; description: string; files: number }[];
  skillMd?: string;
  mcp?: McpConfig;
  mcpServers?: { name: string; config: McpConfig }[];
  agents?: AgentTemplate[];
  commands?: string[];
  note?: string;
  framework?: string;
  subdir?: string;
  /** A plugin marketplace repo: the plugins it lists (inspect one to install it). */
  plugins?: MarketItem[];
  readme?: string;
}

export class MarketError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
