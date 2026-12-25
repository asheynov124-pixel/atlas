"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AGENTS, COUNCIL, CREW, MODELS, THINKING, THINK_KEYS, type AgentId, type ModelKey, type Pick, type ThinkKey } from "@/lib/crew";
import {
  TANK_USD,
  addSpent,
  hoursToMidnight,
  loadSpent,
  toApiMessages,
  uid,
  type Chat,
  type CouncilPart,
  type Msg, startedAt as chatStart } from "@/lib/store";
import { applyCheck, runCheck, type Kept } from "@/lib/kept";
import { readBackup, settle } from "@/lib/merge";
import * as vault from "@/lib/vault";
import { AgentAv, Blip, I, Icon, Logo, Swirl } from "./Glyphs";
import { ChatRow } from "./ChatRow";
import { BOOKMARK, KeptView, type CheckNote, type Checking } from "./KeptView";
import { Markdown, Sources } from "./Markdown";

type SkillInfo = { id: string; name: string; blurb: string; group: string; pinned: boolean };
const GROUP_ORDER = ["Think & plan", "Write & voice", "Build apps", "Create & media", "Litigation"];
const BOLT = "M13 2 4 14h7l-1 8 9-12h-7z";
const BRAIN = "M9 4a3 3 0 0 0-3 3v.5A3 3 0 0 0 4 10.5 3 3 0 0 0 5 13a3 3 0 0 0 1 4.5A3 3 0 0 0 9 20a3 3 0 0 0 3-2V6a2 2 0 0 0-3-2zM15 4a3 3 0 0 1 3 3v.5a3 3 0 0 1 2 3 3 3 0 0 1-1 2.5 3 3 0 0 1-1 4.5A3 3 0 0 1 15 20a3 3 0 0 1-3-2";
const GLOBE = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z";

const NAMES = Object.fromEntries(CREW.map((a) => [a.id, a.name]));

type Source = { url: string; title: string };
type StreamResult = { text: string; cost: number; note?: string; error?: string; thinking?: string; sources?: Source[] };
type Live = { text: string; thinking: string; status: string; agent?: AgentId; model?: ModelKey };

async function streamReply(
  args: { agentId: Pick; model: ModelKey; messages: { role: "user" | "assistant"; content: string }[]; mode?: string; skillId?: string; thinking?: ThinkKey },
  onUpdate: (live: Live) => void,
  signal: AbortSignal,
): Promise<StreamResult> {
  let text = "";
  let thinking = "";
  let status = "";
  let spent = 0; // what it has cost so far
  // Keep what did arrive. The reason goes under it, or in its place when there is nothing to show.
  const cutShort = (why: string): StreamResult => ({ text, cost: spent, thinking: thinking || undefined, ...(text ? { note: why } : { error: why }) });
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return { text, cost: 0, note: "Stopped." };
    return { text, cost: 0, error: "Couldn't reach Wayfold. Check your connection." };
  }
  if (res.status === 401) {
    window.location.href = "/login";
    return { text, cost: 0, error: "Locked." };
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { text, cost: 0, error: data.error ?? `Request failed (${res.status}).` };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let out: StreamResult | null = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const ev = JSON.parse(line) as { t?: string; th?: string; st?: string; agent?: AgentId; model?: ModelKey; done?: boolean; cost?: number; spent?: number; note?: string; error?: string; sources?: Source[] };
        spent = ev.cost ?? ev.spent ?? spent;
        if (ev.agent) {
          onUpdate({ text, thinking, status, agent: ev.agent, model: ev.model });
        } else if (ev.t) {
          text += ev.t;
          status = "";
          onUpdate({ text, thinking, status });
        } else if (ev.th) {
          thinking += ev.th;
          onUpdate({ text, thinking, status: status || "Thinking" });
        } else if (typeof ev.st === "string") {
          status = ev.st;
          onUpdate({ text, thinking, status });
        } else if (ev.done) {
          out = { text, cost: spent, note: ev.note, sources: ev.sources?.length ? ev.sources : undefined };
        } else if (ev.error) {
          out = cutShort(ev.error);
        }
      }
    }
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return { ...cutShort(""), error: undefined, note: "Stopped." };
    return cutShort("The connection dropped.");
  }
  return out ? { ...out, thinking: thinking || undefined } : cutShort("This reply was cut off before it finished.");
}

function lastLine(t: string): string {
  const lines = t.trim().split(/\n+/).filter((l) => l.trim());
  const l = (lines[lines.length - 1] ?? "").replace(/[*_#`>]/g, "").trim();
  return l.length > 140 ? "…" + l.slice(-140) : l;
}

/** Where your last message is in a chat, or -1. */
function lastQuestion(chat: Chat): number {
  return chat.messages.map((m) => m.role).lastIndexOf("user");
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late, Adelin?";
  if (h < 12) return "Good morning, Adelin";
  if (h < 18) return "Good afternoon, Adelin";
  return "Good evening, Adelin";
}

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

export default function Wayfold() {
  const chats = useSyncExternalStore(vault.subscribe, vault.chats.getList, () => NO_CHATS);
  const kept = useSyncExternalStore(vault.subscribe, vault.kept.getList, () => NO_KEPT);
  const saving = useSyncExternalStore(vault.subscribe, vault.getStatus, () => "ok" as const);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [newAgent, setNewAgent] = useState<Pick>("auto");
  const [newModel, setNewModel] = useState<ModelKey>(AGENTS.blip.model);
  const [busy, setBusy] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [warping, setWarping] = useState(false);
  const [spent, setSpent] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [newSkill, setNewSkill] = useState<string | undefined>(undefined);
  const [newThink, setNewThink] = useState<ThinkKey>("auto");
  const [thinkOpen, setThinkOpen] = useState(false);
  const [openThoughts, setOpenThoughts] = useState<Record<string, boolean>>({});
  const [SKILLS, setSkills] = useState<SkillInfo[]>([]);
  const SKILL_BY_ID = useMemo(() => Object.fromEntries(SKILLS.map((k) => [k.id, k])) as Record<string, SkillInfo>, [SKILLS]);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [skillQuery, setSkillQuery] = useState("");
  const [skillCursor, setSkillCursor] = useState(0);
  const skillSearchRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<"chat" | "kept">("chat");
  const [checking, setChecking] = useState<Checking>(null);
  const [checkNotes, setCheckNotes] = useState<Record<string, CheckNote>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const replyingIn = useRef<string | null>(null); // the chat a reply is arriving in
  const checkAbort = useRef<AbortController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const warpRef = useRef(false);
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
    const fit = () => {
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
    void vault.start().then(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const active = useMemo(() => chats.find((c) => c.id === activeId) ?? null, [chats, activeId]);
  const pick: Pick = active ? (active.autoPick ? "auto" : active.agentId) : newAgent;
  const model: ModelKey = active ? active.model : newModel;
  const agent = pick === "auto" ? null : AGENTS[pick];
  const skillId = active ? active.skillId : newSkill;
  const think: ThinkKey = (active ? active.think : newThink) ?? "auto";
  const skill: SkillInfo | undefined = skillId ? SKILL_BY_ID[skillId] : undefined;

  const skillMatches = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    const list = q
      ? SKILLS.map((k) => {
          const n = k.name.toLowerCase();
          const rank = n.startsWith(q) ? 0 : n.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : n.includes(q) || k.id.includes(q) ? 2 : (k.blurb + " " + k.group).toLowerCase().includes(q) ? 3 : 9;
          return { k, rank };
        })
          .filter((x) => x.rank < 9)
          .sort((a, b) => a.rank - b.rank)
          .map((x) => x.k)
      : [
          ...SKILLS.filter((k) => k.pinned),
          ...GROUP_ORDER.flatMap((g) => SKILLS.filter((k) => !k.pinned && k.group === g)),
          ...SKILLS.filter((k) => !k.pinned && !GROUP_ORDER.includes(k.group)),
        ];
    return list;
  }, [skillQuery, SKILLS]);

  // A new day fills the tank, even if the app stays open overnight. Timers stop while a device
  // sleeps, so look again whenever the app comes back too.
  const [, setMinute] = useState(0);
  useEffect(() => {
    const look = () => {
      setSpent(loadSpent());
      setMinute(Date.now()); // keeps "Refills in" right
    };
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
  }, []);

  const fluidPct = Math.max(0, Math.round((1 - spent / TANK_USD) * 100));

  // Auto-scroll while the reply streams, unless the reader scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && view === "chat" && activeId && stick.current) el.scrollTop = el.scrollHeight;
  }, [chats, activeId, view]);

  // The home page starts at the top, then stays where the reader puts it.
  useEffect(() => {
    if (scrollRef.current && view === "chat" && !activeId) scrollRef.current.scrollTop = 0;
  }, [activeId, view]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 260) + "px";
  }, [draft]);

  const patchChat = useCallback((chatId: string, fn: (c: Chat) => Chat) => {
    setChats((list) => list.map((c) => (c.id === chatId ? fn(c) : c)));
  }, []);

  const patchMsg = useCallback(
    (chatId: string, msgId: string, fn: (m: Msg) => Msg) => {
      patchChat(chatId, (c) => ({ ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) }));
    },
    [patchChat],
  );

  /** One thing at a time: a reply, or a new dimension opening. Refs, so it's right even before the next render. */
  function occupied() {
    return warpRef.current || !!abortRef.current;
  }

  function charge(usd: number) {
    if (usd > 0) setSpent(addSpent(usd));
  }

  function setAgent(id: Pick) {
    if (id === "auto") {
      if (active) patchChat(active.id, (c) => ({ ...c, autoPick: true }));
      else setNewAgent("auto");
      return;
    }
    if (active) patchChat(active.id, (c) => ({ ...c, agentId: id, autoPick: false, model: AGENTS[id].model }));
    else {
      setNewAgent(id);
      setNewModel(AGENTS[id].model);
    }
  }

  function setModel(m: ModelKey) {
    if (active) patchChat(active.id, (c) => ({ ...c, model: m }));
    else setNewModel(m);
  }

  function setSkill(id: string | undefined) {
    if (active) patchChat(active.id, (c) => ({ ...c, skillId: id }));
    else setNewSkill(id);
  }

  function setThink(k: ThinkKey) {
    if (active) patchChat(active.id, (c) => ({ ...c, think: k }));
    else setNewThink(k);
    setThinkOpen(false);
    setTimeout(() => taRef.current?.focus(), 20);
  }

  function openSkills(query = "") {
    setPortalOpen(false);
    setThinkOpen(false);
    setSkillQuery(query);
    setSkillCursor(0);
    setThinkOpen(false);
    setSkillsOpen(true);
  }

  // Focus the search box the moment the picker renders, so typing after "/" lands in it.
  useLayoutEffect(() => {
    if (skillsOpen) skillSearchRef.current?.focus();
  }, [skillsOpen]);

  function chooseSkill(k: SkillInfo) {
    setSkill(k.id);
    setSkillsOpen(false);
    setSkillQuery("");
    setTimeout(() => taRef.current?.focus(), 20);
  }

  function onSkillKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSkillCursor((i) => Math.min(i + 1, skillMatches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSkillCursor((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const k = skillMatches[skillCursor];
      if (k) chooseSkill(k);
    } else if (e.key === "Escape" || (e.key === "Backspace" && !skillQuery)) {
      e.preventDefault();
      setSkillsOpen(false);
      taRef.current?.focus();
    }
  }

  useEffect(() => {
    document.getElementById(`sk-${skillCursor}`)?.scrollIntoView({ block: "nearest" });
  }, [skillCursor]);

  function openChat(id: string) {
    if (view !== "chat" || id !== activeId) stick.current = true; // open at the latest message
    setView("chat");
    setActiveId(id);
    setSideOpen(false);
  }

  function openKept() {
    setView("kept");
    setSideOpen(false);
    setPortalOpen(false);
    setSkillsOpen(false);
    setThinkOpen(false);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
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
    if (checking) return;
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

  function newChat(withAgent?: AgentId) {
    setView("chat");
    setActiveId(null);
    setNewAgent(withAgent ?? "auto");
    if (withAgent) setNewModel(AGENTS[withAgent].model);
    setNewSkill(undefined);
    setNewThink("auto");
    setThinkOpen(false);
    setSideOpen(false);
    setPortalOpen(false);
    setSkillsOpen(false);
    setTimeout(() => taRef.current?.focus(), 50);
  }

  /** Append the user's message (if any) and return the chat it went into. */
  function commitUser(text: string): Chat {
    const now = Date.now();
    const userMsg: Msg | null = text ? { id: uid(), role: "user", content: text } : null;
    const here = active && (vault.chats.get(active.id) ?? active); // another window may have just added to it
    if (here) {
      const next = { ...here, updatedAt: now, messages: userMsg ? [...here.messages, userMsg] : here.messages };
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
      messages: userMsg ? [userMsg] : [],
    };
    setChats((list) => [chat, ...list]);
    setActiveId(id);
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
    const history = toApiMessages(chat.messages.slice(0, lastQuestion(chat) + 1), NAMES);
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
    if (!text || occupied()) return;
    setDraft("");
    setPortalOpen(false);
    const chat = commitUser(text);
    void runReply(chat);
  }

  function stop() {
    abortRef.current?.abort();
  }

  function warp(then: () => void) {
    setPortalOpen(false);
    setWarping(true);
    warpRef.current = true;
    setTimeout(() => {
      warpRef.current = false;
      then();
      setWarping(false);
    }, 900);
  }

  /** Copy this conversation, up to and including message index `upto`, into a new dimension. */
  function fork(from: Chat, upto: number, thenReroll = false) {
    if (occupied()) return;
    const family = chats.filter((c) => c.rootId === from.rootId);
    const dim = Math.max(...family.map((c) => c.dim)) + 1;
    const now = Date.now();
    const began = chatStart(from, chats);
    const chat: Chat = {
      ...from,
      id: uid(),
      dim,
      forkedFrom: from.dim === 1 ? from.title : `${from.title} (dimension ${from.dim})`,
      createdAt: now,
      updatedAt: now,
      messages: from.messages.slice(0, upto + 1).map((m) => ({ ...m, streaming: false, ...(m.role === "assistant" ? { at: m.at ?? began } : {}) })),
    };
    warp(() => {
      setChats((list) => [chat, ...list]);
      setActiveId(chat.id);
      if (thenReroll) void runReply(chat, "reroll");
    });
  }

  function portalFork() {
    if (active) fork(active, active.messages.length - 1);
  }

  function portalReroll() {
    if (active && lastQuestion(active) >= 0) fork(active, lastQuestion(active), true);
  }

  function portalCouncil() {
    if (occupied()) return;
    const text = draft.trim();
    const hasUser = active?.messages.some((m) => m.role === "user");
    if (!text && !hasUser) {
      setPortalOpen(false);
      taRef.current?.focus();
      return;
    }
    setDraft("");
    setPortalOpen(false);
    const chat = commitUser(text);
    void runCouncil(chat);
  }

  function removeChat(id: string) {
    if (replyingIn.current === id) stop();
    const c = vault.chats.remove(id);
    if (!c) return;
    if (activeId === id) setActiveId(null);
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
      // clipboard blocked
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  const sorted = useMemo(() => [...chats].sort((a, b) => b.updatedAt - a.updatedAt), [chats]);
  const dayStart = new Date().setHours(0, 0, 0, 0);
  const todays = sorted.filter((c) => c.updatedAt >= dayStart);
  const older = sorted.filter((c) => c.updatedAt < dayStart);
  const fuelColor = fluidPct < 20 ? "#F2B33D" : "#8BE04E";

  return (
    <div className="app">
      {sideOpen && <div className="scrim" onClick={() => setSideOpen(false)} />}
      <aside className={`side${sideOpen ? " open" : ""}`}>
        <div className="side-top">
          <button className="brand" style={{ border: 0, background: "none", cursor: "pointer", padding: 0 }} onClick={() => newChat()}>
            <Logo />
            Wayfold
          </button>
        </div>
        <button className="px-nv" onClick={() => newChat()} style={{ color: "#ECEEE9" }}>
          <span style={{ width: 24, height: 24, borderRadius: "50%", background: "#ECEEE9", display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#0B0D0C", marginLeft: -2 }}>
            <Icon d={I.plus} size={14} />
          </span>
          New chat
        </button>
        <button className={`px-nv kept-nav${view === "kept" ? " on" : ""}`} onClick={openKept}>
          <Icon d={BOOKMARK} size={20} />
          <span style={{ flex: 1 }}>Kept</span>
          {kept.length > 0 && <span className="crew-role">{kept.length}</span>}
        </button>
        <div className="side-scroll">
          <div className="side-sec">
            <span className="px-label">Crew</span>
            {CREW.map((a) => (
              <button key={a.id} className="crewrow" onClick={() => newChat(a.id)} title={a.does}>
                <AgentAv agent={a} />
                <span style={{ flex: 1, minWidth: 0 }}>{a.name}</span>
                <span className="crew-role">{a.role}</span>
              </button>
            ))}
          </div>
          {SKILLS.length > 0 && (
            <div className="side-sec">
              <span className="px-label">Skills</span>
              <button
                className="crewrow"
                onClick={() => {
                  setSideOpen(false);
                  openSkills();
                }}
              >
                <span className="skill-av">
                  <Icon d={BOLT} size={14} />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>All {SKILLS.length} skills</span>
                <kbd className="kbd">/</kbd>
              </button>
            </div>
          )}
          {todays.length > 0 && (
            <div className="side-sec">
              <span className="px-label">Today</span>
              {todays.map((c) => (
                <ChatRow key={c.id} c={c} on={view === "chat" && c.id === activeId} onOpen={() => openChat(c.id)} onDelete={() => removeChat(c.id)} />
              ))}
            </div>
          )}
          {older.length > 0 && (
            <div className="side-sec">
              <span className="px-label">Earlier</span>
              {older.map((c) => (
                <ChatRow key={c.id} c={c} on={view === "chat" && c.id === activeId} onOpen={() => openChat(c.id)} onDelete={() => removeChat(c.id)} />
              ))}
            </div>
          )}
        </div>
        <div className="safe">
          <button onClick={() => void backUp()} disabled={!loaded || (!chats.length && !kept.length)}>
            Back up chats
          </button>
          <button onClick={() => fileRef.current?.click()} disabled={!loaded}>
            Restore
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void restoreFrom(f);
            }}
          />
        </div>
        <div className="fuel">
          <div className="fuel-head">
            <span>Portal fluid</span>
            <span style={{ color: fuelColor }}>{fluidPct}%</span>
          </div>
          <div className="px-bar">
            <i style={{ width: `${fluidPct}%`, background: fuelColor }} />
          </div>
          <div className="fuel-note">
            {fluidPct === 0 ? "Past today's mark. " : fluidPct < 20 ? "Running low. " : ""}Refills in {loaded ? hoursToMidnight() : "…"}. It&apos;s a meter, not a limit.
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <button className="px-ib menu-btn" aria-label="Open menu" onClick={() => setSideOpen(true)}>
            <Icon d={I.menu} size={20} />
          </button>
          <span className="title">{view === "kept" ? "Kept" : active ? active.title : ""}</span>
          {(active || view === "kept") && (
            <button className="px-ib" aria-label="New chat" onClick={() => newChat()}>
              <Icon d={I.plus} />
            </button>
          )}
        </div>

        {saving !== "ok" && (
          <div className={`savewarn${saving === "low" ? "" : " bad"}`} role="alert">
            <span>{SAVE_WARNING[saving]}</span>
            <button className="px-btn" onClick={() => void backUp()}>
              Back up
            </button>
          </div>
        )}

        <div
          className={`scroll${warping ? " pn-warping" : ""}`}
          ref={scrollRef}
          onPointerDown={() => {
            setPortalOpen(false);
            setSkillsOpen(false);
            setThinkOpen(false);
          }}
          onScroll={(e) => {
            if (view !== "chat") return; // Kept scrolls in the same box
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {view === "kept" ? (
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
          ) : !active ? (
            <div className="empty">
              <Blip size={58} />
              <h1 className="px-display">{loaded ? greeting() : "Hello, Adelin"}</h1>
              <p className="px-lead">
                {agent ? (
                  <>
                    {agent.name}: “{agent.hello}”
                  </>
                ) : (
                  "Ask anything and Auto hands it to the right crew member. Or pick one:"
                )}
              </p>
              <div className="crewgrid">
                {CREW.filter((a) => a.id !== "blip").map((a) => (
                  <button
                    key={a.id}
                    className="px-card"
                    onClick={() => setAgent(a.id === newAgent ? "auto" : a.id)}
                    style={a.id === newAgent ? { borderColor: a.color } : undefined}
                    aria-pressed={a.id === newAgent}
                  >
                    <AgentAv agent={a} size={36} />
                    <span>
                      <b>{a.role}</b>
                      <em style={{ color: a.color }}>{a.name}</em>
                      <span>{a.does}</span>
                    </span>
                  </button>
                ))}
              </div>
              {agent && (
                <div className="crew-try">
                  <button className="try-ex" onClick={() => setDraft(agent.example)}>
                    Try: “{agent.example}”
                  </button>
                  <button className="try-auto" onClick={() => setAgent("auto")}>
                    Back to Auto
                  </button>
                </div>
              )}
              {SKILLS.some((k) => k.pinned) && (
                <div className="skill-strip">
                  <span className="px-label">Or start with a skill</span>
                  <div className="skill-chips">
                    {SKILLS.filter((k) => k.pinned).map((k) => (
                      <button key={k.id} className={`skill-chip${k.id === newSkill ? " on" : ""}`} onClick={() => chooseSkill(k)} title={k.blurb}>
                        <Icon d={BOLT} size={13} />
                        {k.name}
                      </button>
                    ))}
                    <button className="skill-chip more" onClick={() => openSkills()}>
                      All {SKILLS.length} →
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className={`thread${warping ? "" : " pn-arrived"}`} key={active.id}>
              {active.dim > 1 && (
                <div className="dim-banner">
                  <Swirl size={18} />
                  <span>
                    Dimension {active.dim}
                    {active.forkedFrom ? ` · forked from “${active.forkedFrom}”` : ""}. Your original is untouched.
                  </span>
                </div>
              )}
              {active.messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={m.id} className="px-user" style={{ whiteSpace: "pre-wrap" }}>
                    {m.content}
                  </div>
                ) : m.council ? (
                  <div key={m.id} className="msg-a">
                    <div className="who">
                      <Icon d={I.crew} size={18} />
                      <b>Three takes</b>
                    </div>
                    <div className="council">
                      {m.council.map((p) => (
                        <div key={p.agentId} className="px-card">
                          <div className="who" style={{ marginBottom: 10 }}>
                            <AgentAv agent={AGENTS[p.agentId]} />
                            <b>{AGENTS[p.agentId].name}</b>
                            <span className="role-tag">{AGENTS[p.agentId].role}</span>
                          </div>
                          {p.error ? (
                            <div className="err">{p.error}</div>
                          ) : (
                            <div className="px-prose">
                              <Markdown text={p.content} />
                              {!p.done && <span className="caret" />}
                            </div>
                          )}
                          {p.note && <div className="note">{p.note}</div>}
                          {/* A finished answer always has a cost, even if it is 0. */}
                          {!m.streaming && p.cost === undefined && <div className="note">Unfinished.</div>}
                        </div>
                      ))}
                    </div>
                    {!m.streaming && (
                      <div className="acts">
                        <button className="px-ib" title="Fork from here into a new dimension" onClick={() => fork(active, i)} disabled={busy}>
                          <Icon d={I.fork} />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div key={m.id} className="msg-a">
                    {m.agentId && (
                      <div className="who">
                        <AgentAv agent={AGENTS[m.agentId]} />
                        <b>{AGENTS[m.agentId].name}</b>
                        <span className="role-tag">{AGENTS[m.agentId].role}</span>
                        {m.picked && <span className="picked-tag">Auto picked</span>}
                        {m.model && m.model !== AGENTS[m.agentId].model && <span>· {MODELS[m.model].label}</span>}
                        {m.skillId && SKILL_BY_ID[m.skillId] && <span className="skill-tag">· {SKILL_BY_ID[m.skillId].name}</span>}
                      </div>
                    )}
                    {m.thinking && (!m.streaming || m.content) && (
                      <button className="thought-tog" onClick={() => setOpenThoughts((o) => ({ ...o, [m.id]: !o[m.id] }))} aria-expanded={!!openThoughts[m.id]}>
                        <Icon d={BRAIN} size={15} />
                        {openThoughts[m.id] ? "Hide thinking" : "Show thinking"}
                        {m.think && m.think !== "auto" && <span>· {THINKING[m.think].label}</span>}
                      </button>
                    )}
                    {m.thinking && openThoughts[m.id] && (!m.streaming || m.content) && (
                      <div className="thought">
                        <Markdown text={m.thinking} />
                      </div>
                    )}
                    {m.streaming && !m.content && (
                      <div className="live-status">
                        <span className="pulse" />
                        <span className="live-label">
                          {m.status === "Searching the web" || m.status === "Reading sources" ? <Icon d={GLOBE} size={14} /> : null}
                          {m.status || "Thinking"}…
                        </span>
                        {m.thinking && <span className="live-thought">{lastLine(m.thinking)}</span>}
                      </div>
                    )}
                    {m.error ? (
                      <div className="err">{m.error}</div>
                    ) : (
                      (m.content || !m.streaming) && (
                        <div className="px-prose">
                          <Markdown text={m.content} />
                          {m.streaming && <span className="caret" />}
                        </div>
                      )
                    )}
                    {m.streaming && m.content && m.status && <div className="live-inline">{m.status}…</div>}
                    {m.sources && <Sources list={m.sources} />}
                    {m.note && <div className="note">{m.note}</div>}
                    {m.partial && <div className="note">Unfinished. Either the app closed before this reply was done, or it&apos;s still being written in another window.</div>}
                    {!m.streaming && !m.error && (
                      <div className="acts">
                        <button className="px-ib" title="Copy" onClick={() => copy(m.id, m.content)}>
                          <Icon d={copied === m.id ? I.check : I.copy} />
                        </button>
                        {m.sources && m.sources.length > 0 && m.content && (
                          <button className="keep-btn" onClick={() => (kept.some((k) => k.msgId === m.id) ? openKept() : keep(active, i))}>
                            <Icon d={BOOKMARK} size={16} />
                            {kept.some((k) => k.msgId === m.id) ? "Kept · View" : "Keep"}
                          </button>
                        )}
                        <button className="px-ib" title="Fork from here into a new dimension" onClick={() => fork(active, i)} disabled={busy}>
                          <Icon d={I.fork} />
                        </button>
                      </div>
                    )}
                  </div>
                ),
              )}
            </div>
          )}
        </div>

        {view === "chat" && (
        <div className="composer-wrap">
          <div className="composer-inner">
            {portalOpen && (
              <div className="portal-pop pop-in">
                <button className="px-opt" onClick={portalFork} disabled={!active || busy}>
                  <Icon d={I.fork} size={20} />
                  <span>
                    Fork into a new dimension
                    <small>{active ? "Copy this chat and take it somewhere else. The original stays put." : "Start a chat first."}</small>
                  </span>
                </button>
                <button className="px-opt" onClick={portalCouncil} disabled={busy}>
                  <Icon d={I.crew} size={20} />
                  <span>
                    Get three takes
                    <small>Research (Dr. Voss), Write (Quill) and Second opinion (Milo) answer {draft.trim() ? "your message" : "your last question"} side by side.</small>
                  </span>
                </button>
                <button className="px-opt" onClick={portalReroll} disabled={!active || busy || !active.messages.some((m) => m.role === "user")}>
                  <Icon d={I.reroll} size={20} />
                  <span>
                    Random dimension
                    <small>Reroll the last answer from a different angle, in a new branch.</small>
                  </span>
                </button>
              </div>
            )}
            {thinkOpen && (
              <div className="portal-pop think-pop pop-in" role="dialog" aria-label="Thinking">
                <div className="think-head">How hard should {agent ? agent.name : "they"} think?</div>
                <div className="think-sec">Depth</div>
                <div className="think-grid">
                  {THINK_KEYS.filter((k) => THINKING[k].kind === "depth").map((k) => (
                    <button key={k} className={`think-opt${k === think ? " on" : ""}`} onClick={() => setThink(k)}>
                      <b>{THINKING[k].label}</b>
                      <span>{k === "auto" ? `${MODELS[model].label}'s default` : THINKING[k].blurb}</span>
                    </button>
                  ))}
                </div>
                <div className="think-note">
                  {agent?.method
                    ? `${agent.name} always works the same way: ${agent.does.charAt(0).toLowerCase()}${agent.does.slice(1)}`
                    : "Each crew member brings their own way of working: Dr. Voss searches the web, Chassis plans and builds, Quill drafts, Milo weighs the options."}
                </div>
              </div>
            )}
            {skillsOpen && (
              <div className="portal-pop skill-pop pop-in" role="dialog" aria-label="Skills">
                <div className="skill-search">
                  <Icon d={BOLT} size={16} />
                  <input
                    ref={skillSearchRef}
                    autoFocus
                    value={skillQuery}
                    onChange={(e) => {
                      setSkillQuery(e.target.value);
                      setSkillCursor(0);
                    }}
                    onKeyDown={onSkillKey}
                    placeholder={`Search ${SKILLS.length} skills…`}
                    aria-label="Search skills"
                  />
                  <button className="skill-x" onClick={() => setSkillsOpen(false)} aria-label="Close skills">
                    ×
                  </button>
                </div>
                <div className="skill-list">
                  {skillMatches.length === 0 && <div className="skill-none">No skill matches “{skillQuery}”.</div>}
                  {skillMatches.map((k, i) => {
                    const prev = skillMatches[i - 1];
                    const label = skillQuery.trim() ? null : k.pinned ? (i === 0 ? "Power tools" : null) : !prev || prev.pinned || prev.group !== k.group ? k.group : null;
                    return (
                      <div key={k.id}>
                        {label && <div className="skill-group">{label}</div>}
                        <button
                          id={`sk-${i}`}
                          className={`skill-row${i === skillCursor ? " cur" : ""}${k.id === skillId ? " on" : ""}`}
                          onMouseEnter={() => setSkillCursor(i)}
                          onClick={() => chooseSkill(k)}
                        >
                          <b>{k.name}</b>
                          <span>{k.blurb}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="px-composer">
              {skill && (
                <div className="skill-on">
                  <Icon d={BOLT} size={14} />
                  <span>
                    Using <b>{skill.name}</b>
                  </span>
                  <button onClick={() => setSkill(undefined)} aria-label={`Turn off ${skill.name}`}>
                    ×
                  </button>
                </div>
              )}
              <textarea
                ref={taRef}
                rows={1}
                value={draft}
                onChange={(e) => {
                  const v = e.target.value;
                  if (SKILLS.length && v.startsWith("/") && !draft) {
                    setDraft("");
                    openSkills(v.slice(1));
                    return;
                  }
                  setDraft(v);
                }}
                onKeyDown={onKey}
                placeholder={agent ? (skill ? `What should ${agent.name} work on?` : `Ask ${agent.name}…`) : skill ? "What should it work on?" : "Ask anything…"}
                aria-label="Message"
              />
              <div className="composer-row">
                <button
                  className="px-portal"
                  onClick={() => {
                    setSkillsOpen(false);
                    setThinkOpen(false);
                    setPortalOpen((v) => !v);
                  }}
                  aria-expanded={portalOpen}
                >
                  <Swirl size={18} />
                  Portal
                </button>
                {SKILLS.length > 0 && (
                  <button className="px-skills" onClick={() => (skillsOpen ? setSkillsOpen(false) : openSkills())} aria-expanded={skillsOpen} aria-label="Skills">
                    <Icon d={BOLT} size={16} />
                    <span>Skills</span>
                  </button>
                )}
                <button
                  className={`px-think${think !== "auto" ? " set" : ""}`}
                  onClick={() => {
                    setPortalOpen(false);
                    setSkillsOpen(false);
                    setThinkOpen((v) => !v);
                  }}
                  aria-expanded={thinkOpen}
                  aria-label={`Thinking: ${THINKING[think].label}`}
                >
                  <Icon d={THINKING[think].web ? GLOBE : BRAIN} size={16} />
                  <span>{THINKING[think].label}</span>
                </button>
                <span className="grow" />
                <select className="sel" value={pick} onChange={(e) => setAgent(e.target.value as Pick)} aria-label="Who answers">
                  <option value="auto">Auto</option>
                  {CREW.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.role} · {a.name}
                    </option>
                  ))}
                </select>
                <select className="sel model" value={model} onChange={(e) => setModel(e.target.value as ModelKey)} aria-label="Model">
                  {(Object.keys(MODELS) as ModelKey[]).map((k) => (
                    <option key={k} value={k}>
                      {MODELS[k].label}
                    </option>
                  ))}
                </select>
                {busy ? (
                  <button className="px-send" onClick={stop} aria-label="Stop" style={{ background: "#ECEEE9" }}>
                    <Icon d={I.stop} />
                  </button>
                ) : (
                  <button className="px-send" onClick={send} aria-label="Send" disabled={!draft.trim() || warping} style={draft.trim() ? undefined : { opacity: 0.45 }}>
                    <Icon d={I.send} />
                  </button>
                )}
              </div>
            </div>
            <div className="fine">Wayfold can make mistakes in any dimension. Powered by Claude.</div>
          </div>
        </div>
        )}

        {warping && (
          <div className="warp">
            <div className="ring pn-bloom" />
          </div>
        )}
      </main>
      <div className={`toast-box${sideOpen || view === "kept" ? "" : " up"}`} role="status">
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
