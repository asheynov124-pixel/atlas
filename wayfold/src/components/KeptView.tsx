"use client";

import { useState } from "react";
import { sortKept, type Kept, type KeptUpdate } from "@/lib/kept";
import { Icon } from "./Glyphs";
import { Markdown, Sources } from "./Markdown";

export const BOOKMARK = "M7 4h10v16l-5-4-5 4z";

export type Checking = { id: string; status: string } | null;
export type CheckNote = { text: string; bad?: boolean };

function when(ms: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return `today at ${time}`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

function Update({ u }: { u: KeptUpdate }) {
  return (
    <div className={`kept-update ${u.verdict}`}>
      <div className="kept-when">
        <b>{u.verdict === "changed" ? "What changed" : "Minor news"}</b> · found {when(u.at)}
      </div>
      <div className="px-prose">
        <Markdown text={u.body} />
      </div>
      <Sources list={u.sources} label={u.cited ? "Sources" : "Pages it read"} />
    </div>
  );
}

function Card({
  k,
  checking,
  note,
  hasChat,
  onCheck,
  onStop,
  onEdit,
  onRemove,
  onOpenChat,
}: {
  k: Kept;
  checking: Checking;
  note?: CheckNote;
  hasChat: boolean;
  onCheck: () => void;
  onStop: () => void;
  onEdit: (q: string) => void;
  onRemove: () => void;
  onOpenChat: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const mine = checking?.id === k.id;
  const latest = k.updates.find((u) => u.verdict === "changed");
  const older = k.updates.filter((u) => u !== latest);

  return (
    <article className="px-card kept-card">
      {editing === null ? (
        <h2 className="px-h3">{k.question}</h2>
      ) : (
        <form
          className="kept-edit"
          onSubmit={(e) => {
            e.preventDefault();
            if (editing.trim()) onEdit(editing.trim());
            setEditing(null);
          }}
        >
          <textarea value={editing} onChange={(e) => setEditing(e.target.value)} rows={3} aria-label="Question to follow" autoFocus />
          <div className="kept-row">
            <button className="px-btn pri" type="submit" disabled={!editing.trim()}>
              Save
            </button>
            <button className="px-btn" type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {k.earlier && k.earlier.length > 0 && <div className="kept-when kept-earlier">Asked after: “{k.earlier[k.earlier.length - 1]}”</div>}
      <div className="kept-when">
        Kept {when(k.keptAt)} · {k.checkedAt ? `last checked ${when(k.checkedAt)}` : "not checked yet"}
      </div>

      {latest && <Update u={latest} />}

      <div className="kept-row">
        {mine ? (
          <>
            <span className="kept-status" role="status">
              {checking.status}…
            </span>
            <button className="px-btn" onClick={onStop}>
              Stop
            </button>
          </>
        ) : (
          <button className="px-btn pri" onClick={onCheck} disabled={!!checking || editing !== null}>
            Check for changes
          </button>
        )}
        <button className="px-btn ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Hide details" : "Details"}
        </button>
      </div>
      {note && !mine && (
        <div className={note.bad ? "err" : "kept-ok"} role="status">
          {note.text}
        </div>
      )}

      {open && (
        <div className="kept-details">
          {older.map((u) => (
            <Update key={u.id} u={u} />
          ))}
          <div>
            <div className="kept-when">
              <b>Original answer</b> · {when(k.answeredAt)}
            </div>
            <div className="px-prose">
              <Markdown text={k.answer} />
            </div>
            <Sources list={k.sources} />
          </div>
          <div className="kept-row">
            <button className="px-btn" onClick={() => setEditing(k.question)} disabled={mine}>
              Edit question
            </button>
            {hasChat && (
              <button className="px-btn" onClick={onOpenChat}>
                Open chat
              </button>
            )}
            <button className="px-btn" onClick={onRemove} disabled={mine}>
              Stop following
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export function KeptView(props: {
  kept: Kept[];
  checking: Checking;
  notes: Record<string, CheckNote>;
  chatIds: Set<string>;
  storageFull: boolean;
  onCheck: (k: Kept) => void;
  onStop: () => void;
  onEdit: (id: string, q: string) => void;
  onRemove: (id: string) => void;
  onOpenChat: (id: string) => void;
}) {
  return (
    <div className="thread kept">
      <div>
        <h1 className="px-h1">Kept questions</h1>
        <p className="px-small kept-intro">
          Tap Check for changes to search again. Each check uses portal fluid, about like asking a Research question. For news and general topics only: no
          client names or facts. Saved on this device.
        </p>
      </div>
      {props.storageFull && <div className="err">This device&apos;s storage for Wayfold is full, so new changes here won&apos;t be saved. Delete some old chats to make room.</div>}
      {props.kept.length === 0 && (
        <div className="px-card kept-card">
          <p className="px-body">Nothing kept yet. Ask Dr. Voss (Research) a question, then tap Keep under the answer.</p>
        </div>
      )}
      {sortKept(props.kept).map((k) => (
        <Card
          key={k.id}
          k={k}
          checking={props.checking}
          note={props.notes[k.id]}
          hasChat={props.chatIds.has(k.chatId)}
          onCheck={() => props.onCheck(k)}
          onStop={props.onStop}
          onEdit={(q) => props.onEdit(k.id, q)}
          onRemove={() => props.onRemove(k.id)}
          onOpenChat={() => props.onOpenChat(k.chatId)}
        />
      ))}
    </div>
  );
}
