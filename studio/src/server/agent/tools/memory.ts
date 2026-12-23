import type { Tool } from '../loop.js';
import { all, run } from '../../db.js';
import { id } from '../../util.js';

/**
 * Long-term memory for an agent: facts, lessons learned, and notes that survive between runs.
 * Retrieval is lexical (BM25-style term overlap with recency and weight boosts) — fast,
 * deterministic, no embedding provider needed, and good enough for hundreds of entries.
 */
export interface MemoryRow {
  id: string;
  agent_id: string;
  kind: string;
  content: string;
  tags: string;
  weight: number;
  created_at: number;
}

const STOP = new Set('the a an and or of to in on for is are was were be by with as at it this that from into over not no but if then so we you i'.split(' '));
export function terms(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

export function searchMemory(agentId: string, query: string, k = 8, kind?: string): MemoryRow[] {
  const rows = kind
    ? all<MemoryRow>('SELECT * FROM agent_memory WHERE agent_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 2000', agentId, kind)
    : all<MemoryRow>('SELECT * FROM agent_memory WHERE agent_id = ? ORDER BY created_at DESC LIMIT 2000', agentId);
  const q = terms(query);
  if (!q.length) return rows.slice(0, k);
  const df = new Map<string, number>();
  const docs = rows.map((r) => {
    const t = terms(`${r.content} ${r.tags}`);
    new Set(t).forEach((x) => df.set(x, (df.get(x) ?? 0) + 1));
    return t;
  });
  const N = rows.length || 1;
  const scored = rows.map((r, i) => {
    const tf = new Map<string, number>();
    docs[i].forEach((t) => tf.set(t, (tf.get(t) ?? 0) + 1));
    let s = 0;
    for (const t of q) {
      const f = tf.get(t) ?? 0;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + (0.75 * docs[i].length) / 40)));
    }
    const ageDays = (Date.now() - r.created_at) / 864e5;
    return { r, s: s * (r.weight ?? 1) * (1 / (1 + ageDays / 90)) };
  });
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.r);
}

export function addMemory(agentId: string, kind: string, content: string, tags = '', weight = 1) {
  const mid = id('mem_');
  run('INSERT INTO agent_memory (id, agent_id, kind, content, tags, weight, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', mid, agentId, kind, content, tags, weight, Date.now());
  return mid;
}

export function memoryTools(agentId: string): Tool[] {
  return [
    {
      readOnly: true,
      def: {
        name: 'recall',
        description: 'Search your long-term memory (facts, lessons from past runs, notes). Do this at the start of a task.',
        schema: { type: 'object', properties: { query: { type: 'string' }, kind: { type: 'string', enum: ['fact', 'lesson', 'note'] } }, required: ['query'] },
      },
      async run({ query, kind }) {
        const hits = searchMemory(agentId, query, 10, kind);
        return hits.length ? hits.map((h) => `- [${h.kind}] ${h.content}`).join('\n') : 'Nothing relevant in memory yet.';
      },
    },
    {
      def: {
        name: 'remember',
        description:
          'Save something to long-term memory. Use kind "lesson" for what worked or failed and why (future runs will read it), "fact" for verified facts, "note" for anything else.',
        schema: {
          type: 'object',
          properties: { content: { type: 'string' }, kind: { type: 'string', enum: ['fact', 'lesson', 'note'] }, tags: { type: 'string' } },
          required: ['content', 'kind'],
        },
      },
      async run({ content, kind, tags }) {
        addMemory(agentId, kind, content, tags ?? '');
        return 'Saved.';
      },
    },
  ];
}
