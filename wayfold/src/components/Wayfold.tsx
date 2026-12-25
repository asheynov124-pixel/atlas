"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AGENTS, COUNCIL, CREW, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import { applyCheck, runCheck, type Kept } from "@/lib/kept";
import { roadsOf, snippetOf, whenShort } from "@/lib/lists";
import { readBackup, settle } from "@/lib/merge";
import { hashOf, parseHash, type Route } from "@/lib/route";
import { suggestSkill, type SkillInfo } from "@/lib/skills";
import { DEFAULT_LIMIT, addSpent, allowMore, loadLimit, loadSpent, money, roomToday, saveLimit } from "@/lib/spend";
import { startedAt as chatStart, toApiMessages, uid, type Chat, type CouncilPart, type Msg } from "@/lib/store";
import { streamReply } from "@/lib/stream";
import * as vault from "@/lib/vault";
import { ChatList } from "./ChatList";
import { Figure, I, Icon, Mark } from "./Figures";
import { KeptView, type CheckNote, type Checking } from "./KeptView";
import { MapPicker } from "./MapPicker";
import { Reply, type ReplyAct } from "./Reply";
import { Row } from "./Sheet";
import { ChatMenu, PlusSheet, PortalSheet, RoadsSheet, SkillsSheet, SpendSheet, WhoSheet, roleOf } from "./Sheets";

const NAMES = Object.fromEntries(CREW.map((a) => [a.id, a.name]));
const FOLD_MS = 250; // the page folding over to a new road
const STARTERS: AgentId[] = ["voss", "quill", "milo"];

/** Where the last message of yours is, at or before `upto`, or -1. */
function lastQuestion(messages: Msg[], upto = messages.length - 1): number {
  return messages.slice(0, upto + 1).map((m) => m.role).lastIndexOf("user");
}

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
  | { is: "plus" | "who" | "roads" }
  | { is: "skills"; first: string }
  | { is: "spend"; paused: boolean }
  | { is: "portal" | "else"; index: number }
  | { is: "menu"; id: string };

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
  const fileRef = useRef<HTMLInputElement>(null);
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
      .then((d: { skills?: SkillInfo[] }) => setSkills(d.skills ?? []))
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
    void vault.start().then(() => setLoaded(true));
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
    if (el && active && stick.current) el.scrollTop = el.scrollHeight;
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
  function keep(chat: Chat, index: number) {
    const m = chat.messages[index];
    const questions = chat.messages.slice(0, index).filter((x) => x.role === "user");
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

  /** Add your message to a chat, or to a new one, and return that chat. */
  function commitUser(text: string, into: Chat | null, change?: Partial<Chat>): Chat {
    const now = Date.now();
    const said: Msg[] = text ? [{ id: uid(), role: "user", content: text }] : [];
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
      title: text.slice(0, 60) || "New chat",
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
    const r = await streamReply(
      { agentId: auto ? "auto" : chat.agentId, model: chat.model, messages: toApiMessages(chat.messages, NAMES), mode, skillId: chat.skillId, thinking: chat.think },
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
    patchMsg(chat.id, msgId, (m) => ({ ...m, content: r.text, streaming: false, status: undefined, cost: r.cost, note: r.note, error: r.error, thinking: r.thinking, sources: r.sources, at: Date.now() }));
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
    const history = toApiMessages(chat.messages.slice(0, lastQuestion(chat.messages) + 1), NAMES);
    await Promise.all(
      COUNCIL.map(async (id) => {
        const setPart = (fn: (p: CouncilPart) => CouncilPart) =>
          patchMsg(chat.id, msgId, (m) => ({ ...m, council: m.council?.map((p) => (p.agentId === id ? fn(p) : p)) }));
        const r = await streamReply(
          { agentId: id, model: AGENTS[id].model, messages: history, mode: "council", skillId: chat.skillId, thinking: chat.think },
          (live) => setPart((p) => ({ ...p, content: live.text })),
          ctrl.signal,
        );
        setPart((p) => ({ ...p, content: r.text, done: true, error: r.error, note: r.note, cost: r.cost }));
        charge(r.cost);
      }),
    );
    patchMsg(chat.id, msgId, (m) => ({ ...m, streaming: false }));
    setBusy(false);
    abortRef.current = null;
    replyingIn.current = null;
  }

  function send() {
    const text = draft.trim();
    if (!text || !clear()) return;
    setDraft("");
    void runReply(commitUser(text, active));
  }

  function stop() {
    abortRef.current?.abort();
  }

  /** Copy a chat, up to and including message `upto`, onto a new road, and carry on there. */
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
      messages: from.messages.slice(0, upto + 1).map((m) => ({ ...m, streaming: false, ...(m.role === "assistant" ? { at: m.at ?? began } : {}) })),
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

  /** Do something with the answer at `index`: right here if it's the latest, otherwise on a new road. */
  function fromAnswer(index: number, act: (c: Chat) => void) {
    if (!active || !clear()) return;
    setSheet(null);
    if (index === active.messages.length - 1) act(active);
    else branch(active, index, act);
  }

  function anotherAngle(index: number) {
    const q = active ? lastQuestion(active.messages, index) : -1;
    if (active && q >= 0 && clear()) branch(active, q, (c) => void runReply(c, "reroll"));
  }

  function askElse(index: number, id: AgentId) {
    fromAnswer(index, (c) => void runReply(commitUser(`What do you think, ${AGENTS[id].name}?`, c, { agentId: id, autoPick: false, model: AGENTS[id].model }), "second"));
  }

  /** Three takes on what's in the box, or on your last question if it's empty. */
  function threeTakes() {
    const text = draft.trim();
    if ((!text && !(active && lastQuestion(active.messages) >= 0)) || !clear()) return;
    setSheet(null);
    setDraft("");
    void runCouncil(commitUser(text, active));
  }

  function removeChat(id: string) {
    if (replyingIn.current === id) stop();
    const c = vault.chats.remove(id);
    setSheet(null);
    if (!c) return;
    if (active?.id === id) go({ view: "chats" });
    setToast({ text: `Deleted “${c.title}”.`, undo: () => vault.chats.restore([settle(c)]) });
  }

  /** Hand over every chat as one file: the share sheet on phones, a download elsewhere. */
  async function backUp() {
    const b = vault.makeBackup();
    const name = `wayfold-backup-${new Date().toLocaleDateString("en-CA")}.json`;
    const file = new File([JSON.stringify(b)], name, { type: "application/json" });
    if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        setToast({ text: `Backed up ${count(b.chats.length, "chat")}.` });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return; // closed the share sheet
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setToast({ text: `Backing up ${count(b.chats.length, "chat")} to your downloads.` });
  }

  async function restoreFrom(file: File) {
    const b = readBackup(await file.text().catch(() => ""));
    if (!b) return setToast({ text: "That file isn't a Wayfold backup." });
    const n = vault.restoreBackup(b);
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

  function onReply(what: ReplyAct, index: number) {
    const m = active?.messages[index];
    if (!active || !m) return;
    if (what === "portal") setSheet({ is: "portal", index });
    else if (what === "copy") void copy(m.id, m.council ? m.council.map((p) => `${AGENTS[p.agentId].name}\n${p.content}`).join("\n\n") : m.content);
    else if (keptIds.has(m.id)) go({ view: "kept" });
    else {
      keep(active, index);
      setToast({ text: "Kept. Check it for changes whenever you like." });
    }
  }
  const replyRef = useRef(onReply);
  replyRef.current = onReply;
  const act = useCallback((what: ReplyAct, index: number) => replyRef.current(what, index), []);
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
  const lastSaid = active ? (active.messages[lastQuestion(active.messages)]?.content ?? "") : "";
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

      <main className="main">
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
            <h1 className="wide-only">Where to, Adelin?</h1>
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
              {active.messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={m.id} className="q">
                    {m.content}
                  </div>
                ) : (
                  <Reply
                    key={m.id}
                    m={m}
                    index={i}
                    last={i === active.messages.length - 1}
                    busy={busy || folding}
                    kept={keptIds.has(m.id)}
                    copied={copied === m.id}
                    skillName={m.skillId ? skills.find((k) => k.id === m.skillId)?.name : undefined}
                    act={act}
                  />
                ),
              )}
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
                <button className="ib go" onClick={send} aria-label="Send" disabled={!draft.trim() || folding}>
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
          onAngle={() => anotherAngle(sheet.index)}
          onElse={() => setSheet({ is: "else", index: sheet.index })}
          onThree={() => fromAnswer(sheet.index, (c) => void runCouncil(c))}
          onRoad={() => active && branch(active, sheet.index)}
        />
      )}
      {sheet?.is === "else" && <WhoSheet title="Ask someone else" without={active?.messages[sheet.index]?.agentId} onPick={(p) => p !== "auto" && askElse(sheet.index, p)} onClose={() => setSheet(null)} />}
      {sheet?.is === "who" && <WhoSheet title="Who answers?" auto pick={pick} onPick={setAgent} onClose={() => setSheet(null)} />}
      {sheet?.is === "plus" && (
        <PlusSheet
          skill={skill}
          suggested={suggestSkill(skills, draft || lastSaid)}
          skillCount={skills.length}
          think={think}
          model={model}
          auto={pick === "auto"}
          canThree={!busy && (!!draft.trim() || !!lastSaid)}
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
