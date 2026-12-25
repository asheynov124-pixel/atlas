// How long someone has to wait before another passcode try. Kept in this server's memory.

const FREE = 5; // tries before any wait
const FIRST = 30_000; // then this long, doubling each time
const LONGEST = 60 * 60_000;
const FORGET = 24 * 60 * 60_000;

type Entry = { count: number; next: number; last: number };

export class Tries {
  private seen = new Map<string, Entry>();
  private most: number;

  constructor(most = 10_000) {
    this.most = most;
  }

  get size() {
    return this.seen.size;
  }

  /** Begin a try: 0 to go ahead, or how many ms are left to wait. Counted up front, so tries sent all at once can't slip through. */
  start(who: string, now = Date.now()): number {
    const old = this.seen.get(who);
    const e = old && now - old.last < FORGET ? old : { count: 0, next: 0, last: now };
    if (e.next > now) return e.next - now;
    e.count += 1;
    e.last = now;
    e.next = e.count < FREE ? 0 : now + Math.min(LONGEST, FIRST * 2 ** (e.count - FREE));
    this.seen.delete(who); // back in at the end, so the oldest is always first
    this.seen.set(who, e);
    if (this.seen.size > this.most) this.seen.delete(this.seen.keys().next().value!);
    return 0;
  }

  /** The passcode was right: forget the wrong tries. */
  right(who: string) {
    this.seen.delete(who);
  }
}

export function waitText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const [n, unit] = s < 60 ? [s, "second"] : s < 3600 ? [Math.ceil(s / 60), "minute"] : [Math.ceil(s / 3600), "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
