"use client";

import { AGENTS, MODELS } from "./crew";
import type { Kept } from "./kept";
import { absorbChat, absorbKept, join, lastTouched, mergeChat, mergeKept, mend, mendKept, planImport, settle, stampChat, stampKept, type Backup } from "./merge";
import type { Chat } from "./store";

// Where chats and kept questions live: IndexedDB, one record each.
// - A save reads the stored copy and merges into it, so two windows can't erase each other's work.
// - Deleting leaves a marker, so a window that still holds the chat can't bring it back by accident.
// - A save that fails keeps its place in line and shows up in `status`. Nothing is dropped quietly.

const DB = "wayfold";
const OLD = { chats: "wf_chats_v1", kept: "wf_kept_v1" } as const; // localStorage, before this
const GAP = 400; // ms between saves while a reply streams in
const YEAR = 365 * 24 * 60 * 60 * 1000;

type Name = "chats" | "kept";
export type Marks = { gone: Record<string, number>; back: Record<string, number> };
type News = { name: Name; put: string[]; gone: string[] };
/** off: this browser won't store anything. full: no room, newest changes unsaved. low: nearly full. */
export type Status = "ok" | "low" | "full" | "off";

/* ---------- database ---------- */

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The browser's storage didn't answer.")), 5000);
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("chats", { keyPath: "id" });
      req.result.createObjectStore("kept", { keyPath: "id" });
      req.result.createObjectStore("gone"); // "chats:<id>" -> when it was deleted, "back:chats:<id>" -> when that was undone
      req.result.createObjectStore("meta");
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      const db = req.result;
      const forget = () => {
        if (opening === p) opening = null;
      };
      db.onclose = forget; // iOS can drop the connection while the app is in the background
      db.onversionchange = () => {
        db.close();
        forget();
      };
      resolve(db);
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error);
    };
  });
  opening = p;
  p.catch(() => {
    if (opening === p) opening = null;
  });
  return p;
}

const ask = <T,>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** Run `work` in one transaction: all of it is stored, or none of it. */
async function tx<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => Promise<T>): Promise<T> {
  let t: IDBTransaction;
  try {
    t = (await open()).transaction(["chats", "kept", "gone", "meta"], mode);
  } catch {
    opening = null; // the connection died: open a fresh one, once
    t = (await open()).transaction(["chats", "kept", "gone", "meta"], mode);
  }
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error ?? new Error("The save was cancelled."));
  });
  done.catch(() => {});
  let out: T;
  try {
    out = await work(t);
  } catch (e) {
    try {
      t.abort();
    } catch {
      // already over
    }
    throw t.error ?? e;
  }
  await done;
  return out;
}

/* ---------- status ---------- */

let status: Status = "ok";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
export const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const getStatus = () => status;
function setStatus(s: Status) {
  if (s === status) return;
  status = s;
  emit();
}

function failed(e: unknown) {
  console.error("Wayfold couldn't save", e);
  setStatus((e as DOMException | null)?.name === "QuotaExceededError" ? "full" : "off");
}

let measured = 0;
async function measure() {
  if (Date.now() - measured < 60_000) return;
  measured = Date.now();
  const e = await navigator.storage?.estimate?.().catch(() => null);
  if (!e?.quota || (status !== "ok" && status !== "low")) return;
  setStatus((e.usage ?? 0) / e.quota > 0.9 ? "low" : "ok");
}

/* ---------- lists ---------- */

type Item = { id: string };
type Rules<T> = { merge: (saved: T, mine: T) => T; absorb: (saved: T, mine: T | undefined, unsaved: boolean) => T; stamp: (before: T, now: T) => T; mend?: (x: T) => T };

class Shelf<T extends Item> {
  list: T[] = [];
  private stored = new Map<string, T>(); // the exact objects already in the database
  private back = new Set<string>(); // deleted ones to bring back on the next save
  private leaving = new Set<string>(); // being deleted: a save that is just finishing mustn't re-add them
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> | null = null;
  private last = 0;

  constructor(
    readonly name: Name,
    private rules: Rules<T>,
  ) {}

  get = (id: string) => this.list.find((x) => x.id === id);
  getList = () => this.list;
  private unsaved = () => this.list.filter((x) => this.stored.get(x.id) !== x);

  set = (fn: (list: T[]) => T[]) => {
    const before = new Map(this.list.map((x) => [x.id, x]));
    this.list = fn(this.list).map((x) => {
      const was = before.get(x.id);
      return was && was !== x ? this.rules.stamp(was, x) : x;
    });
    emit();
    this.schedule();
  };

  private schedule() {
    if (this.timer || !this.unsaved().length) return;
    this.timer = setTimeout(() => void this.save(), Math.max(0, this.last + GAP - Date.now()));
  }

  /** Save whatever changed. One save at a time; changes made meanwhile go in the next one. */
  save = async (): Promise<void> => {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.saving) {
      await this.saving;
      return this.save();
    }
    const work = this.unsaved();
    if (!work.length) return;
    this.last = Date.now();
    this.saving = this.write(work);
    await this.saving;
    this.saving = null;
    if (status === "ok" || status === "low") this.schedule(); // after a failure, wait for the next change
  };

  private async write(work: T[]) {
    const wrote = new Map<string, T>();
    const gone: string[] = [];
    const back = work.filter((x) => this.back.has(x.id)).map((x) => x.id);
    try {
      await tx("readwrite", async (t) => {
        const box = t.objectStore(this.name);
        const bin = t.objectStore("gone");
        for (const item of work) {
          const key = `${this.name}:${item.id}`;
          if (back.includes(item.id)) {
            bin.delete(key);
            bin.put(Date.now(), `back:${key}`); // so other devices bring it back too
          }
          if (await ask(bin.get(key))) {
            gone.push(item.id);
            continue;
          }
          const saved = (await ask(box.get(item.id))) as T | undefined;
          const next = saved ? this.rules.merge(this.rules.mend?.(saved) ?? saved, item) : item;
          wrote.set(item.id, next);
          await ask(box.put(next));
        }
      });
    } catch (e) {
      failed(e);
      return;
    }
    if (status === "full" || status === "off") setStatus("ok");
    back.forEach((id) => this.back.delete(id));
    work.forEach((x) => wrote.has(x.id) && this.stored.set(x.id, x));
    if (gone.length) this.drop(gone);
    this.take([...wrote.values()]);
    if (wrote.size) tell({ name: this.name, put: [...wrote.keys()], gone: [] });
    void measure();
  }

  /** Show stored copies here, keeping any changes this window hasn't saved yet. */
  take(saved: T[]) {
    if (!saved.length) return;
    const next = new Map(this.list.map((x) => [x.id, x]));
    for (const s of saved) {
      if (this.leaving.has(s.id)) continue;
      const mine = next.get(s.id);
      if (mine === s) continue;
      const unsaved = !!mine && this.stored.get(s.id) !== mine;
      const now = this.rules.absorb(s, mine, unsaved);
      if (!unsaved) this.stored.set(s.id, now);
      next.set(s.id, now);
    }
    this.list = [...next.values()];
    emit();
  }

  drop(ids: string[]) {
    ids.forEach((id) => this.stored.delete(id));
    if (!this.list.some((x) => ids.includes(x.id))) return;
    this.list = this.list.filter((x) => !ids.includes(x.id));
    emit();
  }

  /** Delete one. Returns it, so `restore` can undo. */
  remove = (id: string): T | undefined => {
    const item = this.get(id);
    this.back.delete(id);
    this.leaving.add(id);
    this.drop([id]);
    dropOld(this.name, id);
    void tx("readwrite", async (t) => {
      t.objectStore(this.name).delete(id);
      t.objectStore("gone").delete(`back:${this.name}:${id}`);
      await ask(t.objectStore("gone").put(Date.now(), `${this.name}:${id}`));
    }).finally(() => this.leaving.delete(id)).then(() => {
      tell({ name: this.name, put: [], gone: [id] });
      if (this.unsaved().length) void this.save(); // there may be room now
      else if (status === "full") setStatus("ok");
    }, failed);
    return item;
  };

  /** Bring items back after a delete, or in from a backup. */
  restore = (items: T[]) => {
    items.forEach((x) => {
      this.back.add(x.id);
      this.leaving.delete(x.id);
    });
    this.set((list) => {
      const next = new Map(list.map((x) => [x.id, x]));
      // What's here now wins over a backup; the backup only fills in what's missing.
      for (const x of items) next.set(x.id, next.has(x.id) ? this.rules.merge(x, next.get(x.id)!) : x);
      return [...next.values()];
    });
  };
}

export const chats = new Shelf<Chat>("chats", { merge: mergeChat, absorb: absorbChat, stamp: stampChat, mend });
export const kept = new Shelf<Kept>("kept", { merge: mergeKept, absorb: absorbKept, stamp: stampKept, mend: mendKept });

/* ---------- other windows ---------- */

let channel: BroadcastChannel | null = null;
const tell = (n: News) => channel?.postMessage(n);

async function hear(n: News) {
  const shelf = n.name === "chats" ? chats : kept;
  shelf.drop(n.gone);
  if (!n.put.length) return;
  const items = await tx("readonly", (t) => Promise.all(n.put.map((id) => ask(t.objectStore(n.name).get(id)))));
  shelf.take(items.filter(Boolean) as never[]);
}

/** Read everything stored, and forget anything another window deleted. */
async function refresh(): Promise<number> {
  const all = await tx("readonly", async (t) => {
    const [c, k, gone, movedAt] = await Promise.all([
      ask(t.objectStore("chats").getAll() as IDBRequest<Chat[]>),
      ask(t.objectStore("kept").getAll() as IDBRequest<Kept[]>),
      ask(t.objectStore("gone").getAllKeys()),
      ask(t.objectStore("meta").get("movedAt") as IDBRequest<number | undefined>),
    ]);
    return { c, k, gone: gone.map(String), movedAt: movedAt ?? 0 };
  });
  deleted = new Set(all.gone);
  const lost = (name: Name) => all.gone.filter((g) => g.startsWith(name + ":")).map((g) => g.slice(name.length + 1));
  chats.drop(lost("chats"));
  kept.drop(lost("kept"));
  chats.take(all.c);
  kept.take(all.k);
  return all.movedAt;
}
let deleted = new Set<string>();

/* ---------- other devices (see sync.ts) ---------- */

export const flush = async () => void (await Promise.all([chats.save(), kept.save()]));

/** A note kept with the chats, such as how far syncing has come. */
export const readNote = <T,>(key: string) => tx("readonly", (t) => ask(t.objectStore("meta").get(key) as IDBRequest<T | undefined>));
export const writeNote = (key: string, value: unknown) => tx("readwrite", (t) => ask(t.objectStore("meta").put(value, key)));

/** What was deleted here, and what was brought back, with when. */
export async function marks(): Promise<Marks> {
  const [keys, times] = await tx("readonly", (t) => Promise.all([ask(t.objectStore("gone").getAllKeys()), ask(t.objectStore("gone").getAll() as IDBRequest<number[]>)]));
  const out: Marks = { gone: {}, back: {} };
  keys.map(String).forEach((k, i) => (k.startsWith("back:") ? (out.back[k.slice(5)] = times[i]) : (out.gone[k] = times[i])));
  return out;
}

/** Take in what other devices did: all of it is stored, or none. Work done here is added to, never replaced. */
export async function takeIn(items: Record<string, Chat | Kept>, theirs: Marks): Promise<void> {
  const put: Record<Name, (Chat | Kept)[]> = { chats: [], kept: [] };
  const gone: Record<Name, string[]> = { chats: [], kept: [] };
  const split = (key: string) => [key.slice(0, key.indexOf(":")) as Name, key.slice(key.indexOf(":") + 1)] as const;
  await tx("readwrite", async (t) => {
    const bin = t.objectStore("gone");
    const [keys, times] = await Promise.all([ask(bin.getAllKeys()), ask(bin.getAll() as IDBRequest<number[]>)]);
    const mark = new Map(keys.map((k, i) => [String(k), times[i]]));
    for (const [key, at] of Object.entries(theirs.back)) {
      if (!((mark.get(key) ?? at) < at)) continue;
      mark.delete(key);
      bin.delete(key);
      bin.put(at, `back:${key}`);
    }
    for (const [key, at] of Object.entries(theirs.gone)) {
      const [name, id] = split(key);
      if (mark.has(key) || (mark.get(`back:${key}`) ?? 0) >= at) continue;
      const saved = (await ask(t.objectStore(name).get(id))) as Chat | Kept | undefined;
      const touched = saved ? lastTouched(saved) : 0;
      if (touched > at) {
        bin.put(touched, `back:${key}`); // you went on with it here after it was deleted there: it stays
        continue;
      }
      t.objectStore(name).delete(id);
      bin.put(at, key);
      mark.set(key, at);
      gone[name].push(id);
    }
    for (const [key, theirsNow] of Object.entries(items)) {
      if (mark.has(key)) continue; // deleted here
      const [name, id] = split(key);
      const saved = (await ask(t.objectStore(name).get(id))) as Chat | Kept | undefined;
      const whole = (x: Chat | Kept) => (name === "kept" ? mendKept(x as Kept) : mend(x as Chat));
      const next = saved ? join(whole(theirsNow), whole(saved)) : theirsNow;
      put[name].push(next);
      await ask(t.objectStore(name).put(next));
    }
  });
  const show = <T extends Item>(shelf: Shelf<T>) => {
    if (gone[shelf.name].length) shelf.drop(gone[shelf.name]);
    shelf.take(put[shelf.name] as unknown as T[]);
    if (gone[shelf.name].length || put[shelf.name].length) tell({ name: shelf.name, put: put[shelf.name].map((x) => x.id), gone: gone[shelf.name] });
  };
  show(chats);
  show(kept);
}

/* ---------- the old storage ---------- */

function readOld<T>(name: Name): T[] {
  try {
    const list = JSON.parse(localStorage.getItem(OLD[name]) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as T[]) : [];
  } catch {
    return [];
  }
}

/** The old copy stays as a safety net, but a deleted chat has to leave it too. */
function dropOld(name: Name, id: string) {
  const list = readOld<Item>(name);
  if (!list.some((x) => x.id === id)) return;
  try {
    localStorage.setItem(OLD[name], JSON.stringify(list.filter((x) => x.id !== id)));
  } catch {
    // smaller than what was there, so this can't be for lack of room
  }
}

async function moveIn(movedAt: number) {
  const now = Date.now();
  const oldChats = planImport(readOld<Chat>("chats"), movedAt).filter((c) => !deleted.has(`chats:${c.id}`));
  const oldKept = readOld<Kept>("kept").filter((k) => (k.checkedAt ?? k.keptAt) > movedAt && !deleted.has(`kept:${k.id}`));
  const add = <T extends Item>(shelf: Shelf<T>, items: T[], merge: (a: T, b: T) => T) => {
    if (!items.length) return;
    shelf.set((list) => {
      const next = new Map(list.map((x) => [x.id, x]));
      for (const x of items) next.set(x.id, next.has(x.id) ? merge(next.get(x.id)!, x) : x);
      return [...next.values()];
    });
  };
  add(chats, oldChats.map((c) => settle(mend(c))), mergeChat);
  add(kept, oldKept.map(mendKept), mergeKept);
  await Promise.all([chats.save(), kept.save()]);
  if (getStatus() === "full" || getStatus() === "off") return; // not safely moved: try again next time
  await tx("readwrite", async (t) => {
    t.objectStore("meta").put(now, "movedAt");
    // Old delete markers have done their job once every device has had time to hear of them.
    const bin = t.objectStore("gone");
    const [keys, times] = await Promise.all([ask(bin.getAllKeys()), ask(bin.getAll() as IDBRequest<number[]>)]);
    keys.forEach((k, i) => now - times[i] > YEAR && bin.delete(k));
  });
}

/* ---------- starting up ---------- */

let started: Promise<void> | null = null;

export function start(): Promise<void> {
  started ??= (async () => {
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel("wayfold");
      channel.onmessage = (e: MessageEvent<News>) => void hear(e.data).catch(failed);
    }
    // Phones can close an app in the background without warning: save on the way out, catch up on the way in.
    const flush = () => void Promise.all([chats.save(), kept.save()]);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
      else void refresh().catch(failed);
    });
    try {
      await moveIn(await refresh());
    } catch (e) {
      failed(e);
      // Still show what the old storage has, so the app doesn't look empty.
      chats.take(readOld<Chat>("chats"));
      kept.take(readOld<Kept>("kept"));
    }
    // Ask the browser not to clear this under pressure. Firefox interrupts with a prompt, so skip it there.
    if (!/firefox/i.test(navigator.userAgent)) void navigator.storage?.persist?.().catch(() => false);
  })();
  return started;
}

/* ---------- backups ---------- */

export function makeBackup(): Backup {
  return { app: "wayfold", version: 1, savedAt: Date.now(), chats: chats.list.map(settle), kept: kept.list };
}

/** Add what a backup has that this device doesn't. Nothing here is replaced or removed. */
export function restoreBackup(b: Backup): { chats: number; kept: number } {
  const usable = b.chats.filter(
    (c) => c.agentId in AGENTS && c.model in MODELS && c.messages.every((m) => (!m.agentId || m.agentId in AGENTS) && (m.council ?? []).every((p) => p.agentId in AGENTS)),
  );
  const added = { chats: usable.filter((c) => !chats.get(c.id)).length, kept: b.kept.filter((k) => !kept.get(k.id)).length };
  chats.restore(usable.map(settle));
  kept.restore(b.kept);
  return added;
}
