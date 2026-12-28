// What changed between two versions of an app's files, line by line.

import type { AppFile } from "./work";

export type Line = { t: "+" | "-" | " " | "…"; text: string; n?: number }; // n: its line in the newer file. "…": lines left out
export type Change = { path: string; add: number; del: number; lines: Line[] };

const AROUND = 2; // unchanged lines shown on each side of a change
const MOST = 16_000_000; // lines times lines. Past this it would take too long to compare, so it counts as all replaced.

/** A file's lines. A line break at the end doesn't start another one. */
export const linesOf = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

/** Every line of both, in order: what was taken out, what was put in, and what stayed. */
function compare(a: string[], b: string[]): Line[] {
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let end = 0;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [old, now] = [a.slice(top, a.length - end), b.slice(top, b.length - end)];

  // most[i][j]: how many lines the rest of `old` from i and the rest of `now` from j can share.
  const row = now.length + 1;
  const small = old.length * now.length <= MOST;
  const most = new Uint16Array(small ? (old.length + 1) * row : 0);
  for (let i = small ? old.length - 1 : -1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) {
      const [skipOld, skipNow] = [(i + 1) * row + j, i * row + j + 1];
      most[i * row + j] = old[i] === now[j] ? most[skipOld + 1] + 1 : Math.max(most[skipOld], most[skipNow]);
    }
  }

  const out: Line[] = b.slice(0, top).map((text, i) => ({ t: " ", text, n: i + 1 }));
  let [i, j] = [0, 0];
  while (i < old.length || j < now.length) {
    if (small && i < old.length && j < now.length && old[i] === now[j]) {
      out.push({ t: " ", text: now[j], n: top + ++j });
      i++;
    } else if (i < old.length && (j === now.length || !small || most[(i + 1) * row + j] >= most[i * row + j + 1])) out.push({ t: "-", text: old[i++] });
    else out.push({ t: "+", text: now[j], n: top + ++j });
  }
  const last = b.length - end;
  return [...out, ...b.slice(last).map((text, k): Line => ({ t: " ", text, n: last + k + 1 }))];
}

/** The changes with a little of what is around them, each group on its own. */
function groups(all: Line[]): Line[][] {
  const out: Line[][] = [];
  let until = -1; // the last line the group so far reaches to
  all.forEach((l, i) => {
    if (l.t === " ") return;
    const from = Math.max(until + 1, i - AROUND);
    if (!out.length || from > until + 1) out.push([]);
    out[out.length - 1].push(...all.slice(from, i + 1));
    until = i;
    // What follows it, up to the next change, which adds its own.
    while (until + 1 < all.length && until < i + AROUND && all[until + 1].t === " ") out[out.length - 1].push(all[++until]);
  });
  return out;
}

const count = (lines: Line[], t: Line["t"]) => lines.filter((l) => l.t === t).length;

/** What changed in each file, new and removed ones included. Files that stayed the same are left out. */
export function changes(before: AppFile[], after: AppFile[]): Change[] {
  const paths = new Set([...after, ...before].map((f) => f.path));
  const text = (files: AppFile[], path: string) => files.find((f) => f.path === path)?.text ?? "";
  return [...paths].flatMap((path) => {
    const all = compare(linesOf(text(before, path)), linesOf(text(after, path)));
    const lines = groups(all).flatMap((g, i): Line[] => (i ? [{ t: "…", text: "" }, ...g] : g));
    return lines.length ? [{ path, add: count(all, "+"), del: count(all, "-"), lines }] : [];
  });
}

/** Which lines of the newer text are new, and the last place that changed, 0 when nothing did. */
export function marks(before: string, after: string): { lines: number[]; at: number } {
  const lines: number[] = [];
  let [n, at] = [0, 0];
  for (const l of compare(linesOf(before), linesOf(after))) {
    n = l.n ?? n;
    if (l.t === "+") lines.push(n);
    if (l.t !== " ") at = Math.max(1, n);
  }
  return { lines, at };
}

/** One edit in short: how many lines, and up to 8 of them from where the most changed. */
export function inShort(before: string, after: string): { add: number; del: number; diff: string } {
  const all = compare(linesOf(before), linesOf(after));
  const changed = (g: Line[]) => g.filter((l) => l.t !== " ");
  let pick = groups(all).reduce<Line[]>((a, b) => (changed(b).length > changed(a).length ? b : a), []);
  if (pick.length > 8) {
    const [out, put] = [pick.filter((l) => l.t === "-"), pick.filter((l) => l.t === "+")];
    const gone = out.slice(0, Math.max(3, 8 - put.length)); // room for both sides of it
    pick = [...gone, ...put.slice(0, 8 - gone.length)];
  }
  return { add: count(all, "+"), del: count(all, "-"), diff: pick.map((l) => l.t + l.text.slice(0, 160)).join("\n") };
}
