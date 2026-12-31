import { current, type Chat, type Msg } from "./store";
import { whereIs } from "./trips";
import { noMarks } from "./work";

// Finding and arranging chats.

const DAY = 24 * 60 * 60 * 1000;

export const plain = (t: string) =>
  noMarks(t)
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|[-*>]|\d+\.)\s+/gm, "")
    .replace(/[*_`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const textOf = (m: Msg) => [m.council ? [m.verdict?.content ?? "", ...m.council.map((p) => p.content)].join("\n") : m.content, ...(m.trip?.stops ?? []).map((s) => (s.text === m.content ? "" : (s.text ?? ""))), ...(m.files ?? []).map((f) => f.name)].filter(Boolean).join("\n");
// Same length in and out, so a match in the folded text points at the same place in the original.
// Only the letters that aren't plain ones are taken one by one: with years of chats, taking them all held up typing.
const fold = (t: string) => t.replace(/[^\x00-\x7f]/gu, (c) => c.normalize("NFD")[0].toLowerCase()[0] ?? c).toLowerCase();

/** One line about a chat: the latest thing said in it. */
export function snippetOf(c: Chat): string {
  for (const m of current(c.messages).reverse()) {
    if (m.trip?.stops.length && m.trip.state !== "done") return whereIs(m.trip);
    const t = plain(noMarks(textOf(m)).slice(0, 600));
    if (t) return t.slice(0, 120);
    if (m.content.includes("```")) return /```html/i.test(m.content) ? "An app you can open." : "Some code.";
  }
  return "";
}

export type Hit = { chat: Chat; snippet: string };

/** Chats that contain every word, anywhere in them. An empty search finds everything. */
export function findChats(chats: Chat[], query: string): Hit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return chats.map((chat) => ({ chat, snippet: snippetOf(chat) }));
  const hits: Hit[] = [];
  for (const chat of chats) {
    const texts = current(chat.messages).map(textOf);
    const all = fold([chat.title, ...texts].join("\n"));
    if (!words.every((w) => all.includes(w))) continue;
    let snippet = "";
    for (const t of texts) {
      const p = plain(t);
      const at = Math.min(...words.map((w) => fold(p).indexOf(w)).filter((i) => i >= 0));
      if (!Number.isFinite(at)) continue;
      const from = at < 30 ? 0 : p.indexOf(" ", at - 30) + 1;
      snippet = (from ? "…" : "") + p.slice(from, from + 110);
      break;
    }
    hits.push({ chat, snippet: snippet || snippetOf(chat) });
  }
  return hits;
}

export type Group = { name: string; chats: Chat[] };

export function groupChats(chats: Chat[], now = Date.now()): Group[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const groups: Group[] = ["Pinned", "Today", "This week", "Earlier"].map((name) => ({ name, chats: [] }));
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    groups[c.pinned ? 0 : c.updatedAt >= midnight ? 1 : c.updatedAt >= midnight - 6 * DAY ? 2 : 3].chats.push(c);
  }
  return groups.filter((g) => g.chats.length);
}

export type Road = { chat: Chat; asked: string };

/** Every branch of one conversation, in the order they split. */
export function roadsOf(chat: Chat, chats: Chat[]): Road[] {
  return chats
    .filter((c) => c.rootId === chat.rootId)
    .sort((a, b) => a.dim - b.dim)
    .map((c) => ({ chat: c, asked: plain(current(c.messages).findLast((m) => m.role === "user")?.content.slice(0, 300) ?? "") }));
}

export function whenShort(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (ms >= midnight) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (ms >= midnight - 6 * DAY) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
