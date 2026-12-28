// What it takes to test an app: a check on its scripts, the hands that use it from inside the frame, and the report for
// Claude. It carries a JavaScript parser, so it is fetched only when an app is about to be built or run.

import { parse } from "acorn";
import { scriptsIn, type Guard } from "./apps";
import type { Action } from "./build-tools";
import type { AppFile } from "./work";

type Node = { type: string; start: number; end: number } & Record<string, unknown>;
const isNode = (x: unknown): x is Node => !!x && typeof x === "object" && typeof (x as Node).type === "string";

/** The parsed script. Throws with the file, the line and what is wrong. `line` is where the script starts in its file. */
function tree(code: string, module: boolean, path: string, line: number): Node {
  try {
    return parse(code, { ecmaVersion: "latest", sourceType: module ? "module" : "script" }) as unknown as Node;
  } catch (e) {
    const { message, loc } = e as Error & { loc?: { line: number } };
    throw new Error(`${path} line ${(loc?.line ?? 1) + line - 1}: ${message.replace(/ \(\d+:\d+\)$/, "")}`);
  }
}

function mistake(work: () => unknown): string {
  try {
    work();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}

/** The first syntax error in a file, or "". */
export function syntax({ path, text }: AppFile): string {
  // How a page loads a file decides whether it is a module, so it only has to be right as one of the two.
  if (/\.m?js$/i.test(path)) return mistake(() => tree(text, false, path, 1)) && mistake(() => tree(text, true, path, 1));
  if (/\.html?$/i.test(path)) return mistake(() => scriptsIn(text).forEach((s) => tree(s.code, s.module, path, s.line)));
  const bad = /\.json$/i.test(path) && mistake(() => JSON.parse(text));
  return bad ? `${path}: ${bad}` : "";
}

/** Puts a check at the top of every loop, on the same line, so one that never ends is stopped instead of freezing the page. */
export const guard: Guard = (code, module, path, line) => {
  const add: [number, string][] = [];
  const walk = (n: Node) => {
    if (/^(For|While|DoWhile|ForIn|ForOf)Statement$/.test(n.type)) {
      const body = n.body as Node;
      const lap = `__lap(${JSON.stringify(path)},${code.slice(0, n.start).split("\n").length + line - 1});`;
      if (body.type === "BlockStatement") add.push([body.start + 1, lap]);
      else add.push([body.start, `{${lap}`], [body.end, "}"]);
    }
    for (const v of Object.values(n)) for (const c of Array.isArray(v) ? v : [v]) if (isNode(c)) walk(c);
  };
  walk(tree(code, module, path, line));
  return add.sort((a, b) => b[0] - a[0]).reduce((out, [at, s]) => out.slice(0, at) + s + out.slice(at), code);
};

// Uses the app from inside the frame while Claude tests it. It goes into the same script as HELPER in apps.ts, after it,
// so it shares `tell`, `problems` and the rest.
export const DRIVER = String.raw`
  const clip = (s, n) => (s = String(s), s.length > n ? s.slice(0, n) + "..." : s);
  const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const quoted = (s, n) => '"' + clip(flat(s), n) + '"';
  const all = (selector) => [...document.querySelectorAll(selector)];

  /* What the app says to the console, and in dialogs. */

  const said = [];
  const inWords = (x) => {
    if (typeof x === "string") return x;
    if (x instanceof Error) return x.message;
    try { return JSON.stringify(x) ?? String(x); } catch { return String(x); }
  };
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    const real = console[k].bind(console);
    console[k] = (...a) => {
      const t = (k === "log" ? "" : k + ": ") + clip(a.map(inWords).join(" "), 200);
      const last = said[said.length - 1];
      if (last?.t === t) last.n++;
      else said.push({ t, n: 1 });
      if (said.length > 30) said.shift();
      real(...a);
    };
  }

  // Real dialogs would stop the whole page and wait for the user.
  const asked = [];
  window.alert = (t) => void asked.push("The app showed an alert: " + quoted(t, 120));
  window.confirm = (t) => { asked.push("The app asked " + quoted(t, 120) + " and got OK"); return true; };
  window.prompt = (t, d) => { asked.push("The app asked " + quoted(t, 120) + " and got " + JSON.stringify(d || "Test")); return d || "Test"; };

  /* The cursor. Chrome won't let a locked frame take it, and taking it would pull the user out of the message box.
     So it is kept here instead, with the events an app expects from it. */

  let cursor = null;
  let typed = null; // a field with typing in it that the app hasn't been told is finished
  const finish = () => {
    const el = typed;
    typed = null;
    el?.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const moved = (el, quiet, loud) => { el.dispatchEvent(new FocusEvent(quiet)); el.dispatchEvent(new FocusEvent(loud, { bubbles: true })); };
  HTMLElement.prototype.blur = function () {
    if (cursor !== this) return;
    cursor = null;
    moved(this, "blur", "focusout");
  };
  HTMLElement.prototype.focus = function () {
    if (cursor === this || this.disabled) return;
    if (cursor) finish();
    cursor?.blur();
    cursor = this;
    moved(this, "focus", "focusin");
  };
  Object.defineProperty(document, "activeElement", { get: () => (cursor?.isConnected ? cursor : document.body) });

  const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
  let touched = 0;
  new MutationObserver(() => { touched = performance.now(); }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  /** Waits until the page has been still for a moment, but not for ever: some never are. */
  const settle = async () => {
    const from = (touched = performance.now());
    do await sleep(40); while (performance.now() - touched < 100 && performance.now() - from < 700);
  };

  /* Reading the page the way a person would. */

  const FIELD = "input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=file],[type=hidden]),textarea,[contenteditable]:not([contenteditable=false])";
  const CONTROL = "button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[role=radio],[contenteditable]:not([contenteditable=false])";
  const PRESS = CONTROL + ",a,label,[role=option],[role^=menuitem],[role=link],[onclick],[tabindex]";
  const KINDS = [
    ["drop-down", "select"],
    ["checkbox", "input[type=checkbox],[role=checkbox],[role=switch]"],
    ["option", "input[type=radio],[role=radio]"],
    ["field", FIELD],
    ["link", "a,[role=link]"],
    ["button", "*"],
  ];
  const kindOf = (el) => KINDS.find(([, selector]) => el.matches(selector))[0];

  const inline = (el) => /^(inline|contents)/.test(getComputedStyle(el).display);
  const shown = (el) => {
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return (r.width > 0 && r.height > 0) || getComputedStyle(el).display === "contents" || el.childElementCount > 0;
  };
  /** An element's own words, without what is typed or listed inside it. */
  const words = (n) => {
    if (n.nodeType === 3) return n.data;
    if (n.nodeType !== 1 || /^(SELECT|TEXTAREA|SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(n.tagName) || !shown(n)) return "";
    return n.tagName === "BR" ? " " : [...n.childNodes].map(words).join(inline(n) ? "" : " ");
  };
  /** Everything an element could be called, the likeliest first. */
  const labels = (el) => {
    const others = (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => id && document.getElementById(id)?.textContent);
    const own = /^(submit|button|reset)$/.test(el.type) ? el.value : "";
    return [el.getAttribute("aria-label"), others.join(" "), ...[...(el.labels || [])].map(words), words(el), el.placeholder, el.title, el.alt, own].map(flat).filter(Boolean);
  };

  /** Something you can use, by its name and how it is set: [checkbox Milk on] */
  const control = (el) => {
    const kind = kindOf(el);
    const on = el.checked ?? ["aria-checked", "aria-pressed", "aria-selected"].some((k) => el.getAttribute(k) === "true");
    let set = "";
    if (kind === "field") set = " holds " + quoted(el.value ?? el.textContent, 80);
    else if (kind === "drop-down") set = " set to " + quoted(el.selectedOptions[0]?.text, 60);
    else if (kind === "checkbox" || kind === "option") set = on ? " on" : " off";
    else if (on) set = " on";
    return " [" + kind + " " + clip(labels(el)[0] || "no name", 80) + set + (el.disabled ? ", turned off" : "") + "] ";
  };
  const picture = (el) => {
    const r = el.getBoundingClientRect();
    return " [" + (el.tagName === "IMG" ? "picture" : el.tagName.toLowerCase()) + " " + flat(el.getAttribute("aria-label") || el.alt || Math.round(r.width) + " by " + Math.round(r.height)) + "] ";
  };
  /** What is on screen, as short lines. Things you can use are in square brackets. */
  const screen = (most) => {
    const out = [""];
    const put = (t) => { out[out.length - 1] += t; };
    const line = () => { if (out[out.length - 1].trim()) out.push(""); };
    const go = (n) => {
      if (n.nodeType === 3) return put(n.data.replace(/\s+/g, " "));
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD)$/.test(n.tagName) || !shown(n) || n.matches("input[type=hidden]")) return;
      if (n.matches(CONTROL)) return put(control(n));
      if (n.matches("canvas,img,video,svg[role=img]")) return put(picture(n));
      if (n.matches("svg")) return;
      // A label's words are already the name of its field.
      if (n.matches("label") && n.control && shown(n.control)) return [...n.children].filter((c) => c.contains(n.control)).forEach(go);
      const block = !inline(n);
      if (block) line();
      else if (n.parentElement && /flex|grid/.test(getComputedStyle(n.parentElement).display)) put(" ");
      if (n.tagName === "LI") put("- ");
      n.childNodes.forEach(go);
      if (block) line();
    };
    go(all("dialog:modal").pop() || document.body);
    return clip(out.map(flat).filter((l) => l && l !== "-").join("\n"), most);
  };
  const page = () => flat(screen(1e6)).toLowerCase();
  const unheld = () => page().replace(/\[(?:field|drop-down) .*? (?:holds|set to) ".*?"(?:, turned off)?\]/g, " "); // without what fields hold
  /** Matches whole words, so that 3 isn't found in 13. */
  const wanted = (text) => new RegExp("(?<![\\p{L}\\p{N}])" + flat(text).toLowerCase().replace(/[.*+?^$\x7b}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "u");

  /* Finding the thing a step names. */

  const topOf = (els, score) => {
    const scores = els.map(score), top = Math.max(0, ...scores);
    return top ? els.filter((_, i) => scores[i] === top) : [];
  };
  const named = (target, pool) => {
    const want = flat(target), low = want.toLowerCase();
    const fit = (name) => {
      const l = name.toLowerCase();
      return name === want ? 4 : l === low ? 3 : l.startsWith(low) ? 2 : l.includes(low) ? 1 : 0;
    };
    const best = (els) => topOf(els, (el) => Math.max(0, ...labels(el).map(fit)));
    let hits = best(all(pool));
    if (!hits.length && pool === PRESS) {
      hits = best(all("body *").filter(shown)); // people make buttons out of anything
      hits = hits.filter((el) => !hits.some((x) => x !== el && el.contains(x)));
    }
    return hits.filter((el) => !(el.tagName === "LABEL" && hits.includes(el.control)));
  };
  const bySelector = (selector) => {
    try { return all(selector); } catch { throw Error("that isn't a selector the page understands"); }
  };
  /** The ones closest to some words: in the same row or card. */
  const beside = (els, text) => {
    const low = flat(text).toLowerCase();
    const far = (el) => {
      let steps = 0;
      for (let p = el; p; p = p.parentElement, steps++) if (flat(words(p)).toLowerCase().includes(low)) return steps;
      return Infinity;
    };
    const near = Math.min(...els.map(far));
    if (near === Infinity) throw Error(quoted(text, 60) + " isn't on screen, so there is nothing near it");
    return els.filter((el) => far(el) === near);
  };
  /** The element a step is about, and a note when it had to choose. */
  const find = (a, pool) => {
    const hits = a.target.startsWith("css:") ? bySelector(a.target.slice(4)) : named(a.target, pool);
    let seen = hits.filter(shown);
    if (!seen.length) throw Error(hits.length ? "it is in the page but hidden" : "nothing on screen has that name");
    if (a.near) seen = beside(seen, a.near);
    const el = seen[0];
    if (el.disabled || el.getAttribute("aria-disabled") === "true") throw Error("it is turned off (disabled)");
    return [el, seen.length > 1 ? " (the first of " + seen.length + " that match)" : ""];
  };

  /* Using it. */

  const CODES = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, " ": 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
  const SHORT = { space: " ", esc: "Escape", return: "Enter", left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown" };
  /** False when the app said it would deal with the key itself. */
  const key = (el, type, k) => {
    const code = k === " " ? "Space" : /^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : /^\d$/.test(k) ? "Digit" + k : k;
    const e = new KeyboardEvent(type, { key: k, code, bubbles: true, cancelable: true });
    const n = CODES[k] || (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
    for (const old of ["keyCode", "which"]) Object.defineProperty(e, old, { value: n });
    return el.dispatchEvent(e);
  };
  const setValue = (el, text) => {
    // Straight to the browser's own setter: some apps put theirs in front of it.
    const kind = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
    if (el.isContentEditable) el.textContent = text;
    else Object.getOwnPropertyDescriptor(kind.prototype, "value").set.call(el, text);
  };
  const toView = (el) => el.scrollIntoView({ block: "center", behavior: "instant" });
  const poll = async (test) => {
    for (let t = 0; t < 2000; t += 100) {
      if (test()) return true;
      await sleep(100);
    }
    return false;
  };
  /** What a browser does by itself after a key, which a made-up key press doesn't set off. */
  const AFTER = {
    Enter(el) {
      finish();
      if (el.matches("button,a[href],summary")) return el.click();
      if (!el.matches("input") || !el.form) return;
      const send = el.form.querySelector("button:not([type=button],[type=reset]),input[type=submit]");
      if (!send) el.form.requestSubmit();
      else if (!send.disabled) send.click();
    },
    Escape() {
      const box = all("dialog[open]").pop();
      if (box?.dispatchEvent(new Event("cancel", { cancelable: true }))) box.close();
    },
    Tab(el) {
      finish();
      const stops = all("button,a[href],input,select,textarea,[tabindex='0']").filter((x) => shown(x) && !x.disabled);
      (stops[stops.indexOf(el) + 1] || stops[0])?.focus();
    },
  };

  const DO = {
    async tap(a) {
      const [el, more] = find(a, PRESS);
      if (el !== typed) finish();
      toView(el);
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const over = document.elementFromPoint(x, y);
      const own = !over || el.contains(over) || over.contains(el) || [...(el.labels || [])].some((l) => l.contains(over));
      if (!own) throw Error("something is on top of it: " + clip(labels(over)[0] || over.tagName.toLowerCase(), 60));
      const hit = over && el.contains(over) ? over : el;
      const at = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, isPrimary: true, pointerId: 1, pointerType: "touch" };
      hit.dispatchEvent(new PointerEvent("pointerdown", { ...at, buttons: 1 }));
      hit.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1 }));
      el.closest("button,a,input,select,textarea,[tabindex]")?.focus({ preventScroll: true });
      hit.dispatchEvent(new PointerEvent("pointerup", at));
      hit.dispatchEvent(new MouseEvent("mouseup", at));
      if (hit instanceof HTMLElement) hit.click();
      else hit.dispatchEvent(new MouseEvent("click", at)); // a drawing has no click() of its own
      return "done" + more;
    },
    async type(a) {
      const [el, more] = find(a, FIELD);
      if (el !== typed) finish();
      if (el.readOnly) throw Error("it can't be typed in (read only)");
      toView(el);
      el.focus({ preventScroll: true });
      const text = el.maxLength > 0 ? a.text.slice(0, el.maxLength) : a.text, k = text.slice(-1) || "Backspace";
      key(el, "keydown", k);
      setValue(el, text);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      key(el, "keyup", k);
      typed = el;
      const now = el.isContentEditable ? el.textContent : el.value;
      return (now === text ? "done" : "done, but the field now holds " + quoted(now, 60)) + more;
    },
    async choose(a) {
      finish();
      const [el, more] = find(a, "select");
      const low = flat(a.text).toLowerCase(), options = [...(el.options || [])];
      const o = options.find((o) => flat(o.text).toLowerCase() === low) || options.find((o) => o.value.toLowerCase() === low);
      if (!o) throw Error("it has no such option. It has: " + clip(options.map((o) => flat(o.text)).join(", "), 200));
      el.selectedIndex = o.index;
      for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
      return "done" + more;
    },
    async press(a) {
      const k = SHORT[a.text.toLowerCase()] || a.text, el = document.activeElement;
      const go = key(el, "keydown", k);
      if (go) AFTER[k]?.(el);
      key(el, "keyup", k);
      if (go && k === " " && el.matches("button,summary,input[type=checkbox],input[type=radio]")) el.click();
      return "done";
    },
    async wait(a) {
      const ms = Math.min(5000, a.ms ?? 500);
      await sleep(ms);
      return "waited " + ms + " ms";
    },
    async see(a) {
      const want = wanted(a.text);
      if (await poll(() => want.test(unheld()))) return "yes";
      if (want.test(page())) return "only as something typed or chosen in a field";
      throw Error("no, it isn't on screen");
    },
    async not_see(a) {
      const want = wanted(a.text);
      if (await poll(() => !want.test(unheld()))) return "right, it isn't there";
      throw Error("it is still on screen");
    },
  };

  /* One test, from start to report. */

  /** What sticks out when the page is wider than the screen. */
  const tooWide = () => {
    const wide = document.documentElement.scrollWidth;
    if (wide <= innerWidth + 1) return "";
    const right = (el) => el.getBoundingClientRect().right;
    const el = all("body *").filter(shown).reduce((a, b) => (right(b) > right(a) ? b : a), document.body);
    const name = el.id ? " id=" + el.id : el.className && typeof el.className === "string" ? " class=" + clip(el.className, 40) : "";
    return "The page is " + wide + " wide but the screen is " + innerWidth + ", so it scrolls sideways. The thing sticking out most is <" + el.tagName.toLowerCase() + name + ">.";
  };
  addEventListener("message", async (e) => {
    if (e.source !== parent || e.data?.wayfold !== "do") return;
    const steps = [];
    for (const [i, a] of e.data.actions.entries()) {
      tell({ step: i });
      await sleep(0); // so Wayfold knows which step it was if this one never comes back
      const before = problems.length;
      let ok = true, say = "";
      try { say = await DO[a.do](a); } catch (x) { ok = false; say = x.message; }
      await settle();
      if (problems.length > before) say += "; then an error: " + problems.slice(before).join("; ");
      steps.push({ ok, say });
      tell({ did: { ok, say } });
      if (!ok && !/see$/.test(a.do)) break; // the steps after a tap that missed would only confuse
    }
    finish();
    await settle();
    tell({ ran: { steps, problems, asked, console: said.map((s) => s.t + (s.n > 1 ? " (" + s.n + " times)" : "")), screen: screen(3500), size: [innerWidth, innerHeight], wide: tooWide() } });
  });
  addEventListener("DOMContentLoaded", async () => {
    document.querySelector("[autofocus]")?.focus();
    await settle();
    tell({ ready: true });
  });
`;

/** What a test found, as the frame tells it. */
export type Ran = { steps: { ok: boolean; say: string }[]; problems: string[]; asked: string[]; console: string[]; screen: string; size: [number, number]; wide: string };

function stepSay(a: Action): string {
  const text = a.text === undefined ? "" : `${a.target ? " with" : ""} ${JSON.stringify(a.text)}`;
  return `${a.do}${a.target ? ` "${a.target}"` : ""}${text}${a.near ? ` near "${a.near}"` : ""}${a.do === "wait" ? ` ${a.ms ?? 500} ms` : ""}`;
}

// What a step or an error says without the part that may quote what the user saved.
const stepOnly = (say: string) => say.replace(/(:| holds) [^]*/, "$1 (not shown)");
// The browser's words for a few common mistakes are only about the code, and Claude needs them.
const ABOUT_CODE = /Error: (Cannot (read|set) properties of (undefined|null)|[\w$.()]+ is not (a function|defined|a constructor|iterable)|Assignment to constant variable|Maximum call stack size exceeded|Cannot access '[\w$]+' before initialization)/;
const errorOnly = (p: string) => {
  if (/^the loop on|^A \w+ didn't load/.test(p)) return p;
  const code = ABOUT_CODE.exec(p);
  if (code) return p.slice(0, code.index + code[0].length);
  return `${/^(\S+ line \d+: )?\w*Error(?=: )/.exec(p)?.[0] ?? /^(\S+ line \d+|Blocked)/.exec(p)?.[0] ?? "The app"}: an error whose words aren't shown`;
};

/** What run_app tells Claude. With `saved`, the app holds the user's own data, which hasn't been sent to Claude, so what could show it stays out. */
export function report(actions: Action[], ran: Ran, saved: boolean): string {
  const r = saved ? { ...ran, problems: ran.problems.map(errorOnly), steps: ran.steps.map((s) => ({ ...s, say: stepOnly(s.say) })) } : ran;
  const errors = r.problems.length ? `${r.problems.length} error${r.problems.length > 1 ? "s" : ""}.` : "No errors.";
  const went = actions.length ? ` ${r.steps.filter((s) => s.ok).length} of ${actions.length} steps went as asked.` : "";
  const out = [`Ran the app at ${r.size[0]} by ${r.size[1]}. ${errors}${went}`];
  if (r.problems.length) out.push("Errors:", ...r.problems.map((p) => `- ${p}`));
  actions.forEach((a, i) => out.push(`${i + 1}. ${stepSay(a)}: ${r.steps[i] ? (r.steps[i].ok ? "" : "FAILED, ") + r.steps[i].say : "not reached"}`));
  if (r.wide) out.push(saved ? r.wide.replace(/<(\w+)[^>]*>/g, "<$1>") : r.wide);
  if (saved) out.push("The screen isn't shown because it holds the user's own data.");
  else {
    out.push(...r.asked.slice(0, 5));
    if (r.console.length) out.push("Console:", ...r.console.map((c) => `  ${c}`));
    out.push(`On screen now:\n${r.screen || "(nothing)"}`);
  }
  return out.join("\n").slice(0, 9000);
}
