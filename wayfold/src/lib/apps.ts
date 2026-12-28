// Apps the crew builds run right in Wayfold, in a locked frame.

import { current, type Chat, type Msg } from "./store";
import { fileName, type AppFile } from "./work";

export type AppCode = { code: string; title: string; before: string; after: string; done: boolean };

const titleIn = (html: string) => /<title>([^<]{1,80})/i.exec(html)?.[1].replace(/&amp;/g, "&").trim() || "Your app";

/** The app in an older answer: one whole HTML page in a code block. `done` is false while it is still being written. */
export function findApp(text: string): AppCode | null {
  for (const m of text.matchAll(/^```html[^\n]*\n/gim)) {
    const from = m.index + m[0].length;
    const rest = text.slice(from);
    if (!/^\s*<(!doctype html|html)[\s>]/i.test(rest)) continue;
    const end = /^```[ \t]*$/m.exec(rest);
    const code = end ? rest.slice(0, end.index) : rest;
    return { code, title: titleIn(code), before: text.slice(0, m.index).trim(), after: end ? rest.slice(end.index + end[0].length).trim() : "", done: !!end };
  }
  return null;
}

/** The files an answer holds, whether it was built with tools or is an older one with the page in its text. */
export function filesOf(m: Msg): AppFile[] | null {
  if (m.role !== "assistant" || m.council) return null;
  if (m.build) return m.build.files.length ? m.build.files : null;
  if (!older.has(m)) {
    const old = findApp(m.content);
    older.set(m, old?.done ? [{ path: "index.html", text: old.code }] : null);
  }
  return older.get(m)!;
}
const older = new WeakMap<Msg, AppFile[] | null>(); // your apps are counted on every change, so each answer is read once

const sameFiles = (a: AppFile[], b: AppFile[]) => a.length === b.length && a.every((f) => b.some((g) => g.path === f.path && g.text === f.text));

/** Every version in a chat, oldest first. An answer that left the files as they were isn't a new one. */
function versions(messages: Msg[]): { id: string; files: AppFile[] }[] {
  const out: { id: string; files: AppFile[] }[] = [];
  for (const m of current(messages)) {
    const files = filesOf(m);
    if (files && !(out.length && sameFiles(out[out.length - 1].files, files))) out.push({ id: m.id, files });
  }
  return out;
}

/** Which version each answer holds, counting from 1. */
export const versionsOf = (messages: Msg[]): Map<string, number> => new Map(versions(messages).map((v, i) => [v.id, i + 1]));
export const filesAt = (messages: Msg[], version: number): AppFile[] | null => versions(messages)[version - 1]?.files ?? null;

/** What the next message builds on: the newest files, and which version they are. */
export function baseOf(messages: Msg[]): { files: AppFile[]; version: number; rough?: boolean } {
  const all = versions(messages);
  const last = current(messages).findLast((m) => m.build);
  return { files: all[all.length - 1]?.files ?? [], version: all.length, ...(last?.build?.rough ? { rough: true } : {}) };
}

export const isWeb = (files: AppFile[]) => files.some((f) => f.path === "index.html");
/** An app's own name, or the first file's when it isn't a web app. */
export function titleOf(files: AppFile[]): string {
  const page = files.find((f) => f.path === "index.html");
  return page ? titleIn(page.text) : (files[0]?.path ?? "Your app");
}

/* ---------- all of them together ---------- */

/** An app as one file that opens in any browser. */
export const fileOf = (title: string, files: AppFile[]) => new File([onePage(files).html], `${fileName(title, "App")}.html`, { type: "text/html" });

export type Made = { chatId: string; rootId: string; title: string; files: AppFile[]; rough?: boolean; at: number }; // at: when it last changed

const known = new WeakMap<Msg[], Omit<Made, "chatId" | "rootId" | "at"> & { at?: number } | null>();

/** The app a chat has made, as it is now. Null when it made none, or only files that don't run here. */
export function appOf(chat: Chat): Made | null {
  let app = known.get(chat.messages);
  if (app === undefined) {
    const done = chat.messages.filter((m) => !m.streaming);
    const last = versions(done).at(-1);
    app = last && isWeb(last.files) ? { title: titleOf(last.files), files: last.files, rough: baseOf(done).rough, at: done.find((m) => m.id === last.id)?.at } : null;
    known.set(chat.messages, app);
  }
  return app && { ...app, chatId: chat.id, rootId: chat.rootId, at: app.at ?? chat.updatedAt };
}

/** Every app you've made, the one that changed last first. A copy of a chat only counts once it has changed the app. */
export function allApps(chats: Chat[]): Made[] {
  const out: Made[] = [];
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const app = appOf(c);
    if (app && !out.some((x) => x.rootId === app.rootId && sameFiles(x.files, app.files))) out.push(app);
  }
  return out.sort((a, b) => b.at - a.at);
}

/** The colour an app uses most, dark enough for white on it. Undefined when it is all greys. */
export function colorOf(files: AppFile[]): string | undefined {
  const text = files.filter((f) => /\.(css|html)$/.test(f.path)).map((f) => f.text).join("\n");
  const seen = new Map<string, { h: number; s: number; l: number; n: number }>();
  for (const [all, hex, rgb, hsl] of text.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\(([^)]*)\)|hsla?\(([^)]*)\)/gi)) {
    let [h, s, l] = [0, 0, 0];
    if (hsl) [h, s, l] = [...(hsl.match(/[\d.]+/g) ?? []).map(Number), 0, 0, 0];
    else {
      const [r, g, b] = (hex ? (hex.length === 3 ? [...hex].map((x) => x + x) : hex.match(/../g)!).map((x) => parseInt(x, 16)) : [...(rgb.match(/[\d.]+/g) ?? []).map(Number), 0, 0, 0]).map((x) => x / 255);
      const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
      const d = max - min;
      l = ((max + min) / 2) * 100;
      s = d && (d / (1 - Math.abs(max + min - 1))) * 100;
      h = d && 60 * (max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) % 360;
    }
    if (!(s >= 30 && l >= 18 && l <= 68)) continue;
    const key = all.toLowerCase();
    seen.set(key, { h, s, l, n: (seen.get(key)?.n ?? 0) + 1 });
  }
  const top = [...seen.values()].sort((a, b) => b.n - a.n)[0];
  if (!top) return;
  const light = (l: number) => {
    const f = (n: number) => {
      const k = (n + top.h / 30) % 12;
      const v = l / 100 - (top.s / 100) * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(0) + 0.7152 * f(8) + 0.0722 * f(4);
  };
  let l = top.l;
  while (1.05 / (light(l) + 0.05) < 4.5) l -= 2;
  return `hsl(${Math.round(top.h)} ${Math.round(top.s)}% ${Math.round(l)}%)`;
}

/* ---------- files to one page ---------- */

// Comments are matched too, so a script or a style that is commented out stays that way.
const PARTS = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>|<link\b([^>]*)>/gi;
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x !== undefined);
const isJs = (tag: string) => /^(|module|(text|application)\/(java|ecma)script)$/i.test(attr(tag, "type") ?? "");
const isModule = (tag: string) => /^module$/i.test(attr(tag, "type") ?? "");
const lineOf = (text: string, at: number) => text.slice(0, at).split("\n").length;

/** The scripts written into a page, each with the line it starts on. */
export function scriptsIn(html: string): { code: string; module: boolean; line: number }[] {
  return [...html.matchAll(PARTS)]
    .filter((m) => m[1] !== undefined && isJs(m[1]) && !attr(m[1], "src"))
    .map((m) => ({ code: m[2], module: isModule(m[1]), line: lineOf(html, m.index + m[0].indexOf(">") + 1) }));
}

/** Goes over a script before it runs, and throws, saying where, when it has a mistake. See build-page.ts. */
export type Guard = (code: string, module: boolean, path: string, line: number) => string;

/**
 * One page from the files. Save and Copy use it as it is; a page that is about to run goes through `guard` as well.
 * `problem` is the first thing that keeps the app from working, written for Claude.
 */
export function onePage(files: AppFile[], { guard }: { guard?: Guard } = {}): { html: string; problem: string } {
  const page = files.find((f) => f.path === "index.html");
  if (!page) return { html: "", problem: "There is no index.html, so there is nothing to run." };
  let problem = "";
  const late: string[] = [];

  /** The file at this address. Without one, the tag stays as it was, and the browser says it didn't load. */
  const get = (address: string, instead: string) => {
    const f = files.find((x) => x.path === address.replace(/^\.?\//, "").replace(/[?#].*$/, ""));
    if (!f) problem ||= /^(https?:)?\/\//i.test(address) ? `index.html loads ${address.slice(0, 120)}, but the frame has no network. ${instead}` : `index.html loads ${address.slice(0, 80)}, but there is no such file.`;
    return f;
  };
  const script: Guard = (code, module, path, line) => {
    let made = code;
    try {
      if (guard) made = guard(code, module, path, line);
    } catch (e) {
      problem ||= (e as Error).message; // it goes in as it is, and the browser reports the same mistake
    }
    // Blank lines in front keep the line numbers in an error the same as in the file.
    if (guard) made = `${"\n".repeat(line - 1)}${made}\n//# sourceURL=${path}`;
    return `<script${module ? ' type="module"' : ""}>${made.replace(/<(?=\/script|!--)/gi, "\\x3c")}\n</script>`;
  };

  let html = page.text.replace(PARTS, (whole: string, tag: string | undefined, code: string, link: string | undefined, at: number) => {
    if (link !== undefined) {
      const f = /\bstylesheet\b/i.test(attr(link, "rel") ?? "") && get(attr(link, "href") ?? "", "Put the styles in a file here.");
      return f ? `<style>\n${f.text.replace(/<\/(?=style)/gi, "<\\/")}\n</style>` : whole;
    }
    if (tag === undefined || !isJs(tag)) return whole;
    const src = attr(tag, "src");
    if (!src) return guard ? script(code, isModule(tag), "index.html", lineOf(page.text, at + whole.indexOf(">") + 1)) : whole;
    const f = get(src, "Write that part yourself.");
    if (!f) return whole;
    const made = script(f.text, isModule(tag), f.path, 1);
    if (!isModule(tag) && !/\s(defer|async)\b/i.test(tag.replace(/=\s*("[^"]*"|'[^']*'|[^\s>]+)/g, " "))) return made;
    late.push(made); // it waits for the page to be read; written into the page it wouldn't
    return "";
  });
  if (late.length) {
    const end = [...html.matchAll(/<\/body>/gi)].pop()?.index ?? html.length; // the last: a script may hold one in a string
    html = html.slice(0, end) + late.join("") + html.slice(end);
  }
  return { html, problem };
}

/* ---------- the locked frame ---------- */

// No network, no other sites, nothing from Wayfold. The frame also has no way to read Wayfold's own page.
const RULES =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

// Runs inside the frame before the app does. A locked frame has no storage of its own, so this hands what the app saves
// to Wayfold, which keeps it with the chat. It also reports what goes wrong, and stops a loop that never ends.
const HELPER = `
  const tell = (m) => parent.postMessage({ wayfold: "app", ...m }, "*");
  let byHand = false; // for a browser that can't say itself. An app's own made-up events aren't trusted
  for (const k of ["keydown", "pointerup", "click", "input", "drop"]) addEventListener(k, (e) => { byHand ||= e.isTrusted; }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && e.isTrusted && !e.defaultPrevented) tell({ leave: true }); });
  const box = (start, saves) => {
    const data = new Map(Object.entries(start));
    let due = false;
    const changed = () => {
      if (!saves || due) return;
      due = true;
      setTimeout(() => { due = false; tell({ saved: Object.fromEntries(data), touched: byHand || !!window.navigator?.userActivation?.hasBeenActive }); }, 0);
    };
    const own = {
      getItem: (k) => data.get(String(k)) ?? null,
      setItem: (k, v) => { data.set(String(k), String(v)); changed(); },
      removeItem: (k) => { data.delete(String(k)); changed(); },
      clear: () => { data.clear(); changed(); },
      key: (i) => [...data.keys()][i] ?? null,
    };
    return new Proxy(own, {
      get: (_, k) => (k === "length" ? data.size : k in own ? own[k] : data.get(String(k))),
      set: (_, k, v) => (own.setItem(k, v), true),
      deleteProperty: (_, k) => (own.removeItem(k), true),
      has: (_, k) => k in own || data.has(String(k)),
      ownKeys: () => [...data.keys()],
      getOwnPropertyDescriptor: (_, k) => (data.has(String(k)) ? { value: data.get(String(k)), enumerable: true, configurable: true, writable: true } : undefined),
    });
  };
  Object.defineProperty(window, "localStorage", { value: box(START, true) });
  Object.defineProperty(window, "sessionStorage", { value: box({}, false) });

  const problems = [];
  const problem = (t) => {
    t = String(t).slice(0, 300);
    if (problems.length > 11 || problems.some((p) => t.includes(p))) return;
    problems.push(t);
    tell({ problem: t });
  };
  const where = (file, line) => { const f = String(file || "").split("/").pop(); return /\\.(js|mjs|html)$/.test(f) && line ? f + " line " + line + ": " : ""; };
  addEventListener("error", (e) => {
    if (e.message) problem(where(e.filename, e.lineno) + String(e.message).replace(/^Uncaught /, ""));
    else if (e.target?.tagName) problem("A " + e.target.tagName.toLowerCase() + " didn't load. Only data: and blob: addresses work here.");
  }, true);
  addEventListener("unhandledrejection", (e) => {
    const why = e.reason, at = /([\\w.-]+\\.(?:js|mjs|html)):(\\d+)/.exec(why?.stack || "");
    problem((at ? where(at[1], at[2]) : "") + (why?.message ? (why.name || "Error") + ": " + why.message : why));
  });
  // A file of the app's own that isn't there is looked for beside Wayfold's page. "Didn't load", above, is what to say about it.
  const own = (e) => /^(script|style)/.test(e.effectiveDirective) && String(e.blockedURI).startsWith(new URL("/", document.baseURI).href);
  addEventListener("securitypolicyviolation", (e) => own(e) || problem("Blocked: " + e.effectiveDirective + " " + String(e.blockedURI).slice(0, 80) + ". The frame has no network and loads nothing from other sites."));
  // Links go nowhere, except to a place in the page. Left to itself even one of those would load Wayfold's address here,
  // which is refused, and the app would be gone.
  addEventListener("click", (e) => {
    const to = e.target.closest?.("a[href]")?.getAttribute("href");
    if (to === undefined) return;
    e.preventDefault();
    let its = false; // the app deals with this one itself
    e.preventDefault = () => { its = true; };
    // Replaced, not added: a step in the browser's history for each one would be in the way of Back.
    if (/^#./.test(to)) setTimeout(() => { if (!its) location.replace("about:srcdoc" + to); });
  }, true);
  for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel"]) Object.defineProperty(window, k, { value: undefined });

  // Wayfold puts a call to this at the top of every loop. The message comes back only once the page is free again.
  let free, began = 0, laps = 0;
  Object.defineProperty(window, "__lap", { value: (file, line) => {
    if (++laps & 511) return;
    if (!free) { free = new MessageChannel(); free.port1.onmessage = () => { began = 0; }; }
    if (!began) { began = performance.now(); free.port2.postMessage(0); return; }
    if (performance.now() - began < 3000) return;
    began = 0;
    const t = "the loop on line " + line + " of " + file + " ran for 3 seconds without ending, so it was stopped";
    problem(t);
    throw new Error(t);
  } });
`;

/** The page to put in the frame. The rules come first, before anything the app contains. `driver` is for a test. */
export function framePage(html: string, saved: Record<string, string>, driver = ""): string {
  const start = JSON.stringify(saved).replace(/</g, "\\u003c");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><script>(() => {${HELPER.replace("START", () => start)}${driver}})();</script>${html.replace(/^\s*<!doctype[^>]*>/i, "")}`;
}

/** The page for the user's own copy. What guards it against endless loops is fetched with the first app that runs. */
export async function ownPage(files: AppFile[], saved: Record<string, string>): Promise<string> {
  const guard = await import("./build-page").then((m) => m.guard, () => undefined); // without it the app still runs
  return framePage(onePage(files, { guard }).html, saved);
}

/** What went wrong in an app, from the browser's words to plain ones. */
export function plainly(problem: string): string {
  const [, file, line] = /^(\S+) line (\d+)/.exec(problem) ?? [];
  const loop = /the loop on line (\d+) of (\S+)/.exec(problem);
  if (loop) return `It got stuck in a loop in ${loop[2]}, line ${loop[1]}`;
  if (/^Blocked/.test(problem)) return "It tried to use the internet, which apps here can’t do";
  if (/didn't load/.test(problem)) return "Something it needs didn’t load";
  return file ? `It hit an error in ${file}, line ${line}` : "It hit an error";
}

/* ---------- an app that froze ---------- */

const MARK = "wf_start:";
const WINDOW = "wf_window";
const begun = new Set<string>(); // started since Wayfold opened, so a note about one of these isn't from last time

/**
 * Leaves a note just before the user's own copy of an app starts, and takes it away 4 seconds later. A freeze that takes
 * Wayfold down with it leaves the note behind. Call what comes back when the app is closed sooner.
 */
export function starting(key: string): () => void {
  const clear = () => {
    clearTimeout(timer);
    window.removeEventListener("pagehide", clear);
    try {
      localStorage.removeItem(MARK + key);
    } catch {}
  };
  const timer = setTimeout(clear, 4000);
  window.addEventListener("pagehide", clear); // closing Wayfold isn't a freeze
  begun.add(key);
  try {
    localStorage.setItem(MARK + key, JSON.stringify({ at: Date.now(), by: thisWindow() }));
  } catch {}
  return clear;
}

/** A name for this window, which it keeps when it's reloaded. */
function thisWindow(): string {
  try {
    const id = sessionStorage.getItem(WINDOW) ?? Math.random().toString(36).slice(2);
    sessionStorage.setItem(WINDOW, id);
    return id;
  } catch {
    return "";
  }
}

/** Whether Wayfold went down while this was starting, so it shouldn't start by itself. */
export function frozeLast(key: string): boolean {
  try {
    const note = localStorage.getItem(MARK + key);
    return !begun.has(key) && note !== null && !elsewhere(note, thisWindow(), Date.now());
  } catch {
    return false;
  }
}

/** Whether a note only means that another window is starting the app right now. Older notes hold no time and no window. */
export function elsewhere(note: string, here: string, now: number): boolean {
  const { at, by } = (JSON.parse(note) ?? {}) as { at?: number; by?: string };
  return !!by && by !== here && Math.abs(now - at!) < 5000;
}

/* ---------- what it saves ---------- */

/**
 * What to store of what an app saves, or nothing. `had` is what it was started with, or what was last stored of it.
 * Storing dates it now, and the latest date wins on every device. So what an app saves by itself, before anyone has touched
 * it, isn't stored, nor is what it already had. Its first save after a touch holds everything.
 */
export function toStore({ saved, touched }: { saved?: unknown; touched?: unknown }, had: string): string | undefined {
  const text = JSON.stringify(saved);
  return touched !== false && text !== had ? text : undefined;
}

export function readSaved(text: string | null): Record<string, string> {
  try {
    const v = JSON.parse(text ?? "{}") as unknown;
    return v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).filter((e) => typeof e[1] === "string")) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Where an app's saved data is kept. Every version and road of a chat shares it. */
export const savedKey = (rootId: string) => `app:${rootId}`;
