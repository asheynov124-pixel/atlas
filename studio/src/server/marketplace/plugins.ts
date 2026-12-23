import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { get, run } from '../db.js';
import { id, resolveInside, slugify } from '../util.js';
import { saveServer } from '../mcp/manager.js';
import { downloadFiles, listTree, parseRepoUrl, rawText, type TreeEntry } from './github.js';
import { findSkills, describeSkill, installSkill } from './skills.js';
import { parseMcpJson, materialize } from './mcp.js';
import { agentFromMarkdown, installAgent } from './agents.js';
import { filterListing, safeEntryPath } from './zip.js';
import { MarketError, type AgentTemplate, type McpConfig, type MarketItem } from './types.js';

/**
 * Claude Code plugins and plugin marketplaces. A plugin bundles skills, sub-agents, slash
 * commands, hooks and MCP servers. Atlas installs what it can use — skills, MCP servers,
 * and sub-agents (as agent templates) — and lists the rest so nothing is silently dropped.
 */
export interface PluginSource {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}

const MARKETPLACES = [
  { owner: 'anthropics', repo: 'claude-plugins-official', ref: 'main', label: 'Anthropic official' },
  { owner: 'anthropics', repo: 'skills', ref: 'main', label: 'Anthropic skills' },
];

export function resolvePluginSource(src: any, mp: { owner: string; repo: string; ref?: string }): PluginSource | null {
  if (typeof src === 'string') {
    const p = src.replace(/^\.\/?/, '').replace(/\/$/, '');
    if (p.split('/').includes('..')) return null;
    return { owner: mp.owner, repo: mp.repo, ref: mp.ref, path: p || undefined };
  }
  if (src && typeof src === 'object') {
    try {
      if (src.source === 'github' && src.repo) {
        const r = parseRepoUrl(src.repo);
        return { ...r, ref: src.ref ?? r.ref, path: src.path ?? r.path };
      }
      if ((src.source === 'url' || src.source === 'git-subdir' || src.source === 'git') && src.url && /github\.com/.test(src.url)) {
        const r = parseRepoUrl(src.url);
        return { owner: r.owner, repo: r.repo, ref: src.ref ?? r.ref, path: (src.path ?? r.path)?.replace(/^\.\/?/, '') || undefined };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function parseMarketplace(json: any, mp: { owner: string; repo: string; ref?: string; label?: string }): MarketItem[] {
  const out: MarketItem[] = [];
  for (const p of json?.plugins ?? []) {
    if (!p?.name) continue;
    const src = resolvePluginSource(p.source, mp);
    if (!src) continue;
    out.push({
      id: `plugin:${mp.owner}/${mp.repo}/${p.name}`,
      type: 'plugin',
      name: p.name,
      description: p.description ?? '',
      owner: src.owner,
      repo: src.repo,
      ref: src.ref,
      path: src.path,
      url: p.homepage ?? `https://github.com/${src.owner}/${src.repo}${src.path ? `/tree/${src.ref ?? 'main'}/${src.path}` : ''}`,
      category: p.category,
      official: mp.owner === 'anthropics' && !p.author?.name ? true : mp.owner === 'anthropics' && /anthropic/i.test(p.author?.name ?? ''),
      avatar: `https://github.com/${src.owner}.png?size=64`,
      pluginSource: src,
      // anthropics/skills lists skill paths inline:
      ...(Array.isArray(p.skills) ? { topics: p.skills.map((s: string) => s.replace(/^\.\//, '')) } : {}),
    });
  }
  return out;
}

let mpCache: { at: number; items: MarketItem[] } | null = null;
export async function officialPlugins(): Promise<MarketItem[]> {
  if (mpCache && Date.now() - mpCache.at < 60 * 60_000) return mpCache.items;
  const items: MarketItem[] = [];
  for (const mp of MARKETPLACES) {
    try {
      const j = JSON.parse(await rawText(mp.owner, mp.repo, mp.ref, '.claude-plugin/marketplace.json'));
      items.push(...parseMarketplace(j, mp));
    } catch {
      /* skip unreachable marketplace */
    }
  }
  mpCache = { at: Date.now(), items };
  return items;
}

export interface PluginInspection {
  name: string;
  description: string;
  version?: string;
  source: PluginSource;
  ref: string;
  skills: { dir: string; name: string; description: string; files: number }[];
  mcpServers: { name: string; config: McpConfig }[];
  agents: AgentTemplate[];
  commands: string[];
  hooks: boolean;
  usesPluginRoot: boolean;
  files: TreeEntry[];
}

export async function inspectPlugin(src: PluginSource, ref: string, inlineSkills?: string[]): Promise<PluginInspection> {
  const tree = await listTree(src.owner, src.repo, ref);
  const base = src.path ? `${src.path.replace(/\/$/, '')}/` : '';
  const inPlugin = tree.filter((e) => e.path.startsWith(base));
  const rel = (p: string) => p.slice(base.length);
  let manifest: any = {};
  const manifestPath = inPlugin.find((e) => rel(e.path) === '.claude-plugin/plugin.json');
  if (manifestPath) {
    try {
      manifest = JSON.parse(await rawText(src.owner, src.repo, ref, manifestPath.path));
    } catch {
      /* invalid manifest */
    }
  }
  // Skills: plugin skills/ folder, or explicit paths from a marketplace entry / manifest.
  let found = findSkills(tree, src.path);
  const explicit: string[] = inlineSkills ?? (Array.isArray(manifest.skills) ? manifest.skills : []);
  if (explicit.length) {
    const want = new Set(explicit.map((s) => `${base}${String(s).replace(/^\.\//, '').replace(/\/$/, '')}`.replace(/\/$/, '')));
    found = found.filter((s) => want.has(s.dir));
  }
  const skills = await Promise.all(
    found.slice(0, 60).map(async (s) => {
      const d = await describeSkill(src.owner, src.repo, ref, s);
      return { dir: s.dir, name: d.name, description: d.description, files: s.files.length };
    }),
  );
  // MCP servers: .mcp.json at the plugin root, or inline in plugin.json.
  let mcpServers: { name: string; config: McpConfig }[] = [];
  const mcpFile = inPlugin.find((e) => rel(e.path) === '.mcp.json');
  if (mcpFile) mcpServers = parseMcpJson(await rawText(src.owner, src.repo, ref, mcpFile.path));
  else if (manifest.mcpServers && typeof manifest.mcpServers === 'object') mcpServers = parseMcpJson(JSON.stringify({ mcpServers: manifest.mcpServers }));
  // Sub-agents and commands.
  const agentFiles = inPlugin.filter((e) => /^agents\/[^/]+\.md$/i.test(rel(e.path))).slice(0, 200);
  const agents: AgentTemplate[] = [];
  for (const a of agentFiles.slice(0, 60)) {
    try {
      const t = agentFromMarkdown(await rawText(src.owner, src.repo, ref, a.path), `https://github.com/${src.owner}/${src.repo}/blob/${ref}/${a.path}`);
      if (t) agents.push(t);
    } catch {
      /* skip unreadable */
    }
  }
  const commands = inPlugin.filter((e) => /^commands\/.+\.md$/i.test(rel(e.path))).map((e) => `/${path.posix.basename(e.path, '.md')}`);
  const usesPluginRoot = mcpServers.some((m) => JSON.stringify(m.config).includes('CLAUDE_PLUGIN_ROOT'));
  for (const m of mcpServers) m.config.inputs = m.config.inputs.filter((i) => i.name !== 'CLAUDE_PLUGIN_ROOT');
  return {
    name: manifest.name ?? (src.path ? path.posix.basename(src.path) : src.repo),
    description: manifest.description ?? '',
    version: manifest.version,
    source: src,
    ref,
    skills,
    mcpServers,
    agents,
    commands,
    hooks: inPlugin.some((e) => /^hooks\//.test(rel(e.path))) || !!manifest.hooks,
    usesPluginRoot,
    files: inPlugin,
  };
}

export async function installPlugin(
  insp: PluginInspection,
  opts: { skills?: string[]; mcp?: string[]; agents?: string[]; values?: Record<string, string>; onProgress?: (m: string) => void },
) {
  const say = opts.onProgress ?? (() => {});
  const { owner, repo } = insp.source;
  const ref = insp.ref;
  const sourceUrl = `https://github.com/${owner}/${repo}${insp.source.path ? `/tree/${ref}/${insp.source.path}` : ''}`;
  const installed = { skills: [] as string[], mcp: [] as string[], agents: [] as string[], agentIds: [] as string[], commands: insp.commands, pluginDir: undefined as string | undefined };

  // Plugin code (for MCP servers that run files from the plugin folder).
  if (insp.usesPluginRoot && (opts.mcp ?? insp.mcpServers.map((m) => m.name)).length) {
    const dir = path.join(config.dataDir, 'plugins', slugify(insp.name, 60));
    say('Downloading plugin files for its MCP server…');
    const base = insp.source.path ? `${insp.source.path}/` : '';
    const { keep } = filterListing(insp.files, { maxFiles: 400, maxTotal: 20 * 1024 * 1024 });
    const got = await downloadFiles(owner, repo, ref, keep.map((k) => k.path));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const [p, b] of Object.entries(got)) {
      const relP = safeEntryPath(p.slice(base.length));
      if (!relP) continue;
      const abs = resolveInside(dir, relP);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, b);
    }
    installed.pluginDir = dir;
  }

  const tree = await listTree(owner, repo, ref);
  const allSkills = findSkills(tree, insp.source.path);
  for (const s of insp.skills.filter((x) => !opts.skills || opts.skills.includes(x.dir))) {
    const skill = allSkills.find((f) => f.dir === s.dir);
    if (!skill) continue;
    say(`Installing skill ${s.name}…`);
    const r = await installSkill({ owner, repo, ref, skill, source: `https://github.com/${owner}/${repo}/tree/${ref}/${s.dir}` });
    installed.skills.push(r.dir);
  }
  for (const m of insp.mcpServers.filter((x) => !opts.mcp || opts.mcp.includes(x.name))) {
    say(`Adding MCP server ${m.name}…`);
    const values = { ...(opts.values ?? {}), ...(installed.pluginDir ? { CLAUDE_PLUGIN_ROOT: installed.pluginDir } : {}) };
    const cfg = materialize(m.config, values);
    const name = insp.mcpServers.length === 1 ? slugify(insp.name, 40) : slugify(`${insp.name}-${m.name}`, 50);
    const sid = saveServer({ name, transport: cfg.transport, command: cfg.command, args: cfg.args, env: cfg.env, url: cfg.url, headers: cfg.headers, enabled: 1, source: sourceUrl });
    installed.mcp.push(sid);
  }
  for (const a of insp.agents.filter((x) => !opts.agents || opts.agents.includes(x.name))) {
    const r = await installAgent(a);
    installed.agents.push(r.templateId);
    if (r.agentId) installed.agentIds.push(r.agentId);
  }
  if (!installed.skills.length && !installed.mcp.length && !installed.agents.length) {
    throw new MarketError('This plugin has nothing Atlas can install (no skills, MCP servers or sub-agents were selected).');
  }
  const existing = get<{ id: string }>("SELECT id FROM installs WHERE kind = 'plugin' AND source = ?", sourceUrl);
  const meta = JSON.stringify({ title: insp.name, description: insp.description, version: insp.version, ...installed, hooks: insp.hooks });
  if (existing) run('UPDATE installs SET meta = ?, name = ? WHERE id = ?', meta, insp.name, existing.id);
  else run('INSERT INTO installs (id, kind, name, source, meta, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)', id('ins_'), 'plugin', insp.name, sourceUrl, meta, Date.now());
  return installed;
}
