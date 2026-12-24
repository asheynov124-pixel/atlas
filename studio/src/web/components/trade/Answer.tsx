import type { ReactNode } from 'react';
import { AlertTriangle, CalendarClock, Shield, X, Zap } from 'lucide-react';
import { niceDate } from '../../../server/house/maths';
import type { Answer, AnswerKind } from '../../../server/trade/types';
import { cx } from '../ui';

// "Survived" isn't a yes, so it never gets a tick or the green one.
const LOOK: Record<AnswerKind, { icon?: typeof X; box: string; mark: string }> = {
  killed: { icon: X, box: 'border-bad/40 bg-bad/10', mark: 'bg-bad' },
  survived: { icon: Shield, box: 'border-accent/40 bg-accent/10', mark: 'bg-accent' },
  cant_tell: { box: 'border-line bg-panel', mark: 'bg-mute' },
};

export function AnswerMark({ kind, className }: { kind: AnswerKind; className?: string }) {
  const { icon: Icon, mark } = LOOK[kind];
  return (
    <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full font-bold text-bg', mark, className)}>
      {Icon ? <Icon className="size-3/5" strokeWidth={3} /> : '?'}
    </span>
  );
}

/** The answer. It comes first and it is the biggest thing on the page. */
export function AnswerCard({ answer, children }: { answer: Answer; children: ReactNode }) {
  return (
    <section aria-label="The answer" className={cx('rounded-2xl border p-5 transition duration-500 [overflow-wrap:anywhere] motion-reduce:transition-none sm:p-7 starting:translate-y-2 starting:opacity-0', LOOK[answer.kind].box)}>
      <div className="flex items-start gap-3.5 sm:gap-5">
        <AnswerMark kind={answer.kind} className="size-12 text-3xl sm:size-16 sm:text-4xl" />
        <h2 className="min-w-0 self-center text-[28px] font-bold leading-tight tracking-tight sm:text-4xl">{answer.title}</h2>
      </div>
      <p className="mt-4 leading-relaxed">{answer.why}</p>
      <dl className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2 sm:gap-6">
        <Next icon={Zap} name="What would change it">
          {answer.changesIt}
        </Next>
        <Next icon={CalendarClock} name="Look again on">
          <span className="block text-lg font-semibold">{niceDate(answer.lookAgain.date)}</span>
          <span className="text-sm text-mute">{answer.lookAgain.why}</span>
        </Next>
      </dl>
      {answer.cautions.length > 0 && (
        <div className="mt-5 rounded-xl border border-warn/40 bg-panel px-4 pb-2 pt-3">
          <h3 className="text-sm font-semibold">Before you rely on this</h3>
          <ul className="mt-1 divide-y divide-line text-sm">
            {answer.cautions.map((c) => (
              <li key={c} className="flex gap-2.5 py-2">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
                <span className="min-w-0">{c}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </section>
  );
}

function Next({ icon: Icon, name, children }: { icon: typeof X; name: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-2 text-sm font-medium text-mute">
        <Icon aria-hidden className="size-4 shrink-0" /> {name}
      </dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
