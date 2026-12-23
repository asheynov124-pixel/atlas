import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ReactNode } from 'react';
import { cx } from './ui';

/**
 * Markdown renderer. `citations` turns [n] markers into clickable chips (research reports).
 */
export function Markdown({ children, className, onCite }: { children: string; className?: string; onCite?: (n: number) => void }) {
  const withCites = (nodes: ReactNode): ReactNode => {
    if (!onCite) return nodes;
    if (typeof nodes === 'string') {
      const parts = nodes.split(/(\[\d+(?:\s*,\s*\d+)*\])/g);
      if (parts.length === 1) return nodes;
      return parts.map((p, i) => {
        const m = p.match(/^\[(\d+(?:\s*,\s*\d+)*)\]$/);
        if (!m) return p;
        return (
          <span key={i} className="whitespace-nowrap">
            {m[1].split(/\s*,\s*/).map((num) => (
              <button
                key={num}
                onClick={() => onCite(Number(num))}
                className="tap-text mx-[1px] inline-flex h-[18px] min-w-[18px] -translate-y-[1px] items-center justify-center rounded-md bg-accent/15 px-1 align-middle text-[12px] font-semibold text-accent hover:bg-accent/30"
              >
                {num}
              </button>
            ))}
          </span>
        );
      });
    }
    if (Array.isArray(nodes)) return nodes.map((n, i) => <span key={i}>{withCites(n)}</span>);
    return nodes;
  };
  const wrap = (Tag: any) =>
    function Wrapped({ children: c, node: _n, ...rest }: any) {
      return <Tag {...rest}>{withCites(c)}</Tag>;
    };
  return (
    <div className={cx('prose-atlas', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: wrap('p'),
          li: wrap('li'),
          td: wrap('td'),
          a: ({ node: _n, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
