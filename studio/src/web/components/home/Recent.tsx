import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Clapperboard, FileText, Hammer, PenTool, Presentation, Table2, Telescope } from 'lucide-react';
import { timeAgo } from '../../lib/api';

type Item = { name: string; to: string; at: number; what: string; icon: any; state?: string };

const DOCS: Record<string, [what: string, icon: any]> = { slides: ['Slides', Presentation], sheet: ['Spreadsheet', Table2], whiteboard: ['Whiteboard', PenTool], animation: ['Animation', Clapperboard] };
// Finished is the normal case, so only the others are said.
const STATES: Record<string, string> = { running: 'Working', error: 'Didn’t finish', cancelled: 'Stopped' };
const ALL = [
  ['Apps', '/build'],
  ['Research', '/research'],
  ['Documents', '/docs'],
  ['Agents', '/agents'],
];
const SHOWN = 5;

/** The last four of each kind in one list, newest first, and the way to all of them. */
export function Recent({ recent }: { recent: any }) {
  const [more, setMore] = useState(false);
  if (!recent.projects) return null; // still loading: say nothing rather than "nothing yet"
  const items: Item[] = [
    ...recent.projects.slice(0, 4).map((p: any) => ({ name: p.name, to: `/build/${p.id}`, at: p.updated_at, what: 'App', icon: Hammer })),
    ...[...recent.research].sort((a: any, b: any) => b.updated_at - a.updated_at).slice(0, 4).map((r: any) => ({ name: r.query, to: `/research/${r.id}`, at: r.updated_at, what: 'Research', icon: Telescope, state: STATES[r.status] })),
    ...recent.docs.slice(0, 4).map((d: any) => ({ name: d.title, to: `/docs/${d.id}`, at: d.updated_at, what: DOCS[d.type]?.[0] ?? 'Document', icon: DOCS[d.type]?.[1] ?? FileText })),
    ...recent.agents.slice(0, 4).map((a: any) => ({ name: a.name, to: `/agents/${a.id}`, at: a.updated_at, what: a.kind === 'researcher' ? 'Research agent' : 'Agent', icon: Bot })),
  ].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const link = 'rounded-lg outline-accent focus-visible:outline-2';
  return (
    <section aria-labelledby="recent" className="mt-11 md:mt-14">
      <h2 id="recent" className="font-display text-[1.375rem] leading-tight">
        Recent
      </h2>
      {items.length ? (
        <ul className="mt-2">
          {(more ? items : items.slice(0, SHOWN)).map((x) => (
            <li key={x.to}>
              <Link to={x.to} className={`flex min-h-14 items-center gap-3.5 text-[15px] hover:bg-panel2 md:-mx-3 md:px-3 ${link}`}>
                <x.icon className="size-[1.125rem] shrink-0 text-mute" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate leading-snug">{x.name}</span>
                  <span className="block text-[13px] leading-snug text-mute">{[x.what, x.state?.toLowerCase(), x.at && timeAgo(x.at)].filter(Boolean).join(', ')}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-mute">What you make shows up here.</p>
      )}
      {!more && items.length > SHOWN && (
        <button onClick={() => setMore(true)} className={`min-h-11 text-sm font-medium ${link}`}>
          Show {items.length - SHOWN} more
        </button>
      )}
      <nav aria-label="Everything you have made" className="mt-3 flex flex-wrap text-sm text-mute">
        <span className="inline-flex min-h-11 items-center pr-2">See all</span>
        {ALL.map(([label, to]) => (
          <Link key={to} to={to} className={`inline-flex min-h-11 min-w-11 items-center px-2 font-medium text-ink hover:underline ${link}`}>
            {label}
          </Link>
        ))}
      </nav>
    </section>
  );
}
