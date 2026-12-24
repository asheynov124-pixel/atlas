/**
 * The shared contract for App factory and Clone and beat: the saved job, what the pages show,
 * and the JSON each endpoint takes and returns. Types and limits only, so the web app can import it.
 */
export type JobKind = 'factory' | 'clone';
export type Side = 'a' | 'b';

/**
 * The job is saved after every step, and a restart carries on from the first unfinished one.
 * `study` is only for clone jobs. A step for a side that failed is skipped.
 */
export type Step = 'study' | 'brief' | 'build:a' | 'build:b' | 'test:a' | 'test:b' | 'fix:a' | 'fix:b' | 'ready';

export type JobStatus =
  | 'working'
  /** Waiting for a decision from him: see `question`. */
  | 'waiting'
  /** At the job's spending limit or the monthly one. Finished work is kept. */
  | 'paused'
  /** He pressed Stop. "Carry on" picks up where it left off. */
  | 'stopped'
  | 'failed'
  | 'ready'
  /** He picked a winner. "Ask for changes" still works. */
  | 'picked';

export const LIMIT_USD = { default: 5, min: 1, max: 25 } as const;
/** After this many interruptions of the same step, the job stops and says so. */
export const MAX_INTERRUPTIONS = 3;

export interface FactoryJob {
  id: string;
  kind: JobKind;
  /** His sentence, or the name of the app to beat. */
  ask: string;
  status: JobStatus;
  /** The step under way or next, and the ones already finished. */
  step: Step | null;
  done: Step[];
  /** One plain sentence about what is happening or what happened. */
  message: string;
  question: Question | null;
  /** The live or latest run: progress comes from /api/runs/:id/events. */
  runId: string | null;
  /** Times the current step was cut off by a restart. */
  interruptions: number;
  limitUsd: number;
  /** Which limit paused it: this job's own, or the monthly one. */
  pausedBy: 'job' | 'month' | null;
  /** Estimate. */
  spentUsd: number;
  study: Study | null;
  brief: Brief | null;
  sides: Record<Side, Version>;
  picked: Side | null;
  createdAt: number;
  updatedAt: number;
}

/** 'no_reviews': carry on without them (skipStudy) or correct the app (appId). 'wrong_app': no app matched. */
export interface Question {
  kind: 'no_reviews' | 'wrong_app';
  text: string;
}

export interface AppMatch {
  /** Apple's app id, digits only. */
  id: string;
  name: string;
  developer: string;
  url: string;
}

export interface Study {
  app: AppMatch | null;
  /** Other matches, so he can correct the choice. */
  others: AppMatch[];
  /** Where the reviews came from. 'none' means nothing could be read, and nothing is claimed. */
  source: 'apple' | 'web' | 'none';
  reviewsRead: number;
  complaints: Complaint[];
  /** Plain note about gaps, e.g. "Only 40 recent reviews could be read." */
  note: string | null;
}

export interface Complaint {
  theme: string;
  /** Reviews that raise it, counted by code from the ones that were read. */
  count: number;
  /** Short quotes that code confirmed appear word for word in a fetched review. */
  quotes: { text: string; stars: number | null }[];
}

export interface Brief {
  /** The new app's own name, never the original's. */
  name: string;
  summary: string;
  screens: { name: string; purpose: string }[];
  mustHaves: string[];
  sampleData: string;
  /** 5 to 10 things that can be checked. */
  checklist: ChecklistItem[];
}

export interface ChecklistItem {
  id: string;
  text: string;
}

export interface CheckResult {
  itemId: string;
  result: 'passed' | 'failed' | 'not_checked';
  /** One plain sentence saying why. */
  note: string;
}

export type VersionStatus = 'waiting' | 'building' | 'testing' | 'fixing' | 'finished' | 'failed';

/** One rival's version of the app. */
export interface Version {
  side: Side;
  status: VersionStatus;
  /** "provider:model" of the builder and the tester. Empty until they are picked. */
  builder: string;
  tester: string;
  /** Names to show, such as "ChatGPT" and "Gemini". */
  builderName: string;
  testerName: string;
  /** False when only two companies work, so the other builder did the testing. */
  independentTester: boolean;
  /** The design direction it was given, in a few words. */
  direction: string;
  /** A normal Atlas project; preview at /preview/:projectId/. */
  projectId: string | null;
  /** Goes up whenever the files change, so a phone test belongs to exactly one build. */
  build: number;
  /** Whether it compiles, from a real check. Null until checked. */
  opens: boolean | null;
  checks: CheckResult[];
  bugs: Bug[];
  /** The tester's verdict in 2-3 plain sentences. */
  verdict: string | null;
  fixRounds: number;
  /** True when a round of fixes changed the app and was kept, not undone. */
  fixed: boolean;
  /** The latest phone test. It only counts when `probe.build === build`; otherwise show "Not run yet". */
  probe: ProbeResult | null;
  /** Estimate. */
  spentUsd: number;
  /** Plain reason when this version failed. */
  error: string | null;
}

/**
 * Whether he can pick this version now. Once both are finished, always. When the job was cut short,
 * a version that was fully built and opens can still be picked as it is.
 */
export function canPick(job: FactoryJob, side: Side): boolean {
  const v = job.sides[side];
  if (!v.opens || !v.projectId || job.picked === side) return false;
  if (job.status === 'ready' || job.status === 'picked') return v.status === 'finished';
  return isCutShort(job) && v.status !== 'failed' && job.done.includes(`build:${side}`);
}
/** Stopped before the end. A paused change to a finished app doesn't count. */
export const isCutShort = (job: FactoryJob) => ['paused', 'stopped', 'failed'].includes(job.status) && !job.done.includes('ready');

export interface Bug {
  text: string;
  from: 'review' | 'phone' | 'build';
  serious: boolean;
}

// ——— the phone-size test, run in his own browser ———

export const PROBE_SIZE = { width: 390, height: 844 } as const;
/** The report comes from the app under test, so it is untrusted: anything beyond these limits is cut or refused. */
export const PROBE_LIMITS = { bodyBytes: 32_000, items: 20, textChars: 200 } as const;
/** `type` of the message the injected probe posts to the page: { type, build, report }. */
export const PROBE_MESSAGE = 'atlas-probe';
/**
 * Load this in a 390x844 iframe with sandbox="allow-scripts allow-forms" (visible or off to the side, never
 * display:none). It opens the version with the phone test added, on pretend data that is never saved. Match
 * messages by `event.source === iframe.contentWindow` and `build`, then POST the report to /:id/probe.
 * It answers within 40 seconds, or not at all if the test couldn't finish: then it stays "Not run yet".
 * Only load it when `opens` is true and the version's status is 'testing' or 'finished'.
 */
export const probeUrl = (projectId: string, build: number) => `/preview/${projectId}/?probe=${build}`;

export interface ProbeReport {
  /** Nothing visible was drawn. */
  blank: boolean;
  /** Script errors while opening. */
  errors: string[];
  /** Things wider than the screen. */
  tooWide: { what: string; width: number }[];
  /** Things to tap that are under 44 px either way. */
  smallTargets: { what: string; width: number; height: number }[];
  /** Text under 12 px. */
  smallText: { what: string; px: number }[];
  /** How many main buttons were pressed, and which raised errors. */
  pressed: number;
  pressErrors: { what: string; error: string }[];
}

export interface ProbeResult {
  build: number;
  at: number;
  passed: boolean;
  report: ProbeReport;
}

/** What a job's run sends on /api/runs/:id/events, besides the usual 'end'. */
export type FactoryEvent =
  /** The job changed: fetch GET /:id again. */
  | { type: 'job'; step: Step | null; message: string }
  /** A small sign of life while a version is being worked on, e.g. "4 files written so far". */
  | { type: 'detail'; side: Side; message: string }
  /** Estimate. */
  | { type: 'spend'; spentUsd: number };

// ——— endpoints, all under /api/factory ———

export type JobSummary = Pick<FactoryJob, 'id' | 'kind' | 'ask' | 'status' | 'message' | 'spentUsd' | 'limitUsd' | 'createdAt' | 'updatedAt'> & { name: string | null };

/** GET / */
export interface ListJobsResponse {
  jobs: JobSummary[];
}
/** POST / */
export interface StartJobRequest {
  kind: JobKind;
  ask: string;
  limitUsd?: number;
}
export interface StartJobResponse {
  id: string;
}
/** POST /:id/continue. `appId` corrects the app that was studied, so the study starts again. */
export interface ContinueJobRequest {
  limitUsd?: number;
  skipStudy?: boolean;
  appId?: string;
}
/** POST /:id/pick */
export interface PickRequest {
  side: Side;
}
/** POST /:id/change */
export interface ChangeRequest {
  side: Side;
  ask: string;
}
/** POST /:id/probe. Refused with 409 when `build` is no longer the current one. */
export interface ProbeRequest {
  side: Side;
  build: number;
  report: ProbeReport;
}
/** GET /:id, and what every POST /:id/… returns. DELETE /:id returns { ok: true } and keeps both projects. */
export interface JobResponse {
  job: FactoryJob;
}
