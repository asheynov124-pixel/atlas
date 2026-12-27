"use client";

import { savedKey } from "./apps";
import { appData, connect, filesIn, loadHere, saveData, type Stored } from "./files";
import type { Kept } from "./kept";
import { keysOf, newCode, readCode, seal, unseal, type Bytes, type Keys } from "./locker";
import { join, lastTouched, mend, mendKept, settle } from "./merge";
import type { Chat } from "./store";
import * as vault from "./vault";
import { joinNotes, loadYou, saveYou, type You } from "./you";

// Keeps your chats the same on every device that has your sync code.
//
// On the server there is one shared record, the head: whatever changed lately, what was deleted, and a
// list of the rest. Older chats sit in packs, and photos and files each have a record of their own.
// Everything is locked before it leaves (locker.ts).
//
// - A device takes in the head, adds its own changes and saves it back, but only if nobody saved in between.
//   If somebody did, it takes theirs in and tries again. So no device can undo another's work.
// - Vercel's free plan allows 2,000 saves a month and then locks the store for 30 days. So changes go up in
//   batches, the head keeps count, and Wayfold stops well short of that.

const CODE = "wf_sync_v1"; // localStorage: this device's sync code
const LOOKS = "wf_sync_looks_v1"; // localStorage: how often it asked today
const STATE = "sync"; // in the chat database: how far this device has come

const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;
export const LIMITS = {
  rest: 15 * SECOND, // wait for this much quiet before saving
  longest: 120 * SECOND, // but not longer than this
  pause: 20 * SECOND, // when the server says that was a lot at once
  look: 5 * 60 * SECOND, // while open, look for news this often
  saves: 1800, // in 31 days
  fileSaves: 1500, // photos and files stop earlier, so words still get through
  looks: 100, // a day on each device, on its own. The button always works.
  head: 700_000, // bytes. Bigger than this and older chats move to a pack.
  record: 4_300_000, // bytes the server takes in one record
};

type Item = Chat | Kept | You | Stored; // by key: chats:<id>, kept:<id>, you:me, data:<rootId>
type Pack = { id: string; keys: string[] };
type Head = {
  v: 1;
  items: Record<string, Item>;
  gone: Record<string, number>;
  back: Record<string, number>;
  packs: Pack[];
  files: Record<string, number>; // photo or file -> when it was sent
  saves: Record<string, number>; // day -> how many
  devices: Record<string, { name: string; at: number }>;
};
/** `seen`: what the shared copy of each item looked like last time, as a short print. */
type State = { tag: string; packs: string[]; seen: Record<string, string>; files: string[]; at: number };

export type Trouble = "offline" | "locked" | "month" | "room" | "newer" | "unread" | "server" | "big";
export type Info = {
  on: boolean;
  code: string;
  busy: boolean;
  at: number; // last time everything matched
  trouble?: Trouble;
  ended?: boolean; // another device deleted the synced copy, so this one stopped
  me: string;
  devices: { id: string; name: string; at: number }[];
};

class Stop extends Error {
  constructor(readonly why: Trouble | "gone") {
    super(why);
  }
}
class Moved extends Error {}

/* ---------- what the app sees ---------- */

let info: Info = { on: false, code: "", busy: false, at: 0, me: "", devices: [] };
const listeners = new Set<() => void>();
export const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const getInfo = () => info;
function tell(change: Partial<Info>) {
  info = { ...info, ...change };
  listeners.forEach((f) => f());
}

let onYou: (y: You) => void = () => {};

/* ---------- talking to the server ---------- */

let keys: Keys | null = null;
let head: Head | null = null;
let tag = "";
let state: State | null = null;
const fresh = (): State => ({ tag: "", packs: [], seen: {}, files: [], at: 0 });

async function call(method: "GET" | "PUT" | "DELETE", name: string, init: { body?: Bytes | string; headers?: Record<string, string> } = {}, waits = 0): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/sync?space=${keys!.space}${name && `&name=${name}`}`, { method, cache: "no-store", signal: AbortSignal.timeout(60_000), ...init });
  } catch {
    throw new Stop("offline");
  }
  if (res.ok || res.status === 404) return res;
  if (res.status === 412) throw new Moved();
  if (res.status === 429 && waits < 5) {
    // Lots of photos at once, say. Let the minute pass and carry on.
    await new Promise((r) => setTimeout(r, LIMITS.pause));
    return call(method, name, init, waits + 1);
  }
  throw new Stop(res.status === 401 ? "locked" : res.status === 507 ? "month" : "server");
}

/** How often this device asked the server for something today. `add` counts one more. */
function looks(add = 0): number {
  const day = new Date().toISOString().slice(0, 10);
  try {
    const v = JSON.parse(localStorage.getItem(LOOKS) ?? "null") as { day: string; n: number } | null;
    const n = (v?.day === day ? v.n : 0) + add;
    if (add) localStorage.setItem(LOOKS, JSON.stringify({ day, n }));
    return n;
  } catch {
    return 0;
  }
}

/** One record, unlocked. Null when it isn't there. */
async function take(name: string, have = ""): Promise<{ text: string; tag: string } | "same" | null> {
  looks(1);
  const res = await call("GET", name, have ? { headers: { "x-have": have } } : {});
  if (res.status === 404) return null;
  if (res.status === 204) return "same";
  const sealed = new Uint8Array(await res.arrayBuffer().catch((): never => { throw new Stop("offline"); }));
  const text = await unseal(keys!, name, sealed).catch(() => Promise.reject(new Stop("unread")));
  return { text, tag: res.headers.get("x-tag") ?? "" };
}

async function send(name: string, sealed: Bytes, was?: string): Promise<string> {
  const res = await call("PUT", name, { body: sealed, headers: { "Content-Type": "application/octet-stream", ...(was ? { "x-was": was } : {}) } });
  return ((await res.json()) as { tag: string }).tag;
}

const throwAway = (names: string[]) => (names.length ? call("DELETE", "", { body: JSON.stringify({ names }) }).catch(() => {}) : undefined);

/** Take in the newest head. False when there is none. */
async function pull(): Promise<boolean> {
  const got = await take("head", head ? tag : "");
  if (got === "same") return true;
  if (!got) return false;
  const next = JSON.parse(got.text) as Head;
  if (next.v !== 1) throw new Stop("newer");
  head = next;
  tag = got.tag;
  return true;
}

/* ---------- comparing ---------- */

const prints = new WeakMap<object, string>();

/** A short print of what's in an item. The order its fields were written in doesn't count. */
export function printOf(x: object): string {
  const had = prints.get(x);
  if (had) return had;
  const write = (v: unknown): string => {
    if (!v || typeof v !== "object") return JSON.stringify(v) ?? "null";
    if (Array.isArray(v)) return `[${v.map(write).join()}]`;
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${write(o[k])}`).join()}}`;
  };
  const text = write(x);
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const print = (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + text.length.toString(36);
  prints.set(x, print);
  return print;
}

const isChat = (key: string) => key.startsWith("chats:");
const isMine = (key: string) => isChat(key) || key.startsWith("kept:"); // kept in the vault
const later = <T extends { at?: number }>(a: T, b: T) => ((b.at ?? 0) > (a.at ?? 0) ? b : a);
const both = (key: string, shared: Item, mine: Item): Item => (isMine(key) ? join(shared as Chat, mine as Chat) : later(shared as Stored, mine as Stored));

/** What a shared record says once repaired. What this device has is repaired too, so a damaged one isn't sent back and forth for ever. */
const said = (key: string, x: Item) => printOf(isChat(key) ? mend(x as Chat) : isMine(key) ? mendKept(x as Kept) : x);

type Local = { items: Map<string, Item>; busy: Set<string>; marks: vault.Marks };

/** Everything on this device that should be on the others. */
async function here(): Promise<Local> {
  const items = new Map<string, Item>();
  const busy = new Set<string>(); // still being answered: it goes when it's done
  const roots = new Set<string>();
  for (const c of vault.chats.getList()) {
    if (c.messages.some((m) => m.streaming)) busy.add(`chats:${c.id}`);
    items.set(`chats:${c.id}`, settle(c));
    roots.add(c.rootId);
  }
  for (const k of vault.kept.getList()) items.set(`kept:${k.id}`, k);
  for (const [root, saved] of Object.entries(await appData())) if (roots.has(root)) items.set(`data:${root}`, saved);
  const you = loadYou();
  if (you.at || you.notes || you.name !== undefined) items.set("you:me", you);
  return { items, busy, marks: await vault.marks() };
}

/* ---------- taking in ---------- */

async function takeIn(h: Head, s: State) {
  const items: Record<string, Item> = {};
  const missing = h.packs.filter((p) => !s.packs.includes(p.id));
  for (const p of missing) {
    const got = await take(`p/${p.id}`);
    if (!got || got === "same") {
      head = null; // somebody just tidied up: start over from the newest head
      throw new Moved();
    }
    const inside = JSON.parse(got.text) as Record<string, Item>;
    for (const key of p.keys) if (inside[key] && !h.gone[key]) items[key] = items[key] ? both(key, items[key], inside[key]) : inside[key];
  }
  for (const [key, x] of Object.entries(h.items)) items[key] = items[key] ? both(key, items[key], x) : x;

  const news: Record<string, Chat | Kept> = {};
  for (const [key, x] of Object.entries(items)) {
    if (s.seen[key] === said(key, x)) continue;
    if (isMine(key)) news[key] = x as Chat | Kept;
    else if (key === "you:me") {
      const mine = loadYou();
      const theirs = x as You;
      if ((theirs.at ?? 0) > (mine.at ?? 0) && saveYou(theirs)) onYou(theirs);
    } else {
      const root = key.slice(5);
      const mine = (await appData())[root];
      const theirs = x as Stored;
      if (!mine || theirs.at > mine.at) await saveData(savedKey(root), theirs.data, theirs.at);
    }
  }
  await vault.takeIn(news, { gone: h.gone, back: h.back }).catch(() => Promise.reject(new Stop("room")));
  // Only now is it safely stored here.
  for (const key of Object.keys(h.gone)) delete s.seen[key];
  for (const [key, x] of Object.entries(items)) s.seen[key] = said(key, x);
  s.packs = h.packs.map((p) => p.id);
  await note(h, s);
}

async function note(h: Head, s: State) {
  s.tag = tag;
  s.files = Object.keys(h.files);
  await vault.writeNote(STATE, s).catch(() => Promise.reject(new Stop("room")));
  tell({ devices: Object.entries(h.devices).map(([id, d]) => ({ id, ...d })).sort((a, b) => b.at - a.at) });
}

/* ---------- sending ---------- */

const absent = new Set<string>(); // files no longer on this device: don't look again
const sentFiles = new Set<string>(); // on the server already, but not in the head yet
const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const savesIn = (saves: Record<string, number>, now = Date.now()) => Object.entries(saves).reduce((n, [day, x]) => (now - Date.parse(day) < 32 * DAY ? n + x : n), 0);

type Plan = { dirty: string[]; gone: string[]; back: string[]; files: string[]; more: boolean };

/** What the others don't have yet. */
async function plan(h: Head, s: State, l: Local): Promise<Plan> {
  const gone = Object.keys(l.marks.gone).filter((k) => s.seen[k] !== undefined && l.marks.gone[k] > Math.max(h.gone[k] ?? 0, h.back[k] ?? 0));
  const back = Object.keys(l.marks.back).filter((k) => h.gone[k] !== undefined && l.marks.back[k] >= h.gone[k] && l.items.has(k));
  const dead = (k: string) => gone.includes(k) || (h.gone[k] !== undefined && !back.includes(k));
  const dirty = [...l.items].filter(([k, x]) => !l.busy.has(k) && !dead(k) && s.seen[k] !== printOf(x)).map(([k]) => k);
  const files: string[] = [];
  let more = false;
  if (savesIn(h.saves) < LIMITS.fileSaves) {
    const chats = [...l.items].filter(([k]) => isChat(k)).map(([, x]) => x as Chat).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const f of new Set(chats.flatMap((c) => filesIn(c.messages).map((f) => f.id)))) {
      if (h.files[f] || absent.has(f)) continue;
      if (files.length === 8) {
        more = true;
        break;
      }
      if ((await loadHere(f)) === null) absent.add(f);
      else files.push(f);
    }
  }
  return { dirty, gone, back, files, more };
}

const sizeOf = (x: Item) => JSON.stringify(x).length;

/** Lock items into packs, each small enough for one record. */
async function packUp(items: [string, Item][]): Promise<{ pack: Pack; sealed: Bytes }[]> {
  const out: { pack: Pack; sealed: Bytes }[] = [];
  const add = async (part: [string, Item][]) => {
    if (!part.length) return;
    const id = newId();
    const sealed = await seal(keys!, `p/${id}`, JSON.stringify(Object.fromEntries(part)));
    if (sealed.length <= LIMITS.record) out.push({ pack: { id, keys: part.map(([k]) => k) }, sealed });
    else if (part.length === 1) throw new Stop("big");
    else {
      const half = Math.ceil(part.length / 2);
      await add(part.slice(0, half));
      await add(part.slice(half));
    }
  };
  let part: [string, Item][] = [];
  let size = 0;
  for (const x of items) {
    const n = sizeOf(x[1]);
    if (part.length && size + n > 8_000_000) {
      await add(part);
      [part, size] = [[], 0];
    }
    part.push(x);
    size += n;
  }
  await add(part);
  return out;
}

async function push(h: Head, s: State, l: Local, p: Plan) {
  const now = Date.now();
  if (savesIn(h.saves) >= LIMITS.saves) throw new Stop("month");
  const next: Head = { ...h, items: { ...h.items }, gone: { ...h.gone }, back: { ...h.back }, files: { ...h.files }, saves: {}, devices: { ...h.devices, [info.me]: { name: deviceName(), at: now } } };
  for (const [day, n] of Object.entries(h.saves)) if (now - Date.parse(day) < 32 * DAY) next.saves[day] = n;
  const today = new Date(now).toISOString().slice(0, 10);

  for (const k of p.gone) {
    next.gone[k] = l.marks.gone[k];
    delete next.back[k];
    delete next.items[k];
  }
  for (const k of p.back) {
    next.back[k] = l.marks.back[k];
    delete next.gone[k];
  }
  for (const list of [next.gone, next.back]) for (const [k, at] of Object.entries(list)) if (now - at > 365 * DAY) delete list[k];
  const sent = new Map<string, Item>();
  for (const k of p.dirty) sent.set(k, (next.items[k] = next.items[k] ? both(k, next.items[k], l.items.get(k)!) : l.items.get(k)!));

  // A deleted chat leaves the server too: take its pack apart and keep the rest.
  const dead = (k: string) => next.gone[k] !== undefined || (k.startsWith("data:") && !l.items.has(k));
  for (const k of [...Object.keys(next.items), ...h.packs.flatMap((x) => x.keys)]) {
    if (!dead(k)) continue;
    delete next.items[k];
    delete s.seen[k]; // if it comes back, it has to be sent again
  }
  const apart = h.packs.length > 8 ? h.packs : h.packs.filter((x) => x.keys.some(dead));
  for (const k of new Set(apart.flatMap((x) => x.keys))) {
    if (dead(k) || next.items[k]) continue;
    const mine = l.items.get(k);
    if (!mine) {
      s.packs = []; // this device should have it but doesn't: read the packs again before touching them
      throw new Moved();
    }
    next.items[k] = mine;
  }
  next.packs = h.packs.filter((x) => !apart.includes(x));

  const used = new Set([...l.items].filter(([k]) => isChat(k)).flatMap(([, x]) => filesIn((x as Chat).messages).map((f) => f.id)));
  const unused = Object.keys(h.files).filter((f) => !used.has(f) && now - h.files[f] > DAY);
  for (const f of unused) delete next.files[f];

  let saves = 0;
  const packed: { pack: Pack; sealed: Bytes }[] = [];
  let sealed = await seal(keys!, "head", JSON.stringify(next));
  if (sealed.length > LIMITS.head) {
    // Keep what you used last in the head, and move the rest to packs.
    const rank = (x: Item) => ("id" in x ? lastTouched(x) : (x.at ?? 0));
    const all = Object.entries(next.items).filter(([k]) => k !== "you:me").sort((a, b) => rank(b[1]) - rank(a[1]));
    let room = LIMITS.head / 2;
    const stay = new Set<string>();
    for (const [k, x] of all) {
      room -= sizeOf(x);
      if (room < 0) break;
      stay.add(k);
    }
    packed.push(...(await packUp(all.filter(([k]) => !stay.has(k)))));
    for (const { pack } of packed) for (const k of pack.keys) delete next.items[k];
    next.packs = [...next.packs, ...packed.map((x) => x.pack)];
  }

  try {
    for (const f of p.files) {
      if (sentFiles.has(f)) {
        next.files[f] = now; // it went up last time, but the head didn't
        continue;
      }
      const data = await loadHere(f);
      if (data === null) continue;
      const locked = await seal(keys!, `f/${f}`, data);
      if (locked.length > LIMITS.record) {
        absent.add(f);
        continue;
      }
      await send(`f/${f}`, locked);
      sentFiles.add(f);
      next.files[f] = now;
      saves++;
    }
    for (const x of packed) {
      await send(`p/${x.pack.id}`, x.sealed);
      saves++;
    }
    next.saves[today] = (next.saves[today] ?? 0) + saves + 1;
    sealed = await seal(keys!, "head", JSON.stringify(next));
    if (sealed.length > LIMITS.record) throw new Stop("big");
    tag = await send("head", sealed, tag);
  } catch (e) {
    head = null; // it may or may not have been saved: look again
    if (e instanceof Moved) await throwAway(packed.map((x) => `p/${x.pack.id}`));
    throw e;
  }
  head = next;
  sentFiles.clear();
  for (const k of p.gone) delete s.seen[k];
  for (const [k, x] of sent) s.seen[k] = said(k, x);
  s.packs = next.packs.map((x) => x.id);
  await note(next, s);
  await throwAway([...apart.map((x) => `p/${x.id}`), ...unused.map((f) => `f/${f}`)]);
  // Where the shared copy came out different from ours, ours follows.
  const changed = Object.fromEntries([...sent].filter(([k, x]) => isMine(k) && printOf(x) !== printOf(l.items.get(k)!))) as Record<string, Chat | Kept>;
  if (Object.keys(changed).length) await vault.takeIn(changed, { gone: {}, back: {} });
}

/* ---------- one round ---------- */

type Why = "change" | "open" | "start" | "join";

async function round(why: Why) {
  await vault.flush();
  if (["full", "off"].includes(vault.getStatus())) throw new Stop("room");
  state = (await vault.readNote<State>(STATE)) ?? fresh();
  const s = state;
  if (head && s.tag !== tag) head = null; // another window has been syncing
  let look = why !== "change";
  for (let tries = 0; tries < 6; tries++) {
    try {
      if (why === "start") {
        head = { v: 1, items: {}, gone: {}, back: {}, packs: [], files: {}, saves: {}, devices: {} };
        tag = "";
      } else if (look || !head) {
        if (!(await pull())) throw new Stop("gone");
        await takeIn(head!, s);
        mixNotes();
      }
      for (;;) {
        await vault.flush();
        const l = await here();
        const p = await plan(head!, s, l);
        const quiet = !p.dirty.length && !p.gone.length && !p.back.length && !p.files.length;
        if (quiet && head!.devices[info.me]) return;
        await push(head!, s, l, p);
        if (!p.more) return;
      }
    } catch (e) {
      if (!(e instanceof Moved)) throw e;
      if (why === "start") throw new Stop("server"); // a brand-new space is never taken
      look = true;
      await new Promise((r) => setTimeout(r, Math.random() * 400 * (tries + 1)));
    }
  }
  throw new Stop("server");
}

/** This device had notes of its own before it joined: keep every line from both. */
function mixNotes() {
  const theirs = head!.items["you:me"] as You | undefined;
  if (!before) return;
  const mine = before;
  before = null;
  if (!theirs) return;
  const mixed = joinNotes(theirs, mine);
  const you = mixed.notes === theirs.notes && mixed.name === theirs.name ? theirs : { ...mixed, at: Date.now() };
  if (saveYou(you)) onYou(you);
}
let before: You | null = null;

/** Only one window of this browser at a time. */
const alone = <T,>(work: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request("wayfold-sync", work) as Promise<T>) : work());

let fails = 0;
let running: Promise<void> | null = null;
let next: Why | null = null;

/** Sync now. Never throws: what went wrong is in `getInfo().trouble`. */
export async function sync(why: Why = "open"): Promise<void> {
  if (!keys) return;
  if (running) {
    if (next !== "open") next = why;
    return running;
  }
  running = (async () => {
    tell({ busy: true });
    try {
      await alone(() => round(why));
      const at = Date.now();
      if (state) await vault.writeNote(STATE, { ...state, at }).catch(() => {});
      fails = 0;
      tell({ at, trouble: undefined });
    } catch (e) {
      const why = e instanceof Stop ? e.why : "server";
      if (!(e instanceof Stop)) console.error("Wayfold couldn't sync", e);
      if (why === "gone") {
        await forget();
        tell({ ended: true });
      } else {
        tell({ trouble: why });
        // Try again by itself, less and less often.
        if (why === "offline" || why === "server") setTimeout(() => lookNow(10 * SECOND), Math.min(30, 2 ** fails++) * 60 * SECOND);
      }
    }
    tell({ busy: false });
  })();
  await running;
  running = null;
  if (next) {
    const again = next;
    next = null;
    return sync(again);
  }
}

/* ---------- when to sync ---------- */

let timer: ReturnType<typeof setTimeout> | null = null;
let since = 0; // when the first unsent change was made
let looked = 0;

/** Something changed here. Wait for a quiet moment, then send it. */
function nudge() {
  if (!keys) return;
  const now = Date.now();
  if (!timer) since = now;
  else clearTimeout(timer);
  const used = head ? savesIn(head.saves) : 0;
  const slow = used < 900 ? 1 : used < 1400 ? 8 : 40; // busy month: bigger batches
  timer = setTimeout(sendNow, Math.max(0, Math.min(now + LIMITS.rest * slow, since + LIMITS.longest * slow) - now));
}
function sendNow() {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  void sync("change");
}
/** Look for news, unless we just did or have done so a lot today. */
function lookNow(gap: number) {
  if (!keys || Date.now() - looked < gap || document.visibilityState !== "visible") return;
  looked = Date.now();
  if (looks() < LIMITS.looks) void sync("open");
}

let started = false;

/** Call once the chats are loaded. `changed` hears about notes that came from another device. */
export async function start(changed: (y: You) => void) {
  onYou = changed;
  if (started) return;
  started = true;
  vault.subscribe(nudge);
  connect(async (id) => {
    if (!keys || !state?.files.includes(id)) return null;
    const got = await take(`f/${id}`);
    return got && got !== "same" ? got.text : null;
  }, nudge);
  document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? sendNow() : lookNow(20 * SECOND)));
  window.addEventListener("online", () => lookNow(0));
  let active = Date.now();
  for (const e of ["pointerdown", "keydown"]) window.addEventListener(e, () => (active = Date.now()), { passive: true });
  setInterval(() => Date.now() - active < 15 * 60 * SECOND && lookNow(LIMITS.look), 60 * SECOND);
  // Turned on or off in another window of this browser.
  window.addEventListener("storage", (e) => {
    if (e.key === CODE) void pickUp();
  });
  await pickUp();
}

function savedCode(): { code: string; me: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CODE) ?? "null") as { code?: string; me?: string } | null;
    return v?.code && v.me ? { code: v.code, me: v.me } : null;
  } catch {
    return null;
  }
}

async function pickUp() {
  const saved = savedCode();
  if (saved?.code === info.code && !!saved === info.on) return;
  [head, tag, state] = [null, "", null];
  keys = saved && (await keysOf(saved.code));
  if (!saved) return tell(OFF);
  state = (await vault.readNote<State>(STATE).catch(() => undefined)) ?? fresh();
  tell({ on: true, code: saved.code, me: saved.me, at: state.at, ended: false });
  looked = 0;
  lookNow(0);
}

export const changedYou = () => nudge();

/* ---------- on and off ---------- */

/** Start syncing. Without a code, this device makes one. Returns what to say if it didn't work. */
export async function turnOn(typed?: string): Promise<string | null> {
  if (!crypto.subtle) return "This browser can't encrypt, so syncing isn't possible here.";
  const code = typed === undefined ? await newCode() : await readCode(typed);
  if (!code) return "That isn't a whole sync code. Check it for a missing or mistyped letter.";
  keys = await keysOf(code);
  head = null;
  tag = "";
  before = typed === undefined ? null : loadYou();
  const me = newId().slice(0, 8);
  tell({ me, busy: true, trouble: undefined, ended: false });
  try {
    await vault.writeNote(STATE, fresh());
    await alone(() => round(typed === undefined ? "start" : "join"));
    localStorage.setItem(CODE, JSON.stringify({ code, me }));
    tell({ on: true, code, at: Date.now(), busy: false });
    return null;
  } catch (e) {
    const why = e instanceof Stop ? e.why : "room";
    keys = null;
    head = null;
    tell({ busy: false });
    if (why === "gone") return "No synced chats use that code. Look at it again on your other device, under Sync.";
    return SAY[why];
  }
}

/** Stop syncing on this device. Its chats stay. */
export async function turnOff() {
  const h = head;
  if (keys && h?.devices[info.me]) {
    // Take this device off the list, if that's easily done.
    const { [info.me]: _me, ...devices } = h.devices;
    await seal(keys, "head", JSON.stringify({ ...h, devices })).then((sealed) => send("head", sealed, tag)).catch(() => {});
  }
  await forget();
}

/** Delete the synced copy for every device. Each keeps the chats it has. False when it didn't work. */
export async function deleteAll(): Promise<boolean> {
  if (!keys) return false;
  try {
    await alone(() => call("DELETE", "", { body: JSON.stringify({ names: "all" }) }));
  } catch {
    return false;
  }
  await forget();
  return true;
}

async function forget() {
  keys = null;
  head = null;
  tag = "";
  state = null;
  try {
    localStorage.removeItem(CODE);
  } catch {
    // nothing was stored
  }
  await vault.writeNote(STATE, fresh()).catch(() => {});
  tell(OFF);
}
const OFF: Partial<Info> = { on: false, code: "", at: 0, trouble: undefined, devices: [], busy: false };

export const SAY: Record<Trouble, string> = {
  offline: "Couldn't reach Wayfold. Changes will sync when you're back online.",
  locked: "Your passcode is needed again. Reload Wayfold and sign in to keep syncing.",
  month: "Syncing has used up this month's free storage allowance. It picks up again as the month moves on. Your chats are safe on this device.",
  room: "This device is out of room, so it can't take in chats from your others.",
  newer: "Another device has a newer Wayfold. Reload this one to keep syncing.",
  unread: "The synced copy couldn't be read, so nothing was changed. Try again, or start over with a new code.",
  server: "Syncing didn't work just now. Wayfold will try again.",
  big: "One of your chats is too big to sync. It stays on this device.",
};

function deviceName(): string {
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints > 1;
  const what = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "Computer";
  const app = window.matchMedia("(display-mode: standalone)").matches;
  const browser = /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return app ? `${what}, app` : browser ? `${what}, ${browser}` : what;
}
