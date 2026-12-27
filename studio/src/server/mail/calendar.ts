import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import ICAL from 'ical.js';
import { DOMParser } from 'linkedom';
import { HttpError } from '../util.js';
import { account, chooseCalendar, savedAccount } from './account.js';
import { clockIn } from './calendar-read.js';
import type { Agenda, AgendaItem, CalendarChoice, MailStatus, NewEvent } from './types.js';

// ——— days and times ———

export { clockIn };

export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00Z`)) && new Date(`${s}T00:00Z`).toISOString().startsWith(s);
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function readZone(tz: unknown): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: String(tz || 'America/New_York') }).resolvedOptions().timeZone;
  } catch {
    return 'America/New_York';
  }
}

/** The moment a clock there shows this. Worked out twice, for the days the clocks change. */
export function momentOf(date: string, time: string, tz: string): number {
  const want = Date.parse(`${date}T${time}Z`);
  let t = want;
  for (let i = 0; i < 2; i++) {
    const c = clockIn(t, tz);
    t += want - Date.parse(`${c.date}T${c.time}Z`);
  }
  return t;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// ——— one event as a calendar file ———

export function readEvent(b: any): NewEvent {
  const line = (s: unknown, most: number) => (typeof s === 'string' ? s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, most) : '');
  const title = line(b?.title, 200);
  if (!title) throw new HttpError(400, 'Give it a name.');
  if (!isDay(b?.date)) throw new HttpError(400, 'Pick a day.');
  if (b.time && !isTime(b.time)) throw new HttpError(400, 'That time couldn’t be read.');
  const time = b.time || null;
  return { title, date: b.date, time, end: time && isTime(b.end) && b.end > time ? b.end : null, place: line(b.place, 200) || null, notes: line(b.notes, 2000) || null, remind: [0, 1, 7].includes(b.remind) ? b.remind : null, tz: readZone(b.tz) };
}

/** The same event always gets the same number, so adding it twice can't make two. */
export const uidFor = (e: NewEvent) => `${crypto.createHash('sha256').update(JSON.stringify([e.title.toLowerCase(), e.date, e.time])).digest('hex').slice(0, 32)}@atlas-studio`;

export function eventFile(e: NewEvent): string {
  const cal = new ICAL.Component('vcalendar');
  cal.updatePropertyWithValue('version', '2.0');
  cal.updatePropertyWithValue('prodid', '-//Atlas Studio//EN');
  const ev = new ICAL.Component('vevent');
  const utc = (ms: number) => ICAL.Time.fromJSDate(new Date(ms), true);
  ev.updatePropertyWithValue('uid', uidFor(e));
  ev.updatePropertyWithValue('dtstamp', utc(Date.now()));
  ev.updatePropertyWithValue('summary', e.title);
  if (e.time) {
    const start = momentOf(e.date, e.time, e.tz);
    ev.updatePropertyWithValue('dtstart', utc(start));
    ev.updatePropertyWithValue('dtend', utc(e.end ? momentOf(e.date, e.end, e.tz) : start + 36e5));
  } else {
    ev.updatePropertyWithValue('dtstart', ICAL.Time.fromDateString(e.date));
    ev.updatePropertyWithValue('dtend', ICAL.Time.fromDateString(addDays(e.date, 1)));
  }
  if (e.place) ev.updatePropertyWithValue('location', e.place);
  if (e.notes) ev.updatePropertyWithValue('description', e.notes);
  if (e.remind !== null) {
    const a = new ICAL.Component('valarm');
    a.updatePropertyWithValue('action', 'DISPLAY');
    a.updatePropertyWithValue('description', e.title);
    // An all-day event starts at midnight, so its reminder comes at 9 that morning, or at 9 the day or week before.
    const minutes = -e.remind * 1440 + (e.time ? (e.remind ? 0 : -60) : 540);
    a.updatePropertyWithValue('trigger', ICAL.Duration.fromSeconds(minutes * 60));
    ev.addSubcomponent(a);
  }
  cal.addSubcomponent(ev);
  return cal.toString();
}

// ——— Apple's calendar ———

const named = (el: any, name: string): any[] => [...el.querySelectorAll('*')].filter((x: any) => (x.localName ?? x.tagName).toLowerCase().replace(/^.*:/, '') === name);

async function dav(method: string, url: string, body: string, headers: Record<string, string> = {}) {
  const a = account();
  let at = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    // The password goes with every request, so only to Apple.
    if (!a.server.trusts(at)) throw new HttpError(502, 'Your calendar sent Atlas somewhere it doesn’t know.');
    const res = await fetch(at, {
      method,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Basic ${Buffer.from(`${a.email}:${a.password}`).toString('base64')}`, 'content-type': 'application/xml; charset=utf-8', ...headers },
    }).catch(() => {
      throw new HttpError(502, 'Your calendar couldn’t be reached. Try again in a minute.');
    });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      at = new URL(next, at);
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new HttpError(502, 'Your calendar didn’t accept the app password. This happens when your Apple Account uses a different address from your email.');
    return { status: res.status, at, text: await res.text() };
  }
  throw new HttpError(502, 'Your calendar couldn’t be reached.');
}

async function find(url: string, depth: 0 | 1, props: string) {
  const r = await dav('PROPFIND', url, `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`, { depth: String(depth) });
  if (r.status !== 207) throw new HttpError(502, `Your calendar gave an answer Atlas couldn’t use (${r.status}).`);
  return { at: r.at, doc: new DOMParser().parseFromString(r.text, 'text/xml') as any };
}

interface Calendar extends CalendarChoice {
  /** Shared ones may be only for looking at. */
  writable: boolean;
}
let known: { email: string; at: number; calendars: Calendar[] } | null = null;
async function calendars(): Promise<Calendar[]> {
  const a = account();
  if (known && known.email === a.email && Date.now() - known.at < 10 * 60_000) return known.calendars;
  const hrefIn = (doc: any, name: string) => {
    const h = named(doc, name).flatMap((x) => named(x, 'href'))[0]?.textContent?.trim();
    if (!h) throw new HttpError(502, 'Your calendars couldn’t be found.');
    return h as string;
  };
  const who = await find(a.server.caldav!, 0, '<d:current-user-principal/>');
  const home = await find(new URL(hrefIn(who.doc, 'current-user-principal'), who.at).href, 0, '<c:calendar-home-set/>');
  const all = await find(new URL(hrefIn(home.doc, 'calendar-home-set'), home.at).href, 1, '<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/><d:current-user-privilege-set/>');
  const list = named(all.doc, 'response').flatMap((r): Calendar[] => {
    if (!named(r, 'resourcetype').some((t) => named(t, 'calendar').length)) return [];
    // Reminders lists look like calendars too.
    const kinds = named(r, 'comp').map((c) => c.getAttribute('name'));
    if (kinds.length && !kinds.includes('VEVENT')) return [];
    const may = named(r, 'privilege');
    const writable = !may.length || may.some((p) => ['write', 'write-content', 'bind', 'all'].some((n) => named(p, n).length));
    const href = named(r, 'href')[0]?.textContent?.trim();
    return href ? [{ id: new URL(href, all.at).href, name: named(r, 'displayname')[0]?.textContent?.trim().slice(0, 80) || 'Calendar', writable }] : [];
  });
  known = { email: a.email, at: Date.now(), calendars: list };
  return list;
}

/** The ones new dates can go in. */
const writable = async (): Promise<CalendarChoice[]> => (await calendars()).filter((c) => c.writable).map(({ id, name }) => ({ id, name }));

export const forgetCalendars = () => void (known = null);

export async function calendarStatus(): Promise<MailStatus['calendar']> {
  const a = savedAccount();
  if (!a || !account().server.caldav) return null;
  try {
    const list = await writable();
    return { calendars: list, chosen: list.find((c) => c.id === a.calendar)?.id ?? list[0]?.id ?? null, problem: list.length || (await calendars()).length ? null : 'No calendar was found.' };
  } catch (e) {
    return { calendars: [], chosen: null, problem: e instanceof HttpError ? e.message : 'Your calendar couldn’t be read.' };
  }
}

async function chosen(id?: unknown): Promise<CalendarChoice> {
  if (!account().server.caldav) throw new HttpError(400, 'This account’s calendar can’t be added to from here. Save it as a file instead.');
  const list = await writable();
  const c = id ? list.find((x) => x.id === id) : (list.find((x) => x.id === savedAccount()?.calendar) ?? list[0]);
  if (!c) throw new HttpError(404, 'That calendar isn’t there any more.');
  return c;
}

export async function pickCalendar(id: unknown) {
  chooseCalendar((await chosen(id)).id);
}

export async function addEvent(e: NewEvent, calendar?: unknown): Promise<{ added: boolean; calendar: string }> {
  const c = await chosen(calendar);
  const url = new URL(`${encodeURIComponent(uidFor(e))}.ics`, c.id.endsWith('/') ? c.id : `${c.id}/`).href;
  const r = await dav('PUT', url, eventFile(e), { 'content-type': 'text/calendar; charset=utf-8', 'if-none-match': '*' });
  if (r.status === 412) return { added: false, calendar: c.name };
  if (r.status >= 300) throw new HttpError(502, `Your calendar didn’t take it (${r.status}).`);
  return { added: true, calendar: c.name };
}

/** What is on in the next `days` days, repeats included, in the zone the page is in. */
export async function agenda(tz: string, days = 14): Promise<Agenda> {
  const today = clockIn(Date.now(), tz).date;
  const from = momentOf(today, '00:00', tz);
  const to = momentOf(addDays(today, days), '00:00', tz);
  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
  const body = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const lists = await Promise.all(
    (await calendars()).map(async (c) => {
      const r = await dav('REPORT', c.id, body, { depth: '1' });
      if (r.status !== 207) throw new HttpError(502, `“${c.name}” couldn’t be read.`);
      const doc = new DOMParser().parseFromString(r.text, 'text/xml') as any;
      return named(doc, 'calendar-data').map((d) => ({ ics: String(d.textContent), calendar: c.name }));
    }),
  );
  return readFiles(lists.flat(), from, to, tz);
}

/** How long one entry may take before it is given up on. */
export const patience = { ms: 3000, skips: 5 };

export async function readFiles(files: { ics: string; calendar: string }[], from: number, to: number, tz: string): Promise<Agenda> {
  const items: AgendaItem[] = [];
  let skipped = 0;
  for (let first = 0, stuck = 0; first < files.length; ) {
    first = await new Promise<number>((done) => {
      const w = new Worker(new URL('./agenda-worker.ts', import.meta.url), { workerData: { files, from, to, tz, first }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
      let next = first;
      let timer: NodeJS.Timeout;
      const finish = (n: number) => (clearTimeout(timer), void w.terminate(), done(n));
      // Starting up takes a moment longer than reading.
      const wait = (ms: number) => (clearTimeout(timer), (timer = setTimeout(giveUp, ms)));
      const giveUp = () => {
        // This entry never ends, so it is left out and the rest carry on.
        const enough = ++stuck >= patience.skips;
        skipped += enough ? files.length - next : 1;
        finish(enough ? files.length : next + 1);
      };
      wait(patience.ms + 5000);
      w.on('message', (m: { n: number; items: AgendaItem[]; bad: number }) => {
        items.push(...m.items);
        skipped += m.bad;
        next = m.n + 1;
        if (next >= files.length) finish(next);
        else wait(patience.ms);
      });
      w.on('error', giveUp);
    });
  }
  return { items: items.sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`)), skipped };
}
