import { useEffect, useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import { Columns2, Eye, PencilLine, Scale, Sparkle } from 'lucide-react';
import { Markdown } from '../Markdown';
import { Input, Tabs, cx } from '../ui';
import type { EditorProps } from './meta';

interface Memo {
  markdown: string;
  style: 'modern' | 'legal';
  header?: { to?: string; from?: string; date?: string; re?: string; cc?: string };
}

function useIsDark() {
  const [dark, setDark] = useState(() => !document.documentElement.classList.contains('light'));
  useEffect(() => {
    const o = new MutationObserver(() => setDark(!document.documentElement.classList.contains('light')));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => o.disconnect();
  }, []);
  return dark;
}

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.innerWidth < 900);
  useEffect(() => {
    const h = () => setNarrow(window.innerWidth < 900);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);
  return narrow;
}

export default function MemoEditor({ content, onChange, title }: EditorProps<Memo>) {
  const dark = useIsDark();
  const narrow = useNarrow();
  const [view, setView] = useState<'split' | 'write' | 'preview'>(() => (window.innerWidth < 900 ? 'write' : 'split'));
  const mode = narrow && view === 'split' ? 'write' : view;
  const set = (patch: Partial<Memo>) => onChange({ ...content, ...patch });
  const extensions = useMemo(() => [markdown(), EditorView.lineWrapping], []);
  const words = content.markdown.trim() ? content.markdown.trim().split(/\s+/).length : 0;
  const legal = content.style === 'legal';

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
        <Tabs
          value={mode}
          onChange={setView}
          tabs={[
            ...(narrow ? [] : [{ id: 'split' as const, label: 'Split', icon: <Columns2 className="size-3.5" /> }]),
            { id: 'write' as const, label: 'Write', icon: <PencilLine className="size-3.5" /> },
            { id: 'preview' as const, label: 'Preview', icon: <Eye className="size-3.5" /> },
          ]}
        />
        <Tabs
          value={content.style}
          onChange={(style) =>
            set({ style, header: style === 'legal' ? (content.header ?? { date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), re: title }) : content.header })
          }
          tabs={[
            { id: 'modern', label: 'Modern', icon: <Sparkle className="size-3.5" /> },
            { id: 'legal', label: 'Legal memo', icon: <Scale className="size-3.5" /> },
          ]}
        />
        <span className="ml-auto text-xs text-faint">
          {words.toLocaleString()} words · ~{Math.max(1, Math.round(words / 230))} min read
        </span>
      </div>

      {legal && (
        <div className="grid grid-cols-2 gap-2 border-b border-line bg-panel/60 px-3 py-2 lg:grid-cols-5">
          {(['to', 'from', 'cc', 'date', 're'] as const).map((k) => (
            <label key={k} className={cx('flex items-center gap-2 text-xs', k === 're' && 'col-span-2 lg:col-span-1')}>
              <span className="w-9 shrink-0 font-semibold uppercase text-mute">{k}</span>
              <Input className="h-7 text-xs" value={content.header?.[k] ?? ''} onChange={(e) => set({ header: { ...content.header, [k]: e.target.value } })} />
            </label>
          ))}
        </div>
      )}

      <div className={cx('grid min-h-0 flex-1', mode === 'split' ? 'grid-cols-2' : 'grid-cols-1')}>
        {mode !== 'preview' && (
          <div className={cx('min-h-0 overflow-hidden', mode === 'split' && 'border-r border-line')}>
            <CodeMirror
              value={content.markdown}
              onChange={(v) => set({ markdown: v })}
              extensions={extensions}
              theme={dark ? oneDark : 'light'}
              height="100%"
              className="h-full text-[14px] [&_.cm-editor]:h-full [&_.cm-scroller]:font-mono [&_.cm-content]:px-2 [&_.cm-content]:py-4"
              basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false }}
            />
          </div>
        )}
        {mode !== 'write' && (
          <div className="min-h-0 overflow-y-auto bg-panel2/40">
            <div
              className={cx(
                'mx-auto my-6 max-w-[8.5in] rounded-sm px-[8%] py-12 shadow-xl',
                legal ? 'bg-white font-serif text-[15px] text-black [&_.prose-atlas]:text-black [&_a]:text-blue-700' : 'bg-panel text-ink',
              )}
            >
              {legal && (
                <div className="mb-6 border-b-2 border-black pb-3 font-serif">
                  <div className="mb-4 text-center text-lg font-bold tracking-[0.12em]">MEMORANDUM</div>
                  <table className="text-[15px]">
                    <tbody>
                      {(['to', 'from', 'cc', 'date', 're'] as const)
                        .filter((k) => k === 're' || content.header?.[k])
                        .map((k) => (
                          <tr key={k}>
                            <th className="py-0.5 pr-6 text-left align-top font-bold">{k.toUpperCase()}:</th>
                            <td className={k === 're' ? 'font-bold' : ''}>{content.header?.[k] || (k === 're' ? title : '')}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Markdown className={legal ? 'font-serif [&_h1]:!text-[17px] [&_h1]:uppercase [&_h2]:!text-[16px] [&_h3]:!text-[15px] [&_p]:text-justify [&_code]:!bg-gray-100 [&_code]:!border-gray-200 [&_th]:!bg-gray-100 [&_th]:!text-black [&_td]:!border-gray-300 [&_th]:!border-gray-300 [&_pre]:!bg-gray-100 [&_pre]:!border-gray-200 [&_blockquote]:!text-gray-700' : ''}>
                {content.markdown}
              </Markdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
