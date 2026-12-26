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
  /** The step under way or next (the first, when both versions are worked on), and the ones already finished. */
  step: Step | null;
  /** Every step under way, or the ones it stopped in: both versions are worked on side by side. Older saved jobs have none. */
  doing?: Step[];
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
  /** "Finish it" on the winner: under way, or the last one. Null until he starts it. Older saved jobs have none. */
  finish?: Finish | null;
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
  /** Who checked it in the race, or null when nobody could. Kept apart, because "Finish it" brings in other checkers. Older saved jobs have none. */
  raceTester?: string | null;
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

// ——— Finish it: the winner is fixed and tried again until nothing serious is left ———

/** `max` is per run. Every tap on "Finish it" or "Keep going" is a new run with its own limit. */
export const FINISH = { default: 5, min: 1, max: 25, maxRounds: 8, maxTries: 3 } as const;

/**
 * One problem, followed from when it was found to when it was seen to be gone.
 * - open: found, and not fixed yet.
 * - changed: worked on since it was last checked, so nothing is claimed about it.
 * - fixed: an AI that didn't make the change read the new code and says it is gone, or the phone test no longer finds it.
 * - unsure: worked on, but it can't be settled without trying it on a real phone. Never counts as fixed.
 * - stuck: still there after `maxTries` tries.
 */
export interface Problem {
  id: string;
  text: string;
  from: Bug['from'];
  serious: boolean;
  state: 'open' | 'changed' | 'fixed' | 'unsure' | 'stuck';
  /** Rounds of fixes that tried it. */
  tries: number;
  /** One plain sentence from the last check about this one: why it counts as fixed, or what is still wrong. */
  note: string;
}

/**
 * Why it stopped. 'clean' is the only one that means no serious problem is known: the last check, by an AI that made
 * none of the fixes, found none, and nothing serious is open, changed, unsure or stuck.
 * 'try_it': nothing serious is known to be left, but some serious ones are `unsure` and need his thumb, or are
 * phone-size ones still waiting for the phone test, or part of the app was too long for the checker to read.
 * 'trouble': an AI couldn't go on, or the phone test found something serious after the run had ended.
 */
export type FinishEnd = 'clean' | 'try_it' | 'limit' | 'month' | 'stuck' | 'rounds' | 'stopped' | 'trouble';

export interface Finish {
  side: Side;
  /** 'check' reads the app, 'fix' changes it. Null when it is over. The job itself is 'working' meanwhile. */
  step: 'check' | 'fix' | null;
  /** Rounds of fixes finished in this run, and how many of them changed the app and were kept. */
  round: number;
  kept: number;
  /** Set while neither AI is at work: it waits for its turn or for the Builder, or the phone test is running. */
  idle: 'waiting' | 'testing' | null;
  /** Who is fixing and who is trying to break it now, by name. Never the same company. */
  fixerName: string;
  checkerName: string;
  limitUsd: number;
  /** Estimate, for this run only. It is also in the version's own total, but not in the race's. */
  spentUsd: number;
  problems: Problem[];
  /** What happened, oldest first: one plain sentence per check or round. At most 40. */
  log: { at: number; text: string }[];
  end: FinishEnd | null;
  /** One or two plain sentences saying how it ended. Empty while it works. */
  summary: string;
  /** The phone test found something serious after the run had ended. `end` is then 'trouble'. */
  late?: boolean;
  /** The app was changed after the run ended, by asking for a change or in Build, so all of this is from before that. */
  stale?: boolean;
  startedAt: number;
  endedAt: number | null;
}

/** Whether "Finish it" can be started now: only on a picked version that opens, while nothing else is going on. */
export function canFinish(job: FactoryJob): boolean {
  const v = job.picked && job.sides[job.picked];
  return job.status === 'picked' && !!v && v.status === 'finished' && v.opens === true && !!v.projectId;
}
/** "Finish it" is what the job is doing right now. */
export const isFinishing = (job: FactoryJob) => job.status === 'working' && !!job.finish && job.finish.step !== null;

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
  /** The buttons that were pressed, by name. Older reports have none. */
  presses?: string[];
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
  /** Estimate. While "Finish it" is on, this is what that run has spent, not the race. */
  | { type: 'spend'; spentUsd: number }
  /**
   * What an AI is writing this moment. Never saved: the tool_call that follows says it in full.
   * Its thinking, words and tool calls come as the usual 'reasoning', 'text', 'tool_call' and 'tool_result'
   * events, with the side as their `channel`.
   */
  | { type: 'writing'; channel: Side; id: string; name: string; path: string; tail: string; lines: number };

// ——— endpoints, all under /api/factory ———

export type JobSummary = Pick<FactoryJob, 'id' | 'kind' | 'ask' | 'status' | 'message' | 'spentUsd' | 'limitUsd' | 'createdAt' | 'updatedAt'> & {
  name: string | null;
  /** "Finish it" on the picked version, for the lists and Home. Null when it never ran on it, or the version changed after that run. */
  finishState?: 'working' | FinishEnd | null;
  /** Estimate. What every "Finish it" run cost together, which is not in `spentUsd`. */
  finishUsd?: number;
};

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
/** POST /:id/finish. A limit that the next step alone would probably use up is refused with a 400 that names a fitting one. Stop is the usual POST /:id/stop, which keeps every finished round. */
export interface FinishRequest {
  limitUsd?: number;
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
