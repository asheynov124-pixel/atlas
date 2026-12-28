import type { AgentId } from "./crew";
import type { Kept, KeptUpdate } from "./kept";
import { plain, snippetOf, whenShort } from "./lists";
import { current, type Chat, type Msg } from "./store";
import { latestOf, type Trip } from "./trips";
import { AGENTS } from "./crew";

// What the front page says, worked out from what's on this device. Nothing here is guessed at or made up.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const STALE = 3 * DAY; // older news than this has had its chance

export type Face = AgentId | "auto" | "trip" | "three";

/** Who really answered last, for lists. */
export function faceOf(c: Chat): Face {
  const m = current(c.messages).findLast((x) => x.role === "assistant");
  if (m?.trip) return "trip";
  if (m?.council) return "three";
  return m?.agentId ?? (c.autoPick ? "auto" : c.agentId);
}

/** That in words, for beside a title. */
export const faceName = (f: Face): string => (f === "trip" ? "Trip" : f === "three" ? "Three takes" : f === "auto" ? "" : AGENTS[f].name);
const nameOf = (f: Face) => (faceName(f) ? `${faceName(f)}, ` : "");

/** The first sentence or two of an answer, as plain words. */
export function gist(text: string, most = 150): string {
  const t = plain(text.replace(/^#+ .*$/gm, " ")).trim();
  if (t.length <= most) return t;
  // End at a sentence if one ends in good time. "Dr." and "$1.5" aren't the end of one.
  const ends = [...t.slice(0, most).matchAll(/(?<!\b(?:Dr|Mr|Ms|Mrs|St|vs|No|Inc|U\.S))[.!?](?=\s+["“(]?[A-Z0-9])/g)].map((m) => m.index + 1);
  const end = ends.findLast((e) => e >= 30);
  if (end) return t.slice(0, end);
  return t.slice(0, t.lastIndexOf(" ", most - 1)).replace(/[,;:(–—-]+$/, "").trim() + "…";
}

export function ago(at: number, now = Date.now()): string {
  const d = Math.max(0, now - at);
  const say = (n: number, one: string) => (n === 1 ? `${/^h/.test(one) ? "an" : "a"} ${one} ago` : `${n} ${one}s ago`);
  if (d < 2 * MINUTE) return "just now";
  if (d < HOUR) return say(Math.floor(d / MINUTE), "minute");
  if (d < DAY) return say(Math.floor(d / HOUR), "hour");
  return say(Math.floor(d / DAY), "day");
}

export type To = { chat: string } | { kept: true } | { trip: string };
export type Story = {
  key: string; // what to remember when you set it aside
  kind: "asks" | "changed" | "back" | "going" | "chat";
  who: Face;
  title: string;
  note: string;
  why?: string; // why it comes first
  to: To;
};

/** The latest change found to a kept answer. */
export const changeOf = (k: Kept): KeptUpdate | undefined => k.updates.find((u) => u.verdict === "changed");

/** Up to three things for the front page: news first, most pressing first, then where you left off. */
export function stories(chats: Chat[], kept: Kept[], live: Record<string, Trip>, aside: ReadonlySet<string>, now = Date.now()): Story[] {
  const news: (Story & { rank: number; at: number })[] = [];
  const told = new Set<string>(); // chats whose latest news is already here, or was set aside
  for (const k of kept) {
    const u = changeOf(k);
    if (!u || now - u.at > STALE) continue;
    news.push({ rank: 1, at: u.at, key: `kept:${u.id}`, kind: "changed", who: "voss", title: gist(u.body, 110), note: k.question, why: `First because a change was found ${ago(u.at, now)}`, to: { kept: true } });
  }
  for (const c of chats) {
    const m: Msg | undefined = current(c.messages).findLast((x) => x.trip?.stops.length);
    if (!m?.trip) continue;
    const t = latestOf(m.trip, live[m.id]);
    const to = { chat: c.id };
    const name = t.name || c.title;
    const back = m.at ?? t.at;
    const on = t.stops.find((s) => s.state === "going");
    const had = news.length;
    if (t.state === "paused") news.push({ rank: 0, at: now, key: `asks:${t.id}:${t.leg}:${t.read}`, kind: "asks", who: "trip", title: `The crew needs you on “${name}”`, note: t.why === "limit" ? "They’ve come to the spending limit you set." : "One stop couldn’t be finished.", why: "First because they can’t go on without you", to });
    else if (t.state === "done" && now - back < STALE) news.push({ rank: 2, at: back, key: `back:${t.id}:${t.leg}`, kind: "back", who: "trip", title: `The crew is back from “${name}”`, note: gist(m.content, 110) || `Finished ${ago(back, now)}`, why: `First because it finished ${ago(back, now)}`, to });
    else if (t.state === "going") news.push({ rank: 3, at: t.at, key: `going:${t.id}:${t.leg}`, kind: "going", who: on?.who ?? "trip", title: on ? `${AGENTS[on.who].name} is working on “${name}”` : `The crew is off on “${name}”`, note: on ? gist(on.task, 110) : "Just setting off.", why: "First because it’s under way now", to });
    // Setting it aside mustn't bring it back lower down as a chat to pick up. Going on with it there does.
    if (news.length > had && current(c.messages).at(-1) === m) told.add(c.id);
  }
  const first = news.filter((n) => !aside.has(n.key)).sort((a, b) => a.rank - b.rank || b.at - a.at);
  for (const n of first) if ("chat" in n.to) told.add(n.to.chat);
  const roots = new Set<string>();
  const left = [...chats]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((c) => c.messages.length && !told.has(c.id) && !roots.has(c.rootId) && roots.add(c.rootId))
    .slice(0, 3)
    .map((c): Story => ({ key: `chat:${c.id}`, kind: "chat", who: faceOf(c), title: c.title, note: `${nameOf(faceOf(c))}${whenShort(c.updatedAt, now)}. ${snippetOf(c)}`, to: { chat: c.id } }));
  return [...first.map(({ rank: _r, at: _a, ...s }) => s), ...left].slice(0, 3);
}

/** How many kept answers have changed since you last looked. */
export const changedCount = (kept: Kept[], aside: ReadonlySet<string>) => kept.filter((k) => ((u) => u && !aside.has(`kept:${u.id}`))(changeOf(k))).length;

/** What an answer from this person usually costs you, from your own chats. Undefined until there are enough to say. */
export function usualFor(who: AgentId, chats: Chat[]): number | undefined {
  const costs = chats.flatMap((c) => c.messages.filter((m) => m.role === "assistant" && m.agentId === who && !m.council && !m.trip && !m.error && m.cost).map((m) => m.cost!));
  if (costs.length < 3) return undefined;
  costs.sort((a, b) => a - b);
  return costs[Math.floor((costs.length - 1) / 2)];
}

const COMMON = new Set(
  "about after again all also and any are ask asked been before best better between but can could did does doing done each every few find for from get gets getting give going good got had has have help her here him his how into its just keep know less let like list long look made make makes making many maybe more most much need new next not now off one only other our out over own part place plan put quick really right same say see should show some still such sure take tell than thank thanks that the their them then there these they thing things think this time today tomorrow too try two under until use used using very want was way week well were what when where which while who why will with work works would write year years yes yet you your".split(" "),
);

// Words that say something, but not enough on their own: two chats can both wait for spring.
const WEAK = "wait spring summer fall autumn winter season month weekend sale price cost cheap money save start stop help home house people family old big small".split(" ");

/** The words that carry a question's subject, cut to their stems. */
export function stems(t: string): Set<string> {
  const words = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{3,}/g) ?? [];
  return new Set(words.filter((w) => !COMMON.has(w)).map((w) => w.replace(/(?:ing|ies|es|ed|s|y)$/, "")).filter((w) => w.length > 2));
}

const weak = stems(WEAK.join(" "));

type Subjects = { list: { c: Chat; s: Set<string> }[]; seen: Map<string, number> };
const subjects = new WeakMap<Chat, Set<string>>();
let index: { of: Chat[]; is: Subjects } | null = null;

/** Every chat's subject. Worked out once for each chat, as this is asked on every letter you type. */
function subjectsOf(chats: Chat[]): Subjects {
  if (index?.of === chats) return index.is;
  const list = chats
    .filter((c) => c.messages.length)
    .map((c) => {
      const s = subjects.get(c) ?? stems(`${c.title} ${c.messages.find((m) => m.role === "user" && !m.old)?.content.slice(0, 300) ?? ""}`);
      subjects.set(c, s);
      return { c, s };
    });
  const seen = new Map<string, number>();
  for (const { s } of list) for (const w of s) seen.set(w, (seen.get(w) ?? 0) + 1);
  index = { of: chats, is: { list, seen } };
  return index.is;
}

/**
 * An earlier chat that is clearly about the same thing, or nothing. Most of what you typed has to be in it, with at
 * least two words that aren't in lots of your other chats. If it's only two, they have to be most of that chat too.
 */
export function sameSubject(text: string, chats: Chat[]): Chat | undefined {
  if (text.length > 400) return undefined;
  const mine = stems(text);
  if (mine.size < 2) return undefined;
  const { list, seen } = subjectsOf(chats);
  const rare = (w: string) => (seen.get(w) ?? 0) <= Math.max(2, list.length * 0.12);
  let best: { c: Chat; score: number } | undefined;
  for (const { c, s } of list) {
    const both = [...mine].filter((w) => s.has(w));
    if (both.filter(rare).length < 2 || both.every((w) => weak.has(w))) continue;
    const score = both.length / (both.length < 3 ? Math.max(mine.size, s.size) : mine.size);
    if (score >= 0.6 && (!best || score > best.score || (score === best.score && c.updatedAt > best.c.updatedAt))) best = { c, score };
  }
  return best?.c;
}
