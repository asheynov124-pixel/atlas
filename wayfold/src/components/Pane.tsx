"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AGENTS, COUNCIL, CREW, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import { baseOf, filesAt, filesOf, savedKey, titleOf, versionsOf } from "@/lib/apps";
import { buildReply } from "@/lib/builder";
import { ACCEPT, MOST, attach, fits, readFile, saveData, type FileRef } from "@/lib/files";
import { ago, changeOf, gist, type Face } from "@/lib/front";
import { setNow, useNowSay } from "@/lib/now";
import type { Kept } from "@/lib/kept";
import { roadsOf } from "@/lib/lists";
import type { Route, Screen } from "@/lib/route";
import { suggestSkill, type SkillInfo } from "@/lib/skills";
import { leftToday, money, roomToday } from "@/lib/spend";
import { bringBack, current, replaceFrom, startedAt as chatStart, toApiMessages, uid, versionsAfter, type Chat, type CouncilPart, type Msg } from "@/lib/store";
import { streamReply } from "@/lib/stream";
import { DEFAULT_CAP, again, away as isAway, latestOf, type Trip } from "@/lib/trips";
import type { Trips } from "./useTrips";
import * as vault from "@/lib/vault";
import { noMarks } from "@/lib/work";
import { withNote, type You } from "@/lib/you";
import { Bench, type Version } from "./Bench";
import { Composer, type BoxProps, type Menu } from "./Composer";
import { I, Icon, Mark } from "./Figures";
import { BigPicture, FileCard } from "./Files";
import { Home } from "./Home";
import { KeptView, type CheckNote, type Checking } from "./KeptView";
import { Question } from "./Question";
import { Reply, type ReplyAct } from "./Reply";
import { Sheet } from "./Sheet";
import { PlusSheet, PortalSheet, RoadsSheet, SkillsSheet, ThinkSheet, WhoSheet } from "./Sheets";
import { CapChoice, TripAsks, dollars, isStuck, type TripActs } from "./TripCard";

const NAMES = Object.fromEntries(CREW.map((a) => [a.id, a.name]));
const FOLD_MS = 250; // the page making way for a copy
const BESIDE = 880; // wide enough for the workspace next to the chat
const ROOMY = 860; // wide enough for something beside the answer

/** Where the last message of yours is, at or before `upto`, or -1. */
function lastQuestion(messages: Msg[], upto = messages.length - 1): number {
  return messages.slice(0, upto + 1).map((m) => m.role).lastIndexOf("user");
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

type Open = { is: Exclude<Menu, "skills"> | "roads" | "cap" } | { is: "picture"; file: FileRef } | { is: "skills"; typed?: string } | { is: "portal" | "else"; msg: string };

/** What every screen shares. */
export type Shared = {
  chats: Chat[];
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
  end: (chatId: string, ctrl: AbortController) => void;
  stop: (chatId: string) => void;
  go: (key: number, to: Route) => void;
  leave: (key: number) => void; // the chat this screen was on is gone
  mine: (id: string) => boolean; // this window deleted it
  hold: (key: number, unsent: { draft: string; files: FileRef[] }) => void;
  openChat: (id: string, key?: number) => void;
  openMenu: (id: string) => void;
  openSpend: (paused: boolean) => void;
  charge: (usd: number) => void;
  setToast: (t: Toast) => void;
  changeYou: (y: You) => void;
  hand: (f: File) => Promise<boolean>;
  trips: Trips;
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
          {messages.map((m) => (m.role === "user" ? <Question key={m.id} m={m} busy onPicture={onPicture} /> : <Reply key={m.id} m={m} last={false} past busy wide={false} kept={false} copied={false} act={act} />))}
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
  const { kept, skills, you, name, left, spent } = sh;
  const [draft, setDraft] = useState(screen.draft ?? "");
  const [adding, setAdding] = useState<FileRef[]>(screen.files ?? []);
  const [newAgent, setNewAgent] = useState<Pick>("auto");
  const [newModel, setNewModel] = useState<ModelKey>(AGENTS.blip.model);
  const [newSkill, setNewSkill] = useState<string | undefined>(undefined);
  const [newThink, setNewThink] = useState<ThinkKey>("auto");
  const [three, setThree] = useState(false); // your next question goes to all three
  const [tripping, setTripping] = useState(false); // your next message is a trip for the crew
  const [folding, setFolding] = useState(false);
  const [sheet, setSheet] = useState<Open | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const [over, setOver] = useState(false); // a file is being dragged over this screen
  const [openPast, setOpenPast] = useState<number | null>(null); // the earlier version being looked at
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState<{ chat: string; n?: number; shut?: boolean }>({ chat: "" }); // the workspace: which version you chose to look at, and whether you closed it
  const [nexts, setNexts] = useState<Record<string, { text: string; files: FileRef[]; held?: boolean }>>({}); // by chat, what you wrote while a reply was on its way: it goes when that's done
  const mainRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const foldRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const sending = useRef(false);
  const refocus = useRef(false); // you sent from the front page: the next letters are for the chat
  const typingIn = useRef(false);
  const broke = useRef(new Set<string>()); // chats whose last reply was stopped or cut off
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
  const lastDone = `${finished?.id}:${shown.filter((m) => m.trip?.state === "done").length}`; // a trip's result arrives in a message that was already there
  const apps = useMemo(() => versionsOf(shown.filter((m) => !m.streaming)), [lastDone, shown.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const versions = useMemo(() => [...apps].map(([id, n]): Version => ((m) => ({ id, n, at: m.at, rough: m.build?.rough, files: filesOf(m) ?? [], title: titleOf(filesOf(m) ?? []) }))(shown.find((m) => m.id === id)!)), [apps]); // eslint-disable-line react-hooks/exhaustive-deps
  const out = shown.some((m) => isAway(m.trip)); // a trip from this chat is under way
  const roads = useMemo(() => (active ? roadsOf(active, chats) : []), [active, chats]);
  const keptIds = useMemo(() => new Set(kept.map((k) => k.msgId)), [kept]);
  // Looking at something is having seen it.
  const tripDone = shown.findLast((m) => m.trip?.state === "done")?.trip;
  useEffect(() => {
    if (tripDone) sh.setAside(`back:${tripDone.id}:${tripDone.leg}`);
    if (route.view === "kept") sh.setAside(...kept.flatMap((k) => (changeOf(k) ? [`kept:${changeOf(k)!.id}`] : [])));
  }, [tripDone, route.view, kept]); // eslint-disable-line react-hooks/exhaustive-deps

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
        el.scrollTop = turn.offsetTop;
        return;
      }
    }
    // A verdict or an app is read from its top, not its end.
    const answers = el.querySelectorAll("article.reply");
    const top = answers[answers.length - 1]?.querySelector(".takes, [data-top]");
    if (takes && (!moved || (last?.verdict?.content && top?.querySelector(".answer:not([hidden])")))) return;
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

  /** What had the cursor is gone or switched off: the next letters go to the message box. Not on a phone, and never away from somewhere you've moved to. */
  function keepCursor() {
    if (touch()) return;
    setTimeout(() => {
      const on = document.activeElement as HTMLButtonElement | null;
      if ((on && on !== document.body && !on.disabled) || document.querySelector("dialog[open]")) return;
      const box = taRef.current;
      (box?.offsetParent ? box : mainRef.current?.querySelector<HTMLElement>(".turn:last-child .tripping [tabindex]"))?.focus({ preventScroll: true });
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
        said.push(`Up to ${MOST} files fit in one message.`);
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
      title: text.slice(0, 60) || files[0]?.name || "New chat",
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

  async function runReply(chat: Chat, mode?: string) {
    const msgId = uid();
    const auto = !!chat.autoPick;
    const from = Date.now();
    const placeholder: Msg = { id: msgId, role: "assistant", content: "", agentId: auto ? undefined : chat.agentId, model: chat.model, streaming: true, skillId: chat.skillId, think: chat.think };
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, placeholder] }));
    const ctrl = sh.begin(chat.id);
    setNow(chat.id, msgId, { k: auto ? "picking" : "thinking" }, from);
    stick.current = true;
    // Whoever builds gets the app this chat has made so far, and needs room for it beside your attachments.
    const builds = auto || chat.think === "build" || AGENTS[chat.agentId].method === "build";
    const { messages, left } = await attach(toApiMessages(chat.messages, NAMES), undefined, builds);
    let charged = 0;
    const charge = (total: number) => {
      if (total <= charged) return;
      sh.charge(total - charged);
      charged = total;
    };
    const r = await buildReply(
      { agentId: auto ? "auto" : chat.agentId, model: chat.model, messages, mode, skillId: chat.skillId, thinking: chat.think, you: { ...you, name }, base: baseOf(chat.messages), older: (n) => filesAt(chat.messages, n), left: leftToday, chatId: chat.id, store: savedKey(chat.rootId) },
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
    if (r.broke) broke.current.add(chat.id);
    else broke.current.delete(chat.id);
    sh.end(chat.id, ctrl);
  }

  /** Ask for a route. Nothing sets off until you've seen it. */
  async function planTrip(chat: Chat) {
    const msgId = uid();
    const goal = chat.messages[lastQuestion(chat.messages)]?.content ?? "";
    const blank: Trip = { id: uid(), leg: 1, name: "", goal, stops: [], cap: DEFAULT_CAP, paid: 0, now: 0, state: "plan", read: 0, at: Date.now() };
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, { id: msgId, role: "assistant", content: "", streaming: true, status: "Planning the route", trip: blank }] }));
    const ctrl = sh.begin(chat.id);
    setNow(chat.id, msgId, { k: "thinking" });
    stick.current = true;
    let r: { name?: string; stops?: { who: AgentId; task: string }[]; cost?: number; error?: string };
    try {
      const res = await fetch("/api/trips/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal, notes: you.notes }), signal: ctrl.signal });
      if (res.status === 401) window.location.href = "/login";
      r = (await res.json()) as typeof r;
    } catch {
      r = { error: ctrl.signal.aborted ? "Stopped." : "Couldn’t reach Wayfold. Check your connection." };
    }
    const name = r.name || "Your trip";
    const stops = r.stops?.map((s) => ({ id: uid(), ...s }));
    patchMsg(chat.id, msgId, (m) => ({ ...m, streaming: false, status: undefined, cost: r.cost, at: Date.now(), ...(stops ? { trip: { ...blank, name, stops, at: Date.now() } } : { error: r.error ?? "The plan didn’t come through. Try again." }) }));
    setNow(chat.id, msgId, null);
    if (stops) patchChat(chat.id, (c) => ({ ...c, title: name }));
    sh.charge(r.cost ?? 0);
    sh.end(chat.id, ctrl);
  }

  const tripRef = useRef<TripActs>(null as unknown as TripActs);
  tripRef.current = {
    change: (id, fn) => {
      if (active) patchMsg(active.id, id, (m) => (m.trip?.state === "plan" ? { ...m, trip: { ...fn(m.trip), at: Date.now() } } : m));
    },
    start: (id, anew) => {
      if (!clear()) return;
      sh.trips.start(id, anew);
      keepCursor();
    },
    tell: (id, order) => sh.trips.tell(id, order),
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
    replan: (id) => void redo(id),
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
    sh.end(chat.id, ctrl);
  }

  /** Send what's in the box. `as` is who the front page said would answer. */
  function send(as?: AgentId, marks?: Msg["marks"]) {
    const text = draft.trim();
    if (sending.current || (!text && !adding.length) || reading || (route.view === "chat" && !active)) return;
    if (active && busy) {
      // A reply is on its way: this goes when it's done. Written twice, it goes as one message.
      const was = nexts[active.id];
      setNexts({ ...nexts, [active.id]: { text: [was?.text, text].filter(Boolean).join("\n\n"), files: [...(was?.files ?? []), ...adding].slice(0, MOST) } });
      setDraft("");
      setAdding([]);
      return;
    }
    if (!clear()) return;
    if (tripping && !active && adding.length) return sh.setToast({ text: "Trips can’t take photos or files yet. Remove them, or put what matters in words." });
    const trip = tripping && !active;
    const who = trip || three ? undefined : as;
    const cut = draft.length - draft.trimStart().length;
    const hits = who && marks?.map(([a, b]): [number, number] => [a - cut, b - cut]).filter(([a, b]) => a >= 0 && b <= text.length);
    const set = () => {
      sending.current = false;
      setDraft("");
      setAdding([]);
      setThree(false);
      setTripping(false);
      const chat = commitUser(text, active, undefined, adding, who, hits);
      void (trip ? planTrip(chat) : three ? runCouncil(chat) : runReply(chat));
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

  /** Take back what was waiting to go, into the box. */
  function takeBack(id: string) {
    const was = nexts[id];
    if (!was) return;
    setNexts(({ [id]: _gone, ...rest }) => rest);
    setDraft((d) => [was.text, d].filter((t) => t.trim()).join("\n\n"));
    setAdding((list) => [...was.files, ...list].slice(0, MOST));
    keepCursor();
  }

  // A reply is done: what you wrote meanwhile goes now, whichever chat you're looking at. If it was stopped or went
  // wrong, that may have changed what you want to say, so it goes back in the box instead.
  useEffect(() => {
    for (const [id, was] of Object.entries(nexts)) {
      if (was.held) {
        if (id === active?.id) takeBack(id);
        continue;
      }
      if (sh.isRunning(id)) continue;
      const chat = vault.chats.get(id);
      if (!chat || broke.current.has(id) || !roomToday()) {
        setNexts((all) => ({ ...all, [id]: { ...was, held: true } }));
        continue;
      }
      setNexts(({ [id]: _gone, ...rest }) => rest);
      void runReply(commitUser(was.text, chat, undefined, was.files));
    }
  }, [sh.running, nexts, active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
    void (answer?.trip ? planTrip(next) : m.council ? runCouncil(next) : runReply(next));
    keepCursor();
    return true;
  }

  function askElse(msg: string, id: AgentId) {
    fromAnswer(msg, (c) => void runReply(commitUser(`What do you think, ${AGENTS[id].name}?`, c, { agentId: id, autoPick: false, model: AGENTS[id].model }), "second"));
  }

  /** Three takes on what's in the box, or on your last question if it's empty. With nothing to ask yet, they wait for it. */
  function threeTakes() {
    const text = draft.trim();
    if (!canThree) {
      setSheet(null);
      setTripping(false);
      setThree(true);
      return;
    }
    if (reading || !clear()) return;
    setThree(false);
    const files = adding;
    setSheet(null);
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
    if (what === "portal") setSheet({ is: "portal", msg: id });
    else if (what === "retry") redo(id);
    else if (what === "remember" || what === "forget") {
      const next = what === "remember" && m.remember ? withNote(you, m.remember) : null;
      if (next) sh.changeYou(next);
      if (what === "remember") sh.setToast({ text: next ? "Added to your notes. You can change them in Chats." : "Your notes are full, or already say that." });
      patchMsg(active.id, id, (x) => ({ ...x, remember: undefined }));
      keepCursor();
    }
    else if (what === "copy") void copy(m.id, noMarks(m.council ? [m.verdict?.content, ...m.council.map((p) => `${AGENTS[p.agentId].name}\n${p.content}`)].filter(Boolean).join("\n\n") : m.content));
    else if (what === "open-app") showApp(apps.get(m.id));
    else if (keptIds.has(m.id)) go({ view: "kept" });
    else {
      keep(active, id);
      sh.setToast({ text: "Kept. Check it for changes whenever you like." });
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
    if (skills.length && v.startsWith("/") && !draft) setSheet({ is: "skills", typed: v.slice(1) });
    else setDraft(v);
  }
  function onPaste(e: React.ClipboardEvent) {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
  }

  const page = route.view === "chat" && !active && sh.loaded ? "home" : route.view;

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
  const speaker = !lastReply ? "" : lastReply.trip ? "The crew" : lastReply.council ? "All three" : lastReply.agentId ? AGENTS[lastReply.agentId].name : "";
  const heard = useRef({ id: "", phase: "", speaker: "" });
  const [told, setTold] = useState("");
  useEffect(() => {
    const was = heard.current;
    const id = lastReply?.id ?? "";
    heard.current = { id, phase, speaker };
    const where = many && active ? `${active.title}: ` : "";
    const [is, has] = lastReply?.council ? ["are", "have"] : ["is", "has"];
    if (phase === "on") {
      if (speaker && (was.id !== id || was.speaker !== speaker)) setTold(`${where}${speaker} ${is} ${lastReply?.trip ? "planning the route" : "answering"}.`);
    } else if (was.id === id && was.phase === "on" && lastReply) {
      setTold(where + (lastReply.error ?? lastReply.note ?? (lastReply.trip ? "The plan is ready." : `${speaker || "Wayfold"} ${has} answered.`)));
    } else if (was.id !== id) setTold("");
  }, [lastReply?.id, phase, speaker]); // eslint-disable-line react-hooks/exhaustive-deps
  // And how a trip you're looking at ends, or that it's waiting for you.
  const crew = lastReply?.trip?.stops.length ? latestOf(lastReply.trip, sh.trips.live[lastReply.id]) : undefined;
  const crewWas = useRef({ id: "", state: "" });
  useEffect(() => {
    const was = crewWas.current;
    crewWas.current = { id: lastReply?.id ?? "", state: crew?.state ?? "" };
    const known = was.state === "going" || was.state === "paused";
    if (!crew || !known || was.id !== lastReply?.id || was.state === crew.state) return;
    // The button you pressed to answer it, or to stop it, has gone.
    if (focused && (was.state === "paused" || crew.state === "stopped")) keepCursor();
    if (crew.state === "going" || crew.state === "plan") return;
    const says = crew.state === "done" ? "The crew is back." : crew.state === "stopped" ? "The trip has stopped." : crew.why === "limit" ? `The crew has reached your ${dollars(crew.cap)} limit.` : `The crew needs you. ${crew.said ?? ""}`;
    setTold((many && active ? `${active.title}: ` : "") + says.trim());
  }, [lastReply?.id, crew?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const spending = left === null || many ? `${money(spent)} today` : `${money(spent)} today, ${money(left)} left`;
  const lastSaid = shown[lastQuestion(shown)]?.content ?? "";
  const ready = !!draft.trim() || !!adding.length;
  const canThree = !busy && (ready || !!lastSaid);
  // The workspace: the app or files this chat has made, beside it where there's room, otherwise under the newest answer.
  const newestReply = shown.findLast((m) => m.role === "assistant");
  const writingFiles = !!useNowSay(active?.id ?? "", (n) => (n.k === "writing" || n.k === "running" ? "yes" : ""));
  const making = busy && newestReply?.streaming && (writingFiles || newestReply.build) ? newestReply : undefined;
  const mySeen = active && seen.chat === active.id ? seen : undefined;
  const showing = Math.min(mySeen?.n ?? versions.length, versions.length);
  const hasBench = !!active && (versions.length > 0 || !!making);
  const beside = hasBench && width >= BESIDE && !mySeen?.shut;
  function showApp(n?: number) {
    if (!active) return;
    setSeen({ chat: active.id, n: n === versions.length ? undefined : n });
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
      onAt={(n) => setSeen({ chat: active.id, n: n === versions.length ? undefined : n })}
      onFix={(problem) => clear() && void runReply(commitUser(`The app shows this error: ${problem}\n\nPlease fix it.`, active, { agentId: "chassis", autoPick: false, model: AGENTS.chassis.model }))}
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
  const spendButton = (
    <button className={`pill spend${left !== null && left < 1 ? " low" : ""}`} onClick={() => sh.openSpend(false)}>
      {sh.loaded ? spending : "…"}
    </button>
  );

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
  /** A plan that hasn't set off: the one thing to do next takes the place of the message box. */
  const newest = shown.at(-1);
  const plan = newest?.trip?.state === "plan" && newest.trip.stops.length > 0 && !busy ? newest : undefined;
  // The same for a trip that's stuck. If you were in the middle of writing something, that stays too.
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
  const waitsNext = active && nexts[active.id];
  const chips = (waitsNext || skill || (tripping && !active) || three || adding.length > 0 || reading > 0) && (
    <div className="chips">
      {waitsNext && chip(I.right, <>Goes next: “{waitsNext.text || waitsNext.files[0]?.name}”</>, "Take it back", () => takeBack(active!.id))}
      {skill && chip(I.skill, <>Using <b>{skill.name}</b></>, `Turn off ${skill.name}`, () => setSkill(undefined))}
      {tripping && !active && chip(I.trip, <><b>A trip.</b> You see the plan first.</>, "Never mind the trip", () => (setTripping(false), keepCursor()))}
      {three && chip(I.three, <><b>Three takes</b> on your next question</>, "Turn off three takes", () => (setThree(false), keepCursor()))}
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
  function onScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }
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
        className={`main on-${page}${roomy ? " wide" : width >= 600 ? " mid" : ""}${page === "chat" && beside ? " has-bench" : ""}${focused ? " on" : ""}`}
        aria-label={many ? `Screen ${place}` : undefined}
        onPointerDownCapture={onFocus}
        onFocusCapture={onFocus}
        onDragOver={(e) => {
          if (page === "kept" || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
        onDrop={(e) => {
          setOver(false);
          if (page === "kept" || !e.dataTransfer.files.length) return;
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
                <button className="ib phone-only" aria-label={screen.from === "home" ? "Back to the front page" : screen.from === "kept" ? "Back to Kept" : "Back to chats"} onClick={() => go({ view: screen.from ?? "chats" })}>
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
                  {active && (active.dim > 1 || versionsAfter(active.messages, "").length > 0) && (
                    <div className="thread-top">
                      {active.dim > 1 && <p className="fine">Copy {active.dim}. The original is still there.</p>}
                      {earlier("")}
                    </div>
                  )}
                  {turns.map((t) => (
                    <section key={t.key} className="turn">
                      {t.q && <Question m={t.q} busy={busy || folding || out} onEdit={onEdit} onPicture={onPicture} />}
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
                            trips={tripActs}
                            live={sh.trips.live[m.id]}
                            trouble={sh.trips.trouble[m.id]}
                            kept={keptIds.has(m.id)}
                            copied={copied === m.id}
                            skillName={m.skillId ? skills.find((k) => k.id === m.skillId)?.name : undefined}
                            act={act}
                          />
                          {earlier(m.id)}
                        </Fragment>
                      ))}
                    </section>
                  ))}
                </div>
              </div>
              <div className="foot">
                {plan?.trip ? (
                  <div className="trip-bar">
                    {plan.trip.said && <div className="err">{plan.trip.said}</div>}
                    <p className="fine">Wayfold&apos;s server can read a trip while it runs. Leave out client names and anything confidential.</p>
                    <div className="acts">
                      <button className="btn" onClick={() => setSheet({ is: "cap" })} aria-label={`The most it can spend: ${dollars(plan.trip.cap)}. Change it`}>
                        Up to {dollars(plan.trip.cap)}
                      </button>
                      <button className="btn go" onClick={() => tripActs.start(plan.id)}>
                        Start the trip
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {stuck && crew && (
                      <div className="trip-bar needs">
                        <TripAsks key={stuck.id} msgId={stuck.id} trip={crew} trouble={sh.trips.trouble[stuck.id]} acts={tripActs} />
                      </div>
                    )}
                    <div hidden={!!stuck && !ready}>
                      <Composer
                        {...boxProps}
                        docked
                        face={pick}
                        who={pick}
                        holder={busy ? "Add what comes next" : three ? "Ask all three" : versions.length && pick === "chassis" ? "Say what to change" : agent ? `Ask ${agent.name} a follow-up` : "Ask a follow-up"}
                        say={busy ? "Next" : "Send"}
                        ready={ready && !reading && !folding && !!active}
                        busy={busy}
                        onSend={() => send()}
                        onStop={stop}
                        onFocus={() => (typingIn.current = true)}
                        onBlur={() => (typingIn.current = false)}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
            {beside && bench}
          </>
        ) : page === "kept" ? (
          <>
            <header className="bar">
              <h1>Kept</h1>
              {spendButton}
              {screenButtons}
            </header>
            <div className="scroll" ref={scrollRef}>
              <KeptView
                kept={kept}
                checking={sh.checking}
                notes={sh.checkNotes}
                chatIds={new Set(chats.map((c) => c.id))}
                onCheck={(k) => void sh.checkKept(k)}
                onStop={() => sh.stopCheck()}
                onEdit={(id, question) => setKept((list) => list.map((k) => (k.id === id ? { ...k, question } : k)))}
                onRemove={sh.removeKept}
                onOpenChat={openChat}
              />
            </div>
          </>
        ) : (
          <Home
            sh={sh}
            screen={screen.key}
            header={
              <header className="bar">
                <h1 className="brand">
                  <span className="phone-only">
                    <Mark size={26} />
                  </span>
                  <span className="phone-only">Wayfold</span>
                  <span className="sr wide-only">Wayfold</span>
                </h1>
                {spendButton}
                {screenButtons}
              </header>
            }
            box={boxProps}
            roomy={roomy}
            width={width}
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
            files={adding.length > 0}
            ready={ready && !reading && !folding}
            onFile={() => addRef.current?.click()}
            onSend={send}
            onOpen={openChat}
            onKept={() => go({ view: "kept" })}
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
      {sheet?.is === "else" && <WhoSheet title="Ask someone else" without={active?.messages.find((m) => m.id === sheet.msg)?.agentId} onPick={(p) => p !== "auto" && askElse(sheet.msg, p)} onClose={() => setSheet(null)} />}
      {sheet?.is === "who" && <WhoSheet title="Who answers?" auto pick={pick} onPick={setAgent} onClose={() => setSheet(null)} />}
      {sheet?.is === "plus" && (
        <PlusSheet
          skill={skill}
          suggested={suggestSkill(skills, draft || lastSaid)}
          canThree={canThree}
          onFiles={() => {
            setSheet(null);
            addRef.current?.click();
          }}
          onSkill={setSkill}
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
