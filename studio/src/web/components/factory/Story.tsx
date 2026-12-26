import { Check, Circle, Minus } from 'lucide-react';
import type { FactoryJob, Side } from '../../../server/factory/types';
import { cx, Spinner } from '../ui';
import { storyOf } from './words';

const WORD = { done: 'Done', now: 'Now', next: 'Next', skipped: 'Skipped' } as const;

/** The whole job as a list of plain sentences. `latest` is the newest detail about each version being worked on. */
export function Story({ job, latest }: { job: FactoryJob; latest: Partial<Record<Side, string>> }) {
  const working = job.status === 'working';
  const lines = storyOf(job);
  return (
    <ol className="space-y-0.5">
      {lines.map((l, i) => {
        const now = l.state === 'now';
        const detail = l.step.includes(':') ? latest[l.step.slice(-1) as Side] : null;
        return (
          <li key={l.step} className={cx('relative flex gap-3 rounded-xl px-3 py-2', now && 'bg-accent/10')}>
            {i < lines.length - 1 && <span aria-hidden className={cx('absolute bottom-[-0.5rem] left-[1.4rem] top-8 w-px', l.state === 'done' ? 'bg-good/40' : 'bg-line')} />}
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
              {l.state === 'done' ? <Check className="size-4 text-good" /> : now && working ? <Spinner className="text-accent" /> : l.state === 'skipped' ? <Minus className="size-4 text-mute" /> : <Circle className={cx('size-3', now ? 'text-accent' : 'text-mute')} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cx('block text-sm [overflow-wrap:anywhere]', now ? 'font-medium' : l.state !== 'done' && 'text-mute')}>{l.text}</span>
              {now && working && detail && <span className="mt-0.5 block text-xs text-mute [overflow-wrap:anywhere]">{detail}</span>}
            </span>
            <span className={cx('mt-0.5 shrink-0 text-xs', l.state === 'done' ? 'text-good' : now ? 'text-accent' : 'text-mute')}>{now && !working ? (job.status === 'waiting' ? 'Waiting for you' : 'Stopped here') : WORD[l.state]}</span>
          </li>
        );
      })}
    </ol>
  );
}
