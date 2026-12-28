import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LibraryResponse } from '../../../server/library';
import { api, money } from '../../lib/api';
import { MadeRow } from './Row';
import { monthTop } from './words';

/** What this month's money was spent on, each with a way to open it. */
export function MonthSpend() {
  const [data, setData] = useState<LibraryResponse | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.get<LibraryResponse>('/library').then(setData, () => setFailed(true));
  }, []);
  if (failed) return <p className="text-sm text-mute">What it went on couldn’t be loaded. Reload the page to try again.</p>;
  if (!data) return null;
  const { items, rest } = monthTop(data.items);
  const other = data.monthUsd - data.items.reduce((t, m) => t + m.monthUsd, 0);
  if (!items.length && other < 0.05) return <p className="text-sm text-mute">Nothing has cost anything this month.</p>;
  return (
    <div>
      <h3 className="text-sm font-medium">What it went on</h3>
      <ul className="mt-1">
        {items.map((m) => (
          <MadeRow key={m.key} made={m} usd={m.monthUsd} />
        ))}
      </ul>
      {rest && (
        <p className="py-1 text-sm text-mute">
          And {rest.count} smaller {rest.count === 1 ? 'one' : 'ones'}, {money(rest.usd)} in all.
        </p>
      )}
      {other >= 0.05 && <p className="py-1 text-sm text-mute">And {money(other)} on work that isn’t on the list, like naming apps and runs that were cut off.</p>}
      {other <= -0.05 && <p className="py-1 text-sm text-mute">Together these come to {money(-other)} more than the total above, because the two are counted in different ways.</p>}
      <Link to="/made?sort=cost" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">
        See everything you made
      </Link>
      {Math.abs(other) < 0.05 && <p className="text-xs text-mute">Amounts are estimates.</p>}
    </div>
  );
}
