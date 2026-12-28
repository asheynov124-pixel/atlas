import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  Square,
  Monitor,
  Tablet,
  Smartphone,
  RefreshCw,
  ExternalLink,
  Globe,
  Code2,
  Eye,
  Database,
  History,
  Settings2,
  ImagePlus,
  X,
  ListChecks,
  CheckCircle2,
  Circle,
  Loader2,
  MinusCircle,
  Wand2,
  Download,
  Cloud,
  MoreHorizontal,
  Save,
  FileCode2,
  Folder,
  AlertTriangle,
  MessageSquare,
  Trash2,
  Copy,
  RotateCcw,
  ChevronDown, Hand, Share2 } from 'lucide-react';
import { TestPane } from '../components/tester/TestPane';
import { api, download, money, timeAgo } from '../lib/api';
import { useRun, type RunEvent } from '../lib/useRun';
import { useShared } from '../lib/store';
import { Badge, Button, Card, Field, Input, Modal, Select, Spinner, Tabs, Toggle, cx, toast } from '../components/ui';
import { Markdown } from '../components/Markdown';
import { Timeline } from '../components/Timeline';
import { ModelPicker } from '../components/ModelPicker';
import { CostHint } from '../components/CostHint';
import { ShareApp } from '../components/ShareApp';

const CodeEditor = lazy(() => import('../components/CodeEditor'));

type Msg = { id: string; role: 'user' | 'assistant'; mode?: string; content: string; meta: any; created_at: number };
type Plan = { title: string; summary: string; steps: { title: string; details?: string; status: string }[]; questions?: string[]; approved?: boolean };

const DEVICES = {
  desktop: { w: '100%', icon: Monitor },
  tablet: { w: '820px', icon: Tablet },
  phone: { w: '390px', icon: Smartphone },
} as const;

export default function Builder() {
  const { id } = useParams();
  const pid = id!;
  const nav = useNavigate();
  const { engines } = useShared();
  const [data, setData] = useState<{ project: any; messages: Msg[]; activeRunId: string | null; publicUrl: string | null } | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'preview' | 'test' | 'code' | 'data' | 'history' | 'settings'>(params.get('tab') === 'test' ? 'test' : 'preview');
  const [mobileView, setMobileView] = useState<'chat' | 'work'>(params.get('view') === 'app' || params.get('tab') ? 'work' : 'chat');
  const [previewKey, setPreviewKey] = useState(0);
  const [device, setDevice] = useState<keyof typeof DEVICES>('desktop');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [mode, setMode] = useState<'build' | 'plan'>('build');
  const [model, setModel] = useState<string>('build');
  const [engine, setEngine] = useState<string>('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const reloadTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/projects/${pid}`);
      setData(d);
      if (d.activeRunId) setRunId(d.activeRunId);
      if (d.project.settings.model) setModel(d.project.settings.model);
      if (d.project.settings.engine) setEngine(d.project.settings.engine);
    } catch (e) {
      toast((e as Error).message, 'bad');
      nav('/build');
    }
  }, [pid, nav]);
  useEffect(() => {
    load();
  }, [load]);

  const reloadPreview = useCallback((delay = 600) => {
    if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => {
      setPreviewError(null);
      setPreviewKey((k) => k + 1);
    }, delay);
  }, []);

  const live = useRun(runId, (ev: RunEvent) => {
    if (ev.type === 'file_changed' && !ev.live) reloadPreview(900);
    if (ev.type === 'plan_update') setData((d) => (d ? { ...d, messages: d.messages.map((m) => (m.id === ev.messageId ? { ...m, meta: { ...m.meta, plan: ev.plan } } : m)) } : d));
  });

  useEffect(() => {
    if (runId && live.status !== 'running' && live.status !== 'idle') {
      setRunId(null);
      load();
      reloadPreview(100);
      if (live.status === 'error') toast(live.error ?? 'The turn failed', 'bad');
    }
  }, [live.status, runId, load, reloadPreview]);

  // Errors reported by the sandboxed preview.
  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow || e.data?.type !== 'atlas-preview') return;
      if (e.data.kind === 'error' || e.data.kind === 'build') setPreviewError((prev) => prev ?? `${e.data.message}${e.data.stack ? `\n${e.data.stack}` : ''}`);
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, []);

  const send = async (prompt: string, opts: { images?: any[]; planMessageId?: string; fixError?: string; mode?: 'build' | 'plan' } = {}) => {
    try {
      const r = await api.post(`/projects/${pid}/turn`, {
        prompt,
        mode: opts.mode ?? mode,
        model: model === 'build' ? undefined : model,
        engine: engine || undefined,
        images: opts.images,
        planMessageId: opts.planMessageId,
        fixError: opts.fixError,
      });
      setData((d) =>
        d
          ? {
              ...d,
              messages: [...d.messages, { id: r.userMessageId, role: 'user', mode: opts.mode ?? mode, content: opts.fixError ? `Fix this error:\n${opts.fixError}` : prompt || 'Build the approved plan', meta: { images: opts.images?.length ?? 0 }, created_at: Date.now() }],
            }
          : d,
      );
      setRunId(r.runId);
      setPreviewError(null);
      setMobileView('chat');
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  const stop = () => api.post(`/projects/${pid}/cancel`);

  const rename = async (name: string) => {
    if (!name.trim() || name === data?.project.name) return;
    await api.patch(`/projects/${pid}`, { name });
    load();
  };

  if (!data) return <div className="grid h-full place-items-center"><Spinner /></div>;
  const p = data.project;
  const running = !!runId && live.status === 'running';

  const workPane = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 border-b border-line px-3 max-md:py-1 pointer-coarse:py-1">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'preview', label: 'Preview', icon: <Eye className="size-3.5" /> },
            { id: 'test', label: 'Test', icon: <Hand className="size-3.5" /> },
            { id: 'code', label: 'Code', icon: <Code2 className="size-3.5" /> },
            { id: 'data', label: 'Data', icon: <Database className="size-3.5" /> },
            { id: 'history', label: 'History', icon: <History className="size-3.5" /> },
            { id: 'settings', label: 'Settings', icon: <Settings2 className="size-3.5" /> },
          ]}
        />
        {tab === 'preview' && (
          <div className="ml-auto flex items-center gap-1">
            {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((d) => {
              const I = DEVICES[d].icon;
              return (
                <button key={d} onClick={() => setDevice(d)} className={cx('rounded-md p-1.5', device === d ? 'bg-panel2 text-ink' : 'text-mute hover:text-ink')} title={d}>
                  <I className="size-4" />
                </button>
              );
            })}
            <button onClick={() => reloadPreview(0)} className="rounded-md p-1.5 text-mute hover:text-ink" title="Reload">
              <RefreshCw className="size-4" />
            </button>
            <a href={`/preview/${pid}/`} target="_blank" rel="noreferrer" className="tap rounded-md p-1.5 text-mute hover:text-ink" title="Open in new tab">
              <ExternalLink className="size-4" />
            </a>
          </div>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        {tab === 'preview' && (
          <div className="flex h-full flex-col bg-panel2/40">
            {previewError && (
              <div className="flex items-start gap-3 border-b border-bad/30 bg-bad/10 px-4 py-2.5 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" />
                <pre className="max-h-24 flex-1 overflow-auto whitespace-pre-wrap font-mono text-xs text-ink/90">{previewError}</pre>
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" variant="primary" icon={<Wand2 className="size-3.5" />} disabled={running} onClick={() => send('', { fixError: previewError, mode: 'build' })}>
                    Fix with AI
                  </Button>
                  <button onClick={() => setPreviewError(null)} className="p-1 text-mute hover:text-ink">
                    <X className="size-4" />
                  </button>
                </div>
              </div>
            )}
            <div className="flex min-h-0 flex-1 justify-center overflow-auto p-0 md:p-3">
              <iframe
                key={previewKey}
                ref={iframeRef}
                src={`/preview/${pid}/?v=${previewKey}`}
                title="App preview"
                sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
                className={cx('h-full border-0 bg-white', device !== 'desktop' && 'rounded-2xl border border-line shadow-2xl md:my-2', device === 'desktop' && 'md:rounded-lg md:border md:border-line')}
                style={{ width: DEVICES[device].w, maxWidth: '100%' }}
              />
            </div>
          </div>
        )}
        {tab === 'test' && (
          <TestPane
            pid={pid}
            busy={running}
            onFix={(request) => {
              setMobileView('chat');
              send(request, { mode: 'build' });
            }}
          />
        )}
        {tab === 'code' && <CodePane pid={pid} refreshKey={previewKey} onSaved={() => reloadPreview(200)} />}
        {tab === 'data' && <DataPane pid={pid} />}
        {tab === 'history' && <HistoryPane pid={pid} onRestored={() => (load(), reloadPreview(100))} refreshKey={data.messages.length} />}
        {tab === 'settings' && <SettingsPane project={p} onSaved={load} />}
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line px-3 max-md:px-1.5 max-md:py-1 pointer-coarse:py-1">
        <Link to="/build" aria-label="Back" className="tap shrink-0 rounded-md p-1.5 text-mute hover:text-ink">
          <ArrowLeft className="size-4" />
        </Link>
        <input
          defaultValue={p.name}
          key={p.name}
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="min-w-0 max-w-[40vw] truncate rounded-md bg-transparent px-1.5 py-1 text-sm font-semibold outline-none hover:bg-panel2 focus:bg-panel2"
        />
        {p.published_at && (
          <Badge tone="good">
            <Globe className="size-3" /> live
          </Badge>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <div className="lg:hidden">
            <Tabs
              value={mobileView}
              onChange={setMobileView}
              tabs={[
                { id: 'chat', label: 'Chat', icon: <MessageSquare className="size-3.5" /> },
                { id: 'work', label: 'App', icon: <Eye className="size-3.5" /> },
              ]}
            />
          </div>
          <Button size="sm" variant="primary" icon={<Share2 className="size-3.5" />} aria-label="Share" onClick={() => setPublishOpen(true)}>
            <span className="max-sm:hidden">Share</span>
          </Button>
          <div className="relative">
            <Button size="sm" variant="ghost" aria-label="More" onClick={() => setMenuOpen((o) => !o)}>
              <MoreHorizontal className="size-4" />
            </Button>
            {menuOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 w-56 rounded-xl border border-line bg-panel p-1 shadow-2xl" onMouseLeave={() => setMenuOpen(false)}>
                <MenuItem icon={<Download className="size-4" />} onClick={() => download(`/projects/${pid}/export`, 'app.zip')}>
                  Download code (.zip)
                </MenuItem>
                <MenuItem
                  icon={<Copy className="size-4" />}
                  onClick={async () => {
                    const r = await api.post(`/projects/${pid}/duplicate`);
                    nav(`/build/${r.id}`);
                  }}
                >
                  Duplicate
                </MenuItem>
                <MenuItem
                  icon={<Trash2 className="size-4" />}
                  danger
                  onClick={async () => {
                    if (!confirm('Delete this app and its data?')) return;
                    try {
                      await api.del(`/projects/${pid}`);
                      nav('/build');
                    } catch (e) {
                      toast((e as Error).message, 'bad');
                    }
                  }}
                >
                  Delete app
                </MenuItem>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Chat */}
        <div className={cx('min-h-0 w-full flex-col border-r border-line lg:flex lg:w-[460px] lg:shrink-0', mobileView === 'chat' ? 'flex' : 'hidden')}>
          <ChatLog messages={data.messages} live={live} running={running} onApprove={(m, extra) => send(extra, { planMessageId: m.id, mode: 'build' })} onRevise={() => setMode('plan')} />
          <Composer
            pid={pid!}
            running={running}
            mode={mode}
            setMode={setMode}
            model={model}
            setModel={async (v) => {
              setModel(v);
              await api.patch(`/projects/${pid}`, { settings: { model: v === 'build' ? null : v } });
            }}
            engine={engine}
            setEngine={async (v) => {
              setEngine(v);
              await api.patch(`/projects/${pid}`, { settings: { engine: v || null } });
            }}
            engines={engines}
            onSend={(t, images) => send(t, { images })}
            onStop={stop}
            cost={live.cost}
          />
        </div>
        {/* Work area */}
        <div className={cx('min-h-0 min-w-0 flex-1 lg:block', mobileView === 'work' ? 'block' : 'hidden')}>{workPane}</div>
      </div>

      <PublishModal open={publishOpen} onClose={() => setPublishOpen(false)} project={p} publicUrl={data.publicUrl} onChange={load} />
    </div>
  );
}

function MenuItem({ icon, children, onClick, danger }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-panel2', danger ? 'text-bad' : 'text-ink')}>
      {icon}
      {children}
    </button>
  );
}

// ——— Chat ———
function ChatLog({ messages, live, running, onApprove, onRevise }: { messages: Msg[]; live: ReturnType<typeof useRun>; running: boolean; onApprove: (m: Msg, extra: string) => void; onRevise: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, live.items.length]);
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
      {!messages.length && !running && (
        <div className="rounded-xl border border-dashed border-line p-5 text-sm text-mute">
          <div className="mb-1 font-medium text-ink">Describe what to build.</div>
          Use <b>Plan</b> to agree on an approach first, or <b>Build</b> to start straight away. Paste a screenshot or mockup to copy a design.
        </div>
      )}
      {messages.map((m, i) =>
        m.role === 'user' ? (
          <div key={m.id} className="flex justify-end">
            <div className="max-w-[88%] rounded-2xl rounded-br-md bg-accent/15 px-3.5 py-2 text-sm whitespace-pre-wrap">
              {m.mode === 'plan' && <Badge tone="accent" className="mb-1">plan</Badge>}
              <div>{m.content}</div>
              {m.meta.images > 0 && <div className="mt-1 text-xs text-mute">+ {m.meta.images} image(s)</div>}
            </div>
          </div>
        ) : (
          <AssistantMessage key={m.id} m={m} isLast={i === messages.length - 1} running={running} onApprove={onApprove} onRevise={onRevise} />
        ),
      )}
      {running && (
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs text-mute">
            <Loader2 className="size-3.5 animate-spin" /> Working… {live.cost > 0 && <span className="text-faint">{money(live.cost)}</span>}
          </div>
          <Timeline items={live.items} running />
          {live.events
            .filter((e) => e.type === 'plan')
            .slice(-1)
            .map((e, i) => (
              <PlanCard key={i} plan={e.plan} />
            ))}
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

function AssistantMessage({ m, isLast, running, onApprove, onRevise }: { m: Msg; isLast: boolean; running: boolean; onApprove: (m: Msg, extra: string) => void; onRevise: () => void }) {
  const [show, setShow] = useState(false);
  const replay = useRun(show ? m.meta.runId : null);
  return (
    <div className="space-y-2">
      {m.meta.runId && (
        <button onClick={() => setShow((s) => !s)} className="inline-flex items-center gap-1 text-xs text-faint hover:text-mute">
          <ChevronDown className={cx('size-3 transition', !show && '-rotate-90')} />
          {show ? 'Hide' : 'Show'} activity
          {m.meta.files?.length ? ` · ${m.meta.files.length} file${m.meta.files.length > 1 ? 's' : ''} changed` : ''}
          {m.meta.cost ? ` · ${money(m.meta.cost)}` : ''}
        </button>
      )}
      {show && (
        <div className="rounded-xl border border-line/70 bg-panel2/30 p-3">
          <Timeline items={replay.items} running={replay.status === 'running'} />
        </div>
      )}
      {m.content && <Markdown className={cx(m.meta.error && 'text-bad')}>{m.content}</Markdown>}
      {m.meta.plan && <PlanCard plan={m.meta.plan} actionable={isLast && !running && !m.meta.plan.approved} onApprove={(extra) => onApprove(m, extra)} onRevise={onRevise} />}
      {m.meta.buildOk === false && (
        <div className="flex items-center gap-2 text-xs text-warn">
          <AlertTriangle className="size-3.5" /> The app has build errors — open Preview and click Fix with AI.
        </div>
      )}
    </div>
  );
}

function StepIcon({ s }: { s: string }) {
  if (s === 'done') return <CheckCircle2 className="size-4 text-good" />;
  if (s === 'in_progress') return <Loader2 className="size-4 animate-spin text-accent" />;
  if (s === 'skipped') return <MinusCircle className="size-4 text-faint" />;
  return <Circle className="size-4 text-faint" />;
}

function PlanCard({ plan, actionable, onApprove, onRevise }: { plan: Plan; actionable?: boolean; onApprove?: (extra: string) => void; onRevise?: () => void }) {
  const [extra, setExtra] = useState('');
  return (
    <Card className="overflow-hidden border-accent/30">
      <div className="flex items-center gap-2 border-b border-line bg-accent/5 px-3.5 py-2.5">
        <ListChecks className="size-4 text-accent" />
        <div className="text-sm font-semibold">{plan.title}</div>
        {plan.approved && <Badge tone="good" className="ml-auto">approved</Badge>}
      </div>
      <div className="space-y-3 px-3.5 py-3">
        <p className="text-sm text-mute">{plan.summary}</p>
        <ol className="space-y-2">
          {plan.steps.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-sm">
              <span className="mt-0.5">
                <StepIcon s={s.status} />
              </span>
              <div>
                <div className={cx(s.status === 'done' && 'text-mute line-through decoration-faint')}>{s.title}</div>
                {s.details && <div className="mt-0.5 text-xs text-faint">{s.details}</div>}
              </div>
            </li>
          ))}
        </ol>
        {!!plan.questions?.length && (
          <div className="rounded-lg border border-warn/25 bg-warn/5 p-2.5 text-xs">
            <div className="mb-1 font-medium text-warn">Open questions</div>
            <ul className="list-disc space-y-0.5 pl-4 text-mute">
              {plan.questions.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          </div>
        )}
        {actionable && (
          <div className="space-y-2 border-t border-line pt-3">
            <Input placeholder="Optional: answers or tweaks to apply while building" value={extra} onChange={(e) => setExtra(e.target.value)} />
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onClick={() => onApprove?.(extra)}>
                Approve & build
              </Button>
              <Button size="sm" onClick={onRevise}>
                Revise plan
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function Composer({
  pid,
  running,
  mode,
  setMode,
  model,
  setModel,
  engine,
  setEngine,
  engines,
  onSend,
  onStop,
  cost,
}: {
  pid: string;
  running: boolean;
  mode: 'build' | 'plan';
  setMode: (m: 'build' | 'plan') => void;
  model: string;
  setModel: (v: string) => void;
  engine: string;
  setEngine: (v: string) => void;
  engines?: Record<string, { available: boolean; reason?: string }>;
  onSend: (text: string, images: { mediaType: string; data: string }[]) => void;
  onStop: () => void;
  cost: number;
}) {
  const [text, setText] = useState('');
  const [images, setImages] = useState<{ mediaType: string; data: string; url: string }[]>([]);
  const addFiles = (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (!f.type.startsWith('image/')) continue;
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result);
        setImages((imgs) => [...imgs, { mediaType: f.type, data: url.split(',')[1], url }].slice(0, 6));
      };
      r.readAsDataURL(f);
    }
  };
  const submit = () => {
    if (running || (!text.trim() && !images.length)) return;
    onSend(text.trim() || 'Build what the image shows.', images.map(({ mediaType, data }) => ({ mediaType, data })));
    setText('');
    setImages([]);
  };
  return (
    <div className="shrink-0 border-t border-line p-3">
      <div
        className="rounded-xl border border-line bg-panel2 focus-within:border-accent/50"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          addFiles(e.dataTransfer.files);
        }}
      >
        {images.length > 0 && (
          <div className="flex gap-2 px-3 pt-3">
            {images.map((im, i) => (
              <div key={i} className="relative">
                <img src={im.url} className="size-14 rounded-lg border border-line object-cover" alt="" />
                <button onClick={() => setImages((x) => x.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 rounded-full bg-panel p-0.5 text-mute shadow">
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => e.clipboardData.files.length && addFiles(e.clipboardData.files)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={3}
          placeholder={mode === 'plan' ? 'Describe the change — Atlas will propose a plan first…' : 'Describe what to build or change…'}
          className="w-full resize-none bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-faint"
        />
        {!running && <CostHint className="px-3 pb-2" what={mode} app={pid} model={model} />}
        <div className="flex flex-wrap items-center gap-1.5 px-2 pb-2">
          <Tabs value={mode} onChange={setMode} tabs={[{ id: 'plan', label: 'Plan' }, { id: 'build', label: 'Build' }]} />
          <ModelPicker value={model} onChange={setModel} allowRoles compact />
          <select
            value={engine}
            onChange={(e) => setEngine(e.target.value)}
            className="h-7 max-w-[120px] rounded-lg border border-line bg-panel2 px-1.5 text-xs text-ink outline-none"
            title="Which agent writes the code"
          >
            <option value="">Engine: default</option>
            <option value="atlas">Atlas (any model)</option>
            <option value="claude-code" disabled={!engines?.['claude-code']?.available}>
              Claude Code
            </option>
            <option value="codex" disabled={!engines?.codex?.available}>
              Codex
            </option>
          </select>
          <label className="cursor-pointer rounded-md p-1.5 text-mute hover:text-ink" title="Attach screenshot or mockup">
            <ImagePlus className="size-4" />
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => e.target.files && addFiles(e.target.files)} />
          </label>
          <div className="ml-auto flex items-center gap-2">
            {running && cost > 0 && <span className="text-xs text-faint">{money(cost)}</span>}
            {running ? (
              <button onClick={onStop} className="grid size-8 place-items-center rounded-lg bg-bad/15 text-bad hover:bg-bad/25" title="Stop">
                <Square className="size-3.5" />
              </button>
            ) : (
              <button onClick={submit} className="grid size-8 place-items-center rounded-lg grad-bg text-white disabled:opacity-40" disabled={!text.trim() && !images.length} title="Send (Enter)">
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ——— Code ———
function CodePane({ pid, refreshKey, onSaved }: { pid: string; refreshKey: number; onSaved: () => void }) {
  const [files, setFiles] = useState<{ path: string; size: number }[]>([]);
  const [sel, setSel] = useState<string>('src/App.tsx');
  const [content, setContent] = useState('');
  const [orig, setOrig] = useState('');
  useEffect(() => {
    api.get(`/projects/${pid}/files`).then(setFiles);
  }, [pid, refreshKey]);
  useEffect(() => {
    if (!sel) return;
    api
      .get(`/projects/${pid}/file?path=${encodeURIComponent(sel)}`)
      .then((r) => {
        setContent(r.content);
        setOrig(r.content);
      })
      .catch(() => {
        setContent('');
        setOrig('');
      });
  }, [pid, sel, refreshKey]);
  const dirty = content !== orig;
  const save = async () => {
    try {
      await api.put(`/projects/${pid}/file`, { path: sel, content });
    } catch (e) {
      return toast((e as Error).message, 'bad');
    }
    setOrig(content);
    toast('Saved', 'good');
    onSaved();
  };
  const grouped = useMemo(() => {
    const g: Record<string, string[]> = {};
    for (const f of files) {
      const i = f.path.lastIndexOf('/');
      const d = i < 0 ? '' : f.path.slice(0, i);
      (g[d] ??= []).push(f.path);
    }
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b));
  }, [files]);
  return (
    <div className="flex h-full">
      <div className="hidden w-56 shrink-0 overflow-y-auto border-r border-line p-2 text-xs sm:block">
        {grouped.map(([d, list]) => (
          <div key={d} className="mb-1.5">
            {d && (
              <div className="flex items-center gap-1.5 px-1.5 py-1 text-faint">
                <Folder className="size-3.5" /> {d}
              </div>
            )}
            {list.map((f) => (
              <button key={f} onClick={() => setSel(f)} className={cx('flex w-full items-center gap-1.5 truncate rounded-md px-1.5 py-1 text-left', d && 'pl-5', sel === f ? 'bg-accent/10 text-ink' : 'text-mute hover:bg-panel2 hover:text-ink')}>
                <FileCode2 className="size-3.5 shrink-0" />
                <span className="truncate">{f.slice(d ? d.length + 1 : 0)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 items-center gap-2 border-b border-line px-3 text-xs">
          <select className="bg-transparent sm:hidden" value={sel} onChange={(e) => setSel(e.target.value)}>
            {files.map((f) => (
              <option key={f.path}>{f.path}</option>
            ))}
          </select>
          <span className="hidden font-mono text-mute sm:inline">{sel}</span>
          {dirty && <Badge tone="warn">unsaved</Badge>}
          <Button size="sm" className="ml-auto" disabled={!dirty} onClick={save} icon={<Save className="size-3.5" />}>
            Save
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <Suspense fallback={<div className="p-4"><Spinner /></div>}>
            <CodeEditor value={content} onChange={setContent} path={sel} onSave={save} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

// ——— Data ———
function DataPane({ pid }: { pid: string }) {
  const [colls, setColls] = useState<any[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const load = () => api.get(`/projects/${pid}/data`).then((c) => (setColls(c), !sel && c[0] && setSel(c[0].collection)));
  useEffect(() => {
    load();
  }, [pid]);
  useEffect(() => {
    if (sel) api.get(`/projects/${pid}/data/${sel}`).then(setRows);
  }, [pid, sel]);
  const cols = useMemo(() => {
    const s = new Set<string>();
    rows.slice(0, 50).forEach((r) => Object.keys(r).forEach((k) => !['created_at', 'updated_at'].includes(k) && s.add(k)));
    return [...s].slice(0, 12);
  }, [rows]);
  if (!colls.length)
    return (
      <div className="p-6 text-sm text-mute">
        No data yet. When the app saves records with <code className="rounded bg-panel2 px-1">db.collection('…')</code> they appear here.
      </div>
    );
  return (
    <div className="flex h-full">
      <div className="w-48 shrink-0 border-r border-line p-2">
        {colls.map((c) => (
          <button key={c.collection} onClick={() => setSel(c.collection)} className={cx('flex w-full justify-between rounded-md px-2 py-1.5 text-left text-sm', sel === c.collection ? 'bg-accent/10' : 'text-mute hover:bg-panel2')}>
            {c.collection} <span className="text-faint">{c.count}</span>
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-panel">
            <tr>
              {cols.map((c) => (
                <th key={c} className="border-b border-line px-3 py-2 text-left font-medium text-mute">
                  {c}
                </th>
              ))}
              <th className="border-b border-line" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line/60 hover:bg-panel2/50">
                {cols.map((c) => (
                  <td key={c} className="max-w-[240px] truncate px-3 py-1.5 font-mono">
                    {typeof r[c] === 'object' ? JSON.stringify(r[c]) : String(r[c] ?? '')}
                  </td>
                ))}
                <td className="px-2">
                  <button
                    className="text-faint hover:text-bad"
                    onClick={async () => {
                      await api.del(`/projects/${pid}/data/${sel}/${r.id}`);
                      setRows((x) => x.filter((y) => y.id !== r.id));
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ——— History ———
function HistoryPane({ pid, onRestored, refreshKey }: { pid: string; onRestored: () => void; refreshKey: number }) {
  const [list, setList] = useState<any[]>([]);
  const load = () => api.get(`/projects/${pid}/checkpoints`).then(setList);
  useEffect(() => {
    load();
  }, [pid, refreshKey]);
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm text-mute">A checkpoint is saved after every AI change. Restoring keeps a copy of the current state first.</div>
        <Button
          size="sm"
          onClick={async () => {
            await api.post(`/projects/${pid}/checkpoints`, { label: 'Manual checkpoint' });
            load();
          }}
        >
          Save checkpoint
        </Button>
      </div>
      <div className="space-y-1.5">
        {list.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm">
            <History className="size-4 text-faint" />
            <span className="truncate">{c.label}</span>
            <span className="ml-auto shrink-0 text-xs text-faint">{timeAgo(c.created_at)}</span>
            <Button
              size="sm"
              variant="outline"
              icon={<RotateCcw className="size-3.5" />}
              onClick={async () => {
                if (!confirm('Restore this checkpoint?')) return;
                try {
                  await api.post(`/projects/${pid}/checkpoints/${c.id}/restore`);
                } catch (e) {
                  return toast((e as Error).message, 'bad');
                }
                toast('Restored', 'good');
                load();
                onRestored();
              }}
            >
              Restore
            </Button>
          </div>
        ))}
        {!list.length && <div className="text-sm text-faint">No checkpoints yet.</div>}
      </div>
    </div>
  );
}

// ——— Settings ———
function SettingsPane({ project, onSaved }: { project: any; onSaved: () => void }) {
  const [s, setS] = useState({ aiPerHour: project.settings.aiPerHour ?? 60, turnBudgetUsd: project.settings.turnBudgetUsd ?? 5, appModel: project.settings.appModel ?? 'fast', description: project.description ?? '', allowShell: project.settings.allowShell });
  const save = async () => {
    await api.patch(`/projects/${project.id}`, { description: s.description, settings: { aiPerHour: Number(s.aiPerHour), turnBudgetUsd: Number(s.turnBudgetUsd), appModel: s.appModel, allowShell: s.allowShell } });
    toast('Saved', 'good');
    onSaved();
  };
  return (
    <div className="max-w-xl space-y-4 overflow-y-auto p-5">
      <Field label="Description">
        <Input value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} />
      </Field>
      <Field label="Budget per AI turn (USD)" hint="A build turn stops when it reaches this. Say “continue” to resume.">
        <Input type="number" value={s.turnBudgetUsd} onChange={(e) => setS({ ...s, turnBudgetUsd: e.target.value as any })} />
      </Field>
      <Field label="Model the app itself uses for ai.chat()" hint="Runs on this server; your keys never reach the browser.">
        <ModelPicker value={s.appModel} onChange={(v) => setS({ ...s, appModel: v })} allowRoles />
      </Field>
      <Field label="AI calls per hour allowed from the app" hint="Protects your keys when the app is published publicly.">
        <Input type="number" value={s.aiPerHour} onChange={(e) => setS({ ...s, aiPerHour: e.target.value as any })} />
      </Field>
      {/* Only apps made by the app factory start with this off. */}
      {project.settings.allowShell !== undefined && (
        <div>
          <Toggle checked={!!s.allowShell} onChange={(v) => setS({ ...s, allowShell: v })} label="AI may run commands for this app" />
          <p className="mt-1 text-xs text-mute">Off, because the app factory made this app, and its notes can include text from the web. Commands could reach your saved keys.</p>
        </div>
      )}
      <Button variant="primary" onClick={save}>
        Save settings
      </Button>
    </div>
  );
}

// ——— Publish ———
function PublishModal({ open, onClose, project, publicUrl, onChange }: { open: boolean; onClose: () => void; project: any; publicUrl: string | null; onChange: () => void }) {
  const [slug, setSlug] = useState(project.publish_slug ?? '');
  const [busy, setBusy] = useState(false);
  const [cfRun, setCfRun] = useState<string | null>(null);
  const cf = useRun(cfRun);
  const local = project.published_at ? `${location.origin}/apps/${project.publish_slug}/` : null;
  const publish = async (on: boolean) => {
    setBusy(true);
    try {
      await api.post(`/projects/${project.id}/publish`, { publish: on, slug: slug || undefined });
      toast(on ? 'Published' : 'Unpublished', 'good');
      onChange();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Share this app">
      <div className="space-y-5 text-sm">
        <ShareApp projectId={project.id} appName={project.name} isPublic={!!project.published_at} />
        <div className="border-t border-line pt-4">
          <div className="mb-1 font-medium">Make it public</div>
          <p className="mb-2 text-mute">Your app gets an address that anyone can open, with no passcode. Everyone who opens it sees and changes the same information. It all stays on your own server.</p>
          <div className="flex gap-2">
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="address (e.g. dinner-planner)" />
            <Button variant="primary" loading={busy} onClick={() => publish(true)}>
              {project.published_at ? 'Update' : 'Publish'}
            </Button>
          </div>
          {local && (
            <div className="mt-2 flex items-center gap-2">
              <a href={publicUrl ?? local} target="_blank" rel="noreferrer" className="truncate text-accent2 underline">
                {publicUrl ?? local}
              </a>
              <Button size="sm" variant="ghost" onClick={() => publish(false)}>
                Unpublish
              </Button>
            </div>
          )}
        </div>
        <div className="border-t border-line pt-4">
          <div className="mb-1 flex items-center gap-2 font-medium">
            <Cloud className="size-4" /> Deploy to Cloudflare Pages
          </div>
          <p className="mb-2 text-mute">Puts the front end on Cloudflare’s global network; data and AI calls still go to this server. Needs a Cloudflare token in Settings and ATLAS_PUBLIC_URL.</p>
          <Button
            loading={cf.status === 'running'}
            onClick={async () => {
              try {
                const r = await api.post(`/projects/${project.id}/deploy/cloudflare`);
                setCfRun(r.runId);
              } catch (e) {
                toast((e as Error).message, 'bad');
              }
            }}
          >
            Deploy
          </Button>
          {cfRun && (
            <div className="mt-3 max-h-52 overflow-auto rounded-lg border border-line bg-panel2 p-2 font-mono text-xs">
              <Timeline items={cf.items} running={cf.status === 'running'} />
              {cf.status === 'done' && <div className="text-good">Deployed.</div>}
              {cf.status === 'error' && <div className="text-bad">{cf.error}</div>}
            </div>
          )}
          {project.settings.cloudflareUrl && (
            <a href={project.settings.cloudflareUrl} target="_blank" rel="noreferrer" className="mt-2 block text-accent2 underline">
              {project.settings.cloudflareUrl}
            </a>
          )}
        </div>
        <div className="border-t border-line pt-4">
          <div className="mb-1 font-medium">Download the code</div>
          <p className="mb-2 text-mute">A standard Vite + React project. Run <code className="rounded bg-panel2 px-1">npm install && npm run dev</code> anywhere.</p>
          <Button icon={<Download className="size-4" />} onClick={() => download(`/projects/${project.id}/export`, 'app.zip')}>
            Download .zip
          </Button>
        </div>
      </div>
    </Modal>
  );
}
