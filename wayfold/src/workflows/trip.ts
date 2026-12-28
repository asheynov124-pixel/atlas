import { createHook, getWritable, sleep } from "workflow";
import { doStop, type Job, type Piece } from "@/lib/trip-server";
import { HELD_DAYS, tokenOf, type Launch, type Order, type TripEvent } from "@/lib/trips";

// A trip, from setting off until one of your devices has picked up the work. Vercel keeps its place
// between steps, so it carries on whether or not the app is open.

const MOST_PIECES = 5; // goes at one stop before asking you
const QUIET = "330s";
const WAIT = `${HELD_DAYS}d` as const;

async function work(job: Job, cap: number, signal: AbortSignal): Promise<Piece> {
  "use step";
  const out = getWritable<TripEvent>().getWriter();
  try {
    await out.write({ k: "go", i: job.i, cap, fresh: !job.sofar });
    return await doStop(job, (e) => out.write(e), signal);
  } finally {
    out.releaseLock();
  }
}
work.maxRetries = 0; // each try is paid for, so trying again is decided below

async function tell(e: TripEvent) {
  "use step";
  const out = getWritable<TripEvent>().getWriter();
  try {
    await out.write(e);
  } finally {
    out.releaseLock();
  }
}

export async function trip(t: Launch) {
  "use workflow";
  const hook = createHook<Order>({ token: tokenOf(t.id, t.leg) });
  const orders = hook[Symbol.asyncIterator]();
  let coming = orders.next();
  /** Your next order, or null if `other` comes first. */
  const listen = async <T>(other: Promise<T>): Promise<{ order: Order } | { other: T }> => {
    const got = await Promise.race([coming.then((o) => ({ order: o.value as Order })), other.then((x) => ({ other: x }))]);
    if ("order" in got) coming = orders.next();
    return got;
  };

  const stops = t.stops.map((s) => ({ ...s }));
  let cap = t.cap;
  let paid = t.paid;
  let ending: "stop" | "drop" | null = null;

  for (let i = 0; i < stops.length && !ending; i++) {
    if (stops[i].text !== undefined) continue; // done on an earlier leg
    let sofar = "";
    let pages: Piece["pages"];
    let pieces = 0;
    let hiccups = 0;
    while (!ending) {
      const ctl = new AbortController();
      const lost = (): Piece => ({ end: "trouble", text: "", cost: 0, said: "The server lost this step partway, so it has to start over." });
      // A step can't outlive the five minutes a server gets. One that goes quiet for longer has died.
      const doing = Promise.race([work({ trip: { name: t.name, goal: t.goal, you: t.you, stops }, i, sofar, pages, left: cap - paid }, cap, ctl.signal).catch(lost), sleep(QUIET).then(lost)]);
      let piece: Piece | null = null;
      while (!piece) {
        const got = await listen(doing);
        if ("other" in got) piece = got.other;
        else if (got.order.do === "go") cap = Math.max(cap, got.order.cap);
        else if (got.order.do === "stop" || got.order.do === "drop") {
          ending = got.order.do;
          ctl.abort();
          piece = await doing;
        }
      }
      paid += piece.cost;
      sofar += piece.text;
      pages = piece.pages ?? pages;
      pieces++;
      if (ending) break;
      if (piece.end === "done") {
        stops[i].text = sofar;
        break;
      }
      let why = piece.end;
      if (why === "more" && pieces < MOST_PIECES) continue;
      if (piece.soon && hiccups < 2) {
        hiccups++;
        const got = await listen(sleep(hiccups === 1 ? "20s" : "2m"));
        if ("order" in got && (got.order.do === "stop" || got.order.do === "drop")) ending = got.order.do;
        continue;
      }
      // Not something it can settle alone. The step has said why, except in these cases.
      if (piece.soon || why === "more" || (!piece.cost && !piece.text && why === "trouble")) {
        why = "trouble";
        await tell({ k: "end", i, end: "trouble", cost: piece.cost, said: piece.said ?? "This step is taking very long. You can let it go on." });
      }
      let waiting = true;
      while (waiting && !ending) {
        const got = await listen(sleep(WAIT));
        if ("other" in got) ending = "stop"; // nobody came back
        else if (got.order.do === "go") {
          cap = Math.max(cap, got.order.cap);
          paid = Math.max(paid, got.order.paid);
          waiting = false;
        } else if (got.order.do === "skip") {
          stops[i].text = "";
          waiting = false;
        } else if (got.order.do === "stop" || got.order.do === "drop") ending = got.order.do;
      }
      if (stops[i].text !== undefined) {
        await tell({ k: "skip", i });
        break;
      }
      pieces = 0;
      hiccups = 0;
    }
  }

  if (ending === "drop") return;
  await tell({ k: "over", how: ending ? "stopped" : "done" });
  // Hold the work until a device of yours has it. Then the run ends, and Vercel deletes what it stored.
  for (;;) {
    const got = await listen(sleep(WAIT));
    if ("other" in got || got.order.do === "got" || got.order.do === "drop") return;
  }
}
