import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Estimate, EstimateKind } from '../../server/estimate';
import { api } from '../lib/api';
import { basisWords, costWarning, costWords } from '../lib/cost';
import { cx } from './ui';

/**
 * What a job will probably cost, beside the button that starts it. Without an answer it shows nothing:
 * a missing estimate must never get in the way of starting.
 */
export function CostHint({ what, model, mode, type, app, agent, limit, label, after, className }: { what: EstimateKind; model?: string; mode?: string; type?: string; app?: string; agent?: string; limit?: number; /** Which button this is about, where there are two. */ label?: string; after?: string; className?: string }) {
  const [e, setE] = useState<Estimate | null>(null);
  const q = new URLSearchParams({ what });
  // "default" on a start box means the AI saved for that kind of work, which the server knows.
  if (model && model !== 'default') q.set('model', model);
  if (what === 'research' && mode) q.set('mode', mode);
  if (what === 'doc' && type) q.set('type', type);
  if (what === 'build' && app) q.set('app', app);
  if (agent) q.set('agent', agent);
  if (limit) q.set('limit', String(limit));
  const url = `/estimate?${q}`;
  useEffect(() => {
    let stale = false;
    const load = () =>
      api.get<Estimate>(url).then(
        (r) => !stale && setE(r),
        () => !stale && setE(null),
      );
    load();
    window.addEventListener('atlas:spend', load);
    return () => {
      stale = true;
      window.removeEventListener('atlas:spend', load);
    };
  }, [url]);
  if (!e) return null;
  const warn = costWarning(what, e, limit);
  const basis = basisWords(what, e);
  return (
    <div className={cx('text-[13px] leading-relaxed text-mute', className)} role="status">
      {label && `${label}: `}
      <span className="font-medium text-ink">{costWords(e)}</span>
      {after ? ` ${after}` : basis && ` (${basis}).`}
      {warn && (
        <span className="mt-0.5 block text-warn">
          {warn.text}{' '}
          {warn.raise && (
            <Link to="/settings#spend" className="tap-text font-medium underline underline-offset-2">
              Raise the limit
            </Link>
          )}
        </span>
      )}
    </div>
  );
}
