"use client";

import { memo, useDeferredValue, useMemo, useState } from "react";
import { faceName, faceOf } from "@/lib/front";
import { findChats, groupChats, whenShort } from "@/lib/lists";
import type { Chat } from "@/lib/store";
import { Figure, I, Icon } from "./Figures";

/** Every chat, with search. */
export const ChatList = memo(function ChatList({ chats, activeId, also = "", ready, onOpen, onMenu }: { chats: Chat[]; activeId?: string; also?: string; ready: boolean; onOpen: (id: string) => void; onMenu: (id: string) => void }) {
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed);
  const { groups, snippets } = useMemo(() => {
    const hits = findChats(chats, query);
    return { groups: groupChats(hits.map((h) => h.chat)), snippets: new Map(hits.map((h) => [h.chat.id, h.snippet])) };
  }, [chats, query]);

  return (
    <>
      <label className="find">
        <Icon d={I.search} size={18} />
        <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search every chat" aria-label="Search every chat" enterKeyHint="search" />
      </label>
      <div className="chats">
        {ready && !groups.length && <p className="quiet">{query.trim() ? `No chat mentions “${query.trim()}”.` : "Your chats will show up here."}</p>}
        {groups.map((g) => (
          <section key={g.name}>
            <h2 className="cap">{g.name}</h2>
            {g.chats.map((c) => {
              const face = faceOf(c);
              const tells = face === "trip" && c.messages.at(-1)?.trip?.state !== "done"; // where the trip is
              return (
              <div key={c.id} className={`chatrow c-${face}${tells ? " tells" : ""}${c.id === activeId || also.split(" ").includes(c.id) ? " on" : ""}`}>
                <button className="open" onClick={() => onOpen(c.id)} aria-current={c.id === activeId ? "page" : undefined}>
                  <Figure who={face} size={34} />
                  <span className="row-text">
                    <b>{c.title}</b>
                    {faceName(face) && <span className="sr wide-only">, {faceName(face)}</span>}
                    <small>
                      {faceName(face) && !tells && <i>{faceName(face)}. </i>}
                      {c.dim > 1 && <i>Road {c.dim}. </i>}
                      {snippets.get(c.id)}
                    </small>
                  </span>
                  <time>{whenShort(c.updatedAt)}</time>
                </button>
                <button className="ib" aria-label={`Options for ${c.title}`} onClick={() => onMenu(c.id)}>
                  <Icon d={I.more} />
                </button>
              </div>
              );
            })}
          </section>
        ))}
      </div>
    </>
  );
});
