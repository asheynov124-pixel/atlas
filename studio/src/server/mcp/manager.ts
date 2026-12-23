import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { all, get, run } from '../db.js';
import { decrypt, encrypt } from '../secrets.js';
import { cleanEnv } from '../agent/tools/shell.js';
import type { Tool } from '../agent/loop.js';
import { id, truncate } from '../util.js';

/**
 * MCP client manager. Installed MCP servers (from the Marketplace or added by hand) become
 * tools for any agent: stdio servers are launched on demand on the Mac mini, remote ones are
 * reached over Streamable HTTP. Connections are cached and lazily (re)opened.
 */
export interface McpServerRow {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args: string[];
  env: Record<string, string>;
  url?: string;
  headers: Record<string, string>;
  enabled: number;
  source?: string;
  created_at: number;
}

function decode(row: any): McpServerRow {
  const dec = (s: string) => {
    try {
      return JSON.parse(decrypt(s));
    } catch {
      try {
        return JSON.parse(s);
      } catch {
        return {};
      }
    }
  };
  return { ...row, args: JSON.parse(row.args || '[]'), env: dec(row.env || '{}'), headers: dec(row.headers || '{}') };
}

export function listServers(): McpServerRow[] {
  return all('SELECT * FROM mcp_servers ORDER BY name').map(decode);
}

export function getServer(idOrName: string): McpServerRow | undefined {
  const r = get('SELECT * FROM mcp_servers WHERE id = ? OR name = ?', idOrName, idOrName);
  return r ? decode(r) : undefined;
}

export function saveServer(s: Partial<McpServerRow> & { name: string; transport: 'stdio' | 'http' }) {
  const existing = s.id ? getServer(s.id) : getServer(s.name);
  const sid = existing?.id ?? id('mcp_');
  const env = encrypt(JSON.stringify(s.env ?? existing?.env ?? {}));
  const headers = encrypt(JSON.stringify(s.headers ?? existing?.headers ?? {}));
  if (existing) {
    run(
      'UPDATE mcp_servers SET name=?, transport=?, command=?, args=?, env=?, url=?, headers=?, enabled=?, source=? WHERE id=?',
      s.name,
      s.transport,
      s.command ?? null,
      JSON.stringify(s.args ?? []),
      env,
      s.url ?? null,
      headers,
      s.enabled ?? 1,
      s.source ?? existing.source ?? null,
      sid,
    );
  } else {
    run(
      'INSERT INTO mcp_servers (id, name, transport, command, args, env, url, headers, enabled, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      sid,
      s.name,
      s.transport,
      s.command ?? null,
      JSON.stringify(s.args ?? []),
      env,
      s.url ?? null,
      headers,
      s.enabled ?? 1,
      s.source ?? null,
      Date.now(),
    );
  }
  void disconnect(sid);
  return sid;
}

export function deleteServer(sid: string) {
  void disconnect(sid);
  run('DELETE FROM mcp_servers WHERE id = ?', sid);
}

const conns = new Map<string, { client: Client; tools: any[]; at: number }>();

async function disconnect(sid: string) {
  const c = conns.get(sid);
  conns.delete(sid);
  try {
    await c?.client.close();
  } catch {
    /* ignore */
  }
}

export async function connect(s: McpServerRow) {
  const cached = conns.get(s.id);
  if (cached) return cached;
  const client = new Client({ name: 'atlas-studio', version: '0.1.0' });
  const transport =
    s.transport === 'stdio'
      ? new StdioClientTransport({ command: s.command!, args: s.args, env: cleanEnv(s.env) as Record<string, string>, stderr: 'ignore' })
      : new StreamableHTTPClientTransport(new URL(s.url!), { requestInit: { headers: s.headers } });
  await Promise.race([client.connect(transport), new Promise((_, rej) => setTimeout(() => rej(new Error('MCP connect timed out after 60s')), 60_000))]);
  const { tools } = await client.listTools();
  const entry = { client, tools, at: Date.now() };
  conns.set(s.id, entry);
  return entry;
}

export async function testServer(sid: string) {
  const s = getServer(sid);
  if (!s) throw new Error('Not found');
  await disconnect(sid);
  const c = await connect(s);
  return c.tools.map((t: any) => ({ name: t.name, description: t.description }));
}

function safeName(server: string, tool: string) {
  return `mcp__${server}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

/** Tools from the given MCP servers (by name or id), ready for runAgent. */
export async function mcpTools(names: string[], onError?: (msg: string) => void): Promise<Tool[]> {
  const out: Tool[] = [];
  for (const n of names) {
    const s = getServer(n);
    if (!s || !s.enabled) continue;
    try {
      const c = await connect(s);
      for (const t of c.tools) {
        out.push({
          def: {
            name: safeName(s.name, t.name),
            description: `[${s.name}] ${t.description ?? t.name}`.slice(0, 1024),
            schema: { type: 'object', properties: {}, ...(t.inputSchema ?? {}) },
          },
          async run(input) {
            const r: any = await c.client.callTool({ name: t.name, arguments: input });
            const text = (r.content ?? [])
              .map((b: any) => (b.type === 'text' ? b.text : b.type === 'resource' ? JSON.stringify(b.resource).slice(0, 4000) : `[${b.type}]`))
              .join('\n');
            return { content: truncate(text || JSON.stringify(r.structuredContent ?? r), 30_000), isError: !!r.isError };
          },
        });
      }
    } catch (e) {
      onError?.(`MCP server "${s.name}" failed to start: ${(e as Error).message}`);
    }
  }
  return out;
}

export async function closeAll() {
  await Promise.all([...conns.keys()].map(disconnect));
}
