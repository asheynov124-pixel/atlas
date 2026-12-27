import ICAL from 'ical.js';
import type { AgendaItem } from './types.js';

/** The day and time somewhere, at a given moment. */
export function clockIn(ms: number, tz: string): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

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
    const a = start.toJSDate().getTime(), b = end.toJSDate().getTime();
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
      const elsewhere = new Set(moved.filter((x) => x.uid === e.uid).map((x) => x.recurrenceId.toJSDate().getTime()));
      const it = e.iterator();
      for (let n = 0, t = it.next(); t && n < 20_000; n++, t = it.next()) {
        const at = t.toJSDate().getTime();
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
