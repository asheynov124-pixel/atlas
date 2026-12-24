import { safeFetch } from '../research/fetch.js';
import { showValue, type Unit } from './types.js';

/**
 * The official figures behind the duel, from the St. Louis Fed's free download (no key needed),
 * and the calendar that says which figure a week's question is about.
 *
 * A duel played in one week is settled only by figures for the following week, and answers close
 * on the Sunday between them. So whichever day he starts, no figure can come out while answers
 * are open. All dates are US Eastern, where the figures are published.
 */

/** Swapped by tests only: where figures come from, and what time it is. */
export const source = { base: 'https://fred.stlouisfed.org', now: () => Date.now() };

// ——— dates ———

const etFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function etParts(ms: number) {
  const p = Object.fromEntries(etFormat.formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, asUtc: Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) };
}
/** The date in US Eastern time. */
export const etDate = (ms: number) => etParts(ms).date;
/** The moment a US Eastern clock shows this date and time, summer or winter. */
export function etTime(date: string, hour: number, minute = 0): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute) * 60_000;
  const guess = wall + 5 * 3600_000;
  return guess + (wall - etParts(guess).asUtc);
}
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const mondayOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));
const monthBefore = (date: string) => `${addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;

const say = (date: string, o: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const longDay = (date: string) => say(date, { weekday: 'long', month: 'long', day: 'numeric' });
const shortDay = (date: string) => say(date, { month: 'long', day: 'numeric' });
const monthName = (date: string) => say(date, { month: 'long' });

const FIXED = ['01-01', '06-19', '07-04', '11-11', '12-25'];
/** US federal holidays, on the weekday they're observed. */
export function isHoliday(date: string): boolean {
  const [, m, d] = date.split('-').map(Number);
  const w = weekday(date);
  if (w === 0 || w === 6) return false;
  if (FIXED.includes(date.slice(5)) || (w === 5 && FIXED.includes(addDays(date, 1).slice(5))) || (w === 1 && FIXED.includes(addDays(date, -1).slice(5)))) return true;
  const nth = Math.ceil(d / 7);
  if (w === 1) return ((m === 1 || m === 2) && nth === 3) || (m === 5 && d >= 25) || (m === 9 && nth === 1) || (m === 10 && nth === 2);
  return w === 4 && m === 11 && nth === 4;
}

// ——— figures ———

export interface Obs {
  date: string;
  /** Null when the source prints "." (a holiday, or a figure that was never made). */
  value: number | null;
}
type Known = { date: string; value: number };
const known = (obs: Obs[]) => obs.filter((o): o is Known => o.value !== null);

/** Strict, because the download is outside material: anything that isn't dates and numbers is refused. */
export function parseCsv(text: string, seriesId: string): Obs[] {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  if (!/^(observation_date|DATE)$/i.test(head.split(',')[0]) || head.split(',')[1] !== seriesId) throw new Error('unexpected reply');
  const out = rows.map((r) => {
    const m = r.match(/^(\d{4}-\d\d-\d\d),(-?\d+(?:\.\d+)?|\.?)$/);
    if (!m) throw new Error('unexpected row');
    return { date: m[1], value: m[2] === '' || m[2] === '.' ? null : Number(m[2]) };
  });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** What to download for a series. Prices need the month before as well, to work out the change. */
export async function load(seriesId: string, from: string): Promise<Obs[]> {
  const s = SERIES.find((x) => x.id === seriesId)!;
  const url = `${source.base}/graph/fredgraph.csv?id=${seriesId}&cosd=${s.derive ? monthBefore(from) : from}`;
  const res = await safeFetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'text/csv' } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const obs = parseCsv((await res.text()).slice(0, 200_000), seriesId);
  return s.derive ? s.derive(obs) : obs;
}

/** Monthly change in percent, to one decimal as it's reported. Only between neighbouring months. */
function monthlyChange(obs: Obs[]): Obs[] {
  return obs.slice(1).map((o, i) => {
    const prev = obs[i];
    const ok = o.value !== null && prev.value && prev.date === monthBefore(o.date);
    return { date: o.date, value: ok ? Math.round((o.value! / prev.value! - 1) * 1000) / 10 : null };
  });
}

/** Which figure settles the question: the first one dated inside from..to, or the last one of that week. */
export interface Target {
  from: string;
  to: string;
  pick: 'first' | 'last';
  dueAt: number;
  /** The publication day is fixed by a weekly calendar. Monthly figures can move, so those are double-checked. */
  fixed: boolean;
}

interface Series {
  id: string;
  title: string;
  about: string;
  unit: Unit;
  decimals: number;
  every: 'day' | 'week' | 'month';
  /** Past figures are corrected later, so one seen late may differ from the first print. */
  corrected?: boolean;
  derive?: (obs: Obs[]) => Obs[];
  /** The figure due in the week starting on this Monday, or null when none is. */
  target(monday: string): Target | null;
  ask(line: string, t: Target, monday: string): string;
  lastWhen(date: string): string;
}

/** Thursday releases come out on Wednesday when Thursday is a holiday. */
const thursday = (monday: string) => addDays(monday, isHoliday(addDays(monday, 3)) ? 2 : 3);
const nextWorkday = (date: string): string => (isHoliday(date) || weekday(date) % 6 === 0 ? nextWorkday(addDays(date, 1)) : date);
/** The last trading day of the week. Good Friday and one-off closures are handled when the result comes in. */
const weekEnd = (monday: string, dueAt: number): Target => ({ from: monday, to: addDays(monday, 4), pick: 'last', dueAt, fixed: true });
const month = (first: string, dueAt: number): Target => ({ from: first, to: first, pick: 'first', dueAt, fixed: false });

export const SERIES: Series[] = [
  {
    id: 'GASREGW',
    title: 'Gas prices',
    about: 'The average price of regular gas across the US, from the government’s weekly survey.',
    unit: 'dollars',
    decimals: 3,
    every: 'week',
    target: (mon) => ({ from: mon, to: mon, pick: 'first', dueAt: etTime(nextWorkday(mon), 17), fixed: true }),
    ask: (line, t) => `Will a gallon of regular gas cost more than ${line} on ${longDay(t.from)}?`,
    lastWhen: longDay,
  },
  {
    id: 'ICSA',
    title: 'New jobless claims',
    about: 'How many people across the US applied for unemployment pay that week, adjusted for the season.',
    unit: 'people',
    decimals: 0,
    every: 'week',
    corrected: true,
    target: (mon) => ({ from: addDays(mon, -2), to: addDays(mon, -2), pick: 'first', dueAt: etTime(thursday(mon), 8, 30), fixed: true }),
    ask: (line, t) => `Will more than ${line} people file new jobless claims in the week ending ${longDay(t.from)}?`,
    lastWhen: (d) => `the week ending ${longDay(d)}`,
  },
  {
    id: 'MORTGAGE30US',
    title: '30-year mortgage rate',
    about: 'The average rate on a new 30-year home loan, from Freddie Mac.',
    unit: 'percent',
    decimals: 2,
    every: 'week',
    // Dated the day it's published, which moves in holiday weeks, so any day that week counts.
    target: (mon) => ({ from: mon, to: addDays(mon, 4), pick: 'first', dueAt: etTime(thursday(mon), 12), fixed: true }),
    ask: (line, _t, mon) => `Will the average 30-year mortgage rate be above ${line} in the week of ${shortDay(mon)}?`,
    lastWhen: longDay,
  },
  {
    id: 'DGS10',
    title: '10-year Treasury rate',
    about: 'What the US government pays to borrow for ten years. Mortgage rates tend to follow it.',
    unit: 'percent',
    decimals: 2,
    every: 'day',
    target: (mon) => weekEnd(mon, etTime(nextWorkday(addDays(mon, 7)), 17)),
    ask: (line, _t, mon) => `Will the 10-year Treasury rate finish the week of ${shortDay(mon)} above ${line}?`,
    lastWhen: longDay,
  },
  {
    id: 'SP500',
    title: 'S&P 500',
    about: 'An index of 500 large US companies’ share prices.',
    unit: 'index',
    decimals: 2,
    every: 'day',
    target: (mon) => weekEnd(mon, etTime(addDays(mon, isHoliday(addDays(mon, 4)) ? 7 : 4), 21)),
    ask: (line, _t, mon) => `Will the S&P 500 finish the week of ${shortDay(mon)} above ${line}?`,
    lastWhen: longDay,
  },
  {
    id: 'CPIAUCSL',
    title: 'Inflation',
    about: 'How much everyday prices changed over one month (the Consumer Price Index), adjusted for the season.',
    unit: 'percent',
    decimals: 1,
    every: 'month',
    corrected: true,
    derive: monthlyChange,
    // Usually published in the week with the 12th in it, for the month before.
    target(mon) {
      const twelfth = Array.from({ length: 7 }, (_, i) => addDays(mon, i)).find((d) => d.endsWith('-12'));
      return twelfth ? month(monthBefore(twelfth), etTime(addDays(mon, 2), 8, 30)) : null;
    },
    ask: (line, t) => `Will ${monthName(t.from)}’s change in everyday prices be above ${line}?`,
    lastWhen: monthName,
  },
  {
    id: 'UNRATE',
    title: 'Unemployment rate',
    about: 'The share of people who want a job and don’t have one.',
    unit: 'percent',
    decimals: 1,
    every: 'month',
    corrected: true,
    // The government's own rule: the third Friday after the week that has the 12th in it.
    target(mon) {
      const friday = addDays(mon, 4);
      const twelfth = `${monthBefore(friday).slice(0, 7)}-12`;
      let out = addDays(twelfth, 6 - weekday(twelfth) + 20);
      if (isHoliday(out)) out = addDays(out, 7);
      return out === friday ? month(monthBefore(friday), etTime(friday, 8, 30)) : null;
    },
    ask: (line, t) => `Will ${monthName(t.from)}’s unemployment rate be above ${line}?`,
    lastWhen: monthName,
  },
];

export type Outcome = { value: number; corrected: boolean } | { cancel: string };

/** The figure that settles a question, or null while it isn't out yet. */
export function settle(t: Target, obs: Obs[], correctable = false): Outcome | null {
  const all = known(obs);
  const inside = all.filter((o) => o.date >= t.from && o.date <= t.to);
  const later = all.some((o) => o.date > t.to);
  // "Last of the week" is only known once Friday's figure is in, or a later week has begun.
  if (t.pick === 'last' && inside.at(-1)?.date !== t.to && !later) return null;
  const hit = t.pick === 'last' ? inside.at(-1) : inside[0];
  if (hit) return { value: hit.value, corrected: correctable && later };
  return later ? { cancel: 'This figure was never published.' } : null;
}

export interface Draft {
  series: Series;
  target: Target;
  ask: string;
  threshold: number;
  lastWhen: string;
  history: Known[];
}

const STALE_DAYS = { day: 14, week: 21, month: 130 };

/** Turn one series into a question about the week starting `monday`, or say why it can't be asked. */
export function draft(s: Series, target: Target, monday: string, obs: Obs[], today: string): Draft | { skip: string } {
  if (settle(target, obs)) return { skip: `${s.title} left out: that figure is already published.` };
  const past = known(obs).filter((o) => o.date < target.from);
  const last = past.at(-1);
  if (!last || addDays(last.date, STALE_DAYS[s.every]) < today) return { skip: `${s.title} left out: there’s no recent figure to compare with.` };
  // Daily figures are shown as one a week, so every chart reads the same way.
  const points = s.every === 'day' ? past.filter((o, i) => !past[i + 1] || mondayOf(past[i + 1].date) !== mondayOf(o.date)) : past;
  return {
    series: s,
    target,
    ask: s.ask(showValue(s, last.value), target, monday),
    threshold: last.value,
    lastWhen: s.lastWhen(last.date),
    history: points.slice(s.every === 'month' ? -13 : -26),
  };
}

/** How far back to download so there's a season of history to show. */
export const historyFrom = (s: Series, today: string) => addDays(today, s.every === 'month' ? -430 : -190);
