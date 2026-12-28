"use client";

import { memo, useDeferredValue, useMemo, useState } from "react";
import { faceName, faceOf } from "@/lib/front";
import { findChats, groupChats, whenShort } from "@/lib/lists";
import { useNowSay } from "@/lib/now";
import type { Chat } from "@/lib/store";
import { nowSay } from "@/lib/work";
import { Figure, Glyph, I, Icon } from "./Figures";

const underWay = (c: Chat) => ["going", "paused"].includes(c.messages.findLast((m) => !m.old)?.trip?.state ?? "");

function ChatRow({ c, on, live, snippet, onOpen, onMenu }: { c: Chat; on: boolean; live: boolean; snippet: string; onOpen: (id: string) => void; onMenu: (id: string) => void }) {
  const face = faceOf(c);
  const doing = useNowSay(c.id, nowSay);
  const tells = live || (face === "trip" && c.messages.at(-1)?.trip?.state !== "done"); // what it's doing, or where the trip is
  return (
    <div className={`chatrow c-${face}${tells ? " tells" : ""}${on ? " on" : ""}`}>
      <button className="open" onClick={() => onOpen(c.id)} aria-current={on ? "page" : undefined}>
        <span className="phone-only">
          <Figure who={face} size={36} />
        </span>
        <span className="wide-only">
          <Glyph who={face} size={20} />
        </span>
        <span className="row-text">
          <b>{c.title}</b>
          {faceName(face) && <span className="sr wide-only">, {faceName(face)}</span>}
          <small>
            {doing ? (
              doing
            ) : (
              <>
                {faceName(face) && !tells && <i>{faceName(face)}. </i>}
                {c.dim > 1 && <i>Copy {c.dim}. </i>}
                {snippet}
              </>
            )}
          </small>
        </span>
        {live ? <span className="ring" role="img" aria-label="Working" /> : <time>{whenShort(c.updatedAt)}</time>}
      </button>
      <button className="ib" aria-label={`Options for ${c.title}`} onClick={() => onMenu(c.id)}>
        <Icon d={I.more} />
      </button>
    </div>
  );
}

/** Every chat, with search. The ones at work come first. */
export const ChatList = memo(function ChatList({ chats, running, activeId, also = "", ready, onOpen, onMenu }: { chats: Chat[]; running: ReadonlySet<string>; activeId?: string; also?: string; ready: boolean; onOpen: (id: string) => void; onMenu: (id: string) => void }) {
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed);
  const { groups, snippets } = useMemo(() => {
    const hits = findChats(chats, query);
    const all = hits.map((h) => h.chat);
    const live = query.trim() ? [] : all.filter((c) => running.has(c.id) || underWay(c)).sort((a, b) => a.createdAt - b.createdAt); // an order that holds still while they work
    return { groups: [...(live.length ? [{ name: "Working now", chats: live }] : []), ...groupChats(all.filter((c) => !live.includes(c)))], snippets: new Map(hits.map((h) => [h.chat.id, h.snippet])) };
  }, [chats, query, running]);
  const open = also.split(" ");

  return (
    <>
      <label className="find">
        <Icon d={I.search} size={18} />
        <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search every chat" aria-label="Search every chat" enterKeyHint="search" />
      </label>
      <div className="chats">
        {/* Always here: a screen reader only speaks up when words change inside something it already knew. */}
        <div role="status">{ready && !groups.length && query.trim() && <p className="quiet-note">No chat mentions “{query.trim()}”.</p>}</div>
        {ready && !groups.length && !query.trim() && <p className="quiet-note">Your chats will show up here.</p>}
        {groups.map((g) => (
          <section key={g.name}>
            <h2 className="cap">{g.name}</h2>
            {g.chats.map((c) => (
              <ChatRow key={c.id} c={c} on={c.id === activeId || open.includes(c.id)} live={running.has(c.id) || c.messages.at(-1)?.trip?.state === "going"} snippet={snippets.get(c.id) ?? ""} onOpen={onOpen} onMenu={onMenu} />
            ))}
          </section>
        ))}
      </div>
    </>
  );
});
