import type { Side } from '../../../server/factory/types';
import type { TimelineItem } from '../../lib/useRun';

/** One line of what an AI did, ready to show. */
export type Moment = { key: string } & (
  | { kind: 'thought'; text: string }
  | { kind: 'said'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'writing'; text: string; code: string; lines: number }
  | { kind: 'did'; icon: 'write' | 'edit' | 'delete' | 'look' | 'check' | 'broken'; text: string; code?: string; busy?: boolean; bad?: boolean }
);

const base = (p: unknown) => String(p ?? 'a file');

function did(tool: NonNullable<TimelineItem['tool']>): Extract<Moment, { kind: 'did' }> {
  const { name, input = {}, done, isError, output } = tool;
  const say = (now: string, then: string) => (done ? then : now);
  const of = (icon: Extract<Moment, { kind: 'did' }>['icon'], text: string, code?: string): Extract<Moment, { kind: 'did' }> => ({ key: '', kind: 'did', icon, text: isError ? `${text} (that didn’t work)` : text, code: isError ? output || code : code, busy: !done, bad: isError });
  if (name === 'write_file') return of('write', `${say('Writing', 'Wrote')} ${base(input.path)}`, input.content);
  if (name === 'edit_file') return of('edit', `${say('Changing', 'Changed')} ${base(input.path)}`, input.new_string);
  if (name === 'delete_file') return of('delete', `${say('Deleting', 'Deleted')} ${base(input.path)}`);
  if (name === 'read_file') return of('look', `${say('Reading', 'Read')} ${base(input.path)}`);
  if (name === 'search_files') return of('look', `${say('Searching', 'Searched')} the code for “${String(input.pattern ?? '')}”`);
  if (name === 'list_files') return of('look', say('Looking through the files', 'Looked through the files'));
  if (name === 'check_preview') {
    if (!done) return of('look', 'Checking that it opens');
    return isError ? { key: '', kind: 'did', icon: 'broken', bad: true, text: 'Checked: it doesn’t open yet', code: output } : of('check', 'Checked: it opens without errors');
  }
  return of('look', name.replace(/_/g, ' '));
}

/** What one AI did, oldest first. The keys stay the same while a line grows, so an opened one stays open. */
export function stepsOf(items: TimelineItem[], side: Side): Moment[] {
  const mine = items.filter((i) => i.channel === side);
  let n = 0;
  return mine.flatMap((i, at): Moment[] => {
    // A draft that something else followed was cut off, or is told in full by what followed.
    if (i.kind === 'writing') return at === mine.length - 1 ? [{ key: 'writing', kind: 'writing', text: `Writing ${base(i.event!.path)}`, code: String(i.event!.tail), lines: Number(i.event!.lines) }] : [];
    const key = `${n++}`;
    if (i.kind === 'tool') return [{ ...did(i.tool!), key }];
    const text = (i.text ?? '').trim();
    if (!text) return [];
    if (i.kind === 'reasoning') return [{ key, kind: 'thought', text: text.replace(/\*\*/g, '') }];
    if (i.kind === 'text') return [{ key, kind: 'said', text: text.replace(/\*\*/g, '') }];
    return i.kind === 'notice' ? [{ key, kind: 'note', text }] : [];
  });
}

/** The newest moment in a few words. */
export function doingNow(moments: Moment[]): string {
  const m = moments.at(-1);
  if (!m) return 'Getting started';
  if (m.kind === 'thought') return 'Thinking';
  if (m.kind === 'said') return 'Explaining what it did';
  // Between two steps there is nothing new to show, because it is working out the next one.
  if (m.kind === 'did' && !m.busy) return 'Working out what’s next';
  return m.text;
}
