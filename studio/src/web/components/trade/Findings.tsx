import type { ReactNode } from 'react';
import { AlertTriangle, Check, ChevronDown, ExternalLink, X } from 'lucide-react';
import { niceDate } from '../../../server/house/maths';
import { judgesOf } from '../../../server/trade/maths';
import type { Claim, Point, Quote, RivalCase, Source, TradeJob, Verdict } from '../../../server/trade/types';
import { Badge, Card, cx } from '../ui';
import { formWords, gapsIn, sameJudge, VERDICT_WORD, webLink, WEIGHT_WORD } from './words';

const box = 'min-w-0 p-4 [overflow-wrap:anywhere] sm:p-5';
const Title = ({ children, note }: { children: ReactNode; note?: ReactNode }) => (
  <>
    <h2 className="font-semibold">{children}</h2>
    {note && <p className="mt-0.5 text-sm text-mute">{note}</p>}
  </>
);

function Out({ url, children }: { url: string | null; children: ReactNode }) {
  const href = webLink(url);
  if (!href) return <span className="block py-1 text-sm">{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-sm text-accent underline underline-offset-2">
      <span className="min-w-0">{children}</span> <ExternalLink aria-hidden className="size-3.5 shrink-0" />
    </a>
  );
}

/** The exact words something rests on, each with the page they are on. */
function Quotes({ quotes, sources }: { quotes: Quote[]; sources: Source[] }) {
  return quotes.map((q) => {
    const s = sources.find((x) => x.id === q.source);
    return (
      <figure key={q.source + q.text} className="mt-3 border-l-2 border-line pl-3 text-sm">
        <blockquote>“{q.text}”</blockquote>
        {s && (
          <figcaption className="text-xs text-mute">
            <Out url={s.url}>{s.title || s.publisher}</Out>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {[s.publisher, s.date ? niceDate(s.date) : 'no date given'].filter(Boolean).join(', ')}
              {s.weak && <Badge tone="warn">Weak source</Badge>}
            </span>
          </figcaption>
        )}
      </figure>
    );
  });
}

/** The two rivals' points, strongest first, with what the judge made of each. */
export function CasesCard({ job }: { job: TradeJob }) {
  const cases = job.cases.filter((c) => !c.couldnt);
  if (!cases.length) return null;
  const judged = job.done.includes('judge');
  const points = cases.flatMap((c) => c.points);
  const ruled = points.filter((p) => p.kept !== null).length;
  return (
    <Card className={box}>
      <Title note={`${cases.length > 1 ? 'Two rival AIs were' : 'One AI was'} told to argue that this loses money. ${job.judge ? `${judgesOf(job.judge).map((x) => x.by).join(' and ')} judged ${ruled < points.length ? `${ruled} of the ${points.length} points${judged ? '' : ' so far'}` : 'each point'}.` : judged ? 'Nobody could judge the points, so none of them counted.' : 'Another AI judges each point next.'}`}>The case against</Title>
      {sameJudge(job.judge) && <p className="mt-2 text-sm text-warn">{sameJudge(job.judge)}</p>}
      <div className="mt-4 space-y-6">
        {cases.map((c) => (
          <Rival key={c.by} c={c} job={job} />
        ))}
      </div>
    </Card>
  );
}

function Rival({ c, job }: { c: RivalCase; job: TradeJob }) {
  const standing = c.points.filter((p) => p.kept !== false);
  const out = c.points.filter((p) => p.kept === false);
  return (
    <section aria-label={`${c.by}’s case`}>
      <h3 className="border-b border-line pb-2 font-medium">{c.by}</h3>
      {standing.length ? (
        <ol className="divide-y divide-line">
          {standing.map((p) => (
            <PointItem key={p.id} p={p} job={job} />
          ))}
        </ol>
      ) : (
        <p className="py-3 text-sm">{c.points.length ? 'The judge threw out every point it made.' : 'It found nothing it could back up.'}</p>
      )}
      {out.length > 0 && (
        <Fewer title={`${out.length} ${out.length === 1 ? 'point' : 'points'} thrown out by the judge`}>
          <ol className="divide-y divide-line">
            {out.map((p) => (
              <PointItem key={p.id} p={p} job={job} />
            ))}
          </ol>
        </Fewer>
      )}
      {c.thrownOut > 0 && <p className="mt-2 text-xs text-mute">{c.thrownOut === 1 ? '1 more point was' : `${c.thrownOut} more points were`} dropped before judging: no source behind {c.thrownOut === 1 ? 'it' : 'them'}, or words or numbers that weren’t in it.</p>}
      {c.searched.length > 0 && <p className="mt-2 text-xs text-mute">Searched for: {c.searched.join(' · ')}</p>}
    </section>
  );
}

function PointItem({ p, job }: { p: Point; job: TradeJob }) {
  const claim = job.claims.find((c) => c.id === p.against);
  const weight = p.kept && p.weight ? WEIGHT_WORD[p.weight] : null;
  return (
    <li className="py-3.5">
      {weight && (
        <Badge tone={weight.tone} className="mb-1.5">
          {weight.label}
        </Badge>
      )}
      <p>{p.text}</p>
      {claim && <p className="mt-1 text-sm text-mute">Goes against your reason: {claim.text}</p>}
      <Quotes quotes={p.quotes} sources={job.sources} />
      {p.ruling && (
        <p className="mt-2 text-sm">
          <b className="font-semibold">Judge:</b> {p.ruling}
        </p>
      )}
    </li>
  );
}

const MARKS: Record<Verdict, { icon?: typeof Check; look: string }> = {
  true: { icon: Check, look: 'text-good' },
  false: { icon: X, look: 'text-bad' },
  cant_tell: { look: 'text-mute' },
};

export function ClaimsCard({ job }: { job: TradeJob }) {
  if (!job.claims.length) return null;
  return (
    <Card className={box}>
      <Title note="Your reasons, split into claims and checked against company papers and news.">Your reasons</Title>
      <ol className="mt-2 divide-y divide-line">
        {job.claims.map((c) => (
          <ClaimItem key={c.id} c={c} sources={job.sources} />
        ))}
      </ol>
    </Card>
  );
}

function ClaimItem({ c, sources }: { c: Claim; sources: Source[] }) {
  const mark = c.verdict && MARKS[c.verdict];
  return (
    <li className="py-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={cx('inline-flex items-center gap-1 font-semibold', mark ? mark.look : 'text-mute')}>
          {mark && (mark.icon ? <mark.icon aria-hidden className="size-4" strokeWidth={3} /> : <span aria-hidden className="w-4 text-center">?</span>)}
          {c.verdict ? VERDICT_WORD[c.verdict] : 'Not checked yet'}
        </span>
        {c.key && <Badge tone="accent">The trade rests on this</Badge>}
        {c.kind !== 'fact' && <Badge>{c.kind === 'forecast' ? 'About the future' : 'An opinion'}</Badge>}
      </div>
      <p className="mt-1.5 font-medium">{c.text}</p>
      {c.why && <p className="mt-1 text-sm">{c.why}</p>}
      <Quotes quotes={c.quotes} sources={sources} />
      {c.from && c.from !== c.text && <p className="mt-2 text-xs text-mute">Your words: “{c.from}”</p>}
    </li>
  );
}

/** What the company itself had to say in its papers, and which reports were read. */
export function PapersCard({ job }: { job: TradeJob }) {
  const p = job.papers;
  if (!p || p.state === 'couldnt') return null;
  if (p.state === 'nothing')
    return (
      <Card className={box}>
        <Title>Company announcements</Title>
        <p className="mt-2 text-sm">{p.why}</p>
      </Card>
    );
  const { flags, reports, nextReport } = p.value;
  return (
    <Card className={box}>
      <Title note="From the papers it has to file with the SEC, the US stock market regulator.">Company announcements</Title>
      {flags.length ? (
        <ul className="mt-2 divide-y divide-line">
          {flags.map((f) => (
            <li key={f.url + f.text} className="flex gap-2.5 pb-1 pt-3">
              {f.serious ? <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" /> : <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-mute mx-[5px]" />}
              <div className="min-w-0 text-sm">
                <p>
                  {f.serious && <b className="font-semibold">Important: </b>}
                  {f.text}
                </p>
                <Out url={f.url}>SEC filing, {niceDate(f.date)}</Out>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm">Looked, and found nothing a buyer would need warning about.</p>
      )}
      {reports.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <h3 className="text-sm font-medium">Reports that were read</h3>
          <ul className="flex flex-wrap gap-x-5">
            {reports.map((r) => (
              <li key={r.url}>
                <Out url={r.url}>
                  {formWords(r.form)}, {niceDate(r.date)}
                </Out>
              </li>
            ))}
          </ul>
        </div>
      )}
      {nextReport && <p className="mt-1 text-sm text-mute">Its next results are due around {niceDate(nextReport)} (estimate, from last year’s date).</p>}
    </Card>
  );
}

/** Lookups that failed. Never says "nothing found". */
export function GapsCard({ job }: { job: TradeJob }) {
  const gaps = gapsIn(job);
  if (!gaps.length) return null;
  return (
    <Card className={box}>
      <Title note="These didn’t work, so nobody knows what they would have said.">What couldn’t be looked up</Title>
      <ul className="mt-2 divide-y divide-line text-sm">
        {gaps.map((g) => (
          <li key={g.what} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{g.what}</span>
              <Badge tone="warn">Couldn’t look</Badge>
            </div>
            <p className="mt-1 text-mute">{g.why}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Fewer({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-accent">
        {title} <ChevronDown aria-hidden className="size-4 transition group-open:rotate-180" />
      </summary>
      <div className="border-l-2 border-line pl-3">{children}</div>
    </details>
  );
}
