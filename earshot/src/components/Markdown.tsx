// Documents and answers, with every [12:34] turned into a button that plays
// the recording from that moment.
import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { parseClock } from '../../shared/format';

const STAMP = /\[((?:\d{1,2}:)?\d{1,2}:\d{2})\](?!\()/g;

function linkStamps(md: string): string {
  return md.replace(STAMP, (_, t: string) => `[${t}](#t=${parseClock(t) ?? 0})`);
}

export const Markdown = memo(function Markdown({ text, onSeek, streaming }: { text: string; onSeek?: (sec: number) => void; streaming?: boolean }) {
  return (
    <div className={`doc${streaming ? ' caret-host' : ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            if (href?.startsWith('#t=')) {
              const sec = Number(href.slice(3));
              return (
                <button type="button" className="ts" onClick={() => onSeek?.(sec)} title="Play from here">
                  {children}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            );
          },
          input(props) {
            return <input {...props} disabled={false} readOnly />;
          },
        }}
      >
        {linkStamps(text)}
      </ReactMarkdown>
      {streaming && <span className="caret" />}
    </div>
  );
});

/** Plain text for the clipboard: Markdown with timestamps kept as written. */
export function plainText(md: string) {
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^\s*- \[ \] /gm, '☐ ')
    .replace(/^\s*- \[x\] /gim, '☑ ')
    .trim();
}
