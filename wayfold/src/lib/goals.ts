// A goal you hand over. It is kept on the server, because the server works on it while the app is closed: an alarm goes
// off each morning or each week, Claude looks into it, and what it finds is written into the goal. Everything here is
// plain rules, the same on the server and in the browser.

import type { Source } from "./kept";

export type Every = "day" | "week";

/** How a goal will be handled. You see it, and can change it, before anything starts. */
export type Way = {
  name: string;
  every: Every;
  watch: string; // what each check looks into
  tell: string; // when to come to you
  ask?: string; // something only you know
  limit?: string; // what it can't do for this one
};

export type Need = { at: number; title: string; text: string; choices: string[] };
export type Did = { id: string; at: number; found: "changed" | "same" | "trouble"; text: string; cost: number };
export type Said = { at: number; text: string };

export type Goal = Way & {
  id: string;
  goal: string;
  made: number;
  tz: string;
  cap: number; // dollars a calendar month
  month: string; // the month `spent` is for
  spent: number;
  total: number;
  state: "on" | "paused" | "done";
  why?: "limit" | "trouble"; // on, but waiting for next month; or paused because checks keep failing
  answer: string; // where things stand
  sources: Source[];
  at?: number; // when that last changed
  checked?: number; // when a check last worked
  next: number; // when the alarm goes off
  busy?: number; // when the check that is running began
  turn: number; // goes up with each alarm. Only the newest one counts.
  misses: number; // checks that failed in a row
  need?: Need;
  said: Said[];
  did: Did[]; // newest first
};

export const GOAL_WORDS = 2_000;
export const SAY_WORDS = 600;
export const CAPS = [1, 2, 5, 10];
export const DEFAULT_CAP = 2;
export const MOST_GOALS = 12; // under way at once
export const CHECK_USD = 0.055; // what one check has come to
const LEAST = 0.08; // with less than this left, a check can't finish
const MISSES = 3;
const MORNING = 7;
const LOST_MS = 6 * 60_000; // a check can't outlive the five minutes a server gets
const DAY = 86_400_000;

export const perMonth = (every: Every) => (every === "day" ? 30 : 4.3) * CHECK_USD;
export const checking = (g: Goal, now = Date.now()) => g.state === "on" && ((!!g.busy && now - g.busy < LOST_MS) || (!g.busy && g.why !== "limit" && g.next <= now + 1_000));
/** Its alarm should have gone off by now, or its check died. */
export const asleep = (g: Goal, now = Date.now()) => g.state === "on" && (g.busy ? now - g.busy > LOST_MS : now - g.next > 5 * 60_000);

const parts = (at: number, tz: string) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value])) as Record<"year" | "month" | "day" | "hour" | "minute", string>;
};
export function zone(tz: unknown): string {
  try {
    if (typeof tz === "string" && tz) return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    // not one we know
  }
  return "America/New_York";
}
export const monthOf = (at: number, tz: string) => ((p) => `${p.year}-${p.month}`)(parts(at, tz));

/** Early in the morning where you are, `days` from now. Goals don't all wake in the same minute. */
export function morning(now: number, days: number, tz: string, id = ""): number {
  const t = now + days * DAY;
  const p = parts(t, tz);
  const minute = [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 25;
  return t - (Number(p.hour) - MORNING) * 3_600_000 - (Number(p.minute) - minute) * 60_000;
}

/** The first morning of next month. */
export function nextMonth(now: number, tz: string, id = ""): number {
  let days = 1;
  while (monthOf(now + days * DAY, tz) === monthOf(now, tz)) days++;
  return morning(now, days, tz, id);
}

const inMonth = (g: Goal, now: number): Goal => ((m) => (m === g.month ? g : { ...g, month: m, spent: 0 }))(monthOf(now, g.tz));
export const leftOf = (g: Goal, now = Date.now()) => ((x) => x.cap - x.spent)(inMonth(g, now));

/** Set the next alarm. The one before it no longer counts. */
const wake = (g: Goal, next: number): Goal => ({ ...g, next, busy: undefined, turn: g.turn + 1 });
const usual = (g: Goal, now: number) => morning(now, g.every === "day" ? 1 : 7, g.tz, g.id);

export function begin(id: string, x: { goal: string; way: Way; cap: number; tz: string; said?: string }, now: number): Goal {
  return { ...x.way, id, goal: x.goal, made: now, tz: x.tz, cap: x.cap, month: monthOf(now, x.tz), spent: 0, total: 0, state: "on", answer: "", sources: [], next: now, turn: 1, misses: 0, said: x.said ? [{ at: now, text: x.said }] : [], did: [] };
}

/** The alarm went off: take the check, or say why there's none to do. */
export function take(goal: Goal, turn: number, now: number): Goal | null {
  if (goal.state !== "on" || goal.turn !== turn || goal.busy) return null;
  const g = inMonth(goal, now);
  if (leftOf(g, now) < LEAST) return { ...wake(g, nextMonth(now, g.tz, g.id)), why: "limit" };
  return { ...g, why: undefined, busy: now };
}

export type Result =
  | { ok: true; cost: number; answer: string; sources: Source[]; news: string; need?: Omit<Need, "at">; finished?: string; next?: string }
  | { ok: false; cost: number; said: string };

const MOST_DID = 60;

/** Write down what a check came to. What it cost counts even if you changed the goal meanwhile. */
export function record(goal: Goal, turn: number, r: Result, now: number, id: string): Goal {
  const mine = goal.turn === turn;
  let g = inMonth(goal, now);
  g = { ...g, spent: g.spent + r.cost, total: g.total + r.cost };
  const did = (found: Did["found"], text: string) => [{ id, at: now, found, text, cost: r.cost }, ...g.did].slice(0, MOST_DID);
  if (!r.ok) {
    g = { ...g, did: did("trouble", r.said), misses: g.misses + 1 };
    if (!mine) return g;
    if (g.misses >= MISSES) return { ...g, state: "paused", why: "trouble", busy: undefined };
    return wake(g, usual(g, now));
  }
  g = { ...g, did: did(r.news ? "changed" : "same", r.news), misses: 0, checked: now, sources: r.sources, answer: r.answer, ...(r.news || !g.answer ? { at: now } : {}) };
  // You may have said something while it looked. It hasn't seen that yet, so what it asks may be out of date.
  if (mine && !goal.said.some((s) => s.at > (goal.busy ?? 0))) g = { ...g, need: r.need && { ...r.need, at: now } };
  if (!mine) return g;
  if (r.finished) return { ...g, state: "done", busy: undefined, need: undefined, did: g.did.map((d, i) => (i ? d : { ...d, found: "changed" as const, text: r.finished! })), at: now };
  const soonest = usual(g, now);
  // It may say nothing can change before some date. Then there's nothing to pay for until then.
  const later = r.next && /^\d{4}-\d{2}-\d{2}$/.test(r.next) ? morning(Date.parse(`${r.next}T17:00:00Z`), 0, g.tz, g.id) : 0;
  return wake(g, later > soonest ? Math.min(later, now + 31 * DAY) : soonest);
}

export type Order =
  | { do: "say"; text: string }
  | { do: "cap"; cap: number }
  | { do: "every"; every: Every }
  | { do: "pause" | "go" | "check" | "done" };

/** Something you told it. The alarm must be set again when `turn` goes up. */
export function obey(goal: Goal, o: Order, now: number): Goal {
  const g = inMonth(goal, now);
  switch (o.do) {
    case "say":
      return { ...g, need: undefined, said: [...g.said, { at: now, text: o.text }].slice(-20) };
    case "cap": {
      const more = { ...g, cap: o.cap };
      return g.state === "on" && g.why === "limit" && leftOf(more, now) >= LEAST ? { ...wake(more, now), why: undefined } : more;
    }
    case "every": {
      const x = { ...g, every: o.every };
      return g.state === "on" && !g.busy && g.why !== "limit" && o.every !== g.every ? wake(x, usual(x, now)) : x;
    }
    case "pause":
      return { ...g, state: "paused", why: undefined, busy: undefined, turn: g.turn + 1 };
    case "done":
      return { ...g, state: "done", why: undefined, busy: undefined, need: undefined, turn: g.turn + 1 };
    case "go":
      return g.state === "on" ? g : { ...wake(g, now), state: "on", why: undefined, misses: 0 };
    case "check":
      return g.state !== "on" || (g.busy && !asleep(g, now)) ? g : wake(g, now);
  }
}

/** A check that died with its server. */
export const revive = (g: Goal, now: number, id: string): Goal => (g.busy ? record(g, g.turn, { ok: false, cost: 0, said: "The server lost this check partway." }, now, id) : wake(g, now));

const date = (at: number, tz: string) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
/** "today", "tomorrow" or "Jan 12". */
export function dayName(at: number, now = Date.now(), tz?: string): string {
  const z = tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const d = date(at, z);
  return d === date(now, z) ? "today" : d === date(now + DAY, z) ? "tomorrow" : d === date(now - DAY, z) ? "yesterday" : d;
}

/** One line on where a goal is. */
export function whereGoal(g: Goal, now = Date.now()): string {
  if (g.state === "done") return "Finished";
  if (g.state === "paused") return g.why === "trouble" ? "Stopped: the last three checks failed" : "Paused";
  if (g.why === "limit") return `Reached $${g.cap} this month. Starts again ${dayName(g.next, now)}`;
  if (checking(g, now)) return g.did.length ? "Checking now" : "Taking a first look";
  return `Next check ${dayName(g.next, now)}`;
}

/** Needs you first, then what changed last. */
export const sortGoals = (list: Goal[]) => [...list].sort((a, b) => Number(!!b.need) - Number(!!a.need) || (b.at ?? b.made) - (a.at ?? a.made));
export const spentThisMonth = (list: Goal[], now = Date.now()) => list.reduce((n, g) => n + (monthOf(now, g.tz) === g.month ? g.spent : 0), 0);

// What Claude writes, and what a browser asks for, checked before any of it is used.

const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const obj = (x: unknown) => (x && typeof x === "object" ? x : {}) as Record<string, unknown>;

export function readWay(x: unknown): Way | null {
  const b = obj(x);
  const [name, watch, tell, ask, limit] = [str(b.name, 50), str(b.watch, 300), str(b.tell, 300), str(b.ask, 200), str(b.limit, 240)];
  if (!name || !watch || !tell) return null;
  return { name, watch, tell, every: b.every === "week" ? "week" : "day", ...(ask ? { ask } : {}), ...(limit ? { limit } : {}) };
}

/** The plan in Claude's answer, or null if there isn't one that works. */
export function wayIn(text: string): Way | null {
  try {
    return readWay(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
  } catch {
    return null;
  }
}

const tag = (text: string, name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i").exec(text)?.[1].trim() ?? "";
const NOTHING = /^(?:none|nothing(?: new)?|no change|n\/a)?[.!]?$/i;

/** What a check says: where things stand, what's new, and what it needs from you. Null if it doesn't say where things stand. */
export function readCheck(text: string): { answer: string; news: string; need?: { title: string; text: string; choices: string[] }; finished: string; next: string } | null {
  const answer = tag(text, "now");
  if (!answer) return null;
  const news = tag(text, "new");
  const title = tag(text, "ask").slice(0, 120);
  const choices = tag(text, "choices").split("\n").map((c) => c.replace(/^[-*\d.)\s]+/, "").trim().slice(0, 40)).filter(Boolean).slice(0, 3);
  return {
    answer,
    news: NOTHING.test(news) ? "" : news,
    ...(title && !NOTHING.test(title) ? { need: { title, text: tag(text, "why").slice(0, 600), choices } } : {}),
    finished: NOTHING.test(tag(text, "done")) ? "" : tag(text, "done"),
    next: tag(text, "next").slice(0, 10),
  };
}

export const ID = /^[a-z0-9]{6,40}$/i;
const capOf = (x: unknown) => (CAPS.includes(x as number) ? (x as number) : null);

export function readStart(x: unknown): { id: string; goal: string; way: Way; cap: number; tz: string; said?: string } | null {
  const b = obj(x);
  const [id, goal, way, cap, said] = [str(b.id, 40), str(b.goal, GOAL_WORDS), readWay(b.way), capOf(b.cap), str(b.said, SAY_WORDS)];
  return ID.test(id) && goal && way && cap ? { id, goal, way, cap, tz: zone(b.tz), ...(said ? { said } : {}) } : null;
}

export function readOrder(x: unknown): Order | null {
  const b = obj(x);
  if (b.do === "say") return ((text) => (text ? { do: "say" as const, text } : null))(str(b.text, SAY_WORDS));
  if (b.do === "cap") return ((cap) => (cap ? { do: "cap" as const, cap } : null))(capOf(b.cap));
  if (b.do === "every") return b.every === "day" || b.every === "week" ? { do: "every", every: b.every } : null;
  return b.do === "pause" || b.do === "go" || b.do === "check" || b.do === "done" ? { do: b.do } : null;
}
