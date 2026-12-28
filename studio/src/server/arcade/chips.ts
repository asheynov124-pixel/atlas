import { all, get, run, tx } from '../db.js';
import { listJobs } from '../factory/store.js';
import type { FactoryJob, Side, Version } from '../factory/types.js';
import { HttpError, id } from '../util.js';
import { BETS, START_CHIPS, TOP_UP, type PracticeResponse, type RaceBet, type Result, type Score } from './types.js';

// ——— chips: every change is a line that can only be written once ———

type Why = 'bet' | 'paid' | 'practice' | 'gold' | 'silver' | 'bronze' | 'topup';
export function give(why: Why, ref: string, chips: number): boolean {
  return !!run('INSERT OR IGNORE INTO arcade_chips (why, ref, chips, at) VALUES (?, ?, ?, ?)', why, ref, chips, Date.now()).changes;
}
const balance = () => START_CHIPS + (get<{ n: number | null }>('SELECT SUM(chips) AS n FROM arcade_chips')?.n ?? 0);

/** What they have, after a top-up when they couldn't even place the smallest bet. Chips are free, so nobody is ever stuck. */
export function chips(): number {
  const n = balance();
  if (n >= BETS[1]) return n;
  give('topup', id(), TOP_UP - n);
  return TOP_UP;
}

export const readSide = (v: unknown): Side => {
  if (v !== 'a' && v !== 'b') throw new HttpError(400, 'Pick one of the two cars.');
  return v;
};
export function readBet(v: unknown): number {
  if (!(BETS as readonly unknown[]).includes(v)) throw new HttpError(400, 'Choose one of the chips.');
  if ((v as number) > chips()) throw new HttpError(400, 'You don’t have that many chips.');
  return v as number;
}

/** Nothing is built and no AI is used: it is an even chance, decided here so the page can't lose track of it. */
export function practice(side: Side, bet: number): PracticeResponse {
  const winner: Side = Math.random() < 0.5 ? 'a' : 'b';
  const paid = winner === side ? bet * 2 : 0;
  if (bet) give('practice', id(), paid - bet);
  return { winner, paid };
}

// ——— races ———

type Row = { job_id: string; side: Side | null; chips: number; result: string | null };
const rowOf = (jobId: string) => get<Row>('SELECT job_id, side, chips, result FROM arcade_races WHERE job_id = ?', jobId);

export function placeBet(jobId: string, side: Side, bet: number) {
  tx(() => {
    run('INSERT INTO arcade_races (job_id, side, chips, at) VALUES (?, ?, ?, ?)', jobId, side, bet, Date.now());
    if (bet) give('bet', jobId, -bet);
  });
}

function scoreOf(job: FactoryJob, v: Version): Score | null {
  if (v.status === 'failed' || !v.opens) return null;
  return { name: v.builderName, passed: v.checks.filter((c) => c.result === 'passed').length, of: job.brief?.checklist.length ?? 0, serious: v.bugs.filter((b) => b.serious).length };
}

/** The one that passes more checks wins, then the one with fewer serious problems. Nobody wins without having been checked. The AI that checked them built neither, whenever a third company could do it. */
export function judge(job: FactoryJob): Result {
  const [a, b] = [scoreOf(job, job.sides.a), scoreOf(job, job.sides.b)];
  const checked = (v: Version) => v.checks.some((c) => c.result !== 'not_checked');
  const unfair = (!a && !b) || (a && !checked(job.sides.a)) || (b && !checked(job.sides.b));
  const winner = unfair ? 'none' : !b ? 'a' : !a ? 'b' : a.passed !== b.passed ? (a.passed > b.passed ? 'a' : 'b') : a.serious !== b.serious ? (a.serious < b.serious ? 'a' : 'b') : 'tie';
  return { winner, a, b };
}

/** Writes the result down and pays, once. Later fixes to an app never change who won. */
export function settle(jobId: string, result: Result) {
  tx(() => {
    run('INSERT OR IGNORE INTO arcade_races (job_id, side, chips, at) VALUES (?, NULL, 0, ?)', jobId, Date.now());
    const row = rowOf(jobId)!;
    if (row.result) return;
    run('UPDATE arcade_races SET result = ? WHERE job_id = ?', JSON.stringify(result), jobId);
    if (row.chips) give('paid', jobId, paidFor(row, result));
  });
}
const paidFor = (row: Row, r: Result) => (r.winner === 'none' || r.winner === 'tie' ? row.chips : r.winner === row.side ? row.chips * 2 : 0);

/** It never got to the end: the race was cut short, or removed. */
export const callOff = (jobId: string) => settle(jobId, { winner: 'none', a: null, b: null });

/** Catches up with anything that ended before this existed, or was removed with chips still on it. */
export function catchUp(jobs: FactoryJob[] = listJobs()) {
  const known = new Map(all<Row>('SELECT job_id, side, chips, result FROM arcade_races').map((r) => [r.job_id, r]));
  for (const j of jobs) {
    // "Finish it" changes the checks, so a race that was finished before its result was written down can't be judged any more.
    if (j.done.includes('ready') && !known.get(j.id)?.result) j.finish ? callOff(j.id) : settle(j.id, judge(j));
    known.delete(j.id);
  }
  for (const r of known.values()) if (!r.result) callOff(r.job_id);
}

export function raceBet(jobId: string): RaceBet {
  const row = rowOf(jobId);
  const result = row?.result ? (JSON.parse(row.result) as Result) : null;
  return { side: row?.chips ? row.side : null, chips: row?.chips ?? 0, paid: row && result ? (row.chips ? paidFor(row, result) : 0) : null, result };
}

/** Races won and run, by name. Only the ones that could be judged. */
export function record() {
  const out: Record<string, { won: number; ran: number }> = {};
  for (const { result } of all<{ result: string }>('SELECT result FROM arcade_races WHERE result IS NOT NULL')) {
    const r = JSON.parse(result) as Result;
    if (r.winner === 'none') continue;
    for (const s of ['a', 'b'] as const) {
      const name = r[s]?.name;
      if (!name) continue;
      const one = (out[name] ??= { won: 0, ran: 0 });
      one.ran++;
      if (r.winner === s) one.won++;
    }
  }
  return out;
}
