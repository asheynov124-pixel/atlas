import { useEffect, useState } from 'react';
import { api } from './api';

/** Shared, lazily-loaded provider + settings data with a tiny pub/sub cache. */
export interface ProviderInfo {
  id: string;
  label: string;
  family: string;
  kind: string;
  blurb: string;
  keyName?: string;
  keyUrl?: string;
  baseURL?: string;
  configured: boolean;
  /** What real calls have shown about the saved key. */
  health: 'works' | 'refused' | 'no_credit' | 'untested' | 'missing';
  models: { id: string; label?: string; tags?: string[]; context?: number }[];
}

type Cache = { providers?: ProviderInfo[]; engines?: Record<string, { available: boolean; reason?: string }>; settings?: any; /** Role → why another AI is doing that job for now. */ standIns?: Record<string, string> };
const cache: Cache = {};
const subs = new Set<() => void>();
let loading: Promise<void> | null = null;

export async function loadShared(force = false) {
  if (loading && !force) return loading;
  loading = (async () => {
    const [p, s] = await Promise.all([api.get('/providers'), api.get('/settings')]);
    cache.providers = p.providers;
    cache.engines = p.engines;
    cache.standIns = p.standIns;
    cache.settings = s;
    subs.forEach((f) => f());
  })();
  return loading;
}

export function useShared() {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((x) => x + 1);
    subs.add(f);
    if (!cache.providers) loadShared().catch(() => {});
    return () => {
      subs.delete(f);
    };
  }, []);
  return cache;
}

export function setSharedSettings(s: any) {
  cache.settings = s;
  subs.forEach((f) => f());
}

export function modelLabel(ref: string, providers?: ProviderInfo[]) {
  const i = ref.indexOf(':');
  const pid = ref.slice(0, i);
  const mid = ref.slice(i + 1);
  const p = providers?.find((x) => x.id === pid);
  const m = p?.models.find((x) => x.id === mid);
  return m?.label ?? mid;
}

export interface SpendLimit {
  on: boolean;
  usd: number;
  spent: number;
  state: 'off' | 'ok' | 'near' | 'paused';
  resetsAt: number;
  /** The same day in words. */
  resetsOn: string;
}

/** True when nightly backups are on but have stopped working. Checked when the page changes. */
export function useBackupProblem(page: string) {
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    api
      .get('/backups')
      .then((b) => setProblem(b.problem))
      .catch(() => {});
  }, [page]);
  return problem;
}

/** Tell the sidebar and banner that spend or the limit may have changed. */
export function spendChanged() {
  window.dispatchEvent(new Event('atlas:spend'));
}

/** This month's spend and limit. Reloads when the page changes or `spendChanged()` is called. */
export function useSpendLimit(page: string) {
  const [limit, setLimit] = useState<SpendLimit | null>(null);
  useEffect(() => {
    const load = () =>
      api
        .get('/usage')
        .then((u) => setLimit(u.limit))
        .catch(() => {});
    load();
    window.addEventListener('atlas:spend', load);
    return () => window.removeEventListener('atlas:spend', load);
  }, [page]);
  return limit;
}
