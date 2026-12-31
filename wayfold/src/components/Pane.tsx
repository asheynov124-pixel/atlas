"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AGENTS, COUNCIL, CREW, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import { appOf, baseOf, filesAt, filesOf, savedKey, titleOf, versionsOf, type Made } from "@/lib/apps";
import { buildReply } from "@/lib/builder";
import { ACCEPT, MOST, attach, fits, readFile, saveData, type FileRef } from "@/lib/files";
import { ago, changeOf, firstWords, gist, seenGoal, type Face } from "@/lib/front";
import { setNow, useNowSay } from "@/lib/now";
import type { Kept } from "@/lib/kept";
import { roadsOf } from "@/lib/lists";
import type { Route, Screen } from "@/lib/route";
import { suggestSkill, type SkillInfo } from "@/lib/skills";
import { attached, blankIn, NEXT, type Idea, type Kind } from "@/lib/ideas";
import { leftToday, money, roomToday } from "@/lib/spend";
import { bringBack, current, replaceFrom, startedAt as chatStart, toApiMessages, uid, versionsAfter, type Chat, type CouncilPart, type Msg } from "@/lib/store";
import { streamReply } from "@/lib/stream";
import { DEFAULT_CAP, GOAL_MAX, again, away as isAway, latestOf, type Trip } from "@/lib/trips";
import type { Trips } from "./useTrips";
import * as vault from "@/lib/vault";
import type { Next } from "@/lib/waiting";
import { WORD, wordOf } from "@/lib/word";
import { fileName, noMarks } from "@/lib/work";
import { stillRough } from "@/lib/work-log";
import { withNote, type You } from "@/lib/you";
import { AppsView, OneApp } from "./AppsView";
import { Bench, type Version } from "./Bench";
import { Composer, type BoxProps, type Menu } from "./Composer";
import { I, Icon, Mark } from "./Figures";
import { BigPicture, FileCard } from "./Files";
import { Home } from "./Home";
import { GoalPage, OnItView } from "./OnIt";
import type { Alerts } from "./useAlerts";
import type { Goals } from "./useGoals";
import { Light } from "./Light";
import { KeptView, type CheckNote, type Checking } from "./KeptView";
import { Question } from "./Question";
import { moreFor, Reply, type ReplyAct } from "./Reply";
import { Sheet } from "./Sheet";
import { AnswerSheet, PlusSheet, PortalSheet, RoadsSheet, SkillsSheet, ThinkSheet, WhoSheet } from "./Sheets";
import { CapChoice, TripAsks, dollars, isStuck, type TripActs } from "./TripCard";

const NAMES = Object.fromEntries(CREW.map((a) => [a.id, a.name]));
const FOLD_MS = 250; // the page making way for a copy
const BESIDE = 880; // wide enough for the workspace next to the chat
const ROOMY = 860; // wide enough for something beside the answer
const TOO_MANY = `Up to ${MOST} files fit in one message.`;

/** Where the last message of yours is, at or before `upto`, or -1. */
function lastQuestion(messages: Msg[], upto = messages.length - 1): number {
  return messages.slice(0, upto + 1).map((m) => m.role).lastIndexOf("user");
}

/** The last answer that holds files. */
const lastMade = (messages: Msg[]) => current(messages).findLast((m) => !m.streaming && filesOf(m))?.id;

/** Whether the latest thing here is a plan, or a try at one: what you say next is about it. */
const planned = (messages: Msg[]) => current(messages).at(-1)?.trip?.state === "plan";

/** What a plan is for: your first request, and what you've said about the plan since. `ask` is that for whoever plans it, with the plan you were looking at. */
function goalOf(messages: Msg[]): { goal: string; ask: string; cap: number } {
  const live = current(messages);
  const end = lastQuestion(live);
  const words = [live[end]?.content ?? ""];
  let at = end;
  for (let q = lastQuestion(live, at - 1); q >= 0 && planned(live.slice(0, at)); q = lastQuestion(live, at - 1)) {
    at = q;
    if (live[at].content.length <= GOAL_MAX) words.unshift(live[at].content); // too long, it was turned down, and you've put it another way since
  }
  const first = words[0];
  const said = words.slice(1).map((t) => `- ${t}`);
  const plan = live.slice(at, end).findLast((m) => m.trip?.stops.length)?.trip;
  const cap = plan?.cap ?? DEFAULT_CAP;
  if (!said.length) return { goal: first, ask: first, cap };
  const goal = `${first}\n\nWhat they said while it was being planned, oldest first. The plan takes it in:\n${said.join("\n")}`;
  const steps = plan?.stops.map((s, i) => `${i + 1}. ${NAMES[s.who]}: ${s.task}`).join("\n");
  const ask = [first, steps && `They were shown this plan:\n${steps}`, `What they said since, oldest first. Make the whole plan again with all of it taken in:\n${said.join("\n")}`].filter(Boolean).join("\n\n");
  return { goal, ask: ask.length > GOAL_MAX ? goal : ask, cap };
}

const notSent = (names: string[]) =>
  names.length ? `This answer couldn’t see ${names.map((n) => `“${n}”`).join(", ")}. ${names.length > 1 ? "They’re" : "It’s"} too big to send along again, or no longer on this device.` : undefined;

export const touch = () => window.matchMedia("(pointer: coarse)").matches;

const setChats = vault.chats.set;
const setKept = vault.kept.set;

export function patchChat(chatId: string, fn: (c: Chat) => Chat) {
  setChats((list) => list.map((c) => (c.id === chatId ? fn(c) : c)));
}
function patchMsg(chatId: string, msgId: string, fn: (m: Msg) => Msg) {
  patchChat(chatId, (c) => ({ ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) }));
}

export type Toast = { text: string; undo?: () => void; open?: () => void };

/** Do this, and let the message box glide from where it was to its new place. A plain cut where that isn't wanted or can't be done. */
function glide(fn: () => void) {
  if (!document.startViewTransition || touch() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return fn();
  const root = document.documentElement;
  root.classList.add("sending");
  const t = document.startViewTransition(() => flushSync(fn));
  const over = () => root.classList.remove("sending");
  t.finished.then(over, over);
  t.ready.catch(() => {}); // skipped, such as when the window is resized: the page is right either way
}

type Open = { is: Exclude<Menu, "skills"> | "roads" | "cap" } | { is: "picture"; file: FileRef } | { is: "skills"; typed?: string } | { is: "portal" | "else" | "more"; msg: string };

/** An older version of the app you chose to look at, and the last answer with files at the time. Once there's a newer one, that shows. */
type View = { n: number; newest?: string };
/** What you wrote while a reply was on its way. It goes when that's done. Held, it goes back to the box instead. */

/** What every screen shares. */
export type Shared = {
  chats: Chat[];
  apps: Made[];
  kept: Kept[];
  loaded: boolean;
  skills: SkillInfo[];
  you: You;
  name: string;
  spent: number;
  left: number | null;
  checking: Checking;
  checkNotes: Record<string, CheckNote>;
  running: ReadonlySet<string>; // chats with a reply on its way
  isRunning: (chatId: string) => boolean; // the same, right even before the next render
  begin: (chatId: string) => AbortController;
  end: (chatId: string, ctrl: AbortController, wrong: boolean) => void; // wrong: it was stopped, or didn't go well
  stop: (chatId: string) => void;
  broke: (chatId: string) => boolean; // its last reply ended wrong
  nexts: Readonly<Record<string, Next>>; // by chat, what waits to go
  setNext: (chatId: string, next?: Next) => Next | undefined; // gives back what was there
  go: (key: number, to: Route) => void;
  leave: (key: number) => void; // the chat this screen was on is gone
  mine: (id: string) => boolean; // this window deleted it
  hold: (key: number, unsent: { draft: string; files: FileRef[] }) => void;
  openChat: (id: string, key?: number) => void;
  openMenu: (id: string) => void;
  openSpend: (paused: boolean) => void;
  me: ReactNode; // the button that opens the menu
  charge: (usd: number) => void;
  setToast: (t: Toast | null) => void;
  changeYou: (y: You) => void;
  hand: (f: File) => Promise<boolean>;
  trips: Trips;
  goals: Goals;
  alerts: Alerts;
  checkKept: (k: Kept) => Promise<void>;
  stopCheck: () => void;
  removeKept: (id: string) => void;
  aside: ReadonlySet<string>; // news you've seen or set aside
  setAside: (...keys: string[]) => void;
  bringBack: (key: string) => void;
};

type Props = {
  screen: Screen;
  sh: Shared;
  place: number; // counting from 1
  focused: boolean;
  many: boolean;
  onFocus: () => void;
  onSplit?: () => void; // when there's room for another
  onClose: (unsent: { draft: string; files: FileRef[] }) => void;
};

/** What a chat said before you edited or retried it. */
function Earlier({ name, messages, open, busy, onToggle, onUse, onPicture, act }: { name: string; messages: Msg[]; open: boolean; busy: boolean; onToggle: () => void; onUse: () => void; onPicture: (f: FileRef) => void; act: (what: ReplyAct, id: string) => void }) {
  return (
    <div className="earlier">
      <button className="fold" onClick={onToggle} aria-expanded={open}>
        <Icon d={I.past} size={16} />
        {open ? `Hide ${name.toLowerCase()}` : name}
      </button>
      {open && (
        <>
          {messages.map((m) => (m.role === "user" ? <Question key={m.id} m={m} busy onPicture={onPicture} /> : <Reply key={m.id} m={m} last={false} past busy wide={false} copied={false} act={act} />))}
          <button className="btn" onClick={onUse} disabled={busy}>
            Go back to this version
          </button>
        </>
      )}
    </div>
  );
}

/** Above an old answer that a later check found to have changed. */
function Since({ k, at, onOpen }: { k?: Kept; at?: number; onOpen: () => void }) {
  const u = k && changeOf(k);
  if (!u || (at && u.at < at)) return null;
  return (
    <aside className="since">
      <b>Since then</b>
      <p>{gist(u.body, 220)}</p>
      <small>
        Found {ago(u.at)}.{" "}
        <button className="txt" onClick={onOpen}>
          See what changed
        </button>
      </small>
    </aside>
  );
}

/** One screen: the front page, a chat or your kept questions. */
export function Pane({ screen, sh, place, focused, many, onFocus, onSplit, onClose }: Props) {
  const chats = sh.chats;
  const { kept, skills, you, name } = sh;
  const [draft, setDraft] = useState(screen.draft ?? "");
  const [adding, setAdding] = useState<FileRef[]>(screen.files ?? []);
  const [newAgent, setNewAgent] = useState<Pick>("auto");
  const [newModel, setNewModel] = useState<ModelKey>(AGENTS.blip.model);
  const [newSkill, setNewSkill] = useState<string | undefined>(undefined);
  const [newThink, setNewThink] = useState<ThinkKey>("auto");
  const [three, setThree] = useState(false); // your next question goes to all three
  const [tripping, setTripping] = useState(false); // your next message is a bigger job
  const [folding, setFolding] = useState(false);
  const [sheet, setSheet] = useState<Open | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const [over, setOver] = useState(false); // a file is being dragged over this screen
  const [openPast, setOpenPast] = useState<number | null>(null); // the earlier version being looked at
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState<{ chat: string; view?: View; shut?: boolean }>({ chat: "" }); // the workspace: the older version you chose to look at, and whether you closed it
  const mainRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const foldRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const sending = useRef(false);
  const refocus = useRef(false); // you sent from the front page: the next letters are for the chat
  const typingIn = useRef(false);
  const lastOn = useRef(""); // the chat that was here
  const route = screen.route;
  const go = (to: Route) => sh.go(screen.key, to);

  // Somewhere new: close what was open here, and start at the latest message.
  useEffect(() => {
    stick.current = true;
    if (route.view !== "chat") opened.current = "";
    setSheet(null);
    setOpenPast(null);
  }, [route]);

  // One page or two depends on the room this screen has, not the window: there may be others beside it.
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const roomy = width >= ROOMY;

  // On a slow connection you can be typing before the app has woken up. Pick up what's already in the box.
  useEffect(() => {
    const early = taRef.current?.value;
    if (early) setDraft((d) => d || early);
  }, []);

  // Somewhere to write is the first thing on a computer. On a phone the keyboard would cover the page.
  useEffect(() => {
    if (sh.loaded && !many && route.view === "home" && !touch()) taRef.current?.focus();
  }, [sh.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ready for the question. Not until the menu has closed: nothing behind it can take the cursor.
  useEffect(() => {
    if (three || tripping) taRef.current?.focus();
  }, [three, tripping]);

  // "New chat" was pressed, or this screen was just added.
  useEffect(() => {
    if (!screen.fresh) return;
    startAfresh();
    if (!touch()) setTimeout(() => taRef.current?.focus(), 50); // on a phone the keyboard would cover the page
  }, [screen.fresh]);

  /** The next new chat starts with nobody and nothing chosen. */
  function startAfresh() {
    setNewAgent("auto");
    setNewModel(AGENTS.blip.model);
    setNewSkill(undefined);
    setNewThink("auto");
    setThree(false);
    setTripping(false);
  }

  // If Back closes this screen, what you'd written can still be brought back.
  useEffect(() => sh.hold(screen.key, { draft, files: adding }), [draft, adding]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = useMemo(() => (route.view === "chat" && chats.find((c) => c.id === route.id)) || null, [chats, route]);
  const pick: Pick = active ? (active.autoPick ? "auto" : active.agentId) : newAgent;
  const model: ModelKey = active ? active.model : newModel;
  const agent = pick === "auto" ? null : AGENTS[pick];
  const skillId = active ? active.skillId : newSkill;
  const think: ThinkKey = (active ? active.think : newThink) ?? "auto";
  const busy = !!active && sh.running.has(active.id);
  // The chat this screen is on, right even before the next render.
  const chatNow = useRef<string | undefined>(undefined);
  chatNow.current = active?.id;
  const skill = skills.find((k) => k.id === skillId);
  const shown = useMemo(() => (active ? current(active.messages) : []), [active]);
  // Reading every answer for apps on each streamed word would be wasteful, so wait for it to finish.
  const finished = shown.findLast((m) => m.role === "assistant" && !m.streaming);
  const lastDone = `${finished?.id}:${finished?.at}:${shown.filter((m) => m.trip?.state === "done").length}`; // a result can arrive in a message that was already there: a job's, or one written in another window
  const apps = useMemo(() => versionsOf(shown.filter((m) => !m.streaming)), [lastDone, shown.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const versions = useMemo(() => {
    const done = shown.filter((m) => !m.streaming);
    const at = [...apps.keys()].map((id) => done.findIndex((m) => m.id === id));
    return at.map((i, k): Version => {
      const files = filesOf(done[i]) ?? [];
      return { id: done[i].id, n: k + 1, at: done[i].at, asked: done[lastQuestion(done, i)]?.content || undefined, rough: stillRough(done.slice(i, at[k + 1])), files, title: titleOf(files) };
    });
  }, [apps]); // eslint-disable-line react-hooks/exhaustive-deps
  const made = useMemo(() => lastMade(shown), [apps]); // eslint-disable-line react-hooks/exhaustive-deps
  const out = shown.some((m) => isAway(m.trip)); // a trip from this chat is under way
  const roads = useMemo(() => (active ? roadsOf(active, chats) : []), [active, chats]);
  const keptIds = useMemo(() => new Set(kept.map((k) => k.msgId)), [kept]);
  const goal = route.view === "goal" ? sh.goals.list.find((g) => g.id === route.id) : undefined;
  // Looking at something is having seen it.
  const tripDone = shown.findLast((m) => m.trip?.state === "done")?.trip;
  useEffect(() => {
    if (tripDone) sh.setAside(`back:${tripDone.id}:${tripDone.leg}`);
    if (route.view === "kept") sh.setAside(...kept.flatMap((k) => (changeOf(k) ? [`kept:${changeOf(k)!.id}`] : [])));
    if (goal) sh.setAside(...seenGoal(goal));
  }, [tripDone, route.view, kept, goal]); // eslint-disable-line react-hooks/exhaustive-deps

  const tripAt = useRef("");
  const takesAt = useRef("");
  const opened = useRef("");
  // Follow the reply as it is written, unless the reader scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !active) return;
    // A trip is read from its top: once when the plan is ready, and once when the work is back.
    const last = current(active.messages).at(-1);
    if (last?.trip?.stops.length) {
      const now = `${last.id}:${last.trip.state === "done"}`;
      if (now !== tripAt.current) {
        tripAt.current = now;
        const top = [...el.querySelectorAll("article.reply")].at(-1);
        if (top) el.scrollTop += top.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
      }
      return;
    }
    // Three takes too: once when they start, and once when the verdict does. Not if you're in the middle of reading one.
    const takes = last?.council ? `${last.id}:${!!last.verdict?.content}` : "";
    const moved = takes !== takesAt.current;
    takesAt.current = takes;
    if (!stick.current) return;
    // Opening a chat starts at its latest question. Its answer is right below.
    if (opened.current !== active.id) {
      opened.current = active.id;
      const turn = [...el.querySelectorAll<HTMLElement>(".turn")].at(-1);
      if (!last?.streaming && turn) {
        el.scrollTop = Math.max(0, turn.offsetTop - 18); // with the room above it that a short chat has
        return;
      }
    }
    // A verdict or an app is read from its top, not its end.
    const answers = el.querySelectorAll("article.reply");
    const top = answers[answers.length - 1]?.querySelector(".takes, [data-top]");
    if (takes && (!moved || (last?.verdict?.content && top?.querySelector(".answer:not([hidden])")))) return;
    // What an answer rests on comes in below it once it's done. The end of the answer stays in view.
    const prose = !top && !last?.streaming && last?.sources?.length ? answers[answers.length - 1]?.querySelector(".prose") : null;
    if (prose) {
      el.scrollTop += prose.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom + 70;
      return;
    }
    el.scrollTop = top && !last?.streaming ? el.scrollTop + top.getBoundingClientRect().top - el.getBoundingClientRect().top - 12 : el.scrollHeight;
  }, [active]);

  // Every other page opens at the top.
  useEffect(() => {
    if (scrollRef.current && route.view !== "chat") scrollRef.current.scrollTop = 0;
  }, [route]);

  /** One thing at a time in a chat: a reply, or a copy opening. Refs, so it's right even before the next render. */
  function occupied() {
    return foldRef.current || (!!chatNow.current && sh.isRunning(chatNow.current));
  }

  /** Free to start, and within today's limit. Over the limit, it asks first. */
  function clear() {
    if (occupied()) return false;
    if (roomToday()) return true;
    sh.openSpend(true);
    return false;
  }

  /** What had the cursor is gone or switched off: the next letters go to the message box, or on a touch screen, where that brings the keyboard up, it goes to the newest answer. Never away from somewhere you've moved to. */
  function keepCursor() {
    setTimeout(() => {
      const on = document.activeElement as HTMLButtonElement | null;
      if ((on && on !== document.body && !on.disabled) || document.querySelector("dialog[open]")) return;
      const box = taRef.current;
      const answers = mainRef.current?.querySelectorAll<HTMLElement>(".turn > .reply h3[tabindex]") ?? [];
      (!touch() && box?.offsetParent ? box : [...answers].at(-1))?.focus({ preventScroll: true });
    }, 60);
  }

  function setAgent(id: Pick) {
    setSheet(null);
    if (active) patchChat(active.id, (c) => (id === "auto" ? { ...c, autoPick: true } : { ...c, agentId: id, autoPick: false, model: AGENTS[id].model }));
    else {
      setNewAgent(id);
      setTripping(false); // you'd rather ask one person, or pressed what was lit to put it out
      setThree(false);
      if (id !== "auto") setNewModel(AGENTS[id].model);
    }
  }

  function setModel(m: ModelKey) {
    if (active) patchChat(active.id, (c) => ({ ...c, model: m }));
    else setNewModel(m);
  }

  function setSkill(id: string | undefined) {
    setSheet(null);
    if (active) patchChat(active.id, (c) => ({ ...c, skillId: id }));
    else setNewSkill(id);
  }

  function setThink(k: ThinkKey) {
    if (active) patchChat(active.id, (c) => ({ ...c, think: k }));
    else setNewThink(k);
  }

  /** Save a Research answer so it can be checked again later. */
  function keep(chat: Chat, id: string) {
    const list = current(chat.messages);
    const index = list.findIndex((x) => x.id === id);
    const m = list[index];
    if (!m) return;
    const questions = list.slice(0, index).filter((x) => x.role === "user");
    const asked = questions.pop();
    if (!asked || kept.some((k) => k.msgId === m.id)) return;
    const now = Date.now();
    // Answers from before this feature have no time of their own, so look back to the start of the chat.
    const answeredAt = m.at ?? chatStart(chat, chats);
    const earlier = questions.slice(-5).map((x) => x.content.slice(0, 1_000));
    setKept((list) => [
      { id: uid(), msgId: m.id, chatId: chat.id, question: asked.content, earlier, answer: m.content, sources: m.sources ?? [], answeredAt, keptAt: now, updates: [] },
      ...list,
    ]);
  }

  /** Read what you picked, dropped or pasted, and hold it by the message box until you send. */
  async function addFiles(list: File[]) {
    if (!list.length) return;
    setSheet(null);
    setReading((n) => n + 1);
    const said: string[] = [];
    let have = adding;
    for (const file of list) {
      if (have.length >= MOST) {
        said.push(TOO_MANY);
        break;
      }
      const got = await readFile(file);
      if ("error" in got) {
        said.push(got.error);
        continue;
      }
      if (!fits([...have, got.ref])) {
        said.push(`${got.ref.name} doesn’t fit in this message with the rest. Send it on its own.`);
        continue;
      }
      const ref = { ...got.ref, id: uid() };
      if (!(await saveData(ref.id, got.data))) said.push(`${ref.name} is here until you close Wayfold: this device wouldn’t store it.`);
      if (got.say) said.push(got.say);
      have = [...have, ref];
      setAdding((now) => [...now, ref]);
    }
    setReading((n) => n - 1);
    if (said.length) sh.setToast({ text: said.join(" ") });
  }

  /** Add your message to a chat, or to a new one, and return that chat. */
  function commitUser(text: string, into: Chat | null, change?: Partial<Chat>, files: FileRef[] = [], as?: AgentId, marks?: Msg["marks"]): Chat {
    const now = Date.now();
    const said: Msg[] = text || files.length ? [{ id: uid(), role: "user", content: text, ...(files.length ? { files } : {}), ...(marks?.length ? { marks } : {}) }] : [];
    const here = into && (vault.chats.get(into.id) ?? into); // another window may have just added to it
    if (here) {
      const next = { ...here, ...change, updatedAt: now, messages: [...here.messages, ...said] };
      setChats((list) => list.map((c) => (c.id === here.id ? next : c)));
      return next;
    }
    const id = uid();
    const chat: Chat = {
      id,
      rootId: id,
      title: firstWords(text) || files[0]?.name || "New chat",
      agentId: as ?? (newAgent === "auto" ? "blip" : newAgent),
      autoPick: newAgent === "auto" && !as,
      model: as ? AGENTS[as].model : newModel,
      skillId: newSkill,
      think: newThink,
      dim: 1,
      createdAt: now,
      updatedAt: now,
      messages: said,
    };
    setChats((list) => [chat, ...list]);
    chatNow.current = id;
    startAfresh();
    refocus.current = !touch();
    go({ view: "chat", id });
    return chat;
  }

  /** `view`: the older version you were looking at, which is then the one to change. */
  async function runReply(chat: Chat, mode?: string, view?: View) {
    const msgId = uid();
    const auto = !!chat.autoPick;
    const from = Date.now();
    const placeholder: Msg = { id: msgId, role: "assistant", content: "", agentId: auto ? undefined : chat.agentId, model: chat.model, streaming: true, skillId: chat.skillId, think: chat.think, ...(view ? { view } : {}) };
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, placeholder] }));
    const ctrl = sh.begin(chat.id);
    setNow(chat.id, msgId, { k: auto ? "picking" : "thinking" }, from);
    stick.current = true;
    // Whoever builds gets the app this chat has made so far, and needs room for it beside your attachments.
    const builds = auto || chat.think === "build" || AGENTS[chat.agentId].method === "build";
    let left: string[] = [];
    let charged = 0;
    const charge = (total: number) => {
      if (total <= charged) return;
      sh.charge(total - charged);
      charged = total;
    };
    let r: Awaited<ReturnType<typeof buildReply>>;
    try {
      const sent = await attach(toApiMessages(chat.messages, NAMES), undefined, builds);
      left = sent.left;
      const base = baseOf(chat.messages);
      const back = view && view.newest === lastMade(chat.messages) ? filesAt(chat.messages, view.n) : null;
      r = await buildReply(
        { agentId: auto ? "auto" : chat.agentId, model: chat.model, messages: sent.messages, mode, skillId: chat.skillId, thinking: chat.think, you: { ...you, name }, base: back && view ? { files: back, version: view.n, latest: base.version } : base, older: (n) => filesAt(chat.messages, n), left: leftToday, chatId: chat.id, store: savedKey(chat.rootId) },
        {
          now: (n) => setNow(chat.id, msgId, n, from),
          spent: charge,
          keep: (part) => {
            if (part.agent) {
              const who = part.agent;
              const m2 = part.model ?? AGENTS[who].model;
              patchChat(chat.id, (c) => ({ ...c, agentId: who, model: m2, autoPick: false }));
              patchMsg(chat.id, msgId, (m) => ({ ...m, agentId: who, model: m2, picked: true }));
            }
            patchMsg(chat.id, msgId, (m) => ({ ...m, content: part.text, thinking: part.thinking || undefined, did: part.did.length ? part.did : undefined, build: part.build ?? m.build }));
          },
        },
        ctrl.signal,
      );
    } catch (e) {
      // Whatever went wrong, the reply ends here, with what it had come to.
      console.error("The reply broke off", e);
      const m = vault.chats.get(chat.id)?.messages.find((x) => x.id === msgId);
      const some = !!(m?.content || m?.did || m?.build);
      r = { text: m?.content ?? "", thinking: m?.thinking, did: m?.did ?? [], build: m?.build && { ...m.build, rough: true }, took: Date.now() - from, cost: charged, broke: true, ...(some ? { note: "Something went wrong in Wayfold, so this stopped here. What was done so far is kept." } : { error: "Something went wrong in Wayfold, so there’s no answer. Try again." }) };
    }
    setNow(chat.id, msgId, null);
    patchMsg(chat.id, msgId, (m) => ({
      ...m,
      content: r.text,
      streaming: false,
      cost: r.cost,
      note: [r.note, notSent(left)].filter(Boolean).join(" ") || undefined,
      error: r.error,
      thinking: r.thinking,
      sources: r.sources,
      remember: r.remember,
      did: r.did.length ? r.did : undefined,
      took: r.took,
      build: r.build,
      at: Date.now(),
    }));
    charge(r.cost);
    sh.end(chat.id, ctrl, !!r.broke);
  }

  /** Ask for a plan. Nothing starts until you've seen it. */
  async function planTrip(chat: Chat) {
    const msgId = uid();
    const { goal, ask, cap } = goalOf(chat.messages);
    const blank: Trip = { id: uid(), leg: 1, name: "", goal, stops: [], cap, paid: 0, now: 0, state: "plan", read: 0, at: Date.now() };
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, { id: msgId, role: "assistant", content: "", streaming: true, status: "Making the plan", trip: blank }] }));
    const ctrl = sh.begin(chat.id);
    setNow(chat.id, msgId, { k: "thinking" });
    stick.current = true;
    let r: { name?: string; stops?: { who: AgentId; task: string }[]; cost?: number; error?: string };
    try {
      const res = await fetch("/api/trips/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal: ask, notes: you.notes }), signal: ctrl.signal });
      if (res.status === 401) window.location.href = "/login";
      r = (await res.json()) as typeof r;
    } catch {
      r = { error: ctrl.signal.aborted ? "Stopped." : "Couldn’t reach Wayfold. Check your connection." };
    }
    const name = r.name || "Your job";
    const stops = r.stops?.map((s) => ({ id: uid(), ...s }));
    patchMsg(chat.id, msgId, (m) => ({ ...m, streaming: false, status: undefined, cost: r.cost, at: Date.now(), ...(stops ? { trip: { ...blank, name, stops, at: Date.now() } } : { error: r.error ?? "The plan didn’t come through. Try again." }) }));
    setNow(chat.id, msgId, null);
    const named = [chat.messages[0]?.content.slice(0, 60), firstWords(chat.messages[0]?.content ?? ""), ...chat.messages.map((m) => m.trip?.name)]; // by Wayfold. A title of your own stays
    if (stops) patchChat(chat.id, (c) => (named.includes(c.title) ? { ...c, title: name } : c));
    sh.charge(r.cost ?? 0);
    sh.end(chat.id, ctrl, !stops);
  }

  const tripRef = useRef<TripActs>(null as unknown as TripActs);
  tripRef.current = {
    change: (id, fn) => {
      if (active) patchMsg(active.id, id, (m) => (m.trip?.state === "plan" ? { ...m, trip: { ...fn(m.trip), at: Date.now() } } : m));
    },
    start: (id, anew) => {
      if (!active || !clear()) return;
      // Started after all, though you'd asked for changes and no new plan came: what you asked for is folded away. Never an answer to something else.
      const after = shown.slice(shown.findIndex((m) => m.id === id) + 1);
      if (after.length && !anew && after.every((m) => m.role === "user" || m.trip)) patchChat(active.id, (c) => ({ ...c, messages: replaceFrom(c.messages, after[0].id) }));
      sh.trips.start(id, anew);
      keepCursor();
    },
    tell: (id, order) => {
      sh.trips.tell(id, order);
      keepCursor();
    },
    redo: (id, i, note, all) => {
      const here = active && (vault.chats.get(active.id) ?? active);
      const m = here?.messages.find((x) => x.id === id);
      if (!here || !m?.trip || !clear()) return;
      const next: Msg = { id: uid(), role: "assistant", content: "", trip: again(m.trip, i, note, all, { trip: uid() }) };
      stick.current = true;
      setChats((list) => list.map((c) => (c.id === here.id ? { ...c, updatedAt: Date.now(), messages: [...replaceFrom(c.messages, id), next] } : c)));
      sh.trips.start(next.id);
      keepCursor();
    },
    // If you've asked for changes since and no new plan came, it's planned with those.
    replan: (id) => void redo((shown.at(-1)?.trip && shown.at(-1)?.id) || id),
  };
  const tripActs = useMemo<TripActs>(
    () => ({
      change: (...a) => tripRef.current.change(...a),
      start: (...a) => tripRef.current.start(...a),
      tell: (...a) => tripRef.current.tell(...a),
      redo: (...a) => tripRef.current.redo(...a),
      replan: (...a) => tripRef.current.replan(...a),
    }),
    [],
  );

  async function runCouncil(chat: Chat) {
    const msgId = uid();
    const council: CouncilPart[] = COUNCIL.map((id) => ({ agentId: id, content: "", done: false }));
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, { id: msgId, role: "assistant", content: "", streaming: true, council }] }));
    const ctrl = sh.begin(chat.id);
    const from = Date.now();
    setNow(chat.id, msgId, { k: "answering" }, from);
    stick.current = true;
    const live = current(chat.messages);
    const { messages: history, left } = await attach(toApiMessages(live.slice(0, lastQuestion(live) + 1), NAMES));
    await Promise.all(
      COUNCIL.map(async (id) => {
        const setPart = (fn: (p: CouncilPart) => CouncilPart) =>
          patchMsg(chat.id, msgId, (m) => ({ ...m, council: m.council?.map((p) => (p.agentId === id ? fn(p) : p)) }));
        const r = await streamReply(
          { agentId: id, model: AGENTS[id].model, messages: history, mode: "council", skillId: chat.skillId, thinking: chat.think, you: { ...you, name } },
          (live) => setPart((p) => ({ ...p, content: live.text })),
          ctrl.signal,
        );
        setPart((p) => ({ ...p, content: r.text, done: true, error: r.error, note: r.note, cost: r.cost }));
        sh.charge(r.cost);
      }),
    );
    // Then one call from the three, unless you stopped it or fewer than two of them answered.
    const takes = vault.chats.get(chat.id)?.messages.find((m) => m.id === msgId)?.council?.filter((p) => p.content.trim() && !p.error) ?? [];
    if (takes.length > 1 && !ctrl.signal.aborted) {
      const setVerdict = (verdict: Msg["verdict"]) => patchMsg(chat.id, msgId, (m) => ({ ...m, verdict }));
      setVerdict({ content: "", done: false });
      const r = await streamReply(
        {
          agentId: "blip",
          model: "sonnet",
          messages: [...history, { role: "assistant", content: takes.map((p) => `**${NAMES[p.agentId]}:** ${p.content}`).join("\n\n") }, { role: "user", content: "Read the three takes and give me the verdict." }],
          mode: "verdict",
          you: { ...you, name },
        },
        (live) => setVerdict({ content: live.text, done: false }),
        ctrl.signal,
      );
      setVerdict({ content: r.text, done: true, ...(r.text ? { note: r.error ?? r.note } : { error: r.error ?? r.note }), cost: r.cost });
      sh.charge(r.cost);
    }
    setNow(chat.id, msgId, null);
    patchMsg(chat.id, msgId, (m) => ({ ...m, streaming: false, took: Date.now() - from, note: notSent(left) }));
    sh.end(chat.id, ctrl, ctrl.signal.aborted || !takes.length);
  }

  // The idea that's in the box, and what was picked before it.
  type Before = { kind: Kind | "auto"; model: ModelKey };
  const ideaRef = useRef<{ idea: Idea; was: Before }>(undefined);
  const kindNow = (): Before => ({ kind: tripping ? "trip" : three ? "three" : newAgent, model: newModel });
  function choose({ kind, model }: Before) {
    setThree(kind === "three");
    setTripping(kind === "trip");
    setNewAgent(kind === "three" || kind === "trip" ? "auto" : kind);
    setNewModel(model);
  }

  function takeIdea(i: Idea) {
    const now = ideaRef.current;
    const mine = draft.trim() && draft !== now?.idea.text; // words of your own
    const old = { draft, idea: now, kind: kindNow() };
    ideaRef.current = { idea: i, was: now && now.idea.for === old.kind.kind ? now.was : old.kind };
    choose({ kind: i.for, model: i.for === "three" || i.for === "trip" ? newModel : AGENTS[i.for].model });
    setDraft(i.text);
    sh.setToast(
      mine
        ? {
            text: "Your message was replaced.",
            undo: () => {
              ideaRef.current = old.idea;
              choose(old.kind);
              setDraft(old.draft);
            },
          }
        : null,
    );
  }

  // The box is empty again, so the idea's pick goes too. One you made yourself stays.
  useEffect(() => {
    const now = ideaRef.current;
    if (draft || !now) return;
    ideaRef.current = undefined;
    if (kindNow().kind === now.idea.for) choose(now.was);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  /** What's in the box, ready to go. If an idea still has a blank in it, nothing goes: the cursor goes to the blank. */
  function filled(): string | undefined {
    const idea = ideaRef.current?.idea.text;
    if (!idea) return draft;
    const text = adding.length ? attached(draft) : draft;
    const left = blankIn(text, idea);
    if (!left) {
      sh.setToast(null); // it may still be asking for the blank
      return text;
    }
    const word = text.slice(...left);
    const at = draft.indexOf(word);
    sh.setToast({ text: `Fill in “${word.slice(1, -1)}” first.` });
    const go = () => (taRef.current?.focus(), taRef.current?.setSelectionRange(at, at + word.length));
    if (sheet) setTimeout(go, 60); // once the menu has closed
    else go();
  }

  // Three takes were for the question you had in mind, not for whichever chat you open next.
  useEffect(() => {
    if (active) setThree(false);
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Send what's in the box. `as` is who the front page said would answer. */
  function send(as?: AgentId, marks?: Msg["marks"], said?: string) {
    if (sending.current || (!(said ?? draft).trim() && !adding.length) || reading || (route.view === "chat" && !active)) return;
    const words = said ?? filled();
    if (words === undefined) return;
    const text = words.trim();
    const was = active && busy ? sh.nexts[active.id] : undefined;
    const job = !three && (active ? planned(active.messages) : tripping); // a bigger job, or a change to its plan
    if (job && adding.length) return sh.setToast({ text: "A bigger job can’t take photos or files yet. Remove them, or put what matters in words." });
    if ((was?.files.length ?? 0) + adding.length > MOST) return sh.setToast({ text: TOO_MANY });
    if (active && busy) {
      // A reply is on its way: this goes when it's done. Written twice, it goes as one message.
      sh.setNext(active.id, { text: [was?.text, text].filter(Boolean).join("\n\n"), files: [...(was?.files ?? []), ...adding], three: three || was?.three, view: older });
      setDraft("");
      setAdding([]);
      setThree(false);
      return;
    }
    if (!clear()) return;
    const who = job || three ? undefined : as;
    const cut = draft.length - draft.trimStart().length;
    const hits = who && marks?.map(([a, b]): [number, number] => [a - cut, b - cut]).filter(([a, b]) => a >= 0 && b <= text.length);
    const set = () => {
      sending.current = false;
      ideaRef.current = undefined;
      setDraft("");
      setAdding([]);
      setThree(false);
      setTripping(false);
      const chat = commitUser(text, active, undefined, adding, who, hits);
      void (three ? runCouncil(chat) : job ? planTrip(chat) : runReply(chat, undefined, older));
      keepCursor();
    };
    if (active && !touch()) taRef.current?.focus();
    if (active || !roomy || many) return set();
    sending.current = true; // the page changes on the next frame: a second press before then mustn't send twice
    glide(set);
  }

  function stop() {
    if (active) sh.stop(active.id);
    keepCursor();
  }

  // On its way back to the box. If this screen closes before it's there, it waits for the next one that shows the chat.
  const taken = useRef<{ id: string; was: Next }>(undefined);
  useEffect(() => void (taken.current = undefined), [draft, adding]);
  useEffect(() => () => void (taken.current && sh.setNext(taken.current.id, { ...taken.current.was, held: true })), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Take back what was waiting to go, into the box. */
  function takeBack(id: string) {
    const was = sh.setNext(id);
    if (!was) return;
    taken.current = { id, was };
    setDraft((d) => [was.text, d].filter((t) => t.trim()).join("\n\n"));
    setAdding((list) => [...was.files, ...list]); // it may be more than fit: send() says so
    if (was.three) setThree(true);
    keepCursor();
  }

  // A reply is done: what you wrote meanwhile goes now, whichever chat you're looking at. If it was stopped or went
  // wrong, that may have changed what you want to say, so it goes back in the box instead, on whichever screen has that chat.
  useEffect(() => {
    for (const [id, was] of Object.entries(sh.nexts)) {
      if (was.held) {
        if (id === active?.id) takeBack(id);
        continue;
      }
      if (place > 1 || sh.isRunning(id) || !sh.setNext(id)) continue; // the first screen sends for them all, or it would go twice
      const chat = vault.chats.get(id);
      const broke = !chat || sh.broke(id);
      if (broke || !roomToday()) {
        sh.setNext(id, { ...was, held: true });
        if (!broke) sh.setToast({ text: "Your next message is waiting: today’s limit was reached.", open: () => sh.openSpend(true) });
        continue;
      }
      const next = commitUser(was.text, chat, undefined, was.files);
      const follow = stick.current;
      void (was.three ? runCouncil(next) : planned(chat.messages) ? planTrip(next) : runReply(next, undefined, was.view));
      if (id !== active?.id) stick.current = follow; // it's on another screen: this one stays where you were reading
    }
  }, [sh.running, sh.nexts, active?.id, place]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Copy a chat, up to and including its message number `upto`, into a new one, and carry on there. */
  function branch(from: Chat, upto: number, then?: (c: Chat) => void) {
    if (occupied()) return;
    const now = Date.now();
    const began = chatStart(from, chats);
    const chat: Chat = {
      ...from,
      id: uid(),
      dim: Math.max(...chats.filter((c) => c.rootId === from.rootId).map((c) => c.dim)) + 1,
      forkedFrom: from.title,
      pinned: undefined,
      createdAt: now,
      updatedAt: now,
      messages: current(from.messages).slice(0, upto + 1).map((m) => ({ ...m, streaming: false, ...(m.role === "assistant" ? { at: m.at ?? began } : {}) })),
    };
    setSheet(null);
    setFolding(true);
    foldRef.current = true;
    setTimeout(() => {
      foldRef.current = false;
      setFolding(false);
      setChats((list) => [chat, ...list]);
      go({ view: "chat", id: chat.id });
      then?.(chat);
      keepCursor();
    }, FOLD_MS);
  }

  /** Do something with an answer: right here if it's the latest, otherwise in a copy. */
  function fromAnswer(id: string, act: (c: Chat) => void) {
    if (!active || !clear()) return;
    setSheet(null);
    const index = shown.findIndex((m) => m.id === id);
    if (index === shown.length - 1) act(active);
    else branch(active, index, act);
  }

  function anotherAngle(id: string) {
    const q = lastQuestion(shown, shown.findIndex((m) => m.id === id));
    if (active && q >= 0 && clear()) branch(active, q, (c) => void runReply(c, "reroll"));
  }

  /** Set aside a message and what follows it, and answer afresh in the same place. False if it couldn't start. */
  function redo(id: string, edit?: string): boolean {
    const m = active?.messages.find((x) => x.id === id);
    if (!active || !m || !clear()) return false;
    const here = vault.chats.get(active.id) ?? active;
    const next: Chat = {
      ...here,
      updatedAt: Date.now(),
      messages: [...replaceFrom(here.messages, id), ...(edit === undefined ? [] : [{ id: uid(), role: "user" as const, content: edit, ...(m.files ? { files: m.files } : {}) }])],
    };
    if (lastQuestion(current(next.messages)) < 0) return false;
    setChats((list) => list.map((c) => (c.id === next.id ? next : c)));
    const live = current(here.messages);
    const answer = m.role === "assistant" ? m : live[live.findIndex((x) => x.id === id) + 1];
    void (answer?.trip ? planTrip(next) : m.council ? runCouncil(next) : runReply(next, undefined, answer?.view));
    keepCursor();
    return true;
  }

  function askElse(msg: string, id: AgentId) {
    fromAnswer(msg, (c) => void runReply(commitUser(`Same question, for ${AGENTS[id].name}.`, c, { agentId: id, autoPick: false, model: AGENTS[id].model }), "second"));
  }

  /** Three takes on what's in the box, or on your last question if it's empty. With nothing to ask yet, they wait for it. */
  function threeTakes() {
    if (!canThree) {
      setSheet(null);
      setTripping(false);
      setThree(true);
      return;
    }
    if (reading) return;
    const words = filled();
    if (words === undefined) return setSheet(null);
    if (!clear()) return;
    setSheet(null);
    if (adding.length > MOST) return sh.setToast({ text: TOO_MANY });
    setThree(false);
    ideaRef.current = undefined;
    const text = words.trim();
    const files = adding;
    setDraft("");
    setAdding([]);
    void runCouncil(commitUser(text, active, undefined, files));
  }

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1400);
    } catch {
      sh.setToast({ text: "This browser didn’t allow copying." });
    }
  }

  function onReply(what: ReplyAct, id: string) {
    const m = active?.messages.find((x) => x.id === id);
    if (!active || !m) return;
    if (what === "portal" || what === "more") setSheet({ is: what, msg: id });
    else if (what === "retry") redo(id);
    else if (what === "remember" || what === "forget") {
      const next = what === "remember" && m.remember ? withNote(you, m.remember) : null;
      if (next) sh.changeYou(next);
      if (what === "remember") sh.setToast({ text: next ? "Added to your notes. You can change them in the menu, under About you." : "Your notes are full, or already say that." });
      patchMsg(active.id, id, (x) => ({ ...x, remember: undefined }));
      keepCursor();
    }
    else if (what === "copy") void copy(m.id, noMarks(m.council ? [m.verdict?.content, ...m.council.map((p) => `${AGENTS[p.agentId].name}\n${p.content}`)].filter(Boolean).join("\n\n") : m.content));
    else if (what === "word") {
      const text = m.council ? [m.verdict?.content, ...m.council.map((p) => p.content && `## ${AGENTS[p.agentId].name}\n\n${p.content}`)].filter(Boolean).join("\n\n") : m.content;
      void sh.hand(new File([wordOf(text, m.sources)], `${fileName(active.title, "Answer")}.docx`, { type: WORD }));
    } else if (what === "open-app") showApp(apps.get(m.id));
    else if (keptIds.has(m.id)) go({ view: "kept" });
    else {
      keep(active, id);
      sh.setToast({ text: "Kept. It’s under On it, where you can check it for changes." });
    }
  }
  const replyRef = useRef(onReply);
  replyRef.current = onReply;
  const act = useCallback((what: ReplyAct, id: string) => replyRef.current(what, id), []);
  const redoRef = useRef(redo);
  redoRef.current = redo;
  const onEdit = useCallback((id: string, text: string) => redoRef.current(id, text), []);
  const onPicture = useCallback((file: FileRef) => setSheet({ is: "picture", file }), []);
  const openChat = (id: string) => sh.openChat(id, screen.key);

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>, go = () => send()) {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey || (!e.shiftKey && !touch()))) {
      e.preventDefault();
      go();
    }
  }
  function onType(v: string) {
    if (skills.length && v.startsWith("/") && !draft && !planning) setSheet({ is: "skills", typed: v.slice(1) });
    else setDraft(v);
  }
  function onPaste(e: React.ClipboardEvent) {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
  }

  const page = route.view === "chat" && !active && sh.loaded ? "home" : route.view;
  const madeIn = route.view === "app" ? chats.find((c) => c.id === route.id) : undefined;
  const app = madeIn && appOf(madeIn);

  // The chat that was here is gone, or was never on this device. Say so, and keep what you were writing.
  useEffect(() => {
    if (active) lastOn.current = active.id;
    if (active || route.view !== "chat" || !sh.loaded) return;
    const words = draft.trim() ? " Your words are still here." : "";
    sh.leave(screen.key);
    if (sh.mine(route.id)) return; // you know: you deleted it, and Undo is still showing
    sh.setToast({ text: (lastOn.current === route.id ? "This chat was deleted somewhere else." : "That chat isn’t on this device.") + words });
    if (typingIn.current && !document.querySelector("dialog[open]")) taRef.current?.focus();
  }, [active, route, sh.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!refocus.current || page !== "chat") return;
    refocus.current = false;
    taRef.current?.focus({ preventScroll: true });
  }, [page]);

  // For a screen reader: who is answering, and that they're done. Not when you only open a saved chat.
  const lastReply = shown.findLast((m) => m.role === "assistant");
  const phase = !lastReply ? "" : lastReply.streaming ? "on" : "done";
  const speaker = !lastReply ? "" : lastReply.trip ? "job" : lastReply.council ? "All three" : lastReply.agentId ? AGENTS[lastReply.agentId].name : "";
  const heard = useRef({ id: "", phase: "", speaker: "" });
  const [told, setTold] = useState("");
  useEffect(() => {
    const was = heard.current;
    const id = lastReply?.id ?? "";
    heard.current = { id, phase, speaker };
    const where = many && active ? `${active.title}: ` : "";
    const [is, has] = lastReply?.council ? ["are", "have"] : ["is", "has"];
    if (phase === "on") {
      if (speaker && (was.id !== id || was.speaker !== speaker)) setTold(where + (lastReply?.trip ? "Making the plan." : `${speaker} ${is} answering.`));
    } else if (was.id === id && was.phase === "on" && lastReply) {
      setTold(where + (lastReply.error ?? lastReply.note ?? (lastReply.trip ? "The plan is ready." : `${speaker || "Wayfold"} ${has} answered.`)));
    } else if (was.id !== id) setTold("");
  }, [lastReply?.id, phase, speaker]); // eslint-disable-line react-hooks/exhaustive-deps
  // And how a job you're looking at gets on: that it started, each step done, and that it's finished or needs you.
  const crew = lastReply?.trip?.stops.length ? latestOf(lastReply.trip, sh.trips.live[lastReply.id]) : undefined;
  const steps = crew?.stops.filter((s) => s.state === "done").length ?? 0;
  const crewWas = useRef({ chat: "", id: "", state: "", steps: 0 });
  useEffect(() => {
    const was = crewWas.current;
    crewWas.current = { chat: active?.id ?? "", id: lastReply?.id ?? "", state: crew?.state ?? "", steps };
    const anew = was.id !== lastReply?.id; // redoing a step is a new answer
    if (!crew || was.chat !== active?.id || (anew ? crew.state !== "going" : !was.state)) return;
    const moved = anew || was.state !== crew.state;
    // The button you pressed to answer it, or to stop it, has gone.
    if (moved && focused && (was.state === "paused" || crew.state === "stopped")) keepCursor();
    const says =
      moved && crew.state !== "going"
        ? { plan: crew.said ?? "", paused: `The job needs you. ${crew.why === "limit" ? `It has reached your ${dollars(crew.cap)} limit.` : (crew.said ?? "")}`, done: "The job is finished.", stopped: "The job has stopped." }[crew.state]
        : !anew && steps > was.steps
          ? `Step ${steps} of ${crew.stops.length} is done.`
          : moved
            ? anew || was.state === "plan" ? "The job has started." : "The job is under way again."
            : "";
    if (says) setTold((many && active ? `${active.title}: ` : "") + says.trim());
  }, [lastReply?.id, crew?.state, steps]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastSaid = shown[lastQuestion(shown)]?.content ?? "";
  const ready = !!draft.trim() || !!adding.length;
  const canThree = !busy && (ready || !!lastSaid);
  // The workspace: the app or files this chat has made, beside it where there's room, otherwise under the newest answer.
  const newestReply = shown.findLast((m) => m.role === "assistant");
  const writingFiles = !!useNowSay(active?.id ?? "", (n) => (n.k === "writing" || n.k === "running" ? "yes" : ""));
  const making = busy && newestReply?.streaming && (writingFiles || newestReply.build) ? newestReply : undefined;
  const mySeen = active && seen.chat === active.id ? seen : undefined;
  const older = mySeen?.view && mySeen.view.newest === made && mySeen.view.n < versions.length ? mySeen.view : undefined;
  const showing = older?.n ?? versions.length;
  const hasBench = !!active && (versions.length > 0 || !!making);
  const beside = hasBench && width >= BESIDE && !mySeen?.shut;
  const look = (n = versions.length) => active && setSeen({ chat: active.id, view: n < versions.length ? { n, newest: made } : undefined });
  function showApp(n?: number) {
    look(n);
    if (width < BESIDE) requestAnimationFrame(() => mainRef.current?.querySelector(".bench")?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  const bench = hasBench && (
    <Bench
      key={active.rootId}
      chatId={active.id}
      making={making && { id: making.id, files: making.build?.files ?? [] }}
      versions={versions}
      at={showing}
      store={savedKey(active.rootId)}
      inline={!beside}
      busy={busy || folding || out}
      onAt={look}
      onFix={(problem) => clear() && void runReply(commitUser(`The app shows this error: ${problem}\n\nPlease fix it.`, active, { agentId: "chassis", autoPick: false, model: AGENTS.chassis.model }), undefined, older)}
      onSave={(f) => void sh.hand(f)}
      onSay={(text) => sh.setToast({ text })}
      onClose={() => setSeen({ chat: active.id, shut: true })}
    />
  );
  const benchAt = beside ? undefined : (making?.id ?? versions.at(-1)?.id); // the answer it sits under
  /** What was said here before an edit or a retry, folded away. */
  const earlier = (after: string) =>
    active &&
    versionsAfter(active.messages, after).map((list, i, all) => {
      const at = list[0].oldAt ?? 0;
      return (
        <Earlier
          key={at}
          name={all.length > 1 ? `Earlier version ${i + 1}` : "Earlier version"}
          messages={list}
          open={openPast === at}
          busy={busy || folding || out}
          onToggle={() => setOpenPast(openPast === at ? null : at)}
          onUse={() => {
            setOpenPast(null);
            patchChat(active.id, (c) => ({ ...c, updatedAt: Date.now(), messages: bringBack(c.messages, at) }));
            keepCursor();
          }}
          onPicture={onPicture}
          act={act}
        />
      );
    });

  const sinceOf = useMemo(() => new Map(kept.flatMap((k) => (changeOf(k) ? [[k.msgId, k] as const] : []))), [kept]);
  /** Each question with what came back, and who it came from. */
  const turns = useMemo(() => {
    const list: { key: string; q?: Msg; replies: Msg[]; face: Face }[] = [];
    for (const m of shown) {
      if (m.role === "user" || !list.length) list.push({ key: m.id, q: m.role === "user" ? m : undefined, replies: [], face: "auto" });
      if (m.role === "user") continue;
      const t = list[list.length - 1];
      t.replies.push(m);
      t.face = m.trip ? "trip" : m.council ? "three" : (m.agentId ?? "auto");
    }
    return list;
  }, [shown]);
  /** A plan that hasn't started: the one thing to do next sits over the message box, where you can also say what to change. */
  const newest = shown.at(-1);
  const plan = newest?.trip?.state === "plan" && newest.trip.stops.length > 0 && !busy ? newest : undefined;
  const planning = !!active && planned(active.messages);
  const newestJob = shown.findLast((m) => m.trip && (m.trip.stops.length > 0 || m.streaming)); // a plan before it is only there to read
  // The same for a job that's stuck, in place of the box. If you were in the middle of writing something, that stays too.
  const stuck = newest && crew && newest.id === lastReply?.id && isStuck(crew, sh.trips.trouble[newest.id]) ? newest : undefined;
  useEffect(() => {
    if (focused && (plan || stuck)) keepCursor(); // not while you're using another screen
  }, [plan?.id, stuck?.id]);
  const chip = (icon: string, words: ReactNode, off: string, onOff: () => void) => (
    <span className="chip">
      <Icon d={icon} size={16} />
      <span>{words}</span>
      <button className="ib" onClick={onOff} aria-label={off}>
        <Icon d={I.close} size={16} />
      </button>
    </span>
  );
  const waitsNext = active && sh.nexts[active.id];
  const chips = (waitsNext || skill || (tripping && !active) || three || adding.length > 0 || reading > 0) && (
    <div className="chips">
      {waitsNext && chip(I.right, <>Goes next{waitsNext.three && ", to all three"}: “{waitsNext.text || waitsNext.files[0]?.name}”</>, "Take it back", () => takeBack(active!.id))}
      {skill && chip(I.skill, <>Using <b>{skill.name}</b></>, `Turn off ${skill.name}`, () => setSkill(undefined))}
      {tripping && !active && chip(I.trip, <><b>A bigger job.</b> You see the plan first.</>, "Turn off the bigger job", () => (setTripping(false), keepCursor()))}
      {three && chip(I.three, <><b>Three takes</b> on {draft.trim() ? "this" : "your next"} question</>, "Turn off three takes", () => (setThree(false), keepCursor()))}
      {adding.map((f) => (
        <FileCard key={f.id} f={f} onRemove={() => (setAdding((list) => list.filter((x) => x.id !== f.id)), keepCursor())} />
      ))}
      {reading > 0 && (
        <span className="chip" role="status">
          <span className="ring" />
          <span>Reading…</span>
        </span>
      )}
    </div>
  );
  /** Whether the words in the sky have gone up under the bar, which then says them instead. */
  function lower() {
    const main = mainRef.current;
    main?.toggleAttribute("data-low", (main.querySelector(".scroll")?.scrollTop ?? 0) > 44);
  }
  useEffect(lower, [page, active?.id, goal?.id]);
  function onScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }
  const more = sheet?.is === "more" ? shown.find((m) => m.id === sheet.msg) : undefined;
  // Short things people ask for next, under the newest answer. Pressing one sends it.
  const suits = newest && (newest.agentId === pick || pick === "auto") && (newest.agentId !== "chassis" || apps.has(newest.id)); // not for someone else, or about an app that isn't there
  const doneBy = !busy && !folding && !out && !three && suits && newestReply === newest && newest && !newest.error && !newest.trip && !newest.council && (newest.content || newest.build) ? newest.agentId : undefined;
  const holder = busy
    ? "Add what comes next"
    : three
      ? "Ask all three"
      : planning
        ? newestJob
          ? "Say what to change in the plan"
          : "Say more about the job"
        : older && (!agent || agent.method === "build" || think === "build")
          ? `Say what to change in version ${older.n}`
          : versions.length && pick === "chassis"
            ? "Say what to change"
            : "Ask a follow-up";
  const menuOf = (is: Menu) => () => setSheet({ is });
  const boxProps: BoxProps = { draft, onDraft: onType, box: taRef, onKey, onPaste, chips, think, skill, hasSkills: skills.length > 0, menu: sheet && ["plus", "who", "think", "skills"].includes(sheet.is) ? (sheet.is as Menu) : undefined, onMenu: (is) => menuOf(is)() };

  const screenButtons = (
    <>
      {onSplit && (
        <button className={roomy && !beside ? "btn bare" : "ib"} onClick={onSplit} aria-label="Side by side" title="Side by side">
          <Icon d={I.split} size={roomy && !beside ? 18 : 20} />
          {roomy && !beside && "Side by side"}
        </button>
      )}
      {many && (
        <button className="ib" onClick={() => onClose({ draft, files: adding })} aria-label="Close this screen" title="Close this screen">
          <Icon d={I.close} />
        </button>
      )}
    </>
  );

  return (
      <section
        ref={mainRef}
        suppressHydrationWarning
        className={`main on-${page === "goal" ? "kept" : page}${roomy ? " wide" : width >= 600 ? " mid" : ""}${page === "chat" && beside ? " has-bench" : ""}${focused ? " on" : ""}`}
        aria-label={many ? `Screen ${place}` : undefined}
        onPointerDownCapture={onFocus}
        onScrollCapture={(e) => (e.target as HTMLElement).classList.contains("scroll") && lower()}
        onFocusCapture={onFocus}
        onDragOver={(e) => {
          if ((page !== "chat" && page !== "home") || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
        onDrop={(e) => {
          setOver(false);
          if ((page !== "chat" && page !== "home") || !e.dataTransfer.files.length) return;
          e.preventDefault();
          void addFiles([...e.dataTransfer.files]);
        }}
      >
        {over && <div className="dropping">Drop to add it to your message</div>}
        <input
          ref={addRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          aria-label="Photo or file"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void addFiles(files);
          }}
        />
        <p className="sr" role="status">
          {told}
        </p>
        {page === "chat" ? (
          <>
            <div className="chat-side">
              <header className="bar">
                <button className="ib phone-only" aria-label={screen.from === "home" ? "Back to the front page" : screen.from === "kept" ? "Back to On it" : screen.from === "apps" ? "Back to your apps" : "Back to chats"} onClick={() => go({ view: screen.from ?? "chats" })}>
                  <Icon d={I.back} />
                </button>
                <h1 className="chat-title">{active?.title}</h1>
                {roads.length > 1 && (
                  <button className="pill" onClick={() => setSheet({ is: "roads" })}>
                    <Icon d={I.road} size={15} />
                    {roads.length} copies
                  </button>
                )}
                {hasBench && width >= BESIDE && !beside && (
                  <button className="btn bare" onClick={() => showApp()}>
                    <Icon d={I.play} size={16} />
                    {versions.at(-1)?.title ?? "Your app"}
                  </button>
                )}
                {!(beside && !many) && screenButtons}
                <button className="ib" aria-label="Rename, pin or delete" onClick={() => active && sh.openMenu(active.id)}>
                  <Icon d={I.more} />
                </button>
              </header>
              <div className="scroll" ref={scrollRef} onScroll={onScroll}>
                <div key={active?.id} className={`thread${folding ? " folding" : ""}`}>
                  {turns.map((t, i) => (
                    <section key={t.key} className="turn">
                      {t.q &&
                        (i ? (
                          <Question m={t.q} busy={busy || folding || out} onEdit={onEdit} onPicture={onPicture} />
                        ) : (
                          <div className="sky asked-sky">
                            <Light />
                            <Question m={t.q} busy={busy || folding || out} onEdit={onEdit} onPicture={onPicture} />
                          </div>
                        ))}
                      {!i && active && (active.dim > 1 || versionsAfter(active.messages, "").length > 0) && (
                        <div className="thread-top">
                          {active.dim > 1 && <p className="fine">Copy {active.dim}. The original is still there.</p>}
                          {earlier("")}
                        </div>
                      )}
                      {t.q && earlier(t.q.id)}
                      {t.replies.map((m) => (
                        <Fragment key={m.id}>
                          <Reply
                            m={m}
                            chatId={active?.id}
                            wide={roomy && !beside}
                            since={sinceOf.has(m.id) && <Since k={sinceOf.get(m.id)} at={m.at} onOpen={() => go({ view: "kept" })} />}
                            bar={m === plan || m === stuck}
                            app={apps.get(m.id)}
                            appOpen={(beside && !making && versions[showing - 1]?.id === m.id) || benchAt === m.id}
                            bench={benchAt === m.id && bench}
                            last={m.id === shown[shown.length - 1]?.id}
                            busy={busy || folding || out}
                            trips={m.trip?.state === "plan" && m !== newestJob ? undefined : tripActs}
                            live={sh.trips.live[m.id]}
                            trouble={sh.trips.trouble[m.id]}
                            copied={copied === m.id}
                            skillName={m.skillId ? skills.find((k) => k.id === m.skillId)?.name : undefined}
                            act={act}
                          />
                          {earlier(m.id)}
                        </Fragment>
                      ))}
                    </section>
                  ))}
                  {doneBy && (
                    <ul className={`nexts${draft || adding.length ? " away" : ""}`} aria-label="Ask next">
                      {NEXT[doneBy].map((t) => (
                        <li key={t}>
                          <button className="btn" onClick={() => send(undefined, undefined, t)}>
                            {t}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <div className="foot">
                {plan?.trip && (
                  <div className="trip-bar">
                    {plan.trip.said && <div className="err">{plan.trip.said}</div>}
                    <p className="fine">{draft.trim() ? "Send your change first, or clear it to start." : "Leave out anything confidential: the server can read it."}</p>
                    <div className="acts">
                      <button className="btn" onClick={() => setSheet({ is: "cap" })} aria-label={`The most it can spend: ${dollars(plan.trip.cap)}. Change it`}>
                        Up to {dollars(plan.trip.cap)}
                      </button>
                      <button className="btn go" disabled={!!draft.trim()} onClick={() => tripActs.start(plan.id)}>
                        Start
                      </button>
                    </div>
                  </div>
                )}
                {stuck && crew && (
                  <div className="trip-bar needs">
                    <TripAsks key={stuck.id} msgId={stuck.id} trip={crew} trouble={sh.trips.trouble[stuck.id]} acts={tripActs} />
                  </div>
                )}
                <div hidden={!!stuck && !ready} style={plan || stuck ? { marginTop: 8 } : undefined}>
                  <Composer
                    {...boxProps}
                    docked
                    plain={planning}
                    face={planning ? "trip" : pick}
                    who={pick}
                    told={three}
                    holder={holder}
                    say={busy ? "Next" : "Send"}
                    ready={ready && !reading && !folding && !!active}
                    busy={busy}
                    onSend={() => send()}
                    onStop={stop}
                    onFocus={() => (typingIn.current = true)}
                    onBlur={() => (typingIn.current = false)}
                  />
                </div>
              </div>
            </div>
            {beside && bench}
          </>
        ) : page === "app" && app ? (
          <OneApp key={app.chatId} app={app} onBack={() => go({ view: "apps" })} onChange={() => openChat(app.chatId)} onSave={(f) => void sh.hand(f)}>
            {screenButtons}
          </OneApp>
        ) : page === "apps" || page === "app" ? (
          <>
            <header className="bar">
              <h1 className="low" aria-hidden="true">Your apps</h1>
              {screenButtons}
              <span className="phone-only">{sh.me}</span>
            </header>
            <div className="scroll" ref={scrollRef}>
              <div className="sky short">
                <Light />
                <div className="sky-in">
                  <h1 className="sky-name">Your apps</h1>
                  {sh.apps.length > 0 && <p className="sky-say">Everything you’ve built, ready to open.</p>}
                </div>
              </div>
              {sh.loaded && (
                <AppsView
                  apps={sh.apps}
                  onOpen={(id) => go({ view: "app", id })}
                  onBuild={() => {
                    setAgent("chassis");
                    go({ view: "home" });
                  }}
                />
              )}
            </div>
          </>
        ) : page === "goal" ? (
          <>
            <header className="bar goal-bar">
              <button className="ib" aria-label="Back to On it" onClick={() => go({ view: "kept" })}>
                <Icon d={I.back} />
              </button>
              <h1 className="low" aria-hidden="true">{goal?.name ?? "On it"}</h1>
              {screenButtons}
            </header>
            <div className="scroll" ref={scrollRef}>
              {goal ? <GoalPage key={goal.id} g={goal} goals={sh.goals} onGone={() => go({ view: "kept" })} onToast={(text) => sh.setToast({ text })} /> : <p className="quiet-note">{sh.goals.ready ? "This goal was deleted." : (sh.goals.trouble ?? "Opening…")}</p>}
            </div>
          </>
        ) : page === "kept" ? (
          <>
            <header className="bar">
              <h1 className="low" aria-hidden="true">On it</h1>
              {screenButtons}
              <span className="phone-only">{sh.me}</span>
            </header>
            <div className="scroll" ref={scrollRef}>
              <OnItView goals={sh.goals} alerts={sh.alerts} notes={you.notes} room={() => roomToday() || (sh.openSpend(true), false)} onOpen={(id) => go({ view: "goal", id })} onToast={(text) => sh.setToast({ text })}>
                {kept.length > 0 && <KeptView
                kept={kept}
                checking={sh.checking}
                notes={sh.checkNotes}
                chatIds={new Set(chats.map((c) => c.id))}
                onCheck={(k) => void sh.checkKept(k)}
                onStop={() => sh.stopCheck()}
                onEdit={(id, question) => setKept((list) => list.map((k) => (k.id === id ? { ...k, question } : k)))}
                onRemove={sh.removeKept}
                onOpenChat={openChat}
              />}
              </OnItView>
            </div>
          </>
        ) : (
          <Home
            sh={sh}
            second={place > 1}
            header={
              <header className="bar">
                <h1 className="brand">
                  <span className="phone-only">
                    <Mark size={26} />
                  </span>
                  <span className="phone-only">Wayfold</span>
                  <span className="sr wide-only">Wayfold</span>
                </h1>
                {screenButtons}
                {place === 1 && <span className="phone-only">{sh.me}</span>}
              </header>
            }
            box={boxProps}
            waiting={!sh.loaded}
            pick={newAgent}
            onPick={setAgent}
            tripping={tripping}
            onTrip={() => {
              setThree(false);
              setTripping(true);
            }}
            three={three}
            onThree={() => {
              setTripping(false);
              setThree(true);
            }}
            onIdea={takeIdea}
            onSkills={() => setSheet({ is: "skills" })}
            files={adding.length > 0}
            ready={ready && !reading && !folding}
            onFile={() => addRef.current?.click()}
            onSend={send}
            onOpen={openChat}
            onKept={() => go({ view: "kept" })}
            onGoal={(id) => go({ view: "goal", id })}
            onChats={() => go({ view: "chats" })}
          />
        )}

      {sheet?.is === "portal" && (
        <PortalSheet
          onClose={() => setSheet(null)}
          onAngle={() => anotherAngle(sheet.msg)}
          onElse={() => setSheet({ is: "else", msg: sheet.msg })}
          onThree={() => fromAnswer(sheet.msg, (c) => void runCouncil(c))}
          onRoad={() => active && branch(active, shown.findIndex((m) => m.id === sheet.msg))}
        />
      )}
      {more && sheet?.is === "more" && (
        <AnswerSheet
          {...moreFor(more, apps.get(more.id))}
          kept={keptIds.has(more.id)}
          onWord={() => (setSheet(null), onReply("word", more.id))}
          onKeep={() => (setSheet(null), onReply("keep", more.id))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.is === "else" && <WhoSheet title="Ask for another kind of help" without={active?.messages.find((m) => m.id === sheet.msg)?.agentId} onPick={(p) => p !== "auto" && askElse(sheet.msg, p)} onClose={() => setSheet(null)} />}
      {sheet?.is === "who" && <WhoSheet title="What kind of help?" auto pick={pick} onPick={setAgent} onClose={() => setSheet(null)} />}
      {sheet?.is === "plus" && (
        <PlusSheet
          skill={skill}
          suggested={suggestSkill(skills, draft || lastSaid)}
          skills={skills.length}
          canThree={canThree}
          onFiles={() => {
            setSheet(null);
            addRef.current?.click();
          }}
          onSkill={setSkill}
          onSkills={() => setSheet({ is: "skills" })}
          onThree={threeTakes}
          onTrip={active || tripping ? undefined : () => {
            setSheet(null);
            setThree(false);
            setTripping(true);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.is === "think" && <ThinkSheet think={think} model={model} auto={pick === "auto"} onThink={setThink} onModel={setModel} onClose={() => setSheet(null)} />}
      {sheet?.is === "skills" && <SkillsSheet skills={skills} chosen={skillId} typed={sheet.typed} onPick={setSkill} onClose={() => setSheet(null)} />}
      {sheet?.is === "cap" && plan?.trip && (
        <Sheet title="The most it can spend" onClose={() => setSheet(null)}>
          <CapChoice
            trip={plan.trip}
            onCap={(cap) => {
              tripActs.change(plan.id, (t) => ({ ...t, cap }));
              setSheet(null);
            }}
          />
        </Sheet>
      )}
      {sheet?.is === "roads" && <RoadsSheet roads={roads} activeId={active?.id} onOpen={openChat} onClose={() => setSheet(null)} />}
      {sheet?.is === "picture" && (
        <Sheet title={sheet.file.name} onClose={() => setSheet(null)}>
          <BigPicture f={sheet.file} />
        </Sheet>
      )}
      </section>
  );
}
