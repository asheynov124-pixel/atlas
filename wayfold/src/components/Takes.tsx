import { useEffect, useRef, useState } from "react";
import { AGENTS, type AgentId } from "@/lib/crew";
import { gist } from "@/lib/front";
import { plain } from "@/lib/lists";
import type { CouncilPart, Msg } from "@/lib/store";
import { Figure, I, Icon } from "./Figures";
import { Markdown } from "./Markdown";

const cutOff = (p: CouncilPart, streaming?: boolean) => !streaming && !p.error && p.cost === undefined; // a finished answer always has a cost, even if it is 0
const SHORT = 420; // fits a card as it is

/** Three answers side by side, and under them the one call made from all three. */
export function Takes({ m, council, wide }: { m: Msg; council: CouncilPart[]; wide: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlySet<AgentId>>();
  const { verdict } = m;
  const settled = !!verdict?.content;
  // Each answer is there to read as it arrives. Once there's a verdict they fold away, unless you've chosen
  // or you're in the middle of reading one.
  const [reading, setReading] = useState(false);
  const live = !!m.streaming && !settled;
  useEffect(() => {
    const top = ref.current?.querySelector(".takes-say");
    if (!live || !top) return;
    const watch = new IntersectionObserver(([e]) => setReading(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root: top.closest(".scroll") });
    watch.observe(top);
    return () => watch.disconnect();
  }, [live]);
  const open = opened ?? new Set(settled && !reading ? [] : council.map((p) => p.agentId));
  const [call, ...more] = (verdict?.content ?? "").trimStart().split("\n");
  const why = more.join("\n").trim();
  function toggle(id: AgentId) {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpened(next);
  }
  return (
    <div ref={ref} className="takes">
      <p className="takes-say">None of them saw the others’ answers.</p>
      <ul className="three">
        {council.map((p) => {
          const { name } = AGENTS[p.agentId];
          const id = `${m.id}-${p.agentId}`;
          const on = open.has(p.agentId);
          const answering = !p.done && !!m.streaming;
          const by = (
            <>
              <Figure who={p.agentId} />
              <span className="by-name">
                <b>{name}</b>
                <small>{answering ? "Answering" : p.error ? "Didn’t answer" : cutOff(p, m.streaming) && !on ? "Unfinished" : AGENTS[p.agentId].role}</small>
              </span>
              {answering && <span className="ring" />}
            </>
          );
          const folds = !wide || p.content.length > SHORT; // side by side, a long one is cut instead of hidden
          return (
            <li key={p.agentId} className={`c-${p.agentId}`}>
              {folds ? (
                <button className="by" onClick={() => toggle(p.agentId)} aria-expanded={on} aria-controls={id}>
                  {by}
                  <Icon d={I.down} size={18} />
                </button>
              ) : (
                <div className="by">{by}</div>
              )}
              {!wide && !on && p.content && <p className="gist">{gist(p.content, 90)}</p>}
              <section id={id} className={`answer${folds && !on ? " cut" : ""}`} hidden={!wide && !on} aria-label={`${name}’s take`}>
                {p.error ? (
                  <div className="err">{p.error}</div>
                ) : (
                  <div className={`prose${answering ? " writing" : ""}`}>
                    <Markdown text={p.content} />
                  </div>
                )}
                {p.note && <div className="note">{p.note}</div>}
                {cutOff(p, m.streaming) && <div className="note">Unfinished.</div>}
              </section>
            </li>
          );
        })}
      </ul>
      {verdict && (
        <section className="verdict" aria-label="The verdict">
          <p className="verdict-top">The verdict</p>
          {verdict.content ? (
            <>
              <h4 className={call.length > 110 ? "long" : undefined}>{plain(call)}</h4>
              {why && (
                <div className={`prose${verdict.done ? "" : " writing"}`}>
                  <Markdown text={why} />
                </div>
              )}
              {(verdict.note || (!m.streaming && verdict.cost === undefined)) && <div className="note">{verdict.note ?? "Unfinished."}</div>}
            </>
          ) : verdict.error ? (
            <p>The verdict didn’t come through: {verdict.error}</p>
          ) : !m.streaming ? (
            <p>The verdict was cut off before it arrived.</p>
          ) : (
            <p className="weighing">
              <span className="ring" />
              Weighing the three answers
            </p>
          )}
        </section>
      )}
    </div>
  );
}
