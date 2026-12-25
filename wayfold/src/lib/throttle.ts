import { NextResponse } from "next/server";

// Slows down guessing. Counts are kept in memory, so each server instance keeps its own.

const FREE_TRIES = 5; // wrong tries before an address has to wait
const FIRST_WAIT = 2_000; // doubles with every wrong try after that
const LONGEST_WAIT = 15 * 60_000;
const FORGET_AFTER = 24 * 60 * 60_000;
const HOLD = 1_000; // every wrong answer takes this long to come back…
const MAX_HELD = 4; // …and only this many can be on their way back at once, from everyone together
const MAX_ADDRESSES = 10_000;

/** Who is asking. The last address listed is the one added by the server closest to us. */
export function addressOf(headers: Headers): string {
  const ip = (headers.get("x-forwarded-for") ?? "").split(",").pop()!.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  if (!ip.includes(":")) return ip || "unknown";
  // One home or phone holds a whole IPv6 /64, so count it as one address.
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(gap).fill("0"), ...right].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

export function throttle() {
  const seen = new Map<string, { wrong: number; last: number; until: number }>();
  let held = 0;

  return {
    /** Milliseconds before this address may try again. 0 means go ahead. */
    wait(address: string): number {
      const left = (seen.get(address)?.until ?? 0) - Date.now();
      return left > 0 ? left : held >= MAX_HELD ? HOLD : 0;
    },
    /** Count a wrong try, then hold the answer back. Call it in the same tick as `wait`, so tries sent together all count. */
    async wrong(address: string): Promise<void> {
      const now = Date.now();
      const before = seen.get(address);
      const wrong = (before && now - before.last < FORGET_AFTER ? before.wrong : 0) + 1;
      const pause = wrong < FREE_TRIES ? 0 : Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (wrong - FREE_TRIES));
      seen.delete(address); // re-adding it keeps the map in order, oldest first
      seen.set(address, { wrong, last: now, until: now + pause });
      if (seen.size > MAX_ADDRESSES) seen.delete(seen.keys().next().value!);
      held++;
      await new Promise((r) => setTimeout(r, HOLD));
      held--;
    },
    right(address: string) {
      seen.delete(address);
    },
  };
}

export function tooManyTries(wait: number) {
  const seconds = Math.ceil(wait / 1000);
  const time = seconds < 60 ? `${seconds} second${seconds === 1 ? "" : "s"}` : `${Math.ceil(seconds / 60)} minute${seconds <= 60 ? "" : "s"}`;
  return NextResponse.json({ error: `Too many tries. Wait ${time}, then try again.` }, { status: 429, headers: { "Retry-After": String(seconds) } });
}
