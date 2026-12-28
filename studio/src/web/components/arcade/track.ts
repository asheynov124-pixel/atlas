import type { FactoryJob, Side } from '../../../server/factory/types';
import type { RaceBet, Result } from '../../../server/arcade/types';
import type { Moment } from '../factory/watching';
import { isBusy, letter, versionStatus } from '../factory/words';

/** The legs of a real race, in order. */
export const LEGS = ['Plan', 'Build', 'Check', 'Fix'] as const;
export const COLORS = { a: '#ff8a3d', b: '#5db4ff' } as const;
export const carName = (side: Side) => (side === 'a' ? 'orange car' : 'blue car');

const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** More steps always move a car on, a little less each time, because nobody knows how many there will be. */
const towards = (from: number, to: number, steps: number, pace: number) => from + (to - from) * (1 - Math.exp(-steps / pace));

/** How far along a version is, from 0 to 1: the legs it has finished, and the work it has done on this one. */
export function placeOf(job: FactoryJob, side: Side, moments: Moment[]): number {
  const done = (step: string) => job.done.includes(step as FactoryJob['done'][number]);
  const work = moments.filter((m) => m.kind === 'did' && !m.busy).length + (moments.at(-1)?.kind === 'writing' ? 0.5 : 0);
  if (done('ready')) return job.sides[side].status === 'failed' ? 0.9 : 1;
  if (!done('brief')) return job.sides[side].builderName ? 0.12 : 0.05;
  if (!done(`build:${side}`)) return towards(0.25, 0.49, work, 7);
  if (!done(`test:${side}`)) return isBusy(job, side) ? 0.62 : 0.5;
  if (!done(`fix:${side}`)) return isBusy(job, side) ? 0.86 : 0.75;
  return 0.97;
}

/** The newest thing an AI thought or said, cut to what fits in its bubble. */
export function thoughtOf(job: FactoryJob, side: Side, moments: Moment[], room = 60): string {
  const v = job.sides[side];
  if (v.status === 'failed') return 'I couldn’t get mine to work.';
  if (!isBusy(job, side)) return !job.done.includes('brief') ? 'Waiting for the plan.' : job.status !== 'working' ? 'Stopped for now.' : 'Waiting for the other car.';
  if (v.status === 'testing') return `${v.testerName || 'Another AI'} is checking my work.`;
  const last = moments.findLast((m) => m.kind === 'thought' || m.kind === 'said');
  const line = last?.text.split('\n').map((l) => l.replace(/^[#>*\s-]+/, '').trim()).filter(Boolean).at(-1) ?? '';
  if (!line) return 'Reading the plan.';
  if (line.length <= room) return line;
  const tail = line.slice(-room);
  return `…${tail.slice(tail.indexOf(' ') + 1)}`;
}

/** What the announcer says. Only what the page really knows. */
export function callOf(job: FactoryJob, at: Record<Side, number>): string {
  const name = (s: Side) => job.sides[s].builderName || `The ${carName(s)}`;
  if (job.status !== 'working') return 'The race has stopped';
  if (!job.done.includes('brief')) return job.sides.a.builderName ? `${name('a')} against ${name('b')}` : 'Cars to the line';
  for (const s of ['a', 'b'] as const) if (job.sides[s].status === 'failed') return `${name(s)} is out of the race`;
  const gap = at.a - at.b;
  if (Math.abs(gap) < 0.015) return 'Neck and neck!';
  const lead: Side = gap > 0 ? 'a' : 'b';
  return Math.abs(gap) > 0.1 ? `${name(lead)} is well in front` : `${name(lead)} has its nose in front`;
}

export const statusOf = (job: FactoryJob, side: Side) => (job.sides[side].builderName ? versionStatus(job, side) : `Version ${letter(side)}`);

/** Who won, in a few words. */
export function headline(r: Result): string {
  if (r.winner === 'tie') return 'A dead heat!';
  if (r.winner === 'none') return 'No winner this time';
  return `${r[r.winner]!.name} wins!`;
}

/** Why, in a sentence. */
export function whyText(r: Result): string {
  const { a, b, winner } = r;
  if (winner === 'none') return a && b ? 'The two couldn’t both be checked, so it wouldn’t be fair to call it.' : 'It didn’t get to the finish, so nobody won.';
  if (!a || !b) return 'The other version didn’t work out.';
  if (winner === 'tie') return `Both passed ${some(a.passed, 'check')}, with the same number of serious problems.`;
  const [w, l] = winner === 'a' ? [a, b] : [b, a];
  return w.passed !== l.passed ? `It passed ${w.passed} of ${w.of} checks. ${l.name} passed ${l.passed}.` : `Both passed ${some(w.passed, 'check')}, but ${l.name} had more serious problems.`;
}

/** What happened to their chips, or nothing when they only watched. */
export function chipsText({ side, chips, paid, result }: RaceBet): string {
  if (!side || !chips || paid === null || !result) return '';
  if (result.winner === 'none' || result.winner === 'tie') return `Your ${chips} chips come back to you.`;
  return paid ? `You called it: ${paid} chips.` : 'Not your car this time. The apps are still yours.';
}
