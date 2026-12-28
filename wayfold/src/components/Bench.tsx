"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isWeb, onePage, plainly } from "@/lib/apps";
import { setRoom, useKept } from "@/lib/build-run";
import { changes, linesOf, marks } from "@/lib/diff";
import { ago } from "@/lib/front";
import { highlight, highlightLines, langOf, type Bit } from "@/lib/highlight";
import { useNow, useNowSay } from "@/lib/now";
import { nowSay, type AppFile, type Now } from "@/lib/work";
import { AppView, NO_ROOM, TOO_MUCH } from "./AppView";
import { I, Icon } from "./Figures";
import { Row, Sheet } from "./Sheet";

export type Version = { id: string; n: number; at?: number; rough?: boolean; files: AppFile[]; title: string; asked?: string }; // asked: your message that led to it
type Look = "app" | "code" | "changes";
const count = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;
const changed = (add: number, del: number) => (add === del ? `${count(add)} changed` : !del ? `${count(add)} added` : !add ? `${count(del)} taken out` : `${count(add)} added, ${del} taken out`);

// What is open in the workspace on the page now. Turning a tablet moves it from under the answer to beside the chat, and this goes along.
let onPage: { store: string; inline: boolean; picked?: Look; path: string; full: boolean } | undefined;

/** The workspace: the app this chat has made, its code, and Chassis working on it. Beside the chat, or `inline` under an answer. */
export function Bench({ chatId, making, versions, at, store, inline, busy, onAt, onFix, onSave, onSay, onClose }: { chatId: string; making?: { id: string; files: AppFile[] }; versions: Version[]; at: number; store: string; inline: boolean; busy: boolean; onAt: (n: number) => void; onFix: (problem: string) => void; onSave: (file: File) => void; onSay: (text: string) => void; onClose: () => void }) {
  const root = useRef<HTMLElement>(null);
  const cursor = useRef<Element>(undefined); // what has it in here
  const [was] = useState(() => (onPage?.store === store && onPage.inline !== inline ? onPage : undefined));
  const [picked, setPicked] = useState(was?.picked);
  const [path, setPath] = useState(was?.path ?? ""); // the file open under Code
  const [ran, setRan] = useState({ id: "", round: 0, problem: "" }); // the app in view: how often it was restarted, and what went wrong
  const [backIn, setBackIn] = useState(""); // where only one fits: you chose the version you had over the work in this answer
  const [full, setFull] = useState(was?.full ?? false);
  const [menu, setMenu] = useState<"versions" | "more">();
  const back = !!making && backIn === making.id;
  const tested = !!useKept(chatId); // the last test is over, and its app still in view
  const testing = !!useNowSay(chatId, (n) => (n.k === "running" ? "yes" : "")) || tested;
  const leave = useFull(root, full, () => (setFull(false), setMenu(undefined)));
  useLayoutEffect(() => {
    onPage = { store, inline, picked, path, full };
    return () => void (onPage = undefined);
  });
  useLayoutEffect(() => {
    // The button you were on can go as the work moves on. The one for what is in view takes the cursor then.
    if (cursor.current && !cursor.current.isConnected && document.activeElement === document.body) root.current!.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
  });

  const shown = versions.at(at - 1);
  // Next to the newest version, Code and Changes follow what is being written.
  const draft = at === versions.length && making?.files.length ? making.files : undefined;
  const files = draft ?? shown?.files ?? [];
  const before = draft ? shown : (versions[at - 2] ?? (making && at === versions.length ? shown : undefined));
  const web = !!shown && isWeb(shown.files);
  const look = picked === "changes" && !before ? "code" : (picked ?? (web || making ? "app" : "code"));
  const file = files.find((f) => f.path === path) ?? files[0];
  const app = ran.id === shown?.id ? ran : { id: shown?.id ?? "", round: 0, problem: "" };
  const either = inline || testing; // there's room for the version you had, or for the work on the next one, not both
  const covered = !!making && !back && (either || !web);
  const looks: [Look, string][] = [["app", "App"], ["code", "Code"], ...(before ? [["changes", "Changes"] as [Look, string]] : [])];

  function see(n: number) {
    setMenu(undefined);
    if (covered) setBackIn(making.id);
    onAt(n);
  }
  function restart() {
    setRan({ ...app, round: app.round + 1, problem: "" });
    setPicked("app");
    if (covered) setBackIn(making.id);
  }
  function save() {
    const name = shown!.title.replace(/[^\p{L}\p{N} _-]+/gu, " ").trim().slice(0, 60) || "App";
    if (web) onSave(new File([onePage(shown!.files).html], `${name}.html`, { type: "text/html" }));
    else if (file) onSave(new File([file.text], file.path.split("/").pop()!, { type: "text/plain" }));
  }
  const name = (
    <span>
      Version {shown?.n}
      {shown?.rough && <small>Unfinished</small>}
    </span>
  );
  const saves = web ? "One file that opens in any browser" : `Keep a copy of ${file?.path}`;

  return (
    <section ref={root} className={`bench c-chassis${inline ? " inline" : ""}${covered && look === "app" ? ` at-work${shown ? "" : " first"}` : ""}${full ? " at-full" : ""}`} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={shown?.title ?? "What Chassis is making"} onFocus={(e) => (cursor.current = e.target.closest("dialog") ? undefined : e.target)} onBlur={() => (cursor.current = undefined)}>
      <header>
        <div className="seg" role="group" aria-label="What to look at">
          {looks.map(([k, word]) => (
            <button key={k} aria-pressed={look === k} onClick={() => setPicked(k)}>
              {word}
            </button>
          ))}
        </div>
        {versions.length > 1 ? (
          <button className={`btn bare which${shown!.n > 9 ? " long" : ""}`} aria-haspopup="dialog" onClick={() => setMenu("versions")}>
            {name}
            <Icon d={I.down} size={16} />
          </button>
        ) : (
          shown && !covered && (making || shown.rough) && <p className="which">{name}</p>
        )}
        <span className="gap" />
        {shown && (
          <>
            {web && (
              <button className="btn bare roomy" onClick={restart}>
                <Icon d={I.retry} size={18} />
                Restart
              </button>
            )}
            <button className={full ? "btn bare on" : "btn bare"} aria-label={full ? undefined : "Full screen"} onClick={full ? leave : () => setFull(true)}>
              <Icon d={I.grow} size={18} />
              <span className="roomy">{full ? "Leave full screen" : "Full screen"}</span>
              {full && <span className="tight">Done</span>}
            </button>
            <button className="btn bare roomy" onClick={save}>
              <Icon d={I.save} size={18} />
              Save
            </button>
            <button className="ib tight" aria-label="More" aria-haspopup="dialog" onClick={() => setMenu("more")}>
              <Icon d={I.more} />
            </button>
          </>
        )}
        {!inline && !full && (
          <button className="ib" aria-label="Close the workspace" onClick={onClose}>
            <Icon d={I.close} />
          </button>
        )}
      </header>

      <div className="bench-in">
        {shown && <AppView files={shown.files} store={store} title={shown.title} round={app.round} hidden={look !== "app" || covered} onProblem={(problem) => setRan({ ...app, problem })} onFix={busy ? undefined : onFix} />}
        {look === "app" && !covered && app.problem === NO_ROOM && (
          <div className="bench-problem" role="status">
            <Icon d={I.warn} />
            <p>{NO_ROOM}</p>
          </div>
        )}
        {look === "app" && app.problem && app.problem !== NO_ROOM && !making && (
          <div className="bench-problem" role="status">
            <Icon d={I.warn} />
            <p>
              <b>Something went wrong.</b> {app.problem === TOO_MUCH ? TOO_MUCH : plainly(app.problem)}.
            </p>
            <button className="btn" disabled={busy} onClick={() => onFix(app.problem)}>
              Ask Chassis to fix it
            </button>
          </div>
        )}
        {making && (look === "app" || !file) && (
          <Making chatId={chatId} files={making.files} base={shown?.files} next={versions.length ? versions.length + 1 : 0} inline={inline} away={back && either}>
            {either && web && (
              <button key="see" className="btn bare" onClick={() => setBackIn(back ? "" : making.id)}>
                {!back ? `See version ${shown!.n}` : tested ? "See the test" : testing ? "Watch the test" : "See the code"}
              </button>
            )}
          </Making>
        )}
        {look === "code" && file && <Code files={files} file={file} note={draft && `So far, for version ${versions.length + 1}`} onFile={setPath} onSay={onSay} />}
        {look === "changes" && before && <Changes before={before} files={files} asked={draft || before === shown ? undefined : shown?.asked} note={draft ? `Changed so far, for version ${versions.length + 1}` : `Version ${at}, compared with version ${before.n}`} none={before === shown ? "Nothing has changed yet." : "Nothing in the files is different."} />}
      </div>

      {menu === "versions" && (
        <Sheet title="Versions" beside onClose={() => setMenu(undefined)}>
          <div className="bench-versions">
            {versions.toReversed().map((v) => (
              <Row
                key={v.id}
                icon={null}
                title={<>Version {v.n}{v.rough && <i>Unfinished</i>}</>}
                note={
                  (v.asked || v.at) && (
                    <>
                      {v.asked && <span>{v.asked}</span>}
                      {v.at && ago(v.at).replace(/^./, (c) => c.toUpperCase())}
                    </>
                  )
                }
                on={v === shown}
                onClick={() => see(v.n)}
              />
            ))}
          </div>
        </Sheet>
      )}
      {menu === "more" && shown && (
        <Sheet title={shown.title} beside onClose={() => setMenu(undefined)}>
          {web && <Row icon={<Icon d={I.retry} />} title="Restart" note="Start the app again from the beginning" onClick={() => (setMenu(undefined), restart())} />}
          <Row icon={<Icon d={I.save} />} title="Save" note={saves} onClick={() => (setMenu(undefined), save())} />
          {versions.length > 1 && <Row icon={<Icon d={I.past} />} title="Versions" note={`You are looking at version ${shown.n}${shown.rough ? ", which is unfinished" : ""}`} onClick={() => setMenu("versions")} />}
        </Sheet>
      )}
    </section>
  );
}

/**
 * Full screen, done with styles alone: moving a frame in the page would start its app over. Everything else is out of reach
 * meanwhile. Back leaves it too, so it has a place of its own in the browser's history. Gives back what Done does.
 */
function useFull(root: React.RefObject<HTMLElement | null>, full: boolean, leave: () => void) {
  const here = () => !!(window.history.state as { full?: boolean } | null)?.full;
  // Only this goes back. When the workspace itself goes, a new page may have been added, and going back would undo that.
  const out = () => {
    leave();
    if (here()) window.history.back();
  };
  useEffect(() => {
    if (!full) return;
    const off: Element[] = [];
    for (let el: Element | null = root.current; el && el !== document.body; el = el.parentElement)
      for (const x of el.parentElement?.children ?? []) if (x !== el && !x.hasAttribute("inert") && !x.matches(".toast-box") && !/^(SCRIPT|STYLE|LINK)$/.test(x.tagName)) off.push(x);
    off.forEach((x) => x.setAttribute("inert", ""));
    if (!here()) window.history.pushState({ full: true }, ""); // it's there already when a tablet has been turned
    const back = () => here() || leave();
    const key = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && out();
    const inside = (e: MessageEvent<{ wayfold?: string; leave?: boolean }>) => e.data?.wayfold === "app" && e.data.leave && [...root.current!.querySelectorAll("iframe")].some((f) => f.contentWindow === e.source) && out(); // Escape, pressed in the app
    window.addEventListener("message", inside);
    window.addEventListener("popstate", back);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("message", inside);
      window.removeEventListener("popstate", back);
      window.removeEventListener("keydown", key);
      off.forEach((x) => x.removeAttribute("inert"));
    };
  }, [full]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

/* ---------- while Chassis works ---------- */

type Written = Extract<Now, { k: "writing" }>;

/** The file being written, or the test. In between, what was last there stays. `away`: only the line that says what is happening. */
function Making({ chatId, files, base, next, inline, away, children }: { chatId: string; files: AppFile[]; base?: AppFile[]; next: number; inline: boolean; away: boolean; children?: React.ReactNode }) {
  const now = useNow(chatId)?.now;
  const went = useKept(chatId);
  const last = useRef<Written>(undefined);
  if (now?.k === "writing" && (now.text || !last.current)) last.current = now;
  const newest = files.at(-1);
  const w: Written | undefined = last.current ?? (newest && { k: "writing", ...newest });
  const kept = w && files.find((f) => f.path === w.path && f.text.includes(w.text))?.text; // it's in, as it was written
  const writing = now?.k === "writing";
  // A change is shown in its place in the file, so there is something around it to make sense of.
  const was = useRef<AppFile>(undefined); // the file before this change
  const file = w?.edit ? (files.find((f) => f.path === w.path) ?? base?.find((f) => f.path === w.path)) : undefined;
  if (writing && file) was.current = file;
  const old = was.current && was.current.path === file?.path ? was.current.text : undefined;
  const part = old === undefined ? undefined : file!.text !== old ? file!.text : (w!.edits ?? []).reduce((t, e) => (e.find && t.includes(e.find) ? t.replace(e.find, () => (e.find.endsWith("\n") && e.replace && !e.replace.endsWith("\n") ? `${e.replace}\n` : e.replace)) : t), old); // half a line still gets one of its own
  const mark = useMemo(() => (old === undefined || part === undefined ? undefined : marks(old, part)), [old, part]);
  const placed = mark && (mark.at || !w!.text) ? mark : undefined; // no place for it: the words it goes by aren't in the file as it is now
  const text = placed ? part! : writing || w?.edit ? (w?.text ?? "") : (kept ?? w?.text ?? "");
  const many = placed ? placed.lines.length : linesOf(text).length;
  const lines = many > 0 && `${count(many)}${placed ? " changed" : ""}`;

  if (now?.k === "running" || went)
    return (
      <div className={`bench-live${away ? " away" : ""}`}>
        {!away && <Room chatId={chatId} />}
        <div key="now" className="bench-now">
          <i className="ring" />
          {now?.k === "running" ? (
            <p>
              <b>{now.n ? `Testing it, step ${now.n} of ${now.of}` : now.say}</b> {now.n > 0 && <span>{now.say}</span>}
            </p>
          ) : (
            <p>
              <b>{went === "good" ? "It works. Finishing up" : "Found a problem. Fixing it"}</b>
            </p>
          )}
          {children}
        </div>
      </div>
    );
  return (
    <div className={`bench-live deep${away ? " away" : ""}`}>
      <div key="now" className="bench-now">
        <i className="ring" />
        <p>
          <b>{now ? nowSay(now) : "Working"}</b> <span>{writing ? (inline ? lines : next > 0 && `for version ${next}`) : (w?.edit ? !!placed && file!.text !== old : kept !== undefined) && `${w!.path} is ${w!.edit ? "changed" : "written"}`}</span>
        </p>
        {!inline && <small>{lines}</small>}
        {children}
      </div>
      {!away && <Live key={w?.edit ? "part" : "file"} path={w?.path ?? ""} text={text} edit={w?.edit && !placed} mark={placed} caret={writing && !placed} />}
    </div>
  );
}

/** Where the real test shows. It is drawn over the page, so it only comes while all of this can be seen. */
function Room({ chatId }: { chatId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = ref.current!;
    let mine = false; // it only gives back what it took
    const show = (all: boolean) => {
      if (all || mine) setRoom(all ? el : null, chatId);
      mine = all;
    };
    const look = new IntersectionObserver(
      (list) => {
        const all = list.at(-1)!.intersectionRatio > 0.98;
        show(all);
        setSeen(all);
      },
      { threshold: [0, 0.98, 0.99, 1] },
    );
    look.observe(el);
    return () => {
      look.disconnect();
      show(false);
    };
  }, [chatId]);
  return (
    <div className="bench-room">
      <div ref={ref}>{!seen && <p>Bring all of this into view to see the test.</p>}</div>
    </div>
  );
}

/** Code as it is being written. It follows the last line, unless you scrolled up to read. */
function Live({ path, text, edit, mark, caret }: { path: string; text: string; edit?: boolean; mark?: { lines: number[]; at: number }; caret: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const stay = useRef(false);
  useLayoutEffect(() => void (stay.current = false), [path]);
  useLayoutEffect(() => {
    const el = box.current!;
    el.style.paddingBottom = `${8 + ((el.clientHeight - 8) % 21)}px`; // so the top line in view is a whole one, at 21 each
    if (!stay.current) el.scrollTop = mark ? (mark.at - 1) * 21 - Math.floor(el.clientHeight / 42) * 21 : el.scrollHeight; // a change goes in the middle
  }, [text, path, mark]);
  const moved = () => (stay.current = true);
  return (
    <div className="bench-code" ref={box} tabIndex={0} role="region" aria-label={path || "Code"} onWheel={mark && moved} onTouchMove={mark && moved} onKeyDown={mark && moved} onScroll={(e) => mark || (stay.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight > 30)}>
      <Lines text={text} path={path} sign={edit ? "+" : undefined} marks={mark?.lines} live caret={caret} />
    </div>
  );
}

/* ---------- code ---------- */

const PIECE = 100; // lines drawn together

const Bits = ({ of }: { of: Bit[] }) => of.map(([k, text], i) => (k ? <i key={i} className={`k-${k}`}>{text}</i> : text));

/** Code with line numbers. A long file is in pieces, and one gets its colours when it comes near. */
function Lines({ text, path, sign, marks, live, caret }: { text: string; path: string; sign?: string; marks?: number[]; live?: boolean; caret?: boolean }) {
  const pieces = useMemo(() => {
    const all = highlightLines(caret ? text : text.replace(/\n$/, ""), langOf(path));
    return Array.from({ length: Math.ceil(all.length / PIECE) }, (_, i) => all.slice(i * PIECE, (i + 1) * PIECE));
  }, [text, path, caret]);
  return pieces.map((lines, i) => <Piece key={i} lines={lines} from={i * PIECE + 1} sign={sign} marks={marks?.filter((n) => n > i * PIECE && n <= (i + 1) * PIECE).join(" ")} now={live || !i} caret={caret && i === pieces.length - 1} />);
}

const sameLines = (a: Bit[][], b: Bit[][]) => a.length === b.length && a.every((l, i) => l.length === b[i].length && l.every(([k, t], j) => k === b[i][j][0] && t === b[i][j][1]));

const Piece = memo(
  function Piece({ lines, from, sign, marks, now, caret }: { lines: Bit[][]; from: number; sign?: string; marks?: string; now: boolean; caret?: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    const [near, setNear] = useState(now);
    useEffect(() => {
      if (near) return;
      const look = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { root: ref.current!.closest(".bench-code"), rootMargin: "600px" });
      look.observe(ref.current!);
      return () => look.disconnect();
    }, [near]);
    return (
      <div className="piece" ref={ref}>
        {marks && marks.split(" ").map((n) => <i key={n} className="mark" style={{ top: (+n - from) * 21 }} />)}
        <span aria-hidden="true">{lines.map((_, i) => sign ?? from + i).join("\n")}</span>
        <code>
          {near ? lines.map((l, i) => [i > 0 && "\n", <Bits key={i} of={l} />]) : lines.map((l) => l.map((b) => b[1]).join("")).join("\n")}
          {caret && <i className="caret" />}
        </code>
      </div>
    );
  },
  (a, b) => a.sign === b.sign && a.marks === b.marks && a.caret === b.caret && sameLines(a.lines, b.lines),
);

/** One file at a time, picked from tabs, or from a list when they don't all fit. */
function Code({ files, file, note, onFile, onSay }: { files: AppFile[]; file: AppFile; note?: string; onFile: (path: string) => void; onSay: (text: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(true);
  const [list, setList] = useState(false);
  const [copied, setCopied] = useState("");
  useLayoutEffect(() => {
    const el = row.current!;
    const pen = document.createElement("canvas").getContext("2d")!;
    const fit = () => {
      pen.font = getComputedStyle(el).font;
      setFits(files.reduce((n, f) => n + pen.measureText(f.path).width + 20, 0) <= el.clientWidth); // 20: around each name
    };
    const watch = new ResizeObserver(fit);
    fit();
    watch.observe(el);
    document.fonts.addEventListener("loadingdone", fit); // the letters may still be on their way
    return () => {
      watch.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, [files]);

  async function copy() {
    const ok = await navigator.clipboard?.writeText(file.text).then(() => true, () => false);
    if (!ok) return onSay("This browser didn’t allow copying.");
    setCopied(file.path);
    setTimeout(() => setCopied(""), 1400);
  }
  return (
    <div className="bench-page">
      <div className="bench-files">
        <div ref={row} role="group" aria-label="Files">
          {fits ? (
            files.map((f) => (
              <button key={f.path} aria-pressed={f === file} onClick={() => onFile(f.path)}>
                {f.path}
              </button>
            ))
          ) : (
            <button className="pick" aria-haspopup="dialog" onClick={() => setList(true)}>
              <span>{file.path}</span>
              <Icon d={I.down} size={16} />
            </button>
          )}
        </div>
        <button className="btn bare" onClick={() => void copy()}>
          <Icon d={copied === file.path ? I.check : I.copy} size={18} />
          {copied === file.path ? "Copied" : "Copy"}
        </button>
      </div>
      {note && <p className="bench-note">{note}</p>}
      <div className="bench-code" key={file.path} tabIndex={0} role="region" aria-label={file.path}>
        <Lines text={file.text} path={file.path} />
      </div>
      {list && (
        <Sheet title="Files" beside onClose={() => setList(false)}>
          {files.map((f) => (
            <Row key={f.path} icon={<Icon d={I.file} />} title={f.path} note={count(linesOf(f.text).length)} on={f === file} onClick={() => (setList(false), onFile(f.path))} />
          ))}
        </Sheet>
      )}
    </div>
  );
}

/** One version against the one before, file by file. */
function Changes({ before, files, asked, note, none }: { before: Version; files: AppFile[]; asked?: string; note: string; none: string }) {
  const all = useMemo(() => changes(before.files, files), [before.files, files]);
  const has = (list: AppFile[], path: string) => list.some((f) => f.path === path);
  return (
    <div className="bench-page">
      {asked && (
        <p className="bench-note">
          <span className="bench-asked">You asked: {asked}</span>
        </p>
      )}
      <p className="bench-note">{all.length ? note : none}</p>
      <div className="bench-code" tabIndex={0} role="region" aria-label="Changes">
        {all.map((c) => (
          <section key={c.path}>
            <h3>
              {c.path}{" "}
              <span>{!has(before.files, c.path) ? `New file, ${count(c.add)}` : !has(files, c.path) ? `Removed, ${count(c.del)}` : changed(c.add, c.del)}</span>
            </h3>
            {c.lines.map((l, i) => {
              if (l.t === "…") return <hr key={i} />;
              const Line = l.t === "+" ? "ins" : l.t === "-" ? "del" : "div";
              return (
                <Line key={i} className="line">
                  <span>{l.n}</span>
                  <b>{l.t === "-" ? "−" : l.t}</b>
                  <code>
                    <Bits of={highlight(l.text, langOf(c.path))} />
                  </code>
                </Line>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
