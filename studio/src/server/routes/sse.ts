import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { subscribe, type RunEvent } from '../hub.js';

/**
 * Stream a run's events over Server-Sent Events. `?from=N` resumes after a reconnect.
 * A heartbeat every 15s keeps proxies (Cloudflare Tunnel) from closing idle connections.
 */
export function sseRun(c: Context, runId: string) {
  const from = Number(c.req.query('from') ?? 0) || 0;
  return streamSSE(c, async (stream) => {
    let closed = false;
    const queue: RunEvent[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const unsub = subscribe(
      runId,
      from,
      (ev) => {
        queue.push(ev);
        wake?.();
      },
      () => {
        ended = true;
        wake?.();
      },
    );
    stream.onAbort(() => {
      closed = true;
      unsub();
      wake?.();
    });
    const hb = setInterval(() => {
      queue.push({ type: 'ping' });
      wake?.();
    }, 15_000);
    try {
      while (!closed) {
        while (queue.length) {
          const ev = queue.shift()!;
          await stream.writeSSE({ data: JSON.stringify(ev), event: ev.type === 'ping' ? 'ping' : 'message', id: ev.seq != null ? String(ev.seq) : undefined });
        }
        if (ended) break;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
      if (!closed) await stream.writeSSE({ data: JSON.stringify({ type: 'eof' }), event: 'eof' });
    } finally {
      clearInterval(hb);
      unsub();
    }
  });
}
