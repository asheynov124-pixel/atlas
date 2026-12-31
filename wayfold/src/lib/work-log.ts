// What a reply did, made ready to read: the log, the one line it folds into, and an answer cut into pieces that no
// longer change while the rest of it is being written.

import type { Msg } from "./store";
import { nowSay, type Build, type Did, type Now, type Page, type Tried } from "./work";

type Step<K extends Did["k"]> = Extract<Did, { k: K }>;
/** A problem a test found, with everything done about it, up to the run that passed. */
export type Fix = { k: "fix"; at: number; steps: Did[]; ok: boolean };

export function linesOf(did: Did[]): (Did | Fix)[] {
  const out: (Did | Fix)[] = [];
  let fix: Fix | undefined;
  for (const d of did) {
    if (!fix && d.k === "ran" && !d.ok) out.push((fix = { k: "fix", at: d.at, steps: [], ok: false }));
    if (!fix) out.push(d);
    else {
      fix.steps.push(d);
      if (d.k !== "ran" || !d.ok) continue;
      fix.ok = true;
      fix = undefined;
    }
  }
  return out;
}

const some = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const only = <K extends Did["k"]>(did: Did[], k: K) => did.filter((d): d is Step<K> => d.k === k);
const paths = (did: { path: string }[]) => new Set(did.map((d) => d.path));

export const isChange = (d: Did) => d.k === "wrote" || d.k === "edited";
/** The problems something was changed for before the next test. When only the test was wrong, nothing was fixed. */
const mended = (steps: Did[]) =>
  new Set(
    steps.flatMap((d, i) => {
      const after = steps.slice(i + 1);
      const next = after.findIndex((x) => x.k === "ran");
      return d.k === "ran" && !d.ok && after.slice(0, next < 0 ? undefined : next).some(isChange) ? [d.problem] : [];
    }),
  ).size;

/** What it came to: "Wrote 3 files, ran it 4 times, fixed 1 problem". Thinking by itself comes to nothing. */
export function sumUp(did: Did[]): string {
  const searches = only(did, "search");
  const found = searches.reduce((n, s) => n + s.found, 0);
  const wrote = paths(only(did, "wrote"));
  const changed = [...paths(only(did, "edited"))].filter((p) => !wrote.has(p)).length;
  const read = paths(only(did, "read")).size;
  const runs = only(did, "ran").length;
  const fixes = linesOf(did).filter((l) => l.k === "fix");
  const fixed = fixes.filter((f) => f.ok).reduce((n, f) => n + mended(f.steps), 0);
  const out = [
    searches.length && some(searches.length, "search", "searches"),
    searches.length && (found ? `${some(found, "page")} found` : "nothing found"),
    wrote.size && `wrote ${some(wrote.size, "file")}`,
    changed && `changed ${some(changed, "file")}`,
    read && !wrote.size && !changed && `read ${some(read, "file")}`,
    runs && `ran it ${times(runs)}`,
    fixed && `fixed ${some(fixed, "problem")}`,
    fixes.some((f) => !f.ok) && "1 problem not fixed",
  ].filter(Boolean).join(", ");
  return out && out[0].toUpperCase() + out.slice(1);
}

/** Every page its searches brought back, once each, newest first. */
export const pagesOf = (did: Did[] = []): Page[] => [...new Map(only(did, "search").flatMap((s) => s.pages).map((p) => [p.url, p])).values()].reverse();

const LONG_THINK = 3_000;
export const thoughtFor = (did: Did[] = []) => only(did, "thought").reduce((n, d) => n + d.ms, 0);

/** What there is to look back at: work, a longer think, thinking from before the app kept a log, or nothing. */
export function kindOf(m: Pick<Msg, "did" | "thinking" | "took" | "streaming" | "content">): "work" | "thought" | "old" | "" {
  if (m.did?.some((d) => d.k !== "thought" && d.k !== "said")) return "work";
  if (m.streaming && !m.content) return m.did?.length ? "work" : ""; // from its first step on
  if (!m.thinking) return "";
  if (!m.did && m.took === undefined) return m.streaming ? "" : "old";
  return thoughtFor(m.did) >= LONG_THINK ? "thought" : "";
}

/** What a test tried, in one line: "Typed “Milk”, tapped “Add”". */
export function triedSay(tried: Tried[], most = 4): string {
  const say = tried.slice(0, most).map((t, i) => (i ? t.say[0].toLowerCase() + t.say.slice(1) : t.say));
  return say.join(", ") + (tried.length > most ? `, and ${tried.length - most} more` : "");
}

/** The current step: what it is, what it's about, how far along, and a quieter line under it. */
export function nowLine(n: Now): { verb: string; about?: string; path?: string; side?: string; small?: string } {
  if (n.k === "searching" && n.q) return { verb: "Searching", about: `“${n.q}”` };
  if (n.k === "writing" && n.path) return { verb: n.edit ? "Editing" : "Writing", path: n.path, side: n.text ? some(n.text.replace(/\n$/, "").split("\n").length, "line") : "" };
  return { verb: nowSay(n), ...(n.k === "running" && n.of ? { small: n.say } : {}) };
}

/** One word for the line beside a name. */
export const doing = (n?: Now) => (!n || n.k === "thinking" ? "Thinking" : n.k === "searching" ? "Searching" : n.k === "answering" ? "Writing" : "Working");

const PARTS: Record<string, string> = { html: "the page", css: "the look", js: "how it works", mjs: "how it works" };
/** What a file of a web app is for, in plain words, or nothing when its name has to do. `all`: the names of every file in the app. */
export function partOf(path: string, all: Iterable<string>): string {
  const kind = (p: string) => PARTS[/\.(\w+)$/.exec(p)?.[1].toLowerCase() ?? ""];
  const names = new Set(all);
  if (!names.has("index.html") || !kind(path)) return "";
  if (path === "index.html" || ![...names].some((p) => p !== path && kind(p) === kind(path))) return kind(path);
  return kind(path) === PARTS.html ? "another page" : `part of ${kind(path)}`;
}

/** Whether a version is still unfinished: nothing made of it since, or tested since, came to a good end. `since`: the answer that made it, and those up to the next version. */
export const stillRough = (since: { build?: Build }[]) => since.every((m, i) => (i && !m.build) || m.build?.rough);

/** The line thinking has got to, without its Markdown marks. */
export const lastLine = (t: string) => (t.trim().split(/\n+/).at(-1) ?? "").replace(/[*_#`>]/g, "").trim();

/* ---------- an answer in pieces ---------- */

const ITEM = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))( +|\t|$)/;
/** How far in the words of a list item start: what is written at least that far in belongs to it. */
const wordsAt = ([, mark, gap]: RegExpExecArray) => (gap === "\t" ? Math.floor(mark.length / 4) * 4 + 4 : mark.length + (gap.length > 4 ? 1 : gap.length || 1));
const RULE = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const SHUTS = /^ {0,3}(?:#{1,6}(?:\s|$)|>)/; // ends a list without an empty line before it
// Raw HTML, and what ends it. Nothing in it counts as Markdown.
const HTML: [RegExp, RegExp][] = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?=\s|>|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [/^ {0,3}<![a-z]/i, />/],
  [/^ {0,3}<\/?(?:article|aside|blockquote|center|details|div|dl|figure|footer|form|h[1-6]|header|hr|iframe|li|main|nav|ol|p|section|summary|table|tbody|td|th|thead|tr|ul)(?=\s|\/?>|$)/i, /^\s*$/],
];
// An address or a footnote given apart from where it is used ties the whole text together.
const APART = /^[ \t>*+\-\d.)]*\[(?:\\.|[^\]\\])+\]:/m;

/**
 * Markdown cut where one piece can't affect another, so only the last has to be read again as it grows. Rendering the
 * pieces gives the same as rendering the whole. When in doubt it doesn't cut: that costs a little time, never the look.
 */
export function blocksOf(text: string): string[] {
  if (APART.test(text)) return [text];
  const out: string[] = [];
  let from = 0; // where this piece starts
  let at = 0;
  let blank = false; // the line before was empty
  let list = 0; // where the words of the current list item start, or 0 outside a list
  let bare = false; // that item has no words yet, and an empty line would end it
  let code = ""; // the marks that opened code inside a list
  let until: RegExp | null = null; // what ends the code or raw HTML we're in
  for (const line of text.split("\n")) {
    const empty = !line.trim();
    if (empty && bare) list = Infinity;
    if (!until && !empty) bare = false;
    if (until?.test(line)) until = null;
    else if (!until && !empty) {
      const inside = !!list && /^\s*/.exec(line)![0].replace(/\t/g, "    ").length >= list;
      const item = inside || RULE.test(line) ? null : ITEM.exec(line);
      if (!inside) {
        if (code) break; // left open: this line may be in it or after it
        const half = at + line.length === text.length && /^\d+$/.test(line); // "2", on its way to being "2. Next"
        if (blank && !item && !half) list = 0;
        if (blank && !list && /^\S/.test(line)) {
          out.push(text.slice(from, at));
          from = at;
        }
        const fence = FENCE.exec(line)?.[1];
        const html = HTML.find(([start]) => start.test(line));
        if (item) [list, bare] = [wordsAt(item), item[0].length === line.length];
        else if (fence || html || RULE.test(line) || SHUTS.test(line)) list = 0;
        if (fence) until = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
        else if (html && !html[1].test(line)) until = html[1];
      }
      const marks = (inside || item) && /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})(.*)$/.exec(line);
      if (marks && !code) code = marks[1];
      else if (marks && marks[1].startsWith(code) && !marks[2].trim()) code = "";
    }
    blank = empty;
    at += line.length + 1;
  }
  out.push(text.slice(from));
  return out;
}
