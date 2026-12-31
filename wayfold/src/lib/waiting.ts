import type { FileRef } from "./files";

// What you wrote while an answer was on its way lives in the window. When the window goes out of sight it may never come
// back, so that is put by here, one entry for each window, and the next window to open picks it up. Whoever takes the
// entry out has it: a window that comes back and finds its own gone lets it be.

export type Next = { text: string; files: FileRef[]; three?: boolean; view?: { n: number; newest?: string }; held?: boolean };
export type ByChat = Readonly<Record<string, Next>>;
type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const PLACE = "wf_waiting:";

/** False when there was nothing to put by, or no room for it. */
export function putBy(shelf: Shelf, me: string, what: ByChat): boolean {
  try {
    if (!Object.keys(what).length) return (shelf.removeItem(PLACE + me), false);
    shelf.setItem(PLACE + me, JSON.stringify(what));
    return true;
  } catch {
    return false;
  }
}

/** Take back what this window put by. False when another window has it now. */
export function backAgain(shelf: Shelf, me: string): boolean {
  const mine = shelf.getItem(PLACE + me) !== null;
  shelf.removeItem(PLACE + me);
  return mine;
}

/** What windows that are gone or out of sight have left. It goes back in the box: none of it is sent by itself. */
export function pickUp(shelf: Shelf): ByChat {
  const out: Record<string, Next> = {};
  try {
    const keys = Array.from({ length: shelf.length }, (_, i) => shelf.key(i)).filter((k): k is string => !!k?.startsWith(PLACE));
    for (const k of keys) {
      const text = shelf.getItem(k);
      shelf.removeItem(k);
      for (const [id, n] of Object.entries(JSON.parse(text ?? "{}") as Record<string, Partial<Next>>)) {
        if (typeof n?.text !== "string") continue;
        const was = out[id];
        out[id] = { ...n, text: [was?.text, n.text].filter(Boolean).join("\n\n"), files: [...(was?.files ?? []), ...(Array.isArray(n.files) ? n.files : [])], ...(was?.three || n.three ? { three: true } : {}), held: true };
      }
    }
  } catch {
    // storage is off, or the entry is damaged: there is nothing to bring back
  }
  return out;
}
