import type { AgendaItem, FoundDate } from '../../../server/mail/types';

export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** 2027-01-15 as "Friday, January 15". The year is said only when it isn't this one. */
export function sayDay(date: string, today = new Date()): string {
  const d = new Date(`${date}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
}

export function sayTime(time: string | null, end?: string | null): string {
  if (!time) return 'All day';
  const one = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return end ? `${one(time)} to ${one(end)}` : one(time);
}

export function byDay(items: AgendaItem[]): [string, AgendaItem[]][] {
  const days = new Map<string, AgendaItem[]>();
  for (const i of items) days.set(i.date, [...(days.get(i.date) ?? []), i]);
  return [...days];
}

/** The gaps an AI left for you, like [which day suits you]. */
export const gaps = (text: string) => [...text.matchAll(/\[[^\][\n]{2,120}\]/g)].map((m) => m[0]);

export const replySubject = (s: string) => (/^re:/i.test(s) ? s : `Re: ${s === '(No subject)' ? '' : s}`).trim();

export const newKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};

export const notesFor = (d: FoundDate) => [`From the email “${d.from}”: “${d.quote}”`, ...d.notes].join(' ');

export const refusedNote = (who: string[]) => `Your email was sent, but not to ${who.join(' or ')}. The mail server turned ${who.length === 1 ? 'that address' : 'those addresses'} down, so ${who.length === 1 ? 'that person' : 'those people'} did not get it.`;

export function whenSent(at: number, now = new Date()): string {
  const d = new Date(at);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
}
