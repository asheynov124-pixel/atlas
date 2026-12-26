import type { RunHandle } from '../hub.js';
import type { AgentEvent, AgentOptions } from '../agent/loop.js';
import type { FactoryEvent, Side } from './types.js';

/** Enough of a file to read along, without keeping every version of every file twice. */
const KEEP = { code: 6000, output: 600, other: 300 } as const;
const TAIL = 1200;
const EVERY_MS = 200;

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}\n… (${(s.length - max).toLocaleString('en-US')} more letters)` : s);

/** The value of a text field in JSON that may stop half-way, or null when it hasn't begun. */
export function fieldSoFar(json: string, name: string): string | null {
  const start = json.match(new RegExp(`"${name}"\\s*:\\s*"`));
  if (!start) return null;
  const raw = json.slice(start.index! + start[0].length).match(/^(?:[^"\\]+|\\(?:u[\da-fA-F]{4}|[^u]))*/)![0];
  try {
    return JSON.parse(`"${raw.replace(/[\u0000-\u001f]/g, (c) => JSON.stringify(c).slice(1, -1))}"`);
  } catch {
    return null;
  }
}

/** Shows one version's builder at work, on its own channel, to whoever has the page open. */
export function showWork(run: Pick<RunHandle, 'emit' | 'live' | 'text' | 'reasoning'>, side: Side): { event: (ev: AgentEvent) => void; draft: NonNullable<AgentOptions['onDraft']> } {
  let writing = { id: '', name: '', json: '', at: 0 };
  return {
    event(ev) {
      if (ev.type === 'text') run.text(ev.delta, side);
      else if (ev.type === 'reasoning') run.reasoning(ev.delta, side);
      else if (ev.type === 'tool_call') {
        const input = Object.fromEntries(Object.entries(ev.input ?? {}).map(([k, v]) => [k, typeof v === 'string' ? cut(v, k === 'content' || k.endsWith('_string') ? KEEP.code : KEEP.other) : typeof v === 'number' || typeof v === 'boolean' ? v : undefined]));
        run.emit({ type: 'tool_call', channel: side, id: ev.id, name: ev.name, input });
      }
      // What a file says is already in the list as it was written, and reading one back isn't news.
      else if (ev.type === 'tool_result') run.emit({ type: 'tool_result', channel: side, id: ev.id, name: ev.name, isError: ev.isError, ms: ev.ms, output: ev.isError || ev.name === 'check_preview' ? cut(ev.output, KEEP.output) : '' });
      else if (ev.type === 'notice') run.emit({ type: 'notice', channel: side, message: cut(ev.message, KEEP.other) });
    },
    draft({ id, name, delta }) {
      if (writing.id !== id) writing = { id, name, json: '', at: 0 };
      writing.json += delta;
      if (Date.now() - writing.at < EVERY_MS) return;
      writing.at = Date.now();
      const path = fieldSoFar(writing.json, 'path');
      const code = fieldSoFar(writing.json, 'content') ?? fieldSoFar(writing.json, 'new_string');
      if (!path || !code) return;
      run.live({ type: 'writing', channel: side, id, name, path: path.slice(0, KEEP.other), tail: code.slice(-TAIL), lines: code.split('\n').length } satisfies FactoryEvent);
    },
  };
}
