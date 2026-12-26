import type { Chat, Msg } from "./store";
import type { Kept } from "./kept";
import type { You } from "./you";

// How two copies of the same chat become one. Every save goes through here, so two open
// windows add to each other's work instead of replacing it.

/** Finished beats still arriving, which beats a copy that was cut off when the app closed. */
const rank = (m: Msg) => (m.partial ? 0 : m.streaming ? 1 : 2);
const size = (m: Msg) => m.content.length + (m.council ?? []).reduce((n, p) => n + p.content.length, m.verdict?.content.length ?? 0);

function better(saved: Msg, mine: Msg): Msg {
  const m = fuller(saved, mine);
  // Whether a message was replaced by an edit is its own question: the latest change wins.
  const last = (saved.oldAt ?? 0) > (mine.oldAt ?? 0) ? saved : mine;
  return m.old === last.old && m.oldAt === last.oldAt ? m : { ...m, old: last.old, oldAt: last.oldAt, oldAfter: last.oldAfter };
}

function fuller(saved: Msg, mine: Msg): Msg {
  if (rank(saved) !== rank(mine)) return rank(saved) > rank(mine) ? saved : mine;
  return rank(mine) < 2 && size(saved) > size(mine) ? saved : mine;
}

/** `mine` is the copy being written now: it decides the title and settings; messages are combined. */
export function mergeChat(saved: Chat, mine: Chat): Chat {
  const byId = new Map(mine.messages.map((m) => [m.id, m]));
  const messages: Msg[] = [];
  const used = new Set<string>();
  // Walk the saved order; messages only `mine` has follow the last one both copies share.
  for (const s of saved.messages) {
    const m = byId.get(s.id);
    messages.push(m ? better(s, m) : s);
    used.add(s.id);
  }
  for (const m of mine.messages) if (!used.has(m.id)) messages.push(m);
  return { ...mine, updatedAt: Math.max(saved.updatedAt, mine.updatedAt), messages };
}

export function mergeKept(saved: Kept, mine: Kept): Kept {
  const have = new Set(mine.updates.map((u) => u.id));
  const updates = [...mine.updates, ...saved.updates.filter((u) => !have.has(u.id))].sort((a, b) => b.at - a.at);
  const checkedAt = Math.max(saved.checkedAt ?? 0, mine.checkedAt ?? 0) || undefined;
  return { ...mine, checkedAt, updates };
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
  const settled = settle(saved); // a reply arriving in another window isn't live in this one
  if (!mine) return settled;
  const merged = mergeChat(settled, mine);
  return unsaved ? merged : { ...settled, updatedAt: merged.updatedAt, messages: merged.messages };
}

export function absorbKept(saved: Kept, mine: Kept | undefined, unsaved: boolean): Kept {
  return mine && unsaved ? mergeKept(saved, mine) : saved;
}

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
