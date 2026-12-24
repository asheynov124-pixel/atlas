import { all, db, get, run, tx } from '../db.js';
import { HttpError, id } from '../util.js';
import type { Reading } from './evidence.js';
import type { TradeJob } from './types.js';

/** One side of the argument. */
export interface Rival {
  /** "provider:model" */
  ref: string;
  /** "A" or "B": its points are numbered with it. */
  side: string;
  /** What it asked to search for, saved before the pages are read so that it is never paid for twice. */
  asked?: string[];
  /** The same, once those pages have been read. */
  searched: string[] | null;
  /** The ids of the pages only it was shown. */
  finds: string[];
}

/** What the job remembers for itself and never sends to the page. */
export interface Job extends TradeJob {
  hidden: {
    /** Everything read, with the parts the AIs may be shown. Emptied when the job is finished. */
    library: Reading[];
    /** The "provider:model" that split and checked the claims, so other companies argue. */
    reader?: string;
    newsRead?: boolean;
    rivals: Rival[];
    /** The judge's one fact that would change the answer. */
    suggested: string | null;
    /** What couldn't be looked up along the way. */
    notes: string[];
  };
}

/** Everything a check finds, before it has looked at anything. */
export const UNREAD = {
  step: null,
  done: [],
  prices: null,
  papers: null,
  news: null,
  sources: [],
  claims: [],
  odds: null,
  cases: [],
  judge: null,
  hidden: { library: [], rivals: [], suggested: null, notes: [] },
} satisfies Partial<Job>;

const jobs = new Map<string, Job>();

let ensured = false;
function ensureTables() {
  if (ensured) return;
  db().exec(`
    CREATE TABLE IF NOT EXISTS trade_jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS trade_files (job_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (job_id, name));
  `);
  ensured = true;
}

export function createJob(given: Pick<TradeJob, 'stock' | 'amount' | 'reason' | 'exit' | 'limitUsd' | 'againOf'>): Job {
  ensureTables();
  const now = Date.now();
  const job: Job = {
    id: id('trd_'),
    ...given,
    ...structuredClone(UNREAD),
    status: 'working',
    message: 'Getting started.',
    runId: null,
    interruptions: 0,
    pausedBy: null,
    spentUsd: 0,
    answer: null,
    score: null,
    createdAt: now,
    updatedAt: now,
  };
  run('INSERT INTO trade_jobs (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)', job.id, JSON.stringify(job), now, now);
  jobs.set(job.id, job);
  return job;
}

export function getJob(jobId: string): Job {
  ensureTables();
  const known = jobs.get(jobId);
  if (known) return known;
  const row = get<{ data: string }>('SELECT data FROM trade_jobs WHERE id = ?', jobId);
  if (!row) throw new HttpError(404, 'That one isn’t here any more.');
  const job = JSON.parse(row.data) as Job;
  jobs.set(jobId, job);
  return job;
}

/** Only ever an update, so a job deleted while it was winding down stays deleted. */
export function saveJob(job: Job) {
  job.updatedAt = Date.now();
  run('UPDATE trade_jobs SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(job), job.updatedAt, job.id);
}

export function deleteJob(jobId: string) {
  const later = listJobs().filter((j) => j.againOf === jobId);
  tx(() => {
    deleteFiles(jobId);
    run('DELETE FROM trade_jobs WHERE id = ?', jobId);
    run("DELETE FROM run_events WHERE run_id IN (SELECT id FROM runs WHERE kind = 'trade' AND ref_id = ?)", jobId);
    run("DELETE FROM runs WHERE kind = 'trade' AND ref_id = ?", jobId);
    // Nothing should link to a check that isn't there.
    for (const { id: other } of later) {
      const job = getJob(other);
      job.againOf = null;
      saveJob(job);
    }
  });
  jobs.delete(jobId);
}

/** For a run that was still winding down when its job was deleted. */
export const deleteEvents = (runId: string) => void run('DELETE FROM run_events WHERE run_id = ?', runId);

export function listJobs(): Job[] {
  ensureTables();
  return all<{ data: string }>('SELECT data FROM trade_jobs ORDER BY created_at DESC').map((r) => JSON.parse(r.data));
}

/** Start again from what is on disk, as a restarted server does. */
export function forgetJobs() {
  jobs.clear();
}

// ——— years of prices and whole reports, kept apart so that saving a step doesn't write them out again ———

export function saveFile(jobId: string, name: string, data: string) {
  // Only for a job that is still there, so one deleted while it was working leaves nothing behind.
  run('INSERT OR REPLACE INTO trade_files (job_id, name, data) SELECT id, ?, ? FROM trade_jobs WHERE id = ?', name, data, jobId);
}

export const readFile = (jobId: string, name: string) => get<{ data: string }>('SELECT data FROM trade_files WHERE job_id = ? AND name = ?', jobId, name)?.data ?? null;

export const deleteFiles = (jobId: string) => void run('DELETE FROM trade_files WHERE job_id = ?', jobId);
