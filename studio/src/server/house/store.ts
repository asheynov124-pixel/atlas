import { all, db, get, run, tx } from '../db.js';
import { getRaw, setRaw } from '../settings.js';
import { HttpError, id } from '../util.js';
import { DEFAULT_YOU, type HouseJob, type Picture, type TaxRecord, type YourNumbers } from './types.js';

/** A property in the tax records that could be the one in the listing. */
export interface Parcel {
  id: string;
  label: string;
  record: TaxRecord;
  /** The record's own kind of property. '2' is a house with one to four homes. */
  kind: string;
}

/** What the job remembers for itself and never sends to the page. */
export interface Job extends HouseJob {
  hidden: {
    /** The words from a pasted link, or '' when it couldn't be read. Only ever tried once. */
    page?: string;
    /** What the listing says in two different ways, so they are asked about it. */
    unclear: string[];
    /** The "provider:model" that read the listing, so a different company argues against it. */
    reader?: string;
    /** They were asked about an address nobody could find, and it is right. */
    addressIsRight?: boolean;
    /** The look-ups are done and saved, even if one is still waiting for them to choose. */
    looked?: boolean;
    parcels?: Parcel[];
    kind?: string;
  };
}

const jobs = new Map<string, Job>();

let ensured = false;
function ensureTables() {
  if (ensured) return;
  db().exec(`
    CREATE TABLE IF NOT EXISTS house_jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS house_pictures (job_id TEXT NOT NULL, n INTEGER NOT NULL, media_type TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (job_id, n));
  `);
  ensured = true;
}

export function createJob(listing: string, pictures: Picture[], you: YourNumbers, limitUsd: number): Job {
  ensureTables();
  const now = Date.now();
  const job: Job = {
    id: id('hou_'),
    listing,
    pictures: pictures.length,
    you,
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
    facts: null,
    records: null,
    rules: null,
    numbers: null,
    labels: {},
    homesConfirmed: false,
    mismatches: [],
    against: null,
    numbersAt: null,
    createdAt: now,
    updatedAt: now,
    hidden: { unclear: [] },
  };
  tx(() => {
    run('INSERT INTO house_jobs (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)', job.id, JSON.stringify(job), now, now);
    savePictures(job.id, pictures);
  });
  jobs.set(job.id, job);
  return job;
}

export function getJob(jobId: string): Job {
  ensureTables();
  const known = jobs.get(jobId);
  if (known) return known;
  const row = get<{ data: string }>('SELECT data FROM house_jobs WHERE id = ?', jobId);
  if (!row) throw new HttpError(404, 'That one isn’t here any more.');
  const job = JSON.parse(row.data) as Job;
  jobs.set(jobId, job);
  return job;
}

/** Only ever an update, so a job deleted while it was winding down stays deleted. */
export function saveJob(job: Job) {
  job.updatedAt = Date.now();
  run('UPDATE house_jobs SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(job), job.updatedAt, job.id);
}

export function deleteJob(jobId: string) {
  tx(() => {
    run('DELETE FROM house_pictures WHERE job_id = ?', jobId);
    run('DELETE FROM house_jobs WHERE id = ?', jobId);
    // What its runs said along the way can hold the address too.
    run("DELETE FROM run_events WHERE run_id IN (SELECT id FROM runs WHERE kind = 'house' AND ref_id = ?)", jobId);
    run("DELETE FROM runs WHERE kind = 'house' AND ref_id = ?", jobId);
  });
  jobs.delete(jobId);
}

export function listJobs(): Job[] {
  ensureTables();
  return all<{ data: string }>('SELECT data FROM house_jobs ORDER BY created_at DESC').map((r) => JSON.parse(r.data));
}

/** Start again from what is on disk, as a restarted server does. */
export function forgetJobs() {
  jobs.clear();
}

// ——— screenshots, kept apart so that saving a step doesn't write them out again ———

/** Replaces any that were there. */
export function savePictures(jobId: string, pictures: Picture[]) {
  run('DELETE FROM house_pictures WHERE job_id = ?', jobId);
  pictures.forEach((p, n) => run('INSERT INTO house_pictures (job_id, n, media_type, data) VALUES (?, ?, ?, ?)', jobId, n, p.mediaType, p.data));
}

export const readPictures = (jobId: string) => all<Picture>('SELECT media_type AS mediaType, data FROM house_pictures WHERE job_id = ? ORDER BY n', jobId);

// ——— "Your numbers", remembered between houses ———

export const rememberedYou = () => getRaw<YourNumbers>('houseYou', DEFAULT_YOU);
export const rememberYou = (you: YourNumbers) => setRaw('houseYou', you);
