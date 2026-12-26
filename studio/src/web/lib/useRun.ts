import { useEffect, useRef, useState } from 'react';
import { spendChanged } from './store';

/**
 * Subscribe to a server Run over SSE and fold its events into a timeline.
 * Reconnects automatically and resumes from the last sequence number it saw, so a
 * flaky phone connection or a laptop lid close loses nothing.
 */
export interface RunEvent {
  type: string;
  seq?: number;
  live?: boolean;
  channel?: string;
  [k: string]: any;
}

/** A folded view of the event stream that UIs render. */
export interface TimelineItem {
  kind: 'text' | 'reasoning' | 'tool' | 'notice' | 'event' | 'subagent' | 'writing';
  channel?: string;
  text?: string;
  tool?: { id: string; name: string; input: any; output?: string; isError?: boolean; display?: any; ms?: number; done: boolean };
  event?: RunEvent;
}

export interface RunState {
  items: TimelineItem[];
  events: RunEvent[];
  status: 'idle' | 'running' | 'done' | 'error' | 'cancelled';
  error?: string;
  cost: number;
}

export function foldEvent(items: TimelineItem[], ev: RunEvent): TimelineItem[] {
  // Several AIs can stream at once, so what this carries on from is the newest of its own channel.
  const at = items.findLastIndex((i) => i.channel === ev.channel);
  const last = items[at];
  switch (ev.type) {
    case 'text':
    case 'reasoning': {
      const kind = ev.type as 'text' | 'reasoning';
      if (last?.kind === kind) {
        const copy = items.slice();
        copy[at] = { ...last, text: (last.text ?? '') + ev.delta };
        return copy;
      }
      return [...items, { kind, channel: ev.channel, text: ev.delta }];
    }
    case 'tool_call':
      return [...items, { kind: 'tool', channel: ev.channel, tool: { id: ev.id, name: ev.name, input: ev.input, done: false } }];
    case 'tool_result': {
      const idx = items.findLastIndex((i) => i.kind === 'tool' && i.tool?.id === ev.id);
      if (idx < 0) return [...items, { kind: 'tool', channel: ev.channel, tool: { id: ev.id, name: ev.name, input: {}, output: ev.output, isError: ev.isError, display: ev.display, ms: ev.ms, done: true } }];
      const copy = items.slice();
      const t = copy[idx].tool!;
      copy[idx] = { ...copy[idx], tool: { ...t, output: ev.output, isError: ev.isError, display: ev.display, ms: ev.ms, done: true } };
      return copy;
    }
    case 'notice':
      return [...items, { kind: 'notice', channel: ev.channel, text: ev.message }];
    case 'subagent':
      return [...items, { kind: 'subagent', channel: ev.channel, event: ev }];
    case 'writing': {
      // Only ever the newest piece of what is being typed; the tool call says it in full.
      const rest = items.filter((i) => i.kind !== 'writing' || i.channel !== ev.channel);
      return [...rest, { kind: 'writing', channel: ev.channel, event: ev }];
    }
    case 'step':
    case 'usage':
    case 'mark':
    case 'ping':
    case 'end':
    case 'eof':
      return items;
    default:
      return [...items, { kind: 'event', channel: ev.channel, event: ev }];
  }
}

/** Takes back the last `n` letters of a stream. They were shown before they were saved, so a reconnect sends them again. */
export function unsay(items: TimelineItem[], kind: 'text' | 'reasoning', channel: string | undefined, n: number): TimelineItem[] {
  const at = items.findLastIndex((i) => i.kind === kind && i.channel === channel);
  if (at < 0 || !n) return items;
  const text = (items[at].text ?? '').slice(0, -n);
  return text ? items.with(at, { ...items[at], text }) : items.toSpliced(at, 1);
}

export function useRun(runId: string | null | undefined, onEvent?: (ev: RunEvent) => void): RunState {
  const [state, setState] = useState<RunState>({ items: [], events: [], status: 'idle', cost: 0 });
  const cb = useRef(onEvent);
  cb.current = onEvent;

  useEffect(() => {
    if (!runId) {
      setState({ items: [], events: [], status: 'idle', cost: 0 });
      return;
    }
    let es: EventSource | null = null;
    let lastSeq = -1;
    let stopped = false;
    let retry = 0;
    // Words arrive many times a second, from two AIs at once in a race. Draw them a few times a second instead.
    let words: RunEvent[] = [];
    const unsaved = new Map<string, { kind: 'text' | 'reasoning'; channel?: string; n: number }>();
    let timer: number | undefined;
    const draw = () => {
      window.clearTimeout(timer);
      timer = undefined;
      const now = words;
      words = [];
      if (now.length) setState((s) => ({ ...s, items: now.reduce(foldEvent, s.items) }));
    };
    setState({ items: [], events: [], status: 'running', cost: 0 });

    const open = () => {
      es = new EventSource(`/api/runs/${runId}/events?from=${lastSeq + 1}`);
      es.onmessage = (m) => {
        retry = 0;
        const ev = JSON.parse(m.data) as RunEvent;
        if (ev.seq != null) {
          if (ev.seq <= lastSeq) return;
          lastSeq = ev.seq;
        }
        if (ev.type === 'mark') {
          unsaved.delete(`${ev.of} ${ev.channel}`);
          return;
        }
        cb.current?.(ev);
        if (ev.type === 'text' || ev.type === 'reasoning' || ev.type === 'writing') {
          if (ev.type !== 'writing' && ev.seq == null) {
            const key = `${ev.type} ${ev.channel}`;
            unsaved.set(key, { kind: ev.type, channel: ev.channel, n: (unsaved.get(key)?.n ?? 0) + ev.delta.length });
          }
          words.push(ev);
          timer ??= window.setTimeout(draw, 100);
          return;
        }
        draw();
        if (ev.type === 'end') spendChanged();
        setState((s) => {
          const next: RunState = { ...s, items: foldEvent(s.items, ev), events: [...s.events, ev] };
          if (ev.type === 'usage') next.cost = s.cost + (ev.usage?.costUsd ?? 0);
          if (ev.type === 'end') {
            next.status = ev.status;
            next.error = ev.error;
            if (typeof ev.cost === 'number' && ev.cost > 0) next.cost = ev.cost;
          }
          return next;
        });
      };
      es.addEventListener('eof', () => {
        stopped = true;
        es?.close();
        draw();
        setState((s) => (s.status === 'running' ? { ...s, status: 'done' } : s));
      });
      es.onerror = () => {
        es?.close();
        if (stopped) return;
        draw();
        const again = [...unsaved.values()];
        unsaved.clear();
        if (again.length) setState((s) => ({ ...s, items: again.reduce((items, u) => unsay(items, u.kind, u.channel, u.n), s.items) }));
        retry++;
        setTimeout(open, Math.min(10_000, 500 * 2 ** retry));
      };
    };
    open();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      es?.close();
    };
  }, [runId]);

  return state;
}
