"use client";

import { memo, useRef, useState, type ReactNode } from "react";
import type { FileRef } from "@/lib/files";
import type { Msg } from "@/lib/store";
import { FileCard } from "./Files";
import { I, Icon } from "./Figures";

const LONG = 420;

/** Your words, with the ones that decided who answered marked. */
function marked(text: string, marks: Msg["marks"]): ReactNode {
  if (!marks?.length) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (a < at || b > text.length) continue;
    out.push(text.slice(at, a), <mark key={a}>{text.slice(a, b)}</mark>);
    at = b;
  }
  return [...out, text.slice(at)];
}

/** For a box that opens with words in it: the cursor goes after them, not before. */
export const atEnd = (el: HTMLTextAreaElement | null) => el?.setSelectionRange(el.value.length, el.value.length);

/** Changes you haven't sent, by message or kept question, so looking at another page doesn't lose them. */
export const unsaved = new Map<string, string>();
export const keepEdit = (id: string, text: string | undefined, was: string) => void (text !== undefined && text !== was ? unsaved.set(id, text) : unsaved.delete(id));

/** Something you said, with what you attached, set as large as its length allows. The pencil lets you change it and ask again. */
export const Question = memo(function Question({ m, first, busy, onEdit, onPicture }: { m: Msg; first?: boolean; busy: boolean; onEdit?: (id: string, text: string) => boolean; onPicture: (f: FileRef) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const pencil = useRef<HTMLButtonElement>(null);
  const leave = (keep?: string) => {
    keepEdit(m.id, keep, m.content); // left with Escape: the pencil brings it back
    setText(null);
    requestAnimationFrame(() => pencil.current?.focus({ preventScroll: true }));
  };
  if (text !== null && onEdit) {
    const ready = !busy && (!!text.trim() || !!m.files?.length);
    return (
      <form
        className="q-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          if (!onEdit(m.id, text.trim())) return; // over today's limit, say: your change stays where it is
          unsaved.delete(m.id);
          setText(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") leave(text);
          else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) e.currentTarget.requestSubmit();
        }}
      >
        <textarea ref={atEnd} value={text} onChange={(e) => (setText(e.target.value), keepEdit(m.id, e.target.value, m.content))} rows={Math.min(8, text.split("\n").length + 1)} aria-label="Change your message" autoFocus />
        <div className="kept-row">
          <button className="btn go" type="submit" disabled={!ready}>
            Ask again
          </button>
          <button className="btn" type="button" onClick={() => leave()}>
            Cancel
          </button>
        </div>
      </form>
    );
  }
  const n = m.content.length;
  const long = n > LONG || m.content.split("\n").length > 9;
  const size = n <= 34 && first ? "l" : n <= 90 && first ? "m" : n <= 160 ? "s" : "xs";
  return (
    <div className="mine">
      <div className="said">
        {m.files?.map((f) => (
          <FileCard key={f.id} f={f} onOpen={() => onPicture(f)} />
        ))}
        {long && <h2 className="sr">You asked</h2>}
        {m.content &&
          (long ? (
            <div className={`q ${size}${all ? "" : " cut"}`}>{m.content}</div>
          ) : (
            <h2 className={`q ${size}`} aria-label={`You asked: ${m.content}`}>
              {marked(m.content, m.marks)}
            </h2>
          ))}
        {long && (
          <button className="txt" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? "Show less" : "Show all of it"}
          </button>
        )}
      </div>
      {onEdit && (
        <button ref={pencil} className="ib" onClick={() => setText(unsaved.get(m.id) ?? m.content)} disabled={busy} aria-label="Change this message">
          <Icon d={I.pencil} size={17} />
        </button>
      )}
    </div>
  );
});
