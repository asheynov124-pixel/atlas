import type { EnvVarSpec, McpConfig, MarketItem } from './types.js';

/**
 * MCP servers: the official registry (registry.modelcontextprotocol.io) plus config
 * derivation. A registry entry lists packages (npm / PyPI / OCI) and/or remotes; we turn the
 * best one into a concrete command or URL and a list of inputs the user must fill in.
 */
const REGISTRY = 'https://registry.modelcontextprotocol.io/v0/servers';

export interface RegistryServer {
  name: string;
  title?: string;
  description?: string;
  version?: string;
  repository?: { url?: string; subfolder?: string };
  websiteUrl?: string;
  packages?: any[];
  remotes?: any[];
  status?: string;
  isLatest?: boolean;
  publishedAt?: string;
  updatedAt?: string;
}

function cmpVersion(a = '0', b = '0') {
  const pa = a.split(/[.-]/).map((x) => Number(x) || 0);
  const pb = b.split(/[.-]/).map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Normalise a raw registry response and keep only the latest version of each server. */
export function parseRegistry(json: any): { servers: RegistryServer[]; nextCursor?: string } {
  const byName = new Map<string, RegistryServer>();
  for (const entry of json?.servers ?? []) {
    const s = entry.server ?? entry;
    const meta = entry._meta?.['io.modelcontextprotocol.registry/official'] ?? {};
    if (!s?.name || meta.status === 'deleted') continue;
    const row: RegistryServer = {
      name: s.name,
      title: s.title,
      description: s.description,
      version: s.version,
      repository: s.repository,
      websiteUrl: s.websiteUrl,
      packages: s.packages ?? [],
      remotes: s.remotes ?? [],
      status: meta.status,
      isLatest: meta.isLatest,
      publishedAt: meta.publishedAt,
      updatedAt: meta.updatedAt,
    };
    const prev = byName.get(s.name);
    if (!prev || row.isLatest || (!prev.isLatest && cmpVersion(row.version, prev.version) > 0)) byName.set(s.name, row);
  }
  return { servers: [...byName.values()], nextCursor: json?.metadata?.nextCursor };
}

export async function searchRegistry(q: string, limit = 30, cursor?: string) {
  const params = new URLSearchParams({ limit: String(limit), version: 'latest' });
  if (q) params.set('search', q);
  if (cursor) params.set('cursor', cursor);
  const res = await fetch(`${REGISTRY}?${params}`, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`MCP registry error ${res.status}`);
  return parseRegistry(await res.json());
}

export async function getRegistryServer(name: string): Promise<RegistryServer | undefined> {
  const { servers } = await searchRegistry(name, 50);
  return servers.find((s) => s.name === name);
}

function envSpecs(list: any[] | undefined): EnvVarSpec[] {
  return (list ?? [])
    .filter((e) => e?.name)
    .map((e) => ({ name: e.name, description: e.description, required: !!e.isRequired, secret: !!e.isSecret, default: e.default ?? e.value }));
}

function argValues(list: any[] | undefined): { args: string[]; inputs: EnvVarSpec[] } {
  const args: string[] = [];
  const inputs: EnvVarSpec[] = [];
  for (const a of list ?? []) {
    if (a.type === 'named' && a.name) {
      const v = a.value ?? a.default;
      if (v != null) args.push(String(a.name), String(v));
      else if (a.isRequired) {
        const key = `ARG_${String(a.name).replace(/^-+/, '').replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
        args.push(String(a.name), `\${${key}}`);
        inputs.push({ name: key, description: a.description ?? `Value for ${a.name}`, required: true });
      }
    } else if (a.type === 'positional') {
      const v = a.value ?? a.default;
      if (v != null) args.push(String(v));
      else if (a.isRequired) {
        const key = `ARG_${(a.valueHint ?? 'VALUE').replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
        args.push(`\${${key}}`);
        inputs.push({ name: key, description: a.description ?? 'Required argument', required: true });
      }
    }
  }
  return { args, inputs };
}

/** Pick the best way to run a registry server: local npm > PyPI > remote > OCI. */
export function configFromRegistry(s: RegistryServer): McpConfig | null {
  const pkgs = s.packages ?? [];
  const order = ['npm', 'pypi', 'oci'];
  const stdio = pkgs
    .filter((p) => (p.transport?.type ?? 'stdio') === 'stdio' && order.includes(p.registryType))
    .sort((a, b) => order.indexOf(a.registryType) - order.indexOf(b.registryType));
  const remote = (s.remotes ?? []).find((r) => r.type === 'streamable-http') ?? (s.remotes ?? [])[0];

  // Prefer a hosted remote when there's no simple local package.
  const pkg = stdio[0];
  if (pkg && pkg.registryType !== 'oci') {
    const rt = argValues(pkg.runtimeArguments);
    const pa = argValues(pkg.packageArguments);
    const inputs = [...envSpecs(pkg.environmentVariables), ...rt.inputs, ...pa.inputs];
    if (pkg.registryType === 'npm') {
      const spec = pkg.version ? `${pkg.identifier}@${pkg.version}` : pkg.identifier;
      const pre = rt.args.length ? rt.args : ['-y'];
      const args = [...pre, spec, ...pa.args];
      return { transport: 'stdio', command: 'npx', args, inputs, summary: `npx ${args.join(' ')}`, derivedFrom: 'registry-package', env: {} };
    }
    const spec = pkg.version ? `${pkg.identifier}@${pkg.version}` : pkg.identifier;
    const args = [...rt.args, spec, ...pa.args];
    return { transport: 'stdio', command: 'uvx', args, inputs, summary: `uvx ${args.join(' ')}`, derivedFrom: 'registry-package', env: {} };
  }
  if (remote?.url) {
    const headers: Record<string, string> = {};
    const inputs: EnvVarSpec[] = [];
    for (const h of remote.headers ?? []) {
      const key = String(h.name).replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
      if (h.value && !/\{/.test(h.value)) headers[h.name] = h.value;
      else {
        headers[h.name] = h.value ? String(h.value).replace(/\{([^}]+)\}/g, '${$1}') : `\${${key}}`;
        if (h.value) for (const m of String(h.value).matchAll(/\{([^}]+)\}/g)) inputs.push({ name: m[1], description: h.description, required: !!h.isRequired, secret: !!h.isSecret });
        else inputs.push({ name: key, description: h.description ?? `Header ${h.name}`, required: !!h.isRequired, secret: !!h.isSecret });
      }
    }
    return { transport: 'http', url: remote.url, headers, inputs, summary: `Remote: ${remote.url}`, derivedFrom: 'registry-remote' };
  }
  if (pkg?.registryType === 'oci') {
    const inputs = envSpecs(pkg.environmentVariables);
    const image = pkg.version && !String(pkg.identifier).includes(':') ? `${pkg.identifier}:${pkg.version}` : pkg.identifier;
    const args = ['run', '-i', '--rm', ...inputs.flatMap((e) => ['-e', e.name]), image];
    return { transport: 'stdio', command: 'docker', args, inputs, summary: `docker ${args.join(' ')}`, derivedFrom: 'registry-package', env: {} };
  }
  return null;
}

export function registryToItem(s: RegistryServer): MarketItem {
  const repoUrl = s.repository?.url;
  const m = repoUrl?.match(/github\.com\/([^/]+)\/([^/.#?]+)/);
  const short = s.name.split('/').pop() ?? s.name;
  return {
    id: `mcp:${s.name}`,
    type: 'mcp',
    name: s.title || short,
    description: s.description ?? '',
    owner: m?.[1],
    repo: m?.[2],
    path: s.repository?.subfolder,
    url: repoUrl ?? s.websiteUrl,
    homepage: s.websiteUrl,
    updatedAt: s.updatedAt ?? s.publishedAt,
    version: s.version,
    image: m ? `https://opengraph.githubassets.com/1/${m[1]}/${m[2]}` : undefined,
    avatar: m ? `https://github.com/${m[1]}.png?size=64` : undefined,
    category: s.name.split('/')[0],
    mcp: configFromRegistry(s) ?? undefined,
  };
}

/** `${VAR}` placeholders → input specs. */
export function placeholders(values: string[]): string[] {
  const out = new Set<string>();
  for (const v of values) for (const m of v.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) out.add(m[1]);
  return [...out];
}

/** Convert one Claude-style server entry ({command,args,env} or {type:'http',url,headers}). */
export function configFromClaudeEntry(entry: any, derivedFrom: McpConfig['derivedFrom'] = 'plugin'): McpConfig | null {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.url || entry.type === 'http' || entry.type === 'sse' || entry.type === 'streamable-http') {
    if (!entry.url) return null;
    const headers: Record<string, string> = { ...(entry.headers ?? {}) };
    const vars = placeholders([entry.url, ...Object.values(headers).map(String)]);
    return {
      transport: 'http',
      url: entry.url,
      headers,
      inputs: vars.map((v) => ({ name: v, required: true, secret: /TOKEN|KEY|SECRET|PASSWORD/i.test(v) })),
      summary: `Remote: ${entry.url}`,
      derivedFrom,
    };
  }
  if (!entry.command) return null;
  const args: string[] = (entry.args ?? []).map(String);
  const env: Record<string, string> = Object.fromEntries(Object.entries(entry.env ?? {}).map(([k, v]) => [k, String(v)]));
  const inputs: EnvVarSpec[] = [];
  for (const [k, v] of Object.entries(env)) {
    // Literal placeholders like "<YOUR_TOKEN>" or empty strings are things the user must provide.
    if (!v || /^<.*>$|YOUR_|your[-_ ]|xxx/i.test(v) || /\$\{/.test(v)) {
      inputs.push({ name: k, required: true, secret: /TOKEN|KEY|SECRET|PASSWORD/i.test(k) });
      env[k] = `\${${k}}`;
    }
  }
  for (const v of placeholders(args)) if (!inputs.some((i) => i.name === v)) inputs.push({ name: v, required: true });
  // Plugin manifests use ${CLAUDE_PLUGIN_ROOT}; those servers ship code inside the plugin.
  return { transport: 'stdio', command: String(entry.command), args, env, inputs, summary: [entry.command, ...args].join(' '), derivedFrom };
}

/** Parse a `.mcp.json` (either { mcpServers: {...} } or a bare map). */
export function parseMcpJson(text: string): { name: string; config: McpConfig }[] {
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    return [];
  }
  const map = j?.mcpServers ?? j?.servers ?? j;
  if (!map || typeof map !== 'object') return [];
  const out: { name: string; config: McpConfig }[] = [];
  for (const [name, entry] of Object.entries(map)) {
    const c = configFromClaudeEntry(entry, 'plugin');
    if (c) out.push({ name, config: c });
  }
  return out;
}

/** Find a Claude-Desktop-style config block or an `npx` line in a README. */
export function configFromReadme(md: string): { name?: string; config: McpConfig } | null {
  for (const block of md.matchAll(/```(?:json|jsonc)?\s*\n([\s\S]*?)```/g)) {
    const body = block[1].replace(/\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1');
    try {
      const j = JSON.parse(body);
      const map = j.mcpServers ?? j.servers ?? j.mcp?.servers;
      if (map && typeof map === 'object') {
        const [name, entry] = Object.entries(map)[0] ?? [];
        const c = configFromClaudeEntry(entry, 'readme');
        if (c) return { name, config: c };
      }
    } catch {
      /* not JSON */
    }
  }
  const npx = md.match(/\bnpx\s+(-y\s+)?(@?[a-z0-9][\w.-]*(?:\/[\w.-]+)?(?:@[\w.-]+)?)/i);
  if (npx) {
    const args = ['-y', npx[2]];
    return { config: { transport: 'stdio', command: 'npx', args, env: {}, inputs: [], summary: `npx ${args.join(' ')}`, derivedFrom: 'readme' } };
  }
  const uvx = md.match(/\buvx\s+([a-z0-9][\w.-]*)/i);
  if (uvx) return { config: { transport: 'stdio', command: 'uvx', args: [uvx[1]], env: {}, inputs: [], summary: `uvx ${uvx[1]}`, derivedFrom: 'readme' } };
  return null;
}

/** Substitute ${VAR} placeholders and split values into env vs header maps for saveServer. */
export function materialize(c: McpConfig, values: Record<string, string>) {
  const sub = (s: string) => s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, k) => values[k] ?? '');
  const missing = c.inputs.filter((i) => i.required && !values[i.name] && !i.default).map((i) => i.name);
  if (missing.length) throw new Error(`Missing required value${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.env ?? {})) env[k] = sub(v);
  // Inputs that are plain env vars (registry packages) go into env directly.
  for (const i of c.inputs) {
    if (i.name.startsWith('ARG_')) continue;
    const v = values[i.name] ?? i.default;
    if (v != null && v !== '' && c.transport === 'stdio') env[i.name] = v;
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.headers ?? {})) headers[k] = sub(v);
  return {
    transport: c.transport,
    command: c.command,
    args: (c.args ?? []).map(sub),
    url: c.url ? sub(c.url) : undefined,
    env,
    headers,
  };
}
