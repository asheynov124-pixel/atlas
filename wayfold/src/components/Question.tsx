"use client";

import { memo, useRef, useState } from "react";
import type { FileRef } from "@/lib/files";
import type { Msg } from "@/lib/store";
import { FileCard } from "./Files";
import { I, Icon } from "./Figures";

const LONG = 420;
const FEW = 4; // files

/** For a box that opens with words in it: the cursor goes after them, not before. */
export const atEnd = (el: HTMLTextAreaElement | null) => el?.setSelectionRange(el.value.length, el.value.length);

/** Changes you haven't sent, by message or kept question, so looking at another page doesn't lose them. */
export const unsaved = new Map<string, string>();
export const keepEdit = (id: string, text: string | undefined, was: string) => void (text !== undefined && text !== was ? unsaved.set(id, text) : unsaved.delete(id));

/** Something you said, with what you attached. The pencil lets you change it and ask again. */
export const Question = memo(function Question({ m, busy, onEdit, onPicture }: { m: Msg; busy: boolean; onEdit?: (id: string, text: string) => boolean; onPicture: (f: FileRef) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const pencil = useRef<HTMLButtonElement>(null);
  const leave = (keep?: string) => {
    keepEdit(m.id, keep, m.content); // left with Escape: the pencil brings it back
    setText(null);
    requestAnimationFrame(() => pencil.current?.focus({ preventScroll: true }));
  };
  const files = m.files ?? [];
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
        {files.length > 0 && (
          <div className="asked-files">
            {files.map((f) => (
              <FileCard key={f.id} f={f} onOpen={() => onPicture(f)} />
            ))}
          </div>
        )}
        <textarea ref={atEnd} value={text} onChange={(e) => (setText(e.target.value), keepEdit(m.id, e.target.value, m.content))} rows={Math.min(10, text.split("\n").length + Math.floor(text.length / 60) + 1)} aria-label="Change your message" autoFocus />
        <div className="acts">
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
  const many = files.length > FEW;
  const long = m.content.length > LONG || m.content.split("\n").length > 9;
  const whole = (long || many) && (
    <button className="txt" onClick={() => setAll(!all)} aria-expanded={all}>
      {all ? "Show less" : !many ? "Show all of it" : long ? `Show all of it, and all ${files.length} files` : `Show all ${files.length} files`}
    </button>
  );
  return (
    <div className="asked">
      {files.length > 0 && (
        <div className="asked-files">
          {(all ? files : files.slice(0, FEW)).map((f) => (
            <FileCard key={f.id} f={f} onOpen={() => onPicture(f)} />
          ))}
        </div>
      )}
      {long && <h2 className="sr">You asked</h2>}
      {onEdit && (
        <button ref={pencil} className="ib" onClick={() => setText(unsaved.get(m.id) ?? m.content)} disabled={busy} aria-label="Change this message" title="Change this message">
          <Icon d={I.pencil} size={16} />
        </button>
      )}
      {m.content ? (
        <div className="bubble">
          {long ? (
            <div className={`q long${all ? "" : " cut"}`}>{m.content}</div>
          ) : (
            <h2 className={`q${m.content.length > 150 ? " full" : ""}`} aria-label={`You asked: ${m.content}`}>
              {m.content}
            </h2>
          )}
          {whole}
        </div>
      ) : (
        whole
      )}
    </div>
  );
});
