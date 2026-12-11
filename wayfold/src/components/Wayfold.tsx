"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AGENTS, COUNCIL, CREW, MODELS, type AgentId, type ModelKey } from "@/lib/crew";
import {
  TANK_USD,
  addSpent,
  hoursToMidnight,
  loadChats,
  loadSpent,
  saveChats,
  toApiMessages,
  uid,
  type Chat,
  type Msg,
} from "@/lib/store";
import { AgentAv, Blip, I, Icon, Logo, Swirl } from "./Glyphs";

type SkillInfo = { id: string; name: string; blurb: string; group: string; pinned: boolean };
const GROUP_ORDER = ["Think & plan", "Write & voice", "Build apps", "Create & media", "Litigation"];
const BOLT = "M13 2 4 14h7l-1 8 9-12h-7z";

const NAMES = Object.fromEntries(CREW.map((a) => [a.id, a.name]));

type StreamResult = { text: string; cost: number; note?: string; error?: string };

async function streamReply(
  args: { agentId: AgentId; model: ModelKey; messages: { role: "user" | "assistant"; content: string }[]; mode?: string; skillId?: string },
  onText: (full: string) => void,
  signal: AbortSignal,
): Promise<StreamResult> {
  let text = "";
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
  let out: StreamResult = { text, cost: 0 };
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
        const ev = JSON.parse(line) as { t?: string; done?: boolean; cost?: number; note?: string; error?: string };
        if (ev.t) {
          text += ev.t;
          onText(text);
        } else if (ev.done) {
          out = { text, cost: ev.cost ?? 0, note: ev.note };
        } else if (ev.error) {
          out = { text, cost: 0, error: text ? undefined : ev.error, note: text ? ev.error : undefined };
        }
      }
    }
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return { text, cost: 0, note: "Stopped." };
    return { text, cost: 0, error: text ? undefined : "The connection dropped.", note: text ? "The connection dropped." : undefined };
  }
  return { ...out, text };
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late, Adelin?";
  if (h < 12) return "Good morning, Adelin";
  if (h < 18) return "Good afternoon, Adelin";
  return "Good evening, Adelin";
}

function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}
    >
      {text}
    </ReactMarkdown>
  );
}

export default function Wayfold() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [newAgent, setNewAgent] = useState<AgentId>("blip");
  const [newModel, setNewModel] = useState<ModelKey>(AGENTS.blip.model);
  const [busy, setBusy] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [warping, setWarping] = useState(false);
  const [spent, setSpent] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [newSkill, setNewSkill] = useState<string | undefined>(undefined);
  const [SKILLS, setSkills] = useState<SkillInfo[]>([]);
  const SKILL_BY_ID = useMemo(() => Object.fromEntries(SKILLS.map((k) => [k.id, k])) as Record<string, SkillInfo>, [SKILLS]);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [skillQuery, setSkillQuery] = useState("");
  const [skillCursor, setSkillCursor] = useState(0);
  const skillSearchRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    fetch("/api/skills")
      .then((r) => (r.ok ? r.json() : { skills: [] }))
      .then((d: { skills?: SkillInfo[] }) => setSkills(d.skills ?? []))
      .catch(() => setSkills([]));
  }, []);

  useEffect(() => {
    setChats(loadChats());
    setSpent(loadSpent());
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) saveChats(chats);
  }, [chats, loaded]);

  const active = useMemo(() => chats.find((c) => c.id === activeId) ?? null, [chats, activeId]);
  const agentId: AgentId = active ? active.agentId : newAgent;
  const model: ModelKey = active ? active.model : newModel;
  const agent = AGENTS[agentId];
  const skillId = active ? active.skillId : newSkill;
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

  const fluidPct = Math.max(0, Math.round((1 - spent / TANK_USD) * 100));

  // Auto-scroll while the reply streams, unless the reader scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chats, activeId]);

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

  function charge(usd: number) {
    if (usd > 0) setSpent(addSpent(usd));
  }

  function setAgent(id: AgentId) {
    if (active) patchChat(active.id, (c) => ({ ...c, agentId: id, model: AGENTS[id].model }));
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

  function openSkills(query = "") {
    setPortalOpen(false);
    setSkillQuery(query);
    setSkillCursor(0);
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

  function newChat(withAgent?: AgentId) {
    setActiveId(null);
    if (withAgent) {
      setNewAgent(withAgent);
      setNewModel(AGENTS[withAgent].model);
    }
    setNewSkill(undefined);
    setSideOpen(false);
    setPortalOpen(false);
    setSkillsOpen(false);
    setTimeout(() => taRef.current?.focus(), 50);
  }

  /** Append the user's message (if any) and return the chat it went into. */
  function commitUser(text: string): Chat {
    const now = Date.now();
    const userMsg: Msg | null = text ? { id: uid(), role: "user", content: text } : null;
    if (active) {
      const next = { ...active, updatedAt: now, messages: userMsg ? [...active.messages, userMsg] : active.messages };
      setChats((list) => list.map((c) => (c.id === active.id ? next : c)));
      return next;
    }
    const id = uid();
    const chat: Chat = {
      id,
      rootId: id,
      title: text.slice(0, 60) || "New chat",
      agentId: newAgent,
      model: newModel,
      skillId: newSkill,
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
    const placeholder: Msg = { id: msgId, role: "assistant", content: "", agentId: chat.agentId, model: chat.model, streaming: true, skillId: chat.skillId };
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, placeholder] }));
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    stick.current = true;
    const r = await streamReply(
      { agentId: chat.agentId, model: chat.model, messages: toApiMessages(chat.messages, NAMES), mode, skillId: chat.skillId },
      (full) => patchMsg(chat.id, msgId, (m) => ({ ...m, content: full })),
      ctrl.signal,
    );
    patchMsg(chat.id, msgId, (m) => ({ ...m, content: r.text, streaming: false, cost: r.cost, note: r.note, error: r.error }));
    charge(r.cost);
    setBusy(false);
    abortRef.current = null;
  }

  async function runCouncil(chat: Chat) {
    const msgId = uid();
    const council = COUNCIL.map((id) => ({ agentId: id, content: "", done: false }));
    patchChat(chat.id, (c) => ({ ...c, messages: [...c.messages, { id: msgId, role: "assistant", content: "", streaming: true, council }] }));
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    stick.current = true;
    const history = toApiMessages(chat.messages, NAMES);
    await Promise.all(
      COUNCIL.map(async (id) => {
        const setPart = (fn: (p: (typeof council)[number]) => (typeof council)[number]) =>
          patchMsg(chat.id, msgId, (m) => ({ ...m, council: m.council?.map((p) => (p.agentId === id ? fn(p) : p)) }));
        const r = await streamReply(
          { agentId: id, model: AGENTS[id].model, messages: history, mode: "council", skillId: chat.skillId },
          (full) => setPart((p) => ({ ...p, content: full })),
          ctrl.signal,
        );
        setPart((p) => ({ ...p, content: r.text, done: true, error: r.error, cost: r.cost }));
        charge(r.cost);
      }),
    );
    patchMsg(chat.id, msgId, (m) => ({ ...m, streaming: false }));
    setBusy(false);
    abortRef.current = null;
  }

  function send() {
    const text = draft.trim();
    if (!text || busy) return;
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
    setTimeout(() => {
      then();
      setWarping(false);
    }, 900);
  }

  /** Copy this conversation, up to and including message index `upto`, into a new dimension. */
  function fork(from: Chat, upto: number, thenReroll = false) {
    const family = chats.filter((c) => c.rootId === from.rootId);
    const dim = Math.max(...family.map((c) => c.dim)) + 1;
    const now = Date.now();
    const chat: Chat = {
      ...from,
      id: uid(),
      dim,
      forkedFrom: from.dim === 1 ? from.title : `${from.title} (dimension ${from.dim})`,
      createdAt: now,
      updatedAt: now,
      messages: from.messages.slice(0, upto + 1).map((m) => ({ ...m, streaming: false })),
    };
    warp(() => {
      setChats((list) => [chat, ...list]);
      setActiveId(chat.id);
      if (thenReroll) void runReply(chat, "reroll");
    });
  }

  function portalFork() {
    if (!active || busy) return;
    fork(active, active.messages.length - 1);
  }

  function portalReroll() {
    if (!active || busy) return;
    let lastUser = -1;
    active.messages.forEach((m, i) => {
      if (m.role === "user") lastUser = i;
    });
    if (lastUser < 0) return;
    fork(active, lastUser, true);
  }

  function portalCouncil() {
    if (busy) return;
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
    if (!confirm("Delete this chat?")) return;
    setChats((list) => list.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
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

  function ChatRow({ c }: { c: Chat }) {
    return (
      <div
        className={`chatrow${c.id === activeId ? " on" : ""}`}
        role="button"
        tabIndex={0}
        onClick={() => {
          setActiveId(c.id);
          setSideOpen(false);
        }}
        onKeyDown={(e) => e.key === "Enter" && setActiveId(c.id)}
      >
        <span className="t">{c.title}</span>
        {c.dim > 1 && <span className="dimtag">D{c.dim}</span>}
        <button
          className="del"
          aria-label="Delete chat"
          onClick={(e) => {
            e.stopPropagation();
            removeChat(c.id);
          }}
        >
          ×
        </button>
      </div>
    );
  }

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
        <div className="side-scroll">
          <div className="side-sec">
            <span className="px-label">Crew</span>
            {CREW.map((a) => (
              <button key={a.id} className="crewrow" onClick={() => newChat(a.id)} title={a.job}>
                <AgentAv agent={a} />
                <span style={{ flex: 1, minWidth: 0 }}>{a.name}</span>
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
                <ChatRow key={c.id} c={c} />
              ))}
            </div>
          )}
          {older.length > 0 && (
            <div className="side-sec">
              <span className="px-label">Earlier</span>
              {older.map((c) => (
                <ChatRow key={c.id} c={c} />
              ))}
            </div>
          )}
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
            {fluidPct === 0 ? "Tank empty. " : fluidPct < 20 ? "Running low. " : ""}Refills in {hoursToMidnight()}
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <button className="px-ib menu-btn" aria-label="Open menu" onClick={() => setSideOpen(true)}>
            <Icon d={I.menu} size={20} />
          </button>
          <span className="title">{active ? active.title : ""}</span>
          {active && (
            <button className="px-ib" aria-label="New chat" onClick={() => newChat()}>
              <Icon d={I.plus} />
            </button>
          )}
        </div>

        <div
          className={`scroll${warping ? " pn-warping" : ""}`}
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {!active ? (
            <div className="empty">
              <Blip size={58} />
              <h1 className="px-display">{greeting()}</h1>
              <p className="px-lead">
                {agent.name}: “{agent.hello}”
              </p>
              <div className="crewgrid">
                {CREW.filter((a) => a.id !== "blip").map((a) => (
                  <button key={a.id} className="px-card" onClick={() => setAgent(a.id)} style={a.id === newAgent ? { borderColor: a.color } : undefined}>
                    <AgentAv agent={a} size={36} />
                    <span>
                      <b>{a.name}</b>
                      <span>{a.job}</span>
                    </span>
                  </button>
                ))}
              </div>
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
                      <b>The crew weighs in</b>
                    </div>
                    <div className="council">
                      {m.council.map((p) => (
                        <div key={p.agentId} className="px-card">
                          <div className="who" style={{ marginBottom: 10 }}>
                            <AgentAv agent={AGENTS[p.agentId]} />
                            <b>{AGENTS[p.agentId].name}</b>
                          </div>
                          {p.error ? (
                            <div className="err">{p.error}</div>
                          ) : (
                            <div className="px-prose">
                              <Markdown text={p.content} />
                              {!p.done && <span className="caret" />}
                            </div>
                          )}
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
                        {m.model && m.model !== AGENTS[m.agentId].model && <span>· {MODELS[m.model].label}</span>}
                        {m.skillId && SKILL_BY_ID[m.skillId] && <span className="skill-tag">· {SKILL_BY_ID[m.skillId].name}</span>}
                      </div>
                    )}
                    {m.error ? (
                      <div className="err">{m.error}</div>
                    ) : (
                      <div className="px-prose">
                        <Markdown text={m.content} />
                        {m.streaming && <span className="caret" />}
                      </div>
                    )}
                    {m.note && <div className="note">{m.note}</div>}
                    {!m.streaming && !m.error && (
                      <div className="acts">
                        <button className="px-ib" title="Copy" onClick={() => copy(m.id, m.content)}>
                          <Icon d={copied === m.id ? I.check : I.copy} />
                        </button>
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
                    Ask the crew
                    <small>Dr. Voss, Quill and Milo answer {draft.trim() ? "your message" : "your last question"} side by side.</small>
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
                placeholder={skill ? `What should ${agent.name} work on?` : `Message ${agent.name}…`}
                aria-label="Message"
              />
              <div className="composer-row">
                <button
                  className="px-portal"
                  onClick={() => {
                    setSkillsOpen(false);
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
                <span className="grow" />
                <select className="sel" value={agentId} onChange={(e) => setAgent(e.target.value as AgentId)} aria-label="Crew member">
                  {CREW.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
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
                  <button className="px-send" onClick={send} aria-label="Send" disabled={!draft.trim()} style={draft.trim() ? undefined : { opacity: 0.45 }}>
                    <Icon d={I.send} />
                  </button>
                )}
              </div>
            </div>
            <div className="fine">Wayfold can make mistakes in any dimension. Powered by Claude.</div>
          </div>
        </div>

        {warping && (
          <div className="warp">
            <div className="ring pn-bloom" />
          </div>
        )}
      </main>
    </div>
  );
}
