import { all, get, run } from '../db.js';
import { listSkills } from '../agent/skills.js';
import { listServers, saveServer, testServer, deleteServer, getServer } from '../mcp/manager.js';
import { mapLimit } from '../util.js';
import {
  GithubBlocked,
  listTree,
  parseRepoUrl,
  rawText,
  readme,
  repoInfo,
  repoToItem,
  searchCode,
  searchRepos,
  rateLimits,
  type TreeEntry,
} from './github.js';
import { buildTemplateQueries, rankRepos, SUGGESTIONS, keywords, FRAMEWORKS, STYLING, KINDS, type TemplateFacets } from './query.js';
import { searchRegistry, registryToItem, configFromReadme, materialize } from './mcp.js';
import { findSkills, describeSkill, installSkill, setSkillEnabled, removeSkill } from './skills.js';
import { planTemplate, installTemplate } from './templates.js';
import { officialPlugins, inspectPlugin, installPlugin } from './plugins.js';
import { CURATED_AGENTS, agentItem, agentFromMarkdown, installAgent, agentTemplates } from './agents.js';
import { MarketError, type ItemType, type MarketItem, type McpConfig, type Review } from './types.js';

// ——————————————————————————— curated ———————————————————————————

export const CURATED_TEMPLATE_REPOS = [
  'satnaing/shadcn-admin',
  'cruip/tailwind-dashboard-template',
  'dan5py/react-vite-shadcn-ui',
  'cruip/tailwind-landing-page-template',
  'kriasoft/react-starter-kit',
  'shadcn-ui/taxonomy',
];
export const CURATED_SKILL_REPOS = ['anthropics/skills', 'obra/superpowers'];

const npx = (pkg: string, extra: string[] = []): Pick<McpConfig, 'transport' | 'command' | 'args' | 'summary' | 'env'> => ({
  transport: 'stdio',
  command: 'npx',
  args: ['-y', pkg, ...extra],
  summary: `npx -y ${pkg}${extra.length ? ' ' + extra.join(' ') : ''}`,
  env: {},
});
const uvx = (pkg: string): Pick<McpConfig, 'transport' | 'command' | 'args' | 'summary' | 'env'> => ({ transport: 'stdio', command: 'uvx', args: [pkg], summary: `uvx ${pkg}`, env: {} });

export const CURATED_MCP: MarketItem[] = [
  {
    id: 'mcp:curated/memory',
    type: 'mcp',
    name: 'Memory (knowledge graph)',
    description: 'Persistent knowledge-graph memory any agent can read and write. Official reference server.',
    owner: 'modelcontextprotocol',
    repo: 'servers',
    path: 'src/memory',
    url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory',
    official: true,
    mcp: { ...npx('@modelcontextprotocol/server-memory@2.2.2'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/sequential-thinking',
    type: 'mcp',
    name: 'Sequential Thinking',
    description: 'Structured step-by-step reasoning tool for hard problems. Official reference server.',
    owner: 'modelcontextprotocol',
    repo: 'servers',
    path: 'src/sequentialthinking',
    url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking',
    official: true,
    mcp: { ...npx('@modelcontextprotocol/server-sequential-thinking@2.2.0'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/filesystem',
    type: 'mcp',
    name: 'Filesystem',
    description: 'Read and write files inside folders you allow on this Mac. Official reference server.',
    owner: 'modelcontextprotocol',
    repo: 'servers',
    path: 'src/filesystem',
    url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem',
    official: true,
    mcp: {
      ...npx('@modelcontextprotocol/server-filesystem@2.4.1', ['${ARG_DIRECTORY}']),
      inputs: [{ name: 'ARG_DIRECTORY', description: 'Absolute path of the folder the server may access, e.g. /Users/you/Documents/Cases', required: true }],
      derivedFrom: 'curated',
    },
  },
  {
    id: 'mcp:curated/fetch',
    type: 'mcp',
    name: 'Fetch',
    description: 'Fetch web pages and convert them to Markdown. Official reference server (Python, runs with uvx).',
    owner: 'modelcontextprotocol',
    repo: 'servers',
    path: 'src/fetch',
    url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/fetch',
    official: true,
    mcp: { ...uvx('mcp-server-fetch'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/git',
    type: 'mcp',
    name: 'Git',
    description: 'Read, search and manipulate Git repositories. Official reference server (uvx).',
    owner: 'modelcontextprotocol',
    repo: 'servers',
    path: 'src/git',
    url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/git',
    official: true,
    mcp: { ...uvx('mcp-server-git'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/time',
    type: 'mcp',
    name: 'Time',
    description: 'Current time and timezone conversion. Official reference server (uvx).',
    owner: 'modelcontextprotocol',
    repo: 'servers',
    path: 'src/time',
    url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/time',
    official: true,
    mcp: { ...uvx('mcp-server-time'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/playwright',
    type: 'mcp',
    name: 'Playwright browser',
    description: 'Let agents drive a real browser: navigate, click, fill forms, screenshot. By Microsoft.',
    owner: 'microsoft',
    repo: 'playwright-mcp',
    url: 'https://github.com/microsoft/playwright-mcp',
    official: true,
    mcp: { ...npx('@playwright/mcp@0.0.86'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/chrome-devtools',
    type: 'mcp',
    name: 'Chrome DevTools',
    description: 'Inspect and debug pages in Chrome: performance traces, network, console. By the Chrome team.',
    owner: 'ChromeDevTools',
    repo: 'chrome-devtools-mcp',
    url: 'https://github.com/ChromeDevTools/chrome-devtools-mcp',
    official: true,
    mcp: { ...npx('chrome-devtools-mcp@1.14.0'), inputs: [], derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/context7',
    type: 'mcp',
    name: 'Context7 docs',
    description: 'Up-to-date, version-specific library documentation for coding agents. Hosted by Upstash (remote).',
    owner: 'upstash',
    repo: 'context7',
    url: 'https://github.com/upstash/context7',
    mcp: { transport: 'http', url: 'https://mcp.context7.com/mcp', headers: {}, inputs: [], summary: 'Remote: https://mcp.context7.com/mcp', derivedFrom: 'curated' },
  },
  {
    id: 'mcp:curated/github',
    type: 'mcp',
    name: 'GitHub',
    description: 'Issues, pull requests, code search and repository management via GitHub’s official hosted MCP server.',
    owner: 'github',
    repo: 'github-mcp-server',
    url: 'https://github.com/github/github-mcp-server',
    official: true,
    mcp: {
      transport: 'http',
      url: 'https://api.githubcopilot.com/mcp/',
      headers: { Authorization: 'Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}' },
      inputs: [{ name: 'GITHUB_PERSONAL_ACCESS_TOKEN', description: 'A GitHub personal access token', required: true, secret: true }],
      summary: 'Remote: https://api.githubcopilot.com/mcp/',
      derivedFrom: 'curated',
    },
  },
].map((i) => ({ ...i, featured: true, image: i.owner ? `https://opengraph.githubassets.com/1/${i.owner}/${i.repo}` : undefined, avatar: `https://github.com/${i.owner}.png?size=64` }) as MarketItem);

// ——————————————————————————— installed state ———————————————————————————

function installedIndex() {
  const rows = all<{ kind: string; name: string; source: string; meta: string }>('SELECT kind, name, source, meta FROM installs');
  const sources = new Set(rows.map((r) => r.source).filter(Boolean));
  const servers = listServers();
  for (const s of servers) if (s.source) sources.add(s.source);
  const serverNames = new Set(servers.map((s) => s.name));
  const agentNames = new Set(rows.filter((r) => r.kind === 'agent').map((r) => r.name));
  const templateRepos = new Set(rows.filter((r) => r.kind === 'template').map((r) => r.name));
  return { sources, serverNames, agentNames, templateRepos };
}

function markInstalled(items: MarketItem[]): MarketItem[] {
  const idx = installedIndex();
  return items.map((i) => {
    const repoUrl = i.owner && i.repo ? `https://github.com/${i.owner}/${i.repo}` : '';
    let installed = false;
    if (i.type === 'template') installed = idx.templateRepos.has(`${i.owner}/${i.repo}`);
    else if (i.type === 'agent') installed = idx.agentNames.has(i.agent?.name ?? i.name);
    else if (i.type === 'mcp') installed = idx.sources.has(i.id) || idx.serverNames.has(mcpName(i));
    else installed = [...idx.sources].some((s) => s === i.url || (repoUrl && s.startsWith(repoUrl) && (!i.path || s.includes(i.path))));
    return { ...i, installed };
  });
}

export function mcpName(i: MarketItem) {
  return (i.name || i.id).toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'mcp-server';
}

// ——————————————————————————— featured ———————————————————————————

const memo = new Map<string, { at: number; v: any }>();
async function memoize<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  const v = await fn();
  memo.set(key, { at: Date.now(), v });
  return v;
}

/** One search call fetches metadata for all curated repos (OR'ed `repo:` qualifiers). */
async function reposByName(names: string[], type: ItemType): Promise<MarketItem[]> {
  try {
    const r = await searchRepos(names.map((n) => `repo:${n}`).join(' '), { perPage: names.length });
    const byName = new Map(r.items.map((x: any) => [String(x.full_name).toLowerCase(), x]));
    return names.map((n) => byName.get(n.toLowerCase())).filter(Boolean).map((x: any) => ({ ...repoToItem(x, type), featured: true }));
  } catch {
    return names.map((n) => {
      const [owner, repo] = n.split('/');
      return { id: `gh:${n}`, type, name: repo, description: '', owner, repo, url: `https://github.com/${n}`, image: `https://opengraph.githubassets.com/1/${n}`, featured: true };
    });
  }
}

/** Individual skills from a skills repo, each with its SKILL.md description. */
export async function skillsInRepo(owner: string, repo: string, ref = 'main', limit = 40): Promise<MarketItem[]> {
  return memoize(`skills:${owner}/${repo}@${ref}`, 60 * 60_000, async () => {
    const tree = await listTree(owner, repo, ref);
    const found = findSkills(tree).slice(0, limit);
    const described = await mapLimit(found, 8, async (s) => ({ s, d: await describeSkill(owner, repo, ref, s) }));
    return described.map(({ s, d }) => ({
      id: `gh:${owner}/${repo}#${s.dir}`,
      type: 'skill' as const,
      name: d.name,
      description: d.description,
      owner,
      repo,
      ref,
      path: s.dir,
      url: `https://github.com/${owner}/${repo}/tree/${ref}/${s.dir}`,
      avatar: `https://github.com/${owner}.png?size=64`,
      official: owner === 'anthropics',
      featured: true,
      topics: [`${s.files.length} files`],
    }));
  });
}

export async function featured() {
  const [templates, skillsA, skillRepos, plugins] = await Promise.all([
    memoize('feat:templates', 30 * 60_000, () => reposByName(CURATED_TEMPLATE_REPOS, 'template')),
    skillsInRepo('anthropics', 'skills').catch(() => [] as MarketItem[]),
    memoize('feat:skillrepos', 30 * 60_000, () => reposByName(CURATED_SKILL_REPOS.slice(1), 'skill')),
    officialPlugins().catch(() => [] as MarketItem[]),
  ]);
  return {
    templates: markInstalled(templates),
    skills: markInstalled([...skillsA, ...skillRepos]),
    mcp: markInstalled(CURATED_MCP),
    plugins: markInstalled(plugins.slice(0, 48).map((p) => ({ ...p, featured: true }))),
    agents: markInstalled(CURATED_AGENTS.map((a) => agentItem(a))),
    suggestions: SUGGESTIONS,
    facets: {
      framework: Object.entries(FRAMEWORKS).map(([id, f]) => ({ id, label: f.label })),
      styling: Object.entries(STYLING).map(([id, f]) => ({ id, label: f.label })),
      kind: Object.entries(KINDS).map(([id, f]) => ({ id, label: f.label })),
    },
    rateLimits,
  };
}

// ——————————————————————————— search ———————————————————————————

function matches(i: MarketItem, q: string) {
  const words = keywords(q);
  if (!words.length) return true;
  const hay = `${i.name} ${i.description} ${i.category ?? ''} ${(i.topics ?? []).join(' ')}`.toLowerCase();
  return words.some((w) => hay.includes(w));
}

export async function search(type: ItemType, q: string, facets: TemplateFacets = {}, page = 1): Promise<{ items: MarketItem[]; notes: string[] }> {
  const notes: string[] = [];
  const query = q.trim();
  if (type === 'template') {
    const queries = buildTemplateQueries(query, facets);
    const merged = new Map<string, MarketItem>();
    for (let i = 0; i < queries.length; i++) {
      if (i > 0 && merged.size >= 18) break; // spend extra searches only when results are thin
      try {
        const r = await searchRepos(queries[i], { page, perPage: 30 });
        for (const x of r.items) if (!merged.has(x.full_name)) merged.set(x.full_name, repoToItem(x, 'template'));
      } catch (e) {
        if (!merged.size) throw e;
        notes.push((e as Error).message);
        break;
      }
    }
    return { items: markInstalled(rankRepos([...merged.values()], query)), notes };
  }

  if (type === 'skill') {
    const local = (await skillsInRepo('anthropics', 'skills').catch(() => [])).filter((i) => matches(i, query));
    if (!query) return { items: markInstalled(local), notes };
    const out = new Map<string, MarketItem>(local.map((i) => [i.id, i]));
    try {
      const r = await searchCode(`${query} filename:SKILL.md`, { page, perPage: 40 });
      const hits = r.items.filter((x: any) => /(^|\/)SKILL\.md$/i.test(x.path));
      const items = hits.map((x: any) => {
        const dir = x.path.includes('/') ? x.path.slice(0, x.path.lastIndexOf('/')) : '';
        const repo = x.repository;
        return {
          id: `gh:${repo.full_name}#${dir}`,
          type: 'skill' as const,
          name: dir ? dir.split('/').pop()! : repo.name,
          description: repo.description ?? '',
          owner: repo.owner?.login,
          repo: repo.name,
          path: dir,
          url: `${repo.html_url}/tree/HEAD/${dir}`,
          avatar: repo.owner?.avatar_url,
          _skillPath: x.path,
        };
      });
      // Pull real descriptions from SKILL.md front matter for the top hits.
      await mapLimit(items.slice(0, 16), 8, async (it: any) => {
        try {
          const md = await rawText(it.owner, it.repo, 'HEAD', it._skillPath);
          const fm = md.match(/^---[\s\S]*?\ndescription:\s*(.+)\n/);
          const nm = md.match(/^---[\s\S]*?\nname:\s*(.+)\n/);
          if (fm) it.description = fm[1].replace(/^["']|["']$/g, '');
          if (nm) it.name = nm[1].replace(/^["']|["']$/g, '').trim();
        } catch {
          /* keep repo description */
        }
      });
      for (const it of items) {
        delete (it as any)._skillPath;
        if (!out.has(it.id)) out.set(it.id, it as MarketItem);
      }
    } catch (e) {
      notes.push(e instanceof GithubBlocked || (e as any).status === 401 || (e as any).status === 422 ? 'Code search needs a GitHub token — showing repository matches instead.' : (e as Error).message);
      try {
        const r = await searchRepos(`${keywords(query).join(' ')} skills SKILL.md in:name,description,readme archived:false`, { page, perPage: 30 });
        for (const x of r.items) out.set(`gh:${x.full_name}`, repoToItem(x, 'skill'));
      } catch (e2) {
        notes.push((e2 as Error).message);
      }
    }
    return { items: markInstalled([...out.values()]), notes };
  }

  if (type === 'mcp') {
    const curated = CURATED_MCP.filter((i) => matches(i, query));
    const [reg, ghRes] = await Promise.allSettled([
      searchRegistry(query, 40),
      query ? searchRepos(`${keywords(query).join(' ')} topic:mcp-server archived:false`, { perPage: 20, page }) : Promise.resolve({ items: [] as any[] }),
    ]);
    const items: MarketItem[] = [...curated];
    if (reg.status === 'fulfilled') items.push(...reg.value.servers.map(registryToItem));
    else notes.push(`MCP registry unavailable: ${reg.reason?.message ?? reg.reason}`);
    if (ghRes.status === 'fulfilled') {
      const seen = new Set(items.map((i) => `${i.owner}/${i.repo}`.toLowerCase()));
      for (const x of ghRes.value.items) if (!seen.has(String(x.full_name).toLowerCase())) items.push(repoToItem(x, 'mcp'));
    } else notes.push((ghRes.reason as Error)?.message ?? 'GitHub search failed');
    return { items: markInstalled(items), notes };
  }

  if (type === 'plugin') {
    const official = (await officialPlugins().catch(() => [])).filter((p) => matches(p, query));
    const items = [...official];
    if (query && official.length < 12) {
      try {
        const r = await searchRepos(`${keywords(query).join(' ')} claude code plugin in:name,description,readme archived:false`, { perPage: 20, page });
        for (const x of r.items) items.push(repoToItem(x, 'plugin'));
      } catch (e) {
        notes.push((e as Error).message);
      }
    }
    return { items: markInstalled(items), notes };
  }

  // agents
  const curated = CURATED_AGENTS.map((a) => agentItem(a)).filter((i) => matches(i, query));
  const items = [...curated];
  if (query) {
    try {
      const r = await searchRepos(`${keywords(query).join(' ')} claude subagents in:name,description,readme archived:false`, { perPage: 20, page });
      for (const x of r.items) items.push(repoToItem(x, 'agent'));
    } catch (e) {
      notes.push((e as Error).message);
    }
  }
  return { items: markInstalled(items), notes };
}

// ——————————————————————————— inspect ———————————————————————————

export function detectType(tree: TreeEntry[], under?: string): ItemType {
  const pre = under ? `${under.replace(/\/$/, '')}/` : '';
  const paths = tree.map((t) => t.path).filter((p) => p.startsWith(pre)).map((p) => p.slice(pre.length));
  if (paths.some((p) => p === '.claude-plugin/plugin.json' || p === '.claude-plugin/marketplace.json')) return 'plugin';
  if (paths.some((p) => /(^|\/)SKILL\.md$/i.test(p) && !p.includes('node_modules'))) return 'skill';
  if (paths.some((p) => /^(\.claude\/)?agents\/[^/]+\.md$/i.test(p)) && !paths.includes('index.html')) return 'agent';
  if (paths.some((p) => /(^|\/)(mcp|server)\.(ts|js|py)$/.test(p)) && paths.some((p) => /package\.json$|pyproject\.toml$/.test(p)) && !paths.includes('index.html')) return 'mcp';
  return 'template';
}

async function itemFromUrl(url: string, typeHint?: ItemType): Promise<{ item: MarketItem; tree: TreeEntry[] }> {
  const r = parseRepoUrl(url);
  const info = await repoInfo(r.owner, r.repo);
  const ref = r.ref ?? info.ref ?? 'main';
  const tree = await listTree(r.owner, r.repo, ref);
  let type = typeHint ?? detectType(tree, r.path);
  if (!typeHint && type === 'template') {
    // Repos describing themselves as MCP servers.
    const hay = `${info.name} ${info.description} ${(info.topics ?? []).join(' ')}`.toLowerCase();
    if (/\bmcp\b|model context protocol|mcp-server/.test(hay) && !tree.some((t) => t.path === 'index.html')) type = 'mcp';
  }
  return { item: { ...info, type, ref, path: r.path, id: `gh:${r.owner}/${r.repo}${r.path ? `#${r.path}` : ''}` }, tree };
}

const RISK = {
  template: 'Template code only runs inside the sandboxed preview (no access to your session, keys or files). Review it before you publish or deploy.',
  skill: 'Skills are instructions added to your agents’ prompts. A malicious skill could try to steer an agent (prompt injection) — read the SKILL.md below. Any scripts inside are only run if an agent with code tools chooses to.',
  mcpStdio: 'This MCP server runs as a program on this machine with your user’s permissions (API keys are stripped from its environment). Install only servers you trust.',
  mcpRemote: 'This MCP server is hosted by a third party: anything your agents send to its tools leaves this machine.',
};

export async function inspect(input: { url?: string; item?: MarketItem; type?: ItemType }): Promise<Review> {
  let item = input.item;
  let tree: TreeEntry[] | undefined;
  if (!item && input.url) ({ item, tree } = await itemFromUrl(input.url, input.type));
  if (!item) throw new MarketError('Nothing to inspect');
  const type = input.type ?? item.type;

  if (type === 'agent' && item.agent) {
    return {
      item,
      type,
      actions: [
        { kind: 'config', text: `Create agent “${item.agent.name}” with tools: ${item.agent.tools.join(', ') || 'none'}` },
        { kind: 'prompt', text: 'Its system prompt is shown below.' },
      ],
      risk: { level: 'low', notes: ['Agents only use the tools you give them, within the budget set in Settings.'] },
      agents: [item.agent],
    };
  }

  if (type === 'mcp' && item.mcp) {
    const remote = item.mcp.transport === 'http';
    return {
      item,
      type,
      mcp: item.mcp,
      inputs: item.mcp.inputs,
      actions: [
        { kind: 'config', text: `Add MCP server “${mcpName(item)}”` },
        remote ? { kind: 'network', text: `Connect to ${item.mcp.url}` } : { kind: 'run', text: `Run: ${item.mcp.summary}` },
        { kind: 'run', text: 'Start it once to list its tools (you can skip this test).' },
      ],
      risk: { level: remote ? 'medium' : 'high', notes: [remote ? RISK.mcpRemote : RISK.mcpStdio, ...(item.official ? ['Published by the vendor or the MCP project.'] : [])] },
    };
  }

  const owner = item.owner!;
  const repo = item.repo!;
  if (!owner || !repo) throw new MarketError('This item has no GitHub source to inspect');
  const ref = item.ref ?? (await repoInfo(owner, repo)).ref ?? 'main';
  tree ??= await listTree(owner, repo, ref);
  const base: Review = { item: { ...item, ref }, type, actions: [], risk: { level: 'low', notes: [] } };

  if (type === 'template') {
    const plan = await planTemplate(owner, repo, ref, item.path);
    const kb = Math.round(plan.total / 1024);
    return {
      ...base,
      files: plan.files.slice(0, 300).map((f) => ({ path: plan.subdir ? f.path.slice(plan.subdir.length + 1) : f.path, size: f.size })),
      framework: plan.framework.framework,
      subdir: plan.subdir,
      note: plan.framework.note,
      actions: [
        { kind: 'download', text: `Download ${plan.files.length} files (${kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`})${plan.subdir ? ` from ${plan.subdir}/` : ''}` },
        { kind: 'write', text: 'Create a new Builder project with them (dependencies, lockfiles and build output are skipped)' },
        { kind: 'run', text: 'Nothing is executed during import' },
      ],
      risk: { level: 'low', notes: [RISK.template] },
    };
  }

  if (type === 'skill') {
    const found = findSkills(tree, item.path || undefined);
    if (!found.length) throw new MarketError('No SKILL.md found in this repository.');
    const described = await mapLimit(found.slice(0, 60), 8, async (s) => ({ s, d: await describeSkill(owner, repo, ref, s) }));
    const first = described[0];
    return {
      ...base,
      skills: described.map(({ s, d }) => ({ dir: s.dir, name: d.name, description: d.description, files: s.files.length })),
      skillMd: first.d.md,
      files: first.s.files.map((f) => ({ path: f.path, size: f.size })),
      actions: [
        { kind: 'download', text: `Copy ${described.length === 1 ? 'this skill folder' : `the skills you pick (of ${described.length})`} into Atlas’s skills directory` },
        { kind: 'prompt', text: 'Agents with the Skills tool will see each skill’s name and description and can load it on demand' },
        { kind: 'run', text: 'Nothing is executed during install' },
      ],
      risk: { level: 'medium', notes: [RISK.skill] },
    };
  }

  if (type === 'plugin') {
    const pre = item.path ? `${item.path.replace(/\/$/, '')}/` : '';
    const isMarketplace = tree.some((t) => t.path === `${pre}.claude-plugin/marketplace.json`) && !tree.some((t) => t.path === `${pre}.claude-plugin/plugin.json`);
    if (isMarketplace && !item.pluginSource) {
      const { parseMarketplace } = await import('./plugins.js');
      const j = JSON.parse(await rawText(owner, repo, ref, `${pre}.claude-plugin/marketplace.json`));
      const plugins = parseMarketplace(j, { owner, repo, ref });
      // anthropics/skills-style marketplaces whose plugins are just skill lists: treat as skills repo.
      return {
        ...base,
        plugins: markInstalled(plugins),
        note: `This repository is a plugin marketplace listing ${plugins.length} plugins. Pick one to review and install.`,
        actions: [],
        risk: { level: 'low', notes: [] },
      };
    }
    const src = item.pluginSource ?? { owner, repo, ref, path: item.path };
    const insp = await inspectPlugin(src, src.ref ?? ref, item.topics?.some((t) => t.startsWith('skills/')) ? item.topics : undefined);
    const inputs = insp.mcpServers.flatMap((m) => m.config.inputs);
    const stdio = insp.mcpServers.some((m) => m.config.transport === 'stdio');
    return {
      ...base,
      item: { ...base.item, name: insp.name || item.name, description: insp.description || item.description },
      skills: insp.skills,
      mcpServers: insp.mcpServers,
      agents: insp.agents,
      commands: insp.commands,
      inputs,
      actions: [
        ...(insp.skills.length ? [{ kind: 'download' as const, text: `Install ${insp.skills.length} skill(s)` }] : []),
        ...insp.mcpServers.map((m) => ({ kind: (m.config.transport === 'stdio' ? 'run' : 'network') as 'run' | 'network', text: `MCP server “${m.name}”: ${m.config.summary}` })),
        ...(insp.agents.length ? [{ kind: 'config' as const, text: `Add ${insp.agents.length} sub-agent(s) as Atlas agent templates` }] : []),
        ...(insp.commands.length ? [{ kind: 'config' as const, text: `${insp.commands.length} slash command(s) are listed but not used by Atlas: ${insp.commands.slice(0, 6).join(' ')}` }] : []),
        ...(insp.hooks ? [{ kind: 'config' as const, text: 'Hooks are not installed (Atlas does not run plugin hooks)' }] : []),
      ],
      risk: {
        level: stdio ? 'high' : insp.mcpServers.length || insp.skills.length ? 'medium' : 'low',
        notes: [...(insp.skills.length ? [RISK.skill] : []), ...(stdio ? [RISK.mcpStdio] : insp.mcpServers.length ? [RISK.mcpRemote] : [])],
      },
    };
  }

  if (type === 'agent') {
    const pre = item.path ? `${item.path.replace(/\/$/, '')}/` : '';
    const files = tree.filter((t) => t.path.startsWith(pre) && /(^|\/)agents\/[^/]+\.md$/i.test(t.path)).slice(0, 80);
    const agents = (
      await mapLimit(files, 8, async (f) => {
        try {
          return agentFromMarkdown(await rawText(owner, repo, ref, f.path), `https://github.com/${owner}/${repo}/blob/${ref}/${f.path}`);
        } catch {
          return null;
        }
      })
    ).filter(Boolean) as NonNullable<ReturnType<typeof agentFromMarkdown>>[];
    if (!agents.length) throw new MarketError('No agent definitions (agents/*.md with name/description front matter) found.');
    return {
      ...base,
      agents,
      actions: [{ kind: 'config', text: `Create the agents you pick (of ${agents.length}) as Atlas agents` }],
      risk: { level: 'low', notes: ['Imported agents get only the Atlas tools mapped from their declared tools; review each system prompt.'] },
    };
  }

  // MCP from a GitHub repo: derive a config from the README or package.json.
  let derived: { name?: string; config: McpConfig } | null = null;
  const md = await readme(owner, repo, ref, item.path).catch(() => '');
  derived = configFromReadme(md);
  if (!derived) {
    try {
      const pkg = JSON.parse(await rawText(owner, repo, ref, `${item.path ? `${item.path}/` : ''}package.json`));
      if (pkg.name && !pkg.private) derived = { config: { transport: 'stdio', command: 'npx', args: ['-y', pkg.name], env: {}, inputs: [], summary: `npx -y ${pkg.name}`, derivedFrom: 'package.json' } };
    } catch {
      /* none */
    }
  }
  if (!derived) {
    return {
      ...base,
      readme: md.slice(0, 20_000),
      note: 'Couldn’t work out how to run this server automatically. Fill in the command or URL below (see the README).',
      mcp: { transport: 'stdio', command: '', args: [], env: {}, inputs: [], summary: '', derivedFrom: 'manual' },
      actions: [{ kind: 'config', text: 'Add an MCP server with the command or URL you provide' }],
      risk: { level: 'high', notes: [RISK.mcpStdio] },
    };
  }
  const remote = derived.config.transport === 'http';
  return {
    ...base,
    item: { ...base.item, mcp: derived.config },
    mcp: derived.config,
    inputs: derived.config.inputs,
    readme: md.slice(0, 20_000),
    actions: [
      { kind: 'config', text: `Add MCP server “${derived.name ?? mcpName(item)}” (config read from the ${derived.config.derivedFrom === 'readme' ? 'README' : 'package.json'} — check it)` },
      remote ? { kind: 'network', text: `Connect to ${derived.config.url}` } : { kind: 'run', text: `Run: ${derived.config.summary}` },
    ],
    risk: { level: remote ? 'medium' : 'high', notes: [remote ? RISK.mcpRemote : RISK.mcpStdio, 'This config was inferred automatically — compare it with the README before installing.'] },
  };
}

// ——————————————————————————— install ———————————————————————————

export interface InstallRequest {
  type: ItemType;
  item?: MarketItem;
  url?: string;
  options?: {
    name?: string;
    subdir?: string;
    skills?: string[];
    mcp?: string[];
    agents?: string[];
    values?: Record<string, string>;
    config?: McpConfig;
    test?: boolean;
  };
}

export async function install(req: InstallRequest, say: (msg: string) => void = () => {}) {
  let item = req.item;
  if (!item && req.url) item = (await itemFromUrl(req.url, req.type)).item;
  if (!item) throw new MarketError('Nothing to install');
  const o = req.options ?? {};
  const type = req.type ?? item.type;

  if (type === 'template') {
    const ref = item.ref ?? (await repoInfo(item.owner!, item.repo!)).ref ?? 'main';
    return { type, ...(await installTemplate({ owner: item.owner!, repo: item.repo!, ref, name: o.name, description: item.description, subdir: o.subdir ?? item.path, onProgress: say })) };
  }

  if (type === 'skill') {
    const ref = item.ref ?? (await repoInfo(item.owner!, item.repo!)).ref ?? 'main';
    const tree = await listTree(item.owner!, item.repo!, ref);
    const found = findSkills(tree, item.path || undefined);
    const chosen = o.skills?.length ? found.filter((s) => o.skills!.includes(s.dir)) : found.length === 1 ? found : found.filter((s) => s.dir === (item!.path ?? ''));
    if (!chosen.length) throw new MarketError(found.length > 1 ? 'Pick at least one skill to install.' : 'No SKILL.md found.');
    const installed = [];
    for (const s of chosen) {
      say(`Installing ${s.dir || item.repo}…`);
      installed.push(await installSkill({ owner: item.owner!, repo: item.repo!, ref, skill: s, source: `https://github.com/${item.owner}/${item.repo}/tree/${ref}/${s.dir}`, onProgress: say }));
    }
    return { type, skills: installed };
  }

  if (type === 'mcp') {
    const config = o.config ?? item.mcp;
    if (!config || (!config.command && !config.url)) throw new MarketError('Provide a command or URL for this MCP server.');
    const cfg = materialize(config, o.values ?? {});
    const name = (o.name || mcpName(item)).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40);
    const existing = getServer(name);
    say(`Saving MCP server “${name}”…`);
    const sid = saveServer({ id: existing?.id, name, transport: cfg.transport, command: cfg.command, args: cfg.args, env: cfg.env, url: cfg.url, headers: cfg.headers, enabled: 1, source: item.id.startsWith('mcp:') ? item.id : (item.url ?? item.id) });
    let tools: { name: string; description?: string }[] = [];
    let testError: string | undefined;
    if (o.test !== false) {
      say(cfg.transport === 'stdio' ? `Starting ${cfg.command} to list its tools (first run may download packages)…` : `Connecting to ${cfg.url}…`);
      try {
        tools = await testServer(sid);
      } catch (e) {
        testError = (e as Error).message;
      }
    }
    return { type, serverId: sid, name, tools, testError };
  }

  if (type === 'plugin') {
    const src = item.pluginSource ?? { owner: item.owner!, repo: item.repo!, ref: item.ref, path: item.path };
    const ref = src.ref ?? (await repoInfo(src.owner, src.repo)).ref ?? 'main';
    say('Reading plugin manifest…');
    const insp = await inspectPlugin(src, ref, item.topics?.some((t) => t.startsWith('skills/')) ? item.topics : undefined);
    const res = await installPlugin(insp, { skills: o.skills, mcp: o.mcp, agents: o.agents, values: o.values, onProgress: say });
    return { type, plugin: insp.name, ...res };
  }

  // agent
  let templates = item.agent ? [item.agent] : [];
  if (!templates.length) {
    const review = await inspect({ item, type: 'agent' });
    templates = (review.agents ?? []).filter((a) => !o.agents || o.agents.includes(a.name));
  }
  if (!templates.length) throw new MarketError('Pick at least one agent.');
  const created = [];
  for (const t of templates) {
    say(`Adding agent ${t.name}…`);
    created.push({ name: t.name, ...(await installAgent(t)) });
  }
  return { type, agents: created };
}

// ——————————————————————————— installed ———————————————————————————

export function installed() {
  const rows = all<any>('SELECT * FROM installs ORDER BY created_at DESC').map((r) => ({ ...r, meta: JSON.parse(r.meta || '{}') }));
  const skillRows = new Map(rows.filter((r) => r.kind === 'skill').map((r) => [r.name, r]));
  return {
    skills: listSkills().map((s) => ({ ...s, installId: skillRows.get(s.dir)?.id, installedAt: skillRows.get(s.dir)?.created_at })),
    mcp: listServers().map((s) => ({
      id: s.id,
      name: s.name,
      transport: s.transport,
      command: s.command,
      args: s.args,
      url: s.url,
      enabled: !!s.enabled,
      source: s.source,
      envKeys: Object.keys(s.env ?? {}),
      headerKeys: Object.keys(s.headers ?? {}),
      created_at: s.created_at,
    })),
    plugins: rows.filter((r) => r.kind === 'plugin'),
    agents: agentTemplates(),
    templates: rows.filter((r) => r.kind === 'template'),
  };
}

/** ids: "skill:<dir>", "mcp:<id>", or an installs row id. */
export function toggle(key: string, enabled?: boolean) {
  if (key.startsWith('skill:')) {
    const dir = key.slice(6);
    const cur = listSkills().find((s) => s.dir === dir);
    if (!cur) throw new MarketError('Skill not found', 404);
    setSkillEnabled(dir, enabled ?? !cur.enabled);
    return { enabled: enabled ?? !cur.enabled };
  }
  if (key.startsWith('mcp:')) {
    const s = getServer(key.slice(4));
    if (!s) throw new MarketError('Server not found', 404);
    const next = enabled ?? !s.enabled;
    saveServer({ ...s, enabled: next ? 1 : 0 });
    return { enabled: next };
  }
  const row = get<any>('SELECT * FROM installs WHERE id = ?', key);
  if (!row) throw new MarketError('Not found', 404);
  const next = enabled ?? !row.enabled;
  run('UPDATE installs SET enabled = ? WHERE id = ?', next ? 1 : 0, key);
  return { enabled: next };
}

export function remove(key: string) {
  if (key.startsWith('skill:')) return removeSkill(key.slice(6));
  if (key.startsWith('mcp:')) return deleteServer(key.slice(4));
  const row = get<any>('SELECT * FROM installs WHERE id = ?', key);
  if (!row) throw new MarketError('Not found', 404);
  if (row.kind === 'plugin') {
    const meta = JSON.parse(row.meta || '{}');
    for (const d of meta.skills ?? []) {
      try {
        removeSkill(d);
      } catch {
        /* already gone */
      }
    }
    for (const sid of meta.mcp ?? []) deleteServer(sid);
    for (const tid of meta.agents ?? []) run("DELETE FROM installs WHERE id = ? AND kind = 'agent'", tid);
  }
  if (row.kind === 'skill') {
    try {
      removeSkill(row.name);
      return;
    } catch {
      /* fall through */
    }
  }
  run('DELETE FROM installs WHERE id = ?', key);
}

export async function readmeFor(owner: string, repo: string, ref?: string, dir?: string) {
  return (await readme(owner, repo, ref, dir)).slice(0, 60_000);
}
