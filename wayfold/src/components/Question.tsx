"use client";

import { memo, useState } from "react";
import type { FileRef } from "@/lib/files";
import type { Msg } from "@/lib/store";
import { FileCard } from "./Files";
import { I, Icon } from "./Figures";

/** Something you said, with what you attached. The pencil lets you change it and ask again. */
export const Question = memo(function Question({ m, busy, onEdit, onPicture }: { m: Msg; busy: boolean; onEdit?: (id: string, text: string) => void; onPicture: (f: FileRef) => void }) {
  const [text, setText] = useState<string | null>(null);
  if (text !== null && onEdit) {
    const ready = !busy && (!!text.trim() || !!m.files?.length);
    return (
      <form
        className="q-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          setText(null);
          onEdit(m.id, text.trim());
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(8, text.split("\n").length + 1)} aria-label="Change your message" autoFocus />
        <div className="kept-row">
          <button className="btn go" type="submit" disabled={!ready}>
            Ask again
          </button>
          <button className="btn" type="button" onClick={() => setText(null)}>
            Cancel
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className="mine">
      {onEdit && (
        <button className="ib" onClick={() => setText(m.content)} disabled={busy} aria-label="Change this message">
          <Icon d={I.pencil} size={17} />
        </button>
      )}
      <div className="said">
        {m.files?.map((f) => (
          <FileCard key={f.id} f={f} onOpen={() => onPicture(f)} />
        ))}
        {m.content && <div className="q">{m.content}</div>}
      </div>
    </div>
  );
});
