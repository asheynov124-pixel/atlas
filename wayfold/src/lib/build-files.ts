// What the browser does when Claude writes, edits or reads a file. Files go in; files, and an answer for Claude, come out.

import { syntax } from "./build-page";
import { LIMITS, type Call } from "./build-tools";
import type { AppFile } from "./work";

export type FileCall = Exclude<Call, { name: "run_app" }>;
/** `error`: nothing was saved. `bad`: it was, but it has this syntax error in it. */
export type Worked = { files: AppFile[]; text: string; error?: boolean; bad?: string };

const count = (text: string) => text.split("\n").length;
const commas = (n: number) => n.toLocaleString("en-US");
const list = (files: AppFile[]) => files.map((f) => `${f.path} (${count(f.text)} lines)`).join(", ") || "none yet";
const numbered = (lines: string[], from: number, to: number) => lines.slice(from - 1, to).map((l, i) => `${from + i}| ${l}`).join("\n");

/**
 * `missed` is how many edits in a row haven't matched, not counting this one. `older` gives the files of an earlier version.
 */
export function work(files: AppFile[], call: FileCall, missed: number, older: (version: number) => AppFile[] | null): Worked {
  const file = files.find((f) => f.path === call.path);
  if (call.name === "read_file") return { files, ...read(call.version ? older(call.version) : files, call) };
  if (call.name === "write_file") return save(files, call.path, call.content, `${file ? "Replaced" : "Created"} ${call.path}, ${count(call.content)} lines.`);
  if (!file) return { files, error: true, text: `There is no file called ${call.path}, so nothing was changed. The files are: ${list(files)}. To make a new file use write_file.` };
  const next = edit(file, call.edits);
  if (typeof next !== "string") return { files, error: true, text: next.no + (next.missing && missed >= 2 ? `\nThat is ${missed + 1} edits in a row that didn't match. Send the whole file with write_file instead.` : "") };
  return save(files, call.path, next, `Edited ${call.path}: ${call.edits.length} change${call.edits.length > 1 ? "s" : ""}, now ${count(next)} lines.`);
}

function save(files: AppFile[], path: string, text: string, said: string): Worked {
  const no = (why: string): Worked => ({ files, error: true, text: `Not saved: ${why}` });
  const next = files.some((f) => f.path === path) ? files.map((f) => (f.path === path ? { path, text } : f)) : [...files, { path, text }];
  if (text.length > LIMITS.file) return no(`${path} would be ${commas(text.length)} characters and a file holds ${commas(LIMITS.file)}. Split it into smaller files.`);
  if (next.length > LIMITS.files) return no(`an app holds ${LIMITS.files} files. It has ${list(files)}.`);
  if (next.reduce((n, f) => n + f.text.length, 0) > LIMITS.all) return no(`all the files together would pass ${commas(LIMITS.all)} characters.`);
  const bad = syntax({ path, text });
  return bad ? { files: next, bad, text: `${said}\nIt has a syntax error, so the app won't run yet: ${bad}` } : { files: next, text: said };
}

function read(files: AppFile[] | null, { path, from = 1, to, version }: Extract<Call, { name: "read_file" }>): Omit<Worked, "files"> {
  if (!files) return { error: true, text: `There is no version ${version}.` };
  const file = files.find((f) => f.path === path);
  if (!file) return { error: true, text: `There is no file called ${path}. The files are: ${list(files)}.` };
  const lines = file.text.split("\n");
  if (from > lines.length) return { error: true, text: `${path} has only ${lines.length} lines.` };
  const last = Math.min(to ?? lines.length, lines.length, from + 799);
  const text = numbered(lines, from, last);
  const room = LIMITS.result - 200;
  return { text: `${path}, lines ${from} to ${last} of ${lines.length}:\n${text.length > room ? `${text.slice(0, room)}\n(cut short: ask for fewer lines)` : text}` };
}

/** The text with every edit made, or why none was. `missing`: what it looked for isn't there. */
function edit({ path, text: was }: AppFile, edits: Extract<Call, { name: "edit_file" }>["edits"]): string | { no: string; missing?: boolean } {
  let text = was;
  for (const [i, e] of edits.entries()) {
    const which = edits.length > 1 ? `edit ${i + 1} of ${edits.length}` : "the edit";
    const parts = text.split(e.find);
    const n = parts.length - 1;
    if (!n) return { missing: true, no: `Nothing was saved: the text in ${which} isn't in ${path}${i ? " (after the edits before it)" : ""}.${closest(text, e.find)}` };
    if (n > 1 && !e.all) return { no: `Nothing was saved: the text in ${which} appears ${n} times in ${path}, on lines ${places(parts, e.find).slice(0, 8).join(", ")}. Add a neighbouring line so it matches once, or set all to true.` };
    text = parts.join(e.replace);
  }
  return text === was ? { no: "Nothing changed: find and replace are the same." } : text;
}

/** The line each match starts on. */
function places(parts: string[], find: string): number[] {
  let before = "";
  return parts.slice(0, -1).map((p) => {
    before += p;
    const line = count(before);
    before += find;
    return line;
  });
}

/** The part of the file most like what Claude looked for: the stretch that shares the most lines and names with it. */
function closest(text: string, find: string): string {
  const lines = text.split("\n");
  const wanted = find.split("\n");
  const whole = new Set(wanted.map((l) => l.trim()).filter((l) => l.length > 2));
  const names = (s: string) => s.toLowerCase().match(/[a-z_$][\w$]{2,}/g) ?? [];
  const known = new Set(names(find));
  const score = lines.map((l) => (whole.has(l.trim()) ? 10 : 0) + names(l).filter((w) => known.has(w)).length / 4);
  let [best, top] = [0, 0];
  let sum = score.slice(0, wanted.length).reduce((a, b) => a + b, 0); // of the stretch that starts at i
  for (let i = 0; i < lines.length; i++) {
    if (sum > top) [best, top] = [i, sum];
    sum += (score[i + wanted.length] ?? 0) - score[i];
  }
  if (top < 1) return " Nothing in the file is close to it. Read the file, then try again.";
  return ` The closest text is:\n${numbered(lines, Math.max(1, best - 1), Math.min(lines.length, best + Math.min(wanted.length, 30) + 2))}`;
}
