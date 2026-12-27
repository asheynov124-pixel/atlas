import { useCallback, useEffect, useState } from 'react';
import { Hand, Square, Wand2 } from 'lucide-react';
import type { AppTest, TestsResponse, TestStep } from '../../../server/tester/types';
import { api, timeAgo } from '../../lib/api';
import { Badge, Button, EmptyState, Modal, Spinner, cx, toast } from '../ui';
import { badge, firstChoice, fixRequest } from './words';

/** A robot uses the app in a real browser on the server. Watch it work, then hand over what it found. */
export function TestPane({ pid, busy, onFix }: { pid: string; busy: boolean; onFix: (request: string) => void }) {
  const [data, setData] = useState<TestsResponse | null>(null);
  const [failed, setFailed] = useState('');
  const [starting, setStarting] = useState(false);
  const load = useCallback(() => api.get<TestsResponse>(`/tests/app/${pid}`).then((d) => (setData(d), setFailed('')), (e) => setFailed((e as Error).message)), [pid]);
  // Looks again when the builder finishes, because a test of the old version is then out of date.
  useEffect(() => void load(), [load, busy]);
  const t = data?.tests[0];
  const working = t?.status === 'working';
  useEffect(() => {
    if (!working) return;
    const i = window.setInterval(load, 1200);
    return () => window.clearInterval(i);
  }, [working, load]);

  const start = async () => {
    setStarting(true);
    try {
      setData(await api.post<TestsResponse>(`/tests/app/${pid}`));
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setStarting(false);
    }
  };

  if (!data) return failed ? <EmptyState title="The tests couldn’t be loaded" action={<Button onClick={load}>Try again</Button>}>{failed}</EmptyState> : <div className="grid h-full place-items-center"><Spinner /></div>;
  const go = (label: string) => (
    <Button variant="primary" size="lg" icon={<Hand className="size-4" />} loading={starting} disabled={!!data.unavailable || busy} onClick={start}>
      {label}
    </Button>
  );
  const why = data.unavailable ?? (busy ? 'An AI is changing this app. You can test it once that is done.' : null);
  if (!t)
    return (
      <div className="h-full overflow-y-auto p-4">
        <EmptyState icon={<Hand className="size-8" />} title="Try every button" action={go('Test this app')}>
          A robot opens your app at phone size, fills in the boxes, presses every button it can find and shows you what broke. It uses pretend data, so nothing of yours changes. It takes a minute or two and costs nothing.
          {why && <span className="mt-2 block text-warn">{why}</span>}
        </EmptyState>
      </div>
    );
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-2xl space-y-5">
        <Result key={t.id} test={t} busy={busy} onFix={onFix} />
        <div className="flex flex-wrap items-center gap-3">
          {working ? (
            <Button size="lg" icon={<Square className="size-4" />} onClick={() => api.post(`/tests/${t.id}/stop`).then(load, (e) => toast((e as Error).message, 'bad'))}>
              Stop
            </Button>
          ) : (
            go('Test again')
          )}
          {!working && why && <span className="text-sm text-warn">{why}</span>}
        </div>
        {!!t.report?.steps.length && <Steps test={t} />}
      </div>
    </div>
  );
}

function Result({ test: t, busy, onFix }: { test: AppTest; busy: boolean; onFix: (request: string) => void }) {
  const r = t.report;
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const picked = chosen ?? (r ? firstChoice(r) : new Set<string>());
  const { label, tone } = badge(t);
  const done = t.status === 'done';
  const flip = (text: string) => {
    const next = new Set(picked);
    if (!next.delete(text)) next.add(text);
    setChosen(next);
  };
  return (
    <section aria-label="Result">
      <div className="flex flex-wrap items-center gap-2" role="status">
        <Badge tone={tone}>{label}</Badge>
        {t.endedAt && <span className="text-sm text-mute">{timeAgo(t.endedAt)}</span>}
      </div>
      <p className="mt-2 text-[15px]">{t.message}</p>
      {t.outOfDate && <p className="mt-1 text-sm text-warn">The app has changed since this test, so test it again.</p>}
      {!!r?.problems.length && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {r.problems.map((p) => (
            <li key={p.text}>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-[15px] leading-snug">
                {done && <input type="checkbox" checked={picked.has(p.text)} onChange={() => flip(p.text)} className="mt-0.5 size-5 shrink-0 accent-[var(--c-accent)]" />}
                <span className="min-w-0 break-words">
                  {p.text}
                  <span className={cx('block text-sm', p.serious ? 'text-bad' : 'text-mute')}>
                    {p.serious ? 'Broken' : 'Worth a look'}
                    {p.step ? `, step ${p.step}` : ''}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {done && !!r?.problems.length && (
        <div className="mt-3">
          <Button variant="primary" size="lg" icon={<Wand2 className="size-4" />} disabled={busy || !picked.size || t.outOfDate} onClick={() => onFix(fixRequest(r, picked))}>
            {picked.size === 1 ? 'Fix the ticked one' : picked.size === r.problems.length ? 'Fix all of these' : 'Fix the ticked ones'}
          </Button>
          <p className="mt-1.5 text-sm text-mute">Your builder AI does the fixing, which costs money like any other change.</p>
        </div>
      )}
      {done && !!r?.left.length && (
        <details className="mt-3 text-sm text-mute">
          <summary className="flex min-h-11 cursor-pointer items-center">What it didn’t get to</summary>
          <p>{r.left.join(', ')}</p>
        </details>
      )}
    </section>
  );
}

function Steps({ test: t }: { test: AppTest }) {
  const [open, setOpen] = useState<TestStep | null>(null);
  const steps = t.report!.steps;
  const src = (s: TestStep) => `/api/tests/${t.id}/shots/${s.n}`;
  return (
    <section aria-label="What it did">
      <h3 className="text-sm font-medium">What it did</h3>
      <ol className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n}>
            <button type="button" disabled={!s.shot} onClick={() => setOpen(s)} className="block w-full text-left">
              <span className={cx('block aspect-[390/600] overflow-hidden rounded-lg border bg-panel2', s.problem ? 'border-bad/60' : 'border-line')}>
                {s.shot && <img src={src(s)} alt="" loading="lazy" className="w-full" />}
              </span>
              <span className="mt-1 block break-words text-[13px] leading-snug">
                {s.n}. {s.did}
              </span>
              {s.problem && <span className="block break-words text-[13px] leading-snug text-bad">{s.problem}</span>}
            </button>
          </li>
        ))}
      </ol>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `Step ${open.n}` : ''}>
        {open && (
          <div className="space-y-3">
            <p className="text-sm">{open.did}</p>
            {open.problem && <p className="text-sm text-bad">{open.problem}</p>}
            <img src={src(open)} alt={`The screen after step ${open.n}`} className="mx-auto max-h-[70vh] rounded-lg border border-line" />
          </div>
        )}
      </Modal>
    </section>
  );
}
