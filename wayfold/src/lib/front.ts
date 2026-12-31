import type { AgentId } from "./crew";
import { stuck, type Goal } from "./goals";
import type { Kept, KeptUpdate } from "./kept";
import { plain } from "./lists";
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

/** What Wayfold calls a chat until you or Claude name it: its first words, ending at a whole one. */
export const firstWords = (text: string) => (gist(text, 60) || text).slice(0, 61);

export function ago(at: number, now = Date.now()): string {
  const d = Math.max(0, now - at);
  const say = (n: number, one: string) => (n === 1 ? `${/^h/.test(one) ? "an" : "a"} ${one} ago` : `${n} ${one}s ago`);
  if (d < 2 * MINUTE) return "just now";
  if (d < HOUR) return say(Math.floor(d / MINUTE), "minute");
  if (d < DAY) return say(Math.floor(d / HOUR), "hour");
  return say(Math.floor(d / DAY), "day");
}

export type To = { chat: string } | { kept: true } | { goal: string };
export type Story = {
  key: string; // what to remember when you set it aside
  kind: "asks" | "changed" | "back" | "going";
  title: string;
  note: string;
  to: To;
};

/** The latest change found to a kept answer. */
export const changeOf = (k: Kept): KeptUpdate | undefined => k.updates.find((u) => u.verdict === "changed");

/** Up to two things for the front page, most pressing first. */
export function stories(chats: Chat[], kept: Kept[], live: Record<string, Trip>, aside: ReadonlySet<string>, now = Date.now(), goals: Goal[] = []): Story[] {
  const news: (Story & { rank: number; at: number })[] = [];
  for (const k of kept) {
    const u = changeOf(k);
    if (!u || now - u.at > STALE) continue;
    news.push({ rank: 1, at: u.at, key: `kept:${u.id}`, kind: "changed", title: gist(u.body, 110), note: k.question, to: { kept: true } });
  }
  for (const g of goals) {
    const to = { goal: g.id };
    if (g.need) news.push({ rank: 0, at: g.need.at, key: `need:${g.id}:${g.need.at}`, kind: "asks", title: g.need.title, note: `${g.name}. ${gist(g.need.text, 110)}`, to });
    else if (stuck(g)) news.push({ rank: 0, at: g.did[0]?.at ?? now, key: `stuck:${g.id}:${g.turn}:${g.did[0]?.id}`, kind: "asks", title: `“${g.name}” has stopped`, note: "Its last three checks failed.", to });
    else if (g.at && now - g.at < STALE) news.push({ rank: 1, at: g.at, key: goalKey(g), kind: "back", title: `News on “${g.name}”`, note: gist(g.did.find((d) => d.found === "changed")?.text ?? "", 150), to });
  }
  for (const c of chats) {
    const m: Msg | undefined = current(c.messages).findLast((x) => x.trip?.stops.length);
    if (!m?.trip) continue;
    const t = latestOf(m.trip, live[m.id]);
    const to = { chat: c.id };
    const name = t.name || c.title;
    const back = m.at ?? t.at;
    const on = t.stops.find((s) => s.state === "going");
    if (t.state === "paused") news.push({ rank: 0, at: now, key: `asks:${t.id}:${t.leg}:${t.read}`, kind: "asks", title: `“${name}” needs you`, note: t.why === "limit" ? "It has reached the spending limit you set." : "One step couldn’t be finished.", to });
    else if (t.state === "done" && now - back < STALE) news.push({ rank: 2, at: back, key: `back:${t.id}:${t.leg}`, kind: "back", title: `“${name}” is finished`, note: gist(m.content, 110) || `Finished ${ago(back, now)}`, to });
    else if (t.state === "going") news.push({ rank: 3, at: t.at, key: `going:${t.id}:${t.leg}`, kind: "going", title: `“${name}” is under way`, note: on ? `${AGENTS[on.who].name}: ${gist(on.task, 96)}` : "Just starting.", to });
  }
  return news
    .filter((n) => !aside.has(n.key))
    .sort((a, b) => a.rank - b.rank || b.at - a.at)
    .slice(0, 2)
    .map(({ rank: _r, at: _a, ...s }) => s);
}

const goalKey = (g: Goal) => `goal:${g.id}:${g.at}`;
/** What to remember once you've looked at a goal. */
export const seenGoal = (g: Goal): string[] => (g.at ? [goalKey(g)] : []);
/** How many goals need you, or have news you haven't seen. */
export const goalCount = (goals: Goal[], aside: ReadonlySet<string>) => goals.filter((g) => g.need || stuck(g) || (g.at && !aside.has(goalKey(g)))).length;

/** How many kept answers have changed since you last looked. */
export const changedCount = (kept: Kept[], aside: ReadonlySet<string>) => kept.filter((k) => ((u) => u && !aside.has(`kept:${u.id}`))(changeOf(k))).length;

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
