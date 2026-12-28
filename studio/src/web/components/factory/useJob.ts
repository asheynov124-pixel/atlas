import { useCallback, useEffect, useRef, useState } from 'react';
import type { FactoryEvent, FactoryJob, JobResponse, Side } from '../../../server/factory/types';
import { api, ApiError } from '../../lib/api';
import { useRun, type RunEvent } from '../../lib/useRun';
import { toast } from '../ui';

/** One race, kept up to date for as long as its page is open. */
export function useJob(id: string | undefined) {
  const [job, setJob] = useState<FactoryJob | null>(null);
  const [problem, setProblem] = useState<{ text: string; gone: boolean } | null>(null);
  // Replies can arrive out of order; never go back to an older copy.
  const take = useCallback((j: FactoryJob) => setJob((cur) => (cur && cur.id === j.id && cur.updatedAt > j.updatedAt ? cur : j)), []);
  const load = useCallback(
    () =>
      api
        .get<JobResponse>(`/factory/${id}`)
        .then((r) => {
          take(r.job);
          setProblem(null);
        })
        .catch((e) => setProblem({ text: (e as Error).message, gone: e instanceof ApiError && e.status === 404 })),
    [id, take],
  );
  useEffect(() => {
    load();
    // Phones drop the connection in the background, so catch up when he comes back.
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load]);
  return { job: job && job.id === id ? job : null, problem, load, take };
}

/** What is happening in it this moment, and the ways to change it. */
export function useLive(job: FactoryJob, load: () => Promise<void>, take: (j: FactoryJob) => void) {
  const [latest, setLatest] = useState<Partial<Record<Side, string>>>({});
  // Each run counts its own money, so what one run said never shows under the next.
  const [spent, setSpent] = useState<{ runId: string | null; usd: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const working = job.status === 'working';

  // Progress arrives as events; each burst of them refreshes the job once.
  const timer = useRef<number | undefined>(undefined);
  const refresh = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(load, 300);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Once it is over, the same run is read back, so how it was built can still be watched.
  const run = useRun(job.runId, (ev: RunEvent) => {
    const e = ev as FactoryEvent | { type: 'end' };
    if (!working) return;
    if (e.type === 'detail') setLatest((l) => ({ ...l, [e.side]: e.message }));
    else if (e.type === 'spend') setSpent({ runId: job.runId, usd: e.spentUsd });
    else if (e.type === 'job' || e.type === 'end') {
      setLatest({});
      refresh();
    }
  });
  // The stream has ended but the job still says it is working: the server is starting up again.
  useEffect(() => {
    if (!working || run.status === 'running' || run.status === 'idle') return;
    const t = window.setTimeout(load, 2000);
    return () => window.clearTimeout(t);
  }, [working, run.status, load]);

  const act = async (name: string, path: string, body?: unknown) => {
    setBusy(name);
    try {
      take((await api.post<JobResponse>(`/factory/${job.id}/${path}`, body)).job);
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      load();
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { latest, run, act, busy, setBusy, spentNow: working && spent?.runId === job.runId ? spent!.usd : 0 };
}
