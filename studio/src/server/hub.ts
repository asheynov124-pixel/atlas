import { EventEmitter } from 'node:events';
import { letSleep, stayAwake } from './awake.js';
import { all, get, run as dbRun } from './db.js';
import { id as newId } from './util.js';

/**
 * Every long job — a build turn, a research run, an agent run, an eval — is a Run.
 * The job runs detached from any HTTP request; browsers subscribe over SSE and can
 * disconnect, reload, or come back from a phone hours later and replay from event 0.
 *
 * Token deltas are coalesced (every ~200ms) before persisting so the event log stays small.
 */
export type RunKind = 'build' | 'research' | 'agent' | 'eval' | 'doc' | 'experiment' | 'install' | 'factory' | 'forecast' | 'house' | 'trade' | 'test' | 'mail';
export type RunStatus = 'running' | 'done' | 'error' | 'cancelled';

export interface RunEvent {
  seq?: number;
  type: string;
  [k: string]: any;
}

interface LiveRun {
  id: string;
  kind: RunKind;
  events: RunEvent[];
  emitter: EventEmitter;
  controller: AbortController;
  /** Streamed words not saved yet, for each channel. */
  pending: Map<string | undefined, { text: string; reasoning: string }>;
  flushTimer?: NodeJS.Timeout;
  cost: number;
}

const live = new Map<string, LiveRun>();

export interface RunHandle {
  id: string;
  signal: AbortSignal;
  emit(ev: RunEvent): void;
  /** Streamed text; coalesced. `channel` lets one run stream several things (e.g. per sub-agent). */
  text(delta: string, channel?: string): void;
  reasoning(delta: string, channel?: string): void;
  /** Shown to whoever is watching now, and never saved. For things that a later event says in full. */
  live(ev: RunEvent): void;
  addCost(usd: number): void;
  finish(output?: unknown, usage?: unknown): void;
  fail(err: unknown): void;
  get cost(): number;
}

function persist(r: LiveRun, ev: RunEvent) {
  ev.seq = r.events.length;
  r.events.push(ev);
  dbRun('INSERT INTO run_events (run_id, seq, event) VALUES (?, ?, ?)', r.id, ev.seq, JSON.stringify(ev));
  r.emitter.emit('event', ev);
}

function flush(r: LiveRun) {
  if (r.flushTimer) {
    clearTimeout(r.flushTimer);
    r.flushTimer = undefined;
  }
  const pending = [...r.pending];
  r.pending.clear();
  for (const [channel, { text, reasoning }] of pending) {
    if (reasoning) persist(r, { type: 'reasoning', delta: reasoning, channel });
    if (text) persist(r, { type: 'text', delta: text, channel });
  }
}

export function startRun(kind: RunKind, opts: { refId?: string; title?: string; input?: unknown } = {}): RunHandle {
  const runId = newId('run_');
  dbRun(
    'INSERT INTO runs (id, kind, ref_id, status, title, input, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    runId,
    kind,
    opts.refId ?? null,
    'running',
    opts.title ?? null,
    JSON.stringify(opts.input ?? null),
    Date.now(),
  );
  const r: LiveRun = {
    id: runId,
    kind,
    events: [],
    emitter: new EventEmitter(),
    controller: new AbortController(),
    pending: new Map(),
    cost: 0,
  };
  r.emitter.setMaxListeners(100);
  live.set(runId, r);
  stayAwake(runId);

  const queueDelta = (field: 'text' | 'reasoning', delta: string, channel?: string) => {
    const words = r.pending.get(channel) ?? { text: '', reasoning: '' };
    words[field] += delta;
    r.pending.set(channel, words);
    // Live subscribers get every delta immediately; only persistence is coalesced.
    r.emitter.emit('delta', { type: field, delta, channel });
    if (!r.flushTimer) r.flushTimer = setTimeout(() => flush(r), 200);
  };

  const end = (status: RunStatus, output?: unknown, usage?: unknown, error?: string) => {
    letSleep(runId);
    flush(r);
    persist(r, { type: 'end', status, error, cost: r.cost });
    dbRun(
      'UPDATE runs SET status = ?, output = ?, usage = ?, cost = ?, error = ?, ended_at = ? WHERE id = ?',
      status,
      JSON.stringify(output ?? null),
      JSON.stringify(usage ?? null),
      r.cost,
      error ?? null,
      Date.now(),
      runId,
    );
    r.emitter.emit('end');
    // Keep the live record briefly so late subscribers get a fast replay.
    setTimeout(() => live.delete(runId), 60_000).unref();
  };

  let ended = false;
  return {
    id: runId,
    signal: r.controller.signal,
    emit(ev) {
      if (ended) return;
      flush(r);
      persist(r, ev);
    },
    text: (d, ch) => !ended && queueDelta('text', d, ch),
    reasoning: (d, ch) => !ended && queueDelta('reasoning', d, ch),
    live: (ev) => void (!ended && r.emitter.emit('delta', ev)),
    addCost(usd) {
      r.cost += usd;
      // Written down as it is spent, so a restart in the middle can't lose it.
      if (usd) dbRun('UPDATE runs SET cost = ? WHERE id = ?', r.cost, runId);
    },
    get cost() {
      return r.cost;
    },
    finish(output, usage) {
      if (ended) return;
      ended = true;
      end(r.controller.signal.aborted ? 'cancelled' : 'done', output, usage);
    },
    fail(err) {
      if (ended) return;
      ended = true;
      const msg = err instanceof Error ? err.message : String(err);
      end(r.controller.signal.aborted ? 'cancelled' : 'error', undefined, undefined, msg);
    },
  };
}

export function cancelRun(runId: string): boolean {
  const r = live.get(runId);
  if (!r) return false;
  r.controller.abort();
  return true;
}

export function getRun(runId: string) {
  const row = get<any>('SELECT * FROM runs WHERE id = ?', runId);
  if (!row) return undefined;
  for (const k of ['input', 'output', 'usage']) {
    try {
      row[k] = JSON.parse(row[k]);
    } catch {
      /* keep */
    }
  }
  return row;
}

export function isLive(runId: string) {
  const r = live.get(runId);
  return !!r && get<any>('SELECT status FROM runs WHERE id = ?', runId)?.status === 'running';
}

/** True while somebody has this run's page open and is following it. */
export const isWatched = (runId: string) => (live.get(runId)?.emitter.listenerCount('event') ?? 0) > 0;

/**
 * Subscribe from `fromSeq`. Calls `onEvent` for stored events, then live ones.
 * Returns an unsubscribe function. `onEnd` fires once the run is finished.
 */
export function subscribe(
  runId: string,
  fromSeq: number,
  onEvent: (ev: RunEvent) => void,
  onEnd: () => void,
): () => void {
  const r = live.get(runId);
  const stored = all<{ event: string }>(
    'SELECT event FROM run_events WHERE run_id = ? AND seq >= ? ORDER BY seq',
    runId,
    fromSeq,
  );
  let lastSeq = fromSeq - 1;
  for (const s of stored) {
    const ev = JSON.parse(s.event) as RunEvent;
    lastSeq = ev.seq ?? lastSeq;
    onEvent(ev);
  }
  const status = get<{ status: string }>('SELECT status FROM runs WHERE id = ?', runId)?.status;
  if (!r || status !== 'running') {
    onEnd();
    return () => {};
  }
  // Deltas that are buffered but not yet persisted.
  for (const [channel, { text, reasoning }] of r.pending) {
    if (reasoning) onEvent({ type: 'reasoning', delta: reasoning, channel, live: true });
    if (text) onEvent({ type: 'text', delta: text, channel, live: true });
  }

  const onPersisted = (ev: RunEvent) => {
    if ((ev.seq ?? -1) <= lastSeq) return;
    lastSeq = ev.seq!;
    // Coalesced text/reasoning were already delivered live as deltas. Say how far that was, or a phone that reconnects gets them twice.
    if (ev.type === 'text' || ev.type === 'reasoning') return onEvent({ type: 'mark', seq: ev.seq, of: ev.type, channel: ev.channel });
    onEvent(ev);
  };
  const onDelta = (ev: RunEvent) => onEvent({ ...ev, live: true });
  const onFinish = () => {
    cleanup();
    onEnd();
  };
  const cleanup = () => {
    r.emitter.off('event', onPersisted);
    r.emitter.off('delta', onDelta);
    r.emitter.off('end', onFinish);
  };
  r.emitter.on('event', onPersisted);
  r.emitter.on('delta', onDelta);
  r.emitter.on('end', onFinish);
  return cleanup;
}

/** On boot, anything still marked running was interrupted by a restart. */
export function markInterruptedRuns() {
  dbRun(
    "UPDATE runs SET status = 'error', error = 'Interrupted by a server restart', ended_at = ? WHERE status = 'running'",
    Date.now(),
  );
}

export function listRuns(kind?: string, refId?: string, limit = 50) {
  if (kind && refId)
    return all('SELECT id, kind, ref_id, status, title, cost, error, started_at, ended_at FROM runs WHERE kind = ? AND ref_id = ? ORDER BY started_at DESC LIMIT ?', kind, refId, limit);
  if (kind)
    return all('SELECT id, kind, ref_id, status, title, cost, error, started_at, ended_at FROM runs WHERE kind = ? ORDER BY started_at DESC LIMIT ?', kind, limit);
  return all('SELECT id, kind, ref_id, status, title, cost, error, started_at, ended_at FROM runs ORDER BY started_at DESC LIMIT ?', limit);
}
