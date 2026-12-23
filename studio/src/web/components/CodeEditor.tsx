import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { keymap } from '@codemirror/view';
import { useMemo } from 'react';

function langFor(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs'].includes(ext)) return [javascript({ jsx: true, typescript: ext.startsWith('t') })];
  if (['html', 'htm', 'svg'].includes(ext)) return [html()];
  if (['css', 'scss'].includes(ext)) return [css()];
  if (ext === 'json') return [json()];
  if (['md', 'mdx'].includes(ext)) return [markdown()];
  return [];
}

/** CodeMirror with language detection by file extension and ⌘S / Ctrl-S to save. */
export default function CodeEditor({ value, onChange, path, onSave, readOnly }: { value: string; onChange?: (v: string) => void; path: string; onSave?: () => void; readOnly?: boolean }) {
  const light = typeof document !== 'undefined' && document.documentElement.classList.contains('light');
  const extensions = useMemo(
    () => [
      ...langFor(path),
      keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: () => {
            onSave?.();
            return true;
          },
        },
      ]),
    ],
    [path, onSave],
  );
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme={light ? 'light' : oneDark}
      readOnly={readOnly}
      height="100%"
      style={{ height: '100%', fontSize: 12.5 }}
      basicSetup={{ foldGutter: true, highlightActiveLine: true }}
    />
  );
}
