import { Check, Circle } from 'lucide-react';
import type { HouseJob } from '../../../server/house/types';
import { cx, Spinner } from '../ui';
import { storyOf } from './words';

const WORD = { done: 'Done', now: 'Now', next: 'Next' } as const;

/** The whole job as a list of plain sentences, in the same look as the App factory's. */
export function Story({ job }: { job: HouseJob }) {
  const working = job.status === 'working';
  const lines = storyOf(job);
  return (
    <ol className="space-y-0.5">
      {lines.map((l, i) => {
        const now = l.state === 'now';
        return (
          <li key={l.step} className={cx('relative flex gap-3 rounded-xl px-3 py-2', now && 'bg-accent/10')}>
            {i < lines.length - 1 && <span aria-hidden className={cx('absolute bottom-[-0.5rem] left-[1.4rem] top-8 w-px', l.state === 'done' ? 'bg-good/40' : 'bg-line')} />}
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center">{l.state === 'done' ? <Check className="size-4 text-good" /> : now && working ? <Spinner className="text-accent" /> : <Circle className={cx('size-3', now ? 'text-accent' : 'text-mute')} />}</span>
            <span className={cx('min-w-0 flex-1 text-sm [overflow-wrap:anywhere]', now ? 'font-medium' : l.state !== 'done' && 'text-mute')}>{l.text}</span>
            <span className={cx('mt-0.5 shrink-0 text-xs', l.state === 'done' ? 'text-good' : now ? 'text-accent' : 'text-mute')}>{now && !working ? (job.status === 'waiting' ? 'Waiting for you' : 'Stopped here') : WORD[l.state]}</span>
          </li>
        );
      })}
    </ol>
  );
}
