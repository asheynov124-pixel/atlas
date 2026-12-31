// What a reply really did, step by step. The server and the browser record these as they happen; nothing here is staged.

export type AppFile = { path: string; text: string };
export type Page = { url: string; title: string };

/** One thing done for a reply. `at` is how far in it finished, in milliseconds. */
export type Did = { at: number } & (
  | { k: "thought"; ms: number }
  | { k: "said"; text: string } // a line written between pieces of work
  | { k: "search"; q: string; found: number; pages: Page[] } // the first few pages it brought back
  | { k: "wrote"; path: string; lines: number; bad?: string } // bad: the first syntax error in it
  | { k: "edited"; path: string; add: number; del: number; diff: string; bad?: string } // diff: a few lines, each starting "+", "-" or " "
  | { k: "missed"; path: string } // a change that didn't fit the file, so nothing was saved
  | { k: "read"; path: string; version?: number }
  | { k: "ran"; ok: boolean; tried: Tried[]; problem?: string; detail?: string } // problem in plain words; detail is the error itself
);
export type Tried = { say: string; ok: boolean }; // "Tapped “Add”"

/** Whether that detail is a real error. For a step that couldn't be done it is only the test's own shorthand: "see Milk: no, it isn't on screen". */
export const exact = (detail?: string) => !!detail && !/^(tap|type|choose|press|wait|see|not_see|silent|slow|reloaded|unreadable) /.test(detail);

export type Edit = { find: string; replace: string };

/** What is happening this moment. Shown, never saved. */
export type Now =
  | { k: "picking" } // Auto is choosing who answers
  | { k: "thinking" }
  | { k: "searching"; q?: string }
  | { k: "reading"; q?: string }
  | { k: "answering" }
  | { k: "writing"; path: string; text: string; edit?: boolean; edits?: Edit[] } // the file, or the new part of it, so far
  | { k: "running"; n: number; of: number; say: string }; // which step of the test

/** What an answer built: the files as they were when it finished. */
export type Build = { files: AppFile[]; rough?: boolean }; // rough: cut off before it was finished or checked

/** A title as the name of a file. */
export const fileName = (title: string, without: string) => title.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim() || without;

/** An address as it goes in a Markdown link: a space or a bracket in it would end the link early. */
export const inLink = (url: string) => url.replace(/\s/g, encodeURIComponent).replace(/\(/g, "%28").replace(/\)/g, "%29");

/** An answer without the numbered links to its sources, for places where they would show as a stray "1". Code such as list[0](x) stays. */
export const noMarks = (text: string) => text.replace(/ ?\[\d{1,2}\]\(https?:\/\/[^()\s]*\)/g, "");

/** "42 seconds", "3 min 5 s". */
export function lasted(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return s === 1 ? "1 second" : `${s} seconds`;
  return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
}
/** 1:24, for the edge of a log. */
export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** What is happening, in a few words, for a line in a list. */
export function nowSay(n: Now): string {
  if (n.k === "picking") return "Picking who answers";
  if (n.k === "searching") return n.q ? `Searching “${n.q}”` : "Searching the web";
  if (n.k === "reading") return "Reading what came back";
  if (n.k === "answering") return "Writing the answer";
  if (n.k === "writing") return `${n.edit ? "Editing" : "Writing"} ${n.path || "a file"}`;
  if (n.k === "running") return n.of ? `Testing it, step ${Math.max(1, n.n)} of ${n.of}` : "Starting the app";
  return "Thinking";
}
