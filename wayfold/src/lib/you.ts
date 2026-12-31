"use client";

import { noMarks } from "./work";

// Your notes about yourself. They stay in this browser and go along with every message.

const KEY = "wf_you_v1";
export const NOTES_MAX = 2000;

export type You = { name?: string; notes: string; at?: number }; // no name yet: use the one the server suggests. at: when you last changed it

export function loadYou(): You {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<You> | null;
    return { name: typeof v?.name === "string" ? v.name : undefined, notes: typeof v?.notes === "string" ? v.notes : "", at: typeof v?.at === "number" ? v.at : undefined };
  } catch {
    return { notes: "" };
  }
}

/** False when the browser wouldn't save it. */
export function saveYou(you: You): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(you));
    return true;
  } catch {
    return false;
  }
}

/** Two devices' notes in one: every line from both, as far as there's room. For when a device starts syncing. */
export function joinNotes(a: You, b: You): You {
  let out: You = { ...a, name: a.name ?? b.name };
  for (const line of b.notes.split("\n")) out = withNote(out, line) ?? out;
  return out;
}

/** Add a line, or null when there isn't room or it's there already. */
export function withNote(you: You, note: string): You | null {
  const line = note.trim();
  if (!line || you.notes.split("\n").includes(line)) return null;
  const notes = [you.notes.trimEnd(), line].filter(Boolean).join("\n");
  return notes.length > NOTES_MAX ? null : { ...you, notes };
}

const OPEN = "<remember>";

/**
 * When you ask for something to be remembered something, the reply ends with <remember>…</remember>.
 * Take it out of what's shown, even while it is only half written.
 */
export function splitRemember(text: string): { text: string; remember?: string } {
  const at = text.lastIndexOf(OPEN);
  if (at >= 0) {
    const [note, rest] = text.slice(at + OPEN.length).split("</remember>");
    if (rest !== undefined && rest.trim()) return { text }; // in the middle of an answer: not for us
    return { text: text.slice(0, at).trimEnd(), remember: rest === undefined ? undefined : noMarks(note).trim().slice(0, 300) || undefined };
  }
  for (let n = Math.min(OPEN.length - 1, text.length); n > 0; n--) if (text.endsWith(OPEN.slice(0, n))) return { text: text.slice(0, -n) };
  return { text };
}
