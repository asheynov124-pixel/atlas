import { useEffect, useRef, useState } from "react";
import { AGENTS, type AgentId } from "@/lib/crew";
import { gist } from "@/lib/front";
import { plain } from "@/lib/lists";
import type { CouncilPart, Msg } from "@/lib/store";
import { Glyph } from "./Figures";
import { useLegs } from "./Leaves";
import { Markdown } from "./Markdown";

const stateOf = (p: CouncilPart, streaming?: boolean) => (!p.done ? "Answering…" : p.error ? "Didn't answer" : !streaming && p.cost === undefined ? "Unfinished" : AGENTS[p.agentId].role); // a finished answer always has a cost, even if it is 0

/** Three takes as one strip: the line runs through all three people, and becomes the edge of the verdict. */
export function Takes({ m, council }: { m: Msg; council: CouncilPart[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlySet<AgentId>>();
  const { verdict } = m;
  const settled = !!verdict?.content;
  // Each answer is there to read as it arrives. Once there's a verdict they fold away, unless you've chosen
  // or you're in the middle of reading one.
  const [reading, setReading] = useState(false);
  const live = !!m.streaming && !settled;
  useEffect(() => {
    const strip = ref.current?.querySelector(".three");
    if (!live || !strip) return;
    const watch = new IntersectionObserver(([e]) => setReading(!e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root: strip.closest(".scroll") });
    watch.observe(strip);
    return () => watch.disconnect();
  }, [live]);
  const open = opened ?? new Set(settled && !reading ? [] : council.map((p) => p.agentId));
  const legs = useLegs(ref, `${council.map((p) => p.agentId)}:${[...open]}:${!!verdict}`, open.size ? undefined : ".verdict");
  const [call, ...more] = (verdict?.content ?? "").split("\n");
  const why = more.join("\n").trim();
  function toggle(id: AgentId) {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpened(next);
  }
  return (
    <div ref={ref} className="takes">
      <ul className="three">
        {council.map((p) => (
          <li key={p.agentId} className={`c-${p.agentId}`}>
            <span className="bg" aria-hidden="true" />
            <button onClick={() => toggle(p.agentId)} aria-expanded={open.has(p.agentId)} aria-controls={`${m.id}-${p.agentId}`}>
              <Glyph who={p.agentId} className={p.done ? "" : "thinking"} />
              <span>
                <b>{AGENTS[p.agentId].name}</b>
                <small>{stateOf(p, m.streaming)}</small>
                {!open.has(p.agentId) && p.content && <em aria-hidden="true">{gist(p.content, 90)}</em>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className={`answers${open.size > 1 ? " many" : ""}`}>
        {council.map((p, i) => (
          <section key={p.agentId} id={`${m.id}-${p.agentId}`} className={`answer c-${p.agentId}`} hidden={!open.has(p.agentId)} aria-label={`${AGENTS[p.agentId].name}’s take`} style={{ "--col": i + 1 } as React.CSSProperties}>
            <h4>{AGENTS[p.agentId].name}</h4>
            {p.error ? (
              <div className="err">{p.error}</div>
            ) : (
              <div className="prose">
                <Markdown text={p.content} />
                {!p.done && <span className="caret" />}
              </div>
            )}
            {p.note && <div className="note">{p.note}</div>}
            {!m.streaming && p.cost === undefined && <div className="note">Unfinished.</div>}
          </section>
        ))}
      </div>
      {verdict && (
        <section className="verdict">
          {verdict.content ? (
            <>
              <h4>{plain(call)}</h4>
              {why && (
                <div className="prose">
                  <Markdown text={why} />
                </div>
              )}
              {(verdict.note || (!m.streaming && verdict.cost === undefined)) && <div className="note">{verdict.note ?? "Unfinished."}</div>}
            </>
          ) : verdict.error ? (
            <p>The verdict didn&apos;t come through: {verdict.error}</p>
          ) : !m.streaming ? (
            <p>The verdict was cut off before it arrived.</p>
          ) : (
            <p>Weighing the three…</p>
          )}
        </section>
      )}
      {legs}
    </div>
  );
}
