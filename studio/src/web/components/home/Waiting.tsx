import { Link } from 'react-router-dom';
import { ALL } from './Workflows';
import type { News } from './news';

/** What needs you, right under the box. Nothing is shown when nothing does. */
export function Waiting({ news }: { news: Record<string, News | undefined> }) {
  const needs = ALL.flatMap((w) => (news[w.to]?.needs ? [{ ...news[w.to]!, from: w.label }] : []));
  if (!needs.length) return null;
  return (
    <ul aria-label="Waiting for you" className="mt-3 md:mt-4">
      {needs.map((n) => (
        <li key={n.to}>
          <Link to={n.to} className="flex min-h-11 items-center justify-between gap-4 rounded-lg px-2.5 py-1.5 outline-accent focus-visible:outline-2 md:px-3">
            <span className="text-answer line-clamp-2 min-w-0 pb-0.5 font-medium underline decoration-1 underline-offset-4">{n.text}</span>
            <span className="max-w-[45%] shrink-0 text-right text-[13px] text-mute">{n.from}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
