import { useState } from 'react';
import { ChevronDown, Star } from 'lucide-react';
import type { ContinueJobRequest, FactoryJob } from '../../../server/factory/types';
import { Button, Card, Input } from '../ui';
import { isOver, readCount } from './words';

/** What people complain about, in their own words. Quotes and counts come from reviews the server really read. */
export function StudyPanel({ job, busy, onContinue }: { job: FactoryJob; busy: boolean; onContinue: (b: ContinueJobRequest) => void }) {
  const s = job.study;
  if (!s || !(s.app || s.note || s.complaints.length)) return null;
  const reading = !s.reviewsRead && !s.note;
  const most = Math.max(1, ...s.complaints.map((c) => c.count));
  return (
    <Card className="p-4">
      <h2 className="font-semibold">{reading ? 'The app being studied' : 'What people complain about'}</h2>
      {s.app && (
        <p className="mt-0.5 text-sm text-mute [overflow-wrap:anywhere]">
          {s.app.name} by {s.app.developer}
        </p>
      )}
      {s.reviewsRead > 0 && <p className="mt-1 text-xs text-mute">{readCount(s)} read{s.source === 'apple' && ', from the App Store'}.</p>}
      {s.note && <p className="mt-1 text-xs text-mute [overflow-wrap:anywhere]">{s.note}</p>}
      {s.complaints.length > 0 && (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {s.complaints.map((c, i) => (
            <li key={i} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{c.theme}</span>
                <span className="shrink-0 text-xs text-mute">
                  {readCount(s, c.count)}
                </span>
              </div>
              <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-accent" style={{ width: `${(c.count / most) * 100}%` }} />
              </div>
              {c.quotes.slice(0, 2).map((q, j) => (
                <blockquote key={j} className="mt-2 border-l-2 border-accent/50 pl-3 text-sm text-mute [overflow-wrap:anywhere]">
                  “{q.text}”
                  {q.stars != null && (
                    <span className="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap text-xs">
                      {q.stars} <Star className="size-3 fill-current" aria-label={q.stars === 1 ? 'star' : 'stars'} />
                    </span>
                  )}
                </blockquote>
              ))}
            </li>
          ))}
        </ul>
      )}
      {!isOver(job) && job.status !== 'waiting' && (
        <details className="group mt-3 border-t border-line pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-accent">
            Not the right app? <ChevronDown className="size-4 transition group-open:rotate-180" />
          </summary>
          <p className="mb-2 text-sm text-mute">Choosing another app starts this race again. What it has spent so far still counts.</p>
          <AppChooser job={job} busy={busy} onContinue={onContinue} />
        </details>
      )}
    </Card>
  );
}

/** Choose another match, or paste an App Store link. */
export function AppChooser({ job, busy, onContinue }: { job: FactoryJob; busy: boolean; onContinue: (b: ContinueJobRequest) => void }) {
  const [link, setLink] = useState('');
  const appId = link.match(/id(\d{5,12})\b/)?.[1] ?? link.trim().match(/^\d{5,12}$/)?.[0];
  return (
    <div className="space-y-2">
      {job.study?.others.map((a) => (
        <button
          key={a.id}
          type="button"
          disabled={busy}
          onClick={() => onContinue({ appId: a.id })}
          className="block min-h-11 w-full rounded-lg border border-line bg-panel2 px-3 py-2 text-left transition hover:border-faint disabled:opacity-50"
        >
          <span className="block text-sm font-medium [overflow-wrap:anywhere]">{a.name}</span>
          <span className="block text-xs text-mute [overflow-wrap:anywhere]">{a.developer}</span>
        </button>
      ))}
      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (appId) onContinue({ appId });
        }}
      >
        <label className="block text-sm">
          {job.study?.others.length ? 'Or paste' : 'Paste'} the app’s App Store link
          <Input className="mt-1 h-11" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://apps.apple.com/…" inputMode="url" autoComplete="off" />
        </label>
        {link.trim() && !appId && <p className="text-xs text-warn">That doesn’t look like an App Store link. In the App Store, tap Share, then Copy Link.</p>}
        <Button type="submit" size="lg" disabled={!appId || busy} className="w-full sm:w-auto">
          Study this app instead
        </Button>
      </form>
    </div>
  );
}
