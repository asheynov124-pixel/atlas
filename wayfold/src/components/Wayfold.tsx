"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { allApps, savedKey } from "@/lib/apps";
import { loadAside, saveAside } from "@/lib/aside";
import { filesIn, loadData, saveData, tidy } from "@/lib/files";
import { changedCount, goalCount } from "@/lib/front";
import { applyCheck, runCheck, type Kept } from "@/lib/kept";
import { readBackup, settle } from "@/lib/merge";
import { hashOfAll, matchScreens, parseAll, roomFor, type Route, type Screen } from "@/lib/route";
import type { SkillInfo } from "@/lib/skills";
import { DEFAULT_LIMIT, addSpent, allowMore, loadLimit, loadSpent, roomToday, saveLimit } from "@/lib/spend";
import type { Chat } from "@/lib/store";
import * as sync from "@/lib/sync";
import { useTrips } from "./useTrips";
import * as vault from "@/lib/vault";
import { backAgain, pickUp, putBy, type ByChat, type Next } from "@/lib/waiting";
import { loadYou, saveYou, type You } from "@/lib/you";
import { ChatList } from "./ChatList";
import { Light, useDaylight } from "./Light";
import { I, Icon, Mark } from "./Figures";
import { Guard } from "./Guard";
import { spentThisMonth } from "@/lib/goals";
import type { CheckNote, Checking } from "./KeptView";
import { useAlerts } from "./useAlerts";
import { useGoals } from "./useGoals";
import { Pane, patchChat, touch, type Shared, type Toast } from "./Pane";
import { ChatMenu, Me, MenuSheet, SpendSheet, YouSheet } from "./Sheets";
import { SyncSheet } from "./SyncSheet";

const NO_CHATS: Chat[] = [];
const NO_KEPT: Kept[] = [];
const setChats = vault.chats.set;
const setKept = vault.kept.set;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const hasWords = (x?: Pick<Screen, "draft" | "files">) => !!x?.draft?.trim() || !!x?.files?.length;
type Shut = Pick<Screen, "draft" | "files"> & { route: Route };
const showing = (s: Screen) => (s.route.view === "chat" ? s.route.id : undefined);

const SAVE_WARNING: Record<Exclude<vault.Status, "ok">, string> = {
  low: "Storage on this device is almost full. Back up your chats, then delete a few old ones.",
  full: "There’s no room left on this device, so your newest messages aren’t saved. Back them up, then delete a few old chats.",
  off: "This browser isn’t saving your chats right now. Back them up before you close this page.",
};

type Open = { is: "me" | "you" | "sync" } | { is: "spend"; paused: boolean } | { is: "menu"; id: string };

/** The frame: your chats on the left, and one or more screens beside them. */
export default function Wayfold() {
  useDaylight();
  const chats = useSyncExternalStore(vault.subscribe, vault.chats.getList, () => NO_CHATS);
  const kept = useSyncExternalStore(vault.subscribe, vault.kept.getList, () => NO_KEPT);
  const saving = useSyncExternalStore(vault.subscribe, vault.getStatus, () => "ok" as const);
  const synced = useSyncExternalStore(sync.subscribe, sync.getInfo, sync.getInfo);
  const [screens, setScreens] = useState<Screen[]>([{ key: 1, route: { view: "home" }, fresh: 0 }]);
  const [at, setAt] = useState(1); // the key of the screen you're using
  const [most, setMost] = useState(1); // how many fit side by side
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const [nexts, setNexts] = useState<ByChat>({});
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState<Open | null>(null);
  const [spent, setSpent] = useState(0);
  const [limit, setLimit] = useState<number | null>(DEFAULT_LIMIT);
  const [left, setLeft] = useState<number | null>(null);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [checking, setChecking] = useState<Checking>(null);
  const [checkNotes, setCheckNotes] = useState<Record<string, CheckNote>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [you, setYou] = useState<You>({ notes: "" });
  const [owner, setOwner] = useState(""); // the name set on the server
  const [aside, setSeen] = useState<ReadonlySet<string>>(new Set()); // news you've seen or set aside
  const fileRef = useRef<HTMLInputElement>(null);
  const checkAbort = useRef<AbortController | null>(null);
  const runs = useRef(new Map<string, AbortController>());
  const broke = useRef(new Set<string>()); // chats whose last reply was stopped or went wrong
  const waiting = useRef(nexts); // what waits to go, right even before the next render
  const away = useRef(""); // under this name it has been put by, while the window is out of sight
  const keys = useRef(1);
  const unsent = useRef(new Map<number, Pick<Screen, "draft" | "files">>()); // what each screen has in its box
  const shut = useRef<Shut[]>([]); // screens closed with something still in the box, newest last
  const deleted = useRef(new Set<string>()); // chats deleted in this window, so Back into one isn't news
  const [awake, setAwake] = useState(false); // the page address has been read
  // What's on screen, right even before the next render.
  const live = useRef({ screens, at });
  live.current = { screens, at };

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
    const installed = window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches;
    const fit = () => {
      if (window.innerWidth !== width) [width, tallest] = [window.innerWidth, 0]; // turned sideways
      // Pinching to zoom shrinks what is visible too. That mustn't squeeze the app.
      const zoomed = vv.scale > 1.02;
      const height = zoomed ? vv.height * vv.scale : vv.height;
      tallest = Math.max(tallest, height);
      // The keyboard is up: hide the tabs to make room. Going by focus instead would bring them back
      // under your finger as you tap Send, and the tap would miss.
      const typing = touch() && tallest - height > 150;
      document.documentElement.classList.toggle("typing", typing);
      // Opened from the home screen, some iPhones start the app one status bar short and leave a bare strip under it, where
      // nothing can be drawn (WebKit bug 301994). The page's own height usually cures it: see globals.css. Until it does,
      // the bar for swiping home sits in that strip, so the tabs don't have to leave room for it too.
      const top = parseFloat(getComputedStyle(document.querySelector(".app")!).paddingTop) || 0;
      const missing = window.screen.height - window.innerHeight - (top > 20 ? 0 : 62);
      document.documentElement.classList.toggle("short", installed && !typing && touch() && window.innerHeight > window.innerWidth && missing > 30);
      document.documentElement.style.setProperty("--vvh", `${height}px`);
      document.documentElement.style.setProperty("--vvtop", `${zoomed ? 0 : vv.offsetTop}px`);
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
    setSeen(loadAside());
    void vault.start().then(() => {
      setLoaded(true);
      for (const [id, next] of Object.entries(pickUp(localStorage))) if (vault.chats.get(id)) setNext(id, next);
      void sync.start(setYou);
      // Only when every chat could be read: otherwise their files would look unused.
      if (vault.getStatus() === "ok") void tidy(new Set(vault.chats.getList().flatMap((c) => [savedKey(c.rootId), ...filesIn(c.messages).map((f) => f.id)])));
    });
  }, []);

  useEffect(() => {
    const fit = () => setMost(roomFor(window.innerWidth));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  /** Change what's on screen, and the page address with it so Back and reload work. */
  const show = useCallback((next: Screen[], focus: number, push: boolean | "replace" = true, keepSheet = false) => {
    live.current = { screens: next, at: focus };
    setScreens(next);
    setAt(focus);
    if (!keepSheet) setSheet(null);
    const hash = hashOfAll(next.map((s) => s.route));
    if (!push || !window.history || window.location.hash === hash) return;
    if (push === "replace") window.history.replaceState(null, "", hash);
    else window.history.pushState(null, "", hash);
  }, []);

  useEffect(() => {
    const read = () => {
      const now = live.current;
      const next = matchScreens(now.screens, parseAll(window.location.hash ?? ""), () => ++keys.current).map((s) => {
        // Forward brings a closed screen back, with what was in it.
        const i = now.screens.some((x) => x.key === s.key) ? -1 : shut.current.findLastIndex((x) => hashOfAll([x.route]) === hashOfAll([s.route]));
        if (i < 0) return s;
        const [{ draft, files }] = shut.current.splice(i, 1);
        setToast(null);
        return { ...s, draft, files };
      });
      show(next, next.some((s) => s.key === now.at) ? now.at : next[0].key, false);
      // Back can close a screen. What was being written there isn't lost with it.
      now.screens.forEach((s, i) => !next.some((x) => x.key === s.key) && closedRef.current(s, i));
    };
    read();
    setAwake(true);
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [show]);

  // Until the address is read, the page can't know whether it's opening on the front page (see page.tsx).
  useLayoutEffect(() => {
    if (awake) document.documentElement.classList.remove("elsewhere");
  }, [awake]);

  const go = useCallback((key: number, route: Route) => show(live.current.screens.map((s) => (s.key === key ? { ...s, route, from: s.route.view === "chat" ? s.from : s.route.view === "app" ? "apps" : s.route.view === "goal" ? "kept" : s.route.view } : s)), live.current.at), [show]);
  const leave = useCallback((key: number) => {
    const from = live.current.screens.find((s) => s.key === key);
    setSheet((s) => (s?.is === "menu" && from && s.id === showing(from) ? null : s)); // its menu would open again if the chat came back
    show(live.current.screens.map((s) => (s.key === key ? { ...s, route: { view: "home" } } : s)), live.current.at, "replace", true);
  }, [show]);
  const hold = useCallback((key: number, x: Pick<Screen, "draft" | "files">) => void unsent.current.set(key, x), []);

  /** Open a chat on the screen you're using, or go to the screen it's already on. */
  const openChat = useCallback(
    (id: string, key = live.current.at) => {
      const there = live.current.screens.find((s) => showing(s) === id);
      if (there) show(live.current.screens, there.key);
      else go(key, { view: "chat", id });
    },
    [go, show],
  );
  const onOpen = useCallback((id: string) => openChat(id), [openChat]);
  const openMenu = useCallback((id: string) => setSheet({ is: "menu", id }), []);

  /** Add a screen to the right of the one you're using. */
  function split(route: Route, from: Partial<Screen> = { fresh: 1 }) {
    const { screens: now, at: focus } = live.current;
    const added: Screen = { fresh: 0, ...from, key: ++keys.current, route };
    const place = now.findIndex((s) => s.key === focus) + 1;
    show([...now.slice(0, place), added, ...now.slice(place)], added.key);
  }

  /** A screen went away with words in its box. Keep them, and say so. */
  function closed(s: Screen, place: number, left = unsent.current.get(s.key)) {
    unsent.current.delete(s.key);
    if (!hasWords(left)) return;
    const kept: Shut = { ...left, route: s.route };
    shut.current = [...shut.current, kept].slice(-5);
    setToast({ text: "Closed a screen with an unsent message.", undo: () => reopen(kept, place) });
  }
  const closedRef = useRef(closed);
  closedRef.current = closed;

  /** Put a closed screen back where it was, or in place of one with nothing in it. */
  function reopen(kept: Shut, place: number) {
    const now = live.current.screens;
    const added: Screen = { ...kept, key: ++keys.current, fresh: 0 };
    const spare = (s: Screen) => !hasWords(unsent.current.get(s.key));
    const swap = now.length < roomFor(window.innerWidth) ? undefined : (now.find((s) => s.route.view === "home" && spare(s)) ?? now.find(spare));
    if (!swap && now.length >= roomFor(window.innerWidth)) return setToast({ text: "There’s no room for that screen. Close another one first.", undo: () => reopen(kept, place) });
    shut.current = shut.current.filter((x) => x !== kept);
    show(swap ? now.map((s) => (s === swap ? added : s)) : now.toSpliced(place, 0, added), added.key);
    toBox();
  }

  /** The cursor goes to the screen in use. Not on a phone, where that brings the keyboard up. */
  function toBox() {
    if (!touch()) setTimeout(() => document.querySelector<HTMLElement>(".main.on :is(textarea, [data-details])")?.focus({ preventScroll: true }), 40);
  }

  /** Open a chat next to this one: on a new screen if there's room, otherwise on the neighbor. */
  function beside(id: string) {
    const { screens: now, at: focus } = live.current;
    if (now.length < most) return split({ view: "chat", id }, {});
    const place = now.findIndex((s) => s.key === focus);
    const next = now[place + 1] ?? now[place - 1];
    show(now.map((s) => (s === next ? { ...s, route: { view: "chat", id } } : s)), next.key);
  }

  function closeScreen(key: number, left: Pick<Screen, "draft" | "files">) {
    const now = live.current.screens;
    const place = now.findIndex((s) => s.key === key);
    if (now.length < 2 || place < 0) return;
    const rest = now.filter((s) => s.key !== key);
    show(rest, live.current.at === key ? rest[Math.max(0, place - 1)].key : live.current.at);
    closed(now[place], place, left);
    toBox();
  }

  const begin = useCallback((chatId: string) => {
    const ctrl = new AbortController();
    runs.current.set(chatId, ctrl);
    setRunning(new Set(runs.current.keys()));
    return ctrl;
  }, []);
  const end = useCallback((chatId: string, ctrl: AbortController, wrong: boolean) => {
    if (runs.current.get(chatId) !== ctrl) return;
    runs.current.delete(chatId);
    if (wrong) broke.current.add(chatId);
    else broke.current.delete(chatId);
    setRunning(new Set(runs.current.keys()));
  }, []);
  /** Another window opened while this one was out of sight, and took what waited here. */
  const lost = () => {
    if (!away.current || backAgain(localStorage, away.current)) return false;
    waiting.current = {};
    return true;
  };
  const setNext = useCallback((chatId: string, next?: Next) => {
    if (lost()) away.current = "";
    const { [chatId]: was, ...rest } = waiting.current;
    waiting.current = next ? { ...rest, [chatId]: next } : rest;
    if (away.current && !putBy(localStorage, away.current, waiting.current)) away.current = "";
    setNexts(waiting.current);
    return was;
  }, []);
  // A phone closes what is out of sight without a word, and a reload forgets.
  useEffect(() => {
    const go = () => {
      const name = away.current || crypto.randomUUID();
      if (putBy(localStorage, name, waiting.current)) away.current = name;
    };
    const look = () => {
      if (document.hidden) return go();
      if (lost()) setNexts({});
      away.current = "";
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pagehide", go);
    window.addEventListener("pageshow", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pagehide", go);
      window.removeEventListener("pageshow", look);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    let t: ReturnType<typeof setTimeout>;
    // Not while the cursor is on its button.
    const go = (ms: number) => (t = setTimeout(() => (document.activeElement?.closest(".toast") ? go(1500) : setToast(null)), ms));
    go(toast.undo || toast.open ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (synced.ended) setToast({ text: "Syncing was turned off from another device. Your chats are still here." });
  }, [synced.ended]);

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

  function charge(usd: number) {
    if (usd <= 0) return;
    setSpent(addSpent(usd));
    setTimeout(readLeft, 2000); // the balance takes a moment to catch up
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
        const text = r.verdict === "none" ? "I didn’t find anything new." : "Only minor news. It’s under Details.";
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
    show(live.current.screens.map((s) => (s.key === live.current.at ? { ...s, route: { view: "home" }, fresh: s.fresh + 1 } : s)), live.current.at);
  }

  function removeChat(id: string) {
    runs.current.get(id)?.abort();
    const c = vault.chats.remove(id);
    setSheet(null);
    if (!c) return;
    trips.end(c);
    deleted.current.add(id);
    if (live.current.screens.some((s) => showing(s) === id)) show(live.current.screens.map((s) => (showing(s) === id ? { ...s, route: { view: "chats" } } : s)), live.current.at, "replace");
    const undo = () => {
      deleted.current.delete(id);
      vault.chats.restore([settle(c)]);
    };
    setToast({ text: `Deleted “${c.title}”.`, undo });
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
    if (!b) return setToast({ text: "That file isn’t a Wayfold backup." });
    let full = false;
    for (const [id, data] of Object.entries(b.files ?? {})) if (data && (await loadData(id)) === null && !(await saveData(id, data, id.startsWith(savedKey("")) ? b.savedAt : undefined))) full = true; // an app's data keeps the backup's date, so newer data on another device wins
    if (b.you && you.name === undefined && !you.notes) changeYou(b.you);
    const n = vault.restoreBackup(b);
    if (full) return setToast({ text: "Your chats are back, but there wasn’t room for every photo and file in them." });
    const parts = [n.chats && count(n.chats, "chat"), n.kept && count(n.kept, "kept question")].filter(Boolean);
    setToast({ text: parts.length ? `Brought back ${parts.join(" and ")}.` : "Everything in that backup is already here." });
  }

  const setAside = useCallback((...keys: string[]) => {
    setSeen((was) => {
      if (keys.every((k) => was.has(k))) return was;
      const next = new Set([...was, ...keys]);
      saveAside(next);
      return next;
    });
  }, []);

  const bringBack = useCallback((key: string) => {
    setSeen((was) => {
      const next = new Set(was);
      next.delete(key);
      saveAside(next);
      return next;
    });
  }, []);

  /** A bigger job finished while you were elsewhere. Not worth saying when the front page is already telling you. */
  function onBack(job: string, chatId: string) {
    // The front page needs a moment to show it, and a short screen may not have room to.
    setTimeout(() => {
      const told = [...document.querySelectorAll(`.home [data-chat="${CSS.escape(chatId)}"]`)].some((el) => ((r) => r.height > 0 && r.top < window.innerHeight - 90)(el.getBoundingClientRect()));
      if (told || live.current.screens.some((s) => showing(s) === chatId)) return;
      setToast({ text: `“${job}” is finished.`, open: () => openChat(chatId) });
    }, 150);
  }

  function changeYou(notes: You) {
    const next = { ...notes, at: Date.now() };
    setYou(next);
    sync.changedYou();
    if (!saveYou(next)) setToast({ text: "This browser didn’t save your notes. They’ll last until you close Wayfold." });
  }

  const name = you.name ?? owner;
  const trips = useTrips({ chats, ready: loaded, you: { name, notes: you.notes }, charge, onBack });
  const using = screens.find((s) => s.key === at) ?? screens[0];
  const activeId = showing(using);
  const openIds = screens.map(showing).filter(Boolean).join(" ");
  const goals = useGoals(charge);
  const alerts = useAlerts();
  const changed = changedCount(kept, aside) + goalCount(goals.list, aside);
  const under = goals.list.filter((g) => g.state === "on").length;
  const apps = useMemo(() => allApps(chats), [chats]);
  const page = using.route.view === "chat" && loaded && !chats.some((c) => c.id === activeId) ? "home" : using.route.view; // it was deleted
  const menuChat = sheet?.is === "menu" ? chats.find((c) => c.id === sheet.id) : undefined;
  const meProps = { name, alert: synced.trouble ? "Syncing needs a look" : left !== null && left < 1 ? "Your credit is low" : undefined, onClick: () => setSheet({ is: "me" }) };
  const me = <Me {...meProps} />;
  const sh: Shared = {
    chats,
    apps,
    kept,
    loaded,
    skills,
    you,
    name,
    spent,
    left,
    checking,
    checkNotes,
    running,
    isRunning: (id) => runs.current.has(id),
    begin,
    end,
    stop: (id) => runs.current.get(id)?.abort(),
    broke: (id) => broke.current.has(id),
    nexts,
    setNext,
    go,
    leave,
    mine: (id) => deleted.current.has(id),
    hold,
    openChat,
    openMenu,
    openSpend: (paused) => setSheet({ is: "spend", paused }),
    me,
    charge,
    setToast,
    changeYou,
    hand,
    trips,
    goals,
    alerts,
    checkKept,
    stopCheck: () => checkAbort.current?.abort(),
    removeKept,
    aside,
    setAside,
    bringBack,
  };

  return (
    <div className={`app at-${page === "goal" ? "kept" : page}${screens.length > 1 ? " split" : ""}`}>
      <aside className="rail" aria-label="Chats">
        <div className="bar">
          <span className="phone-only rail-gap" />
          <button className="brand wide-only" onClick={newChat} aria-label="Wayfold home">
            <Mark />
            Wayfold
          </button>
          <button className="btn new" onClick={newChat}>
            <Icon d={I.write} size={19} />
            New chat
          </button>
          <span className="phone-only">{me}</span>
        </div>
        <div className="sky rail-sky phone-only">
          <Light />
          <h1 className="sky-name">Chats</h1>
        </div>
        <nav className="links wide-only" aria-label="Places">
          <button onClick={() => sh.go(at, { view: "kept" })} aria-current={page === "kept" || page === "goal" ? "page" : undefined}>
            <Icon d={I.onit} size={18} />
            <span>On it</span>
            {(changed > 0 || under > 0) && <span className={changed ? "count" : "plain"}>{changed ? `${changed} new` : under}</span>}
          </button>
          <button onClick={() => sh.go(at, { view: "apps" })} aria-current={page === "apps" || page === "app" ? "page" : undefined}>
            <Icon d={I.apps} size={18} />
            <span>Your apps</span>
            {apps.length > 0 && <span className="plain">{apps.length}</span>}
          </button>
        </nav>
        <ChatList chats={chats} running={running} activeId={activeId} also={openIds} ready={loaded} onOpen={onOpen} onMenu={openMenu} />
        <div className="rail-foot wide-only">
          <Me {...meProps} row />
        </div>
      </aside>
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

      <main className="body">
        {saving !== "ok" && (
          <div className="savewarn" role="alert">
            <span>{SAVE_WARNING[saving]}</span>
            <button className="btn" onClick={() => void backUp()}>
              Back up chats
            </button>
          </div>
        )}

        <div className={`screens has-${screens.length}`}>
          {screens.map((s, i) => (
            <Guard key={s.key} where={hashOfAll([s.route])} onHome={() => go(s.key, { view: "home" })} onBackUp={() => void backUp()} onClose={screens.length > 1 ? () => closeScreen(s.key, unsent.current.get(s.key) ?? {}) : undefined}>
            <Pane
              screen={{ ...s, ...unsent.current.get(s.key) }}
              sh={sh}
              place={i + 1}
              focused={s.key === using.key}
              many={screens.length > 1}
              onFocus={() => {
                live.current.at = s.key;
                setAt(s.key);
              }}
              onSplit={screens.length < most ? () => split({ view: "home" }) : undefined}
              onClose={(left) => closeScreen(s.key, left)}
            />
            </Guard>
          ))}
        </div>
      </main>

      <nav className="tabs" aria-label="Pages">
        <button onClick={newChat} aria-current={page === "home" ? "page" : undefined}>
          <Icon d={I.home} size={24} />
          Home
        </button>
        <button onClick={() => sh.go(at, { view: "chats" })} aria-current={page === "chats" ? "page" : undefined}>
          <Icon d={I.chats} size={24} />
          Chats
        </button>
        <button onClick={() => sh.go(at, { view: "kept" })} aria-current={page === "kept" || page === "goal" ? "page" : undefined}>
          <Icon d={I.onit} size={24} />
          On it
          {changed > 0 && <em aria-label={`${changed} new`}>{changed}</em>}
        </button>
        <button onClick={() => sh.go(at, { view: "apps" })} aria-current={page === "apps" || page === "app" ? "page" : undefined}>
          <Icon d={I.apps} size={24} />
          Apps
        </button>
      </nav>

      {sheet?.is === "me" && (
        <MenuSheet
          name={name}
          spent={spent}
          left={left}
          synced={synced.trouble ? sync.SAY[synced.trouble] : synced.on ? "On. Your chats are on every device" : "Off. Your chats are only here"}
          trouble={!!synced.trouble}
          onSpend={() => setSheet({ is: "spend", paused: false })}
          onYou={() => setSheet({ is: "you" })}
          onSync={() => setSheet({ is: "sync" })}
          onBackUp={() => (setSheet(null), void backUp())}
          onRestore={() => (setSheet(null), fileRef.current?.click())}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.is === "spend" && (
        <SpendSheet
          spent={spent}
          left={left}
          goals={goals.list.length ? spentThisMonth(goals.list) : undefined}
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
      {sheet?.is === "sync" && <SyncSheet info={synced} count={chats.length} onToast={(text) => setToast({ text })} onClose={() => setSheet(null)} />}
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
          onBeside={most > 1 && !screens.some((s) => showing(s) === menuChat.id) ? () => beside(menuChat.id) : undefined}
          onDelete={() => removeChat(menuChat.id)}
          onClose={() => setSheet(null)}
        />
      )}

      <div className="toast-box" role="status">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            {(toast.undo ?? toast.open) && (
              <button
                onClick={() => {
                  setToast(null);
                  (toast.undo ?? toast.open)?.();
                  if (toast.undo) toBox();
                }}
              >
                {toast.undo ? "Undo" : "Open"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
