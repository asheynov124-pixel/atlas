// Where you are in the app, kept in the page address so Back and reload work.

export type Route = { view: "home" | "chats" | "kept" } | { view: "chat"; id: string };

export function hashOf(r: Route): string {
  return r.view === "home" ? "#/" : r.view === "chat" ? `#/c/${r.id}` : `#/${r.view}`;
}

export function parseHash(hash: string): Route {
  const [, view, id] = /^#\/(?:(chats|kept)|c\/([a-z0-9]+))$/i.exec(hash) ?? [];
  if (id) return { view: "chat", id };
  return { view: view === "chats" || view === "kept" ? view : "home" };
}
