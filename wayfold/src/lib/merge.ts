import { AGENTS, MODELS, type AgentId } from "./crew";
import type { Chat, Msg } from "./store";
import type { Kept } from "./kept";
import { further, type TripStop } from "./trips";
import type { You } from "./you";

// How two copies of the same chat become one. Every save goes through here, so two open
// windows add to each other's work instead of replacing it.

/** Finished beats still arriving, which beats a copy that was cut off when the app closed. */
const rank = (m: Msg) => (m.partial ? 0 : m.streaming ? 1 : 2);
const size = (m: Msg) => m.content.length + (m.council ?? []).reduce((n, p) => n + p.content.length, m.verdict?.content.length ?? 0);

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

const known = (who: unknown): who is AgentId => typeof who === "string" && Object.hasOwn(AGENTS, who);

function mendTrip({ trip }: Msg): Partial<Msg> {
  if (!trip) return {};
  const list: unknown = trip.stops;
  if (Array.isArray(list) && list.every((s: TripStop) => isObj(s) && known(s.who) && typeof s.task === "string")) return {};
  const stops = (Array.isArray(list) ? (list as TripStop[]) : []).filter(isObj).map((s) => ({ ...s, who: known(s.who) ? s.who : ("blip" as const), task: typeof s.task === "string" ? s.task : "" }) as TripStop);
  return { trip: { ...trip, stops } };
}

function mendTakes({ council }: Msg): Partial<Msg> {
  if (!council) return {};
  const list: unknown = council;
  if (!Array.isArray(list)) return { council: undefined };
  const good = council.filter((p) => isObj(p) && known(p.agentId) && typeof p.content === "string");
  return good.length === council.length ? {} : { council: good };
}

/** The same for a kept question. */
export function mendKept(k: Kept): Kept {
  const updates = Array.isArray(k.updates) ? k.updates.filter((u) => isObj(u) && typeof u.body === "string") : [];
  const ok = Array.isArray(k.updates) && updates.length === k.updates.length && Array.isArray(k.sources) && typeof k.question === "string" && typeof k.answer === "string";
  if (ok) return k;
  return { ...k, updates, sources: Array.isArray(k.sources) ? k.sources : [], question: typeof k.question === "string" ? k.question : "A question you kept", answer: typeof k.answer === "string" ? k.answer : "" };
}

/**
 * Fill in what a damaged or half-written record is missing, so one bad chat can't take the app down.
 * The same object when nothing's wrong, and no new date: a repair isn't a change you made.
 */
export function mend(c: Chat): Chat {
  const list: unknown = c.messages;
  const messages = Array.isArray(list) ? (list as Msg[]) : [];
  const agentId = Object.hasOwn(AGENTS, c.agentId ?? "") ? c.agentId : "blip";
  const model = Object.hasOwn(MODELS, c.model ?? "") ? c.model : AGENTS[agentId].model;
  const fixed = messages.flatMap((m): Msg[] => {
    if (!m || typeof m.id !== "string") return [];
    const bad = {
      ...(typeof m.content === "string" ? {} : { content: "" }),
      ...(m.agentId && !Object.hasOwn(AGENTS, m.agentId) ? { agentId: undefined } : {}),
      ...mendTrip(m),
      ...mendTakes(m),
      ...(m.sources && !Array.isArray(m.sources) ? { sources: undefined } : {}),
      ...(m.files && !Array.isArray(m.files) ? { files: undefined } : {}),
    };
    return [Object.keys(bad).length ? { ...m, ...bad } : m];
  });
  const same = list === messages && fixed.length === messages.length && fixed.every((m, i) => m === messages[i]);
  if (same && agentId === c.agentId && model === c.model && typeof c.title === "string") return c;
  return { ...c, title: typeof c.title === "string" ? c.title : "Chat", agentId, model, messages: same ? messages : fixed };
}

/** A reload mid-reply leaves a half-written message: show it as finished, but remember it was cut off. */
export function settle(c: Chat): Chat {
  if (!c.messages.some((m) => m.streaming)) return c;
  return {
    ...c,
    messages: c.messages.map((m) =>
      m.streaming ? { ...m, streaming: false, partial: true, status: undefined, council: m.council?.map((p) => ({ ...p, done: true })), ...(m.verdict ? { verdict: { ...m.verdict, done: true } } : {}) } : m,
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
