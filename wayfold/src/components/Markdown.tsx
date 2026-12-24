import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}
    >
      {text}
    </ReactMarkdown>
  );
}

export function Sources({ list, label = "Sources" }: { list: { url: string; title: string }[]; label?: string }) {
  if (!list.length) return null;
  return (
    <div className="sources">
      <span className="px-label">{label}</span>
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
