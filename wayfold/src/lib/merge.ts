import { AGENTS, MODELS, type AgentId } from "./crew";
import type { Chat, Msg } from "./store";
import type { Kept, KeptUpdate, Source } from "./kept";
import { DEFAULT_CAP, away, further, type Trip, type TripStop } from "./trips";
import type { AppFile, Build, Did } from "./work";
import type { You } from "./you";

// How two copies of the same chat become one. Every save goes through here, so two open
// windows add to each other's work instead of replacing it.

/** Finished beats still arriving, which beats a copy that was cut off when the app closed. */
const rank = (m: Msg) => (m.partial ? 0 : m.streaming ? 1 : 2);
const long = (texts: { content?: string; text?: string }[] = []) => texts.reduce((n, x) => n + (x.content ?? x.text ?? "").length, 0);
// Steps come first: they only ever add up, while the words of a build move into them and its files can get shorter.
const size = (m: Msg) => (m.did?.length ?? 0) * 1_000_000 + m.content.length + long(m.council) + (m.verdict?.content.length ?? 0) + long(m.build?.files);

/** Which copy decides when nothing else does. */
type Tie = "saved" | "mine";

function better(saved: Msg, mine: Msg, tie: Tie): Msg {
  const m = fuller(saved, mine, tie);
  // Whether a message was replaced by an edit is its own question: the latest change wins.
  const last = (saved.oldAt ?? 0) > (mine.oldAt ?? 0) ? saved : mine;
  return m.old === last.old && m.oldAt === last.oldAt ? m : { ...m, old: last.old, oldAt: last.oldAt, oldAfter: last.oldAfter };
}

function fuller(saved: Msg, mine: Msg, tie: Tie): Msg {
  if (rank(saved) !== rank(mine)) return rank(saved) > rank(mine) ? saved : mine;
  // A trip moves on by itself, so the copy that is further along is the newer one.
  const ahead = saved.trip && mine.trip ? further(saved.trip, mine.trip) : 0;
  if (ahead) return ahead > 0 ? saved : mine;
  const [s, m] = [size(saved), size(mine)];
  if (rank(mine) < 2) return s === m ? (tie === "saved" ? saved : mine) : s > m ? saved : mine;
  if (!saved.verdict !== !mine.verdict) return saved.verdict ? saved : mine; // it came later, and is never taken away
  if (tie === "mine") return mine;
  if ((saved.at ?? 0) !== (mine.at ?? 0)) return (saved.at ?? 0) > (mine.at ?? 0) ? saved : mine;
  if (s !== m) return s > m ? saved : mine;
  return saved.remember && !mine.remember ? mine : saved; // an offer to remember goes away once you answer it
}

/**
 * One chat from two copies. Messages are combined. The title and settings come from the copy where
 * they changed last; without a date to go by, from `mine`, the copy being written now, unless `tie` says otherwise.
 */
export function mergeChat(saved: Chat, mine: Chat, tie: Tie = "mine"): Chat {
  const byId = new Map(mine.messages.map((m) => [m.id, m]));
  const messages: Msg[] = [];
  const used = new Set<string>();
  // Walk the saved order; messages only `mine` has follow the last one both copies share.
  for (const s of saved.messages ?? []) {
    const m = byId.get(s.id);
    messages.push(m ? better(s, m, tie) : s);
    used.add(s.id);
  }
  for (const m of mine.messages) if (!used.has(m.id)) messages.push(m);
  return { ...latest(saved, mine, tie), updatedAt: Math.max(saved.updatedAt, mine.updatedAt), messages };
}

function latest<T extends { setAt?: number }>(saved: T, mine: T, tie: Tie): T {
  const [s, m] = [saved.setAt ?? 0, mine.setAt ?? 0];
  return s === m ? (tie === "saved" ? saved : mine) : s > m ? saved : mine;
}

const SETTINGS = ["title", "agentId", "model", "skillId", "autoPick", "think", "pinned"] as const;
/** Note the time when a change touched the title or a setting. */
export const stampChat = (before: Chat, now: Chat): Chat => (now.setAt === before.setAt && SETTINGS.some((k) => (before[k] || undefined) !== (now[k] || undefined)) ? { ...now, setAt: Date.now() } : now);
export const stampKept = (before: Kept, now: Kept): Kept => (now.setAt === before.setAt && before.question !== now.question ? { ...now, setAt: Date.now() } : now);

export function mergeKept(saved: Kept, mine: Kept, tie: Tie = "mine"): Kept {
  const have = new Set(mine.updates.map((u) => u.id));
  const updates = [...mine.updates, ...(saved.updates ?? []).filter((u) => !have.has(u.id))].sort((a, b) => b.at - a.at);
  const checkedAt = Math.max(saved.checkedAt ?? 0, mine.checkedAt ?? 0) || undefined;
  return { ...latest(saved, mine, tie), checkedAt, updates };
}

/* ---------- repairs ---------- */

const known = (who: unknown): who is AgentId => typeof who === "string" && Object.hasOwn(AGENTS, who);
const text = (x: unknown) => (typeof x === "string" ? x : undefined);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
function one<const T extends string>(x: unknown, ...kinds: T[]): T | undefined {
  return kinds.find((k) => k === x);
}
/** The good ones in a list, and the list itself when they all are. */
function only<T>(list: unknown, good: (x: Record<string, unknown>) => boolean): T[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const ok = list.filter((x) => isObj(x) && good(x));
  return ok.length === list.length ? list : ok;
}
const maybeText = (x: unknown) => x === undefined || typeof x === "string";
const sources = (list: unknown) => only<Source>(list, (s) => typeof s.url === "string" && typeof s.title === "string" && maybeText(s.quote));
/** Whether every entry is a good one. */
const each = (list: unknown, good: (x: Record<string, unknown>) => boolean) => Array.isArray(list) && list.every((x) => isObj(x) && good(x));

/** What each kind of step needs before a screen can show it. */
const STEPS: Record<Did["k"], (d: Record<string, unknown>) => boolean> = {
  thought: (d) => num(d.ms) !== undefined,
  said: (d) => typeof d.text === "string",
  search: (d) => typeof d.q === "string" && num(d.found) !== undefined && each(d.pages, (p) => typeof p.url === "string" && typeof p.title === "string"),
  wrote: (d) => typeof d.path === "string" && num(d.lines) !== undefined && maybeText(d.bad),
  edited: (d) => typeof d.path === "string" && num(d.add) !== undefined && num(d.del) !== undefined && typeof d.diff === "string" && maybeText(d.bad),
  missed: (d) => typeof d.path === "string",
  read: (d) => typeof d.path === "string" && (d.version === undefined || num(d.version) !== undefined),
  ran: (d) => typeof d.ok === "boolean" && each(d.tried, (t) => typeof t.say === "string" && typeof t.ok === "boolean") && maybeText(d.problem) && maybeText(d.detail),
};
const steps = (list: unknown) => only<Did>(list, (d) => num(d.at) !== undefined && Object.hasOwn(STEPS, String(d.k)) && STEPS[d.k as Did["k"]](d));

function mendBuild(b: unknown): Build | undefined {
  const files = isObj(b) ? only<AppFile>(b.files, (f) => typeof f.path === "string" && typeof f.text === "string") : undefined;
  return files && right(b as Build, { files, rough: (b as Build).rough === true || undefined });
}

/** With these fields put right. The same object when they already were. */
function right<T extends object>(was: T, now: Partial<T>): T {
  return (Object.keys(now) as (keyof T)[]).some((k) => was[k] !== now[k]) ? { ...was, ...now } : was;
}

function mendTrip(t: unknown): Trip | undefined {
  if (!isObj(t)) return undefined;
  const trip = t as Trip;
  const had = only<TripStop>(trip.stops, () => true) ?? [];
  const fixed = had.map((s, i) =>
    right(s, {
      id: text(s.id) ?? `stop-${i}`,
      who: known(s.who) ? s.who : "blip",
      task: text(s.task) ?? "",
      state: one(s.state, "going", "done", "cut"),
      text: text(s.text),
      status: text(s.status),
      sources: sources(s.sources),
      redo: isObj(s.redo) && typeof s.redo.note === "string" && typeof s.redo.text === "string" ? s.redo : undefined,
    }),
  );
  const [paid, now, leg] = [num(trip.paid) ?? 0, num(trip.now) ?? 0, num(trip.leg) ?? 1];
  // One under way that lost its place is followed again from where it set off, which adds up what it spent since then again.
  const before = num(trip.read) === undefined && away(trip) && trip.run && !trip.held ? (num(trip.from) ?? (leg === 1 ? 0 : undefined)) : undefined;
  return right(trip, {
    name: text(trip.name) ?? "",
    goal: text(trip.goal) ?? "",
    stops: fixed.every((s, i) => s === had[i]) ? had : fixed,
    cap: num(trip.cap) ?? DEFAULT_CAP,
    paid: before ?? paid,
    now: before === undefined ? now : 0,
    from: num(trip.from),
    leg,
    read: num(trip.read) ?? 0,
    at: num(trip.at) ?? 0,
    state: one(trip.state, "plan", "going", "paused", "done", "stopped") ?? "stopped",
    why: one(trip.why, "limit", "trouble"),
    said: text(trip.said),
  });
}

const mendMsg = (m: Msg): Msg =>
  right(m, {
    content: text(m.content) ?? "",
    agentId: known(m.agentId) ? m.agentId : undefined,
    cost: num(m.cost),
    note: text(m.note),
    error: text(m.error),
    thinking: text(m.thinking),
    remember: text(m.remember),
    trip: mendTrip(m.trip),
    council: only(m.council, (p) => known(p.agentId) && typeof p.content === "string"),
    verdict: isObj(m.verdict) && typeof m.verdict.content === "string" ? m.verdict : undefined,
    sources: sources(m.sources),
    did: steps(m.did),
    took: num(m.took),
    build: mendBuild(m.build),
    files: only(m.files, (f) => typeof f.id === "string" && typeof f.name === "string"),
    marks: Array.isArray(m.marks) && m.marks.every(Array.isArray) ? m.marks : undefined,
  });

/** The same for a kept question. */
export function mendKept(k: Kept): Kept {
  const had = only<KeptUpdate>(k.updates, (u) => typeof u.body === "string") ?? [];
  const updates = had.map((u) => right(u, { sources: sources(u.sources) ?? [] }));
  return right(k, {
    updates: updates.every((u, i) => u === had[i]) ? had : updates,
    sources: sources(k.sources) ?? [],
    question: text(k.question) ?? "A question you kept",
    answer: text(k.answer) ?? "",
  });
}

/**
 * Fill in what a damaged or half-written record is missing, so one bad chat can't take the app down.
 * The same object when nothing's wrong, and no new date: a repair isn't a change you made.
 */
export function mend(c: Chat): Chat {
  const had = only<Msg>(c.messages, (m) => typeof m.id === "string") ?? [];
  const fixed = had.map(mendMsg);
  const agentId = known(c.agentId) ? c.agentId : "blip";
  return right(c, {
    title: text(c.title) ?? "Chat",
    agentId,
    model: Object.hasOwn(MODELS, c.model ?? "") ? c.model : AGENTS[agentId].model,
    messages: fixed.every((m, i) => m === had[i]) ? had : fixed,
  });
}

/** A reload mid-reply leaves a half-written message: show it as finished, but remember it was cut off, and what it built too. */
export function settle(c: Chat): Chat {
  if (!c.messages.some((m) => m.streaming)) return c;
  return {
    ...c,
    messages: c.messages.map((m) =>
      m.streaming ? { ...m, streaming: false, partial: true, status: undefined, council: m.council?.map((p) => ({ ...p, done: true })), ...(m.verdict ? { verdict: { ...m.verdict, done: true } } : {}), ...(m.build ? { build: { ...m.build, rough: true } } : {}) } : m,
    ),
  };
}

/**
 * Take in the stored copy of a chat this window may also hold. `unsaved` means this window has
 * changes of its own, so its title and settings stand; otherwise the stored ones are newer.
 */
export function absorbChat(saved: Chat, mine: Chat | undefined, unsaved: boolean): Chat {
  const settled = settle(mend(saved)); // a reply arriving in another window isn't live in this one
  if (!mine) return settled;
  return mergeChat(settled, mine, unsaved ? "mine" : "saved");
}

export function absorbKept(saved: Kept, mine: Kept | undefined, unsaved: boolean): Kept {
  const s = mendKept(saved);
  return mine && unsaved ? mergeKept(s, mine) : s;
}

/** One from two devices' copies. `saved` is the shared one: its order and, on a tie, its contents stand, so every device ends up the same. */
export function join<T extends Chat | Kept>(saved: T, mine: T): T {
  return ("messages" in saved ? mergeChat(saved, mine as Chat, "saved") : mergeKept(saved as Kept, mine as Kept, "saved")) as T;
}

export const lastTouched = (x: Chat | Kept): number => ("messages" in x ? Math.max(x.updatedAt, x.setAt ?? 0) : Math.max(x.keptAt, x.checkedAt ?? 0, x.setAt ?? 0));

/** Which chats to bring over from the old storage: all of them the first time, later only ones changed since. */
export function planImport<T extends { updatedAt: number }>(old: T[], movedAt: number): T[] {
  return old.filter((c) => c.updatedAt > movedAt);
}

export type Backup = { app: "wayfold"; version: 1; savedAt: number; chats: Chat[]; kept: Kept[]; files?: Record<string, string>; you?: You };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isChat = (x: unknown): x is Chat =>
  isObj(x) &&
  typeof x.id === "string" &&
  typeof x.rootId === "string" &&
  typeof x.title === "string" &&
  typeof x.updatedAt === "number" &&
  typeof x.createdAt === "number" &&
  Array.isArray(x.messages) &&
  x.messages.every((m) => isObj(m) && typeof m.id === "string" && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"));
const isKept = (x: unknown): x is Kept =>
  isObj(x) && typeof x.id === "string" && typeof x.question === "string" && typeof x.answer === "string" && Array.isArray(x.updates) && Array.isArray(x.sources);

/** Null when the text isn't a Wayfold backup. Damaged entries are skipped, not fatal. */
export function readBackup(text: string): Backup | null {
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(b) || b.app !== "wayfold" || !Array.isArray(b.chats)) return null;
  return {
    app: "wayfold",
    version: 1,
    savedAt: typeof b.savedAt === "number" ? b.savedAt : 0,
    chats: b.chats.filter(isChat),
    kept: Array.isArray(b.kept) ? b.kept.filter(isKept) : [],
    files: isObj(b.files) ? Object.fromEntries(Object.entries(b.files).filter((e): e is [string, string] => typeof e[1] === "string")) : {},
    you: isObj(b.you) && typeof b.you.notes === "string" ? { name: typeof b.you.name === "string" ? b.you.name : undefined, notes: b.you.notes } : undefined,
  };
}
