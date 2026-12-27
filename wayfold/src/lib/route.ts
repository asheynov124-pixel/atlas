// Where you are in the app, kept in the page address so Back and reload work.

import type { FileRef } from "./files";

export type Route = { view: "home" | "chats" | "kept" } | { view: "chat"; id: string };

export function hashOf(r: Route): string {
  return r.view === "home" ? "#/" : r.view === "chat" ? `#/c/${r.id}` : `#/${r.view}`;
}

export function parseHash(hash: string): Route {
  const [, view, id] = /^#\/(?:(chats|kept)|c\/([a-z0-9]+))$/i.exec(hash) ?? [];
  if (id) return { view: "chat", id };
  return { view: view === "chats" || view === "kept" ? view : "home" };
}

/** One of the screens side by side. */
export type Screen = {
  key: number;
  route: Route;
  fresh: number; // goes up each time "New chat" is pressed here
  draft?: string; // what a closed screen had, when it's brought back
  files?: FileRef[];
  from?: "home" | "chats" | "kept"; // the page this chat was opened from
};

/** The screens for a page address. Each keeps the screen that already shows it, wherever that sits; what's left goes by position. */
export function matchScreens(now: Screen[], routes: Route[], key: () => number): Screen[] {
  const left = new Set(now);
  const same = routes.map((r) => {
    const s = [...left].find((x) => hashOf(x.route) === hashOf(r));
    if (s) left.delete(s);
    return s;
  });
  return routes.map((route, i) => {
    const s = same[i] ?? (left.delete(now[i]) ? now[i] : undefined);
    return s ? { ...s, route } : { key: key(), route, fresh: 0 };
  });
}

const MOST_SCREENS = 3;

/** How many screens fit. Must match the widths in globals.css. */
export function roomFor(width: number): number {
  if (width >= 1360) return MOST_SCREENS;
  return width >= 980 || (width >= 744 && width < 860) ? 2 : 1;
}

export function hashOfAll(routes: Route[]): string {
  return "#" + routes.map((r) => hashOf(r).slice(1)).join("~");
}

export function parseAll(hash: string): Route[] {
  return hash.replace(/^#/, "").split("~").slice(0, MOST_SCREENS).map((part) => parseHash("#" + part));
}
