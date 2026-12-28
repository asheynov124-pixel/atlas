"use client";

import { docxText } from "./docx";
import type { Msg } from "./store";

// Photos and files you add to a message. They stay in this browser, in a database of their own, and
// travel with each message to Claude. A message holds only a reference, so roads can share a file.

export type FileKind = "image" | "pdf" | "text";
export type FileRef = { id: string; name: string; kind: FileKind; type: string; size: number };
export type SentFile = { kind: FileKind; name: string; type: string; data: string };
export type Stored = { data: string; at: number };

export const ACCEPT = "image/*,application/pdf,.pdf,.docx,.txt,.md,.csv,.tsv,.json,.html,.css,.js,.ts,.tsx,.jsx,.py,.rb,.go,.rs,.java,.c,.cpp,.sql,.yml,.yaml,.xml,.log,.rtf";
export const MOST = 5; // files in one message
const ROOM = 3_800_000; // a request may weigh 4.5 MB in all: this much for files, the rest for words
const BUILD_ROOM = 2_300_000; // a build also sends the app's files and every step so far
const TEXT_ROOM = 300_000; // characters of text files in one request
const EDGE = 1568; // Claude doesn't see more detail than this, in pixels
const DAY = 24 * 60 * 60 * 1000;

/* ---------- storage ---------- */

const memory = new Map<string, string>(); // when the browser won't store it, it lasts until the page closes
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("wayfold-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      r.result.onclose = () => (opening = null);
      resolve(r.result);
    };
  }).catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const once = async () => {
    const t = (await open()).transaction("files", mode);
    return new Promise<T | undefined>((resolve, reject) => {
      const r = work(t.objectStore("files"));
      t.oncomplete = () => resolve(r?.result);
      t.onabort = () => reject(t.error);
    });
  };
  try {
    return await once();
  } catch (e) {
    if ((e as DOMException | null)?.name !== "InvalidStateError") throw e;
    opening = null; // iOS dropped the connection while the app was in the background
    return once();
  }
}

/** False when it could only be kept until the page closes. `by`: the running app it came from. */
export async function saveData(id: string, data: string, at?: number, by?: object): Promise<boolean> {
  const ok = await run("readwrite", (s) => s.put({ data, at: at ?? Date.now() } satisfies Stored, id)).then(() => true, () => false);
  if (ok) memory.delete(id); // what couldn't be saved before is older than this
  else memory.set(id, data);
  if (ok && at === undefined) added?.();
  if (isApp(id)) {
    for (const f of saved) f(id, data, by);
    if (ok) windows()?.postMessage({ id, data });
  }
  return ok;
}

/** Whether it only lasts until the page closes: there was no room to store it. */
export const unsaved = (id: string) => memory.has(id);

const isApp = (id: string) => id.startsWith("app:");
type Heard = (id: string, data: string, by?: object) => void;
const saved = new Set<Heard>();
let channel: BroadcastChannel | undefined;
/** Wayfold's other windows in this browser. */
function windows(): BroadcastChannel | undefined {
  if (typeof BroadcastChannel === "undefined") return;
  if (!channel) {
    channel = new BroadcastChannel("wayfold-apps");
    channel.onmessage = ({ data: { id, data } }: MessageEvent<{ id: string; data: string }>) => {
      memory.delete(id); // what is stored now is newer
      for (const f of saved) f(id, data);
    };
  }
  return channel;
}

/** Hears when what an app saved is stored: by an app running here or in another window, from another device, or from a backup. */
export function onSaved(f: Heard): () => void {
  saved.add(f);
  windows();
  return () => void saved.delete(f);
}

/** What this device has. */
export async function loadHere(id: string): Promise<string | null> {
  if (memory.has(id)) return memory.get(id)!;
  const got = await run<Stored | undefined>("readonly", (s) => s.get(id)).catch(() => undefined);
  return got?.data ?? null;
}

/** A file from here or, when you sync, from the device you added it on. */
export async function loadData(id: string): Promise<string | null> {
  const here = await loadHere(id);
  if (here !== null || !far) return here;
  const data = await far(id).catch(() => null);
  if (data !== null) await saveData(id, data, Date.now());
  return data;
}

let far: ((id: string) => Promise<string | null>) | null = null;
let added: (() => void) | null = null;
/** Syncing listens here: `from` fetches a file this device doesn't have, `heard` runs when one is added. */
export function connect(from: typeof far, heard: typeof added) {
  far = from;
  added = heard;
}

/** What the apps in your chats have saved, by chat. */
export async function appData(): Promise<Record<string, Stored>> {
  const range = IDBKeyRange.bound("app:", "app;", false, true);
  const keys = (await run("readonly", (s) => s.getAllKeys(range))) ?? [];
  const all = (await run<Stored[]>("readonly", (s) => s.getAll(range))) ?? [];
  return Object.fromEntries(keys.map((k, i) => [String(k).slice(4), all[i]] as const).filter(([, v]) => !!v));
}

export const filesIn = (messages: Msg[]) => messages.flatMap((m) => m.files ?? []);

/** Clear out files no chat uses any more. Recent ones stay: a delete can still be undone. */
export async function tidy(used: Set<string>, now = Date.now()) {
  await run("readwrite", (s) => {
    const r = s.openCursor();
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return;
      if (!used.has(String(c.key)) && now - (c.value as Stored).at > DAY) c.delete();
      c.continue();
    };
  }).catch(() => {});
}

/* ---------- reading what you add ---------- */

const kb = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);
export const describe = (f: FileRef) => (f.kind === "image" ? "Photo" : f.type === "application/pdf" ? "PDF" : (f.name.split(".").pop() ?? "Text").toUpperCase()) + `, ${kb(f.kind === "text" ? f.size : f.size * 0.75)}`;

function toBase64(buf: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([buf]));
  });
}

/** Shrink a photo to what Claude can use. Redrawing it also drops hidden details such as where it was taken. */
async function shrink(file: File): Promise<string | null> {
  const pic = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!pic) return null;
  const scale = Math.min(1, EDGE / Math.max(pic.width, pic.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(pic.width * scale));
  c.height = Math.max(1, Math.round(pic.height * scale));
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fff"; // see-through pictures would otherwise turn black
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(pic, 0, 0, c.width, c.height);
  pic.close();
  let url = "";
  for (const quality of [0.88, 0.7, 0.5]) {
    url = c.toDataURL("image/jpeg", quality);
    if (url.length < 900_000) break;
  }
  return url.split(",")[1] || null;
}

/** A PDF too heavy to send whole: take its words, page by page. */
async function pdfText(buf: ArrayBuffer): Promise<string> {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdf.getDocument({ data: new Uint8Array(buf) });
  try {
    const doc = await task.promise;
    let out = "";
    for (let n = 1; n <= doc.numPages && out.length <= TEXT_ROOM; n++) {
      const page = await (await doc.getPage(n)).getTextContent();
      const words = page.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("");
      if (words.trim()) out += `[Page ${n}]\n${words.trim()}\n\n`;
    }
    return out.trim();
  } finally {
    void task.destroy();
  }
}

export type Added = { ref: Omit<FileRef, "id">; data: string; say?: string } | { error: string };

/** Turn a file into something Claude can read, or say plainly why not. */
export async function readFile(file: File): Promise<Added> {
  const name = file.name.slice(0, 120) || "Photo";
  const pack = (kind: FileKind, type: string, data: string, say?: string): Added => ({
    ref: { name, kind, type, size: kind === "text" ? new TextEncoder().encode(data).length : data.length },
    data,
    say,
  });
  const asText = (text: string, say = ""): Added => {
    if (text.length <= TEXT_ROOM) return pack("text", "text/plain", text, say);
    const cut = text.slice(0, TEXT_ROOM - 200) + "\n\n[The file goes on past this point. Only the first part was attached.]";
    return pack("text", "text/plain", cut, `${name} is very long, so only the first ${Math.round((TEXT_ROOM / text.length) * 100)}% was added.`);
  };
  if (file.size > 60_000_000) return { error: `${name} is too big. The most Wayfold can open is 60 MB.` };
  try {
    if (file.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(name)) {
      const data = await shrink(file);
      return data ? pack("image", "image/jpeg", data) : { error: `This browser can’t open ${name}. A JPEG or PNG will work.` };
    }
    const buf = await file.arrayBuffer();
    const head = new TextDecoder("latin1").decode(buf.slice(0, 1024));
    if (file.type === "application/pdf" || head.includes("%PDF-")) {
      const data = await toBase64(buf);
      if (data.length <= ROOM) return pack("pdf", "application/pdf", data);
      const text = await pdfText(buf);
      if (text.length < 200) return { error: `${name} is a scan over ${kb(ROOM * 0.75)}, so there are no words to pull out. Try a smaller copy, or photos of the pages you need.` };
      return text.length > TEXT_ROOM ? asText(text) : asText(text, `${name} is big, so only its words were added, not its pictures or layout.`);
    }
    if (/\.docx$/i.test(name)) {
      const text = await docxText(buf);
      return text ? asText(text) : { error: `${name} didn’t open. If it has a password, save a copy without one.` };
    }
    if (/\.(doc|pages|xlsx?|pptx?|numbers|key|zip)$/i.test(name)) return { error: `Wayfold can’t read ${name}. Save it as a PDF and add that.` };
    const bytes = new Uint8Array(buf.slice(0, 4096));
    if (bytes.includes(0)) return { error: `Wayfold can’t read ${name}. Photos, PDFs, Word documents and text files work.` };
    const text = new TextDecoder().decode(buf);
    return text.trim() ? asText(text) : { error: `${name} is empty.` };
  } catch {
    return { error: `${name} didn’t open. It may be damaged or locked with a password.` };
  }
}

/** Whether these fit in one message together. */
export const fits = (files: { size: number; kind: FileKind }[]) =>
  files.reduce((n, f) => n + f.size, 0) <= ROOM && files.reduce((n, f) => n + (f.kind === "text" ? f.size : 0), 0) <= TEXT_ROOM * 1.5;

/* ---------- sending ---------- */

export type Outgoing = { role: "user" | "assistant"; content: string; files?: SentFile[] };

/**
 * Put the files themselves into a request, newest first, until it is as heavy as a request may be.
 * `left` names the ones that didn't go, so the answer can say what it couldn't see.
 */
export async function attach(messages: { role: "user" | "assistant"; content: string; files?: FileRef[] }[], load = loadData, building = false): Promise<{ messages: Outgoing[]; left: string[] }> {
  let room = building ? BUILD_ROOM : ROOM;
  let words = TEXT_ROOM * 1.5;
  const left: string[] = [];
  const out: Outgoing[] = [];
  for (const { files, ...m } of [...messages].reverse()) {
    const sent: SentFile[] = [];
    for (const f of files ?? []) {
      const ok = f.size <= room && (f.kind !== "text" || f.size <= words);
      const data = ok ? await load(f.id) : null;
      if (data === null) {
        left.push(f.name);
        m.content += `\n\n[A file called "${f.name}" was attached here, but it isn't available any more.]`;
        continue;
      }
      room -= f.size;
      if (f.kind === "text") words -= f.size;
      sent.push({ kind: f.kind, name: f.name, type: f.type, data });
    }
    out.unshift(sent.length ? { ...m, files: sent } : m);
  }
  return { messages: out, left };
}
