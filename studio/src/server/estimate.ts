import { getAgent } from './agents/store.js';
import { all } from './db.js';
import { listJobs } from './factory/store.js';
import { budgetRemaining, budgetStatus } from './llm/budget.js';
import { aiName, modelFor, pricePer, resolveModel, usableProviders } from './llm/index.js';
import { HttpError } from './util.js';

/**
 * What a piece of work will probably cost, said before it starts. It comes from what the same kind of
 * work has cost here before, whichever AI did it, put into the prices of the AI chosen now. With too
 * little to go on it falls back on typical amounts of reading and writing.
 */
export type EstimateKind = 'build' | 'plan' | 'research' | 'doc' | 'draft' | 'agent' | 'race';

export interface Estimate {
  /** Dollars. Both 0 when the AI runs on your own computer. */
  low: number;
  high: number;
  /** How many finished jobs of yours this is based on. 0 means typical figures. */
  from: number;
  /** The AI it was worked out for, in words. */
  ai: string;
  /** Dollars left this month, or null with the limit off. */
  left: number | null;
  /** Whether that is enough: "maybe" when only the low end fits. */
  fits: 'yes' | 'maybe' | 'no';
  /** Its own spending limit is lower than such work usually costs, so it will probably stop partway. */
  cutShort?: boolean;
  /** Build: a change to an app that has been built before, not a new one. */
  changing?: boolean;
  /** When the month's count starts again, in words. */
  resetsOn: string;
}

/** Tokens read (counting what is remembered from the last step at its lower price) and written. */
type Work = [read: number, written: number];

const TYPICAL: Record<string, Work> = {
  build: [275_000, 38_000],
  plan: [20_000, 5_000],
  'research:quick': [15_000, 5_000],
  'research:deep': [45_000, 14_000],
  'doc:memo': [2_000, 5_000],
  'doc:slides': [2_000, 8_000],
  'doc:sheet': [2_000, 6_000],
  'doc:whiteboard': [2_000, 5_000],
  'doc:animation': [1_000, 4_000],
  draft: [4_000, 4_000],
  agent: [40_000, 4_000],
  researcher: [900_000, 45_000],
  /** Each of the two builders in a race. */
  race: [400_000, 80_000],
};
/** How far real jobs stray from a typical one. */
const LESS = 0.6;
const MORE = 1.6;
/** Fewer finished jobs than this say too little. */
const ENOUGH = 3;
const LOOK_BACK = 20;

const priced = ([read, written]: Work, [i, o]: [number, number]) => (read * i + written * o) / 1e6;

/** Leaves out the odd one: the cheapest and dearest sevenths don't count once there are enough jobs. */
export function range(costs: number[]): [number, number] {
  const s = [...costs].sort((a, b) => a - b);
  const at = (q: number) => {
    const x = q * (s.length - 1);
    return s[Math.floor(x)] + (s[Math.ceil(x)] - s[Math.floor(x)]) * (x % 1);
  };
  const low = at(0.15), high = at(0.85), mid = at(0.5);
  // Jobs that all cost the same so far don't mean the next one will.
  return [Math.min(low, mid * 0.8), Math.max(high, mid * 1.2)];
}

/** Below this share of a typical job's price, the work hardly started. */
const HARDLY = 0.05;

type Ran = { model: string | null; cost: number };

function ran(kind: string, where = '', ...args: string[]): Ran[] {
  return all<Ran>(
    `SELECT json_extract(input, '$.model') AS model, cost FROM runs WHERE kind = ? AND status = 'done' AND cost > 0 ${where} ORDER BY started_at DESC LIMIT ${LOOK_BACK}`,
    kind, ...args,
  );
}

export interface EstimateRequest {
  what: EstimateKind;
  model?: string;
  /** Research: "quick" or "deep". */
  mode?: string;
  /** Document: "memo", "slides"… */
  type?: string;
  /** Build: the app being changed. Left out for a new one. */
  app?: string;
  /** Agent run: which agent. */
  agent?: string;
  /** Race: where it stops. */
  limitUsd?: number;
}

export function estimate(q: EstimateRequest): Estimate {
  const month = budgetStatus();
  const left = budgetRemaining() ?? null;
  const answer = (low: number, high: number, from: number, ai: string): Estimate => ({
    low, high, from, ai, left,
    fits: high <= 0 || left === null || high <= left ? 'yes' : low <= left ? 'maybe' : 'no',
    resetsOn: month.resetsOn,
  });
  /** Work that stops at a limit of its own. */
  const upTo = (e: Estimate, cap: number): Estimate => ({ ...answer(Math.min(e.low, cap), Math.min(e.high, cap), e.from, e.ai), cutShort: e.low > cap });
  const typical = (work: Work, models: string[]) => {
    const usd = models.reduce((t, m) => t + priced(work, pricePer(m)), 0);
    return answer(usd * LESS, usd * MORE, 0, models.map(aiName).join(' and '));
  };
  /** Past jobs in the prices of the AI chosen now. Ones that hardly started say nothing about a whole job. */
  const fromPast = (rows: Ran[], work: Work, model: string): Estimate => {
    const now = priced(work, pricePer(model));
    if (now <= 0) return answer(0, 0, 0, aiName(model));
    const costs = rows.flatMap((r) => {
      if (!r.model?.includes(':')) return [];
      const then = priced(work, pricePer(r.model));
      return then > 0 && r.cost > then * HARDLY ? [(r.cost * now) / then] : [];
    });
    if (costs.length < ENOUGH) return typical(work, [model]);
    return answer(...range(costs), costs.length, aiName(model));
  };

  switch (q.what) {
    case 'build': {
      // A new app is a bigger job than a change to one, so each is only compared with its own kind.
      const built = new Set<string>();
      const fresh: Ran[] = [], changes: Ran[] = [];
      for (const r of all<Ran & { app: string }>(
        "SELECT ref_id AS app, json_extract(input, '$.model') AS model, coalesce(cost, 0) AS cost FROM runs WHERE kind = 'build' AND status = 'done' AND json_extract(input, '$.mode') = 'build' ORDER BY started_at, rowid",
      )) {
        // One that hardly started leaves the app still to build. A free one doesn't: it built the app without a bill.
        if (r.cost > 0 && r.model?.includes(':') && r.cost <= priced(TYPICAL.build, pricePer(r.model)) * HARDLY) continue;
        (built.has(r.app) ? changes : fresh).push(r);
        built.add(r.app);
      }
      const changing = !!q.app && built.has(q.app);
      const paid = (changing ? changes : fresh).filter((r) => r.cost > 0).slice(-LOOK_BACK);
      return { ...fromPast(paid, TYPICAL.build, resolveModel(q.model, 'build')), changing };
    }
    case 'plan':
      return fromPast(ran('build', "AND json_extract(input, '$.mode') = 'plan'"), TYPICAL.plan, resolveModel(q.model, 'plan'));
    case 'research': {
      const mode = q.mode === 'quick' ? 'quick' : 'deep';
      return fromPast(ran('research', "AND json_extract(input, '$.mode') = ?", mode), TYPICAL[`research:${mode}`], resolveModel(q.model, 'research'));
    }
    case 'doc': {
      const work = TYPICAL[`doc:${q.type}`];
      if (!work) throw new HttpError(400, 'Unknown kind of document.');
      return fromPast(ran('doc', "AND json_extract(input, '$.type') = ?", q.type!), work, resolveModel(q.model, 'docs'));
    }
    case 'draft':
      return typical(TYPICAL.draft, [resolveModel(q.model)]);
    case 'agent': {
      const { kind, config } = getAgent(q.agent ?? '');
      const work = kind === 'researcher' ? TYPICAL.researcher : TYPICAL.agent;
      const model = resolveModel(q.model || config.model);
      // Runs from before this was kept don't say which AI did them. They were almost always this one.
      const e = fromPast(ran('agent', 'AND ref_id = ?', q.agent!).map((r) => ({ ...r, model: r.model ? resolveModel(r.model) : resolveModel(config.model) })), work, model);
      // An agent has its own limit, and stops there.
      return upTo(e, Number(config.budgetUsd) || Infinity);
    }
    case 'race': {
      const done = listJobs().filter((j) => j.status === 'ready' || j.status === 'picked').slice(0, LOOK_BACK).map((j) => j.spentUsd).filter((c) => c > 0);
      const makers = usableProviders().map((p) => modelFor(p, 'coding')).filter((m): m is string => !!m).slice(0, 2);
      const e = done.length >= ENOUGH ? answer(...range(done), done.length, '') : typical(TYPICAL.race, makers.length === 2 ? makers : [resolveModel('build'), resolveModel('build')]);
      return upTo(e, q.limitUsd && q.limitUsd > 0 ? q.limitUsd : Infinity);
    }
    default:
      throw new HttpError(400, 'Unknown kind of work.');
  }
}
