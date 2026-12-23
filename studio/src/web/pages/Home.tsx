import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowUp, Hammer, Telescope, FileText, Bot, Presentation, Table2, PenTool, Clapperboard, FileType2, Scale, GraduationCap, Newspaper, Code2 } from 'lucide-react';
import { api, timeAgo, money } from '../lib/api';
import { useShared } from '../lib/store';
import { Badge, Card, cx, toast } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';

type Intent = 'build' | 'research' | 'doc' | 'agent';

const INTENTS: { id: Intent; label: string; icon: any; placeholder: string }[] = [
  { id: 'build', label: 'Build an app', icon: Hammer, placeholder: 'A client-intake portal for a law firm with a conflicts check, document upload and a dashboard…' },
  { id: 'research', label: 'Deep research', icon: Telescope, placeholder: 'What is the current NJ standard for piercing the corporate veil, and how have Appellate Division panels applied it since 2020?' },
  { id: 'doc', label: 'Make a document', icon: FileText, placeholder: 'A 10-slide deck explaining our litigation budget for Q1, with a chart of spend by matter…' },
  { id: 'agent', label: 'Create an agent', icon: Bot, placeholder: 'An agent that checks new NJ Appellate Division opinions every morning and summarises anything on spoliation…' },
];

const DOC_TYPES = [
  { id: 'memo', label: 'Memo / doc', icon: FileType2 },
  { id: 'slides', label: 'Slides', icon: Presentation },
  { id: 'sheet', label: 'Spreadsheet', icon: Table2 },
  { id: 'whiteboard', label: 'Whiteboard', icon: PenTool },
  { id: 'animation', label: 'Animation', icon: Clapperboard },
];

const PACKS = [
  { id: 'web', label: 'Web', icon: Telescope },
  { id: 'legal', label: 'Legal', icon: Scale },
  { id: 'academic', label: 'Academic', icon: GraduationCap },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'code', label: 'Code', icon: Code2 },
];

export default function Home() {
  const nav = useNavigate();
  const { providers } = useShared();
  const [intent, setIntent] = useState<Intent>('build');
  const [text, setText] = useState('');
  const [model, setModel] = useState('default');
  const [docType, setDocType] = useState('memo');
  const [pack, setPack] = useState('web');
  const [depth, setDepth] = useState<'quick' | 'deep'>('deep');
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<any>({});
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    Promise.allSettled([api.get('/projects'), api.get('/research'), api.get('/documents'), api.get('/agents'), api.get('/stats')]).then(([p, r, d, a, s]) =>
      setRecent({
        projects: p.status === 'fulfilled' ? p.value : [],
        research: r.status === 'fulfilled' ? r.value : [],
        docs: d.status === 'fulfilled' ? d.value : [],
        agents: a.status === 'fulfilled' ? a.value : [],
        stats: s.status === 'fulfilled' ? s.value : null,
      }),
    );
  }, []);

  const noKeys = providers && !providers.some((p) => p.configured && p.kind !== 'mock' && p.id !== 'ollama');

  const go = async () => {
    const prompt = text.trim();
    if (!prompt) return ta.current?.focus();
    setBusy(true);
    try {
      if (intent === 'build') {
        const p = await api.post('/projects', { prompt, model: model === 'default' ? undefined : model });
        nav(`/build/${p.id}`);
      } else if (intent === 'research') {
        const r = await api.post('/research', { query: prompt, mode: depth, pack, model: model === 'default' ? undefined : model });
        nav(`/research/${r.id}`);
      } else if (intent === 'doc') {
        const d = await api.post('/documents/generate', { type: docType, prompt, model: model === 'default' ? undefined : model });
        nav(`/docs/${d.id}`);
      } else {
        const a = await api.post('/agents/draft', { prompt, model: model === 'default' ? undefined : model });
        nav(`/agents/${a.id}`);
      }
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };

  const cur = INTENTS.find((i) => i.id === intent)!;
  return (
    <div className="mx-auto max-w-3xl pt-6 md:pt-14">
      <h1 className="text-center text-3xl font-semibold tracking-tight md:text-4xl">
        What should we <span className="grad-text">make</span> today?
      </h1>
      <p className="mt-2 text-center text-sm text-mute">Apps, verified research, documents and agents — on any model you choose.</p>

      {noKeys && (
        <Card className="mx-auto mt-6 flex items-center justify-between gap-3 border-accent/30 bg-accent/5 p-3 text-sm">
          <span>Add at least one model key to get started (Anthropic, OpenAI, xAI, Google, Nous or OpenRouter) — or run Hermes locally with Ollama.</span>
          <Link to="/settings" className="tap shrink-0 font-medium text-accent">
            Open Settings →
          </Link>
        </Card>
      )}

      <div className="mt-8 flex flex-wrap justify-center gap-1.5">
        {INTENTS.map((i) => (
          <button
            key={i.id}
            onClick={() => setIntent(i.id)}
            className={cx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition', intent === i.id ? 'border-accent/50 bg-accent/10 text-ink' : 'border-line text-mute hover:text-ink')}
          >
            <i.icon className="size-4" />
            {i.label}
          </button>
        ))}
      </div>

      <div className="mt-4 rounded-2xl border border-line bg-panel p-3 shadow-[0_20px_60px_-30px_var(--c-accent)] focus-within:border-accent/50">
        <textarea
          ref={ta}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go();
          }}
          rows={4}
          placeholder={cur.placeholder}
          className="w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed outline-none placeholder:text-faint"
        />
        <div className="flex flex-wrap items-center gap-2">
          <ModelPicker value={model} onChange={setModel} allowRoles compact />
          {intent === 'doc' &&
            DOC_TYPES.map((d) => (
              <button key={d.id} onClick={() => setDocType(d.id)} className={cx('inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs', docType === d.id ? 'border-accent/50 bg-accent/10' : 'border-line text-mute')}>
                <d.icon className="size-3.5" /> {d.label}
              </button>
            ))}
          {intent === 'research' && (
            <>
              {PACKS.map((p) => (
                <button key={p.id} onClick={() => setPack(p.id)} className={cx('inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs', pack === p.id ? 'border-accent/50 bg-accent/10' : 'border-line text-mute')}>
                  <p.icon className="size-3.5" /> {p.label}
                </button>
              ))}
              <button onClick={() => setDepth(depth === 'deep' ? 'quick' : 'deep')} className="inline-flex h-7 items-center rounded-lg border border-line px-2 text-xs text-mute">
                {depth === 'deep' ? 'Deep' : 'Quick'}
              </button>
            </>
          )}
          <button
            onClick={go}
            disabled={busy}
            className="ml-auto grid size-9 place-items-center rounded-xl grad-bg text-white shadow-lg transition hover:brightness-110 disabled:opacity-50"
            title="Go (⌘↵)"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2">
        <RecentList title="Apps" to="/build" items={recent.projects} render={(p: any) => [p.name, `/build/${p.id}`, p.updated_at]} />
        <RecentList title="Research" to="/research" items={recent.research} render={(r: any) => [r.query, `/research/${r.id}`, r.created_at, r.status]} />
        <RecentList title="Documents" to="/docs" items={recent.docs} render={(d: any) => [d.title, `/docs/${d.id}`, d.updated_at, d.type]} />
        <RecentList title="Agents" to="/agents" items={recent.agents} render={(a: any) => [a.name, `/agents/${a.id}`, a.updated_at, a.kind]} />
      </div>
      {recent.stats && <div className="mt-6 text-center text-xs text-faint">Spent this month: {money(recent.stats.month)}</div>}
    </div>
  );
}

function RecentList({ title, to, items, render }: { title: string; to: string; items?: any[]; render: (x: any) => [string, string, number, string?] }) {
  return (
    <Card className="min-w-0 p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold">{title}</div>
        <Link to={to} className="tap justify-end text-xs text-mute hover:text-ink">
          All →
        </Link>
      </div>
      {!items?.length ? (
        <div className="py-3 text-xs text-faint">Nothing yet.</div>
      ) : (
        <div className="space-y-0.5">
          {items.slice(0, 4).map((x, i) => {
            const [name, href, ts, tag] = render(x);
            return (
              <Link key={i} to={href} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-panel2 max-md:min-h-11 pointer-coarse:min-h-11">
                <span className="truncate">{name}</span>
                {tag && <Badge className="shrink-0">{tag}</Badge>}
                <span className="ml-auto shrink-0 text-xs text-faint">{ts ? timeAgo(ts) : ''}</span>
              </Link>
            );
          })}
        </div>
      )}
    </Card>
  );
}
