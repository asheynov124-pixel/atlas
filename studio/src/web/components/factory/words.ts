import { isFinishing, type FactoryJob, type JobKind, type JobStatus, type JobSummary, type Side, type Step, type Study } from '../../../server/factory/types';

export type Tone = 'default' | 'good' | 'warn' | 'bad' | 'accent';

export const JOB_STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  working: { label: 'Working', tone: 'accent' },
  waiting: { label: 'Needs you', tone: 'warn' },
  paused: { label: 'Paused', tone: 'warn' },
  stopped: { label: 'Stopped', tone: 'default' },
  failed: { label: 'Didn’t finish', tone: 'bad' },
  ready: { label: 'Ready to try', tone: 'good' },
  picked: { label: 'Winner picked', tone: 'good' },
};

/** The badge for a job, which says more than "Winner picked" once "Finish it" has been used on the winner. */
export function jobBadge(status: JobStatus, finish: JobSummary['finishState']): { label: string; tone: Tone } {
  if (status === 'working' && finish === 'working') return { label: 'Being finished', tone: 'accent' };
  if (status !== 'picked' || !finish || finish === 'working') return JOB_STATUS[status];
  if (finish === 'clean') return { label: 'Finished', tone: 'good' };
  return finish === 'try_it' ? { label: 'Yours to try', tone: 'warn' } : { label: 'Not finished yet', tone: 'warn' };
}

const DAY = 24 * 60 * 60_000;

/**
 * The race of this kind they would most want to know about, or undefined when none is under way or waiting for them.
 * How "Finish it" went is news for a day, since they were told they could close the page.
 */
export function raceToShow(jobs: JobSummary[], kind: JobKind): JobSummary | undefined {
  const order: JobStatus[] = ['waiting', 'paused', 'ready', 'working', 'picked'];
  const isNews = (j: JobSummary) => j.status !== 'picked' || (!!j.finishState && Date.now() - j.updatedAt < DAY);
  return jobs.filter((j) => j.kind === kind && order.includes(j.status) && isNews(j)).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.updatedAt - a.updatedAt)[0];
}

/** What was read, counted: "200 reviews", or "6 web pages" when Apple's reviews couldn't be. */
export const readCount = (s: Study, n = s.reviewsRead) => `${n} ${s.source === 'web' ? 'web page' : 'review'}${n === 1 ? '' : 's'}`;

/** Everything was built and tested. It stays true while a later change is being made. */
export const isOver = (job: FactoryJob) => job.done.includes('ready');

export const letter = (side: Side) => side.toUpperCase();
export const other = (side: Side): Side => (side === 'a' ? 'b' : 'a');

/** Whether an AI is working on this version right now, rather than on the other one. */
export function isBusy(job: FactoryJob, side: Side): boolean {
  const { status } = job.sides[side];
  if (job.status !== 'working') return false;
  if (isFinishing(job)) return job.finish!.side === side;
  // While one version waits for the other to finish the same step, nobody is working on it.
  const steps = stepsNow(job);
  if (steps.some((s) => s.includes(':')) && !steps.some((s) => s.endsWith(`:${side}`))) return false;
  return status === 'building' || status === 'fixing' || (status === 'testing' && (steps.includes(`test:${side}`) || steps.includes(`fix:${side}`)));
}

/** The steps under way, or the ones it stopped in. */
const stepsNow = (job: FactoryJob): Step[] => (job.doing?.length ? job.doing : job.step ? [job.step] : []);

/** What this version is doing, in words. */
export function versionStatus(job: FactoryJob, side: Side): string {
  const { status } = job.sides[side];
  if (isFinishing(job) && job.finish!.side === side) return 'Being finished';
  if (status === 'failed') return 'Didn’t work out';
  if (status === 'finished') return 'Ready';
  if (status === 'waiting') return 'Waiting its turn';
  if (status === 'testing' && !isBusy(job, side)) return job.done.includes(`test:${side}`) ? 'Checked' : 'Built';
  if (job.status !== 'working') return 'Unfinished';
  return status === 'building' ? 'Being built' : status === 'testing' ? 'Being checked' : isOver(job) ? 'Being changed' : 'Being fixed';
}

const ORDER: Step[] = ['study', 'brief', 'build:a', 'build:b', 'test:a', 'test:b', 'fix:a', 'fix:b', 'ready'];

export interface StoryLine {
  step: Step;
  state: 'done' | 'now' | 'next' | 'skipped';
  text: string;
}

/** The job told as a story: what happened, what is happening, and what comes next. */
export function storyOf(job: FactoryJob): StoryLine[] {
  const over = isOver(job);
  return ORDER.filter((s) => s !== 'study' || job.kind === 'clone').map((step) => {
    const side = step.includes(':') ? (step.slice(-1) as Side) : null;
    const state = job.done.includes(step) ? 'done' : side && (job.sides[side].status === 'failed' || over) ? 'skipped' : stepsNow(job).includes(step) ? 'now' : 'next';
    return { step, state, text: say(job, step, side, state) };
  });
}

function say(job: FactoryJob, step: Step, side: Side | null, state: StoryLine['state']): string {
  const pick = (done: string, now: string, next: string) => (state === 'done' ? done : state === 'now' && job.status === 'working' ? now : next);
  if (step === 'study') {
    const app = job.study?.app?.name ?? job.ask;
    return pick(job.study?.reviewsRead ? `Read ${readCount(job.study)} about ${app}` : `Looked for reviews of ${app}`, `Reading what people say about ${app}`, `Read what people say about ${app}`);
  }
  if (step === 'brief') return pick('Wrote one plan for both builders', 'Writing one plan for both builders', 'Write one plan for both builders');
  if (step === 'ready') return pick('Finished', 'Getting everything ready for you', 'You try both and pick the winner');
  const v = job.sides[side!];
  const name = `version ${letter(side!)}`;
  const builder = v.builderName || (side === 'a' ? 'One AI' : 'A rival AI');
  // Checks made after the race belong to "Finish it", not to this story.
  const tester = v.raceTester || v.testerName || 'Another AI';
  const checked = v.raceTester === undefined ? v.checks.some((c) => c.result !== 'not_checked') || v.fixRounds > 0 : v.raceTester !== null;
  if (state === 'skipped') return `${step.startsWith('build') ? 'Building' : step.startsWith('test') ? 'Checking' : 'Fixing'} ${name}`;
  // A version that failed never got any further than this step.
  const lost = state === 'done' && v.status === 'failed';
  if (lost && step.startsWith('build') && !job.done.includes(`test:${side!}`)) return `${builder} couldn’t build ${name}`;
  if (lost && step.startsWith('fix')) return `${builder} couldn’t get ${name} working`;
  if (step.startsWith('build')) return pick(`${builder} built ${name}`, `${builder} is building ${name}`, `${builder} builds ${name}`);
  if (step.startsWith('test')) return pick(checked ? `${tester} checked ${name}` : `Nobody could check ${name}`, `${tester} is checking ${name}`, `${tester} checks ${name}`);
  if (state === 'done' && !v.fixRounds) return `No fixes made to ${name}`;
  if (state === 'done' && !v.fixed) return `${builder} tried to fix ${name}, but the fixes weren’t used`;
  return pick(`${builder} made fixes to ${name}`, `${builder} is fixing the bugs in ${name}`, `${builder} fixes any bugs in ${name}`);
}
