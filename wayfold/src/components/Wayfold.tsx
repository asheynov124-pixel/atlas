"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AGENTS, COUNCIL, CREW, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import { findApp, savedKey, versionsOf } from "@/lib/apps";
import { ACCEPT, MOST, attach, filesIn, fits, loadData, readFile, saveData, tidy, type FileRef } from "@/lib/files";
import { applyCheck, runCheck, type Kept } from "@/lib/kept";
import { roadsOf, snippetOf, whenShort } from "@/lib/lists";
import { readBackup, settle } from "@/lib/merge";
import { hashOf, parseHash, type Route } from "@/lib/route";
import { suggestSkill, type SkillInfo } from "@/lib/skills";
import { DEFAULT_LIMIT, addSpent, allowMore, loadLimit, loadSpent, money, roomToday, saveLimit } from "@/lib/spend";
import { bringBack, current, replaceFrom, startedAt as chatStart, toApiMessages, uid, versionsAfter, type Chat, type CouncilPart, type Msg } from "@/lib/store";
import { streamReply } from "@/lib/stream";
import * as vault from "@/lib/vault";
import { loadYou, saveYou, withNote, type You } from "@/lib/you";
import { ChatList } from "./ChatList";
import { Figure, I, Icon, Mark } from "./Figures";
import { BigPicture, FileCard } from "./Files";
import { KeptView, type CheckNote, type Checking } from "./KeptView";
import { MapPicker } from "./MapPicker";
import { Question } from "./Question";
import { Reply, type ReplyAct } from "./Reply";
import { Row, Sheet } from "./Sheet";
import { ChatMenu, PlusSheet, PortalSheet, RoadsSheet, SkillsSheet, SpendSheet, WhoSheet, YouSheet, roleOf } from "./Sheets";

const NAMES = Object.fromEntries(CREW.map((a) => [a.id, a.name]));
const FOLD_MS = 250; // the page folding over to a new road
const STARTERS: AgentId[] = ["voss", "quill", "milo"];

/** Where the last message of yours is, at or before `upto`, or -1. */
function lastQuestion(messages: Msg[], upto = messages.length - 1): number {
  return messages.slice(0, upto + 1).map((m) => m.role).lastIndexOf("user");
}

const notSent = (names: string[]) =>
  names.length ? `This answer couldn't see ${names.map((n) => `“${n}”`).join(", ")}. ${names.length > 1 ? "They're" : "It's"} too big to send along again, or no longer on this device.` : undefined;

const touch = () => window.matchMedia("(pointer: coarse)").matches;

const NO_CHATS: Chat[] = [];
const NO_KEPT: Kept[] = [];
const setChats = vault.chats.set;
const setKept = vault.kept.set;
type Toast = { text: string; undo?: () => void };
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const SAVE_WARNING: Record<Exclude<vault.Status, "ok">, string> = {
  low: "Storage on this device is almost full. Back up your chats, then delete a few old ones.",
  full: "There's no room left on this device, so your newest messages aren't saved. Back them up, then delete a few old chats.",
  off: "This browser isn't saving your chats right now. Back them up before you close this page.",
};

type Open =
  | { is: "plus" | "who" | "roads" | "you" }
  | { is: "picture"; file: FileRef }
  | { is: "skills"; first: string }
  | { is: "spend"; paused: boolean }
  | { is: "portal" | "else"; msg: string }
  | { is: "menu"; id: string };

/** What a chat said before you edited or retried it. */
function Earlier({ name, messages, open, busy, onToggle, onUse, onPicture, act }: { name: string; messages: Msg[]; open: boolean; busy: boolean; onToggle: () => void; onUse: () => void; onPicture: (f: FileRef) => void; act: (what: ReplyAct, id: string) => void }) {
  return (
    <div className="earlier">
      <button className="thought-tog" onClick={onToggle} aria-expanded={open}>
        <Icon d={I.past} size={16} />
        {open ? `Hide ${name.toLowerCase()}` : name}
      </button>
      {open && (
        <>
          {messages.map((m) => (m.role === "user" ? <Question key={m.id} m={m} busy onPicture={onPicture} /> : <Reply key={m.id} m={m} last={false} past busy kept={false} copied={false} act={act} />))}
          <button className="btn" onClick={onUse} disabled={busy}>
            Go back to this version
          </button>
        </>
      )}
    </div>
  );
}

export default function Wayfold() {
  const chats = useSyncExternalStore(vault.subscribe, vault.chats.getList, () => NO_CHATS);
  const kept = useSyncExternalStore(vault.subscribe, vault.kept.getList, () => NO_KEPT);
  const saving = useSyncExternalStore(vault.subscribe, vault.getStatus, () => "ok" as const);
  const [route, setRoute] = useState<Route>({ view: "home" });
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [newAgent, setNewAgent] = useState<Pick>("auto");
  const [newModel, setNewModel] = useState<ModelKey>(AGENTS.blip.model);
  const [newSkill, setNewSkill] = useState<string | undefined>(undefined);
  const [newThink, setNewThink] = useState<ThinkKey>("auto");
  const [busy, setBusy] = useState(false);
  const [folding, setFolding] = useState(false);
  const [sheet, setSheet] = useState<Open | null>(null);
  const [spent, setSpent] = useState(0);
  const [limit, setLimit] = useState<number | null>(DEFAULT_LIMIT);
  const [left, setLeft] = useState<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [checking, setChecking] = useState<Checking>(null);
  const [checkNotes, setCheckNotes] = useState<Record<string, CheckNote>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [you, setYou] = useState<You>({ notes: "" });
  const [owner, setOwner] = useState(""); // the name set on the server
  const [adding, setAdding] = useState<FileRef[]>([]);
  const [reading, setReading] = useState(0);
  const [over, setOver] = useState(false); // a file is being dragged over the page
  const [openPast, setOpenPast] = useState<number | null>(null); // the earlier version being looked at
  const fileRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const replyingIn = useRef<string | null>(null); // the chat a reply is arriving in
  const checkAbort = useRef<AbortController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const foldRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    fetch("/api/skills")
      .then((r) => (r.ok ? r.json() : { skills: [] }))
      .then((d: { skills?: SkillInfo[]; name?: string }) => {
        setSkills(d.skills ?? []);
        setOwner(d.name ?? "");
      })
      .catch(() => setSkills([]));
  }, []);

  // Pin the app to the visible screen. On phones the keyboard and browser bars change it,
  // and iOS would otherwise scroll the whole page and push the top bar out of reach.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let width = 0;
    let tallest = 0;
    const fit = () => {
      if (window.innerWidth !== width) [width, tallest] = [window.innerWidth, 0]; // turned sideways
      tallest = Math.max(tallest, vv.height);
      // The keyboard is up: hide the tabs to make room. Going by focus instead would bring them back
      // under your finger as you tap Send, and the tap would miss.
      document.documentElement.classList.toggle("typing", touch() && tallest - vv.height > 150);
      document.documentElement.style.setProperty("--vvh", `${vv.height}px`);
      document.documentElement.style.setProperty("--vvtop", `${vv.offsetTop}px`);
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
    };
  }, []);

  useEffect(() => {
    setSpent(loadSpent());
    setLimit(loadLimit());
    setYou(loadYou());
    void vault.start().then(() => {
      setLoaded(true);
      // Only when every chat could be read: otherwise their files would look unused.
      if (vault.getStatus() === "ok") void tidy(new Set(vault.chats.getList().flatMap((c) => [savedKey(c.rootId), ...filesIn(c.messages).map((f) => f.id)])));
    });
  }, []);

  // The page address says where you are, so Back and reload work.
  useEffect(() => {
    const read = () => {
      stick.current = true;
      setSheet(null);
      setRoute(parseHash(window.location.hash ?? ""));
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  const go = useCallback((to: Route) => {
    stick.current = true; // open a chat at its latest message
    setSheet(null);
    setRoute(to);
    if (window.history && window.location.hash !== hashOf(to)) window.history.pushState(null, "", hashOf(to));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const active = useMemo(() => (route.view === "chat" && chats.find((c) => c.id === route.id)) || null, [chats, route]);
  const pick: Pick = active ? (active.autoPick ? "auto" : active.agentId) : newAgent;
  const model: ModelKey = active ? active.model : newModel;
  const agent = pick === "auto" ? null : AGENTS[pick];
  const skillId = active ? active.skillId : newSkill;
  const think: ThinkKey = (active ? active.think : newThink) ?? "auto";
  const skill = skills.find((k) => k.id === skillId);
  const shown = useMemo(() => (active ? current(active.messages) : []), [active]);
  // Reading every answer for apps on each streamed word would be wasteful, so wait for it to finish.
  const lastDone = shown.findLast((m) => m.role === "assistant" && !m.streaming)?.id;
  const apps = useMemo(() => versionsOf(shown.filter((m) => !m.streaming)), [lastDone, shown.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const roads = useMemo(() => (active ? roadsOf(active, chats) : []), [active, chats]);
  const keptIds = useMemo(() => new Set(kept.map((k) => k.msgId)), [kept]);
  // The last three conversations, each at the road you used last.
  const recent = useMemo(() => {
    const seen = new Set<string>();
    return [...chats]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((c) => !seen.has(c.rootId) && seen.add(c.rootId))
      .slice(0, 3);
  }, [chats]);

  const readLeft = useCallback(() => {
    fetch("/api/credits")
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: { left?: number | null }) => setLeft(typeof d.left === "number" ? d.left : null))
      .catch(() => {});
  }, []);

  // A new day starts from zero, even if the app stays open overnight. Timers stop while a device
  // sleeps, so look again whenever the app comes back too.
  useEffect(() => {
    let asked = 0;
    const look = () => {
      setSpent(loadSpent());
      if (document.visibilityState !== "visible" || Date.now() - asked < 5 * 60_000) return;
      asked = Date.now();
      readLeft();
    };
    look();
    const timer = setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    window.addEventListener("pageshow", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
      window.removeEventListener("pageshow", look);
    };
  }, [readLeft]);

  // Follow the reply as it is written, unless the reader scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !active || !stick.current) return;
    // A verdict or an app is read from its top, not its end.
    const answers = el.querySelectorAll("article.reply");
    const top = answers[answers.length - 1]?.querySelector(".verdict, .app-card");
    const inChat = top && getComputedStyle(top).position !== "fixed";
    el.scrollTop = inChat ? el.scrollTop + top.getBoundingClientRect().top - el.getBoundingClientRect().top - 12 : el.scrollHeight;
  }, [active]);

  // Every other page opens at the top.
  useEffect(() => {
    if (scrollRef.current && route.view !== "chat") scrollRef.current.scrollTop = 0;
  }, [route]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 220) + "px";
  }, [draft, route]);

  useEffect(() => setOpenPast(null), [route]);

  const patchChat = useCallback((chatId: string, fn: (c: Chat) => Chat) => {
    setChats((list) => list.map((c) => (c.id === chatId ? fn(c) : c)));
  }, []);

  const patchMsg = useCallback(
    (chatId: string, msgId: string, fn: (m: Msg) => Msg) => {
      patchChat(chatId, (c) => ({ ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) }));
    },
    [patchChat],
  );

  /** One thing at a time: a reply, or a new road opening. Refs, so it's right even before the next render. */
  function occupied() {
    return foldRef.current || !!abortRef.current;
  }

  /** Free to start, and within today's limit. Over the limit, it asks first. */
  function clear() {
    if (occupied()) return false;
    if (roomToday()) return true;
    setSheet({ is: "spend", paused: true });
    return false;
  }

  function charge(usd: number) {
    if (usd <= 0) return;
    setSpent(addSpent(usd));
    setTimeout(readLeft, 2000); // the balance takes a moment to catch up
  }

  function setAgent(id: Pick) {
    setSheet(null);
    if (active) patchChat(active.id, (c) => (id === "auto" ? { ...c, autoPick: true } : { ...c, agentId: id, autoPick: false, model: AGENTS[id].model }));
    else {
      setNewAgent(id);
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

  async function checkKept(k: Kept) {
    if (checking || !roomToday()) {
      if (!checking) setSheet({ is: "spend", paused: true });
      return;
    }
    const ctrl = new AbortController();
    checkAbort.current = ctrl;
    const startedAt = Date.now();
    setChecking({ id: k.id, status: "Starting" });
    setCheckNotes(({ [k.id]: _old, ...rest }) => rest);
    const r = await runCheck(k, (status) => setChecking({ id: k.id, status }), ctrl.signal);
    charge(r.cost);
    if (r.ok) {
      setKept((list) => list.map((x) => (x.id === k.id ? applyCheck(x, r, startedAt) : x)));
      if (r.verdict !== "changed") {
        const text = r.verdict === "none" ? "I didn't find anything new." : "Only minor news. It's under Details.";
        setCheckNotes((n) => ({ ...n, [k.id]: { text } }));
      }
    } else if (r.error) {
      const text = r.error;
      setCheckNotes((n) => ({ ...n, [k.id]: { text, bad: true } }));
    }
    setChecking(null);
    checkAbort.current = null;
  }

  function removeKept(id: string) {
    const k = vault.kept.remove(id);
    if (k) setToast({ text: "Stopped following that question.", undo: () => vault.kept.restore([k]) });
  }

  function newChat() {
    setNewAgent("auto");
    setNewSkill(undefined);
    setNewThink("auto");
    go({ view: "home" });
    if (!touch()) setTimeout(() => taRef.current?.focus(), 50); // on a phone the keyboard would cover the map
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
        said.push(`${got.ref.name} doesn't fit in this message with the rest. Send it on its own.`);
        continue;
      }
      const ref = { ...got.ref, id: uid() };
      if (!(await saveData(ref.id, got.data))) said.push(`${ref.name} is here until you close Wayfold: this device wouldn't store it.`);
      if (got.say) said.push(got.say);
      have = [...have, ref];
      setAdding((now) => [...now, ref]);
    }
    setReading((n) => n - 1);
    if (said.length) setToast({ text: said.join(" ") });
  }

  /** Add your message to a chat, or to a new one, and return that chat. */
  function commitUser(text: string, into: Chat | null, change?: Partial<Chat>, files: FileRef[] = []): Chat {
    const now = Date.now();
    const said: Msg[] = text || files.length ? [{ id: uid(), role: "user", content: text, ...(files.length ? { files } : {}) }] : [];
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
      agentId: newAgent === "auto" ? "blip" : newAgent,
      autoPick: newAgent === "auto",
      model: newModel,
      skillId: newSkill,
      think: newThink,
      dim: 1,
      createdAt: now,
      updatedAt: now,
      messages: said,
    };
    setChats((list) => [chat, ...list]);
    go({ view: "chat", id });
    return chat;
  }

  async function runReply(chat: Chat, mode?: string) {
    const msgId = uid();
    const auto = !!chat.autoPick;
    const placeholder: Msg = { id: msgId, role: "assistant", content: "", agentId: auto ? undefined : chat.agentId, model: chat.model, streaming: true, skillId: chat.skillId, think: chat.think, status: auto ? "Picking who answers" : "Thinking" };
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, placeholder] }));
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    replyingIn.current = chat.id;
    setBusy(true);
    stick.current = true;
    const { messages, left } = await attach(toApiMessages(chat.messages, NAMES));
    const r = await streamReply(
      { agentId: auto ? "auto" : chat.agentId, model: chat.model, messages, mode, skillId: chat.skillId, thinking: chat.think, you: { ...you, name } },
      (live) => {
        if (live.agent) {
          const who = live.agent;
          const m2 = live.model ?? AGENTS[who].model;
          patchChat(chat.id, (c) => ({ ...c, agentId: who, model: m2, autoPick: false }));
          patchMsg(chat.id, msgId, (m) => ({ ...m, agentId: who, model: m2, picked: true, status: "Thinking" }));
          return;
        }
        patchMsg(chat.id, msgId, (m) => ({ ...m, content: live.text, thinking: live.thinking, status: live.status }));
      },
      ctrl.signal,
    );
    patchMsg(chat.id, msgId, (m) => ({ ...m, content: r.text, streaming: false, status: undefined, cost: r.cost, note: [r.note, notSent(left)].filter(Boolean).join(" ") || undefined, error: r.error, thinking: r.thinking, sources: r.sources, remember: r.remember, at: Date.now() }));
    charge(r.cost);
    setBusy(false);
    abortRef.current = null;
    replyingIn.current = null;
  }

  async function runCouncil(chat: Chat) {
    const msgId = uid();
    const council: CouncilPart[] = COUNCIL.map((id) => ({ agentId: id, content: "", done: false }));
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, { id: msgId, role: "assistant", content: "", streaming: true, council }] }));
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    replyingIn.current = chat.id;
    setBusy(true);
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
        charge(r.cost);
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
      setVerdict({ content: r.text, done: true, error: r.text ? undefined : (r.error ?? r.note), cost: r.cost });
      charge(r.cost);
    }
    patchMsg(chat.id, msgId, (m) => ({ ...m, streaming: false, note: notSent(left) }));
    setBusy(false);
    abortRef.current = null;
    replyingIn.current = null;
  }

  function send() {
    const text = draft.trim();
    if ((!text && !adding.length) || reading || !clear()) return;
    const files = adding;
    setDraft("");
    setAdding([]);
    void runReply(commitUser(text, active, undefined, files));
  }

  function stop() {
    abortRef.current?.abort();
  }

  /** Copy a chat, up to and including its message number `upto`, onto a new road, and carry on there. */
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
    }, FOLD_MS);
  }

  /** Do something with an answer: right here if it's the latest, otherwise on a new road. */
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

  /** Set aside a message and what follows it, and answer afresh in the same place. */
  function redo(id: string, edit?: string) {
    const m = active?.messages.find((x) => x.id === id);
    if (!active || !m || !clear()) return;
    const here = vault.chats.get(active.id) ?? active;
    const next: Chat = {
      ...here,
      updatedAt: Date.now(),
      messages: [...replaceFrom(here.messages, id), ...(edit === undefined ? [] : [{ id: uid(), role: "user" as const, content: edit, ...(m.files ? { files: m.files } : {}) }])],
    };
    if (lastQuestion(current(next.messages)) < 0) return;
    setChats((list) => list.map((c) => (c.id === next.id ? next : c)));
    void (m.council ? runCouncil(next) : runReply(next));
  }

  function askElse(msg: string, id: AgentId) {
    fromAnswer(msg, (c) => void runReply(commitUser(`What do you think, ${AGENTS[id].name}?`, c, { agentId: id, autoPick: false, model: AGENTS[id].model }), "second"));
  }

  /** Three takes on what's in the box, or on your last question if it's empty. */
  function threeTakes() {
    const text = draft.trim();
    if ((!text && !adding.length && !(active && lastQuestion(shown) >= 0)) || reading || !clear()) return;
    const files = adding;
    setSheet(null);
    setDraft("");
    setAdding([]);
    void runCouncil(commitUser(text, active, undefined, files));
  }

  function removeChat(id: string) {
    if (replyingIn.current === id) stop();
    const c = vault.chats.remove(id);
    setSheet(null);
    if (!c) return;
    if (active?.id === id) go({ view: "chats" });
    setToast({ text: `Deleted “${c.title}”.`, undo: () => vault.chats.restore([settle(c)]) });
  }

  /** Hand over a file: the share sheet on phones, a download elsewhere. False if you closed the share sheet. */
  async function hand(file: File): Promise<boolean> {
    if (touch() && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return true;
      } catch (e) {
        if ((e as Error).name === "AbortError") return false;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  }

  /** Every chat, with its photos, files and what its apps saved, as one file. */
  async function backUp() {
    const b = vault.makeBackup();
    b.you = you;
    b.files = {};
    for (const id of b.chats.flatMap((c) => [savedKey(c.rootId), ...filesIn(c.messages).map((f) => f.id)])) {
      const data = id in b.files ? null : await loadData(id);
      if (data) b.files[id] = data;
    }
    const file = `wayfold-backup-${new Date().toLocaleDateString("en-CA")}.json`;
    if (await hand(new File([JSON.stringify(b)], file, { type: "application/json" }))) setToast({ text: `Backed up ${count(b.chats.length, "chat")}.` });
  }

  async function restoreFrom(file: File) {
    const b = readBackup(await file.text().catch(() => ""));
    if (!b) return setToast({ text: "That file isn't a Wayfold backup." });
    let full = false;
    for (const [id, data] of Object.entries(b.files ?? {})) if (data && (await loadData(id)) === null && !(await saveData(id, data))) full = true;
    if (b.you && you.name === undefined && !you.notes) changeYou(b.you);
    const n = vault.restoreBackup(b);
    if (full) return setToast({ text: "Your chats are back, but there wasn't room for every photo and file in them." });
    const parts = [n.chats && count(n.chats, "chat"), n.kept && count(n.kept, "kept question")].filter(Boolean);
    setToast({ text: parts.length ? `Brought back ${parts.join(" and ")}.` : "Everything in that backup is already here." });
  }

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1400);
    } catch {
      setToast({ text: "This browser didn't allow copying." });
    }
  }

  function changeYou(next: You) {
    setYou(next);
    if (!saveYou(next)) setToast({ text: "This browser didn't save your notes. They'll last until you close Wayfold." });
  }

  function onReply(what: ReplyAct, id: string, extra = "") {
    const m = active?.messages.find((x) => x.id === id);
    if (!active || !m) return;
    if (what === "portal") setSheet({ is: "portal", msg: id });
    else if (what === "retry") redo(id);
    else if (what === "remember" || what === "forget") {
      const next = what === "remember" && m.remember ? withNote(you, m.remember) : null;
      if (next) changeYou(next);
      if (what === "remember") setToast({ text: next ? "Added to your notes. You can change them in Chats." : "Your notes are full, or already say that." });
      patchMsg(active.id, id, (x) => ({ ...x, remember: undefined }));
    }
    else if (what === "copy") void copy(m.id, m.council ? [m.verdict?.content, ...m.council.map((p) => `${AGENTS[p.agentId].name}\n${p.content}`)].filter(Boolean).join("\n\n") : m.content);
    else if (what === "copy-app") void copy(m.id, findApp(m.content)?.code ?? "");
    else if (what === "save-app") {
      const app = findApp(m.content);
      if (app) void hand(new File([app.code], `${app.title.replace(/[^\p{L}\p{N} -]/gu, "").trim() || "app"}.html`, { type: "text/html" }));
    } else if (what === "fix-app") {
      if (clear()) void runReply(commitUser(`The app shows this error: ${extra}\n\nPlease fix it.`, active, { agentId: "chassis", autoPick: false, model: AGENTS.chassis.model }));
    }
    else if (keptIds.has(m.id)) go({ view: "kept" });
    else {
      keep(active, id);
      setToast({ text: "Kept. Check it for changes whenever you like." });
    }
  }
  const replyRef = useRef(onReply);
  replyRef.current = onReply;
  const act = useCallback((what: ReplyAct, id: string, extra?: string) => replyRef.current(what, id, extra), []);
  const redoRef = useRef(redo);
  redoRef.current = redo;
  const onEdit = useCallback((id: string, text: string) => redoRef.current(id, text), []);
  const onPicture = useCallback((file: FileRef) => setSheet({ is: "picture", file }), []);
  const openChat = useCallback((id: string) => go({ view: "chat", id }), [go]);
  const openMenu = useCallback((id: string) => setSheet({ is: "menu", id }), []);

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !touch() && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  const lost = route.view === "chat" && !active; // still loading, or it was deleted
  const page = lost ? "home" : route.view;
  const spending = left === null ? `${money(spent)} today` : `${money(spent)} today, ${money(left)} left`;
  const menuChat = sheet?.is === "menu" ? chats.find((c) => c.id === sheet.id) : undefined;
  const lastSaid = shown[lastQuestion(shown)]?.content ?? "";
  const name = you.name ?? owner;
  const ready = !!draft.trim() || !!adding.length;
  const appProps = useRef(new Map<string, { n: number; newest: boolean; store: string }>());
  /** How an answer's app should run. The same object each time, so a running app isn't redrawn for nothing. */
  const appOf = (id: string) => {
    const n = apps.get(id);
    if (!n || !active) return undefined;
    const now = { n, newest: n === apps.size, store: savedKey(active.rootId) };
    const was = appProps.current.get(id);
    if (was && was.n === now.n && was.newest === now.newest && was.store === now.store) return was;
    appProps.current.set(id, now);
    return now;
  };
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
          busy={busy || folding}
          onToggle={() => setOpenPast(openPast === at ? null : at)}
          onUse={() => {
            setOpenPast(null);
            patchChat(active.id, (c) => ({ ...c, updatedAt: Date.now(), messages: bringBack(c.messages, at) }));
          }}
          onPicture={onPicture}
          act={act}
        />
      );
    });
  const spendButton = (
    <button className={`pill spend${left !== null && left < 1 ? " low" : ""}`} onClick={() => setSheet({ is: "spend", paused: false })}>
      {loaded ? spending : "…"}
    </button>
  );

  return (
    <div className={`app at-${page}`}>
      <aside className="rail" aria-label="Chats">
        <div className="bar">
          <h1 className="phone-only">Chats</h1>
          <button className="brand wide-only" onClick={newChat} aria-label="Wayfold home">
            <Mark />
            Wayfold
          </button>
          <button className="btn go" onClick={newChat}>
            New chat
          </button>
        </div>
        <ChatList chats={chats} activeId={active?.id} ready={loaded} onOpen={openChat} onMenu={openMenu} />
        <div className="rail-foot">
          <button className="btn wide-only" onClick={() => go({ view: "kept" })} aria-current={page === "kept" ? "page" : undefined}>
            <Icon d={I.kept} size={17} />
            Kept{kept.length > 0 && ` (${kept.length})`}
          </button>
          <button className="btn" onClick={() => setSheet({ is: "you" })}>
            <Icon d={I.you} size={17} />
            About you
          </button>
          <button className="btn" onClick={() => void backUp()}>
            <Icon d={I.save} size={17} />
            Back up
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Icon d={I.open} size={17} />
            Restore
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void restoreFrom(f);
            }}
          />
        </div>
      </aside>

      <main
        className="main"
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
        {saving !== "ok" && (
          <div className="savewarn" role="alert">
            <span>{SAVE_WARNING[saving]}</span>
            <button className="btn" onClick={() => void backUp()}>
              Back up chats
            </button>
          </div>
        )}

        {page === "chat" && active ? (
          <header className="bar">
            <button className="ib phone-only" aria-label="Back to chats" onClick={() => go({ view: "chats" })}>
              <Icon d={I.back} />
            </button>
            <h1 className="chat-title">{active.title}</h1>
            {roads.length > 1 && (
              <button className="pill" onClick={() => setSheet({ is: "roads" })}>
                <Icon d={I.road} size={15} />
                {roads.length} roads
              </button>
            )}
            <button className="ib" aria-label="Rename, pin or delete" onClick={() => openMenu(active.id)}>
              <Icon d={I.more} />
            </button>
          </header>
        ) : page === "kept" ? (
          <header className="bar">
            <h1>Kept</h1>
            {spendButton}
          </header>
        ) : (
          <header className="bar">
            <h1 className="phone-only">Wayfold</h1>
            <h1 className="wide-only">Where to{name && `, ${name}`}?</h1>
            {spendButton}
          </header>
        )}

        <div
          className="scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {page === "kept" ? (
            <KeptView
              kept={kept}
              checking={checking}
              notes={checkNotes}
              chatIds={new Set(chats.map((c) => c.id))}
              onCheck={(k) => void checkKept(k)}
              onStop={() => checkAbort.current?.abort()}
              onEdit={(id, question) => setKept((list) => list.map((k) => (k.id === id ? { ...k, question } : k)))}
              onRemove={removeKept}
              onOpenChat={openChat}
            />
          ) : page === "chat" && active ? (
            <div key={active.id} className={`thread${folding ? " folding" : ""}`}>
              {active.dim > 1 && <p className="road-note">Road {active.dim}. The original is still there.</p>}
              {earlier("")}
              {shown.map((m) => (
                <Fragment key={m.id}>
                  {m.role === "user" ? (
                  <Question m={m} busy={busy || folding} onEdit={onEdit} onPicture={onPicture} />
                ) : (
                  <Reply
                    m={m}
                    app={appOf(m.id)}
                    last={m.id === shown[shown.length - 1]?.id}
                    busy={busy || folding}
                    kept={keptIds.has(m.id)}
                    copied={copied === m.id}
                    skillName={m.skillId ? skills.find((k) => k.id === m.skillId)?.name : undefined}
                    act={act}
                  />
                )}
                  {earlier(m.id)}
                </Fragment>
              ))}
            </div>
          ) : (
            loaded &&
            !(lost && !chats.length) && (
              <div className="home">
                <MapPicker who={newAgent} onPick={setAgent} />
                {newAgent !== "auto" ? (
                  <section>
                    <h2 className="cap">
                      {AGENTS[newAgent].name}: “{AGENTS[newAgent].hello}”
                    </h2>
                    <Row icon={<Figure who={newAgent} size={34} />} title={AGENTS[newAgent].example} note="Tap to try this one" onClick={() => setDraft(AGENTS[newAgent as AgentId].example)} />
                  </section>
                ) : recent.length ? (
                  <section>
                    <h2 className="cap">Pick up where you left off</h2>
                    {recent.map((c) => (
                      <Row key={c.id} icon={<Figure who={c.autoPick ? "auto" : c.agentId} size={34} />} title={c.title} note={`${whenShort(c.updatedAt)}. ${snippetOf(c)}`} onClick={() => openChat(c.id)} />
                    ))}
                  </section>
                ) : (
                  <section>
                    <h2 className="cap">Not sure where to start?</h2>
                    {STARTERS.map((id) => (
                      <Row
                        key={id}
                        icon={<Figure who={id} size={34} />}
                        title={AGENTS[id].example}
                        note={`${AGENTS[id].name}, ${AGENTS[id].role}`}
                        onClick={() => {
                          setAgent(id);
                          setDraft(AGENTS[id].example);
                        }}
                      />
                    ))}
                  </section>
                )}
              </div>
            )
          )}
        </div>

        {page !== "kept" && (
          <div className="foot">
            {skill && (
              <div className="skill-on">
                <Icon d={I.bolt} size={16} />
                <span>
                  Using <b>{skill.name}</b>
                </span>
                <button className="ib" onClick={() => setSkill(undefined)} aria-label={`Turn off ${skill.name}`}>
                  <Icon d={I.close} size={16} />
                </button>
              </div>
            )}
            {(adding.length > 0 || reading > 0) && (
              <div className="adding">
                {adding.map((f) => (
                  <FileCard key={f.id} f={f} onRemove={() => setAdding((list) => list.filter((x) => x.id !== f.id))} />
                ))}
                {reading > 0 && (
                  <span className="live-inline" role="status">
                    Reading…
                  </span>
                )}
              </div>
            )}
            <div className="ask">
              <button className="ib" aria-label="Add to your message" onClick={() => setSheet({ is: "plus" })}>
                <Icon d={I.plus} size={22} />
              </button>
              <textarea
                ref={taRef}
                rows={1}
                value={draft}
                onChange={(e) => {
                  const v = e.target.value;
                  if (skills.length && v.startsWith("/") && !draft) setSheet({ is: "skills", first: v.slice(1) });
                  else setDraft(v);
                }}
                onKeyDown={onKey}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files];
                  if (!files.length) return;
                  e.preventDefault();
                  void addFiles(files);
                }}
                placeholder={page === "chat" ? "Ask a follow-up" : agent ? `Ask ${agent.name}` : "Ask anything"}
                aria-label="Message"
              />
              <button className="ib" aria-label={`Who answers: ${roleOf(pick)}`} onClick={() => setSheet({ is: "who" })}>
                <Figure who={pick} size={32} />
              </button>
              {busy ? (
                <button className="ib stop-it" onClick={stop} aria-label="Stop">
                  <Icon d={I.stop} size={22} />
                </button>
              ) : (
                <button className="ib go" onClick={send} aria-label="Send" disabled={!ready || !!reading || folding}>
                  <Icon d={I.send} size={22} />
                </button>
              )}
            </div>
            <p className="fine wide-only">Wayfold can make mistakes. Powered by Claude.</p>
          </div>
        )}
      </main>

      <nav className="tabs" aria-label="Pages">
        <button onClick={newChat} aria-current={page === "home" ? "page" : undefined}>
          <Icon d={I.map} size={22} />
          Ask
        </button>
        <button onClick={() => go({ view: "chats" })} aria-current={page === "chats" ? "page" : undefined}>
          <Icon d={I.chats} size={22} />
          Chats
        </button>
        <button onClick={() => go({ view: "kept" })} aria-current={page === "kept" ? "page" : undefined}>
          <Icon d={I.kept} size={22} />
          Kept
        </button>
      </nav>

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
          skillCount={skills.length}
          think={think}
          model={model}
          auto={pick === "auto"}
          canThree={!busy && (ready || !!lastSaid)}
          onFiles={() => {
            setSheet(null);
            addRef.current?.click();
          }}
          onSkills={() => setSheet({ is: "skills", first: "" })}
          onSkill={setSkill}
          onThink={setThink}
          onModel={setModel}
          onThree={threeTakes}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.is === "skills" && <SkillsSheet skills={skills} chosen={skillId} first={sheet.first} onPick={setSkill} onClose={() => setSheet(null)} />}
      {sheet?.is === "spend" && (
        <SpendSheet
          spent={spent}
          left={left}
          limit={limit}
          paused={sheet.paused}
          onLimit={(n) => {
            saveLimit(n);
            setLimit(n);
            if (sheet.paused && roomToday()) setSheet(null);
          }}
          onMore={() => {
            allowMore();
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.is === "roads" && <RoadsSheet roads={roads} activeId={active?.id} onOpen={openChat} onClose={() => setSheet(null)} />}
      {sheet?.is === "you" && (
        <YouSheet
          you={{ name, notes: you.notes }}
          onSave={(y) => {
            changeYou(y);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.is === "picture" && (
        <Sheet title={sheet.file.name} onClose={() => setSheet(null)}>
          <BigPicture f={sheet.file} />
        </Sheet>
      )}
      {menuChat && (
        <ChatMenu
          chat={menuChat}
          onRename={(title) => {
            patchChat(menuChat.id, (c) => ({ ...c, title }));
            setSheet(null);
          }}
          onPin={() => {
            patchChat(menuChat.id, (c) => ({ ...c, pinned: !c.pinned }));
            setSheet(null);
          }}
          onDelete={() => removeChat(menuChat.id)}
          onClose={() => setSheet(null)}
        />
      )}

      <div className="toast-box" role="status">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            {toast.undo && (
              <button
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
