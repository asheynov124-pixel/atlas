// A trip: a bigger job the crew does in stops, on the server, while the app can be closed.
// The server writes down what happens as a list of events, and every device adds them up the same way.

import { AGENTS, isAgentId, type AgentId } from "./crew";
import type { Source } from "./kept";
import { linkedPages } from "./pages";

export type TripStop = {
  id: string;
  who: AgentId;
  task: string;
  state?: "going" | "done" | "cut"; // nothing yet: still to come
  text?: string;
  sources?: Source[];
  status?: string; // live: Searching the web…
  skipped?: boolean;
  redo?: { note: string; text: string }; // what you asked to change, and the work it replaces
};

export type Trip = {
  id: string;
  leg: number; // goes up each time it sets off again
  name: string;
  goal: string;
  stops: TripStop[];
  cap: number; // the most it may spend, in dollars
  paid: number; // spent on finished pieces of work
  from?: number; // spent before it last set off
  now: number; // spent on the piece under way
  state: "plan" | "going" | "paused" | "done" | "stopped";
  why?: "limit" | "trouble";
  said?: string;
  run?: string; // the job on the server
  read: number; // how many of the server's events are in here
  held?: boolean; // the server still has a copy to delete
  at: number; // when you last changed it
};

/** How a piece of work ended. "more": it ran out of time and carries on. */
export type End = "done" | "more" | "limit" | "stopped" | "trouble";

export type TripEvent =
  | { k: "go"; i: number; cap: number; fresh: boolean }
  | { k: "st"; st: string }
  | { k: "t"; t: string; cost: number }
  | { k: "end"; i: number; end: End; cost: number; said?: string; sources?: Source[] }
  | { k: "skip"; i: number }
  | { k: "over"; how: "done" | "stopped" };

/** What you can tell a trip on its way. */
export type Order = { do: "go"; cap: number; paid: number } | { do: "skip" | "stop" | "got" | "drop" };

/** What the server needs to run one. Stops that already have `text` aren't done again. */
export type Launch = { id: string; leg: number; name: string; goal: string; stops: Pick<TripStop, "who" | "task" | "text" | "redo">[]; cap: number; paid: number; you: { name: string; notes: string } };

export const MOST_STOPS = 6;
export const TASK_MAX = 600;
export const GOAL_MAX = 6_000;
export const CAPS = [0.5, 1, 2, 5];
export const DEFAULT_CAP = 1;
export const HELD_DAYS = 14;

// What one stop costs, low to high, from trips actually taken.
const USUAL: Record<AgentId, [number, number]> = { voss: [0.15, 0.35], chassis: [0.08, 0.2], vee: [0.02, 0.06], quill: [0.05, 0.15], milo: [0.06, 0.15], pip: [0.02, 0.08], blip: [0.01, 0.05] };
export function usualCost(stops: Pick<TripStop, "who">[]): [number, number] {
  return [0, 1].map((k) => Math.max(0.05, Math.round(stops.reduce((n, s) => n + USUAL[s.who][k], 0) * 20) / 20)) as [number, number];
}

export const tokenOf = (id: string, leg: number) => `trip:${id}:${leg}`;
export const spentOf = (t: Trip) => t.paid + t.now;
export const away = (t?: Trip) => !!t && (t.state === "going" || t.state === "paused");

const put = (t: Trip, i: number, change: Partial<TripStop>): Trip => ({ ...t, stops: t.stops.map((s, n) => (n === i ? { ...s, ...change } : s)) });

/** Add one of the server's events. */
export function step(t: Trip, e: TripEvent): Trip {
  const on = t.stops.findIndex((s) => s.state === "going");
  switch (e.k) {
    case "go":
      return put(
        { ...t, state: "going", why: undefined, said: undefined, cap: e.cap, paid: t.paid + t.now, now: 0 },
        e.i,
        { state: "going", status: undefined, skipped: undefined, ...(e.fresh ? { text: "", sources: undefined } : {}) },
      );
    case "st":
      return put(t, on, { status: e.st || undefined });
    case "t":
      return put({ ...t, now: e.cost }, on, { text: (t.stops[on]?.text ?? "") + e.t, status: undefined });
    case "end": {
      const had = t.stops[e.i]?.sources ?? [];
      const sources = [...had, ...(e.sources ?? []).filter((s) => !had.some((h) => h.url === s.url))];
      // A stop the server lost can't say what it cost, but it had been telling us.
      const next = put({ ...t, now: Math.max(t.now, e.cost) }, e.i, { status: undefined, ...(sources.length ? { sources } : {}) });
      if (e.end === "done") return put(next, e.i, { state: "done", redo: undefined });
      if (e.end === "stopped") return put(next, e.i, { state: "cut" });
      if (e.end === "more") return next;
      return { ...next, state: "paused", why: e.end, said: e.said };
    }
    case "skip":
      return put({ ...t, state: "going", why: undefined, said: undefined }, e.i, { state: "done", skipped: true, text: "", sources: undefined, status: undefined, redo: undefined });
    case "over":
      return { ...t, state: e.how, why: undefined, said: undefined, held: true, stops: t.stops.map((s) => (s.state === "going" ? { ...s, state: "cut" as const, status: undefined } : s)) };
  }
}

/** Events worth saving. The words in between can be read from the server again. */
const landmark = (e: TripEvent) => e.k === "over" || e.k === "skip" || (e.k === "end" && e.end !== "more");

/** Add new events. `saved` is the trip as of the last landmark among them, if there was one. */
export function follow(t: Trip, events: TripEvent[]): { live: Trip; saved?: Trip } {
  let live = t;
  let saved: Trip | undefined;
  for (const e of events) {
    live = { ...step(live, e), read: live.read + 1 };
    if (landmark(e)) saved = live;
  }
  return { live, saved };
}

/** What the trip was for: the work of the last stop that has any. When whoever wrote it didn't search, it can still link to what others found. */
export function resultOf(t: Trip): { text: string; sources?: Source[] } {
  const s = t.stops.findLast((x) => x.state === "done" && x.text?.trim());
  const text = s?.text?.trim() ?? "";
  if (s?.sources) return { text, sources: s.sources };
  const linked = [...linkedPages(text, new Map(t.stops.flatMap((x) => x.sources ?? []).map((x) => [x.url, x]))).values()];
  return { text, sources: linked.length ? linked : undefined };
}

/** Which of two copies is further along. */
export function further(a: Trip, b: Trip): number {
  return a.leg - b.leg || a.read - b.read || Number(a.state === "done") - Number(b.state === "done") || a.at - b.at || Number(!a.held) - Number(!b.held);
}

/** The trip as it stands: what this window last heard, if that is further along than what is saved. */
export const latestOf = (saved: Trip, live?: Trip): Trip => (live && live.id === saved.id && live.leg === saved.leg && live.read > saved.read ? live : saved);

/** One line on where a trip is. */
export function whereIs(t: Trip): string {
  const n = t.stops.length;
  const at = t.stops.findIndex((s) => s.state !== "done") + 1 || n;
  if (t.state === "plan") return `A plan with ${n} ${n === 1 ? "step" : "steps"}, ready to start`;
  if (t.state === "paused") return t.why === "limit" ? "Paused at your limit" : "Waiting for you";
  if (t.state === "stopped") return "Stopped";
  if (t.state === "done") return "Finished";
  return `Working on step ${at} of ${n}`;
}

/** What to send to set off, or to set off again. */
export function launchOf(t: Trip, you: Launch["you"]): Launch {
  return {
    id: t.id,
    leg: t.leg,
    name: t.name,
    goal: t.goal,
    cap: t.cap,
    paid: spentOf(t),
    you,
    stops: t.stops.map(({ who, task, text, state, skipped, redo }) => ({ who, task, ...(state === "done" ? { text: skipped ? "" : (text ?? "") } : {}), ...(redo && state !== "done" ? { redo } : {}) })),
  };
}

/** Do stop `i` again, then the finish, or everything after it. Money already spent is behind you: the limit starts afresh. */
export function again(t: Trip, i: number, note: string, all: boolean, ids: { trip: string }): Trip {
  const last = t.stops.length - 1;
  return {
    ...t,
    id: ids.trip,
    leg: 1,
    run: undefined,
    held: undefined,
    read: 0,
    from: 0,
    paid: 0,
    now: 0,
    state: "plan",
    at: Date.now(),
    stops: t.stops.map((s, n) => (n === i || n === last || (all && n > i) ? { id: s.id, who: s.who, task: s.task, ...(n === i ? { redo: { note, text: s.text ?? "" } } : {}) } : { ...s, redo: undefined })),
  };
}

const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const obj = (x: unknown) => (x && typeof x === "object" ? x : {}) as Record<string, unknown>;

/** The plan in Claude's answer, or null if there isn't one that works. */
export function readPlan(text: string): { name: string; stops: { who: AgentId; task: string }[] } | null {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  let p: Record<string, unknown>;
  try {
    p = obj(JSON.parse(text.slice(from, to + 1)));
  } catch {
    return null;
  }
  // It's asked for steps under the name "stops", so either name will do.
  const stops = ([p.stops, p.steps].find(Array.isArray) ?? [])
    .map(obj)
    .map((s) => ({ who: s.who, task: str(s.task, TASK_MAX) }))
    .filter((s): s is { who: AgentId; task: string } => isAgentId(s.who) && !!s.task)
    .slice(0, MOST_STOPS);
  return stops.length ? { name: str(p.name, 60) || "Your job", stops } : null;
}

const MOST_TEXT = 200_000;

/** Check what a browser asks for before any of it runs. */
export function readLaunch(x: unknown): Launch | null {
  const b = obj(x);
  const id = str(b.id, 40);
  const stops = (Array.isArray(b.stops) ? b.stops : []).map(obj);
  const num = (v: unknown, max: number) => (typeof v === "number" && v >= 0 && v <= max ? v : NaN);
  const [leg, cap, paid] = [num(b.leg, 1000), num(b.cap, 100), num(b.paid, 1000)];
  const you = obj(b.you);
  const goal = str(b.goal, GOAL_MAX);
  if (!/^[a-z0-9]{6,40}$/i.test(id) || !Number.isInteger(leg) || !(cap > 0) || !(paid >= 0) || !goal || !stops.length || stops.length > MOST_STOPS) return null;
  if (!stops.every((s) => isAgentId(s.who) && str(s.task, TASK_MAX)) || stops.every((s) => typeof s.text === "string")) return null;
  return {
    id,
    leg,
    cap,
    paid,
    goal,
    name: str(b.name, 60) || "Your job",
    you: { name: str(you.name, 40).replace(/\s+/g, " "), notes: str(you.notes, 2000) },
    stops: stops.map((s) => {
      const redo = obj(s.redo);
      return {
        who: s.who as AgentId,
        task: str(s.task, TASK_MAX),
        ...(typeof s.text === "string" ? { text: s.text.slice(0, MOST_TEXT) } : {}),
        ...(s.redo ? { redo: { note: str(redo.note, 2000), text: str(redo.text, MOST_TEXT) } } : {}),
      };
    }),
  };
}

export function readOrder(x: unknown): Order | null {
  const b = obj(x);
  if (b.do === "go") return typeof b.cap === "number" && b.cap > 0 && b.cap <= 100 && typeof b.paid === "number" && b.paid >= 0 ? { do: "go", cap: b.cap, paid: b.paid } : null;
  return b.do === "skip" || b.do === "stop" || b.do === "got" || b.do === "drop" ? { do: b.do } : null;
}

export const roleLine = (id: AgentId) => `${id}: ${AGENTS[id].name}, ${AGENTS[id].role}. ${AGENTS[id].does}`;
