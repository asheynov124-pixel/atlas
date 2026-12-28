// Tests an app in a frame of its own, where the user can watch, and puts what happened in words: Claude's and plain ones.

import { useSyncExternalStore } from "react";
import { framePage, onePage, plainly, readSaved } from "./apps";
import type { Ran } from "./build-page";
import type { Action } from "./build-tools";
import { loadData } from "./files";
import { nowOf } from "./now";
import type { AppFile, Now, Tried } from "./work";

type Step = Ran["steps"][number];
type Early = "silent" | "slow" | "reloaded" | "stopped";
/** How a test in the frame ended: with a report, or early, during step `at` (-1 while the app was starting). */
export type Outcome = { ran: Ran } | { early: Early; at: number; steps: Step[] };
/** What a test came to. `text` is the answer for Claude; the rest is for the person watching. */
export type RunEnd = { text: string; error?: boolean; ok: boolean; tried: Tried[]; problem?: string; detail?: string };
/** Hears which step is under way, counting from 1, and what it does. */
export type OnStep = (n: number, say: string) => void;

/* ---------- where it shows ---------- */

const [WIDTH, HEIGHT] = [390, 700]; // a phone
const rooms = new Map<string, HTMLElement>(); // by chat: two can be testing at once

/** Lets a chat's tests be seen over this part of its workspace. With no room they run too faint to see. */
export function setRoom(el: HTMLElement | null, chatId: string) {
  if (el) rooms.set(chatId, el);
  else rooms.delete(chatId);
}

/** The one place in the page where tests run. Nobody can tap it, reach it with the keyboard or have it read out. */
function lab(): HTMLElement {
  const had = document.getElementById("wf-lab");
  if (had) return had;
  const el = document.createElement("div");
  el.id = "wf-lab";
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("inert", "");
  document.body.append(el);
  return el;
}

/**
 * Lays the frame over its room, shrunk or grown to fit. It only ever looks moved: a frame that is really moved in the page
 * starts over. With no room it is still in front and inside the window, only too faint to change a single pixel: Chrome
 * all but stops the animations of a frame that is fully see-through, covered or out of the window.
 */
function place(frame: HTMLElement, chatId: string) {
  const r = rooms.get(chatId)?.getBoundingClientRect();
  const seen = !!r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  const box = seen ? r : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  const scale = Math.min(box.width / WIDTH, box.height / HEIGHT);
  const [x, y] = [Math.round(box.left + (box.width - WIDTH * scale) / 2), Math.round(box.top + (box.height - HEIGHT * scale) / 2)]; // on part of a pixel it is soft
  Object.assign(frame.style, { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: seen ? "1" : "0.001" });
}

/* ---------- after a test ---------- */

type Kept = { ok?: boolean; drop: () => void };
const kept = new Map<string, Kept>(); // by chat: the last test, still there to be looked at
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());

/** Whether a test that has ended can stay in view: until new code is being written, or its answer is done. A message that was waiting can start the next one at once. */
export const stays = (answer?: string, doing?: { msgId: string; now: Now }) => !!doing && doing.msgId === answer && doing.now.k !== "writing";

/** Leaves the app as the test left it. Nothing listens to it any more. */
function keep(frame: HTMLElement, chatId: string) {
  const answer = nowOf(chatId)?.msgId;
  let drawing = 0;
  const drop = () => {
    cancelAnimationFrame(drawing);
    document.removeEventListener("visibilitychange", drop);
    frame.remove();
    kept.delete(chatId);
    tell();
  };
  const follow = () => {
    if (!stays(answer, nowOf(chatId))) return drop();
    place(frame, chatId);
    drawing = requestAnimationFrame(follow);
  };
  document.addEventListener("visibilitychange", drop);
  kept.set(chatId, { drop });
  follow();
}

/** How the test that is still in view went. Empty when there isn't one. */
export const useKept = (chatId: string) =>
  useSyncExternalStore(
    (f) => {
      heard.add(f);
      return () => void heard.delete(f);
    },
    () => ((k) => (k?.ok === undefined ? "" : k.ok ? "good" : "bad"))(kept.get(chatId)),
    () => "",
  );

/* ---------- one test ---------- */

/** Waits until the page can be seen. In the background its timers crawl, and a healthy app would look frozen. */
function inView(signal: AbortSignal): Promise<void> {
  return new Promise((go) => {
    const look = () => {
      if (document.hidden && !signal.aborted) return;
      document.removeEventListener("visibilitychange", look);
      signal.removeEventListener("abort", look);
      go();
    };
    document.addEventListener("visibilitychange", look);
    signal.addEventListener("abort", look);
    look();
  });
}

/** Runs a page in a new frame, with a watch on it, and an end to it whatever happens. Null when the page was put in the background. */
function once(html: string, actions: Action[], chatId: string, onStep: OnStep, signal: AbortSignal): Promise<Outcome | null> {
  kept.get(chatId)?.drop();
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-forms"); // not allow-modals: a real alert would stop the page
    frame.title = "The app being tested";
    frame.style.cssText = `position: fixed; z-index: 1; left: 0; top: 0; width: ${WIDTH}px; height: ${HEIGHT}px; border: 0; transform-origin: 0 0; pointer-events: none; background: #fff`;
    const steps: Step[] = [];
    let at = -1;
    let ready = false;
    let quiet = 0;
    let drawing = 0;

    const done = (r: Outcome | null) => {
      clearTimeout(quiet);
      clearTimeout(whole);
      cancelAnimationFrame(drawing);
      window.removeEventListener("message", hear);
      document.removeEventListener("visibilitychange", hide);
      signal.removeEventListener("abort", stop);
      if (r && "ran" in r) keep(frame, chatId);
      else frame.remove(); // ends whatever is still running in it
      resolve(r);
    };
    const early = (why: Early) => done({ early: why, at, steps });
    const stop = () => early("stopped");
    const hide = () => done(null);
    const expect = (ms: number) => {
      clearTimeout(quiet);
      quiet = window.setTimeout(() => early("silent"), ms);
    };
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.data?.wayfold !== "app") return;
      const { step, did, ran } = e.data as { step?: number; did?: Step; ran?: Ran };
      if (e.data.ready) {
        if (ready) return early("reloaded");
        ready = true;
        expect(8000);
        frame.contentWindow!.postMessage({ wayfold: "do", actions }, "*");
      } else if (step !== undefined) {
        at = step;
        expect(6000 + Math.min(5000, actions[at].ms ?? 0)); // more than a loop gets before it is stopped, or "see" waits
        onStep(at + 1, inWords(actions[at]).doing);
      } else if (did) {
        steps.push(did);
        expect(8000);
      } else if (ran && ready) done({ ran });
    };
    const follow = () => {
      place(frame, chatId);
      drawing = requestAnimationFrame(follow);
    };

    const whole = window.setTimeout(() => early("slow"), 60_000);
    window.addEventListener("message", hear);
    document.addEventListener("visibilitychange", hide);
    signal.addEventListener("abort", stop);
    if (signal.aborted) return stop();
    expect(8000);
    frame.srcdoc = html;
    follow();
    lab().append(frame);
  });
}

/** One whole test. If the page is put in the background partway, it starts again once it's back. */
export async function runFrame(html: string, actions: Action[], chatId: string, onStep: OnStep, signal: AbortSignal): Promise<Outcome> {
  for (;;) {
    await inView(signal);
    const r = await once(html, actions, chatId, onStep, signal);
    if (r) return r;
  }
}

/** Does what run_app asks. Null when Stop was pressed. `store` is where the app keeps what the user saved in it. */
export async function runApp(files: AppFile[], { actions, saved }: { actions: Action[]; saved: boolean }, { chatId, store }: { chatId: string; store: string }, onStep: OnStep, signal: AbortSignal, run = runFrame): Promise<RunEnd | null> {
  const { DRIVER, guard, report } = await import("./build-page");
  const { html, problem } = onePage(files, { guard });
  if (problem) {
    kept.get(chatId)?.drop(); // what is still in view isn't this one
    return { ok: false, error: true, tried: [], problem: cantStart(problem), detail: problem, text: `The app can’t start. ${problem}` };
  }
  const r = await run(framePage(html, saved ? readSaved(await loadData(store)) : {}, DRIVER), actions, chatId, onStep, signal);
  if ("early" in r) return r.early === "stopped" ? null : cutOff(r.early, r.at, r.steps, actions);

  const end = wholeRun(r.ran, actions, (ran) => report(actions, ran, saved));
  const k = kept.get(chatId);
  if (k) k.ok = end.ok;
  tell();
  return end;
}

/** For a test the frame could report on. */
function wholeRun(ran: Ran, actions: Action[], report: (ran: Ran) => string): RunEnd {
  try {
    const { steps, problems } = ran;
    const missed = steps.findIndex((s) => !s.ok);
    const end = { text: report(ran), tried: triedSay(actions, steps) };
    if (problems.length) return { ...end, ok: false, problem: plainly(problems[0]), detail: problems[0] };
    if (missed < 0) return { ...end, ok: true };
    return { ...end, ok: false, problem: missSay(actions[missed], steps[missed].say), detail: `${actions[missed].do} ${actions[missed].target ?? actions[missed].text}: ${steps[missed].say}` };
  } catch {
    // The app shares the frame with the test, so it can post a result of its own, in any shape.
    return { ok: false, error: true, tried: [], problem: "The test’s result couldn’t be read", detail: "unreadable result", text: "The test's result couldn't be read. Does the app post messages to its parent window? It shouldn't: nothing here listens to them." };
  }
}

/** For a test that ended before the frame could report. */
function cutOff(early: Exclude<Early, "stopped">, at: number, steps: Step[], actions: Action[]): RunEnd {
  const a = actions[at];
  const when = a ? `during step ${at + 1} (${a.do}${a.target ? ` "${a.target}"` : ""})` : "as it started";
  const [text, problem] = {
    silent: [`The app stopped responding ${when}, so it was closed. Look for a loop that never ends, or far too much work at once.`, `It froze ${a ? inWords(a).when : "as it started"}`],
    slow: [`The test took over a minute, so it was stopped ${when}. Use fewer steps, or shorter waits.`, "The test took too long"],
    reloaded: [`The app reloaded its page ${when}, which ends a test. A reload here also brings back old saved data, so draw the page again instead.`, "It started itself over in the middle of the test"],
  }[early];
  return { ok: false, error: true, text, tried: triedSay(actions, a ? [...steps, { ok: false, say: "" }] : steps), problem, detail: `${early} ${when}` };
}

/* ---------- in plain words ---------- */

const quote = (s = "") => `“${s.length > 60 ? `${s.slice(0, 57)}…` : s}”`;

/** A step while it is under way, once it's done, when it couldn't be, and after "It froze". */
function inWords(a: Action): { doing: string; did: string; failed: string; when: string } {
  const unnamed = a.target?.startsWith("css:");
  const it = unnamed ? "part of the screen" : quote(a.target);
  const on = unnamed ? "" : ` in ${a.target}`;
  const near = a.near ? ` near ${quote(a.near)}` : "";
  const text = quote(a.text);
  const plain = "partway through";
  switch (a.do) {
    case "tap":
      return { doing: `Tapping ${it}`, did: `Tapped ${it}${near}`, failed: `Tried to tap ${it}${near}`, when: `when ${it} was tapped` };
    case "type":
      if (!a.text) return { doing: `Emptying ${it}`, did: `Emptied ${it}`, failed: `Tried to empty ${it}`, when: `when ${it} was emptied` };
      return { doing: `Typing ${text}${on}`, did: `Typed ${text}${on}`, failed: `Tried to type ${text}${on}`, when: `when ${text} was typed` };
    case "choose":
      return { doing: `Choosing ${text}${on}`, did: `Chose ${text}${on}`, failed: `Tried to choose ${text}${on}`, when: `when ${text} was chosen` };
    case "press":
      return { doing: `Pressing ${a.text}`, did: `Pressed ${a.text}`, failed: `Tried to press ${a.text}`, when: `when ${a.text} was pressed` };
    case "wait":
      return { doing: "Waiting", did: "Waited", failed: "Waited", when: plain };
    case "see":
      return { doing: `Looking for ${text}`, did: `Saw ${text}`, failed: `Looked for ${text}`, when: plain };
    case "not_see":
      return { doing: `Checking that ${text} is gone`, did: `Checked that ${text} is gone`, failed: `Checked that ${text} is gone`, when: plain };
  }
}

/** The steps up to the first that failed. */
function triedSay(actions: Action[], steps: Step[]): Tried[] {
  const missed = steps.findIndex((s) => !s.ok);
  return (missed < 0 ? steps : steps.slice(0, missed + 1)).map((s, i) => ({ ok: s.ok, say: s.ok ? inWords(actions[i]).did : inWords(actions[i]).failed }));
}

/** Why a step failed. `say` is what the driver in build-page.ts said about it. */
function missSay(a: Action, say: string): string {
  if (a.do === "see") return `${quote(a.text)} never showed up`;
  if (a.do === "not_see") return `${quote(a.text)} was still there`;
  if (/nothing near it/.test(say)) return `${quote(a.near)} wasn’t on the screen`;
  if (!a.target || a.target.startsWith("css:")) return "Part of the screen it needed wasn’t there to use";
  const it = quote(a.target);
  if (/no such option/.test(say)) return `${it} had no ${quote(a.text)} to choose`;
  if (/on top of it/.test(say)) return `Something was covering ${it}`;
  if (/turned off/.test(say)) return `${it} was turned off`;
  if (/hidden/.test(say)) return `${it} was hidden`;
  if (/read only/.test(say)) return `${it} couldn’t be typed in`;
  return `There was no ${it} to ${a.do === "type" ? "type in" : a.do === "choose" ? "choose from" : "tap"}`;
}

/** Why an app can't start, from the words onePage() has for Claude. */
function cantStart(problem: string): string {
  const [, file, line] = /^(\S+) line (\d+)/.exec(problem) ?? [];
  const missing = /loads (.+), but there is no such file/.exec(problem);
  if (file) return `It can’t start: there’s a mistake in ${file}, line ${line}`;
  if (missing) return `It can’t start: ${missing[1]} is missing`;
  return /no network/.test(problem) ? "It can’t start: it needs something from the internet, which apps here can’t use" : "There is no page to open yet";
}
