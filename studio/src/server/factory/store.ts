import { all, db, get, run } from '../db.js';
import { HttpError, id } from '../util.js';
import type { FinishNotes } from './finish.js';
import type { AppMatch, FactoryJob, Finish, JobKind, Side, Version } from './types.js';

/** What the job remembers for itself and never sends to the page. */
export interface Job extends FactoryJob {
  hidden: {
    /** The app he corrected the study to. */
    app?: AppMatch;
    skipStudy?: boolean;
    /** It has had its turn since it was last started, so a restart now really cuts something off. */
    started?: boolean;
    /** Versions whose code changed after the tester last read it. */
    recheck: Side[];
    /** How a version was before the round of work under way, in case that round breaks it. */
    undo: Partial<Record<Side, Undo>>;
    /** "Ask for changes" under way, and where the job goes back to afterwards. */
    change?: { side: Side; ask: string; back: 'ready' | 'picked' };
    /** What "Finish it" keeps track of, for the run in `finish`. */
    finish?: FinishNotes;
    /** The last run on the version that `finish` isn't about, so going back and forth forgets nothing. */
    otherRun?: { finish: Finish; notes: FinishNotes };
    /** What every run of "Finish it" cost together. */
    finishUsd?: number;
    /** Which files each version's `opens` and results are about (see `printOf`). None while the job itself is changing them. */
    code?: Partial<Record<Side, string>>;
  };
}

export interface Undo {
  checkpointId: string;
  was: Pick<Version, 'checks' | 'bugs' | 'verdict' | 'fixed' | 'error'>;
  code?: string;
}

// One shared copy of each job, so a phone test arriving mid-step and the step itself never overwrite each other.
const jobs = new Map<string, Job>();

let ensured = false;
function ensureTable() {
  if (ensured) return;
  db().exec('CREATE TABLE IF NOT EXISTS factory_jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
  ensured = true;
}

const newVersion = (side: Side): Version => ({
  side,
  status: 'waiting',
  builder: '',
  tester: '',
  builderName: '',
  testerName: '',
  independentTester: true,
  direction: '',
  projectId: null,
  build: 0,
  opens: null,
  checks: [],
  bugs: [],
  verdict: null,
  fixRounds: 0,
  fixed: false,
  probe: null,
  spentUsd: 0,
  error: null,
});

export const newSides = () => ({ a: newVersion('a'), b: newVersion('b') });

export function createJob(kind: JobKind, ask: string, limitUsd: number): Job {
  ensureTable();
  const now = Date.now();
  const job: Job = {
    id: id('fac_'),
    kind,
    ask,
    status: 'working',
    step: null,
    done: [],
    message: 'Getting started.',
    question: null,
    runId: null,
    interruptions: 0,
    limitUsd,
    pausedBy: null,
    spentUsd: 0,
    study: null,
    brief: null,
    sides: newSides(),
    picked: null,
    createdAt: now,
    updatedAt: now,
    hidden: { recheck: [], undo: {} },
  };
  run('INSERT INTO factory_jobs (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)', job.id, JSON.stringify(job), now, now);
  jobs.set(job.id, job);
  return job;
}

export function getJob(jobId: string): Job {
  ensureTable();
  const known = jobs.get(jobId);
  if (known) return known;
  const row = get<{ data: string }>('SELECT data FROM factory_jobs WHERE id = ?', jobId);
  if (!row) throw new HttpError(404, 'That one isn’t here any more.');
  const job = JSON.parse(row.data) as Job;
  jobs.set(jobId, job);
  return job;
}

/** Only ever an update, so a job deleted while it was winding down stays deleted. */
export function saveJob(job: Job) {
  job.updatedAt = Date.now();
  run('UPDATE factory_jobs SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(job), job.updatedAt, job.id);
}

export function deleteJob(jobId: string) {
  run('DELETE FROM factory_jobs WHERE id = ?', jobId);
  run("DELETE FROM run_events WHERE run_id IN (SELECT id FROM runs WHERE kind = 'factory' AND ref_id = ?)", jobId);
  jobs.delete(jobId);
}

/** For a run that was still winding down when its job was deleted. */
export const deleteEvents = (runId: string) => void run('DELETE FROM run_events WHERE run_id = ?', runId);

export function listJobs(): Job[] {
  ensureTable();
  return all<{ data: string }>('SELECT data FROM factory_jobs ORDER BY created_at DESC').map((r) => JSON.parse(r.data));
}

/** Start again from what is on disk, as a restarted server does. */
export function forgetJobs() {
  jobs.clear();
}

/** Nothing may test a version while its files are changing. */
export const isSettled = (v: Version) => v.opens === true && (v.status === 'testing' || v.status === 'finished');

/** True when `build` is what this project's files hold right now, so a phone test of them means something. */
export function isCurrentBuild(projectId: string, build: number): boolean {
  for (const j of listJobs())
    for (const v of Object.values(j.sides)) if (v.projectId === projectId) return v.build === build && isSettled(v);
  return false;
}
