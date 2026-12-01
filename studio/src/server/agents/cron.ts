/**
 * Small, dependency-free 5-field cron (minute hour day-of-month month day-of-week), in the
 * server's local time. Supports `*`, `*\/n`, ranges `a-b`, stepped ranges `a-b/n`, lists,
 * month/day names, 7 = Sunday, and @hourly/@daily/@weekly/@monthly/@yearly.
 * Like Vixie cron, when both day-of-month and day-of-week are restricted, either may match.
 */
export interface Cron {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  domStar: boolean;
  dowStar: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const PRESETS: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
};

function parseField(src: string, lo: number, hi: number, names?: string[], offset = 0): Set<number> {
  const out = new Set<number>();
  const val = (s: string) => {
    const lower = s.toLowerCase();
    if (names) {
      const i = names.indexOf(lower);
      if (i >= 0) return i + offset;
    }
    const n = Number(s);
    if (!Number.isInteger(n)) throw new Error(`Bad cron value "${s}"`);
    return n;
  };
  for (const part of src.split(',')) {
    if (!part) throw new Error('Empty cron list item');
    const [range, stepStr] = part.split('/');
    const step = stepStr === undefined ? 1 : Number(stepStr);
    if (!Number.isInteger(step) || step < 1) throw new Error(`Bad cron step "${stepStr}"`);
    let a: number;
    let b: number;
    if (range === '*') {
      a = lo;
      b = hi;
    } else if (range.includes('-')) {
      const [x, y] = range.split('-');
      a = val(x);
      b = val(y);
    } else {
      a = val(range);
      b = stepStr === undefined ? a : hi;
    }
    if (a < lo || b > hi || a > b) throw new Error(`Cron value out of range in "${part}" (${lo}-${hi})`);
    for (let i = a; i <= b; i += step) out.add(i);
  }
  return out;
}

export function parseCron(expr: string): Cron {
  const e = PRESETS[expr.trim().toLowerCase()] ?? expr.trim();
  const f = e.split(/\s+/);
  if (f.length !== 5) throw new Error('Cron needs 5 fields: minute hour day-of-month month day-of-week');
  const dow = parseField(f[4], 0, 7, DAYS);
  if (dow.has(7)) {
    dow.delete(7);
    dow.add(0);
  }
  return {
    minute: parseField(f[0], 0, 59),
    hour: parseField(f[1], 0, 23),
    dom: parseField(f[2], 1, 31),
    month: parseField(f[3], 1, 12, MONTHS, 1),
    dow,
    domStar: f[2] === '*' || f[2].startsWith('*/'),
    dowStar: f[4] === '*' || f[4].startsWith('*/'),
  };
}

function dayMatches(c: Cron, d: Date) {
  const dm = c.dom.has(d.getDate());
  const wm = c.dow.has(d.getDay());
  if (c.domStar && c.dowStar) return true;
  if (c.domStar) return wm;
  if (c.dowStar) return dm;
  return dm || wm;
}

export function matches(c: Cron, d: Date) {
  return c.minute.has(d.getMinutes()) && c.hour.has(d.getHours()) && c.month.has(d.getMonth() + 1) && dayMatches(c, d);
}

/** First matching minute strictly after `after`. Skips whole months/days/hours when they can't match. */
export function nextRun(expr: string | Cron, after: Date): Date | null {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  const d = new Date(after.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = after.getTime() + 5 * 366 * 864e5;
  while (d.getTime() <= limit) {
    if (!c.month.has(d.getMonth() + 1)) {
      d.setMonth(d.getMonth() + 1, 1);
      d.setHours(0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(c, d)) {
      d.setDate(d.getDate() + 1);
      d.setHours(0, 0, 0, 0);
      continue;
    }
    if (!c.hour.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!c.minute.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() + 1, 0, 0);
      continue;
    }
    return d;
  }
  return null;
}

/** Human-readable summary for common shapes ("Every day at 08:30"). */
export function describeCron(expr: string): string {
  try {
    const e = PRESETS[expr.trim().toLowerCase()] ?? expr.trim();
    const [m, h, dom, mon, dow] = e.split(/\s+/);
    const time = /^\d+$/.test(m) && /^\d+$/.test(h) ? `${h.padStart(2, '0')}:${m.padStart(2, '0')}` : null;
    if (time && dom === '*' && mon === '*' && dow === '*') return `Every day at ${time}`;
    if (time && dom === '*' && mon === '*' && dow === '1-5') return `Weekdays at ${time}`;
    if (time && dom === '*' && mon === '*' && /^[0-7]$/.test(dow)) return `Every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Number(dow)]} at ${time}`;
    if (m === '0' && h === '*' && dom === '*' && mon === '*' && dow === '*') return 'Every hour';
    if (/^\*\/\d+$/.test(m) && h === '*' && dom === '*') return `Every ${m.slice(2)} minutes`;
    if (time && /^\d+$/.test(dom) && mon === '*' && dow === '*') return `Day ${dom} of every month at ${time}`;
    return e;
  } catch {
    return expr;
  }
}
