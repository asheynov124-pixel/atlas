"use client";

import { memo, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { highlight } from "@/lib/highlight";
import { blocksOf } from "@/lib/work-log";
import { I, Icon } from "./Figures";

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

type Node = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] };

/**
 * Turn every picture into a link that says where it goes. Loading one tells the site it comes from,
 * and its address can carry text from the chat, so that has to be your choice.
 */
function picturesToLinks() {
  const walk = (node: Node, inLink: boolean) => {
    node.children = node.children?.map((c) => {
      if (c.tagName !== "img") {
        walk(c, inLink || c.tagName === "a");
        return c;
      }
      const { src, alt } = c.properties ?? {};
      const host = hostOf(String(src ?? "").replace(/^\/\//, "https://"));
      const label: Node = { type: "text", value: `Image${alt ? `: ${alt}` : ""}${host ? ` (${host})` : ""}` };
      return inLink ? label : { type: "element", tagName: "a", properties: { href: src }, children: [label] };
    });
  };
  return (tree: Node) => walk(tree, false);
}

/** A link whose whole text is a number points at a source. It sits right after the word, without the space. */
function numbersToMarks() {
  const walk = (node: Node) =>
    node.children?.forEach((c, i, all) => {
      const only = c.tagName === "a" && c.children?.length === 1 ? c.children[0].value : undefined;
      if (!only || !/^\d{1,2}$/.test(only)) return walk(c);
      c.properties = { ...c.properties, className: ["ref"] };
      const before = all[i - 1];
      if (before?.type === "text") before.value = before.value?.replace(/ +$/, "");
    });
  return (tree: Node) => walk(tree);
}

/** Headings inside an answer sit under the name of whoever wrote it. */
const under = (n: number) =>
  function Heading({ node: _n, ...p }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) {
    const Tag = `h${n}` as "h1";
    return <Tag {...p} aria-level={Math.min(6, n + 3)} />;
  };

const LANGS: Record<string, string> = { js: "JavaScript", javascript: "JavaScript", jsx: "JavaScript", ts: "TypeScript", tsx: "TypeScript", typescript: "TypeScript", html: "HTML", css: "CSS", json: "JSON", py: "Python", python: "Python", sh: "Terminal", bash: "Terminal", shell: "Terminal", zsh: "Terminal", sql: "SQL", md: "Markdown", yaml: "YAML", yml: "YAML", csv: "CSV", xml: "XML", svg: "SVG", php: "PHP" };

export function Code({ text, lang }: { text: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const bits = useMemo(() => highlight(text, lang), [text, lang]);
  const copy = async () => {
    if (!(await navigator.clipboard?.writeText(text).then(() => true, () => false))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="code">
      <div className="code-top">
        <span>{LANGS[lang] ?? (lang ? lang[0].toUpperCase() + lang.slice(1) : "Text")}</span>
        <button className="btn bare" onClick={copy}>
          <Icon d={copied ? I.check : I.copy} size={16} />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{bits.map(([kind, t], i) => (kind ? <span key={i} className={`k-${kind}`}>{t}</span> : t))}</code>
      </pre>
    </div>
  );
}

const PARTS: Components = {
  h1: under(1),
  h2: under(2),
  h3: under(3),
  h4: under(4),
  table: ({ node: _n, ...p }) => (
    <div className="table">
      <table {...p} />
    </div>
  ),
  pre: ({ node }) => {
    const code = (node as Node | undefined)?.children?.[0];
    const lang = /^language-(.+)/.exec(String((code?.properties?.className as string[] | undefined)?.[0] ?? ""))?.[1].toLowerCase() ?? "";
    return <Code lang={lang} text={(code?.children?.[0]?.value ?? "").replace(/\n$/, "")} />;
  },
};

/** What to do when a source's number is pressed. Without it, the number opens the page. */
export type OnSource = (n: number, url: string) => void;

/** Part of an answer that no longer changes once the next part has begun, so it is read once. */
const Block = memo(function Block({ text, onSource }: { text: string; onSource?: OnSource }) {
  const parts = useMemo<Components>(
    () => ({
      ...PARTS,
      a: ({ node: _n, ...p }) => {
        if (p.className !== "ref") return <a {...p} target="_blank" rel="noreferrer" />;
        const n = Number(p.children);
        const url = p.href ?? "";
        const show = (e: React.MouseEvent) => {
          if (!onSource || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          onSource(n, url);
        };
        return <a {...p} target="_blank" rel="noreferrer" onClick={show} aria-label={`Source ${n}: ${hostOf(url)}`} />;
      },
    }),
    [onSource],
  );
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[picturesToLinks, numbersToMarks]} components={parts}>
      {text}
    </ReactMarkdown>
  );
});

export function Markdown({ text, onSource }: { text: string; onSource?: OnSource }) {
  const blocks = useMemo(() => blocksOf(text), [text]);
  return blocks.flatMap((b, i): ReactNode[] => [i > 0 && "\n", <Block key={i} text={b} onSource={onSource} />]);
}

export type Source = { url: string; title: string; quote?: string };
const FEW = 3;

/** What an answer rests on: the words on each page first, then pages it only read. A long list starts with the first few. */
export function Sources({ list, label = "Sources", all, lit }: { list: Source[]; label?: string; all?: boolean; lit?: number }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  const items = list.map((s, i) => ({ ...s, n: i + 1 }));
  const quoted = items.filter((s) => s.quote);
  const sorted = [...quoted, ...items.filter((s) => !s.quote)];
  const shown = all || open || list.length <= FEW + 1 ? sorted : sorted.slice(0, FEW);
  return (
    <div className="sources">
      <p className="cap">{label}</p>
      {shown.map((s, i) => [
        quoted.length > 0 && i === quoted.length && (
          <p key="also" className="cap">
            Also read
          </p>
        ),
        <a key={s.url} href={s.url} target="_blank" rel="noreferrer" data-n={s.n} className={s.n === lit ? "on" : undefined}>
          <b>{s.n}</b>
          <span>
            {s.quote && <q>{s.quote}</q>}
            <em>{s.title || hostOf(s.url)}</em>
            <small>{hostOf(s.url)}</small>
          </span>
        </a>,
      ])}
      {!all && list.length > FEW + 1 && (
        <button className="txt" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </div>
  );
}
