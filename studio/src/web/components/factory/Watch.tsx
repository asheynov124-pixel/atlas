import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Brain, Check, ChevronRight, FilePlus2, FileX2, Pencil, Search, X } from 'lucide-react';
import type { FactoryJob, Side } from '../../../server/factory/types';
import type { TimelineItem } from '../../lib/useRun';
import { Card, cx, Dots } from '../ui';
import { isBusy, letter, versionStatus } from './words';
import { doingNow, stepsOf, type Moment } from './watching';

/** Long enough to scroll back through, short enough for a phone. */
const SHOW = 60;

/** Both AIs at work: what each is thinking, and the files it writes as it writes them. */
export function Watch({ job, items }: { job: FactoryJob; items: TimelineItem[] }) {
  const [side, setSide] = useState<Side>('a');
  // Once it has stopped, a file it was in the middle of isn't being written any more.
  const of = (s: Side) => stepsOf(items, s).filter((m) => m.kind !== 'writing' || isBusy(job, s));
  const moments = { a: of('a'), b: of('b') };
  const working = isBusy(job, 'a') || isBusy(job, 'b');
  const sides = (['a', 'b'] as const).filter((s) => moments[s].length || isBusy(job, s));
  if (!sides.length) return null;
  const shown = sides.includes(side) ? side : sides[0];
  return (
    <Card className="p-3 sm:p-4">
      <h2 className="font-semibold">{working ? 'Watch them work' : 'How they worked'}</h2>
      <p className="mt-0.5 text-xs text-mute">Thinking is shown as far as each company shares it, which is usually a summary.</p>
      {sides.length > 1 && (
        <div role="tablist" aria-label="Which AI to watch" className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-line p-1 md:hidden">
          {sides.map((s) => (
            <button key={s} role="tab" aria-selected={s === shown} onClick={() => setSide(s)} className={cx('flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-2 text-sm', s === shown ? 'bg-panel2 font-medium text-ink' : 'text-mute')}>
              <span className="truncate">{job.sides[s].builderName || `Version ${letter(s)}`}</span>
              {isBusy(job, s) && <span aria-label="working" className="size-2 shrink-0 rounded-full bg-accent motion-safe:animate-pulse" />}
            </button>
          ))}
        </div>
      )}
      <div className={cx('mt-3 grid gap-4', sides.length > 1 && 'md:grid-cols-2')}>
        {sides.map((s) => (
          <Feed key={s} job={job} side={s} moments={moments[s]} className={s === shown ? '' : 'max-md:hidden'} />
        ))}
      </div>
    </Card>
  );
}

function Feed({ job, side, moments, className }: { job: FactoryJob; side: Side; moments: Moment[]; className: string }) {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Follows along at the bottom, until they scroll up to read something.
  const follow = useRef(true);
  const busy = isBusy(job, side);
  useEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  });
  const shown = all ? moments : moments.slice(-SHOW);
  const v = job.sides[side];
  return (
    <section aria-label={`${v.builderName || 'The AI'}, version ${letter(side)}`} className={cx('min-w-0', className)}>
      <div className="mb-2 flex min-w-0 items-baseline gap-2 text-sm">
        <span className="shrink-0 font-medium max-md:hidden">{v.builderName}</span>
        <span className="min-w-0 truncate text-xs text-mute">{busy ? doingNow(moments) : versionStatus(job, side)}</span>
      </div>
      <div
        ref={box}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          // Hidden on the other tab, everything measures 0.
          if (el.clientHeight) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        className="h-80 space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-line bg-bg p-3 md:h-96"
      >
        {shown.length < moments.length && (
          <button
            className="min-h-11 text-sm text-accent"
            onClick={() => {
              follow.current = false;
              setAll(true);
            }}
          >
            Show the {moments.length - shown.length} earlier steps
          </button>
        )}
        {shown.map((m) => (
          <Row key={m.key} m={m} />
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-xs text-mute">
            <Dots /> {moments.length ? '' : 'Reading the plan'}
          </div>
        )}
      </div>
    </section>
  );
}

const ICON = { write: FilePlus2, edit: Pencil, delete: FileX2, look: Search, check: Check, broken: X } as const;

function Row({ m }: { m: Moment }) {
  const [open, setOpen] = useState(false);
  if (m.kind === 'thought')
    return (
      <div className="flex gap-2.5 text-sm">
        <Brain className="mt-0.5 size-4 shrink-0 text-accent" aria-label="Thinking" />
        <p className="min-w-0 whitespace-pre-wrap text-mute [overflow-wrap:anywhere]">{m.text}</p>
      </div>
    );
  if (m.kind === 'said') return <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{m.text}</p>;
  if (m.kind === 'note')
    return (
      <div className="flex gap-2.5 text-xs text-mute">
        <AlertTriangle className="mt-px size-4 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{m.text}</span>
      </div>
    );
  if (m.kind === 'writing')
    return (
      <div className="overflow-hidden rounded-lg border border-accent/50">
        <div className="flex items-center gap-2 px-2.5 py-2 text-xs">
          <Pencil className="size-3.5 shrink-0 text-accent" />
          <span className="min-w-0 truncate">{m.text}</span>
          <span className="ml-auto shrink-0 text-mute">
            {m.lines} {m.lines === 1 ? 'line' : 'lines'}
          </span>
        </div>
        {/* Anchored to the bottom, so the newest line is always the one in view. */}
        <div className="flex h-36 flex-col justify-end overflow-hidden border-t border-line px-2.5 py-2">
          <pre className="whitespace-pre-wrap font-mono text-xs text-mute [overflow-wrap:anywhere]">{m.code}</pre>
        </div>
      </div>
    );
  const Icon = ICON[m.icon];
  const head = (
    <>
      <Icon className={cx('size-3.5 shrink-0', m.bad ? 'text-bad' : m.icon === 'check' ? 'text-good' : 'text-mute')} />
      <span className="min-w-0 truncate">{m.text}</span>
      {m.busy && <Dots />}
    </>
  );
  if (!m.code) return <div className="flex min-w-0 items-center gap-2 text-xs">{head}</div>;
  return (
    <div className="rounded-lg border border-line">
      <button aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full min-w-0 items-center gap-2 px-2.5 text-left text-xs">
        {head}
        <ChevronRight className={cx('ml-auto size-4 shrink-0 text-mute transition', open && 'rotate-90')} />
      </button>
      {open && <pre className="max-h-72 overflow-auto whitespace-pre-wrap border-t border-line px-2.5 py-2 font-mono text-xs text-mute [overflow-wrap:anywhere]">{m.code}</pre>}
    </div>
  );
}
