import { hash } from '../util.js';
import { clockIn, isDay, isTime, momentOf } from './calendar.js';
import type { DatesResponse, FoundDate } from './types.js';

/**
 * Checks what an AI says it found in an email against the email itself. A day counts as stated only
 * when the words around the quote give that very day, and anything short of that carries a note
 * telling the reader what to check.
 */

export const flat = (s: string) => s.normalize('NFKC').replace(/[‘’‛′]/g, "'").replace(/[“”″]/g, '"').replace(/[‐-―]/g, '-').replace(/[>|*_]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where the quote sits in the email, as whole words. "January 1" is not a quote from "January 15". */
export function placeOf(quote: string, text: string): [number, number] | null {
  const word = /[a-z0-9]/;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    const end = at + quote.length;
    const cutBefore = at > 0 && word.test(text[at]) && word.test(text[at - 1]);
    const cutAfter = end < text.length && word.test(text[end - 1]) && word.test(text[end]);
    // "1/5" out of "11/1/5" or "1/5/2027" loses part of the date even though it breaks at a slash.
    const inNumber = /\d[/.-]$/.test(text.slice(Math.max(0, at - 2), at)) && /\d/.test(text[at]);
    if (!cutBefore && !cutAfter && !inNumber) return [at, end];
  }
  return null;
}

/** Everything that matches and touches the quote, read together with the words on either side of it. */
function* around(re: RegExp, text: string, [from, to]: [number, number]) {
  const start = Math.max(0, from - 60);
  for (const m of text.slice(start, to + 60).matchAll(re)) {
    const at = start + m.index;
    if (at < to && at + m[0].length > from) yield { m, at, end: at + m[0].length };
  }
}

const ORD = '(?:st|nd|rd|th)?';
const YEAR = '(?:\\s?,?\\s?(?:in |of )?\\(?((?:19|20)\\d\\d)(?!\\d))?';
const MORE = '(?:\\s?(?:-|,|&|to|and|through)\\s?\\d{1,2}(?:st|nd|rd|th)?(?![\\d:]))*';

/** Whether the words give this day outright, and what to say if they don't. `sent` is the day the email was sent. */
export function dayIn(text: string, spot: [number, number], date: string, sent: string): { stated: boolean; note: string | null } {
  const [y, m, d] = date.split('-').map(Number);
  const full = MONTHS[m - 1];
  const month = `(?:${full}|${full.slice(0, 3)}|${m === 9 ? 'sept' : full})\\.?`;
  const day = `0?${d}${ORD}(?!\\d)`;
  const patterns = [
    `\\b${month} ${day}${MORE}${YEAR}`,
    `(?<![\\d/.:-])${day}(?:\\s?(?:-|to|and) \\d{1,2}${ORD})?(?: day)?(?: of)? ${month}(?![a-z])${YEAR}`,
    `(?<![\\d/.-])0?${m}([/.-])0?${d}\\1(\\d{4}|\\d\\d)(?!\\d)`,
    // Without a year only a slash will do: "1-5 pm" and "1.5 hours" are not January 5.
    `(?<![\\d/.-])0?${m}/0?${d}(?![\\d/]|[.-]\\d)`,
    `(?<!\\d)${date}(?!\\d)`,
  ];
  for (const [n, p] of patterns.entries()) {
    for (const { m: hit, at } of around(new RegExp(p, 'g'), text, spot)) {
      const said = n === 2 ? hit[2] : hit[1];
      const year = n === 4 ? y : n === 3 || !said ? null : Number(said.length === 2 ? `20${said}` : said);
      if (year !== null && year !== y) continue;
      if (year === null) {
        // With no year given, it means the next time that day comes round.
        const next = date.slice(4) >= sent.slice(4) ? Number(sent.slice(0, 4)) : Number(sent.slice(0, 4)) + 1;
        if (next !== y) continue;
      }
      const named = /\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:[a-z]*day)?\.?,?\s?(?:the )?\(?$/.exec(text.slice(Math.max(0, at - 16), at))?.[1];
      const real = DAYS[new Date(`${date}T00:00Z`).getUTCDay()];
      if (named && !real.startsWith(named.slice(0, 3))) return { stated: true, note: `The email calls this a ${cap(DAYS.find((x) => x.startsWith(named.slice(0, 3)))!)}, but it is a ${cap(real)}. Ask which is right.` };
      return { stated: true, note: null };
    }
  }
  return { stated: false, note: 'The email doesn’t give this day outright, so the AI worked it out. Check it.' };
}

/** Whether the words give this time. `sure` is false when they don't say morning or afternoon. */
export function timeIn(text: string, spot: [number, number], time: string): { end: number; sure: boolean } | null {
  const [h, min] = time.split(':').map(Number);
  const half = h < 12 ? 'a' : 'p';
  if (!min && h % 12 === 0) for (const w of around(h ? /\bnoon\b/g : /\bmidnight\b/g, text, spot)) return { end: w.end, sure: true };
  // The hour, and the "am" or "pm" that follows it, or that follows the end of a range such as "2 to 4 pm".
  const re = /(?<![\d:./-])(\d{1,2})(?::(\d\d))?(?!\d|:\d)(?:\s?([ap])\.?m\b\.?)?(?:(\s?(?:-|to|until)\s?)(\d{1,2})(?::(\d\d))?\s?([ap])\.?m\b\.?)?/g;
  let unsure: { end: number; sure: boolean } | null = null;
  for (const { m, end } of around(re, text, spot)) {
    const both: [string, string | undefined, string | undefined, boolean][] = [[m[1], m[2], m[3] ?? m[7], !!m[3]]];
    if (m[5]) both.push([m[5], m[6], m[7], true]);
    for (const [hh, mm, ap, own] of both) {
      if (!mm && !ap) continue;
      if (Number(mm ?? 0) !== min || Number(hh) > 23) continue;
      if (ap) {
        if (Number(hh) % 12 !== h % 12 || Number(hh) > 12) continue;
        if (ap === half) return { end, sure: true };
        // In "11 to 2 pm" the first one is in the morning, though nothing says so.
        if (!own) unsure ??= { end, sure: false };
      } else if (Number(hh) === h) {
        if (h > 12 || h === 0) return { end, sure: true };
        unsure ??= { end, sure: false };
      } else if (Number(hh) < 12 && Number(hh) === h % 12) unsure ??= { end, sure: false };
    }
  }
  return unsure;
}

const ZONES: [RegExp, string, string][] = [
  [/^e[sd]?t$|^eastern$/, 'America/New_York', 'Eastern'],
  [/^c[sd]?t$|^central$/, 'America/Chicago', 'Central'],
  [/^m[sd]?t$|^mountain$/, 'America/Denver', 'Mountain'],
  [/^p[sd]?t$|^pacific$/, 'America/Los_Angeles', 'Pacific'],
  [/^gmt$|^utc$/, 'UTC', 'GMT'],
  [/^bst$/, 'Europe/London', 'London'],
  [/^cet$|^cest$/, 'Europe/Paris', 'Central European'],
];
/** A time zone named straight after the time. */
function zoneAfter(text: string, end: number) {
  const w = /^\s?\(?(e[sd]?t|c[sd]?t|m[sd]?t|p[sd]?t|gmt|utc|bst|cet|cest|eastern|central|mountain|pacific)\b(?! al\b)/.exec(text.slice(end, end + 14))?.[1];
  return w ? ZONES.find(([re]) => re.test(w)) : undefined;
}

export interface Source {
  id: string;
  subject: string;
  text: string;
  /** When it was sent. */
  at: number;
}

/** Keeps only what the emails really say. An AI's word for it isn't enough for a deadline. */
export function checkDates(raw: any, emails: Source[], tz: string, now = Date.now()): DatesResponse {
  const rows: any[] = Array.isArray(raw?.dates) ? raw.dates.slice(0, 60) : [];
  const line = (s: unknown, most: number) => (typeof s === 'string' ? s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');
  const today = clockIn(now, tz).date;
  const texts = emails.map((e) => flat(`${e.subject}\n${e.text}`));
  const dates = new Map<string, FoundDate>();
  let dropped = 0;
  for (const r of rows) {
    const n = Number(r?.email) - 1;
    const email = emails[n];
    const quote = line(r?.quote, 400);
    const title = line(r?.title, 160);
    const said = flat(quote);
    // "May 1" is short but says a day. A scrap with no number in it says nothing.
    const spot = email && (said.length >= 6 || (said.length >= 3 && /\d/.test(said))) ? placeOf(said, texts[n]) : null;
    if (!spot || !title || !isDay(r?.date)) {
      dropped++;
      continue;
    }
    if (r.date < today) continue;
    const { stated, note } = dayIn(texts[n], spot, r.date, clockIn(email.at, tz).date);
    const notes = note ? [note] : [];
    let date: string = r.date;
    const start = isTime(r.time) ? timeIn(texts[n], spot, r.time) : null;
    let time: string | null = start ? r.time : null;
    const stop = time && isTime(r.end) && r.end > time ? timeIn(texts[n], spot, r.end) : null;
    let end: string | null = stop ? r.end : null;
    if (start && !start.sure) notes.push('The email doesn’t say morning or afternoon. Check the time.');
    const zone = time && (zoneAfter(texts[n], stop?.end ?? start!.end) ?? zoneAfter(texts[n], start!.end));
    if (zone) {
      const here = clockIn(momentOf(date, time!, zone[1]), tz);
      if (here.time !== time || here.date !== date) {
        notes.push(`The email gives ${zone[2]} time. This is what that is where you are.`);
        const over = end && clockIn(momentOf(date, end, zone[1]), tz);
        end = over && over.date === here.date ? over.time : null;
        ({ date, time } = here);
      }
    }
    const key = hash(`${email.id}|${date}|${time}|${title.toLowerCase()}`).slice(0, 16);
    dates.set(key, { key, emailId: email.id, from: email.subject, title, date, time, end, place: line(r.place, 160) || null, quote, stated, notes });
  }
  return { dates: [...dates.values()].sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`)), dropped };
}
