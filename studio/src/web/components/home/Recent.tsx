import { Link } from 'react-router-dom';
import type { LibraryResponse } from '../../../server/library';
import { dollars, money } from '../../lib/api';
import { MadeRow } from '../made/Row';

const SHOWN = 5;

/** The latest things made, races included, and the way to all of them. */
export function Recent({ library, limit }: { library: LibraryResponse | null | undefined; limit: { on: boolean; usd: number } | null }) {
  if (library === undefined) return null; // still loading: say nothing rather than "nothing yet"
  const items = library?.items.filter((m) => m.to) ?? [];
  return (
    <section aria-labelledby="recent" className="mt-11 md:mt-14">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent" className="font-display text-[1.375rem] leading-tight">
          What you made
        </h2>
        {items.length > 0 && (
          <Link to="/made" className="inline-flex min-h-11 shrink-0 items-center rounded-lg text-sm font-medium text-accent outline-accent focus-visible:outline-2">
            See all {items.length}
          </Link>
        )}
      </div>
      {library === null ? (
        <p className="mt-1 text-sm text-mute">Your list couldn’t be loaded. Reload the page to try again.</p>
      ) : items.length ? (
        <ul className="mt-1">
          {items.filter((m) => !m.inRace).slice(0, SHOWN).map((m) => (
            <MadeRow key={m.key} made={m} usd={m.spentUsd} />
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-mute">What you make shows up here.</p>
      )}
      {library && library.monthUsd > 0 && (
        <p className="mt-3 text-sm text-mute">
          {money(library.monthUsd)} spent this month{limit?.on && ` of your ${dollars(limit.usd)} limit`}.{' '}
          <Link to="/made?sort=cost" className="inline-flex min-h-11 items-center font-medium text-accent">
            See what it went on
          </Link>
        </p>
      )}
    </section>
  );
}
