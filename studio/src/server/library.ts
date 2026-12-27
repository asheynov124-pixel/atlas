import { all, get } from './db.js';
import { monthSpend, monthStart } from './llm/budget.js';
import { listJobs as listRaces } from './factory/store.js';
import { listJobs as listHouses } from './house/store.js';
import { listJobs as listTrades } from './trade/store.js';

/** Everything made in Atlas, in one list, with what each thing cost. */
export type MadeKind = 'app' | 'race' | 'research' | 'doc' | 'agent' | 'lab' | 'house' | 'trade' | 'forecast' | 'test' | 'mail' | 'gone';

export interface Made {
  /** Unique in the list. */
  key: string;
  kind: MadeKind;
  /** The kind in words, e.g. "App" or "Slides". */
  what: string;
  name: string;
  /** What it is, in the words it was asked for in. Names alone can say nothing. */
  detail: string | null;
  /** Where it opens. Null for something that has been deleted. */
  to: string | null;
  /** An app can be renamed from the list. */
  projectId?: string;
  /** Made in a race that paid for it. */
  inRace?: boolean;
  createdAt: number;
  /** The last time anything happened to it. */
  at: number;
  /** Estimates. */
  spentUsd: number;
  monthUsd: number;
  state: 'working' | 'paused' | 'failed' | null;
}

export interface LibraryResponse {
  items: Made[];
  /** What the monthly limit counts. The items can differ from it by a few cents. */
  monthUsd: number;
}

const DOCS: Record<string, string> = { memo: 'Document', slides: 'Slides', sheet: 'Spreadsheet', whiteboard: 'Whiteboard', animation: 'Animation' };
const LIMIT = 160;
const short = (s: unknown) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return !t ? null : t.length > LIMIT ? `${t.slice(0, LIMIT - 1)}…` : t;
};
const STUCK = new Set(['paused', 'waiting', 'stopped']);
const stateOf = (status: string): Made['state'] => (status === 'working' || status === 'running' ? 'working' : STUCK.has(status) ? 'paused' : status === 'error' || status === 'failed' ? 'failed' : null);

type Cost = { spent: number; month: number; last: number; first: number; title: string | null };

export function library(): LibraryResponse {
  const costs = new Map<string, Cost>();
  const rows = all<{ kind: string; ref_id: string | null; spent: number; month: number; last: number; first: number; title: string | null }>(
    `SELECT kind, ref_id, COALESCE(SUM(cost), 0) AS spent, COALESCE(SUM(CASE WHEN started_at >= ? THEN cost END), 0) AS month,
       MAX(started_at) AS last, MIN(started_at) AS first, MAX(title) AS title FROM runs GROUP BY kind, ref_id`,
    monthStart(),
  );
  for (const r of rows) costs.set(`${r.kind}:${r.ref_id ?? ''}`, r);
  /** Takes a cost off the pile, so that whatever is left at the end belongs to things that have been deleted. */
  const take = (kind: string, ref: string): Cost => {
    const k = `${kind}:${ref}`;
    const c = costs.get(k);
    costs.delete(k);
    return c ?? { spent: 0, month: 0, last: 0, first: 0, title: null };
  };
  /** A job keeps its own count, which is higher if a restart once cut a run off before its cost was written down. */
  const atLeast = (c: Cost, usd: number, at: number): Cost => {
    const missing = Math.max(0, usd - c.spent);
    return { ...c, spent: c.spent + missing, month: c.month + (at >= monthStart() ? missing : 0) };
  };
  const items: Made[] = [];
  const add = (m: Omit<Made, 'spentUsd' | 'monthUsd'>, ...cs: Cost[]) =>
    items.push({ ...m, at: Math.max(m.at, ...cs.map((c) => c.last)), spentUsd: cs.reduce((t, c) => t + c.spent, 0), monthUsd: cs.reduce((t, c) => t + c.month, 0) });

  // An app made in a race says so, and its cost stays with the race.
  const fromRace = new Map<string, string>();
  for (const j of listRaces()) {
    const name = j.brief?.name ?? short(j.ask) ?? 'A race';
    for (const s of ['a', 'b'] as const) if (j.sides[s].projectId) fromRace.set(j.sides[s].projectId!, name);
    add({ key: `race:${j.id}`, kind: 'race', what: j.kind === 'clone' ? 'Clone and beat' : 'App factory', name, detail: short(j.brief?.summary ?? j.ask), to: `/factory/${j.id}`, createdAt: j.createdAt, at: j.updatedAt, state: stateOf(j.status) }, atLeast(take('factory', j.id), j.spentUsd + (j.hidden.finishUsd ?? 0), j.createdAt));
  }

  const asked = new Map(
    all<{ project_id: string; content: string }>(
      `SELECT project_id, content FROM project_messages m WHERE role = 'user' AND created_at = (SELECT MIN(created_at) FROM project_messages WHERE project_id = m.project_id AND role = 'user') GROUP BY project_id`,
    ).map((r) => [r.project_id, r.content]),
  );
  const building = new Set(all<{ ref_id: string }>("SELECT ref_id FROM runs WHERE kind = 'build' AND status = 'running'").map((r) => r.ref_id));
  for (const p of all<any>('SELECT id, name, description, created_at, updated_at FROM projects')) {
    const race = fromRace.get(p.id);
    add(
      { key: `app:${p.id}`, kind: 'app', what: 'App', name: p.name, detail: race ? `From your ${race} race. Its cost is counted there.` : short(p.description) ?? short(asked.get(p.id)), to: `/build/${p.id}?view=app`, projectId: p.id, inRace: !!race, createdAt: p.created_at, at: p.updated_at, state: building.has(p.id) ? 'working' : null },
      take('build', p.id),
      take('test', p.id),
    );
  }
  for (const r of all<any>('SELECT id, query, mode, status, created_at, updated_at FROM research'))
    add({ key: `research:${r.id}`, kind: 'research', what: 'Research', name: short(r.query) ?? 'Research', detail: null, to: `/research/${r.id}`, createdAt: r.created_at, at: r.updated_at, state: stateOf(r.status) }, take('research', r.id));
  for (const d of all<any>('SELECT id, type, title, created_at, updated_at FROM documents')) {
    const cost = take('doc', d.id);
    add({ key: `doc:${d.id}`, kind: 'doc', what: DOCS[d.type] ?? 'Document', name: d.title, detail: null, to: `/docs/${d.id}`, createdAt: d.created_at, at: d.updated_at, state: null }, cost);
  }
  for (const a of all<any>('SELECT id, name, description, kind, created_at, updated_at FROM agents')) {
    const last = get<{ title: string | null; status: string }>("SELECT title, status FROM runs WHERE kind = 'agent' AND ref_id = ? ORDER BY started_at DESC LIMIT 1", a.id);
    // A run's title starts with the agent's own name, which is already on the line above.
    const did = last?.title?.startsWith(`${a.name}: `) ? last.title.slice(a.name.length + 2) : last?.title;
    add({ key: `agent:${a.id}`, kind: 'agent', what: a.kind === 'researcher' ? 'AI researcher' : 'Agent', name: a.name, detail: short(did ? `Last run: ${did}` : a.description), to: `/agents/${a.id}`, createdAt: a.created_at, at: a.updated_at, state: last?.status === 'running' ? 'working' : null }, take('agent', a.id));
  }
  for (const h of listHouses())
    add({ key: `house:${h.id}`, kind: 'house', what: 'Buy a house or walk away', name: h.facts?.address?.value ?? 'A house', detail: short(h.message), to: `/house/${h.id}`, createdAt: h.createdAt, at: h.updatedAt, state: stateOf(h.status) }, atLeast(take('house', h.id), h.spentUsd, h.createdAt));
  for (const t of listTrades())
    add({ key: `trade:${t.id}`, kind: 'trade', what: 'Kill my trade', name: t.stock.name, detail: short(t.answer?.title ?? t.message), to: `/trade/${t.id}`, createdAt: t.createdAt, at: t.updatedAt, state: stateOf(t.status) }, atLeast(take('trade', t.id), t.spentUsd, t.createdAt));

  // Tests and weekly forecasts are many small runs, so each is one line.
  const together = (kind: string, m: Pick<Made, 'kind' | 'what' | 'name' | 'detail' | 'to'>) => {
    const cs = [...costs.keys()].filter((k) => k.startsWith(`${kind}:`)).map((k) => take(kind, k.slice(kind.length + 1)));
    if (cs.length) add({ key: kind, ...m, createdAt: Math.min(...cs.map((c) => c.first)), at: 0, state: null }, ...cs);
  };
  together('eval', { kind: 'lab', what: 'Lab', name: 'Lab tests', detail: 'Tests that compare your agents and models.', to: '/lab' });
  together('forecast', { kind: 'forecast', what: 'Forecast duel', name: 'Forecast duels', detail: 'You against three AIs, week by week.', to: '/duel' });
  together('mail', { kind: 'mail', what: 'Email', name: 'Help with email', detail: 'Replies drafted and dates found for you.', to: '/mail' });

  for (const [k, c] of costs) {
    if (c.spent < 0.005) continue;
    const kind = k.slice(0, k.indexOf(':'));
    items.push({ key: k, kind: 'gone', what: 'Deleted', name: short(c.title) ?? 'Something you deleted', detail: GONE[kind] ?? null, to: null, createdAt: c.first, at: c.last, spentUsd: c.spent, monthUsd: c.month, state: null });
  }
  return { items: items.sort((a, b) => b.at - a.at), monthUsd: monthSpend() };
}

const GONE: Record<string, string> = { build: 'An app you deleted.', test: 'An app you deleted.', research: 'Research you deleted.', doc: 'A document you deleted.', agent: 'An agent you deleted.', factory: 'A race you deleted.', install: 'An install.' };
