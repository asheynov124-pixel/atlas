import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUp, Check, ChevronDown, Download, History, Loader2, Printer, Sparkles, X, CloudOff } from 'lucide-react';
import { api, download, timeAgo } from '../lib/api';
import { useRun } from '../lib/useRun';
import { Button, Modal, Spinner, cx, toast } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { Timeline } from '../components/Timeline';
import { DOC_META, type DocType } from '../components/docs/meta';

const MemoEditor = lazy(() => import('../components/docs/MemoEditor'));
const SlidesEditor = lazy(() => import('../components/docs/SlidesEditor'));
const SheetEditor = lazy(() => import('../components/docs/SheetEditor'));
const WhiteboardEditor = lazy(() => import('../components/docs/WhiteboardEditor'));
const AnimationEditor = lazy(() => import('../components/docs/AnimationEditor'));

interface Doc {
  id: string;
  type: DocType;
  title: string;
  content: any;
  updated_at: number;
  activeRun: string | null;
}

const EXPORTS: Record<DocType, { id: string; label: string; print?: boolean }[]> = {
  memo: [
    { id: 'docx', label: 'Word (.docx)' },
    { id: 'pdf', label: 'PDF (print)', print: true },
    { id: 'md', label: 'Markdown (.md)' },
    { id: 'html', label: 'Web page (.html)' },
  ],
  slides: [
    { id: 'pptx', label: 'PowerPoint (.pptx)' },
    { id: 'pdf', label: 'PDF (print)', print: true },
    { id: 'html', label: 'Web page (.html)' },
  ],
  sheet: [
    { id: 'xlsx', label: 'Excel (.xlsx)' },
    { id: 'csv', label: 'CSV (current sheet)' },
  ],
  whiteboard: [
    { id: 'excalidraw', label: 'Excalidraw (.excalidraw)' },
    { id: 'json', label: 'JSON' },
  ],
  animation: [{ id: 'html', label: 'Standalone HTML' }],
};

type SaveState = 'saved' | 'saving' | 'dirty' | 'error';

export default function DocumentEditor() {
  const { id } = useParams();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [err, setErr] = useState('');
  const [version, setVersion] = useState(0); // bump to remount the editor after AI changes
  const [save, setSave] = useState<SaveState>('saved');
  const [runId, setRunId] = useState<string | null>(null);
  const [instruction, setInstruction] = useState('');
  const [model, setModel] = useState('docs');
  const [showRun, setShowRun] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const pending = useRef<{ title?: string; content?: any } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const extra = useRef<Record<string, any>>({}); // editor-provided export params (e.g. current sheet)

  const load = useCallback(async () => {
    try {
      const d = await api.get<Doc>(`/documents/${id}`);
      setDoc(d);
      if (d.activeRun) {
        setRunId(d.activeRun);
        setShowRun(true);
      }
      setVersion((v) => v + 1);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    if (!p || !id) return;
    pending.current = null;
    setSave('saving');
    try {
      await api.put(`/documents/${id}`, p);
      setSave(pending.current ? 'dirty' : 'saved');
    } catch {
      setSave('error');
      pending.current = { ...p, ...(pending.current ?? {}) };
    }
  }, [id]);

  const queue = useCallback(
    (patch: { title?: string; content?: any }) => {
      pending.current = { ...(pending.current ?? {}), ...patch };
      setSave('dirty');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 800);
    },
    [flush],
  );

  // Save on tab close / navigation away.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        flush();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', h);
    return () => {
      window.removeEventListener('beforeunload', h);
      flush();
    };
  }, [flush]);

  const run = useRun(runId, (ev) => {
    if (ev.type === 'end') {
      if (ev.status === 'done') {
        pending.current = null;
        load();
        toast('Document updated', 'good');
      } else if (ev.status === 'error') toast(ev.error ?? 'AI request failed', 'bad');
    }
  });
  const running = run.status === 'running';
  const status = useMemo(() => {
    const evs = run.events.filter((e) => e.type === 'status' || e.type === 'progress');
    const last = evs[evs.length - 1];
    if (!last) return null;
    return last.type === 'progress' ? `Writing… ${Math.round(last.chars / 100) / 10}k characters` : last.message;
  }, [run.events]);

  const ask = async () => {
    const text = instruction.trim();
    if (!text || !doc) return;
    await flush();
    try {
      const r = await api.post(`/documents/${doc.id}/ai`, { instruction: text, model: model === 'docs' ? undefined : model });
      setRunId(r.runId);
      setShowRun(true);
      setInstruction('');
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  const doExport = async (fmt: { id: string; label: string; print?: boolean }) => {
    setExportOpen(false);
    await flush();
    if (fmt.print) {
      window.open(`/api/documents/${doc!.id}/print`, '_blank');
      return;
    }
    const q = fmt.id === 'csv' && extra.current.sheet ? `?sheet=${encodeURIComponent(extra.current.sheet)}` : '';
    try {
      await download(`/documents/${doc!.id}/export/${fmt.id}${q}`, `${doc!.title}.${fmt.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  if (err)
    return (
      <div className="grid h-full place-items-center text-sm text-mute">
        <div className="text-center">
          {err}
          <div className="mt-3">
            <Link to="/docs" className="text-accent">
              Back to documents
            </Link>
          </div>
        </div>
      </div>
    );
  if (!doc)
    return (
      <div className="grid h-full place-items-center">
        <Spinner />
      </div>
    );

  const M = DOC_META[doc.type];
  const editorProps = {
    content: doc.content,
    title: doc.title,
    docId: doc.id,
    onChange: (content: any) => {
      setDoc((d) => (d ? { ...d, content } : d));
      queue({ content });
    },
    onMeta: (m: Record<string, any>) => Object.assign(extra.current, m),
  };
  const generatingFresh = running && runId === doc.activeRun;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-2 sm:px-3">
        <Link to="/docs" className="tap rounded-md p-1.5 text-mute hover:bg-panel2 hover:text-ink" aria-label="Back">
          <ArrowLeft className="size-4" />
        </Link>
        <M.icon className={cx('size-4 shrink-0', M.color)} />
        <input
          value={doc.title}
          onChange={(e) => {
            setDoc({ ...doc, title: e.target.value });
            queue({ title: e.target.value });
          }}
          className="min-w-0 flex-1 truncate rounded-md bg-transparent px-1.5 py-1 text-sm font-medium outline-none hover:bg-panel2 focus:bg-panel2"
        />
        <SaveBadge state={save} />
        <Button size="sm" variant="ghost" onClick={() => setVersionsOpen(true)} icon={<History className="size-3.5" />} className="hidden sm:inline-flex">
          History
        </Button>
        <div className="relative">
          <Button size="sm" variant="outline" onClick={() => setExportOpen((o) => !o)} icon={<Download className="size-3.5" />}>
            <span className="hidden sm:inline">Export</span>
            <ChevronDown className="size-3" />
          </Button>
          {exportOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setExportOpen(false)} />
              <div className="absolute right-0 top-full z-40 mt-1 w-52 rounded-xl border border-line bg-panel p-1 shadow-2xl">
                {EXPORTS[doc.type].map((f) => (
                  <button key={f.id} onClick={() => doExport(f)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-panel2">
                    {f.print ? <Printer className="size-3.5 text-mute" /> : <Download className="size-3.5 text-mute" />}
                    {f.label}
                  </button>
                ))}
                {doc.type === 'whiteboard' && <div className="px-2.5 py-1.5 text-[12px] text-faint">PNG and SVG export are in the board’s own menu (top-left).</div>}
                {doc.type === 'animation' && <div className="px-2.5 py-1.5 text-[12px] text-faint">Use “Record video” in the preview for WebM.</div>}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Editor */}
      <div className="relative min-h-0 flex-1">
        {generatingFresh ? (
          <GeneratingView label={M.label} status={status} items={run.items} />
        ) : (
          <Suspense
            fallback={
              <div className="grid h-full place-items-center">
                <Spinner />
              </div>
            }
          >
            <div key={version} className="h-full">
              {doc.type === 'memo' && <MemoEditor {...editorProps} />}
              {doc.type === 'slides' && <SlidesEditor {...editorProps} />}
              {doc.type === 'sheet' && <SheetEditor {...editorProps} />}
              {doc.type === 'whiteboard' && <WhiteboardEditor {...editorProps} />}
              {doc.type === 'animation' && <AnimationEditor {...editorProps} />}
            </div>
          </Suspense>
        )}

        {showRun && runId && !generatingFresh && (
          <div className="absolute bottom-3 right-3 z-30 flex max-h-[55%] w-[min(420px,calc(100%-24px))] flex-col rounded-xl border border-line bg-panel shadow-2xl">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-xs">
              {running ? <Loader2 className="size-3.5 animate-spin text-accent" /> : run.status === 'done' ? <Check className="size-3.5 text-good" /> : <X className="size-3.5 text-bad" />}
              <span className="font-medium">{running ? (status ?? 'Working…') : run.status === 'done' ? 'Done' : run.status === 'cancelled' ? 'Cancelled' : 'Failed'}</span>
              {running && (
                <button className="ml-auto text-mute hover:text-ink" onClick={() => api.post(`/runs/${runId}/cancel`)}>
                  Stop
                </button>
              )}
              {!running && (
                <button className="ml-auto text-mute hover:text-ink" onClick={() => setShowRun(false)} aria-label="Close">
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <div className="min-h-0 overflow-y-auto px-3 py-2 text-sm">
              <Timeline items={run.items} running={running} />
              {run.error && <div className="mt-2 text-xs text-bad">{run.error}</div>}
            </div>
          </div>
        )}
      </div>

      {/* AI bar */}
      <div className="shrink-0 border-t border-line bg-panel px-2 py-2 sm:px-3">
        <div className="flex items-center gap-2 rounded-xl border border-line bg-panel2 px-2 py-1 focus-within:border-accent/50">
          <Sparkles className="size-4 shrink-0 text-accent" />
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ask()}
            disabled={running}
            placeholder={running ? 'Working on your last request…' : AI_HINT[doc.type]}
            className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          />
          <ModelPicker value={model} onChange={setModel} allowRoles compact className="hidden sm:block" />
          <button onClick={ask} disabled={running || !instruction.trim()} className="grid size-7 shrink-0 place-items-center rounded-lg grad-bg text-white disabled:opacity-40" aria-label="Send">
            <ArrowUp className="size-3.5" />
          </button>
        </div>
      </div>

      <VersionsModal
        open={versionsOpen}
        docId={doc.id}
        onClose={() => setVersionsOpen(false)}
        onRestored={() => {
          setVersionsOpen(false);
          pending.current = null;
          load();
          toast('Restored', 'good');
        }}
      />
    </div>
  );
}

const AI_HINT: Record<DocType, string> = {
  memo: 'Ask AI to change… e.g. “tighten the discussion and add a conclusion”',
  slides: 'Ask AI to change… e.g. “add a slide comparing vendors, with a bar chart”',
  sheet: 'Ask AI to change… e.g. “add a 3% annual escalator and a 5-year total”',
  whiteboard: 'Ask AI to change… e.g. “add a branch for settlement before trial”',
  animation: 'Ask AI to change… e.g. “slower, warmer colours, end on the logo”',
};

function SaveBadge({ state }: { state: SaveState }) {
  if (state === 'error')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-bad">
        <CloudOff className="size-3.5" /> Not saved
      </span>
    );
  return (
    <span className="hidden shrink-0 items-center gap-1 text-[12px] text-faint sm:inline-flex">
      {state === 'saved' ? <Check className="size-3" /> : <Loader2 className="size-3 animate-spin" />}
      {state === 'saved' ? 'Saved' : 'Saving'}
    </span>
  );
}

function GeneratingView({ label, status, items }: { label: string; status: string | null; items: any[] }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-4 py-14">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl grad-bg text-white">
            <Sparkles className="size-5" />
          </div>
          <div>
            <div className="font-semibold">Creating your {label.toLowerCase()}</div>
            <div className="text-sm text-mute">{status ?? 'Starting…'}</div>
          </div>
        </div>
        <div className="mt-8">
          <Timeline items={items} running />
        </div>
        <p className="mt-6 text-xs text-faint">You can leave this page — the work continues on the server and will be here when you come back.</p>
      </div>
    </div>
  );
}

function VersionsModal({ open, docId, onClose, onRestored }: { open: boolean; docId: string; onClose: () => void; onRestored: () => void }) {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => {
    if (open) api.get(`/documents/${docId}/versions`).then(setList);
  }, [open, docId]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Version history"
      footer={
        <Button
          variant="outline"
          onClick={async () => {
            await api.post(`/documents/${docId}/snapshot`, { label: 'Manual snapshot' });
            setList(await api.get(`/documents/${docId}/versions`));
            toast('Snapshot saved', 'good');
          }}
        >
          Save a snapshot now
        </Button>
      }
    >
      {!list ? (
        <Spinner />
      ) : !list.length ? (
        <p className="text-sm text-mute">No earlier versions yet. Atlas saves one automatically before every AI change; you can also save a snapshot by hand.</p>
      ) : (
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {list.map((v) => (
            <div key={v.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-panel2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{v.label || 'Version'}</div>
                <div className="text-xs text-faint">
                  {timeAgo(v.created_at)} · {new Date(v.created_at).toLocaleString()}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await api.post(`/documents/${docId}/versions/${v.id}/restore`);
                  onRestored();
                }}
              >
                Restore
              </Button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
