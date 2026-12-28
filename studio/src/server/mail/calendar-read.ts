import ICAL from 'ical.js';
import type { AgendaItem } from './types.js';

/** The day and time somewhere, at a given moment. */
export function clockIn(ms: number, tz: string): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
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

const isZone = (z: unknown): z is string => {
  try {
    return typeof z === 'string' && !!new Intl.DateTimeFormat('en', { timeZone: z });
  } catch {
    return false;
  }
};

/** What one calendar file has on between two moments, repeats included. `bad` counts entries that couldn't be read. */
export function itemsIn(ics: string, calendar: string, from: number, to: number, tz: string): { items: AgendaItem[]; bad: number } {
  const out: AgendaItem[] = [];
  let bad = 0;
  let events: ICAL.Event[];
  try {
    const root = new ICAL.Component(ICAL.parse(ics) as any);
    for (const z of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(z as any);
    events = root.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
  } catch {
    return { items: [], bad: 1 };
  }
  /** A time with no zone means that time where you are. ical.js would take it as the server's own, which is somewhere else. */
  const msOf = (t: ICAL.Time, e: ICAL.Event, from: 'dtstart' | 'dtend' | 'recurrence-id' = 'dtstart') => {
    if (t.zone?.tzid !== 'floating') return t.toJSDate().getTime();
    // Each time names its own zone: a flight can end in another one, and a moved repeat can be sent from another one.
    const named = e.component.getFirstProperty(from)?.getParameter('tzid') ?? e.component.getFirstProperty('dtstart')?.getParameter('tzid');
    const two = (n: number) => String(n).padStart(2, '0');
    return momentOf(`${t.year}-${two(t.month)}-${two(t.day)}`, `${two(t.hour)}:${two(t.minute)}`, isZone(named) ? named : tz);
  };
  const add = (e: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    if (e.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const base = { title: e.summary?.slice(0, 200) || 'No title', place: e.location?.slice(0, 200) || null, calendar };
    if (start.isDate) {
      // A day is a day wherever you are.
      const first = clockIn(from, tz).date, last = clockIn(to - 1, tz).date;
      const day = start.toString(), over = end.toString();
      if (day <= last && (over > first || day >= first)) out.push({ ...base, date: day < first ? first : day, time: null, end: null });
      return;
    }
    const a = msOf(start, e), b = msOf(end, e, 'dtend');
    if (a >= to || (b <= from && a < from)) return;
    const s = clockIn(a, tz), f = clockIn(b, tz);
    out.push({ ...base, date: s.date, time: s.time, end: f.date === s.date && f.time !== s.time ? f.time : null });
  };
  const moved = events.filter((e) => e.isRecurrenceException());
  for (const e of events) {
    try {
      if (!e.startDate) throw new Error('no start');
      // One time out of a repeat that was moved or changed counts at its own time, wherever it was before.
      if (e.isRecurrenceException() || !e.isRecurring()) {
        add(e, e.startDate, e.endDate);
        continue;
      }
      const elsewhere = new Set(moved.filter((x) => x.uid === e.uid).map((x) => msOf(x.recurrenceId, x, 'recurrence-id')));
      const it = e.iterator();
      for (let n = 0, t = it.next(); t && n < 20_000; n++, t = it.next()) {
        const at = msOf(t, e);
        if (at > to + 864e5) break;
        if (elsewhere.has(at)) continue;
        const o = e.getOccurrenceDetails(t);
        add(o.item, o.startDate, o.endDate);
      }
    } catch {
      bad++;
    }
  }
  return { items: out, bad };
}
