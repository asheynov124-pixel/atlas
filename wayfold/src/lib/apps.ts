// Web apps the crew writes run right in the chat, in a locked frame.

import { current, type Msg } from "./store";

export type AppCode = { code: string; title: string; before: string; after: string; done: boolean };

/** The app in an answer: one whole HTML page in a code block. `done` is false while it is still being written. */
export function findApp(text: string): AppCode | null {
  for (const m of text.matchAll(/^```html[^\n]*\n/gim)) {
    const from = m.index + m[0].length;
    const rest = text.slice(from);
    if (!/^\s*<(!doctype html|html)[\s>]/i.test(rest)) continue;
    const end = /^```[ \t]*$/m.exec(rest);
    const code = end ? rest.slice(0, end.index) : rest;
    const title = /<title>([^<]{1,80})/i.exec(code)?.[1].trim() || "Your app";
    return { code, title, before: text.slice(0, m.index).trim(), after: end ? rest.slice(end.index + end[0].length).trim() : "", done: !!end };
  }
  return null;
}

/** Which version of the app each answer holds, counting from 1. */
export function versionsOf(messages: Msg[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of current(messages)) if (m.role === "assistant" && !m.council && findApp(m.content)?.done) out.set(m.id, out.size + 1);
  return out;
}

// No network, no other sites, nothing from Wayfold. The frame also has no way to read Wayfold's own page.
const RULES =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

// A locked frame has no storage of its own, so this hands what the app saves to Wayfold, which keeps it with the chat.
const HELPER = `(() => {
  const tell = (m) => parent.postMessage({ wayfold: "app", ...m }, "*");
  const box = (start, saves) => {
    const data = new Map(Object.entries(start));
    let due = false;
    const changed = () => {
      if (!saves || due) return;
      due = true;
      setTimeout(() => { due = false; tell({ saved: Object.fromEntries(data) }); }, 50);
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
  addEventListener("error", (e) => tell({ problem: String(e.message || "Something in the app didn't load.").slice(0, 300) }));
  addEventListener("unhandledrejection", (e) => tell({ problem: String(e.reason?.message ?? e.reason).slice(0, 300) }));
  addEventListener("click", (e) => { const a = e.target.closest?.("a[href]"); if (a && !a.getAttribute("href").startsWith("#")) e.preventDefault(); }, true);
})();`;

/** The page to put in the frame. The rules come first, before anything the app contains. */
export function framePage(code: string, saved: Record<string, string>): string {
  const start = JSON.stringify(saved).replace(/</g, "\\u003c");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><script>${HELPER.replace("START", () => start)}</script>${code.replace(/^\s*<!doctype[^>]*>/i, "")}`;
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
