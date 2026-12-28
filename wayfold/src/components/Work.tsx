"use client";

import { memo, useEffect, useState, type ReactNode } from "react";
import { useNow } from "@/lib/now";
import type { Msg } from "@/lib/store";
import { clock, exact, lasted, type AppFile, type Did, type Page } from "@/lib/work";
import { doing, isChange, kindOf, lastLine, linesOf, nowLine, partOf, sumUp, thoughtFor, triedSay, type Fix } from "@/lib/work-log";
import { I, Icon } from "./Figures";
import { hostOf, Markdown } from "./Markdown";

const Path = ({ children }: { children: string }) => <code>{children}</code>;
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export const Pages = ({ list }: { list: Page[] }) => (
  <ul className="pages">
    {list.map((p) => (
      <li key={p.url} className="arrive">
        <a href={p.url} target="_blank" rel="noreferrer">
          <span>{p.title || hostOf(p.url)}</span> <small>{hostOf(p.url)}</small>
        </a>
      </li>
    ))}
  </ul>
);

/** What a search brought back. Only the first few pages are saved, so it says when there were more. */
const Found = ({ found, pages }: { found: number; pages: Page[] }) => (
  <>
    <Pages list={pages} />
    {found > pages.length && <p className="fine">The first {pages.length} of {found}</p>}
  </>
);

/** One line of the log: when, whether it worked, what, and what came of it. With `more` it opens. */
function Line({ at, icon = I.check, tone, side, small, more, shown, children }: { at: number; icon?: string; tone?: "bad" | "good" | "off"; side?: ReactNode; small?: ReactNode; more?: ReactNode; shown?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const inside = (
    <>
      <time>{clock(at)}</time>
      <Icon d={icon} size={16} />
      <span className="step-what">
        {children}
        {more && <Icon d={I.down} size={14} />}
        {small && <small>{small}</small>}
      </span>
      {side && <span className="step-side">{side}</span>}
    </>
  );
  return (
    <li className={`arrive${tone ? ` ${tone}` : ""}`}>
      {more ? (
        <button className="step" onClick={() => setOpen(!open)} aria-expanded={open}>
          {inside}
        </button>
      ) : (
        <div className="step">{inside}</div>
      )}
      {shown && <div className="step-more">{shown}</div>}
      {more && open && <div className="step-more">{more}</div>}
    </li>
  );
}

const Count = ({ add, del }: { add: number; del: number }) => (
  <span title={`${count(add, "line")} added, ${del} taken out`}>
    <span aria-hidden="true">{`+${add} −${del}`}</span>
    <span className="sr">{`${count(add, "line")} added, ${del} taken out`}</span>
  </span>
);

/** A few of the lines that changed, taken out and put in. */
const Diff = ({ text }: { text: string }) => (
  <pre className="diff">
    {text.split("\n").map((l, i) => (
      <code key={i} className={l[0] === "+" ? "add" : l[0] === "-" ? "del" : undefined}>
        {`${l[0] === "-" ? "−" : l[0] || " "} ${l.slice(1)}`}
      </code>
    ))}
  </pre>
);

/** What one step did. `names` are the files of the app. `fix` is the block it belongs to, when it follows a problem. */
function Step({ d, names, fix, i = 0 }: { d: Did; names: ReadonlySet<string>; fix?: Fix; i?: number }) {
  const at = d.at;
  const broken = "bad" in d && d.bad ? { small: "There’s a mistake in it, so it can’t run yet.", more: <pre className="said">{d.bad}</pre> } : {};
  switch (d.k) {
    case "thought":
      return (
        <Line at={at} side={lasted(d.ms)}>
          <b>Thought</b>
        </Line>
      );
    case "said":
      return (
        <li className="arrive prose">
          <Markdown text={d.text} />
        </li>
      );
    case "search":
      return (
        <Line at={at} side={d.found ? `${d.found} found` : "nothing found"} more={d.pages.length > 0 && <Found {...d} />}>
          <b>Searched</b> {d.q ? `“${d.q}”` : "the web"}
        </Line>
      );
    case "wrote":
      return (
        <Line at={at} side={count(d.lines, "line")} {...broken}>
          <b>Wrote {partOf(d.path, names)}</b> <Path>{d.path}</Path>
        </Line>
      );
    case "edited": {
      const diff = d.diff && <Diff text={d.diff} />;
      return (
        <Line at={at} side={<Count add={d.add} del={d.del} />} {...(fix ? { shown: diff } : { more: diff })} {...broken}>
          <b>Changed {partOf(d.path, names)}</b> <Path>{d.path}</Path>
        </Line>
      );
    }
    case "missed":
      return (
        <Line at={at} icon={I.close} tone="off">
          A change to <Path>{d.path}</Path> didn’t go in, so the file is as it was
        </Line>
      );
    case "read":
      return (
        <Line at={at}>
          <b>Read</b> <Path>{d.path}</Path>
          {d.version ? ` from version ${d.version}` : ""}
        </Line>
      );
    case "ran": {
      const tried = triedSay(d.tried);
      const mended = fix?.steps.some(isChange); // or only the test was wrong
      if (d.ok)
        return (
          <Line at={at} tone={mended ? "good" : undefined} side={!mended && "works"} small={tried}>
            <b>{mended ? "Ran it again, and it works" : "Ran it"}</b>
          </Line>
        );
      const before = fix?.steps.slice(0, i).findLast((x) => x.k === "ran");
      const again = before?.k === "ran" && (before.problem === d.problem ? "The problem is still there" : "Found another problem");
      return (
        <Line at={at} icon={I.warn} tone="bad" shown={d.detail && exact(d.detail) && <Detail text={d.detail} />}>
          <b>{again || "Found a problem"}</b>
          <span>{d.problem || "It didn’t work as it should."}</span>
        </Line>
      );
    }
  }
}

/** The error as the browser put it, for whoever wants it. */
function Detail({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="txt" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Hide the exact error" : "The exact error"}
      </button>
      {open && <pre className="said">{text}</pre>}
    </>
  );
}

const Log = memo(function Log({ did, files = [], live }: { did: Did[]; files?: AppFile[]; live: boolean }) {
  const names = new Set([...files, ...did].flatMap((x) => ("path" in x ? [x.path] : [])));
  return (
    <ol className="log">
      {linesOf(did).map((l, i) =>
        l.k !== "fix" ? (
          <Step key={i} d={l} names={names} />
        ) : (
          <li key={i}>
            <ol className="fix">
              {l.steps.map((d, j) => (
                <Step key={j} d={d} names={names} fix={l} i={j} />
              ))}
              {!l.ok && !live && (
                <li className="left">{l.steps.at(-1)?.k === "ran" ? "It stopped here, so this isn’t fixed." : "It wasn’t run again after this, so the problem may still be there."}</li>
              )}
            </ol>
          </li>
        ),
      )}
    </ol>
  );
});

/**
 * The work behind a reply. It's open while it happens, and folds into one line once the answer starts, or for something
 * being built, once it's done. What you open or close yourself stays that way, and so does a log you're in the middle of.
 */
export function Work({ m }: { m: Msg }) {
  const [chosen, setChosen] = useState<boolean>();
  const [used, setUsed] = useState(false); // you opened something in it as it went by
  const [thinking, setThinking] = useState(false);
  const kind = kindOf(m);
  if (!kind) return null;
  const did = m.did ?? [];
  const live = !!m.streaming;
  const building = did.some((d) => d.k !== "thought" && d.k !== "said" && d.k !== "search");
  const following = live && (!m.content || building);
  const open = chosen ?? (following || used);
  const thought = m.thinking && (
    <div className="thought">
      <Markdown text={m.thinking} />
    </div>
  );
  const summary = kind === "work" ? sumUp(did) : "";
  const unfixed = !live && linesOf(did).some((l) => l.k === "fix" && !l.ok);
  return (
    <div className="work">
      {(!following || chosen !== undefined) && (
        <button className={`work-line${unfixed ? " unfixed" : ""}`} onClick={() => setChosen(!open)} aria-expanded={open}>
          <Icon d={kind !== "work" ? I.brain : unfixed ? I.warn : I.check} size={18} />
          <span>
            {kind === "old" ? (
              <b>{open ? "Hide thinking" : "Show thinking"}</b>
            ) : kind === "thought" ? (
              <b>Thought for {lasted(thoughtFor(did))}</b>
            ) : (
              <>
                {!live && m.took !== undefined && <b>Worked for {lasted(m.took)}. </b>}
                <span>{summary}</span>
              </>
            )}
          </span>
          <Icon d={I.down} size={16} />
        </button>
      )}
      {open && kind !== "work" && thought}
      {open && kind === "work" && (
        <>
          <div onClick={() => live && setUsed(true)} onFocus={() => live && setUsed(true)}>
            <Log did={did} files={m.build?.files} live={live} />
          </div>
          {thought && !live && (
            <button className="txt" onClick={() => setThinking(!thinking)} aria-expanded={thinking}>
              {thinking ? "Hide its thinking" : "Show its thinking"}
            </button>
          )}
          {thinking && !live && thought}
        </>
      )}
    </div>
  );
}

/** Draws again every second, for something that counts. */
function useSeconds() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
}

/** The step under way. It keeps its height whatever it says, so nothing under or over it moves. */
export function NowStep({ m, chatId }: { m: Msg; chatId?: string }) {
  const e = useNow(chatId);
  useSeconds();
  const now = e?.msgId === m.id ? e.now : undefined;
  if (m.content && (!now || now.k === "answering")) return null; // the words speak for themselves
  const line = now && !m.status ? nowLine(now) : { verb: m.status || "Thinking" }; // a job being planned says so itself
  const small = line.small ?? (!now || now.k === "thinking" ? m.thinking && lastLine(m.thinking) : "");
  return (
    <div className="step now">
      <time>{e && now ? clock(Date.now() - e.since) : ""}</time>
      <span className="ring" />
      <span className="step-what">
        <b>{line.verb}</b> {line.path ? <Path>{line.path}</Path> : line.about}
        <small>
          <span>{small}</span>
        </small>
      </span>
      {line.side && <span className="step-side">{line.side}</span>}
    </div>
  );
}

/** Beside the name while it works: one word, and how long it has been. */
export function Doing({ m, chatId }: { m: Msg; chatId?: string }) {
  const e = useNow(chatId);
  const mine = e?.msgId === m.id ? e : undefined;
  useSeconds();
  return (
    <span className="by-time" role="timer">
      {m.status ? "Working" : doing(mine?.now)}
      {mine && (
        <>
          , <span className="num">{clock(Date.now() - mine.since)}</span>
        </>
      )}
    </span>
  );
}
