import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { html as htmlLang } from '@codemirror/lang-html';
import { oneDark } from '@codemirror/theme-one-dark';
import { Circle, Code2, Eye, Info, RotateCcw, Square } from 'lucide-react';
import { Button, Select, Tabs, cx, toast } from '../ui';
import type { EditorProps } from './meta';

interface Anim {
  html: string;
  aspect: '16:9' | '9:16' | '1:1';
  duration: number;
}

const RATIO: Record<Anim['aspect'], string> = { '16:9': '16 / 9', '9:16': '9 / 16', '1:1': '1 / 1' };

/**
 * Injected into the sandboxed preview. On request it records the first <canvas> with
 * MediaRecorder and posts the WebM back to the editor. The iframe has an opaque origin
 * (sandbox without allow-same-origin), so it can't touch the app or its cookies.
 */
const RECORDER = `<script>(function(){
addEventListener('message',function(e){
  var d=e.data||{};
  if(d.type==='atlas-probe'){parent.postMessage({type:'atlas-probe',hasCanvas:!!document.querySelector('canvas'),duration:window.__ATLAS_DURATION||null},'*');return}
  if(d.type!=='atlas-record')return;
  var c=document.querySelector('canvas');
  if(!c||!c.captureStream||!window.MediaRecorder){parent.postMessage({type:'atlas-recorded',error:'This animation has no <canvas> to record.'},'*');return}
  var types=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm','video/mp4'];
  var mime=types.find(function(t){return MediaRecorder.isTypeSupported(t)})||'';
  var rec=new MediaRecorder(c.captureStream(d.fps||30),mime?{mimeType:mime,videoBitsPerSecond:8000000}:undefined);
  var chunks=[];
  rec.ondataavailable=function(ev){if(ev.data.size)chunks.push(ev.data)};
  rec.onstop=function(){parent.postMessage({type:'atlas-recorded',blob:new Blob(chunks,{type:rec.mimeType||'video/webm'})},'*')};
  rec.start(250);
  setTimeout(function(){rec.stop()},Math.max(1,Math.min(60,d.seconds||6))*1000);
});
})();</script>`;

function withRecorder(html: string) {
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${RECORDER}</body>`) : html + RECORDER;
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

export default function AnimationEditor({ content, onChange, title }: EditorProps<Anim>) {
  const dark = useIsDark();
  const [view, setView] = useState<'both' | 'code' | 'preview'>(() => (window.innerWidth < 900 ? 'preview' : 'both'));
  const [nonce, setNonce] = useState(0);
  const [debounced, setDebounced] = useState(content.html);
  const [recording, setRecording] = useState(false);
  const [hasCanvas, setHasCanvas] = useState<boolean | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const extensions = useMemo(() => [htmlLang()], []);
  const narrow = window.innerWidth < 900;
  const mode = narrow && view === 'both' ? 'preview' : view;

  useEffect(() => {
    const t = setTimeout(() => setDebounced(content.html), 600);
    return () => clearTimeout(t);
  }, [content.html]);

  const srcDoc = useMemo(() => withRecorder(debounced), [debounced]);

  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data || {};
      if (d.type === 'atlas-probe') {
        setHasCanvas(!!d.hasCanvas);
      }
      if (d.type === 'atlas-recorded') {
        setRecording(false);
        if (d.error) return toast(d.error, 'bad');
        const blob: Blob = d.blob;
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${title.replace(/[^\w\s.-]+/g, '').trim() || 'animation'}.${ext}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast(`Video saved (${(blob.size / 1e6).toFixed(1)} MB)`, 'good');
      }
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, [title]);

  const probe = () => setTimeout(() => frame.current?.contentWindow?.postMessage({ type: 'atlas-probe' }, '*'), 400);

  const record = () => {
    setRecording(true);
    setNonce((n) => n + 1); // restart from the first frame
    setTimeout(() => frame.current?.contentWindow?.postMessage({ type: 'atlas-record', seconds: content.duration, fps: 30 }, '*'), 700);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
        <Tabs
          value={mode}
          onChange={setView}
          tabs={[
            ...(narrow ? [] : [{ id: 'both' as const, label: 'Code + preview' }]),
            { id: 'code' as const, label: 'Code', icon: <Code2 className="size-3.5" /> },
            { id: 'preview' as const, label: 'Preview', icon: <Eye className="size-3.5" /> },
          ]}
        />
        <Select className="h-7 text-xs" value={content.aspect} onChange={(e) => onChange({ ...content, aspect: e.target.value as Anim['aspect'] })}>
          <option value="16:9">16:9 landscape</option>
          <option value="9:16">9:16 vertical</option>
          <option value="1:1">1:1 square</option>
        </Select>
        <label className="flex items-center gap-1.5 text-xs text-mute">
          Length
          <input
            type="number"
            min={1}
            max={60}
            value={content.duration}
            onChange={(e) => onChange({ ...content, duration: Math.max(1, Math.min(60, Number(e.target.value) || 6)) })}
            className="h-7 w-14 rounded-md border border-line bg-panel2 px-1.5 text-xs text-ink outline-none"
          />
          s
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setNonce((n) => n + 1)} icon={<RotateCcw className="size-3.5" />}>
            Replay
          </Button>
          <Button size="sm" variant={recording ? 'danger' : 'outline'} onClick={record} disabled={recording || hasCanvas === false} icon={recording ? <Square className="size-3.5" /> : <Circle className="size-3.5 text-bad" />}>
            {recording ? `Recording ${content.duration}s…` : 'Record video'}
          </Button>
        </div>
      </div>
      {hasCanvas === false && (
        <div className="flex items-center gap-2 border-b border-line bg-warn/5 px-3 py-1.5 text-xs text-warn">
          <Info className="size-3.5" /> This animation is built with HTML/SVG, not a canvas, so it can’t be recorded here. Export it as HTML, or ask AI to “redraw it on a canvas so it can be recorded”.
        </div>
      )}
      <div className={cx('grid min-h-0 flex-1', mode === 'both' ? 'grid-cols-2' : 'grid-cols-1')}>
        {mode !== 'preview' && (
          <div className={cx('min-h-0 overflow-hidden', mode === 'both' && 'border-r border-line')}>
            <CodeMirror
              value={content.html}
              onChange={(v) => onChange({ ...content, html: v })}
              extensions={extensions}
              theme={dark ? oneDark : 'light'}
              height="100%"
              className="h-full text-[13px] [&_.cm-editor]:h-full"
            />
          </div>
        )}
        {mode !== 'code' && (
          <div className="flex min-h-0 items-center justify-center overflow-auto bg-[#0a0a0c] p-4">
            <div className="max-h-full w-full overflow-hidden rounded-lg shadow-2xl ring-1 ring-white/10" style={{ aspectRatio: RATIO[content.aspect], maxWidth: content.aspect === '9:16' ? 'min(100%, 46vh)' : content.aspect === '1:1' ? 'min(100%, 70vh)' : '100%' }}>
              <iframe
                key={nonce}
                ref={frame}
                title="Animation preview"
                sandbox="allow-scripts"
                srcDoc={srcDoc}
                onLoad={probe}
                className="h-full w-full border-0 bg-black"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
