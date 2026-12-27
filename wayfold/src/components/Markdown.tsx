import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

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

/** Headings inside an answer sit under the name of whoever wrote it. */
const under = (n: number) =>
  function Heading({ node: _n, ...p }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) {
    const Tag = `h${n}` as "h1";
    return <Tag {...p} aria-level={Math.min(6, n + 3)} />;
  };
const HEADINGS = { h1: under(1), h2: under(2), h3: under(3), h4: under(4) };

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[picturesToLinks]}
      components={{ ...HEADINGS, a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}
    >
      {text}
    </ReactMarkdown>
  );
}

export function Sources({ list, label = "Sources" }: { list: { url: string; title: string }[]; label?: string }) {
  if (!list.length) return null;
  return (
    <div className="sources">
      <span className="cap">{label}</span>
      {list.map((src, k) => (
        <a key={src.url} href={src.url} target="_blank" rel="noreferrer">
          <b>{k + 1}</b>
          <span>{src.title}</span>
          <em>{hostOf(src.url)}</em>
        </a>
      ))}
    </div>
  );
}
