import { useCallback, useEffect, useRef, useState } from 'react';
import { PROBE_LIMITS, PROBE_MESSAGE, probeUrl, type FactoryJob, type JobResponse, type ProbeReport, type Side } from '../../../server/factory/types';
import { api } from '../../lib/api';

/** The test itself takes up to 40 seconds, plus time to open. After this the page says it didn't finish. */
const GIVE_UP_MS = 60_000;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, PROBE_LIMITS.textChars) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100_000, Math.round(v * 10) / 10)) : 0);
const list = <T>(v: unknown, f: (x: unknown) => T): T[] => (v as unknown[]).slice(0, PROBE_LIMITS.items).map(f);

/** The app under test writes this report, so keep only the expected fields and cut everything to size. */
export function cleanReport(raw: unknown): ProbeReport | null {
  const r = obj(raw);
  const lists = ['errors', 'tooWide', 'smallTargets', 'smallText', 'pressErrors'];
  if (typeof r.blank !== 'boolean' || typeof r.pressed !== 'number' || !lists.every((k) => Array.isArray(r[k]))) return null;
  return {
    blank: r.blank,
    errors: list(r.errors, text),
    tooWide: list(r.tooWide, (x) => ({ what: text(obj(x).what), width: num(obj(x).width) })),
    smallTargets: list(r.smallTargets, (x) => ({ what: text(obj(x).what), width: num(obj(x).width), height: num(obj(x).height) })),
    smallText: list(r.smallText, (x) => ({ what: text(obj(x).what), px: num(obj(x).px) })),
    pressed: num(r.pressed),
    pressErrors: list(r.pressErrors, (x) => ({ what: text(obj(x).what), error: text(obj(x).error) })),
    ...(Array.isArray(r.presses) && { presses: list(r.presses, text) }),
  };
}

/** What the phone test found, one plain sentence each. */
export function problemsIn(r: ProbeReport): string[] {
  const out: string[] = [];
  const named = (xs: { what: string }[]) => {
    const names = [...new Set(xs.map((x) => x.what).filter(Boolean))];
    return names.length ? `: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}` : '';
  };
  const count = (n: number, one: string, many: string) => `${n >= PROBE_LIMITS.items ? `${n} or more` : n} ${n === 1 ? one : many}`;
  if (r.blank) out.push('The screen was blank.');
  if (r.errors.length) out.push(`${count(r.errors.length, 'error', 'errors')} while opening.`);
  if (r.tooWide.length) out.push(`${count(r.tooWide.length, 'thing is', 'things are')} wider than the screen${named(r.tooWide)}.`);
  if (r.smallTargets.length) out.push(`${count(r.smallTargets.length, 'button is', 'buttons are')} too small to tap easily${named(r.smallTargets)}.`);
  if (r.smallText.length) out.push(`${count(r.smallText.length, 'piece of text is', 'pieces of text are')} too small to read${named(r.smallText)}.`);
  if (r.pressErrors.length) out.push(`${count(r.pressErrors.length, 'button causes', 'buttons cause')} an error when pressed${named(r.pressErrors)}.`);
  return out;
}

export type ProbeState = 'done' | 'testing' | 'unfinished' | 'not_run';

/**
 * Runs the phone test for one version inside its small preview, which is laid out at 390 x 844 however
 * small it is drawn. Each build is tested and reported once.
 */
export function useProbe(job: FactoryJob, side: Side, mounted: boolean, onJob: (j: FactoryJob) => void) {
  const v = job.sides[side];
  const frame = useRef<HTMLIFrameElement>(null);
  /** The last build this page finished with, so no build is ever reported twice. */
  const [ended, setEnded] = useState<{ build: number; sent: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { build, projectId } = v;
  const done = v.probe?.build === build;
  // While an AI is changing the files there is nothing settled to test.
  const settled = v.opens === true && !!projectId && (v.status === 'testing' || v.status === 'finished');
  const testing = mounted && settled && !done && ended?.build !== build;
  const cb = useRef(onJob);
  cb.current = onJob;

  useEffect(() => {
    if (!testing) return;
    let sent = false;
    let gone = false;
    const timer = window.setTimeout(() => !sent && setEnded({ build, sent: false }), GIVE_UP_MS);
    const h = (e: MessageEvent) => {
      if (sent || !frame.current || e.source !== frame.current.contentWindow || e.data?.type !== PROBE_MESSAGE || Number(e.data.build) !== build) return;
      const report = cleanReport(e.data.report);
      if (!report) return;
      sent = true;
      api
        .post<JobResponse>(`/factory/${job.id}/probe`, { side, build, report })
        .then((r) => {
          if (!gone) setEnded({ build, sent: true });
          cb.current(r.job);
        })
        .catch(() => {
          if (!gone) setEnded({ build, sent: false });
          // Refused because the app has changed since: with the new build in hand, the test runs again by itself.
          api.get<JobResponse>(`/factory/${job.id}`).then((r) => cb.current(r.job), () => {});
        });
    };
    window.addEventListener('message', h);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', h);
    };
  }, [testing, build, job.id, side, attempt]);

  const retry = useCallback(() => {
    setEnded(null);
    setAttempt((n) => n + 1);
  }, []);

  const state: ProbeState = done ? 'done' : testing ? 'testing' : ended?.build === build && !ended.sent ? 'unfinished' : 'not_run';
  return { frame, state, retry, src: projectId ? (testing ? probeUrl(projectId, build) : previewUrl(projectId)) : null, frameKey: `${projectId}:${build}:${testing ? `test${attempt}` : 'live'}` };
}

export const previewUrl = (projectId: string) => `/preview/${projectId}/`;
