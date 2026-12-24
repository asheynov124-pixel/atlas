import { FINISH, isFinishing, type FactoryJob, type Finish, type FinishEnd, type JobSummary, type Problem, type Side, type Version } from '../../../server/factory/types';
import type { Tone } from './words';

/** The last finished run of "Finish it", but only while the version it ran on is the picked one. */
export const lastFinish = (job: FactoryJob): Finish | null => (job.finish?.end && job.finish.side === job.picked ? job.finish : null);

/** Nobody has read this version since its files last changed, or ever. */
export const isUnchecked = (v: Version) => !v.checks.some((c) => c.result !== 'not_checked');

/** What a list of problems comes down to. Only a serious one that is `fixed` counts as gone. */
export function sortOut(problems: Problem[]) {
  const serious = problems.filter((p) => p.serious);
  return {
    fixed: serious.filter((p) => p.state === 'fixed'),
    left: serious.filter((p) => p.state === 'open' || p.state === 'stuck'),
    unsure: serious.filter((p) => p.state === 'unsure'),
    changed: serious.filter((p) => p.state === 'changed'),
    smaller: problems.filter((p) => !p.serious),
  };
}

/** The only time the page may say it is finished: the run says so, its own list agrees, and nothing changed since. */
export function isClean(job: FactoryJob): boolean {
  const f = lastFinish(job);
  return f?.end === 'clean' && !f.stale && !isUnchecked(job.sides[f.side]) && f.problems.every((p) => !p.serious || p.state === 'fixed');
}

/** The same short answer the lists get from the server, worked out for the page itself. */
export function finishState(job: FactoryJob): JobSummary['finishState'] {
  if (isFinishing(job)) return 'working';
  const f = lastFinish(job);
  if (!f || f.stale || (f.end === 'clean' && !isClean(job))) return null;
  return f.end;
}

interface Count {
  serious: number;
  smaller: number;
  /** Worked on, or measured before the app last changed. They may well be gone, so they aren't called known problems. */
  again: number;
  /** Only using the app can settle these. */
  yours: number;
}

/** Problems known in this version now, whoever found them. */
export function known(job: FactoryJob, side: Side): Count {
  const problems = job.finish?.side === side ? job.finish.problems : null;
  const list = problems?.filter((p) => p.state === 'open' || p.state === 'stuck') ?? job.sides[side].bugs;
  const serious = list.filter((p) => p.serious).length;
  const count = (state: Problem['state']) => problems?.filter((p) => p.state === state).length ?? 0;
  return { serious, smaller: list.length - serious, again: count('changed'), yours: count('unsure') };
}

export const countText = ({ serious, smaller, again, yours }: Count) => [serious && `${serious} serious`, smaller && `${smaller} smaller`, again && `${again} to check again`, yours && `${yours} to try yourself`].filter(Boolean).join(', ');

/** Whether "Finish it" is the main thing to do with the winner. Otherwise opening the app is. */
export function finishLeads(job: FactoryJob, side: Side): boolean {
  if (isUnchecked(job.sides[side])) return true;
  const f = lastFinish(job);
  // Anything still `changed` after one of these only needs the phone test, which this page runs by itself.
  if (f && (f.end === 'clean' || f.end === 'try_it')) return sortOut(f.problems).left.length > 0;
  const { serious, smaller, again, yours } = known(job, side);
  return serious + smaller + again + yours > 0;
}

/** Nothing is left that an AI could fix, so another run can only read the app again. */
function onlyChecks(job: FactoryJob, side: Side): boolean {
  const { serious, smaller, again, yours } = known(job, side);
  return !serious && !smaller && again + yours > 0;
}

/** What the button that starts a run is called. */
export function startLabel(job: FactoryJob): string {
  const f = lastFinish(job);
  if (!f || f.stale || (f.end === 'clean' && !isClean(job))) return 'Finish it';
  if (f.end === 'clean') return 'Finish it again';
  return onlyChecks(job, f.side) ? 'Check it again' : 'Keep going';
}

/** What a run will do first, and why. */
export function startNote(job: FactoryJob, side: Side): string {
  const f = lastFinish(job);
  if (isUnchecked(job.sides[side])) return 'Nobody has checked it as it is now, so this starts with a check.';
  if (f?.end === 'stuck') return 'The ones that wouldn’t go away get new tries.';
  if (f && onlyChecks(job, side)) return 'This only checks it again. If something still goes wrong when you use it, say so under “Ask for changes”.';
  if (f && !isClean(job)) return 'It carries on with what isn’t fixed yet, with a new limit.';
  const { serious, smaller } = known(job, side);
  return serious + smaller ? '' : 'No problems are known, so this starts with a fresh check.';
}

const HEADLINE: Record<Exclude<FinishEnd, 'clean'>, { title: string; tone: Tone }> = {
  try_it: { title: 'Now it needs you to try it', tone: 'warn' },
  limit: { title: 'It reached this run’s limit', tone: 'warn' },
  month: { title: 'It reached your monthly limit', tone: 'warn' },
  stuck: { title: 'Some problems wouldn’t go away', tone: 'warn' },
  rounds: { title: `It stopped after ${FINISH.maxRounds} rounds`, tone: 'warn' },
  stopped: { title: 'You stopped it', tone: 'default' },
  trouble: { title: 'Something went wrong', tone: 'bad' },
};

/** How the last run ended, in a few words and then a sentence or two. */
export function outcome(job: FactoryJob, f: Finish): { title: string; tone: Tone; text: string } {
  if (f.stale) return { title: 'It has changed since', tone: 'warn', text: f.summary };
  if (isClean(job)) return { title: 'No serious problems are known', tone: 'good', text: f.summary };
  if (f.late) return { title: 'Something serious turned up', tone: 'warn', text: f.summary };
  if (f.end !== 'clean') return { ...HEADLINE[f.end!], text: f.summary };
  // Something happened after a clean end, so what it said then can't be repeated as if it were still true.
  return isUnchecked(job.sides[f.side])
    ? { title: 'It has changed since it was finished', tone: 'warn', text: 'The last check found nothing serious, but that was before the latest change. Nobody has checked the app since.' }
    : { title: 'Something serious turned up', tone: 'warn', text: 'The last check found nothing serious, but a problem has been found since. It is in the list below.' };
}

/** What the last run did, without calling a round that was undone, or changed nothing, a round of fixes. */
export function effortText({ round, kept, end }: Finish): string {
  const rounds = (n: number) => `${n} ${n === 1 ? 'round' : 'rounds'} of fixes`;
  if (!round) return end === 'clean' || end === 'try_it' ? 'only had to check it' : 'didn’t get through a round of fixes';
  if (kept === round) return `made ${rounds(round)}`;
  return `tried ${rounds(round)}, ${kept ? `kept ${kept} of them` : round === 1 ? 'but it wasn’t kept' : 'but none of them was kept'},`;
}

/** Serious problems nobody has confirmed as gone. The ones only they can settle are counted apart. */
export function seriousLeft(problems: Problem[]): number {
  const { left, changed } = sortOut(problems);
  return left.length + changed.length;
}

/** The one line that says how far it has got. */
export function leftText(f: Finish): string {
  const n = seriousLeft(f.problems);
  // Before the first round nothing has been worked on yet, so these are only waiting for somebody to look.
  if (n && f.step === 'check' && !f.round && !sortOut(f.problems).left.length) return `${n} serious ${n === 1 ? 'fix' : 'fixes'} to check again`;
  if (n) return `${n} serious ${n === 1 ? 'problem' : 'problems'} left`;
  if (f.round === 0 && !f.problems.length) return 'Looking for problems';
  return 'No serious problems known so far';
}

/** The rest of the count, in the order things happen. */
export function progressText(f: Finish): string {
  const { fixed, unsure, changed } = sortOut(f.problems);
  const small = f.problems.filter((p) => !p.serious && p.state !== 'fixed').length;
  return [fixed.length && `${fixed.length} fixed`, changed.length && `${changed.length} waiting to be checked`, unsure.length && `${unsure.length} for you to try`, small && `${small} smaller ${small === 1 ? 'one' : 'ones'} left`].filter(Boolean).join(' · ');
}

export function roundText(f: Finish): string {
  if (f.step === 'fix') return `Round ${Math.min(f.round + 1, FINISH.maxRounds)}, of ${FINISH.maxRounds} at most`;
  return f.round ? `Checking round ${f.round}, of ${FINISH.maxRounds} at most` : 'Checking it before the first round';
}

/** A problem's state in a word or two. */
export const stateWord = (p: Problem): { word: string; tone: string } =>
  ({
    open: { word: p.tries ? 'Still there' : 'Not fixed', tone: 'text-bad' },
    stuck: { word: 'Still there', tone: 'text-bad' },
    changed: { word: 'Changed, not checked yet', tone: 'text-warn' },
    unsure: { word: 'Try it yourself', tone: 'text-warn' },
    fixed: { word: 'Fixed', tone: 'text-good' },
  })[p.state];
